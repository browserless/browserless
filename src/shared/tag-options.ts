import {
  BadRequest,
  Config,
  assertNavigationAllowed,
} from '@browserless.io/browserless';

export interface TagOptionInput {
  content?: string;
  id?: string;
  path?: unknown;
  type?: string;
  url?: string;
}

const safeCodePoint = (raw: string, code: number): string =>
  Number.isSafeInteger(code) && code >= 0 && code <= 0x10ffff
    ? String.fromCodePoint(code)
    : raw;

const decodeBasicEntities = (value: string): string =>
  value
    .replace(/&#x([0-9a-f]+);?/gi, (m, hex: string) =>
      safeCodePoint(m, parseInt(hex, 16)),
    )
    .replace(/&#([0-9]+);?/g, (m, dec: string) =>
      safeCodePoint(m, parseInt(dec, 10)),
    )
    .replace(/&amp;/gi, '&')
    .replace(/&colon;/gi, ':');

/**
 * Returns the `href` of the first `<base>` element with an `href` attribute in
 * tree order (ignoring comments and script/style blocks), matching HTML base
 * URL selection for `page.setContent(html)` documents.
 */
const extractBaseHref = (html: string): string | undefined => {
  const sanitized = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');

  const baseTagRegex = /<base\b([^>]*)>/gi;
  let match: RegExpExecArray | null;
  while ((match = baseTagRegex.exec(sanitized)) !== null) {
    const attrs = match[1];
    const hrefMatch =
      /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(attrs);
    if (hrefMatch) {
      const rawHref = hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '';
      const decoded = decodeBasicEntities(rawHref).trim();
      if (decoded) return decoded;
    }
  }
  return undefined;
};

const resolveTagUrl = (rawUrl: string, baseUrl?: string): string => {
  const cleaned = rawUrl.trim().replace(/[\x00-\x1f]/g, '');
  if (!baseUrl) return cleaned;

  try {
    return new URL(cleaned, baseUrl).href;
  } catch {
    return cleaned;
  }
};

const validateTagList = (
  tags: readonly TagOptionInput[] | undefined,
  fieldName: 'addScriptTag' | 'addStyleTag',
  config: Config,
  baseUrl?: string,
): void => {
  if (!tags?.length) return;

  const patterns = config.getBlockedURLPatterns();
  const ranges = config.getBlockedNetworkRanges();
  const selfHosts = config.getSelfNavigationHosts();

  for (const tag of tags) {
    if (!tag || typeof tag !== 'object') continue;

    if (Object.hasOwn(tag, 'path') && tag.path !== undefined) {
      throw new BadRequest(`"path" option is not allowed in "${fieldName}".`);
    }

    if (typeof tag.url === 'string') {
      const targetUrl = resolveTagUrl(tag.url, baseUrl);
      assertNavigationAllowed(targetUrl, patterns, ranges, selfHosts);
    }
  }
};

/**
 * Rejects server-local `path` options (which Puppeteer reads directly from the
 * server filesystem via `fs.readFile`) and enforces URL/network blocklists on
 * `url` entries in `addScriptTag` and `addStyleTag` (resolving relative URLs
 * against `body.url` or the first `<base href>` in `body.html`).
 */
export const validateTagOptions = (
  body: {
    addScriptTag?: readonly TagOptionInput[];
    addStyleTag?: readonly TagOptionInput[];
    html?: string;
    url?: string;
  },
  config: Config,
): void => {
  const baseUrl =
    body.url || (typeof body.html === 'string' ? extractBaseHref(body.html) : undefined);
  validateTagList(body.addStyleTag, 'addStyleTag', config, baseUrl);
  validateTagList(body.addScriptTag, 'addScriptTag', config, baseUrl);
};
