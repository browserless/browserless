import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import { BLESS_PAGE_IDENTIFIER } from './constants.js';
import type { Config } from './config.js';
import { pageID } from './utils.js';

/**
 * How long a page URL returned by `/json/new` can be used to create a page
 * without sending the service token again.
 */
export const PAGE_CAPABILITY_TTL_SECONDS = 60;

const KEY_SALT = 'browserless-page-capability-v1';
const MAC_LABEL = 'page-capability:v1:';
const CAPABILITY_PATTERN = new RegExp(
  `^${BLESS_PAGE_IDENTIFIER}([0-9A-F]{16})([0-9A-F]{8})([0-9A-F]{32})$`,
);

const derivedKeys = new Map<string, Buffer>();

/**
 * The key used to sign page-creation capabilities, or null when no token is
 * configured (then page creation is open, as it always was). An explicit
 * BROWSER_PAGE_SIGNING_KEY is used as-is. Otherwise the key is derived from
 * the service token with scrypt, so every worker sharing the token agrees on
 * it and offline guessing of the token from a captured URL stays expensive.
 */
export const getPageSigningKey = (config: Config): Buffer | null => {
  const explicit = config.getPageSigningKey();
  const configured = config.getToken() as string | string[] | null;
  const token = Array.isArray(configured) ? configured[0] : configured;
  const secret = explicit ?? token;

  // Without a token page creation is open, so keep the plain page IDs even
  // when a signing key happens to be set.
  if (!token || !secret) {
    return null;
  }

  const cacheKey = `${explicit ? 'key' : 'token'}:${secret}`;
  const cached = derivedKeys.get(cacheKey);
  if (cached) {
    return cached;
  }

  const key = explicit
    ? createHmac('sha256', KEY_SALT).update(explicit).digest()
    : scryptSync(token as string, KEY_SALT, 32, {
        N: 2 ** 15,
        r: 8,
        p: 1,
        maxmem: 64 * 1024 * 1024,
      });
  derivedKeys.set(cacheKey, key);
  return key;
};

const sign = (key: Buffer, nonce: string, expiry: string): string =>
  createHmac('sha256', key)
    .update(`${MAC_LABEL}${nonce}${expiry}`)
    .digest('hex')
    .slice(0, 32)
    .toUpperCase();

/**
 * Returns a page ID for `/json/new`. Without a configured token this is the
 * plain random ID used before. With one, the ID carries a short-lived signed
 * capability that lets the returned URL create one page without the token.
 */
export const createPageCapabilityID = (
  config: Config,
  now: number = Date.now(),
): string => {
  const key = getPageSigningKey(config);
  if (!key) {
    return pageID();
  }

  const nonce = randomBytes(8).toString('hex').toUpperCase();
  const expiry = (Math.floor(now / 1000) + PAGE_CAPABILITY_TTL_SECONDS)
    .toString(16)
    .toUpperCase()
    .padStart(8, '0');

  return `${BLESS_PAGE_IDENTIFIER}${nonce}${expiry}${sign(key, nonce, expiry)}`;
};

/**
 * Whether a page ID carries a valid, unexpired capability issued by this
 * deployment's `/json/new`.
 */
export const isValidPageCapabilityID = (
  config: Config,
  id: string,
  now: number = Date.now(),
): boolean => {
  const key = getPageSigningKey(config);
  const match = key ? CAPABILITY_PATTERN.exec(id) : null;
  if (!key || !match) {
    return false;
  }

  const [, nonce, expiry, mac] = match;
  if (parseInt(expiry, 16) <= Math.floor(now / 1000)) {
    return false;
  }

  const expected = Buffer.from(sign(key, nonce, expiry));
  const actual = Buffer.from(mac);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};
