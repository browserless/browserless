import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import * as vm from 'vm';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'fs/promises';
import {
  exists,
  Browserless,
  Config,
  Metrics,
} from '@browserless.io/browserless';
import { expect } from 'chai';

describe('Management APIs', function () {
  let browserless: Browserless;

  const start = ({
    config = new Config(),
    metrics = new Metrics(),
  }: { config?: Config; metrics?: Metrics } = {}) => {
    config.setToken('6R0W53R135510');
    browserless = new Browserless({ config, metrics });
    return browserless.start();
  };

  afterEach(async () => {
    if (browserless) {
      await browserless.stop();
      browserless = undefined as unknown as Browserless;
    }
  });

  describe('CORS', () => {
    it('allows Single Origin OPTIONS requests', async () => {
      const config = new Config();
      config.enableCORS(true);
      config.setCORSOrigin('https://one.one.one.one');
      await start({ config });

      const r = await fetch(
        'http://localhost:3000/config?token=6R0W53R135510',
        {
          method: 'OPTIONS',
          headers: {
            Origin: 'https://one.one.one.one',
          },
        },
      );

      expect(r.status).to.equal(204);
      expect(r.headers.get('access-control-allow-origin')).to.equal(
        'https://one.one.one.one',
      );
    });

    it('allows wildcard orign OPTIONS requests', async () => {
      const config = new Config();
      config.enableCORS(true);
      config.setCORSOrigin('*');
      await start({ config });

      const r = await fetch(
        'http://localhost:3000/config?token=6R0W53R135510',
        {
          method: 'OPTIONS',
          headers: {
            Origin: 'https://one.one.one.one',
          },
        },
      );

      expect(r.status).to.equal(204);
      expect(r.headers.get('access-control-allow-origin')).to.equal(
        'https://one.one.one.one',
      );
    });

    it('allows glob-matched OPTIONS requests', async () => {
      const config = new Config();
      config.enableCORS(true);
      config.setCORSOrigin('*.one.one.one.one');
      await start({ config });

      const r = await fetch(
        'http://localhost:3000/config?token=6R0W53R135510',
        {
          method: 'OPTIONS',
          headers: {
            Origin: 'https://subdomain.one.one.one.one',
          },
        },
      );

      expect(r.status).to.equal(204);
      expect(r.headers.get('access-control-allow-origin')).to.equal(
        'https://subdomain.one.one.one.one',
      );
    });

    it('allows glob-matched OPTIONS requests with OR patterns', async () => {
      const config = new Config();
      config.enableCORS(true);
      config.setCORSOrigin('https://(abc|xyz).one.one.one.one');
      await start({ config });

      const r = await fetch(
        'http://localhost:3000/config?token=6R0W53R135510',
        {
          method: 'OPTIONS',
          headers: {
            Origin: 'https://abc.one.one.one.one',
          },
        },
      );

      expect(r.status).to.equal(204);
      expect(r.headers.get('access-control-allow-origin')).to.equal(
        'https://abc.one.one.one.one',
      );
    });

    it('allows glob-matched OPTIONS requests with OR patterns across two domains', async () => {
      const config = new Config();
      config.enableCORS(true);
      config.setCORSOrigin(
        '(https://(abc|xyz).one.one.one.one|https://deploy-preview-*.netlify.app)',
      );
      await start({ config });

      const r = await fetch(
        'http://localhost:3000/config?token=6R0W53R135510',
        {
          method: 'OPTIONS',
          headers: {
            Origin:
              'https://deploy-preview-123--funky-monkey-12345.netlify.app',
          },
        },
      );

      expect(r.status).to.equal(204);
      expect(r.headers.get('access-control-allow-origin')).to.equal(
        'https://deploy-preview-123--funky-monkey-12345.netlify.app',
      );
    });

    it('should 404 when the origin does not match the CORS origin pattern', async () => {
      const config = new Config();
      config.enableCORS(true);
      config.setCORSOrigin('*.other.com');
      await start({ config });

      const r = await fetch(
        'http://localhost:3000/config?token=6R0W53R135510',
        {
          method: 'OPTIONS',
          headers: {
            Origin: 'https://subdomain.one.one.one.one',
          },
        },
      );

      expect(r.status).to.equal(404);
    });
  });

  describe('Static Files Serving', () => {
    it('loads the docs favicon after the directory redirect', async () => {
      await start();

      const page = await fetch('http://localhost:3000/docs');
      expect(page.status).to.equal(200);
      expect(new URL(page.url).pathname).to.equal('/docs/');
      const html = await page.text();
      const favicon = html.match(/rel="icon" href="([^"]+)"/)?.[1];
      expect(favicon).to.be.a('string');

      expect(
        new URL(favicon!, 'http://localhost:3000/browserless/docs/').pathname,
      ).to.equal('/browserless/favicon-32x32.png');

      const icon = await fetch(new URL(favicon!, page.url));
      expect(icon.status).to.equal(200);
      expect(icon.headers.get('content-type')).to.equal('image/png');
    });

    it('serves docs pages', async () => {
      await start();

      await fetch(
        'http://localhost:3000/docs/index.html?token=6R0W53R135510',
      ).then(async (res) => {
        expect(res.status).to.equal(200);
        expect(res.headers.get('content-type')).to.equal('text/html');
        const content = await res.text();
        expect(content).to.include('<title>Browserless Docs</title>');
      });

      await fetch(
        'http://localhost:3000/docs/docs.js?token=6R0W53R135510',
      ).then(async (res) => {
        expect(res.status).to.equal(200);
        expect(res.headers.get('content-type')).to.equal(
          'application/javascript',
        );
        const content = await res.text();
        expect(content).to.be.an('string');
      });
    });

    it('serves bundled public assets', async () => {
      await start();

      const res = await fetch('http://localhost:3000/assets/debugger.png');
      expect(res.status).to.equal(200);
      expect(res.headers.get('content-type')).to.equal('image/png');
      await res.arrayBuffer();
    });

    it('serves bundled assets from the legacy sibling directory link', async () => {
      const appDir = await mkdtemp(path.join(os.tmpdir(), 'browserless-app-'));
      const staticDir = path.join(appDir, 'static');
      const assetsDir = path.join(appDir, 'assets');
      try {
        await mkdir(staticDir);
        await mkdir(assetsDir);
        await writeFile(path.join(assetsDir, 'bundled.txt'), 'bundled asset');
        await symlink(
          process.platform === 'win32' ? assetsDir : '../assets',
          path.join(staticDir, 'assets'),
          process.platform === 'win32' ? 'junction' : 'dir',
        );
        const config = new (class extends Config {
          getStatic() {
            return staticDir;
          }
        })();
        await start({ config });

        const res = await fetch('http://localhost:3000/assets/bundled.txt');
        expect(res.status).to.equal(200);
        expect(await res.text()).to.equal('bundled asset');
      } finally {
        await rm(appDir, { recursive: true, force: true });
      }
    });

    it('serves swagger.json', async () => {
      await start();

      await fetch(
        'http://localhost:3000/docs/swagger.json?token=6R0W53R135510',
      ).then(async (res) => {
        expect(res.status).to.equal(200);
        expect(res.headers.get('content-type')).to.equal('application/json');
        const content = await res.json();
        expect(content).to.be.an('object');
      });
    });

    it('serves the images the docs page resolves against /docs/', async () => {
      await start();

      const spec = await fetch(
        'http://localhost:3000/docs/swagger.json?token=6R0W53R135510',
      ).then((res) => res.json() as Promise<any>);

      const references: string[] = [
        spec.info['x-logo'].url,
        ...[
          ...spec.info.description.matchAll(/(?:src|srcset)="(\.\/[^"]+)"/g),
        ].map(([, url]) => url),
      ];

      expect(references.length).to.be.greaterThan(1);

      await Promise.all(
        references.map(async (reference) => {
          const url = new URL(reference, 'http://localhost:3000/docs/');
          url.searchParams.set('token', '6R0W53R135510');

          const res = await fetch(url);
          expect(res.status, reference).to.equal(200);
          expect(res.headers.get('content-type'), reference).to.match(
            /^image\//,
          );
        }),
      );
    });

    it('returns 404 if debugger is disabled', async () => {
      process.env.ENABLE_DEBUGGER = 'false';
      const config = new Config();
      config.setToken('6R0W53R135510');

      await start({ config });

      await fetch(
        'http://localhost:3000/debugger/some-file.html?token=6R0W53R135510',
      ).then(async (res) => {
        expect(res.status).to.equal(404);
        expect(res.headers.get('content-type')).to.equal(
          'text/plain; charset=UTF-8',
        );
      });
    });

    it('returns 404 for /debugger without trailing slash when debugger is disabled', async () => {
      process.env.ENABLE_DEBUGGER = 'false';
      const config = new Config();
      config.setToken('6R0W53R135510');

      await start({ config });

      const res = await fetch(
        'http://localhost:3000/debugger?token=6R0W53R135510',
        { redirect: 'manual' },
      );

      expect(res.status).to.equal(404);
    });

    it('redirects /debugger to /debugger/', async function () {
      process.env.ENABLE_DEBUGGER = 'true';
      const config = new Config();

      if (!(await exists(config.getDebuggerDir()))) {
        // skips in case of firefox and webkit, where debugger is not installed
        this.skip();
      }

      await start({ config });

      const res = await fetch(
        'http://localhost:3000/debugger?token=6R0W53R135510',
        { redirect: 'manual' },
      );

      expect(res.status).to.equal(301);
      // moveTokenToHeader() strips the token from req.parsed before this
      // handler runs, so it must be re-added from req.queryToken, not
      // just copied from req.parsed.
      expect(res.headers.get('location')).to.equal(
        '/debugger/?token=6R0W53R135510',
      );
    });

    it('adds no query string across the /debugger redirect when none was supplied', async function () {
      process.env.ENABLE_DEBUGGER = 'true';
      const config = new Config();

      if (!(await exists(config.getDebuggerDir()))) {
        this.skip();
      }

      await start({ config });

      const res = await fetch('http://localhost:3000/debugger', {
        redirect: 'manual',
      });

      expect(res.status).to.equal(301);
      expect(res.headers.get('location')).to.equal('/debugger/');
    });

    it('injects a localStorage reset script into the debugger index when a token is provided', async () => {
      const staticDir = await mkdtemp(
        path.join(os.tmpdir(), 'browserless-debugger-test-'),
      );
      const previousStatic = process.env.STATIC;
      const previousEnableDebugger = process.env.ENABLE_DEBUGGER;

      try {
        await mkdir(path.join(staticDir, 'debugger'));
        await writeFile(
          path.join(staticDir, 'debugger', 'index.html'),
          '<!DOCTYPE html><html><head><title>Debugger</title></head>' +
            '<body><script src="app.js"></script></body></html>',
        );

        process.env.STATIC = staticDir;
        process.env.ENABLE_DEBUGGER = 'true';
        const config = new Config();
        config.setToken('6R0W53R135510');

        await start({ config });

        const withToken = await fetch(
          'http://localhost:3000/debugger/?token=6R0W53R135510',
        );
        expect(withToken.status).to.equal(200);
        const withTokenHtml = await withToken.text();
        expect(withTokenHtml).to.include('browserless-debugger');
        expect(withTokenHtml).to.include('<title>Debugger</title>');
        expect(withTokenHtml.indexOf('browserless-debugger')).to.be.lessThan(
          withTokenHtml.indexOf('<title>Debugger</title>'),
        );

        expect(withToken.headers.get('cache-control')).to.equal('no-store');

        // The reset script must edit the blob, not wipe it — dropping the
        // stale baseURL while keeping the user's other settings/tabs intact.
        const scriptMatch = withTokenHtml.match(/<script>(.*?)<\/script>/i);
        expect(scriptMatch).to.not.be.null;

        const key = 'browserless-debugger:http://localhost:3000/debugger/';
        const store: Record<string, string> = {
          [key]: JSON.stringify({
            apiSettings: {
              baseURL: 'ws://localhost:3000',
              headless: true,
              blockAds: true,
            },
            editorTabs: [{ id: 1, code: 'console.log("hello")' }],
          }),
        };
        Object.defineProperty(store, 'getItem', {
          value: (k: string) => (k in store ? store[k] : null),
        });
        Object.defineProperty(store, 'setItem', {
          value: (k: string, v: string) => {
            store[k] = String(v);
          },
        });
        Object.defineProperty(store, 'removeItem', {
          value: (k: string) => {
            delete store[k];
          },
        });

        vm.runInNewContext(scriptMatch![1], {
          URL,
          URLSearchParams,
          localStorage: store,
          location: {
            search: '?token=6R0W53R135510',
            origin: 'http://localhost:3000',
            host: 'localhost:3000',
            pathname: '/debugger/',
          },
        });

        const resultingBlob = JSON.parse(store[key]);
        // Same host, only the stale token is merged in.
        expect(resultingBlob.apiSettings.baseURL).to.equal(
          'ws://localhost:3000/?token=6R0W53R135510',
        );
        expect(resultingBlob.apiSettings.headless).to.equal(true);
        expect(resultingBlob.apiSettings.blockAds).to.equal(true);
        expect(resultingBlob.editorTabs).to.deep.equal([
          { id: 1, code: 'console.log("hello")' },
        ]);

        // Malformed JSON must fall back to a full removeItem, not throw.
        const malformedStore: Record<string, string> = {
          [key]: '{not valid json',
        };
        Object.defineProperty(malformedStore, 'getItem', {
          value: (k: string) =>
            k in malformedStore ? malformedStore[k] : null,
        });
        Object.defineProperty(malformedStore, 'setItem', {
          value: (k: string, v: string) => {
            malformedStore[k] = String(v);
          },
        });
        Object.defineProperty(malformedStore, 'removeItem', {
          value: (k: string) => {
            delete malformedStore[k];
          },
        });

        vm.runInNewContext(scriptMatch![1], {
          URL,
          URLSearchParams,
          localStorage: malformedStore,
          location: {
            search: '?token=6R0W53R135510',
            origin: 'http://localhost:3000',
            host: 'localhost:3000',
            pathname: '/debugger/',
          },
        });

        expect(key in malformedStore).to.equal(false);

        // A write failure (e.g. quota exceeded) must not wipe out valid,
        // already-parsed settings - only a JSON.parse failure should.
        const quotaKey = 'browserless-debugger:http://localhost:3000/debugger/';
        const originalBlob = JSON.stringify({
          apiSettings: { baseURL: 'ws://localhost:3000', headless: true },
          editorTabs: [{ id: 1, code: 'console.log("hello")' }],
        });
        const quotaStore: Record<string, string> = {
          [quotaKey]: originalBlob,
        };
        Object.defineProperty(quotaStore, 'getItem', {
          value: (k: string) => (k in quotaStore ? quotaStore[k] : null),
        });
        Object.defineProperty(quotaStore, 'setItem', {
          value: () => {
            throw new Error('QuotaExceededError');
          },
        });
        Object.defineProperty(quotaStore, 'removeItem', {
          value: (k: string) => {
            delete quotaStore[k];
          },
        });

        let quotaWarning: unknown;
        vm.runInNewContext(scriptMatch![1], {
          URL,
          URLSearchParams,
          console: {
            warn: (...args: unknown[]) => {
              quotaWarning = args;
            },
          },
          localStorage: quotaStore,
          location: {
            search: '?token=6R0W53R135510',
            origin: 'http://localhost:3000',
            host: 'localhost:3000',
            pathname: '/debugger/',
          },
        });

        expect(quotaStore[quotaKey]).to.equal(originalBlob);
        expect(quotaWarning).to.not.be.undefined;

        // A different-host baseURL (e.g. a reverse-proxy tunnel) must be
        // left untouched - merging this server's token into it would send
        // the wrong token to that host and break the saved connection.
        const tunnelStore: Record<string, string> = {
          [key]: JSON.stringify({
            apiSettings: {
              baseURL: 'wss://my-tunnel.example.com:8443/?token=OLDTOKEN',
            },
          }),
        };
        Object.defineProperty(tunnelStore, 'getItem', {
          value: (k: string) => (k in tunnelStore ? tunnelStore[k] : null),
        });
        Object.defineProperty(tunnelStore, 'setItem', {
          value: (k: string, v: string) => {
            tunnelStore[k] = String(v);
          },
        });
        Object.defineProperty(tunnelStore, 'removeItem', {
          value: (k: string) => {
            delete tunnelStore[k];
          },
        });

        vm.runInNewContext(scriptMatch![1], {
          URL,
          URLSearchParams,
          localStorage: tunnelStore,
          location: {
            search: '?token=6R0W53R135510',
            origin: 'http://localhost:3000',
            host: 'localhost:3000',
            pathname: '/debugger/',
          },
        });

        const tunnelBlob = JSON.parse(tunnelStore[key]);
        // Unchanged: this server's token must never be written into a
        // baseURL pointing at a different host.
        expect(tunnelBlob.apiSettings.baseURL).to.equal(
          'wss://my-tunnel.example.com:8443/?token=OLDTOKEN',
        );

        const withoutToken = await fetch('http://localhost:3000/debugger/');
        expect(withoutToken.status).to.equal(200);
        const withoutTokenHtml = await withoutToken.text();
        expect(withoutTokenHtml).to.not.include('browserless-debugger');
        // A cached token-less response could later shadow a valid-token
        // request for the same URL, so this must never be cacheable either.
        expect(withoutToken.headers.get('cache-control')).to.equal('no-store');

        // A proxy in front of browserless may set its own Authorization
        // header for unrelated reasons; that must not trigger the reset.
        const withUnrelatedAuth = await fetch(
          'http://localhost:3000/debugger/',
          { headers: { Authorization: 'Bearer some-other-value' } },
        );
        expect(withUnrelatedAuth.status).to.equal(200);
        expect(await withUnrelatedAuth.text()).to.not.include(
          'browserless-debugger',
        );

        // A valid token can also arrive via the Authorization header alone
        // (no ?token= in the URL) - e.g. a reverse proxy/SSO layer
        // injecting it. The script is still injected (the server-side
        // auth gate doesn't care about the token's source), but it must
        // never embed the real token server-side: that would leak it to
        // every such visitor, bypassing whatever gate authorized them.
        const withValidAuthHeader = await fetch(
          'http://localhost:3000/debugger/',
          { headers: { Authorization: 'Bearer 6R0W53R135510' } },
        );
        expect(withValidAuthHeader.status).to.equal(200);
        const withValidAuthHeaderHtml = await withValidAuthHeader.text();
        expect(withValidAuthHeaderHtml).to.include('browserless-debugger');
        expect(withValidAuthHeaderHtml).to.not.include('6R0W53R135510');

        // With no ?token= for the client-side script to read, it must
        // leave an existing baseURL untouched rather than merge nothing.
        const headerAuthScriptMatch = withValidAuthHeaderHtml.match(
          /<script>(.*?)<\/script>/i,
        );
        expect(headerAuthScriptMatch).to.not.be.null;

        const headerAuthKey =
          'browserless-debugger:http://localhost:3000/debugger/';
        const headerAuthStore: Record<string, string> = {
          [headerAuthKey]: JSON.stringify({
            apiSettings: { baseURL: 'ws://stale-host:3000' },
          }),
        };
        Object.defineProperty(headerAuthStore, 'getItem', {
          value: (k: string) =>
            k in headerAuthStore ? headerAuthStore[k] : null,
        });
        Object.defineProperty(headerAuthStore, 'setItem', {
          value: (k: string, v: string) => {
            headerAuthStore[k] = String(v);
          },
        });
        Object.defineProperty(headerAuthStore, 'removeItem', {
          value: (k: string) => {
            delete headerAuthStore[k];
          },
        });

        vm.runInNewContext(headerAuthScriptMatch![1], {
          URL,
          URLSearchParams,
          localStorage: headerAuthStore,
          location: {
            search: '',
            origin: 'http://localhost:3000',
            host: 'localhost:3000',
            pathname: '/debugger/',
          },
        });

        const headerAuthBlob = JSON.parse(headerAuthStore[headerAuthKey]);
        expect(headerAuthBlob.apiSettings.baseURL).to.equal(
          'ws://stale-host:3000',
        );

        // A valid header authorizes the request, but a wrong ?token= must
        // still block the script - it can only read location.search, so
        // injecting here would persist that wrong value into the baseURL.
        const withWrongQueryToken = await fetch(
          'http://localhost:3000/debugger/?token=totally-wrong',
          { headers: { Authorization: 'Bearer 6R0W53R135510' } },
        );
        expect(withWrongQueryToken.status).to.equal(200);
        expect(await withWrongQueryToken.text()).to.not.include(
          'browserless-debugger',
        );

        // A valid ?token= still gets the script behind a proxy's unrelated
        // Authorization header: it's the value the script persists.
        const withValidQueryBehindProxy = await fetch(
          'http://localhost:3000/debugger/?token=6R0W53R135510',
          { headers: { Authorization: 'Bearer some-other-value' } },
        );
        expect(withValidQueryBehindProxy.status).to.equal(200);
        expect(await withValidQueryBehindProxy.text()).to.include(
          'browserless-debugger',
        );
      } finally {
        if (previousStatic === undefined) {
          delete process.env.STATIC;
        } else {
          process.env.STATIC = previousStatic;
        }
        if (previousEnableDebugger === undefined) {
          delete process.env.ENABLE_DEBUGGER;
        } else {
          process.env.ENABLE_DEBUGGER = previousEnableDebugger;
        }
        await rm(staticDir, { recursive: true, force: true });
      }
    });

    it('normalizes the reset key for /debugger/index.html to match router.js', async () => {
      const staticDir = await mkdtemp(
        path.join(os.tmpdir(), 'browserless-debugger-test-'),
      );
      const previousStatic = process.env.STATIC;
      const previousEnableDebugger = process.env.ENABLE_DEBUGGER;

      try {
        await mkdir(path.join(staticDir, 'debugger'));
        await writeFile(
          path.join(staticDir, 'debugger', 'index.html'),
          '<!DOCTYPE html><html><head><title>Debugger</title></head>' +
            '<body><script src="app.js"></script></body></html>',
        );

        process.env.STATIC = staticDir;
        process.env.ENABLE_DEBUGGER = 'true';
        const config = new Config();
        config.setToken('6R0W53R135510');

        await start({ config });

        // Requested with the index.html suffix still present — this is the
        // URL shape the debugger's own router.js normalizes away on load.
        const withToken = await fetch(
          'http://localhost:3000/debugger/index.html?token=6R0W53R135510',
        );
        expect(withToken.status).to.equal(200);
        const html = await withToken.text();
        const scriptMatch = html.match(/<script>(.*?)<\/script>/i);
        expect(scriptMatch).to.not.be.null;

        // The app itself (after router.js's pushState) reads/writes under
        // the normalized "/debugger/" key, not "/debugger/index.html" — the
        // reset script must clear the same key or it's a silent no-op.
        const normalizedKey =
          'browserless-debugger:http://localhost:3000/debugger/';
        const store: Record<string, string> = {
          [normalizedKey]: JSON.stringify({
            apiSettings: { baseURL: 'ws://localhost:3000' },
          }),
        };
        Object.defineProperty(store, 'getItem', {
          value: (k: string) => (k in store ? store[k] : null),
        });
        Object.defineProperty(store, 'setItem', {
          value: (k: string, v: string) => {
            store[k] = String(v);
          },
        });
        Object.defineProperty(store, 'removeItem', {
          value: (k: string) => {
            delete store[k];
          },
        });

        vm.runInNewContext(scriptMatch![1], {
          URL,
          URLSearchParams,
          localStorage: store,
          location: {
            search: '?token=6R0W53R135510',
            origin: 'http://localhost:3000',
            host: 'localhost:3000',
            // Un-normalized, matching what the browser has at the moment
            // this script runs — before router.js's own pushState.
            pathname: '/debugger/index.html',
          },
        });

        const resultingBlob = JSON.parse(store[normalizedKey]);
        expect(resultingBlob.apiSettings.baseURL).to.equal(
          'ws://localhost:3000/?token=6R0W53R135510',
        );
      } finally {
        if (previousStatic === undefined) {
          delete process.env.STATIC;
        } else {
          process.env.STATIC = previousStatic;
        }
        if (previousEnableDebugger === undefined) {
          delete process.env.ENABLE_DEBUGGER;
        } else {
          process.env.ENABLE_DEBUGGER = previousEnableDebugger;
        }
        await rm(staticDir, { recursive: true, force: true });
      }
    });

    it('redirects /docs to /docs/, preserving a supplied query token', async () => {
      await start();

      const res = await fetch(
        'http://localhost:3000/docs?token=6R0W53R135510',
        { redirect: 'manual' },
      );

      expect(res.status).to.equal(301);
      expect(res.headers.get('location')).to.equal(
        '/docs/?token=6R0W53R135510',
      );

      // The token is kept as supplied, even when it's wrong, alongside any
      // other params.
      const withOtherParams = await fetch(
        'http://localhost:3000/docs?token=wrong&x=1',
        { redirect: 'manual' },
      );
      expect(withOtherParams.status).to.equal(301);
      expect(withOtherParams.headers.get('location')).to.equal(
        '/docs/?x=1&token=wrong',
      );
    });

    it('keeps a token-less query string unchanged across the /docs redirect', async () => {
      await start();

      const res = await fetch('http://localhost:3000/docs', {
        redirect: 'manual',
      });

      expect(res.status).to.equal(301);
      expect(res.headers.get('location')).to.equal('/docs/');

      const withParams = await fetch('http://localhost:3000/docs?x=%2B&y', {
        redirect: 'manual',
      });
      expect(withParams.status).to.equal(301);
      expect(withParams.headers.get('location')).to.equal('/docs/?x=%2B&y');
    });

    it('handles requests without authentication token for static files', async () => {
      await start();

      await fetch('http://localhost:3000/docs/index.html').then(async (res) => {
        expect(res.status).to.equal(200);
        expect(res.headers.get('content-type')).to.equal('text/html');
      });
    });

    it('only serves public assets for HTTP request targets', async () => {
      await start();

      const statusFor = (target: string) =>
        new Promise<number | undefined>((resolve, reject) => {
          http
            .get({ hostname: 'localhost', port: 3000, path: target }, (res) => {
              res.resume().on('end', () => resolve(res.statusCode));
            })
            .on('error', reject);
        });

      expect(await statusFor('http://localhost:3000/docs/index.html')).to.equal(
        200,
      );
      expect(await statusFor('example://localhost/docs/index.html')).to.equal(
        404,
      );
      expect(
        await statusFor('example://localhost/docs/index.html?token=example'),
      ).to.equal(404);
    });
  });

  it('allows requests to /config', async () => {
    await start();

    await fetch('http://localhost:3000/config?token=6R0W53R135510').then(
      async (res) => {
        expect(res.headers.get('content-type')).to.equal(
          'application/json; charset=UTF-8',
        );
        expect(res.status).to.equal(200);
      },
    );
  });

  it('allows requests to /meta', async () => {
    await start();

    await fetch('http://localhost:3000/meta?token=6R0W53R135510').then(
      async (res) => {
        expect(res.headers.get('content-type')).to.equal(
          'application/json; charset=UTF-8',
        );
        expect(res.status).to.equal(200);
      },
    );
  });

  it('allows requests to /metrics', async () => {
    await start();

    await fetch('http://localhost:3000/metrics?token=6R0W53R135510').then(
      async (res) => {
        expect(res.headers.get('content-type')).to.equal(
          'application/json; charset=UTF-8',
        );
        expect(res.status).to.equal(200);
      },
    );
  });

  it('aggregates retained metrics and preserves session duration order', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'metrics-total-'));
    const config = new Config();
    const metricsPath = config.setMetricsJSONPath(
      path.join(dir, 'metrics.json'),
    );
    const first = new Metrics();
    first.addRunning();
    first.addRunning();
    first.addSuccessful(900);
    first.addError(300);
    const second = new Metrics();
    second.addRunning();
    second.addTimedout(900);
    second.addQueued();

    try {
      await writeFile(
        metricsPath,
        [first.get(), second.get()].map((m) => JSON.stringify(m)).join('\n'),
      );
      await start({ config });

      const res = await fetch(
        'http://localhost:3000/metrics/total?token=6R0W53R135510',
      );
      expect(res.headers.get('content-type')).to.equal(
        'application/json; charset=UTF-8',
      );
      expect(res.status).to.equal(200);
      expect(await res.json()).to.deep.equal({
        error: 1,
        estimatedMonthlyUnits: 12960,
        maxConcurrent: 2,
        maxTime: 900,
        meanTime: 750,
        minTime: 0,
        minutesOfMetricsAvailable: 10,
        queued: 1,
        rejected: 0,
        sessionTimes: [900, 300, 900],
        successful: 1,
        timedout: 1,
        totalTime: 2100,
        unhealthy: 0,
        units: 3,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('allows requests to /pressure', async () => {
    await start();

    await fetch('http://localhost:3000/pressure?token=6R0W53R135510').then(
      async (res) => {
        expect(res.headers.get('content-type')).to.equal(
          'application/json; charset=UTF-8',
        );
        expect(res.status).to.equal(200);
      },
    );
  });

  it('allows requests to /sessions', async () => {
    await start();

    await fetch('http://localhost:3000/sessions?token=6R0W53R135510').then(
      async (res) => {
        expect(res.headers.get('content-type')).to.equal(
          'application/json; charset=UTF-8',
        );
        expect(res.status).to.equal(200);
      },
    );
  });

  it('allows requests to /active', async () => {
    await start();

    await fetch('http://localhost:3000/active?token=6R0W53R135510').then(
      async (res) => {
        expect(res.headers.get('content-type')).to.equal(
          'text/plain; charset=UTF-8',
        );
        expect(res.status).to.equal(204);
      },
    );
  });

  it('allows HEAD requests to /active', async () => {
    await start();

    await fetch('http://localhost:3000/active?token=6R0W53R135510', {
      method: 'HEAD',
    }).then(async (res) => {
      expect(res.headers.get('content-type')).to.equal(
        'text/plain; charset=UTF-8',
      );
      expect(res.status).to.equal(204);
    });
  });

  it('allows requests to /kill', async () => {
    await start();

    await fetch('http://localhost:3000/kill/all?token=6R0W53R135510').then(
      async (res) => {
        expect(res.status).to.equal(204);
      },
    );
  });
  it('Throws an error trying to kill invalid session', async () => {
    await start();

    await fetch(
      `http://localhost:3000/kill/invalid-session?token=6R0W53R135510`,
    ).then(async (res) => {
      expect(res.status).to.equal(404);
    });
  });

  it('handles non-WebSocket upgrade requests (h2c) as normal HTTP', async () => {
    await start();

    await new Promise<http.IncomingMessage>((resolve, reject) => {
      http
        .get(
          'http://localhost:3000/config?token=6R0W53R135510',
          { headers: { Connection: 'Upgrade', Upgrade: 'h2c' } },
          resolve,
        )
        .on('error', reject);
    }).then(async (res) => {
      expect(res.statusCode).to.equal(200);
    });
  });
});
