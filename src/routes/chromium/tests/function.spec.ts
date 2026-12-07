import {
  BeforeRequest,
  BrowserManager,
  Browserless,
  Config,
  FileSystem,
  Hooks,
  Logger,
  Metrics,
} from '@browserless.io/browserless';
import { expect } from 'chai';
import { AddressInfo, createServer } from 'net';
import Sinon from 'sinon';

describe('/chromium/function API', function () {
  let browserless: Browserless;

  const start = ({
    config = new Config(),
    metrics = new Metrics(),
  }: { config?: Config; metrics?: Metrics } = {}) => {
    browserless = new Browserless({ config, metrics });
    return browserless.start();
  };

  afterEach(async () => {
    await browserless.stop();
  });

  for (const [route, override, credential] of [
    ['function', false, 'request-credential'],
    ['function', true, 'runner+credential'],
    ['download', true, 'runner+credential'],
  ] as const) {
    it(`uses the ${override ? 'manager-provided' : 'default'} connect credential for /${route}`, async () => {
      const reservation = createServer();
      await new Promise<void>((resolve) => reservation.listen(0, resolve));
      const { port } = reservation.address() as AddressInfo;
      await new Promise<void>((resolve) => reservation.close(() => resolve()));
      const config = new Config();
      config.setPort(port);
      if (!override) config.setToken('request-credential');

      const credentials: (string | undefined)[] = [];
      const hooks = new (class extends Hooks {
        async before(args: BeforeRequest) {
          const url = new URL(args.req.url ?? '', 'http://localhost');
          if (url.pathname.startsWith('/function/connect/')) {
            credentials.push(
              args.req.headers.authorization?.slice('Bearer '.length),
            );
          }
          return super.before(args);
        }
      })();
      const browserManager = override
        ? new (class extends BrowserManager {
            async getFunctionConnectToken() {
              return 'runner+credential';
            }
          })(config, hooks, new FileSystem(config))
        : undefined;
      browserless = new Browserless({ config, hooks, browserManager });
      await browserless.start();

      const trace = Sinon.spy(Logger.prototype, 'trace');
      try {
        const response = await fetch(
          `http://localhost:${port}/chromium/${route}?token=request-credential`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/javascript' },
            body:
              route === 'function'
                ? `export default async () => 'ok'`
                : `export default async ({ page }) => page.evaluate(() => {
                const anchor = document.createElement('a');
                anchor.href = 'data:text/plain,ok';
                anchor.download = 'result.txt';
                document.body.append(anchor);
                anchor.click();
              })`,
          },
        );
        expect(response.status).to.equal(200);
        expect((await response.text()).trim()).to.equal('ok');
        expect(credentials).to.deep.equal([credential]);
        const messages = trace.args.flat().join('\n');
        expect(messages).to.include('/function.js: executing puppeteer code.');
        expect(messages).not.to.include(credential);
        expect(messages).not.to.include(encodeURIComponent(credential));
      } finally {
        trace.restore();
      }
    });
  }

  it('runs functions', async () => {
    const config = new Config();
    config.setToken('browserless');
    const metrics = new Metrics();
    await start({ config, metrics });
    const body = {
      code: `export default async function ({ page }) {
        return Promise.resolve({
          data: "ok",
          type: "application/text",
        });
      }`,
      context: {},
    };

    await fetch('http://localhost:3000/chromium/function?token=browserless', {
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json; charset=utf-8',
      },
      method: 'POST',
    }).then(async (res) => {
      const json = await res.json();

      expect(json).to.have.property('data');
      expect(json.data).to.equal('ok');
      expect(res.status).to.equal(200);
    });
  });

  it('runs "application/javascript" functions', async () => {
    const config = new Config();
    config.setToken('browserless');
    const metrics = new Metrics();
    await start({ config, metrics });
    const body = `export default async function ({ page }) {
      return Promise.resolve({
        data: "ok",
        type: "application/text",
      });
    }`;

    await fetch('http://localhost:3000/chromium/function?token=browserless', {
      body,
      headers: { 'Content-Type': 'application/javascript' },
      method: 'POST',
    }).then(async (res) => {
      const json = await res.json();
      expect(json).to.have.property('data');
      expect(json.data).to.equal('ok');
      expect(json.type).to.equal('application/text');
      expect(res.status).to.equal(200);
    });
  });

  it('runs functions that import libraries', async () => {
    const config = new Config();
    config.setToken('browserless');
    const metrics = new Metrics();
    await start({ config, metrics });
    const body = {
      code: `
      import 'https://code.jquery.com/jquery-3.6.0.min.js';
      export default async function ({ page }) {
        return Promise.resolve({
          data: typeof window.jQuery,
        });
      }`,
      context: {},
    };

    await fetch('http://localhost:3000/chromium/function?token=browserless', {
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json',
      },
      method: 'POST',
    }).then(async (res) => {
      const json = await res.json();

      expect(json).to.have.property('data');
      expect(json.data).to.equal('function');
      expect(res.status).to.equal(200);
    });
  });

  it('runs functions with custom return types', async () => {
    const config = new Config();
    config.setToken('browserless');
    const metrics = new Metrics();
    await start({ config, metrics });
    const body = {
      code: `
      export default async function ({ page }) {
        return Promise.resolve({
          data: {
            status: 'ok',
          },
        });
      }`,
      context: {},
    };

    await fetch('http://localhost:3000/chromium/function?token=browserless', {
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json',
      },
      method: 'POST',
    }).then(async (res) => {
      const json = await res.json();

      expect(res.headers.get('content-type')).to.equal(
        `application/json; charset=UTF-8`,
      );
      expect(json).to.have.property('data');
      expect(res.status).to.equal(200);
    });
  });

  it('times out requests', async () => {
    const config = new Config();
    config.setToken('browserless');
    const metrics = new Metrics();
    await start({ config, metrics });
    const body = {
      code: `export default async function ({ page }) {
        return Promise.resolve({
          data: "ok",
          type: "application/text",
        });
      }`,
      context: {},
    };

    await fetch(
      'http://localhost:3000/chromium/function?token=browserless&timeout=10',
      {
        body: JSON.stringify(body),
        headers: {
          'content-type': 'application/json',
        },
        method: 'POST',
      },
    ).then((res) => {
      expect(res.status).to.equal(408);
    });
  });

  it('rejects requests with bad content-types', async () => {
    const config = new Config();
    config.setConcurrent(0);
    config.setQueued(0);
    config.setToken('browserless');
    const metrics = new Metrics();
    await start({ config, metrics });

    const body = {
      code: `export default async function ({ page }) {
        return Promise.resolve({
          data: "ok",
          type: "application/text",
        });
      }`,
      context: {},
    };

    await fetch('http://localhost:3000/chromium/function?token=browserless', {
      body: JSON.stringify(body),
      headers: {
        'content-type': 'joelson',
      },
      method: 'POST',
    }).then(async (res) => {
      return expect(res.status).to.equal(404);
    });
  });

  it('rejects requests with 429', async () => {
    const config = new Config();
    config.setConcurrent(0);
    config.setQueued(0);
    config.setToken('browserless');
    const metrics = new Metrics();
    await start({ config, metrics });

    const body = {
      code: `export default async function ({ page }) {
        return Promise.resolve({
          data: "ok",
          type: "application/text",
        });
      }`,
      context: {},
    };

    await fetch('http://localhost:3000/chromium/function?token=browserless', {
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json',
      },
      method: 'POST',
    }).then(async (res) => {
      return expect(res.status).to.equal(429);
    });
  });

  it('rejects requests that are unauthorized', async () => {
    const config = new Config();
    config.setToken('browserless');
    const metrics = new Metrics();
    await start({ config, metrics });

    const body = {
      code: `export default async function ({ page }) {
        return Promise.resolve({
          data: "ok",
          type: "application/text",
        });
      }`,
      context: {},
    };

    await fetch('http://localhost:3000/chromium/function?token=bless', {
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json',
      },
      method: 'POST',
    }).then(async (res) => {
      return expect(res.status).to.equal(401);
    });
  });

  it('allows requests without token when auth token is not set', async () => {
    const config = new Config();
    const metrics = new Metrics();
    await start({ config, metrics });

    const body = {
      code: `export default async function ({ page }) {
        return Promise.resolve({
          data: "ok",
          type: "application/text",
        });
      }`,
      context: {},
    };

    await fetch('http://localhost:3000/chromium/function', {
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json',
      },
      method: 'POST',
    }).then(async (res) => {
      const json = await res.json();

      expect(json).to.have.property('data');
      expect(json.data).to.equal('ok');
      expect(res.status).to.equal(200);
    });
  });

  it('allows nested objects and arrays in context', async () => {
    const config = new Config();
    config.setToken('browserless');
    const metrics = new Metrics();
    await start({ config, metrics });
    const body = {
      code: `export default async function ({ context }) {
        return Promise.resolve({
          data: context,
          type: "application/json",
        });
      }`,
      context: {
        role: 'admin',
        expiry: 3600,
        is_active: true,
        otp: null,
        email_webhook_info: {
          url: 'https://example.com/webhook',
          headers: { authorization: 'Bearer token' },
        },
        tags: ['a', 'b', 'c'],
      },
    };

    await fetch('http://localhost:3000/chromium/function?token=browserless', {
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json',
      },
      method: 'POST',
    }).then(async (res) => {
      expect(res.status).to.equal(200);
      const json = await res.json();
      expect(json.data).to.deep.equal(body.context);
    });
  });

  it('allows --proxy-server query parameter', async () => {
    const config = new Config();
    config.setToken('browserless');
    const metrics = new Metrics();
    await start({ config, metrics });
    const body = {
      code: `export default async function ({ page }) {
        return Promise.resolve({
          data: "ok",
          type: "application/text",
        });
      }`,
      context: {},
    };

    await fetch(
      'http://localhost:3000/chromium/function?--proxy-server=test.proxy.com:8080&token=browserless',
      {
        body: JSON.stringify(body),
        headers: {
          'content-type': 'application/json',
        },
        method: 'POST',
      },
    ).then(async (res) => {
      const json = await res.json();
      expect(json).to.have.property('data');
      expect(json.data).to.equal('ok');
      expect(res.status).to.equal(200);
    });
  });

  it('runs functions when behind an unreachable external load-balancer URL', async () => {
    const config = new Config();
    config.setToken('browserless');
    // Simulate a worker behind an LB that prefixes traffic with an encrypted
    // /e/<hex> segment. The host is intentionally unreachable so that any
    // attempt to route the internal /function/connect WebSocket through the
    // external address (instead of the local server) will fail.
    config.setExternalAddress(
      'http://test-external.invalid:9999/e/abc123def456',
    );
    const metrics = new Metrics();
    await start({ config, metrics });
    const body = {
      code: `export default async function ({ page }) {
        return Promise.resolve({
          data: "ok",
          type: "application/text",
        });
      }`,
      context: {},
    };

    await fetch('http://localhost:3000/chromium/function?token=browserless', {
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json; charset=utf-8',
      },
      method: 'POST',
    }).then(async (res) => {
      const json = await res.json();

      expect(json).to.have.property('data');
      expect(json.data).to.equal('ok');
      expect(res.status).to.equal(200);
    });
  });

  it('runs functions when behind an HTTPS external load-balancer URL', async () => {
    const config = new Config();
    config.setToken('browserless');
    // With an HTTPS external address, navigating the in-page client to the
    // external URL would make the page a secure context, which then forbids
    // an in-page WebSocket to ws://localhost:<port> as mixed content. The
    // handler must therefore navigate the page via the local server address
    // so the page origin matches the in-page WebSocket origin.
    config.setExternalAddress(
      'https://test-external.invalid:9999/e/abc123def456',
    );
    const metrics = new Metrics();
    await start({ config, metrics });
    const body = {
      code: `export default async function ({ page }) {
        return Promise.resolve({
          data: "ok",
          type: "application/text",
        });
      }`,
      context: {},
    };

    await fetch('http://localhost:3000/chromium/function?token=browserless', {
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json; charset=utf-8',
      },
      method: 'POST',
    }).then(async (res) => {
      const json = await res.json();

      expect(json).to.have.property('data');
      expect(json.data).to.equal('ok');
      expect(res.status).to.equal(200);
    });
  });

  it('runs functions behind a proxy that sets its own Authorization header when TOKEN_HEADER is set (#5636)', async () => {
    const config = new Config();
    config.setToken('browserless');
    config.setTokenHeader('x-browserless-token');
    const metrics = new Metrics();
    await start({ config, metrics });
    const body = {
      code: `export default async function ({ page }) {
        return Promise.resolve({
          data: "ok",
          type: "application/text",
        });
      }`,
      context: {},
    };

    await fetch('http://localhost:3000/chromium/function?token=browserless', {
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json',
        Authorization: 'Bearer unrelated-proxy-value',
      },
      method: 'POST',
    }).then(async (res) => {
      const json = await res.json();
      expect(json).to.have.property('data');
      expect(json.data).to.equal('ok');
      expect(res.status).to.equal(200);
    });
  });

  it('allows header-only authorization, forwarding it for the internal reconnect', async () => {
    const config = new Config();
    config.setToken('browserless');
    const metrics = new Metrics();
    await start({ config, metrics });
    const body = {
      code: `export default async function ({ page }) {
        return Promise.resolve({
          data: "ok",
          type: "application/text",
        });
      }`,
      context: {},
    };

    await fetch('http://localhost:3000/chromium/function', {
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json',
        Authorization: 'Bearer browserless',
      },
      method: 'POST',
    }).then(async (res) => {
      const json = await res.json();
      expect(json).to.have.property('data');
      expect(json.data).to.equal('ok');
      expect(res.status).to.equal(200);
    });
  });

  it('forwards a special-character query token unchanged for the internal reconnect', async () => {
    const config = new Config();
    const specialToken = 'bl&ess=1';
    config.setToken(specialToken);
    const metrics = new Metrics();
    await start({ config, metrics });
    const body = {
      code: `export default async function ({ page }) {
        return Promise.resolve({
          data: "ok",
          type: "application/text",
        });
      }`,
      context: {},
    };

    await fetch(
      `http://localhost:3000/chromium/function?token=${encodeURIComponent(specialToken)}`,
      {
        body: JSON.stringify(body),
        headers: {
          'content-type': 'application/json',
        },
        method: 'POST',
      },
    ).then(async (res) => {
      const json = await res.json();
      expect(json).to.have.property('data');
      expect(json.data).to.equal('ok');
      expect(res.status).to.equal(200);
    });
  });
});
