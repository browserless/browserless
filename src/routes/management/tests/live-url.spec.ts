import { Browserless, Config, Metrics } from '@browserless.io/browserless';
import { WebSocket } from 'ws';
import { expect } from 'chai';
import { get } from 'node:http';
import getPort from 'get-port';
import { once } from 'node:events';

const token = 'local-live-url-token';
const id = '0123456789abcdef0123456789abcdef';

describe('Live URL management APIs', function () {
  let browserless: Browserless | undefined;
  let host: string;

  const start = async (enabled?: string) => {
    const original = process.env.ENABLE_LIVE_URL;
    if (enabled === undefined) delete process.env.ENABLE_LIVE_URL;
    else process.env.ENABLE_LIVE_URL = enabled;
    const config = new Config();
    if (original === undefined) delete process.env.ENABLE_LIVE_URL;
    else process.env.ENABLE_LIVE_URL = original;

    config.setToken(token);
    config.setPort(await getPort());
    host = `localhost:${config.getPort()}`;
    browserless = new Browserless({ config, metrics: new Metrics() });
    await browserless.start();
  };

  const request = (method: string, path: string, query = `?token=${token}`) =>
    fetch(`http://${host}${path}${query}`, { method });

  const requests = [
    ['GET', '/browser/x/pages'],
    ['POST', '/browser/x/live'],
    ['GET', `/browser/x/live/${id}`],
    ['DELETE', `/browser/x/live/${id}`],
  ] as const;

  afterEach(async () => {
    await browserless?.stop();
    browserless = undefined;
  });

  for (const value of [undefined, 'false']) {
    it(`does not exist with ENABLE_LIVE_URL=${value}`, async () => {
      await start(value);
      for (const [method, path] of [
        ...requests,
        ['GET', '/live/'],
        ['GET', '/live'],
        ['GET', '/live/index.html'],
      ] as const) {
        const { status } = await request(method, path);
        expect(status, `${method} ${path}`).to.equal(404);
      }
      const socket = new WebSocket(`ws://${host}/live/${id}`);
      const [error] = await once(socket, 'error');
      expect(error.message).to.equal('Unexpected server response: 404');
    });
  }

  it('requires the token for everything but the viewer', async () => {
    await start('true');
    for (const [method, path] of requests) {
      for (const query of ['', '?token=wrong']) {
        const { status } = await request(method, path, query);
        expect(status, `${method} ${path}${query}`).to.equal(401);
      }
    }
    expect((await request('GET', '/live/', '')).status).to.equal(200);
  });

  it('answers 404 for a browser that is not running', async () => {
    await start('true');
    for (const [method, path] of requests) {
      const response = await request(method, path);
      expect(response.status, `${method} ${path}`).to.equal(404);
      expect(await response.text()).to.include(
        'Browser ID "x" is not currently running.',
      );
    }
  });

  it('serves one static viewer page for every link', async () => {
    await start('true');
    const pages = await Promise.all(
      ['', `?i=${id}`, '?i=<script>'].map(async (query) => {
        const response = await request('GET', '/live/', query);
        expect(response.status).to.equal(200);
        const { headers } = response;
        expect(headers.get('content-type')).to.equal(
          'text/html; charset=utf-8',
        );
        expect(headers.get('cache-control')).to.equal('no-store');
        expect(headers.get('referrer-policy')).to.equal('no-referrer');
        expect(headers.get('x-content-type-options')).to.equal('nosniff');
        return response.text();
      }),
    );
    expect(new Set(pages).size).to.equal(1);
    expect(pages[0]).to.not.match(/https?:\/\//);
    expect(pages[0]).to.not.match(/<(script|link|img|iframe)[^>]+src=/);
  });

  it('serves the viewer page at its own path only', async () => {
    await start('true');
    const { hostname, port } = new URL(`http://${host}`);
    // Not fetch(), which changes some of these paths.
    const statusOf = async (path: string) => {
      const [response] = await once(get({ hostname, port, path }), 'response');
      response.resume();
      return response.statusCode;
    };
    for (const path of ['/live', '/live/', `/live/?i=${id}`]) {
      expect(await statusOf(path), path).to.equal(200);
    }
    for (const path of ['//x/live', '//x/live/', '/\\x/live', '/x/live/']) {
      expect(await statusOf(path), path).to.equal(404);
    }
  });

  it('tells the viewer that a link is not valid', async () => {
    await start('true');
    for (const path of [`/live/${id}`, '/live/x']) {
      const socket = new WebSocket(`ws://${host}${path}`);
      const [data] = await once(socket, 'message');
      expect(JSON.parse(String(data))).to.deep.equal({
        type: 'ended',
        reason: 'notFound',
      });
      const [code] = await once(socket, 'close');
      expect(code).to.equal(1000);
    }
  });
});
