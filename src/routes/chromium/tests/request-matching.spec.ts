import { Browserless, Config, Logger } from '@browserless.io/browserless';
import { expect } from 'chai';
import getPort from 'get-port';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { HTTPRequest } from 'puppeteer-core';
import Sinon from 'sinon';
import { createRequestHandler } from '../../../shared/request-interception.js';

describe('Request interception rules', () => {
  it('continues when the first matching rejection pattern is empty', async () => {
    const actions: string[] = [];
    const request = {
      isInterceptResolutionHandled: () => false,
      url: () => 'https://example.test/fixture',
      method: () => 'GET',
      resourceType: () => 'document',
      abort: async () => {
        actions.push('abort');
      },
      continue: async () => {
        actions.push('continue');
      },
    } as HTTPRequest;
    const handle = createRequestHandler(
      new Logger('test'),
      ['', 'fixture'],
      [],
      [],
    );

    await handle!(request);

    expect(actions).to.deep.equal(['continue']);
  });

  for (const [started, expected] of [
    [false, 'continue'],
    [true, 'abort'],
  ] as const) {
    it(`chooses ${expected} when the matcher ${started ? 'starts but times out' : 'never starts'}`, async () => {
      const worker = Sinon.stub(Worker.prototype, 'postMessage').callsFake(
        function (this: Worker, { started: signal }) {
          if (started) {
            Atomics.store(signal, 0, 1);
            this.emit('message', 'started');
          }
        },
      );
      try {
        const actions: string[] = [];
        const request = {
          isInterceptResolutionHandled: () => false,
          url: () => 'https://example.test/fixture',
          method: () => 'GET',
          resourceType: () => 'document',
          abort: async () => {
            actions.push('abort');
          },
          continue: async () => {
            actions.push('continue');
          },
        } as HTTPRequest;
        const handle = createRequestHandler(
          new Logger('test'),
          ['fixture(?=\\.html)'],
          [],
          [],
        );
        await handle!(request);
        expect(actions).to.deep.equal([expected]);
      } finally {
        worker.restore();
      }
    });
  }
});

describe('REST request matching', () => {
  let browserless: Browserless;
  let port: number;
  const routes = ['content', 'pdf', 'screenshot', 'scrape'];

  before(async () => {
    port = await getPort();
    const config = new Config();
    config.setPort(port);
    config.setConcurrent(8);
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

  it('rejects an overlong rejection pattern after an empty pattern', async () => {
    const response = await post('content', {
      html: '<p>local fixture</p>',
      rejectRequestPattern: ['', 'x'.repeat(201)],
    });
    expect(response.status).to.equal(400);
  });

  it('ignores malformed syntax after an empty rejection pattern', async () => {
    const response = await post('content', {
      url: 'http://render.test/fixture.html',
      rejectRequestPattern: ['', '['],
      requestInterceptors: [
        {
          pattern: 'fixture',
          response: { body: '<p>local fixture</p>', contentType: 'text/html' },
        },
      ],
    });
    expect(response.status).to.equal(200);
    expect(await response.text()).to.include('<p>local fixture</p>');
  });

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

  it('matches a JavaScript identity escape as a literal', async () => {
    for (const [path, expected] of [
      ['public', 'ordinary override'],
      ['About', 'literal override'],
    ]) {
      const response = await post('content', {
        url: `http://render.test/${path}`,
        requestInterceptors: [
          {
            pattern: '\\A',
            response: {
              body: '<p>literal override</p>',
              contentType: 'text/html',
            },
          },
          {
            pattern: 'render.test',
            response: {
              body: '<p>ordinary override</p>',
              contentType: 'text/html',
            },
          },
        ],
      });
      expect(response.status).to.equal(200);
      expect(await response.text()).to.include(`<p>${expected}</p>`);
    }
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

  it('loads every image with ordinary rejection patterns across concurrent renders', async function () {
    this.timeout(60_000);
    const images = 300;
    await Promise.all(
      Array.from({ length: 8 }, async (_, render) => {
        const html = Array.from(
          { length: images },
          (_, image) =>
            `<img src="http://render.test/${render}/${image}.png" onload="this.dataset.loaded = 'yes'">`,
        ).join('');
        const response = await post('content', {
          html,
          gotoOptions: { waitUntil: 'load' },
          rejectRequestPattern: ['\\.css$', 'ads?\\.'],
          requestInterceptors: [
            {
              pattern: 'png',
              response: {
                body: 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
                contentType: 'image/gif',
              },
            },
          ],
        });
        expect(response.status).to.equal(200);
        const markup = await response.text();
        expect(markup.match(/data-loaded="yes"/g)?.length ?? 0).to.equal(
          images,
        );
      }),
    );
  });
});
