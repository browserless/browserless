import {
  BadRequest,
  Config,
  Forbidden,
  Logger,
  NetworkRangeSet,
} from '@browserless.io/browserless';
import { expect } from 'chai';
import dns from 'node:dns/promises';
import sinon from 'sinon';
import type { ServerResponse } from 'http';
import type { BrowserInstance, Request } from '@browserless.io/browserless';

import ContentRoute from './content.http.js';
import PdfRoute from './pdf.http.js';
import ScrapeRoute from './scrape.http.js';
import ScreenshotRoute from './screenshot.http.js';
import { validateTagOptions } from './tag-options.js';

const PRIVATE_RANGES: NetworkRangeSet = {
  ipv4Prefixes: ['127.', '169.254.'],
  ipv6Prefixes: ['::1', '::ffff:'],
  protocols: ['ftp://'],
  hostnames: ['localhost'],
};

class RestrictedConfig extends Config {
  public override getBlockedNetworkRanges(): NetworkRangeSet {
    return PRIVATE_RANGES;
  }
}

describe('validateTagOptions', () => {
  it('allows valid content and url entries', () => {
    const config = new Config();
    expect(() =>
      validateTagOptions(
        {
          addStyleTag: [
            { content: 'body { color: red; }' },
            { url: 'https://example.com/style.css' },
          ],
          addScriptTag: [
            { content: 'window.ready = true;' },
            { url: 'https://example.com/app.js' },
          ],
        },
        config,
      ),
    ).to.not.throw();
  });

  it('rejects addStyleTag entries containing a path option', () => {
    const config = new Config();
    expect(() =>
      validateTagOptions(
        { addStyleTag: [{ path: '/etc/passwd' }] },
        config,
      ),
    ).to.throw(BadRequest, '"path" option is not allowed in "addStyleTag".');
  });

  it('rejects addScriptTag entries containing a path option', () => {
    const config = new Config();
    expect(() =>
      validateTagOptions(
        { addScriptTag: [{ path: '/etc/passwd' }] },
        config,
      ),
    ).to.throw(BadRequest, '"path" option is not allowed in "addScriptTag".');
  });

  it('rejects empty string path values as well', () => {
    const config = new Config();
    expect(() =>
      validateTagOptions({ addStyleTag: [{ path: '' }] }, config),
    ).to.throw(BadRequest);
    expect(() =>
      validateTagOptions({ addScriptTag: [{ path: '' }] }, config),
    ).to.throw(BadRequest);
  });

  it('blocks file:// URLs in addStyleTag and addScriptTag when ALLOW_FILE_PROTOCOL is false', () => {
    const config = new Config();
    config.setAllowFileProtocol(false);

    expect(() =>
      validateTagOptions(
        { addStyleTag: [{ url: 'file:///etc/passwd' }] },
        config,
      ),
    ).to.throw(Forbidden);

    expect(() =>
      validateTagOptions(
        { addScriptTag: [{ url: 'file:///etc/passwd' }] },
        config,
      ),
    ).to.throw(Forbidden);
  });

  it('allows file:// URLs in tag url entries when ALLOW_FILE_PROTOCOL is true', () => {
    const config = new Config();
    config.setAllowFileProtocol(true);

    expect(() =>
      validateTagOptions(
        {
          addStyleTag: [{ url: 'file:///tmp/style.css' }],
          addScriptTag: [{ url: 'file:///tmp/script.js' }],
        },
        config,
      ),
    ).to.not.throw();
  });

  it('blocks private network range URLs in addStyleTag and addScriptTag', () => {
    const config = new RestrictedConfig();

    expect(() =>
      validateTagOptions(
        { addStyleTag: [{ url: 'http://169.254.169.254/latest/meta-data/' }] },
        config,
      ),
    ).to.throw(Forbidden);

    expect(() =>
      validateTagOptions(
        { addScriptTag: [{ url: 'http://127.0.0.1:8080/internal.js' }] },
        config,
      ),
    ).to.throw(Forbidden);
  });

  it('resolves document-relative tag URLs against body.url before checking blocklists', () => {
    const config = new RestrictedConfig();

    expect(() =>
      validateTagOptions(
        {
          url: 'https://example.com/docs/page',
          addStyleTag: [{ url: '/assets/app.css' }, { url: './theme.css' }],
          addScriptTag: [{ url: '../js/app.js' }],
        },
        config,
      ),
    ).to.not.throw();

    expect(() =>
      validateTagOptions(
        {
          url: 'https://example.com/docs/page',
          addStyleTag: [{ url: '//169.254.169.254/latest/meta-data/' }],
        },
        config,
      ),
    ).to.throw(Forbidden);

    expect(() =>
      validateTagOptions(
        {
          url: 'https://example.com/docs/page',
          addScriptTag: [{ url: '//127.0.0.1:8080/internal.js' }],
        },
        config,
      ),
    ).to.throw(Forbidden);
  });

  it('resolves document-relative tag URLs against the first <base href> in HTML-only requests', () => {
    const config = new RestrictedConfig();
    config.setAllowFileProtocol(false);

    // Allowed relative path resolved against first <base href> (skipping comments and target-only <base>)
    expect(() =>
      validateTagOptions(
        {
          html: '<!-- <base href="http://169.254.169.254/"> --><head><base target="_blank"><base href="https://example.com/app/"><base href="http://127.0.0.1/"></head>',
          addStyleTag: [{ url: 'styles/main.css' }],
          addScriptTag: [{ url: '/js/app.js' }],
        },
        config,
      ),
    ).to.not.throw();

    // Blocked private network range via <base href>
    expect(() =>
      validateTagOptions(
        {
          html: '<html><head><base href="http://169.254.169.254/latest/"></head></html>',
          addStyleTag: [{ url: 'meta-data/' }],
        },
        config,
      ),
    ).to.throw(Forbidden);

    // Blocked file:// scheme via <base href> when ALLOW_FILE_PROTOCOL is false
    expect(() =>
      validateTagOptions(
        {
          html: '<html><head><base href="file:///etc/"></head></html>',
          addScriptTag: [{ url: 'passwd' }],
        },
        config,
      ),
    ).to.throw(Forbidden);
  });

  it('decodes HTML5 named entities (such as &period; and &sol;) in <base href>', () => {
    const config = new RestrictedConfig();
    config.setAllowFileProtocol(false);

    expect(() =>
      validateTagOptions(
        {
          html: '<html><head><base href="http://169&period;254&period;169&period;254/latest/"></head></html>',
          addStyleTag: [{ url: 'meta-data/' }],
        },
        config,
      ),
    ).to.throw(Forbidden);

    expect(() =>
      validateTagOptions(
        {
          html: '<html><head><base href="file&colon;&sol;&sol;&sol;etc&sol;"></head></html>',
          addScriptTag: [{ url: 'passwd' }],
        },
        config,
      ),
    ).to.throw(Forbidden);
  });

  it('ignores <base>-like text inside textarea, title, template, and quoted attributes', () => {
    const config = new RestrictedConfig();

    expect(() =>
      validateTagOptions(
        {
          html: [
            '<html><head>',
            '<title><base href="http://169.254.169.254/"></title>',
            `<meta content="<base href='http://127.0.0.1/'>">`,
            '<template><base href="http://169.254.169.254/"></template>',
            '<base href="https://example.com/app/">',
            '</head><body>',
            '<textarea><base href="http://169.254.169.254/"></textarea>',
            '</body></html>',
          ].join(''),
          addStyleTag: [{ url: 'styles/main.css' }],
        },
        config,
      ),
    ).to.not.throw();

    // A real <base> with '>' inside an earlier quoted attribute must still be detected and blocked
    expect(() =>
      validateTagOptions(
        {
          html: '<html><head><textarea><base href="https://example.com/"></textarea><base title="a>b" href="http://169.254.169.254/latest/"></head></html>',
          addStyleTag: [{ url: 'meta-data/' }],
        },
        config,
      ),
    ).to.throw(Forbidden);
  });
});

describe('REST navigation address policy', () => {
  it('rejects a blocked resolver result before creating a page', async () => {
    const config = new RestrictedConfig();
    const route = new ContentRoute(
      undefined as never,
      config,
      undefined as never,
      undefined as never,
      undefined as never,
      null,
      undefined as never,
    );
    const browser = {
      getConfig: () => config,
      newPage: async () => {
        throw new Error('Navigation reached page creation');
      },
    } as unknown as BrowserInstance;
    const req = {
      headers: {},
      body: { url: 'https://navigation.test/' },
    } as Request;
    const res = { setHeader: () => res } as unknown as ServerResponse;
    const lookup = sinon.stub(dns, 'lookup').value(async () => [
      { address: '192.0.2.1', family: 4 },
      { address: '127.0.0.2', family: 4 },
    ]);
    try {
      const result = await route
        .handler(req, res, new Logger('test'), browser)
        .catch((error: unknown) => error);
      expect(result).to.be.instanceOf(Forbidden);
    } finally {
      lookup.restore();
    }
  });
});

describe('REST routes reject addStyleTag/addScriptTag path before launching a page', () => {
  const routes = [
    { name: 'content', Route: ContentRoute, extraBody: {} },
    { name: 'pdf', Route: PdfRoute, extraBody: {} },
    { name: 'screenshot', Route: ScreenshotRoute, extraBody: {} },
    {
      name: 'scrape',
      Route: ScrapeRoute,
      extraBody: { elements: [{ selector: 'body' }] },
    },
  ];

  for (const { name, Route, extraBody } of routes) {
    for (const field of ['addStyleTag', 'addScriptTag'] as const) {
      it(`${name} route rejects ${field}[].path with BadRequest before calling browser.newPage()`, async () => {
        const config = new Config();
        const route = new Route(
          undefined as never,
          config,
          undefined as never,
          undefined as never,
          undefined as never,
          null,
          undefined as never,
        );
        let newPageCalled = false;

        const fakeBrowser = {
          getConfig: () => config,
          newPage: async () => {
            newPageCalled = true;
            throw new Error('newPage should not be called');
          },
        } as unknown as BrowserInstance;

        const fakeReq = {
          headers: { accept: '*/*' },
          body: {
            html: '<html><body>hi</body></html>',
            [field]: [{ path: '/etc/passwd' }],
            ...extraBody,
          },
        } as unknown as Request;

        const fakeRes = {
          setHeader: () => fakeRes,
        } as unknown as ServerResponse;

        const fakeLogger = {
          debug: () => {},
          info: () => {},
          warn: () => {},
          error: () => {},
          trace: () => {},
        } as unknown as Logger;

        let caught: unknown;
        try {
          await route.handler(fakeReq, fakeRes, fakeLogger, fakeBrowser);
        } catch (err) {
          caught = err;
        }

        expect(caught).to.be.instanceOf(BadRequest);
        expect(newPageCalled).to.equal(false);
      });
    }
  }
});
