import { Browserless, Config } from '@browserless.io/browserless';
import { expect } from 'chai';
import getPort from 'get-port';
import { fileURLToPath } from 'node:url';

describe('REST request matching', () => {
  let browserless: Browserless;
  let port: number;
  const routes = ['content', 'pdf', 'screenshot', 'scrape'];

  before(async () => {
    port = await getPort();
    const config = new Config();
    config.setPort(port);
    config.setRoutes(fileURLToPath(new URL('.', import.meta.url)));
    config.setToken('browserless');
    browserless = new Browserless({ config });
    for (const route of routes) {
      browserless.addHTTPRoute(
        fileURLToPath(new URL(`../http/${route}.post.js`, import.meta.url)),
      );
    }
    await browserless.start();
  });

  after(async () => {
    await browserless.stop();
  });

  const post = (route: string, body: object) =>
    fetch(`http://localhost:${port}/chromium/${route}?token=browserless`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  for (const route of routes) {
    it(`rejects malformed request patterns in /${route}`, async () => {
      for (const rules of [
        { rejectRequestPattern: ['['] },
        { requestInterceptors: [{ pattern: '[', response: {} }] },
      ]) {
        const response = await post(route, {
          html: '<p>local fixture</p>',
          ...(route === 'scrape' ? { elements: [{ selector: 'p' }] } : {}),
          ...rules,
        });
        expect(
          response.status,
          rules.rejectRequestPattern ? 'reject pattern' : 'response pattern',
        ).to.equal(400);
      }
    });
  }

  it('serves the first matching response with a JavaScript lookaround', async () => {
    const response = await post('content', {
      url: 'http://render.test/fixture.html',
      requestInterceptors: [
        {
          pattern: 'fixture(?=\\.html)',
          response: { body: '<p>first override</p>', contentType: 'text/html' },
        },
        {
          pattern: 'fixture',
          response: {
            body: '<p>second override</p>',
            contentType: 'text/html',
          },
        },
      ],
    });
    expect(response.status).to.equal(200);
    expect(await response.text()).to.include('<p>first override</p>');
  });

  it('rejects a request before considering response overrides', async () => {
    const response = await post('content', {
      html: '<script src="http://render.test/fixture.js" onerror="document.body.dataset.blocked = true" defer></script><p>local fixture</p>',
      rejectRequestPattern: ['fixture(?=\\.js)'],
      requestInterceptors: [
        {
          pattern: 'fixture',
          response: {
            body: 'document.body.dataset.blocked = false;',
            contentType: 'application/javascript',
          },
        },
      ],
      gotoOptions: { waitUntil: 'load' },
    });
    expect(response.status).to.equal(200);
    expect(await response.text()).to.include('data-blocked="true"');
  });
});
