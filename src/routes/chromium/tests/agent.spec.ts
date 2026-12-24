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
      if (req.url === '/computer') {
        res.end(`<title>Computer fixture</title><body style="height:3000px">
          <button id="pick" onclick="this.textContent='Clicked'">Pick</button>
          <input id="text"><a id="popup" target="_blank" href="/popup">Popup</a>
          <a id="download" href="/download">Download</a>
          <script>
            window.events = [];
            for (const name of ['keydown', 'dblclick', 'contextmenu', 'mousemove', 'wheel']) {
              document.addEventListener(name, event => {
                if (name === 'contextmenu') event.preventDefault();
                if (name !== 'mousemove' || event.buttons === 1) events.push(name);
              });
            }
          </script>`);
        return;
      }
      if (req.url === '/popup') {
        res.end(
          '<title>Popup</title><button id="close" onclick="window.close()">Close tab</button>',
        );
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
    assert.deepEqual(manifest.capabilities['computer-use'], {
      available: true,
      primitives: ['computerAction'],
    });
    assert.equal(manifest.capabilities['rest-live-viewer']?.available, false);
    assert.notEqual(manifest.capabilities['secret-capture']?.available, true);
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
      await app.getLifecycle().whenIdle();
    }
  });

  const makeCall = (client: WebSocket) => {
    let id = 0;
    return async (method: string, params: object = {}) => {
      const reply = once(client, 'message');
      client.send(JSON.stringify({ id: ++id, method, params }));
      const frame = JSON.parse(String((await reply)[0]));
      assert.equal(frame.id, id);
      assert.equal(frame.error, undefined, JSON.stringify(frame.error));
      return frame.result;
    };
  };

  const tools = [
    'computer_toolset_20260801',
    'computer_20251124',
    'computer',
    'computer_use',
  ] as const;

  function providerCalls(
    tool: (typeof tools)[number],
    actions: [string, object][],
  ) {
    if (tool === 'computer')
      return [
        {
          type: 'computer_call',
          call_id: 'batch',
          actions: actions.map(([type, args]) => ({ type, ...args })),
        },
      ];
    return actions.map(([name, args], index) => {
      const id = `call-${index}`;
      if (tool === 'computer_use')
        return { type: 'function_call', call_id: id, name, arguments: args };
      if (tool === 'computer_20251124')
        return {
          type: 'tool_use',
          id,
          name: 'computer',
          input: { action: name, ...args },
        };
      return {
        type: 'tool_use',
        id,
        toolset_name: 'computer',
        name,
        input: args,
      };
    });
  }

  describe('runs computer use calls', () => {
    let client: WebSocket;
    beforeEach(async () => {
      client = new WebSocket(`${endpoint}?token=${token}`);
      await once(client, 'open');
    });
    afterEach(async () => {
      client.terminate();
      await app.getLifecycle().whenIdle();
    });

    for (const tool of tools) {
      it(`clicks the button with ${tool} coordinates`, async () => {
        const call = makeCall(client);
        await call('goto', { url: `${fixtureUrl}/computer` });
        await call('viewport', { width: 640, height: 480 });
        const { screen, screenshot } = await call('computerAction', {
          tool,
          calls: [],
        });
        const png = Buffer.from(screenshot, 'base64');
        assert.equal(png.toString('ascii', 12, 16), 'IHDR');
        assert.deepEqual(screen, { width: 640, height: 480 });
        assert.equal(png.readUInt32BE(16), screen.width);
        assert.equal(png.readUInt32BE(20), screen.height);
        const {
          value: [x, y],
        } = await call('evaluate', {
          content: '([pick.offsetLeft + 10, pick.offsetTop + 8])',
        });
        const action: [string, object] =
          tool === 'computer_use'
            ? [
                'click',
                {
                  x: Math.round((x / 640) * 1000),
                  y: Math.round((y / 480) * 1000),
                },
              ]
            : tool === 'computer'
              ? ['click', { x, y }]
              : ['left_click', { coordinate: [x, y] }];
        const result = await call('computerAction', {
          tool,
          calls: providerCalls(tool, [action]),
        });
        assert.deepEqual(result.errors, []);
        assert.equal(
          (await call('evaluate', { content: 'pick.textContent' })).value,
          'Clicked',
        );
      });
    }

    it('keeps the active tab when a background tab was opened between turns', async () => {
      const call = makeCall(client);
      const url = `${fixtureUrl}/computer`;
      await call('goto', { url });
      const turn = { tool: 'computer', calls: [] };
      assert.equal((await call('computerAction', turn)).url, url);
      await call('createTab', { url: `${fixtureUrl}/editor`, activate: false });
      assert.equal((await call('computerAction', turn)).url, url);
    });

    it('follows a popup and returns to the original tab on close, then tracks a download', async () => {
      const call = makeCall(client);
      await call('goto', { url: `${fixtureUrl}/computer` });
      const click = async (selector: string) => {
        const { value } = await call('evaluate', {
          content: `Object.fromEntries(Array.from(document.querySelectorAll('#popup, #close, #download'), (element) => {
            const rect = element.getBoundingClientRect();
            return ['#' + element.id, { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }];
          }))`,
        });
        const result = await call('computerAction', {
          tool: 'computer',
          calls: providerCalls('computer', [['click', value[selector]]]),
        });
        assert.deepEqual(result.errors, []);
        assert.match(
          result.output[0].output.image_url,
          /^data:image\/png;base64,/,
        );
        return result.url;
      };
      assert.equal(await click('#popup'), `${fixtureUrl}/popup`);
      assert.equal(await click('#close'), `${fixtureUrl}/computer`);
      await click('#download');
      assert.equal(
        (await call('getDownloads')).downloads[0].filename,
        'fixture.txt',
      );
    });

    it('stops for approval and keeps the existing navigation restrictions', async () => {
      const call = makeCall(client);
      const tool = 'computer_use';
      const url = `${fixtureUrl}/computer`;
      await call('goto', { url });
      const decision = { decision: 'require_confirmation', reason: 'fixture' };
      const requested = providerCalls(tool, [
        [
          'navigate',
          { url: `${fixtureUrl}/editor`, safety_decision: decision },
        ],
      ]);
      assert.deepEqual(
        (await call('computerAction', { tool, calls: requested })).safetyChecks,
        [decision],
      );
      assert.equal((await call('url')).url, url);
      const approved = await call('computerAction', {
        tool,
        calls: requested,
        acknowledgeSafetyChecks: true,
      });
      assert.equal(approved.url, `${fixtureUrl}/editor`);
      assert.equal(
        JSON.parse(approved.output[0].result[0].text).safety_acknowledgement,
        true,
      );
      const back = await call('computerAction', {
        tool,
        calls: providerCalls(tool, [['go_back', {}]]),
      });
      assert.equal(back.url, url);
      const failed = await call('computerAction', {
        tool,
        calls: providerCalls(tool, [
          ['navigate', { url: 'file:///disallowed-fixture.html' }],
          ['go_forward', {}],
        ]),
      });
      assert.equal(failed.errors[0].code, 'failed');
      assert.equal(failed.errors[0].message, 'Navigation is blocked');
      assert.equal(failed.errors[1].code, 'not_run');
      const unsupported = await call('computerAction', {
        tool,
        calls: providerCalls(tool, [['click_at', {}]]),
      });
      assert.equal(unsupported.errors[0].code, 'unsupported');
    });
  });

  describe('runs every kind of computer use action', () => {
    for (const tool of tools) {
      it(`dispatches keyboard and mouse input from ${tool}`, async () => {
        const client = new WebSocket(`${endpoint}?token=${token}`);
        try {
          await once(client, 'open');
          const call = makeCall(client);
          await call('goto', { url: `${fixtureUrl}/computer` });
          await call('viewport', { width: 640, height: 480 });
          await call('computerAction', { tool, calls: [] });
          await call('evaluate', {
            content: 'document.querySelector("#text").focus()',
          });
          const actions: [string, object][] =
            tool === 'computer'
              ? [
                  ['type', { text: 'fixture' }],
                  ['keypress', { keys: ['Enter'] }],
                  ['click', { x: 24, y: 16, button: 'right' }],
                  ['double_click', { x: 24, y: 16 }],
                  [
                    'drag',
                    {
                      path: [
                        [230, 100],
                        [310, 140],
                      ],
                    },
                  ],
                  ['scroll', { x: 60, y: 40, scroll_x: 0, scroll_y: 308 }],
                ]
              : tool === 'computer_use'
                ? [
                    ['type', { text: 'fixture' }],
                    ['press_key', { key: 'Enter' }],
                    ['right_click', { x: 39, y: 32 }],
                    ['double_click', { x: 39, y: 32 }],
                    [
                      'drag_and_drop',
                      { start_x: 360, start_y: 210, end_x: 480, end_y: 290 },
                    ],
                    [
                      'scroll',
                      {
                        x: 100,
                        y: 80,
                        direction: 'down',
                        magnitude_in_pixels: 308,
                      },
                    ],
                  ]
                : [
                    ['type', { text: 'fixture' }],
                    ['key', { text: 'Enter' }],
                    ['right_click', { coordinate: [24, 16] }],
                    ['double_click', { coordinate: [24, 16] }],
                    [
                      'left_click_drag',
                      { start_coordinate: [230, 100], coordinate: [310, 140] },
                    ],
                    [
                      'scroll',
                      {
                        coordinate: [60, 40],
                        scroll_direction: 'down',
                        scroll_amount: 3,
                      },
                    ],
                  ];
          const result = await call('computerAction', {
            tool,
            calls: providerCalls(tool, actions),
          });
          assert.deepEqual(result.errors, []);
          const { value } = await call('evaluate', {
            content:
              '({ text: document.querySelector("#text").value, events, scrollY })',
          });
          assert.equal(value.text, 'fixture');
          for (const event of [
            'keydown',
            'contextmenu',
            'dblclick',
            'mousemove',
            'wheel',
          ]) {
            assert.ok(value.events.includes(event), `Missing ${event}`);
          }
          assert.equal(
            value.scrollY,
            tool === 'computer' || tool === 'computer_use' ? 308 : 300,
          );
        } finally {
          client.terminate();
          await app.getLifecycle().whenIdle();
        }
      });
    }
  });
});
