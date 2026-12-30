import { Browserless, Config, Hooks } from '@browserless.io/browserless';
import { strict as assert } from 'node:assert';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';

describe('Chromium agent WebSocket', function () {
  let app: Browserless;
  let fixture: Server;
  let denied: Server;
  let fixtureUrl: string;
  let deniedUrl: string;
  let deniedHits = 0;
  let endpoint: string;
  let launches = 0;
  const token = 'local-agent-test-token';
  const bytes = Buffer.from('fixture download\n');

  class GuardedConfig extends Config {
    override getBlockedNetworkRanges() {
      return {
        hostnames: ['localhost'],
        ipv4Prefixes: ['127.'],
        ipv6Prefixes: ['::1'],
        protocols: [],
      };
    }
    override getSelfNavigationHosts() {
      return [...super.getSelfNavigationHosts(), new URL(fixtureUrl).host];
    }
  }

  before(async () => {
    denied = createServer((_req, res) => {
      deniedHits++;
      res.end('Should not be reached');
    }).listen(0, '127.0.0.1');
    await once(denied, 'listening');
    deniedUrl = `http://127.0.0.1:${(denied.address() as AddressInfo).port}`;
    fixture = createServer((req, res) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { Location: deniedUrl });
        res.end();
        return;
      }
      if (req.url === '/download') {
        res.writeHead(200, {
          'Content-Disposition': 'attachment; filename="fixture.txt"',
        });
        res.end(bytes);
        return;
      }
      if (req.url === '/tab-script') {
        res.writeHead(200, { 'Content-Type': 'text/javascript' });
        void delay(150).then(() => res.end('document.title += " and loaded"'));
        return;
      }
      if (req.url === '/auth') {
        const authorized =
          req.headers.authorization === 'Basic Zml4dHVyZTpwYXNzd29yZA==';
        if (!authorized)
          res.setHeader('WWW-Authenticate', 'Basic realm="fixture"');
        res.writeHead(authorized ? 200 : 401);
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      if (req.url === '/headers') {
        res.end(
          `<title>${req.headers['x-agent-fixture'] ?? 'missing'}</title><script async src="/tab-script"></script>`,
        );
        return;
      }
      if (req.url === '/editor') {
        res.end('<textarea id="tinymce">Fixture text</textarea>');
        return;
      }
      if (req.url === '/dialogs') {
        res.end(`<title>Dialogs</title><script>alert('Loaded')</script>
          <button id="alert" onclick="alert('Hello')">Alert</button>
          <button id="confirm" onclick="this.textContent = confirm('Continue?')">Confirm</button>
          <button id="prompt" onclick="this.textContent = String(prompt('Name?', 'Guest'))">Prompt</button>
          <input id="edit" oninput="window.onbeforeunload = () => true">`);
        return;
      }
      if (req.url === '/mouse') {
        res.end(`<style>
          body { height: 2000px; }
          #probe, #copy, #slider, #card, #dropzone, #box { position: absolute; left: 30px; margin: 0; }
          #probe { top: 20px; width: 90px; height: 30px; }
          #copy { top: 70px; font: 20px monospace; }
          #slider { top: 120px; width: 220px; }
          #card, #dropzone { top: 170px; width: 70px; height: 40px; background: lightgray; }
          #dropzone { left: 180px; }
          #box { top: 250px; width: 200px; height: 90px; overflow: auto; }
        </style>
        <button id="probe">Mouse events</button>
        <p id="copy">Select these words with the mouse.</p>
        <input type="range" id="slider" value="0">
        <div id="card" draggable="true">Card</div><div id="dropzone">Drop here</div>
        <div id="box"><div style="height: 900px">Scrollable list</div></div>
        <script>
          window.inputCount = 0;
          for (const name of ['mousedown', 'mouseup', 'mousemove', 'wheel']) {
            document.addEventListener(name, () => inputCount++);
          }
          window.mouseEvents = [];
          for (const name of ['click', 'dblclick', 'auxclick', 'contextmenu', 'mousemove']) {
            probe.addEventListener(name, event => {
              event.preventDefault();
              mouseEvents.push([name, event.button, event.shiftKey]);
            });
          }
          window.dragEvents = [];
          card.addEventListener('dragstart', () => dragEvents.push('dragstart'));
          card.addEventListener('dragend', () => dragEvents.push('dragend'));
          dropzone.addEventListener('dragover', event => event.preventDefault());
          dropzone.addEventListener('drop', () => dragEvents.push('drop'));
        </script>`);
        return;
      }
      res.end(`<button id="next" onclick="this.textContent='Clicked'">Next</button>
        <button id="save.primary" onclick="this.textContent='Saved'">Save draft</button>
        <button id="save" class="primary">Publish</button>
        <input id="upload" type="file"><a id="download" href="/download">Download</a>
        <iframe src="/editor"></iframe>
        <div id="host"></div><script>host.attachShadow({mode:'open'}).innerHTML='<button>Hidden in shadow</button>'</script>`);
    }).listen(0, '127.0.0.1');
    await once(fixture, 'listening');
    fixtureUrl = `http://127.0.0.1:${(fixture.address() as AddressInfo).port}`;
    const config = new GuardedConfig();
    const probe = createServer().listen(0, config.getHost());
    await once(probe, 'listening');
    config.setPort((probe.address() as AddressInfo).port);
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    config.setToken(token);
    config.setConcurrent(1);
    config.setQueued(0);
    const hooks = new Hooks();
    hooks.browser = async () => {
      launches++;
    };
    app = new Browserless({ config, hooks });
    await app.start();
    endpoint = `ws://${config.getHost()}:${config.getPort()}/chromium/agent`;
  });

  after(async () => {
    await app?.stop();
    await new Promise<void>((resolve) => fixture.close(() => resolve()));
    await new Promise<void>((resolve) => denied.close(() => resolve()));
  });

  it('advertises authenticated agent capabilities without launching a browser', async () => {
    const initial = launches;
    const url = `${endpoint.replace(/^ws:/, 'http:')}/capabilities`;
    const denied = await fetch(url);
    await denied.body?.cancel();
    assert.equal(denied.status, 401);

    const response = await fetch(`${url}?token=${token}`);
    assert.equal(response.status, 200);
    const manifest = await response.json();
    assert.equal(manifest.version, 1);
    assert.equal(manifest.route, '/chromium/agent');
    for (const name of ['snapshot', 'tabs', 'uploads', 'downloads']) {
      assert.equal(manifest.capabilities[name]?.available, true, name);
    }
    assert.deepEqual(manifest.capabilities.mouse, {
      available: true,
      primitives: ['drag', 'pointerPosition'],
    });
    assert.equal(manifest.capabilities['rest-live-viewer']?.available, false);
    assert.notEqual(manifest.capabilities['secret-capture']?.available, true);
    assert.deepEqual(manifest.capabilities.dialogs, {
      available: true,
      primitives: [],
    });
    assert.equal(launches, initial);
  });

  it('refuses missing and invalid tokens without launching a browser', async () => {
    const initial = launches;
    for (const query of ['', '?token=invalid']) {
      const client = new WebSocket(endpoint + query);
      await assert.rejects(once(client, 'open'), /401/);
    }
    assert.equal(launches, initial);
  });

  it('answers page dialogs without blocking agent commands', async () => {
    const url = `${fixtureUrl}/dialogs`;
    const client = new WebSocket(`${endpoint}?token=${token}`);
    try {
      await once(client, 'open');
      let id = 0;
      const call = async (method: string, params = {}) => {
        const reply = once(client, 'message', {
          signal: AbortSignal.timeout(5000),
        });
        client.send(JSON.stringify({ id: ++id, method, params }));
        const [data] = await reply;
        const frame = JSON.parse(String(data));
        assert.equal(frame.id, id);
        return frame;
      };

      const loaded = await call('goto', { url });
      assert.equal(loaded.result?.status, 200);
      assert.deepEqual(loaded.dialogs, [
        { type: 'alert', message: 'Loaded', url, accepted: true },
      ]);
      for (const [type, message, accepted, text] of [
        ['alert', 'Hello', true, 'Alert'],
        ['confirm', 'Continue?', false, 'false'],
        ['prompt', 'Name?', false, 'null'],
      ] as const) {
        const selector = `#${type}`;
        const clicked = await call('click', { selector });
        assert.equal(clicked.error, undefined);
        assert.deepEqual(clicked.dialogs, [
          {
            type,
            message,
            url,
            accepted,
            ...(type === 'prompt' && { defaultPrompt: 'Guest' }),
          },
        ]);
        const read = await call('text', { selector });
        assert.equal(read.result.text, text);
        assert.equal('dialogs' in read, false);
      }
      const failed = await call('evaluate', {
        content: "alert('Before error'); throw new Error('fixture error')",
      });
      assert.match(failed.error.message, /fixture error/);
      assert.deepEqual(failed.dialogs, [
        { type: 'alert', message: 'Before error', url, accepted: true },
      ]);
      assert.equal(
        (await call('type', { selector: '#edit', text: 'a' })).error,
        undefined,
      );
      const left = await call('goto', { url: fixtureUrl });
      assert.equal(left.result?.status, 200);
      assert.deepEqual(left.dialogs, [
        { type: 'beforeunload', message: '', url, accepted: true },
      ]);
    } finally {
      client.terminate();
      await app.getLifecycle().whenIdle();
    }
  });

  it('answers dialogs in BrowserQL over HTTP without including notices', async () => {
    const url = `${fixtureUrl}/dialogs`;
    const bql = endpoint.replace(/^ws:/, 'http:').replace(/agent$/, 'bql');
    const response = await fetch(`${bql}?token=${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: `mutation { goto(url: ${JSON.stringify(url)}) { status } click(selector: "#alert") { selector } }`,
      }),
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      data: { goto: { status: 200 }, click: { selector: '#alert' } },
    });
  });

  it('runs ordered browser commands and returns a hint for unavailable methods', async () => {
    const url = `${endpoint}?token=${token}`;
    const client = new WebSocket(url, {
      headers: { 'x-browserless-max-file-size-mb': '1' },
    });
    try {
      await once(client, 'open');
      let id = 0;
      const call = async (method: string, params = {}) => {
        const reply = once(client, 'message');
        client.send(JSON.stringify({ id: ++id, method, params }));
        const [data] = await reply;
        const frame = JSON.parse(String(data));
        assert.equal(frame.id, id);
        return frame;
      };

      const competing = new WebSocket(url);
      await assert.rejects(once(competing, 'open'), /429/);
      for (const [message, expected] of [
        ['{', 'Invalid JSON'],
        ['{"method":"url"}', 'Missing required "id" or "method" field'],
      ]) {
        const reply = once(client, 'message');
        client.send(message);
        const [data] = await reply;
        assert.deepEqual(JSON.parse(String(data)), {
          id: null,
          error: { message: expected },
        });
      }
      assert.equal(
        (await call('goto', { url: fixtureUrl })).result.status,
        200,
      );
      const { result } = await call('snapshot');
      assert.ok(
        result.elements.every(
          (element: { selector: string }) => !element.selector.startsWith('< '),
        ),
      );
      const next = result.elements.find(
        (element: { name?: string }) => element.name === 'Next',
      );
      assert.ok(next);
      assert.equal(
        (await call('click', { selector: next.selector })).error,
        undefined,
      );
      assert.equal(
        (await call('text', { selector: '#next' })).result.text,
        'Clicked',
      );
      const save = result.elements.find(
        (element: { name?: string }) => element.name === 'Save draft',
      );
      assert.ok(save);
      assert.equal(
        (await call('click', { selector: save.selector })).error,
        undefined,
      );
      assert.equal(
        (await call('text', { selector: '[id="save.primary"]' })).result.text,
        'Saved',
      );

      assert.doesNotMatch(
        (await call('html', { clean: {} })).result.html,
        /<script/,
      );
      await call('setExtraHTTPHeaders', {
        headers: [{ name: 'x-agent-fixture', value: 'configured' }],
      });
      const { result: created } = await call('createTab', {
        url: `${fixtureUrl}/headers`,
        activate: false,
        waitUntil: 'load',
        timeout: 5000,
      });
      assert.equal(created.title, 'configured and loaded');
      const { result: tabs } = await call('getTabs');
      assert.equal(tabs.tabs.length, 2);
      assert.equal(
        tabs.tabs.find(
          (tab: { targetId: string }) => tab.targetId === created.targetId,
        ).active,
        false,
      );
      assert.equal(
        (
          await call('authenticate', {
            username: 'fixture',
            password: 'password',
            origin: fixtureUrl,
          })
        ).error,
        undefined,
      );
      assert.equal(
        (await call('switchTab', { targetId: created.targetId })).error,
        undefined,
      );
      assert.equal((await call('title')).result.title, 'configured and loaded');
      assert.equal(
        (await call('goto', { url: `${fixtureUrl}/auth`, timeout: 3000 }))
          .result?.status,
        200,
      );
      assert.equal(
        (await call('closeTab', { targetId: created.targetId })).error,
        undefined,
      );
      assert.equal((await call('getTabs')).result.tabs.length, 1);

      assert.deepEqual(
        (
          await call('uploadFile', {
            selector: '#upload',
            files: [{ name: 'fixture.txt', content: bytes.toString('base64') }],
          })
        ).result,
        { ok: true },
      );
      assert.equal(
        (
          await call('evaluate', {
            content: 'document.querySelector("#upload").files[0].name',
          })
        ).result.value,
        'fixture.txt',
      );
      assert.equal(
        (
          await call('uploadFile', {
            selector: '#upload',
            files: [
              { content: Buffer.alloc(1024 * 1024 + 3).toString('base64') },
            ],
          })
        ).result.error,
        'FileTooLarge',
      );

      assert.equal(
        (await call('click', { selector: '#download' })).error,
        undefined,
      );
      const deadline = Date.now() + 5000;
      let downloaded;
      do {
        const {
          result: { downloads },
        } = await call('getDownloads');
        downloaded = downloads.find(
          (download: { data?: string }) => download.data,
        );
        if (!downloaded) await delay(50);
      } while (!downloaded && Date.now() < deadline);
      assert.deepEqual(downloaded, {
        filename: 'fixture.txt',
        mimeType: 'text/plain',
        size: bytes.length,
        data: bytes.toString('base64'),
      });
      assert.deepEqual((await call('getDownloads')).result.downloads, []);

      for (const url of [deniedUrl, 'file:///disallowed-fixture.html']) {
        assert.equal(
          (await call('createTab', { url, activate: false })).error.message,
          'Navigation is blocked',
        );
        assert.equal((await call('getTabs')).result.tabs.length, 1);
      }
      const redirect = await call('goto', { url: `${fixtureUrl}/redirect` });
      assert.notEqual(redirect.result?.status, 200);
      assert.ok(!(await call('url')).result.url.startsWith(deniedUrl));
      assert.equal(deniedHits, 0);

      assert.deepEqual((await call('solve')).error, {
        code: 'UNKNOWN_METHOD',
        message:
          'Unknown method: solve. This method may require Browserless cloud or enterprise.',
        retryable: false,
      });
      await call('goto', { url: fixtureUrl });
      assert.ok((await call('waitForSelector', { selector: 'iframe' })).result);
      const { error } = await call('click', { selector: '< #tinymce' });
      assert.equal(error.code, 'INVALID_PARAMS');
      assert.match(error.message, /Deep iframe selectors are not supported/);
    } finally {
      client.terminate();
      await app.getLifecycle().whenIdle();
    }
  });

  it('drives local page mouse gestures in CSS and viewport screenshot pixels', async () => {
    const client = new WebSocket(`${endpoint}?token=${token}`);
    try {
      await once(client, 'open');
      let id = 0;
      const frame = async (method: string, params = {}) => {
        const reply = once(client, 'message');
        client.send(JSON.stringify({ id: ++id, method, params }));
        const [data] = await reply;
        const response = JSON.parse(String(data));
        assert.equal(response.id, id);
        return response;
      };
      const call = async (method: string, params = {}) => {
        const response = await frame(method, params);
        assert.equal(response.error, undefined, JSON.stringify(response.error));
        return response.result;
      };
      const evaluate = async (content: string) =>
        (await call('evaluate', { content })).value;
      assert.deepEqual(await call('pointerPosition'), { x: null, y: null });
      for (const deviceScaleFactor of [1, 2]) {
        await call('viewport', { width: 640, height: 480, deviceScaleFactor });
        await call('goto', { url: `${fixtureUrl}/mouse` });
        assert.equal(await evaluate('devicePixelRatio'), deviceScaleFactor);
        const pixel = (x: number, y: number) => ({
          x: x * deviceScaleFactor,
          y: y * deviceScaleFactor,
        });
        const coordinates = 'screenshot';
        const probe = { ...pixel(55, 35), coordinates };
        await call('hover', { ...probe, modifiers: ['Shift'] });
        assert.deepEqual(await evaluate('mouseEvents.at(-1)'), [
          'mousemove',
          0,
          true,
        ]);
        await call('click', { ...probe, button: 'right' });
        await call('click', { ...probe, button: 'middle' });
        await call('click', { ...probe, clickCount: 2, modifiers: ['Shift'] });
        assert.deepEqual(
          await evaluate(
            'mouseEvents.filter(([name]) => name !== "mousemove")',
          ),
          [
            ['contextmenu', 2, false],
            ['auxclick', 2, false],
            ['auxclick', 1, false],
            ['click', 0, true],
            ['click', 0, true],
            ['dblclick', 0, true],
          ],
        );

        await call('click', { x: 50, y: 81, clickCount: 3 });
        assert.equal(
          await evaluate('getSelection().toString().trim()'),
          'Select these words with the mouse.',
        );
        await evaluate('getSelection().removeAllRanges()');
        await call('click', { x: 30, y: 81, action: 'down' });
        await call('hover', { x: 182, y: 81 });
        await call('click', { x: 182, y: 81, action: 'up' });
        assert.match(
          await evaluate('getSelection().toString()'),
          /^Select these/,
        );

        await call('drag', {
          path: [pixel(38, 128), pixel(218, 128)],
          coordinates,
        });
        assert.ok((await evaluate('slider.valueAsNumber')) > 75);
        await call('drag', {
          path: [pixel(50, 185), pixel(200, 185)],
          coordinates,
        });
        assert.deepEqual(await evaluate('dragEvents'), [
          'dragstart',
          'drop',
          'dragend',
        ]);
        assert.deepEqual(await call('pointerPosition'), { x: 200, y: 185 });

        await call('scroll', { ...pixel(52, 275), coordinates, deltaY: 240 });
        assert.deepEqual(await evaluate('[box.scrollTop, scrollY]'), [240, 0]);
      }
      const invalid = [
        [
          'click',
          { x: 10, y: 15, button: 'toString' },
          'button must be one of: left, right, middle, back, forward',
        ],
        [
          'click',
          { x: 10, y: 15, action: 'hold' },
          'action must be one of: click, down, up',
        ],
        [
          'hover',
          { x: 10, y: 15, modifiers: ['CapsLock'] },
          'modifiers must be one of: Alt, Control, Meta, Shift',
        ],
        [
          'hover',
          { x: 10, y: 15, coordinates: 'image' },
          'coordinates must be one of: css, screenshot',
        ],
        [
          'click',
          { x: 10, y: 15, clickCount: 4 },
          'clickCount must be 1, 2 or 3',
        ],
        [
          'drag',
          {
            path: [
              { x: 10, y: 15 },
              { x: '20', y: 30 },
            ],
          },
          'path must be a list of at least two { x, y } points',
        ],
        ['scroll', { deltaY: '240' }, 'deltaX and deltaY must be numbers'],
        [
          'scroll',
          { deltaY: 240, selector: '#box' },
          'deltaX and deltaY must be used without selector or throughPage',
        ],
        ['scroll', { deltaY: 240, x: 50 }, 'x and y must be given together'],
      ] as const;
      const inputCount = await evaluate('inputCount');
      for (const [method, params, message] of invalid) {
        const { error } = await frame(method, params);
        assert.equal(error?.code, 'INVALID_PARAMS');
        assert.equal(error.message, message);
        assert.equal(await evaluate('inputCount'), inputCount);
      }
    } finally {
      client.terminate();
      await app.getLifecycle().whenIdle();
    }
  });

  it('executes mouse options and methods in a BrowserQL HTTP mutation', async () => {
    const url = `${endpoint.replace(/^ws:/, 'http:').replace(/agent$/, 'bql')}?token=${token}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: `mutation {
        goto(url: "${fixtureUrl}/mouse") { status }
        viewport(width: 640, height: 480, deviceScaleFactor: 2) { width }
        click(x: 110, y: 70, action: click, button: right, clickCount: 2, modifiers: [Shift], coordinates: screenshot) { x y }
        hover(x: 110, y: 70, modifiers: [Shift], coordinates: screenshot) { x y }
        scroll(x: 104, y: 550, deltaX: 0, deltaY: 240, modifiers: [Alt], coordinates: screenshot) { x y }
        drag(path: [{ x: 100, y: 370 }, { x: 400, y: 370 }], button: left, modifiers: [Shift], coordinates: screenshot) { x y }
        pointerPosition { x y }
        state: evaluate(content: "[box.scrollTop, mouseEvents.some(e => e[0] === 'contextmenu' && e[2])]") { value }
      }`,
      }),
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.errors, undefined, JSON.stringify(result.errors));
    assert.deepEqual(result.data, {
      goto: { status: 200 },
      viewport: { width: 640 },
      click: { x: 55, y: 35 },
      hover: { x: 55, y: 35 },
      scroll: { x: 52, y: 275 },
      drag: { x: 200, y: 185 },
      pointerPosition: { x: 200, y: 185 },
      state: { value: '[240,true]' },
    });
  });

  it('accepts a file larger than the default BrowserQL message limit', async () => {
    const client = new WebSocket(`${endpoint}?token=${token}`);
    try {
      await once(client, 'open');
      const call = async (id: number, method: string, params: object) => {
        const reply = Promise.race([
          once(client, 'message'),
          once(client, 'close').then(([code]) => {
            throw new Error(`Agent connection closed: ${code}`);
          }),
        ]);
        client.send(JSON.stringify({ id, method, params }));
        return JSON.parse(String((await reply)[0]));
      };
      assert.equal(
        (await call(1, 'goto', { url: fixtureUrl })).result.status,
        200,
      );
      const size = 8 * 1024 * 1024;
      assert.deepEqual(
        (
          await call(2, 'uploadFile', {
            selector: '#upload',
            files: [
              {
                name: 'large.bin',
                content: Buffer.alloc(size).toString('base64'),
              },
            ],
          })
        ).result,
        { ok: true },
      );
      assert.equal(
        (
          await call(3, 'evaluate', {
            content: 'document.querySelector("#upload").files[0].size',
          })
        ).result.value,
        size,
      );
    } finally {
      client.terminate();
    }
  });
});
