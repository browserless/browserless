import { type AddressInfo, createServer as createProbe } from 'node:net';
import {
  type Browser,
  type Dialog,
  type Page,
  type Viewport,
  connect,
} from 'puppeteer-core';
import {
  BrowserPage,
  Browserless,
  Config,
  LiveURLCreated,
  Metrics,
  sleep,
} from '@browserless.io/browserless';
import { type ChildProcess, spawn } from 'node:child_process';
import { type Server, createServer } from 'node:http';
import { WebSocket } from 'ws';
import { chromium } from 'playwright-core';
import { expect } from 'chai';
import { fileURLToPath } from 'node:url';
import { liveViewerPage } from '../../../live-url-page.js';
import { once } from 'node:events';

const token = 'local-live-url-token';
const unknownId = '0123456789abcdef0123456789abcdef';

const PAID_OPTIONS = {
  mode: 'stream',
  detached: true,
  fileUpload: true,
  resizable: true,
  showBrowserInterface: true,
  allowUserNavigation: true,
  allowCloseBrowser: true,
  showTimer: true,
  instructionsTitle: 'x',
  instructionsFormat: 'markdown',
  instructionsLayout: 'x',
  steps: ['x'],
  currentStep: 1,
  doneLabel: 'x',
  failLabel: 'x',
  requesterName: 'x',
  captureScale: 1,
  compressed: true,
  emulateComponents: true,
};

const fixturePage = (frame: string) => `<!doctype html><title>Fixture</title>
<style>
  body { margin: 0; height: 3000px; }
  body > * { position: absolute; left: 20px; width: 200px; height: 30px; }
</style>
<button id="count" style="top:10px" onclick="this.value = +this.value + 1">Count</button>
<input id="text" style="top:60px">
<input id="next" style="top:110px">
<input id="password" type="password" style="top:160px">
<select id="select" style="top:210px"><option>one<option>two<option>three</select>
<button id="prompt" style="top:260px" onclick="this.value = prompt('<b>Name?</b>', 'Guest')">Prompt</button>
<button id="slow" style="top:410px" onclick="const end = Date.now() + 2500; while (Date.now() < end);">Slow</button>
<button id="corner" style="top:500px;left:700px;width:40px" onclick="this.value = 'hit'">C</button>
<iframe id="frame" style="top:310px;height:80px;border:0" src="${frame}"></iframe>`;

const dragPage = `<!doctype html><title>Drag</title>
<style>
  body { margin: 0; height: 5000px; font: 20px monospace; }
  body > * { position: absolute; left: 20px; width: 400px; height: 40px; margin: 0; }
</style>
<p id="words" style="top:20px">one two three four</p>
<div id="item" style="top:100px" draggable="true">Item</div>
<div id="target" style="top:200px" ondragover="event.preventDefault()"
  ondrop="event.preventDefault(); this.textContent = 'dropped'">Target</div>
<div id="slider" style="top:300px">Slider</div>
<button id="count" style="top:400px" onclick="this.value = +this.value + 1">Count</button>
<script>
  let from = null;
  slider.onmousedown = (event) => { from = event; };
  onmouseup = () => { from = null; };
  onmousemove = (event) => {
    if (!from || event.buttons !== 1) return;
    slider.dataset.x = Math.round(event.clientX - from.clientX);
    slider.dataset.y = Math.round(event.clientY - from.clientY);
  };
</script>`;

describe('Chromium live URLs', function () {
  this.timeout(90_000);

  let fixture: Server;
  let fixtureUrl: string;
  let browserless: Browserless | undefined;
  let host: string;
  let sockets: WebSocket[] = [];
  let browsers: Browser[] = [];
  let sessions = 0;

  class LiveConfig extends Config {
    override hasLiveURL() {
      return true;
    }
  }

  const freePort = async () => {
    const probe = createProbe().listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const { port } = probe.address() as AddressInfo;
    probe.close();
    await once(probe, 'close');
    return port;
  };

  const eventually = async <T>(
    read: () => Promise<T> | T,
    matches: (value: T) => boolean = Boolean,
    timeout = 10_000,
  ): Promise<T> => {
    const deadline = Date.now() + timeout;
    for (;;) {
      const value = await read();
      if (matches(value)) return value;
      if (Date.now() > deadline) {
        throw new Error(`Still ${JSON.stringify(value)} after ${timeout}ms`);
      }
      await sleep(50);
    }
  };

  const start = async (external?: string) => {
    const config = new LiveConfig();
    config.setToken(token);
    config.setPort(await freePort());
    config.setConcurrent(10);
    config.setTimeout(80_000);
    host = `localhost:${config.getPort()}`;
    config.setExternalAddress(external ?? `http://${host}`);
    browserless = new Browserless({ config, metrics: new Metrics() });
    await browserless.start();
  };

  const open = async (headless = true) => {
    const trackingId = `live-${++sessions}`;
    const query = new URLSearchParams({
      token,
      trackingId,
      launch: JSON.stringify({ headless }),
    });
    const browser = await connect({
      browserWSEndpoint: `ws://${host}/chromium?${query}`,
    });
    browsers.push(browser);
    const rows = await (
      await fetch(`http://${host}/sessions?token=${token}`)
    ).json();
    const { browserId } = rows.find(
      (row: { trackingId: string }) => row.trackingId === trackingId,
    );
    return { browser, browserId: browserId as string };
  };

  const openFixture = async (headless = true) => {
    const { browser, browserId } = await open(headless);
    const [page] = await browser.pages();
    await page.setViewport({ width: 800, height: 600 });
    await page.goto(fixtureUrl);
    return { browser, browserId, page };
  };

  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(
      `http://${host}/browser/${path}${path.includes('?') ? '&' : '?'}token=${token}`,
      {
        method,
        ...(body !== undefined && {
          body: typeof body === 'string' ? body : JSON.stringify(body),
          headers: { 'content-type': 'application/json' },
        }),
      },
    );
    const text = await response.text();
    // No answer may leak the token or the CDP address of the browser.
    expect(text).not.to.include(token);
    expect(text).not.to.match(/wss?:|devtools/i);
    const json = text.startsWith('{') ? JSON.parse(text) : null;
    return { status: response.status, text: json?.error ?? text, json };
  };

  const create = async (
    browserId: string,
    body?: unknown,
  ): Promise<LiveURLCreated> => {
    const { status, text, json } = await api('POST', `${browserId}/live`, body);
    expect(status, text).to.equal(200);
    return json;
  };

  const statusOf = async (browserId: string, liveURLId: string) =>
    (await api('GET', `${browserId}/live/${liveURLId}`)).json;

  /** A viewer that sends and receives raw messages. */
  const view = async (liveURLId: string) => {
    const socket = new WebSocket(`ws://${host}/live/${liveURLId}`);
    sockets.push(socket);
    const messages: Array<Record<string, unknown>> = [];
    const frames: Buffer[] = [];
    socket.on('message', (data, binary) => {
      if (binary) frames.push(data as Buffer);
      else messages.push(JSON.parse(String(data)));
    });
    const closed = once(socket, 'close').then(([code]) => code as number);
    await once(socket, 'open');
    return {
      socket,
      messages,
      frames,
      closed,
      send: (message: unknown) =>
        socket.send(
          typeof message === 'string' ? message : JSON.stringify(message),
        ),
      ended: () =>
        eventually(
          () => messages.find(({ type }) => type === 'ended')?.reason as string,
        ),
    };
  };

  /** A person in a second browser. */
  const visit = async (
    person: Browser,
    liveURL: string,
    viewport: Viewport = { width: 1000, height: 800 },
  ) => {
    const page = await person.newPage();
    await page.setViewport(viewport);
    await page.goto(liveURL);
    const status = () => page.$eval('#status', (el) => el.textContent);
    const visible = (selector: string) =>
      page.$eval(selector, (el) => (el as HTMLElement).offsetParent !== null);
    /** Where the person sees a point of the streamed page. */
    const locate = async (x: number, y: number) => {
      const area = await page.$eval('#screen', (el) => {
        const { left, top, width } = el.getBoundingClientRect();
        return { left, top, width };
      });
      const scale = area.width / 800;
      return [area.left + x * scale, area.top + y * scale] as const;
    };
    return {
      page,
      status,
      visible,
      locate,
      streaming: () => eventually(() => visible('#screen')),
      click: async (x: number, y: number) =>
        page.mouse.click(...(await locate(x, y))),
      drag: async (from: [number, number], to: [number, number]) => {
        await page.mouse.move(...(await locate(...from)));
        await page.mouse.down();
        await page.mouse.move(...(await locate(...to)), { steps: 8 });
        await page.mouse.up();
      },
      swipe: async (from: [number, number], to: [number, number], hold = 0) => {
        const [x, y] = await locate(...from);
        const [endX, endY] = await locate(...to);
        const cdp = await page.createCDPSession();
        // Own times, so that a slow machine does not turn a swipe into a hold.
        const start = Date.now() / 1000;
        const touch = (
          type: 'touchStart' | 'touchMove' | 'touchEnd',
          after: number,
          ...touchPoints: Array<{ x: number; y: number }>
        ) =>
          cdp.send('Input.dispatchTouchEvent', {
            type,
            touchPoints,
            timestamp: start + after / 1000,
          });
        await touch('touchStart', 0, { x, y });
        await sleep(hold);
        for (let step = 1; step <= 8; step++) {
          await touch('touchMove', hold + step * 16, {
            x: x + ((endX - x) * step) / 8,
            y: y + ((endY - y) * step) / 8,
          });
        }
        await touch('touchEnd', hold + 150);
        await cdp.detach();
      },
    };
  };

  const value = (page: Page, selector: string) =>
    page.$eval(selector, (el) => (el as HTMLInputElement).value);

  const hasValue = (page: Page, selector: string, expected: string) =>
    eventually(
      () => value(page, selector),
      (actual) => actual === expected,
    );

  const focused = (page: Page, id: string) =>
    eventually(() =>
      page.evaluate((i) => document.activeElement?.id === i, id),
    );

  before(async () => {
    fixture = createServer((req, res) => {
      res.setHeader('Content-Type', 'text/html');
      const { port } = fixture.address() as AddressInfo;
      const tab = ['one', 'two', 'private'].find(
        (name) => req.url === `/tab-${name}`,
      );
      if (req.url === '/frame') {
        res.end(
          '<body style="margin:0"><input id="inner" style="width:190px">',
        );
      } else if (tab) {
        res.end(`<title>${tab}</title><h1>${tab}</h1>`);
      } else {
        // Another host name puts the frame into another process.
        res.end(fixturePage(`http://localhost:${port}/frame`));
      }
    }).listen(0, '0.0.0.0');
    await once(fixture, 'listening');
    fixtureUrl = `http://127.0.0.1:${(fixture.address() as AddressInfo).port}`;
  });

  after(() => {
    fixture.close();
  });

  afterEach(async () => {
    sockets.forEach((socket) => socket.terminate());
    await Promise.all(
      browsers.map((browser) => browser.close().catch(() => undefined)),
    );
    await browserless?.stop();
    sockets = [];
    browsers = [];
    browserless = undefined;
  });

  describe('REST', () => {
    it('creates a link with the default values', async () => {
      await start();
      const { browserId } = await openFixture();
      const link = await create(browserId);
      expect(link).to.have.all.keys(
        'liveURL',
        'liveURLId',
        'timeout',
        'browserExpiresAt',
        'targetId',
      );
      expect(link.timeout).to.equal(900_000);
      expect(link.browserExpiresAt).to.equal(null);
      expect(link.liveURLId).to.match(/^[0-9a-f]{32}$/);
      expect(link.liveURL).to.equal(`http://${host}/live/?i=${link.liveURLId}`);

      const status = await statusOf(browserId, link.liveURLId);
      expect(status.expiresAt).to.be.closeTo(Date.now() + 900_000, 5_000);
      expect({ ...status, expiresAt: 0 }).to.deep.equal({
        status: 'open',
        reason: null,
        feedback: null,
        interactable: false,
        viewerCount: 0,
        expiresAt: 0,
      });
      await create(browserId, {});
      await create(browserId, { type: 'png', quality: 100 });
    });

    it('keeps the path of the external address', async () => {
      await start('https://h.example/base');
      const { browserId } = await openFixture();
      const { liveURL } = await create(browserId);
      expect(liveURL.startsWith('https://h.example/base/live/?i=')).to.equal(
        true,
      );
    });

    it('refuses what it cannot do, and keeps the open link', async () => {
      await start();
      const { browserId } = await openFixture();
      const { liveURLId } = await create(browserId);
      const refused = async (body: unknown, text: string) => {
        const response = await api('POST', `${browserId}/live`, body);
        expect(response.status, JSON.stringify(body)).to.equal(400);
        expect(response.text).to.include(text);
        expect(response.text).to.not.include(token);
      };
      for (const [name, option] of Object.entries(PAID_OPTIONS)) {
        await refused(
          { [name]: option },
          `"${name}" is not available in open source Browserless.`,
        );
      }
      await refused({ type: 'png', quality: 50 }, '"type" must be "jpeg"');
      await refused({ instructions: { text: 'x' } }, `'instructions'`);
      await refused({ timeout: 0 }, `'timeout'`);
      await refused({ timeout: 1.5 }, `'timeout'`);
      await refused({ quality: 101 }, '"quality"');
      await refused({ type: 'webp' }, `'type'`);
      await refused({ interactable: 'yes' }, `'interactable'`);
      await refused({ targetId: 'nope' }, 'No open page with targetId "nope"');
      await refused([], '');
      await refused('{"timeout":', '');

      const mint = await api('GET', `${browserId}/pages?mint=true`);
      expect(mint.status).to.equal(400);
      expect(mint.text).to.include(
        '"mint" is not available in open source Browserless.',
      );
      expect(
        (await api('GET', `${browserId}/pages?mint=false`)).status,
      ).to.equal(200);
      expect((await statusOf(browserId, liveURLId)).status).to.equal('open');
    });

    it('lists the open tabs and shows the chosen one', async () => {
      await start();
      const { browser, browserId, page } = await openFixture();
      const list = async () => {
        const response = await api('GET', `${browserId}/pages`);
        expect(response.status).to.equal(200);
        expect(response.text).to.not.include('ws://');
        return response.json.pages as BrowserPage[];
      };
      const activeTitles = async () =>
        (await list()).filter(({ active }) => active).map(({ title }) => title);

      await page.goto(`${fixtureUrl}/tab-one`);
      const second = await browser.newPage();
      await second.goto(`${fixtureUrl}/tab-two`);
      expect(await list()).to.have.length(2);
      expect(await activeTitles()).to.deep.equal(['two']);
      await page.bringToFront();
      expect(await activeTitles()).to.deep.equal(['one']);
      await second.bringToFront();
      expect(await activeTitles()).to.deep.equal(['two']);

      const context = await browser.createBrowserContext();
      const secret = await context.newPage();
      await secret.goto(`${fixtureUrl}/tab-private`);
      const pages = await list();
      expect(pages).to.have.length(3);
      const find = (title: string) => pages.find((row) => row.title === title)!;
      expect(find('two').url).to.equal(`${fixtureUrl}/tab-two`);
      expect(find('private').browserContextId).to.not.equal('default-context');
      expect(find('private').browserContextId).to.not.equal(
        find('one').browserContextId,
      );

      const { targetId } = find('one');
      const link = await create(browserId, { targetId });
      expect(link.targetId).to.equal(targetId);
      const viewer = await view(link.liveURLId);
      await eventually(() => viewer.frames.length);
      await eventually(() =>
        page.evaluate(() => document.visibilityState === 'visible'),
      );
      expect((await create(browserId)).targetId).to.equal(targetId);
    });

    it('does not mix up the links of two browsers', async () => {
      await start();
      const one = await openFixture();
      const two = await openFixture();
      const { liveURLId } = await create(one.browserId);
      for (const method of ['GET', 'DELETE']) {
        const response = await api(
          method,
          `${two.browserId}/live/${liveURLId}`,
        );
        expect(response.status).to.equal(404);
        expect(response.text).to.include(
          `Live URL "${liveURLId}" wasn't found.`,
        );
      }
      expect((await statusOf(one.browserId, liveURLId)).status).to.equal(
        'open',
      );
    });

    it('replaces the open link with the next one', async () => {
      await start();
      const { browserId } = await openFixture();
      const first = await create(browserId);
      const viewer = await view(first.liveURLId);
      await eventually(() => viewer.frames.length);
      const second = await create(browserId);
      expect(await viewer.ended()).to.equal('closed');
      expect(await viewer.closed).to.equal(1000);
      expect(await statusOf(browserId, first.liveURLId)).to.include({
        status: 'closed',
        reason: 'closed',
      });
      const next = await view(second.liveURLId);
      await eventually(() => next.frames.length);
    });

    it('closes a link', async () => {
      await start();
      const { browserId, page } = await openFixture();
      const { liveURLId } = await create(browserId);
      const viewer = await view(liveURLId);
      const path = `${browserId}/live/${liveURLId}`;
      expect((await api('DELETE', path)).status).to.equal(204);
      expect(await viewer.ended()).to.equal('closed');
      expect((await api('DELETE', path)).status).to.equal(404);
      expect(await statusOf(browserId, liveURLId)).to.include({
        status: 'closed',
        reason: 'closed',
        viewerCount: 0,
      });
      expect(await (await view(liveURLId)).ended()).to.equal('closed');
      expect(await page.title()).to.equal('Fixture');
    });

    it('ends a link with its time, its tab and its browser', async () => {
      await start();
      const { browser, browserId, page } = await openFixture();
      const timed = await create(browserId, { timeout: 2_000 });
      const viewer = await view(timed.liveURLId);
      expect(await viewer.ended()).to.equal('timeout');
      expect(await statusOf(browserId, timed.liveURLId)).to.include({
        status: 'expired',
        reason: 'timeout',
      });

      const other = await browser.newPage();
      const tab = await create(browserId);
      const tabViewer = await view(tab.liveURLId);
      await eventually(() => tabViewer.frames.length);
      await other.close();
      expect(await tabViewer.ended()).to.equal('closed');
      expect(await statusOf(browserId, tab.liveURLId)).to.include({
        status: 'closed',
        reason: 'closed',
      });

      const unseen = await browser.newPage();
      const { liveURLId } = await create(browserId);
      await unseen.close();
      await eventually(
        async () => (await statusOf(browserId, liveURLId)).reason,
        (reason) => reason === 'closed',
      );

      await page.bringToFront();
      const last = await create(browserId);
      const lastViewer = await view(last.liveURLId);
      await eventually(() => lastViewer.frames.length);
      await browser.disconnect();
      expect(await lastViewer.ended()).to.equal('closed');
      await eventually(
        () => api('GET', `${browserId}/live/${last.liveURLId}`),
        ({ status }) => status === 404,
      );
    });

    it('refuses a browser that Playwright started', async () => {
      await start();
      const browser = await chromium.connect(
        `ws://${host}/chromium/playwright?token=${token}`,
      );
      try {
        const rows = await fetch(`http://${host}/sessions?token=${token}`);
        const [{ browserId }] = await rows.json();
        const { status, text } = await api('POST', `${browserId}/live`);
        expect(status).to.equal(400);
        expect(text).to.include('not started through Playwright');
      } finally {
        await browser.close();
      }
    });
  });

  for (const headless of [true, false]) {
    describe(`a person, headless=${headless}`, () => {
      it('clicks, types, pastes and scrolls', async () => {
        await start();
        const { browserId, page } = await openFixture(headless);
        const { browser: person } = await open();
        const { liveURL } = await create(browserId, { interactable: true });
        const viewer = await visit(person, liveURL);
        await viewer.streaming();
        const { keyboard } = viewer.page;

        await viewer.click(100, 25);
        await hasValue(page, '#count', '1');

        await viewer.click(100, 75);
        await focused(page, 'text');
        await keyboard.type('Hello, Wörld! ');
        await hasValue(page, '#text', 'Hello, Wörld! ');

        await keyboard.press('Tab');
        await focused(page, 'next');
        await viewer.page.evaluate(() => {
          const clipboardData = new DataTransfer();
          clipboardData.setData('text/plain', 'pasted ünicode');
          document.activeElement?.dispatchEvent(
            new ClipboardEvent('paste', { clipboardData, bubbles: true }),
          );
        });
        await hasValue(page, '#next', 'pasted ünicode');
        await keyboard.down('Control');
        await keyboard.press('a');
        await keyboard.up('Control');
        await keyboard.press('Delete');
        await hasValue(page, '#next', '');

        await keyboard.press('Tab');
        await focused(page, 'password');
        await keyboard.type('s3cret');
        await hasValue(page, '#password', 's3cret');

        await keyboard.press('Tab');
        await focused(page, 'select');
        await keyboard.press('ArrowDown');
        await keyboard.press('Enter');
        await hasValue(page, '#select', 'two');

        // The first letters after the click must not get lost.
        await viewer.click(100, 320);
        await keyboard.type('abcdef');
        const frame = page
          .frames()
          .find((candidate) => candidate.url().endsWith('/frame'))!;
        await eventually(
          () => frame.$eval('#inner', (el) => (el as HTMLInputElement).value),
          (actual) => actual === 'abcdef',
        );

        await viewer.page.setViewport({ width: 400, height: 300 });
        await eventually(
          () => viewer.page.$eval('#screen', (el) => el.clientWidth),
          (width) => width <= 400,
        );
        await viewer.click(720, 515);
        await hasValue(page, '#corner', 'hit');
        expect(await value(page, '#count')).to.equal('1');

        await viewer.page.mouse.move(200, 100);
        await viewer.page.mouse.wheel({ deltaY: 400 });
        await eventually(() => page.evaluate(() => window.scrollY > 0));
      });

      it('drags with the mouse', async () => {
        await start();
        const { browserId, page } = await openFixture(headless);
        await page.setContent(dragPage);
        const { browser: person } = await open();
        const { liveURL } = await create(browserId, { interactable: true });
        const viewer = await visit(person, liveURL);
        await viewer.streaming();

        await viewer.drag([20, 30], [400, 30]);
        await eventually(
          () => page.evaluate(() => String(getSelection())),
          (text) => text === 'one two three four',
        );

        await viewer.drag([100, 120], [100, 220]);
        await eventually(
          () => page.$eval('#target', (el) => el.textContent),
          (text) => text === 'dropped',
        );

        await viewer.drag([100, 320], [250, 330]);
        await eventually(
          () => page.$eval('#slider', (el) => (el as HTMLElement).dataset.x),
          (moved) => moved === '150',
        );

        // The mouse is free again after a drag.
        await viewer.click(100, 420);
        await hasValue(page, '#count', '1');
      });

      it('scrolls, taps and drags on a touch screen', async () => {
        await start();
        const { browserId, page } = await openFixture(headless);
        await page.setContent(dragPage);
        const { browser: person } = await open();
        const { liveURL } = await create(browserId, { interactable: true });
        const viewer = await visit(person, liveURL, {
          width: 390,
          height: 844,
          hasTouch: true,
          isMobile: true,
        });
        await viewer.streaming();
        const scrolled = (expected: number) =>
          eventually(
            () => page.evaluate(() => window.scrollY),
            (y) => Math.abs(y - expected) <= 10,
          );
        const sliderAt = (expected: string) =>
          eventually(
            () =>
              page.$eval('#slider', (el) => {
                const { x, y } = (el as HTMLElement).dataset;
                return `${x} ${y}`;
              }),
            (at) => at === expected,
          );

        // The page follows the finger. A swipe is not a click.
        await viewer.swipe([100, 420], [100, 120]);
        await scrolled(300);
        await viewer.swipe([100, 120], [100, 420]);
        await scrolled(0);
        expect(await value(page, '#count')).to.equal('');
        expect(await page.evaluate(() => String(getSelection()))).to.equal('');

        await viewer.page.touchscreen.tap(...(await viewer.locate(100, 420)));
        await hasValue(page, '#count', '1');

        // To the side at once, and in any direction after a short hold.
        await viewer.swipe([100, 320], [260, 320]);
        await sliderAt('160 0');
        await viewer.swipe([100, 320], [100, 480], 600);
        await sliderAt('0 160');
        expect(await page.evaluate(() => window.scrollY)).to.equal(0);
        expect(await value(page, '#count')).to.equal('1');
      });

      it('pastes only what the person has copied', async () => {
        await start();
        const { browserId, page } = await openFixture(headless);
        const { browser: person } = await open();
        const { liveURL, liveURLId } = await create(browserId, {
          interactable: true,
        });
        const copy = async (from: Page, text: string) => {
          await from.$eval(
            '#text',
            (el, content) => ((el as HTMLInputElement).value = content),
            text,
          );
          await from.click('#text', { count: 3 });
          await from.keyboard.down('Control');
          await from.keyboard.press('KeyC', { commands: ['Copy'] });
          await from.keyboard.up('Control');
        };
        await copy(page, 'by the script');
        const raw = await view(liveURLId);
        await eventually(() => raw.frames.length);
        await page.focus('#next');
        for (const down of [true, false]) {
          const event = down ? 'down' : 'up';
          const at = { x: 100, y: 125, clickCount: 1 };
          raw.send({ type: 'key', key: 'Insert', down, modifiers: 8 });
          raw.send({ type: 'mouse', event, button: 'middle', ...at });
        }
        raw.send({ type: 'text', text: 'typed' });
        await eventually(async () => (await value(page, '#next')).length >= 5);
        await sleep(500);
        expect(await value(page, '#next')).to.equal('typed');
        raw.socket.close();
        await raw.closed;

        const own = await person.newPage();
        await own.setContent('<input id="text">');
        await copy(own, ' by the person');
        const viewer = await visit(person, liveURL);
        await viewer.streaming();
        await page.focus('#next');
        await viewer.page.keyboard.down('Shift');
        await viewer.page.keyboard.press('Insert');
        await viewer.page.keyboard.up('Shift');
        await hasValue(page, '#next', 'typed by the person');
      });

      it('answers a dialog, clicks Done, and the script goes on', async () => {
        await start();
        const { browserId, page } = await openFixture(headless);
        const { browser: person } = await open();
        const { liveURL, liveURLId } = await create(browserId, {
          interactable: true,
          instructions: '<b>x</b>',
        });
        const viewer = await visit(person, liveURL);
        await viewer.streaming();
        expect(
          await viewer.page.$eval('#instructions', (el) => el.innerHTML),
        ).to.equal('&lt;b&gt;x&lt;/b&gt;');
        expect(await viewer.visible('#done')).to.equal(true);

        await viewer.click(100, 275);
        await eventually(() => viewer.visible('#dialog'));
        expect(
          await viewer.page.$eval('#message', (el) => el.textContent),
        ).to.equal('<b>Name?</b>');
        expect(await value(viewer.page, '#answer')).to.equal('Guest');
        await viewer.page.keyboard.type(' two');
        await viewer.page.click('#accept');
        await hasValue(page, '#prompt', 'Guest two');
        expect(await viewer.visible('#dialog')).to.equal(false);

        await viewer.click(100, 75);
        await focused(page, 'text');
        await viewer.page.keyboard.type('4711');
        await viewer.page.click('#done');
        await eventually(
          viewer.status,
          (text) => text === 'Thanks, you are done.',
        );
        expect(await statusOf(browserId, liveURLId)).to.include({
          status: 'closed',
          reason: 'userDone',
          viewerCount: 0,
        });
        expect(await value(page, '#text')).to.equal('4711');
        await page.click('#count');
        expect(await value(page, '#count')).to.equal('1');
      });

      it('cannot reach the browser itself with shortcuts', async () => {
        await start();
        const { browserId, page } = await openFixture(headless);
        const { liveURLId } = await create(browserId, { interactable: true });
        const viewer = await view(liveURLId);
        await eventually(() => viewer.frames.length);
        const pages = (await api('GET', `${browserId}/pages`)).text;
        for (const [key, code, keyCode, modifiers] of [
          ['u', 'KeyU', 85, 2],
          ['h', 'KeyH', 72, 2],
          ['j', 'KeyJ', 74, 2],
          ['t', 'KeyT', 84, 2],
          ['n', 'KeyN', 78, 2],
          ['w', 'KeyW', 87, 2],
          ['p', 'KeyP', 80, 2],
          ['C', 'KeyC', 67, 10],
          ['I', 'KeyI', 73, 10],
          ['F12', 'F12', 123, 0],
          // An allowed key with the code of another one.
          ['a', 'F12', 123, 0],
          ['a', 'KeyT', 84, 2],
        ]) {
          for (const down of [true, false]) {
            viewer.send({ type: 'key', down, key, code, keyCode, modifiers });
          }
        }
        // Input is handled in order, so this comes after the shortcuts.
        const at = { x: 100, y: 25, button: 'left', clickCount: 1 };
        viewer.send({ type: 'mouse', event: 'down', ...at });
        viewer.send({ type: 'mouse', event: 'up', ...at });
        await hasValue(page, '#count', '1');
        await sleep(1_000);
        expect((await api('GET', `${browserId}/pages`)).text).to.equal(pages);
        expect(page.url()).to.equal(`${fixtureUrl}/`);
      });
    });
  }

  describe('viewers', () => {
    it('connects to the server that sent the page', async () => {
      await start();
      const { browser: person } = await open();
      const upgrades: string[] = [];
      const serve = async (name: string) => {
        const server = createServer((_req, res) => {
          res.setHeader('Content-Type', 'text/html');
          res.end(liveViewerPage);
        }).listen(0, '127.0.0.1');
        server.on('upgrade', (req, socket) => {
          upgrades.push(`${name} ${req.url}`);
          socket.destroy();
        });
        await once(server, 'listening');
        const { port } = server.address() as AddressInfo;
        return { server, address: `127.0.0.1:${port}` };
      };
      const [first, second] = [await serve('first'), await serve('second')];
      try {
        for (const [path, expected] of [
          ['/live/?i=1', '/live/1'],
          ['/prefix/live?i=a/b', '/prefix/live/a%2Fb'],
          [`//${second.address}/live?i=1`, `//${second.address}/live/1`],
          [`//${second.address}/live/?i=1`, `//${second.address}/live/1`],
        ]) {
          const viewer = await visit(person, `http://${first.address}${path}`);
          await eventually(
            viewer.status,
            (text) => text === 'Connection lost.',
          );
          expect(upgrades.splice(0), path).to.deep.equal([`first ${expected}`]);
        }
      } finally {
        first.server.close();
        second.server.close();
      }
    });

    it('ends a link when its tab crashes', async () => {
      await start();
      const { browserId, page } = await openFixture();
      const { liveURLId } = await create(browserId);
      const viewer = await view(liveURLId);
      await eventually(() => viewer.frames.length);
      page.goto('chrome://crash').catch(() => undefined);
      expect(await viewer.ended()).to.equal('closed');
      expect(await statusOf(browserId, liveURLId)).to.include({
        status: 'closed',
        reason: 'closed',
      });
    });

    it('shows Done only on a link with control and instructions', async () => {
      await start();
      const { browserId } = await openFixture();
      const { browser: person } = await open();
      for (const [body, bar] of [
        [{ interactable: true }, false],
        [{ interactable: false, instructions: 'Watch' }, true],
      ] as const) {
        const { liveURL } = await create(browserId, body);
        const viewer = await visit(person, liveURL);
        await viewer.streaming();
        expect(await viewer.visible('#instructions')).to.equal(bar);
        expect(await viewer.visible('#done')).to.equal(false);
      }
    });

    it('changes nothing through a view-only link', async () => {
      await start();
      const { browserId, page } = await openFixture();
      const { liveURLId } = await create(browserId, { instructions: 'Watch' });
      const viewer = await view(liveURLId);
      await eventually(() => viewer.frames.length);
      expect(viewer.messages.find(({ type }) => type === 'ready')).to.include({
        interactable: false,
        doneLabel: null,
      });
      await page.focus('#text');
      const at = { x: 100, y: 25, button: 'left', clickCount: 1 };
      viewer.send({ type: 'mouse', event: 'down', ...at });
      viewer.send({ type: 'mouse', event: 'up', ...at });
      viewer.send({ type: 'key', down: true, key: 'a', modifiers: 0 });
      viewer.send({ type: 'text', text: 'typed' });
      viewer.send({ type: 'done' });
      const opened = new Promise<Dialog>((resolve) =>
        page.once('dialog', resolve),
      );
      const answered = page.evaluate(() => window.prompt('Name?', 'Guest'));
      await eventually(() =>
        viewer.messages.some(({ type }) => type === 'dialog'),
      );
      viewer.send({ type: 'dialog', accept: true, text: 'viewer' });
      await sleep(500);
      expect(
        viewer.messages.some(({ type }) => type === 'dialogClosed'),
      ).to.equal(false);
      await (await opened).accept('script');
      expect(await answered).to.equal('script');
      expect(await value(page, '#count')).to.equal('');
      expect(await value(page, '#text')).to.equal('');
      expect((await statusOf(browserId, liveURLId)).status).to.equal('open');
    });

    it('lets one person in at a time, and lets them reload', async () => {
      await start();
      const { browserId } = await openFixture();
      const { browser: person } = await open();
      const { liveURL, liveURLId } = await create(browserId);
      const first = await visit(person, liveURL);
      await first.streaming();
      expect((await statusOf(browserId, liveURLId)).viewerCount).to.equal(1);

      const second = await visit(person, liveURL);
      await eventually(
        second.status,
        (text) => text === 'Someone else is already viewing this browser.',
      );
      expect(await first.visible('#screen')).to.equal(true);
      await first.page.bringToFront();
      await first.page.reload();
      await first.streaming();

      const texts = {
        [liveURL.replace(liveURLId, unknownId)]: 'This link is not valid.',
        [liveURL.replace(/\?.*/, '')]: 'This link is not valid.',
      };
      for (const [address, expected] of Object.entries(texts)) {
        const viewer = await visit(person, address);
        await eventually(viewer.status, (text) => text === expected);
      }
      await api('DELETE', `${browserId}/live/${liveURLId}`);
      await eventually(
        first.status,
        (text) => text === 'This live view was closed.',
      );
      const short = await create(browserId, { timeout: 1_500 });
      const expired = await visit(person, short.liveURL);
      await eventually(
        expired.status,
        (text) => text === 'This link has expired.',
      );
    });

    for (const headless of [true, false]) {
      it(`shows a dialog that opened earlier, headless=${headless}`, async () => {
        await start();
        const { browserId, page } = await openFixture(headless);
        const { browser: person } = await open();
        const { liveURL } = await create(browserId, { interactable: true });
        const answered = page.evaluate(() => window.prompt('Name?', 'Guest'));
        await sleep(500);
        const viewer = await visit(person, liveURL);
        await eventually(() => viewer.visible('#dialog'));
        await viewer.page.reload();
        await eventually(() => viewer.visible('#dialog'));
        expect(await value(viewer.page, '#answer')).to.equal('Guest');
        await viewer.page.keyboard.type(' two');
        await viewer.page.click('#accept');
        expect(await answered).to.equal('Guest two');
        await eventually(async () => !(await viewer.visible('#dialog')));
        await viewer.page.reload();
        await viewer.streaming();
        expect(await viewer.visible('#dialog')).to.equal(false);
      });
    }

    // The browser tells new connections nothing about a dialog that is open.
    // Only the script can answer it.
    it('creates a link while the page waits for a dialog', async () => {
      await start();
      const { browserId, page } = await openFixture();
      const opened = new Promise<Dialog>((resolve) =>
        page.once('dialog', resolve),
      );
      const answered = page.evaluate(() => window.confirm('Sure?'));
      const dialog = await opened;
      const { liveURLId } = await Promise.race([
        create(browserId, { interactable: true }),
        sleep(5_000).then(() => expect.fail('The dialog blocks the link.')),
      ]);
      const viewer = await view(liveURLId);
      await eventually(() => viewer.frames.length);
      await dialog.accept();
      expect(await answered).to.equal(true);
    });

    it('applies all input before Done ends the link', async () => {
      await start();
      const { browserId, page } = await openFixture();
      const { liveURLId } = await create(browserId, {
        interactable: true,
        instructions: 'Type',
      });
      const viewer = await view(liveURLId);
      await eventually(() => viewer.frames.length);
      const click = (y: number) => {
        const at = { x: 100, y, button: 'left', clickCount: 1 };
        viewer.send({ type: 'mouse', event: 'down', ...at });
        viewer.send({ type: 'mouse', event: 'up', ...at });
      };
      // The page is busy for longer than a second after this click.
      click(425);
      click(75);
      viewer.send({ type: 'text', text: 'last words' });
      viewer.send({ type: 'done' });
      expect(await viewer.ended()).to.equal('userDone');
      expect(await value(page, '#text')).to.equal('last words');
    });

    it('ends with Done while a dialog blocks the input', async () => {
      await start();
      const { browserId, page } = await openFixture();
      const { liveURLId } = await create(browserId, {
        interactable: true,
        instructions: 'Type',
      });
      const viewer = await view(liveURLId);
      await eventually(() => viewer.frames.length);
      page.once('dialog', async (dialog) => {
        await viewer.closed;
        await dialog.dismiss();
      });
      const at = { x: 100, y: 275, button: 'left', clickCount: 1 };
      viewer.send({ type: 'mouse', event: 'down', ...at });
      viewer.send({ type: 'mouse', event: 'up', ...at });
      const started = Date.now();
      viewer.send({ type: 'done' });
      expect(await viewer.ended()).to.equal('userDone');
      expect(Date.now() - started).to.be.lessThan(3_000);
    });

    it('lets go of keys and buttons that the page never sees released', async () => {
      await start();
      const { browserId, page } = await openFixture();
      const { browser: person } = await open();
      await page.evaluate(() => {
        const log: string[] = [];
        Object.assign(window, { log });
        for (const name of ['keydown', 'keyup'] as const) {
          addEventListener(name, ({ key }) => log.push(`${name} ${key}`));
        }
        for (const name of ['mousedown', 'mouseup'] as const) {
          addEventListener(name, () => log.push(name));
        }
      });
      const log = (last: string) =>
        eventually(
          () =>
            page.evaluate(() => (window as unknown as { log: string[] }).log),
          (entries) => entries.at(-1) === last,
        );
      const { liveURL } = await create(browserId, {
        interactable: true,
        instructions: 'Type',
      });
      const viewer = await visit(person, liveURL);
      await viewer.streaming();
      await viewer.page.keyboard.down('Shift');
      await log('keydown Shift');
      // F6 moves to the Done button, so the page does not see the release.
      await viewer.page.keyboard.press('F6');
      expect(
        await viewer.page.evaluate(() => document.activeElement?.id),
      ).to.equal('done');
      expect(await log('keyup Shift')).to.deep.equal([
        'keydown Shift',
        'keyup Shift',
      ]);
      await viewer.page.keyboard.up('Shift');

      const area = await viewer.page.$eval('#screen', (el) => {
        const { left, top } = el.getBoundingClientRect();
        return { left, top };
      });
      await viewer.page.mouse.move(area.left + 400, area.top + 450);
      await viewer.page.mouse.down();
      await log('mousedown');
      await viewer.page.$eval('#screen', (el) =>
        el.dispatchEvent(new PointerEvent('pointercancel')),
      );
      await log('mouseup');
    });

    it('survives broken, unknown and oversized messages', async () => {
      await start();
      const { browserId, page } = await openFixture();
      const { liveURLId } = await create(browserId, { interactable: true });
      const viewer = await view(liveURLId);
      await eventually(() => viewer.frames.length);
      for (const message of [
        ...['{', 'null', '1', '"x"', '[]', '{}'],
        ...[{ type: 'unknown' }, { type: 'toString' }, { type: 'mouse' }],
        { type: 'mouse', event: 'constructor', x: 1, y: 1 },
        { type: 'mouse', event: 'down', button: 'back', x: 100, y: 25 },
        { type: 'mouse', event: 'move', x: 'a', y: null, modifiers: 'b' },
        ...[{ type: 'key' }, { type: 'key', key: {}, down: 'x' }],
        ...[{ type: 'text' }, { type: 'text', text: { a: 1 } }],
        ...[{ type: 'dialog' }, { type: 'done' }],
      ]) {
        viewer.send(message);
      }
      await page.focus('#text');
      viewer.send({ type: 'text', text: 'still here' });
      await hasValue(page, '#text', 'still here');

      viewer.send({ type: 'text', text: 'x'.repeat(1_048_577) });
      expect(await viewer.closed).to.equal(1009);
      expect(await page.title()).to.equal('Fixture');
      const next = await view(liveURLId);
      await eventually(() => next.frames.length);
    });

    it('releases the keys and buttons of a viewer that leaves', async () => {
      await start();
      const { browserId, page } = await openFixture();
      await page.evaluate(() => {
        const log: string[] = [];
        Object.assign(window, { log });
        for (const name of ['keyup', 'mouseup'] as const) {
          addEventListener(name, () => log.push(name));
        }
      });
      const { liveURLId } = await create(browserId, { interactable: true });
      const viewer = await view(liveURLId);
      await eventually(() => viewer.frames.length);
      const at = { x: 400, y: 450, button: 'left', buttons: 1, clickCount: 1 };
      viewer.send({ type: 'mouse', event: 'down', ...at });
      viewer.send({ type: 'key', down: true, key: 'Shift', modifiers: 8 });
      viewer.send({ type: 'text', text: 'end of input' });
      await sleep(500);
      viewer.socket.close();
      const log = await eventually(
        () => page.evaluate(() => (window as unknown as { log: string[] }).log),
        ({ length }) => length === 2,
      );
      expect(log).to.have.members(['keyup', 'mouseup']);
    });
  });

  describe('BrowserQL', () => {
    const session = async () => {
      const socket = new WebSocket(
        `ws://${host}/chromium/bql?token=${token}`,
        'graphql-transport-ws',
      );
      sockets.push(socket);
      const received: Array<{
        id?: string;
        type: string;
        payload: {
          data?: Record<string, any>;
          errors?: Array<{ message: string }>;
        };
      }> = [];
      socket.on('message', (data) => received.push(JSON.parse(String(data))));
      await once(socket, 'open');
      socket.send(JSON.stringify({ type: 'connection_init' }));
      await eventually(() =>
        received.some(({ type }) => type === 'connection_ack'),
      );
      let operations = 0;
      const send = (query: string, variables?: unknown) => {
        const id = String(++operations);
        socket.send(
          JSON.stringify({
            id,
            type: 'subscribe',
            payload: { query, variables },
          }),
        );
        return id;
      };
      return {
        run: async (query: string, variables?: unknown) => {
          const id = send(query, variables);
          const answer = await eventually(() =>
            received.find((row) => row.id === id && row.type !== 'complete'),
          );
          return Array.isArray(answer!.payload)
            ? { data: null, errors: answer!.payload }
            : answer!.payload;
        },
        listen: () => {
          const id = send(
            'subscription { liveComplete { liveURLId reason targetId } }',
          );
          return () =>
            received
              .filter((row) => row.id === id && row.type === 'next')
              .map(({ payload }) => payload.data!.liveComplete);
        },
      };
    };

    const createLink = (args = '') =>
      `mutation { liveURL${args} { browserId browserExpiresAt liveURLId liveURL targetId timeout } }`;

    it('creates links and reports each one once', async () => {
      await start();
      const bql = await session();
      await bql.run(
        `mutation { goto(url: "${fixtureUrl}", waitUntil: load) { status } }`,
      );
      const events = bql.listen();
      const { data, errors } = await bql.run(
        `mutation Go($text: StringOrInstructions) {
          liveURL(instructions: $text, timeout: 60000) {
            browserId browserExpiresAt liveURLId liveURL targetId timeout
          }
        }`,
        { text: 'Type the code' },
      );
      expect(errors).to.equal(undefined);
      const { browserId, ...link } = data!.liveURL;
      expect(link).to.include({ browserExpiresAt: null, timeout: 60_000 });
      expect(await statusOf(browserId, link.liveURLId)).to.include({
        status: 'open',
        interactable: true,
      });

      const { browser: person } = await open();
      const viewer = await visit(person, link.liveURL);
      await viewer.streaming();
      await viewer.page.reload();
      await viewer.streaming();
      await sleep(2_500);
      expect(events()).to.deep.equal([]);
      await viewer.click(100, 75);
      await viewer.page.keyboard.type('4711');
      await viewer.page.click('#done');
      const { liveURLId, targetId } = link;
      expect(
        await eventually(events, ({ length }) => length > 0),
      ).to.deep.equal([{ liveURLId, targetId, reason: 'userDone' }]);
      const typed = await bql.run(
        'mutation { evaluate(content: "document.querySelector(\'#text\').value") { value } }',
      );
      expect(typed.data!.evaluate.value).to.equal('4711');

      const reasons = () => events().map(({ reason }) => reason);
      await bql.run(createLink('(timeout: 500)'));
      await eventually(reasons, ({ length }) => length === 2);
      const third = (await bql.run(createLink())).data!.liveURL;
      expect(third.timeout).to.equal(30_000);
      const closed = await bql.run(
        `mutation { closeLiveURL(liveURLId: "${third.liveURLId}") { liveURLId } }`,
      );
      expect(closed.data!.closeLiveURL.liveURLId).to.equal(third.liveURLId);
      await eventually(reasons, ({ length }) => length === 3);

      const fourth = (await bql.run(createLink())).data!.liveURL;
      const leaver = await view(fourth.liveURLId);
      await eventually(() => leaver.frames.length);
      const left = Date.now();
      leaver.socket.close();
      await eventually(reasons, ({ length }) => length === 4);
      expect(Date.now() - left).to.be.within(1_900, 4_000);
      expect((await statusOf(browserId, fourth.liveURLId)).status).to.equal(
        'open',
      );
      for (let attempt = 0; attempt < 2; attempt++) {
        const again = await bql.run(
          `mutation { closeLiveURL(liveURLId: "${fourth.liveURLId}") { liveURLId } }`,
        );
        expect(again.errors).to.equal(undefined);
      }
      await sleep(500);
      expect(reasons()).to.deep.equal([
        'userDone',
        'timeout',
        'closed',
        'viewerDisconnected',
      ]);
    });

    it('refuses paid options and unknown links by name', async () => {
      await start();
      const bql = await session();
      const steps = await bql.run(
        'mutation { liveURL(steps: ["a"]) { liveURL } }',
      );
      expect(steps.errors?.[0].message).to.include('"steps"');
      const typed = await bql.run(
        'mutation { liveURL(instructions: { text: "x" }) { liveURL } }',
      );
      expect(typed.errors?.[0].message).to.include(
        `The 'instructions' value must be a string.`,
      );
      const unknown = await bql.run(
        `mutation { closeLiveURL(liveURLId: "${unknownId}") { liveURLId } }`,
      );
      expect(unknown.errors?.[0].message).to.include(
        'Unknown liveURLId for this session.',
      );
    });

    it('streams PNG images', async () => {
      await start();
      const bql = await session();
      const { data } = await bql.run(createLink('(type: png)'));
      const viewer = await view(data!.liveURL.liveURLId);
      const [frame] = await eventually(
        () => viewer.frames,
        ({ length }) => length > 0,
      );
      expect(frame.subarray(1, 4).toString()).to.equal('PNG');
    });
  });

  it('works over the agent socket', async () => {
    await start();
    const capabilities = await fetch(
      `http://${host}/chromium/agent/capabilities?token=${token}`,
    );
    expect(
      (await capabilities.json()).capabilities['rest-live-viewer'],
    ).to.deep.equal({ available: true, primitives: [] });

    const socket = new WebSocket(`ws://${host}/chromium/agent?token=${token}`);
    sockets.push(socket);
    await once(socket, 'open');
    let id = 0;
    const call = async (method: string, params: unknown = {}) => {
      const answer = once(socket, 'message');
      socket.send(JSON.stringify({ id: ++id, method, params }));
      return JSON.parse(String((await answer)[0]));
    };
    await call('goto', { url: fixtureUrl });
    for (const [name, option] of Object.entries({
      ...PAID_OPTIONS,
      interactable: 'yes',
    })) {
      const { error } = await call('liveURL', { [name]: option });
      expect(error?.message, name).to.include(name);
    }
    const { result } = await call('liveURL', { type: 'png' });
    const viewer = await view(result.liveURLId);
    const [frame] = await eventually(
      () => viewer.frames,
      ({ length }) => length > 0,
    );
    expect(frame.subarray(1, 4).toString()).to.equal('PNG');
    expect(await statusOf(result.browserId, result.liveURLId)).to.include({
      status: 'open',
      interactable: true,
    });
    await call('closeLiveURL', { liveURLId: result.liveURLId });
    expect(await viewer.ended()).to.equal('closed');
  });

  describe('process', () => {
    let server: ChildProcess | undefined;
    let output = '';

    const spawnServer = async (env: Record<string, string>) => {
      const port = await freePort();
      host = `localhost:${port}`;
      output = '';
      server = spawn(
        process.execPath,
        [fileURLToPath(new URL('../../../index.js', import.meta.url))],
        {
          env: {
            ...process.env,
            DEBUG: 'browserless*',
            EXTERNAL: `http://${host}`,
            PORT: String(port),
            TOKEN: token,
            ...env,
          },
        },
      );
      server.stdout!.on('data', (data) => (output += data));
      server.stderr!.on('data', (data) => (output += data));
      await eventually(
        () =>
          fetch(`http://${host}/active?token=${token}`).then(
            ({ ok }) => ok,
            () => false,
          ),
        Boolean,
        60_000,
      );
    };

    afterEach(() => {
      server?.kill('SIGKILL');
      server = undefined;
    });

    it('writes no link ID and no token to the log', async () => {
      await spawnServer({ ENABLE_LIVE_URL: 'true' });
      const { browserId } = await openFixture();
      const { browser: person } = await open();
      const { liveURL, liveURLId } = await create(browserId, {
        interactable: true,
      });
      const viewer = await visit(person, liveURL);
      await viewer.streaming();
      await viewer.page.reload();
      await viewer.streaming();
      const path = `${browserId}/live/${liveURLId}`;
      expect((await api('GET', path)).status).to.equal(200);
      expect((await api('DELETE', path)).status).to.equal(204);
      for (const [method, target] of [
        ['DELETE', path],
        ['GET', `${browserId}/live/${unknownId}`],
        ['DELETE', `${browserId}/live/${unknownId}`],
      ]) {
        const response = await api(method, target);
        expect(response.status).to.equal(404);
        // The caller sent the ID, so the answer may repeat it.
        expect(response.text).to.match(/Live URL "[0-9a-f]{32}"/);
      }
      await sleep(500);
      expect(output).to.include('Handling inbound HTTP request');
      expect(output).to.include('/live/[redacted]');
      expect(output).to.include('Live URL "[redacted]"');
      for (const secret of [liveURLId, unknownId, token]) {
        expect(output.includes(secret), secret).to.equal(false);
      }
    });

    it('writes no link ID to the log when it is switched off', async () => {
      await spawnServer({ ENABLE_LIVE_URL: 'false' });
      expect((await api('GET', `x/live/${unknownId}`)).status).to.equal(404);
      const socket = new WebSocket(`ws://${host}/live/${unknownId}`);
      await once(socket, 'error');
      const bql = await fetch(`http://${host}/chromium/bql?token=${token}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: 'mutation { liveURL { liveURL } }' }),
      });
      expect(await bql.text()).to.include('Cannot query field \\"liveURL\\"');
      await sleep(500);
      expect(output).to.include('/live/[redacted]');
      expect(output.includes(unknownId)).to.equal(false);
    });

    it('stops quickly on SIGTERM and tells the viewer', async () => {
      await spawnServer({ ENABLE_LIVE_URL: 'true' });
      const { browserId } = await openFixture();
      const viewer = await view((await create(browserId)).liveURLId);
      await eventually(() => viewer.frames.length);
      const exited = once(server!, 'exit');
      const before = Date.now();
      server!.kill('SIGTERM');
      expect(await viewer.ended()).to.equal('closed');
      const [code] = await exited;
      expect(code).to.equal(0);
      expect(Date.now() - before).to.be.below(5_000);
    });
  });
});
