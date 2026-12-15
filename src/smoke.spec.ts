import {
  Browserless,
  ChromeCDP,
  ChromiumCDP,
  Config,
  EdgeCDP,
  FirefoxPlaywright,
  WebKitPlaywright,
  availableBrowsers,
} from '@browserless.io/browserless';
import { expect } from 'chai';
import getPort from 'get-port';
import { readdir } from 'node:fs/promises';
import { firefox, webkit } from 'playwright-core';
import puppeteer from 'puppeteer-core';

const token = 'smoke-token';
const pageURL = 'https://example.com';

const cdp = [
  {
    browser: ChromeCDP,
    bql: '/chrome/bql',
    http: '/chrome/content',
    ws: '/chrome',
  },
  {
    browser: ChromiumCDP,
    bql: '/chromium/bql',
    http: '/chromium/content',
    ws: '/chromium',
  },
  {
    browser: EdgeCDP,
    bql: '/edge/bql',
    http: '/edge/content',
    ws: '/edge',
  },
] as const;

const playwrightBrowsers = [
  {
    browser: FirefoxPlaywright,
    connect: (url: string) => firefox.connect(url),
    ws: '/playwright/firefox',
  },
  {
    browser: WebKitPlaywright,
    connect: (url: string) => webkit.connect(url),
    ws: '/playwright/webkit',
  },
] as const;

const post = (port: number, pathname: string, body: unknown, authed = false) =>
  fetch(
    `http://127.0.0.1:${port}${pathname}${authed ? `?token=${token}` : ''}`,
    {
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    },
  );

describe('Image smoke @smoke', function () {
  this.timeout(60_000);
  let browserless: Browserless;
  let port = 0;

  before(async function () {
    this.timeout(30_000);
    port = await getPort();
    const config = new Config();
    config.setToken(token);
    config.setPort(port);
    browserless = new Browserless({ config });
    // Startup throws when a shipped route needs a browser this image does
    // not have, which is how an extra /chromium/bql route fails the build.
    await browserless.start();
  });

  after(async () => {
    await browserless?.stop();
  });

  it('boots with the route set for the browsers in this image', async () => {
    const installed = await availableBrowsers;
    const dirs = await readdir(new Config().getRoutes()).catch(() => []);
    for (const family of cdp) {
      const response = await post(port, family.bql, {
        query: '{ capabilities }',
      });
      const wanted = installed.includes(family.browser) ? 401 : 404;
      expect(
        response.status,
        `${family.bql} with route directories ${dirs.join(', ')}`,
      ).to.equal(wanted);
    }
  });

  for (const family of cdp) {
    it(`connects ${family.browser.name} over WebSocket and loads a page`, async function () {
      if (!(await availableBrowsers).includes(family.browser)) {
        return this.skip();
      }
      const browser = await puppeteer.connect({
        browserWSEndpoint: `ws://127.0.0.1:${port}${family.ws}?token=${token}`,
      });
      try {
        const page = await browser.newPage();
        await page.goto(pageURL, {
          timeout: 20_000,
          waitUntil: 'domcontentloaded',
        });
        expect(await page.title()).to.be.a('string');
      } finally {
        await browser.close();
      }
    });
  }

  for (const family of playwrightBrowsers) {
    it(`connects ${family.browser.name} over WebSocket and loads a page`, async function () {
      if (!(await availableBrowsers).includes(family.browser)) {
        return this.skip();
      }
      const browser = await family.connect(
        `ws://127.0.0.1:${port}${family.ws}?token=${token}`,
      );
      try {
        const page = await (await browser.newContext()).newPage();
        await page.goto(pageURL, {
          timeout: 20_000,
          waitUntil: 'domcontentloaded',
        });
        expect(await page.title()).to.be.a('string');
      } finally {
        await browser.close();
      }
    });
  }

  it('makes one Chromium HTTP content call', async function () {
    const installed = await availableBrowsers;
    const family = cdp.find((item) => installed.includes(item.browser));
    if (!family) return this.skip();
    const response = await post(
      port,
      family.http,
      { html: '<!doctype html><title>smoke</title><p>ok</p>' },
      true,
    );
    expect(response.status).to.equal(200);
    expect(await response.text()).to.include('ok');
  });
});
