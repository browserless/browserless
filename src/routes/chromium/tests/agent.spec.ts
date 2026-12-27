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
      if (req.url === '/keyboard') {
        res.end(`<meta charset="utf-8">
          <form><input id="first" value="hello world"><input id="second"><button>Submit</button></form>
          <script>
            document.querySelector('#first').focus();
            window.keys = []; window.clicks = 0; window.submits = 0;
            for (const type of ['keydown', 'keyup']) {
              addEventListener(type, e => window.keys.push([type, e.key, e.code, e.keyCode, e.shiftKey]));
            }
            addEventListener('click', e => { if (e.detail > 0) window.clicks++; });
            document.forms[0].onsubmit = e => { e.preventDefault(); window.submits++; };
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
    assert.deepEqual(manifest.capabilities.keyboard, {
      available: true,
      primitives: ['pressKey'],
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

  it('drives a focused form with keyboard actions and literal typing', async () => {
    const client = new WebSocket(`${endpoint}?token=${token}`);
    try {
      await once(client, 'open');
      let id = 0;
      const call = async (method: string, params: object) => {
        const reply = once(client, 'message');
        client.send(JSON.stringify({ id: ++id, method, params }));
        const frame = JSON.parse(String((await reply)[0]));
        assert.equal(frame.id, id);
        return frame;
      };
      const run = async (method: string, params: object) => {
        const frame = await call(method, params);
        assert.equal(frame.error, undefined, JSON.stringify(frame.error));
        return frame.result;
      };
      const read = async (content: string) =>
        (await run('evaluate', { content })).value;
      const press = (keys: string | string[], options = {}) =>
        run('pressKey', { keys, ...options });
      await run('goto', { url: `${fixtureUrl}/keyboard` });
      assert.equal(await read('document.activeElement.id'), 'first');
      for (const [params, message] of [
        [{}, 'keys is required'],
        [{ keys: ['Shift', 'Nope'] }, 'Unknown key: "Nope"'],
        [
          { keys: ['Enter'], action: 'hold' },
          'action must be one of: press, down, up',
        ],
        [
          { keys: ['Enter'], repeat: 1.5 },
          'repeat must be a whole number from 1 to 100',
        ],
        [
          { keys: ['Enter'], repeat: 101 },
          'repeat must be a whole number from 1 to 100',
        ],
        [
          { keys: ['Enter'], duration: -1 },
          'Duration must be between 0 and 2147483647ms',
        ],
        [
          { keys: ['Enter'], duration: 300001 },
          'duration must be 300000ms or less',
        ],
        [
          { keys: ['Shift'], action: 'down', repeat: 2 },
          'repeat and duration must be used with action press',
        ],
        [
          { keys: ['Shift'], action: 'up', duration: 0 },
          'repeat and duration must be used with action press',
        ],
      ] as const) {
        const { error } = await call('pressKey', params);
        assert.equal(error?.code, 'INVALID_PARAMS');
        assert.equal(error.message, message);
      }
      assert.deepEqual(await read('window.keys'), []);

      if (process.platform !== 'darwin') {
        await press(['Control', 'a']);
        await press('Delete');
        assert.equal(await read('document.querySelector("#first").value'), '');
      }
      for (const key of ['Enter', 'Escape', 'Tab', 'ArrowLeft', 'F5'])
        await press(key);
      assert.equal(await read('window.submits'), 1);
      assert.equal(await read('document.activeElement.id'), 'second');
      assert.deepEqual(
        await read(
          'window.keys.filter(e => e[0] === "keydown").slice(-5).map(e => e.slice(1, 4))',
        ),
        [
          ['Enter', 'Enter', 13],
          ['Escape', 'Escape', 27],
          ['Tab', 'Tab', 9],
          ['ArrowLeft', 'ArrowLeft', 37],
          ['F5', 'F5', 116],
        ],
      );

      await press('Shift', { action: 'down' });
      await run('type', { text: 'aB!é', delay: [0, 0] });
      assert.equal(
        await read('document.querySelector("#second").value'),
        'aB!é',
      );
      assert.deepEqual(
        await read(
          'window.keys.filter(e => e[0] === "keydown").slice(-4, -1).map(e => e.slice(1, 4))',
        ),
        [
          ['a', 'KeyA', 65],
          ['B', 'KeyB', 66],
          ['!', 'Digit1', 49],
        ],
      );
      await press('a');
      await press('Shift', { action: 'up' });
      await press('a');
      assert.equal(
        await read('document.querySelector("#second").value'),
        'aB!éAa',
      );
      assert.deepEqual(
        await read(
          'window.keys.filter(e => e[0] === "keydown").slice(-2).map(e => [e[1], e[4]])',
        ),
        [
          ['A', true],
          ['a', false],
        ],
      );
      assert.equal(await read('window.clicks'), 0);
      await run('type', { selector: '#second', text: 'x', delay: [0, 0] });
      assert.equal(await read('window.clicks'), 1);
      assert.equal(
        await read('document.querySelector("#second").value.length'),
        7,
      );

      const start = performance.now();
      await press('ArrowLeft', { repeat: 3, duration: 200 });
      assert.ok(performance.now() - start >= 599);
      assert.deepEqual(
        await read('window.keys.slice(-6).map(e => [e[0], e[1]])'),
        [
          ['keydown', 'ArrowLeft'],
          ['keyup', 'ArrowLeft'],
          ['keydown', 'ArrowLeft'],
          ['keyup', 'ArrowLeft'],
          ['keydown', 'ArrowLeft'],
          ['keyup', 'ArrowLeft'],
        ],
      );
    } finally {
      client.terminate();
      await app.getLifecycle().whenIdle();
    }
  });

  it('presses keys and types without a selector over BrowserQL HTTP', async () => {
    const url = endpoint.replace(/^ws:/, 'http:').replace(/\/agent$/, '/bql');
    const response = await fetch(`${url}?token=${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: `mutation {
        goto(url: "${fixtureUrl}/keyboard") { status }
        pressKey(keys: "Tab", action: null, repeat: null) { keys }
        type(text: "typed", delay: [0, 0]) { text selector }
        evaluate(content: "document.querySelector('#second').value") { value }
      }`,
      }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      data: {
        goto: { status: 200 },
        pressKey: { keys: ['Tab'] },
        type: { text: 'typed', selector: null },
        evaluate: { value: 'typed' },
      },
    });
    await app.getLifecycle().whenIdle();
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
