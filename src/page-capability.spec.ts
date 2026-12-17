import {
  BLESS_PAGE_IDENTIFIER,
  Config,
  PAGE_CAPABILITY_TTL_SECONDS,
  Request,
  createPageCapabilityID,
  isValidPageCapabilityID,
} from '@browserless.io/browserless';
import { expect } from 'chai';
import { pageCreationAuthPolicy } from './shared/page.ws.js';

const withSigningKey = (config: Config, key: string | null) => {
  (config as unknown as { pageSigningKey: string | null }).pageSigningKey = key;
  return config;
};

const pageRequest = (id: string) =>
  ({
    parsed: new URL(`ws://localhost:3000/devtools/page/${id}`),
  }) as unknown as Request;

describe('Page creation capabilities', () => {
  it('keeps plain page IDs when no token is configured', () => {
    const config = withSigningKey(new Config(), null);
    config.setToken(null);

    const id = createPageCapabilityID(config);

    expect(id.startsWith(BLESS_PAGE_IDENTIFIER)).to.equal(true);
    expect(id).to.have.length(32);
    expect(isValidPageCapabilityID(config, id)).to.equal(false);
  });

  it('issues IDs that verify with the same token', () => {
    const config = withSigningKey(new Config(), null);
    config.setToken('page-capability-token');

    const id = createPageCapabilityID(config);

    expect(id.startsWith(BLESS_PAGE_IDENTIFIER)).to.equal(true);
    expect(isValidPageCapabilityID(config, id)).to.equal(true);
  });

  it('accepts IDs issued by another worker that shares the token', () => {
    const issuer = withSigningKey(new Config(), null);
    issuer.setToken('shared-worker-token');
    const verifier = withSigningKey(new Config(), null);
    verifier.setToken('shared-worker-token');

    expect(
      isValidPageCapabilityID(verifier, createPageCapabilityID(issuer)),
    ).to.equal(true);
  });

  it('rejects IDs signed with a different token', () => {
    const issuer = withSigningKey(new Config(), null);
    issuer.setToken('first-token');
    const verifier = withSigningKey(new Config(), null);
    verifier.setToken('second-token');

    expect(
      isValidPageCapabilityID(verifier, createPageCapabilityID(issuer)),
    ).to.equal(false);
  });

  it('rejects expired IDs', () => {
    const config = withSigningKey(new Config(), null);
    config.setToken('expiry-token');
    const issuedAt = Date.now();
    const id = createPageCapabilityID(config, issuedAt);

    expect(
      isValidPageCapabilityID(
        config,
        id,
        issuedAt + (PAGE_CAPABILITY_TTL_SECONDS - 1) * 1000,
      ),
    ).to.equal(true);
    expect(
      isValidPageCapabilityID(
        config,
        id,
        issuedAt + (PAGE_CAPABILITY_TTL_SECONDS + 2) * 1000,
      ),
    ).to.equal(false);
  });

  it('rejects modified IDs', () => {
    const config = withSigningKey(new Config(), null);
    config.setToken('tamper-token');
    const id = createPageCapabilityID(config);
    const last = id.slice(-1);
    const tampered = `${id.slice(0, -1)}${last === '0' ? '1' : '0'}`;

    expect(isValidPageCapabilityID(config, tampered)).to.equal(false);
    expect(
      isValidPageCapabilityID(config, `${BLESS_PAGE_IDENTIFIER}ABC`),
    ).to.equal(false);
  });

  it('uses BROWSER_PAGE_SIGNING_KEY when it is set', () => {
    const issuer = withSigningKey(new Config(), 'explicit-signing-key');
    issuer.setToken('issuer-token');
    const verifier = withSigningKey(new Config(), 'explicit-signing-key');
    verifier.setToken('verifier-token');

    expect(
      isValidPageCapabilityID(verifier, createPageCapabilityID(issuer)),
    ).to.equal(true);
  });

  it('keeps plain page IDs without a token even when a signing key is set', () => {
    const config = withSigningKey(new Config(), 'explicit-signing-key');
    config.setToken(null);

    const id = createPageCapabilityID(config);

    expect(id).to.have.length(32);
    expect(isValidPageCapabilityID(config, id)).to.equal(false);
  });

  it('rejects IDs at their exact expiry second', () => {
    const config = withSigningKey(new Config(), null);
    config.setToken('boundary-token');
    const issuedAt = Math.floor(Date.now() / 1000) * 1000;
    const id = createPageCapabilityID(config, issuedAt);

    expect(
      isValidPageCapabilityID(
        config,
        id,
        issuedAt + PAGE_CAPABILITY_TTL_SECONDS * 1000,
      ),
    ).to.equal(false);
  });
});

describe('Page creation auth policy', () => {
  const config = withSigningKey(new Config(), null);
  config.setToken('policy-token');

  it('lets existing-page connections through without a token', async () => {
    expect(
      await pageCreationAuthPolicy(
        config,
        pageRequest('2F76525C32A916DF30C4F37A4970B8BF'),
      ),
    ).to.equal(false);
  });

  it('lets a valid /json/new URL create a page without a token', async () => {
    const id = createPageCapabilityID(config);
    expect(await pageCreationAuthPolicy(config, pageRequest(id))).to.equal(
      false,
    );
  });

  it('requires the token for unsigned page creation', async () => {
    expect(
      await pageCreationAuthPolicy(
        config,
        pageRequest(`${BLESS_PAGE_IDENTIFIER}0123456789ABCDEFGHIJKLMNOPQ`),
      ),
    ).to.equal(true);
  });
});
