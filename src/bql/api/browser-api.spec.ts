import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { it as test } from 'mocha';
import { runInNewContext } from 'node:vm';
import Sinon from 'sinon';
import {
  BQLBrowserAPI,
  BadRequest,
  Timeout,
} from '@browserless.io/browserless';
import { CDPSessionEvent } from 'puppeteer-core/internal/api/CDPSession.js';

class CDP extends EventEmitter {
  constructor(readonly targetId = 'test') {
    super();
  }
  url() {
    return `ws://localhost/devtools/page/${this.targetId}`;
  }
  calls: Array<{ method: string; params: any }> = [];
  value: any = true;
  handler?: (method: string, params: any) => any;
  async send(method: string, params: any = {}) {
    this.calls.push({ method, params });
    return this.handler?.(method, params) ?? { result: { value: this.value } };
  }
  _closed = false;
  dispose() {
    this._closed = true;
    this.emit(CDPSessionEvent.Disconnected);
  }
}

class API extends BQLBrowserAPI {
  constructor(readonly client = new CDP()) {
    super({
      browser: {} as any,
      config: {} as any,
      logger: { error: Sinon.stub() } as any,
      req: {} as any,
      blockConsentModals: false,
    });
    this.mainCDP = client as any;
    this.browserCDP = client as any;
  }
  async setup() {
    await this.setupTarget(this.mainCDP, 'page');
  }
  use(handler: Parameters<typeof this.requestPipeline.use>[0]) {
    return this.requestPipeline.use(handler);
  }
  listeners(event: string) {
    return this.events.listenerCount(event);
  }
}

test('answers page dialogs during setup and retains only bounded notices', async () => {
  const api = new API();
  const url = `https://example.com/${'u'.repeat(3000)}`;
  const long = 'x'.repeat(3000);
  const open = (type: string, message: string) =>
    api.client.emit('Page.javascriptDialogOpening', {
      type,
      message,
      url,
      defaultPrompt: long,
    });
  api.client.handler = (method) => {
    if (method === 'Page.enable') open('alert', 'first');
    if (method === 'Page.handleJavaScriptDialog')
      throw new Error('No dialog is showing');
  };
  await api.setup();
  open('beforeunload', '');
  for (let i = 0; i < 18; i++) open('confirm', `Confirm ${i}`);
  open('prompt', long);
  assert.deepEqual(
    api.client.calls
      .filter(({ method }) => method === 'Page.handleJavaScriptDialog')
      .map(({ params }) => params.accept),
    [true, true, ...Array<boolean>(19).fill(false)],
  );
  const { dialogs } = api.takeNotices();
  assert.equal(dialogs.length, 20);
  assert.deepEqual(dialogs[0], {
    type: 'beforeunload',
    message: '',
    url: url.slice(0, 2000),
    accepted: true,
  });
  assert.deepEqual(dialogs.at(-1), {
    type: 'prompt',
    message: 'x'.repeat(2000),
    url: url.slice(0, 2000),
    accepted: false,
    defaultPrompt: 'x'.repeat(2000),
  });
  assert.deepEqual(api.takeNotices(), {});
  await api.close();
});

test('neither answers nor reports dialogs owned by another client', async () => {
  class ExternalDialogOwner extends API {
    protected override dialogAnswer() {
      return null;
    }
  }
  const api = new ExternalDialogOwner();
  await api.setup();
  api.client.emit('Page.javascriptDialogOpening', {
    type: 'alert',
    message: 'Owned',
    url: 'https://example.com/',
  });
  assert.ok(
    !api.client.calls.some(
      ({ method }) => method === 'Page.handleJavaScriptDialog',
    ),
  );
  assert.deepEqual(api.takeNotices(), {});
  await api.close();
});

test('subclass JavaScript policy follows the core execution setting', async () => {
  class PolicyAPI extends API {
    scriptsAllowed() {
      return this.isJavaScriptEnabled;
    }
  }
  const api = new PolicyAPI();
  assert.equal(api.scriptsAllowed(), true);
  await api.javaScriptEnabled({ enabled: false });
  assert.equal(api.scriptsAllowed(), false);
  await api.javaScriptEnabled({ enabled: true });
  assert.equal(api.scriptsAllowed(), true);
  await api.javaScriptEnabled({ enabled: false });
  await api.javaScriptEnabled({});
  assert.equal(api.scriptsAllowed(), true);
});

test('evaluate returns primitive values and surfaces script exceptions', async () => {
  const api = new API();
  api.client.value = 42;
  assert.equal((await api.evaluate({ content: '40 + 2' })).value, 42);
  assert.equal(
    await runInNewContext(api.client.calls[0].params.expression),
    42,
  );
  api.client.handler = () => ({
    exceptionDetails: {
      text: 'failed',
      exception: { description: 'script failed' },
    },
  });
  await assert.rejects(
    api.evaluate({ content: 'throw new Error()' }),
    /script failed/,
  );
});

test('page metadata remains available when content readback is blocked', async () => {
  class ProtectedAPI extends API {
    protected override async beforeReadback() {
      throw new Error('CaptureBlocked');
    }
  }
  const api = new ProtectedAPI();
  api.client.value = 'metadata';
  assert.equal((await api.url()).value, 'metadata');
  assert.equal((await api.title()).value, 'metadata');
  await assert.rejects(
    api.evaluate({ content: 'document.body.innerText' }),
    /CaptureBlocked/,
  );
});

test('response readback policy can differ from page capture policy', async () => {
  class ResponseAPI extends API {
    protected override async beforeReadback() {
      throw new Error('CaptureBlocked');
    }
    protected override async beforeResponseBodyReadback() {}
  }
  const api = new ResponseAPI();
  api.client.handler = () => ({
    body: 'response payload',
    base64Encoded: false,
  });
  assert.deepEqual(await api.getResponseBody('r'), {
    body: 'response payload',
    base64Encoded: false,
  });
  await assert.rejects(
    api.evaluate({ content: 'document.body.innerText' }),
    /CaptureBlocked/,
  );
  await api.close();
});

test('evaluate handles long semicolon sequences without blocking', async function () {
  this.timeout(1000);
  const api = new API();
  api.client.handler = async (_method, params) => ({
    result: { value: await runInNewContext(params.expression) },
  });
  assert.equal(
    (await api.evaluate({ content: ';'.repeat(40_000) + 'return 42;' })).value,
    42,
  );
  assert.equal(
    (await api.evaluate({ content: '42 ' + ';'.repeat(40_000) })).value,
    42,
  );
});

test('evaluate bounds downloaded scripts including chunked bodies', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/small') return void res.end('"héllo"');
    const body = ' '.repeat(10 * 1024 * 1024) + '42';
    if (req.url === '/known')
      res.setHeader('Content-Length', Buffer.byteLength(body));
    else res.setHeader('Transfer-Encoding', 'chunked');
    res.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const api = new API();
  api.client.handler = async (_method, params) => ({
    result: {
      value: await runInNewContext(params.expression, {
        fetch,
        AbortSignal,
        TextDecoder,
      }),
    },
  });
  try {
    assert.equal(
      (await api.evaluate({ url: `http://127.0.0.1:${address.port}/small` }))
        .value,
      'héllo',
    );
    for (const path of ['known', 'chunked']) {
      await assert.rejects(
        api.evaluate({ url: `http://127.0.0.1:${address.port}/${path}` }),
        /Script exceeds/,
      );
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await api.close();
  }
});

test('deep selectors are rejected before CDP dispatch', async () => {
  const api = new API();
  await assert.rejects(
    api.querySelector({ selector: '< iframe button', visible: false }),
    /not supported/,
  );
  assert.equal(api.client.calls.length, 0);
});

test('target setup can defer Runtime while console capture enables it on demand', async () => {
  class DeferredRuntime extends API {
    protected override async setupRuntime() {}
  }
  const api = new DeferredRuntime();
  await api.setup();
  assert.equal(
    api.client.calls.some((call) => call.method === 'Runtime.enable'),
    false,
  );
  await api.ensureConsoleCapture();
  assert.equal(
    api.client.calls.some((call) => call.method === 'Runtime.enable'),
    true,
  );
  await api.close();
});

test('pre-rule interception stays behind destination policy', async () => {
  class BeforeRules extends API {
    protected override async beforeRequestRules() {
      return {
        method: 'Fetch.fulfillRequest' as const,
        params: { responseCode: 204 },
      };
    }
    blockDestinations() {
      Object.assign(this.config, {
        getBlockedURLPatterns: () => ['https://'],
        getBlockedNetworkRanges: () => null,
        getSelfNavigationHosts: () => [],
      });
    }
  }
  const api = new BeforeRules();
  await api.setup();
  await api.reject({ enabled: true, url: ['*'] });
  api.client.emit('Fetch.requestPaused', {
    requestId: 'r',
    request: { url: 'https://example.com/', method: 'GET' },
    resourceType: 'Document',
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(api.client.calls.at(-1)?.method, 'Fetch.fulfillRequest');
  api.blockDestinations();
  api.client.emit('Fetch.requestPaused', {
    requestId: 's',
    request: { url: 'https://example.com/', method: 'GET' },
    resourceType: 'Document',
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(api.client.calls.at(-1)?.method, 'Fetch.failRequest');
  assert.equal(api.client.calls.at(-1)?.params.errorReason, 'Failed');
  for (const response of [
    { responseStatusCode: 302 },
    { responseErrorReason: 'Failed' },
  ]) {
    api.client.emit('Fetch.requestPaused', {
      requestId: 'response',
      request: { url: 'https://example.com/', method: 'GET' },
      resourceType: 'Document',
      ...response,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(api.client.calls.at(-1)?.method, 'Fetch.continueRequest');
  }
  await api.close();
});

test('navigation listeners precede dispatch and return document metadata', async () => {
  const api = new API();
  api.client.handler = (method) => {
    if (method === 'Page.navigate') {
      api.client.emit('Page.navigatedWithinDocument', {
        frameId: 'main',
        url: 'https://example.com/old#beforeunload',
        navigationType: 'historyApi',
      });
      api.client.emit('Network.responseReceived', {
        type: 'Document',
        loaderId: 'new',
        response: {
          url: 'https://example.com/',
          status: 201,
          statusText: 'Created',
          remoteIPAddress: '127.0.0.1',
          remotePort: 443,
        },
      });
      api.client.emit('Page.frameNavigated', {
        frame: { id: 'main', loaderId: 'new', url: 'https://example.com/' },
      });
      api.client.emit('Page.navigatedWithinDocument', {
        frameId: 'main',
        url: 'https://example.com/rewritten',
        navigationType: 'historyApi',
      });
      api.client.emit('Page.lifecycleEvent', {
        frameId: 'main',
        loaderId: 'new',
        name: 'load',
      });
      return { frameId: 'main', loaderId: 'new' };
    }
    return undefined;
  };
  const result = await api.goto({ url: 'https://example.com/', timeout: 100 });
  assert.equal(result.status, 201);
  assert.equal(result.url, 'https://example.com/');
  assert.equal(api.client.listenerCount('Page.lifecycleEvent'), 0);
});

test('expired subresource interceptions do not fail a new navigation', async () => {
  const api = new API();
  await api.setup();
  api.client.handler = (method) => {
    if (method === 'Fetch.continueRequest')
      throw new Error('Invalid InterceptionId');
    if (method === 'Page.navigate') {
      api.client.emit('Fetch.requestPaused', {
        requestId: 'old-resource',
        request: { url: 'https://example.com/old.png', method: 'GET' },
        resourceType: 'Image',
      });
      setImmediate(() => {
        api.client.emit('Page.frameNavigated', {
          frame: {
            id: 'main',
            loaderId: 'new',
            url: 'https://example.com/new',
          },
        });
        api.client.emit('Page.lifecycleEvent', {
          frameId: 'main',
          loaderId: 'new',
          name: 'load',
        });
      });
      return { frameId: 'main', loaderId: 'new' };
    }
    return undefined;
  };
  try {
    const result = await api.goto({
      url: 'https://example.com/new',
      timeout: 100,
    });
    assert.equal(result.url, 'https://example.com/new');
  } finally {
    await api.close();
  }
});

test('navigation ignores old documents and removes listeners on timeout', async () => {
  const api = new API();
  const waiting = api.waitForNavigation('load', 10);
  api.client.emit('Page.lifecycleEvent', {
    frameId: 'main',
    loaderId: 'old',
    name: 'load',
  });
  await assert.rejects(waiting, /timed out/);
  assert.equal(api.client.listenerCount('Page.lifecycleEvent'), 0);
  assert.ok(
    !api.client.calls.some(({ method }) => method === 'Page.stopLoading'),
  );
});

test('a timed-out goto stops its load before returning', async () => {
  const api = new API();
  api.client.handler = (method) => {
    if (method === 'Page.stopLoading') return new Promise(() => {});
    return undefined;
  };
  await assert.rejects(
    api.goto({ url: 'https://example.com/slow', timeout: 10 }),
    Timeout,
  );
  assert.equal(api.client.calls.at(-1)?.method, 'Page.stopLoading');
});

test('cached history restores settle without replayed lifecycle events', async () => {
  const api = new API();
  const waits = ['load', 'domContentLoaded', 'networkIdle'];
  const waiting = api.waitForNavigation(waits, 20);
  api.client.emit('Page.frameNavigated', {
    type: 'BackForwardCacheRestore',
    frame: {
      id: 'main',
      loaderId: 'cached',
      url: 'https://example.com/cached',
    },
  });
  assert.equal((await waiting).url, 'https://example.com/cached');
  assert.equal(api.client.listenerCount('Page.lifecycleEvent'), 0);
  const ordinary = api.waitForNavigation(waits, 20);
  api.client.emit('Page.frameNavigated', {
    type: 'Navigation',
    frame: { id: 'main', loaderId: 'new', url: 'https://example.com/new' },
  });
  await assert.rejects(ordinary, Timeout);
});

test('PDF document responses settle navigation without page lifecycle events', async () => {
  const api = new API();
  api.client.handler = (method) =>
    method === 'Page.getFrameTree'
      ? { frameTree: { frame: { id: 'main' } } }
      : undefined;
  await api.setup();
  const waiting = api.waitForNavigation('load', 20);
  api.client.emit('Network.responseReceived', {
    type: 'Document',
    frameId: 'main',
    loaderId: 'pdf',
    response: {
      url: 'https://example.com/file.pdf',
      mimeType: 'application/pdf',
      status: 200,
      statusText: '',
    },
  });
  const result = await waiting;
  assert.equal(result.url, 'https://example.com/file.pdf');
  assert.equal(result.status, 200);
  assert.equal(result.text, 'ok');
  const child = api.waitForNavigation('load', 20);
  api.client.emit('Network.responseReceived', {
    type: 'Document',
    frameId: 'child',
    loaderId: 'child-pdf',
    response: {
      url: 'https://example.com/child.pdf',
      mimeType: 'application/pdf',
      status: 200,
    },
  });
  await assert.rejects(child, /timed out/);
  await api.close();
});

test('strict idle waits for pending first bytes and transfer silence within its grace', async () => {
  const clock = Sinon.useFakeTimers();
  const api = new API();
  try {
    await api.setup();
    api.client.emit('Network.requestWillBeSent', {
      requestId: 'image',
      loaderId: 'new',
      type: 'Image',
      request: { url: 'https://example.com/image', method: 'GET' },
    });
    let finished = false;
    const waiting = api
      .waitForNavigation('networkIdle', 10_000)
      .then((result) => {
        finished = true;
        return result;
      });
    api.client.emit('Page.frameNavigated', {
      frame: { id: 'main', loaderId: 'new', url: 'https://example.com/' },
    });
    api.client.emit('Page.lifecycleEvent', {
      frameId: 'main',
      loaderId: 'new',
      name: 'networkAlmostIdle',
    });
    await clock.tickAsync(1500);
    assert.equal(finished, false);
    api.client.emit('Network.loadingFinished', { requestId: 'image' });
    await clock.tickAsync(900);
    api.client.emit('Network.dataReceived', {
      requestId: 'stream',
      dataLength: 10,
    });
    await clock.tickAsync(900);
    assert.equal(finished, false);
    await clock.tickAsync(100);
    assert.equal(finished, true);
    assert.equal((await waiting).time, 3400);
  } finally {
    await api.close();
    clock.restore();
  }
});

test('strict idle grace resets on a new document and remains bounded for stalled requests', async () => {
  const clock = Sinon.useFakeTimers();
  const api = new API();
  try {
    await api.setup();
    api.client.emit('Network.requestWillBeSent', {
      requestId: 'stalled',
      loaderId: 'old',
      type: 'Fetch',
      request: { url: 'https://example.com/poll', method: 'GET' },
    });
    let finished = false;
    const waiting = api
      .waitForNavigation('networkIdle', 10_000)
      .then((result) => {
        finished = true;
        return result;
      });
    const document = (loaderId: string) => {
      api.client.emit('Page.frameNavigated', {
        frame: { id: 'main', loaderId, url: `https://example.com/${loaderId}` },
      });
      api.client.emit('Page.lifecycleEvent', {
        frameId: 'main',
        loaderId,
        name: 'networkAlmostIdle',
      });
    };
    document('old');
    await clock.tickAsync(4000);
    document('new');
    await clock.tickAsync(2000);
    assert.equal(finished, false);
    await clock.tickAsync(1000);
    assert.equal((await waiting).url, 'https://example.com/new');
    assert.equal(clock.countTimers(), 0);
  } finally {
    await api.close();
    clock.restore();
  }
});

test('fulfill preserves bytes and emits unambiguous content headers', async () => {
  for (const [body, expected] of [
    [{ body: 'é' }, Buffer.from('é')],
    [{ body: 'hello', base64Body: null }, Buffer.from('hello')],
    [{ base64Body: 'YR==' }, Buffer.from('a')],
    [{ base64Body: 'AP8B/g==' }, Buffer.from([0, 255, 1, 254])],
  ] as const) {
    const api = new API();
    await api.setup();
    await api.fulfill({
      url: ['*'],
      ...body,
      contentType: 'application/octet-stream',
      headers: [
        { name: 'content-type', value: 'text/plain' },
        { name: 'X-Test', value: 'kept' },
      ],
    });
    api.client.emit('Fetch.requestPaused', {
      requestId: 'binary',
      request: { url: 'https://example.com/', method: 'GET' },
      resourceType: 'XHR',
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    const fulfilled = api.client.calls.find(
      (call) => call.method === 'Fetch.fulfillRequest',
    )!.params;
    assert.deepEqual(Buffer.from(fulfilled.body, 'base64'), expected);
    assert.deepEqual(fulfilled.responseHeaders, [
      { name: 'Content-Type', value: 'application/octet-stream' },
      { name: 'X-Test', value: 'kept' },
      { name: 'Content-Length', value: String(expected.length) },
    ]);
    await api.close();
  }
});

test('fulfill rejects invalid status and body rules before intercepting requests', async () => {
  const api = new API();
  for (const status of [99, 600, 1000, 200.5, NaN])
    await assert.rejects(api.fulfill({ url: ['*'], status }), BadRequest);
  for (const base64Body of ['%%%not-base64%%%', 'a', 'a===', 'AA=A'])
    await assert.rejects(api.fulfill({ url: ['*'], base64Body }), BadRequest);
  for (const base64Body of ['', 'AP8B/g==', 'AP8B/g'])
    await api.fulfill({ url: ['*'], status: 201, base64Body });
  await api.close();
});

test('a rejected fulfillment fails the paused request instead of stranding it', async () => {
  const api = new API();
  await api.setup();
  await api.fulfill({ url: ['*'], body: 'hello' });
  api.client.handler = (method) => {
    if (method === 'Fetch.fulfillRequest') throw new Error('Rejected by CDP');
    return {};
  };
  api.client.emit('Fetch.requestPaused', {
    requestId: 'rejected',
    request: { url: 'https://example.com/', method: 'GET' },
    resourceType: 'XHR',
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(
    api.client.calls.find((call) => call.method === 'Fetch.failRequest')
      ?.params,
    { requestId: 'rejected', errorReason: 'Failed' },
  );
  await api.close();
});

test('ordered Fetch dispatcher sends exactly one terminal action', async () => {
  const api = new API();
  await api.setup();
  await api.reject({ enabled: true, url: ['*blocked*'], operator: 'or' });
  await api.fulfill({
    url: ['*'],
    operator: 'or',
    body: 'hello',
    contentType: 'text/plain',
  });
  api.client.emit('Fetch.requestPaused', {
    requestId: 'r',
    request: { url: 'https://example.com/blocked', method: 'GET' },
    resourceType: 'Document',
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(
    api.client.calls
      .filter((c) => /Fetch\.(fail|fulfill|continue)Request/.test(c.method))
      .map((c) => c.method),
    ['Fetch.failRequest'],
  );
  assert.equal(
    api.client.calls.find((c) => c.method === 'Fetch.failRequest')?.params
      .errorReason,
    'Failed',
  );
  await api.reject({ enabled: false, operator: 'or' });
  api.client.emit('Fetch.requestPaused', {
    requestId: 's',
    request: { url: 'https://example.com/', method: 'GET' },
    resourceType: 'Document',
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const fulfilled = api.client.calls.find(
    (c) => c.method === 'Fetch.fulfillRequest',
  )!;
  assert.equal(fulfilled.params.body, Buffer.from('hello').toString('base64'));
});

test('raw coordinate click uses CDP input and preserves result shape', async () => {
  const api = new API();
  const result = await api.click({
    x: 12,
    y: 34,
    wait: false,
    scroll: false,
    visible: false,
  });
  assert.equal(result.x, 12);
  assert.equal(result.y, 34);
  assert.deepEqual(
    api.client.calls.map((c) => c.params.type),
    ['mouseMoved', 'mousePressed', 'mouseReleased'],
  );
});

test('screenshot clicks account for mobile viewport scaling', async () => {
  const api = new API();
  api.client.handler = async (method, params) =>
    method === 'Runtime.evaluate'
      ? {
          result: {
            value: await runInNewContext(params.expression, {
              window: { devicePixelRatio: 2, visualViewport: { scale: 0.4 } },
            }),
          },
        }
      : {};
  const { x, y } = await api.click({
    x: 240,
    y: 160,
    coordinates: 'screenshot',
  });
  assert.deepEqual({ x, y }, { x: 300, y: 200 });
});

test('press, hover and release preserve the held button and combine modifiers', async () => {
  const api = new API();
  Object.assign(api, { heldModifiers: 8 });
  const press = {
    x: 12,
    y: 34,
    action: 'down' as const,
    button: 'right' as const,
  };
  await api.click(press);
  const hover = { x: 56, y: 78, modifiers: ['Control' as const] };
  await api.hover(hover);
  const release = { ...press, x: 56, y: 78, action: 'up' as const };
  await api.click(release);
  assert.deepEqual(
    api.client.calls.map(({ params }) => params),
    [
      { type: 'mouseMoved', x: 12, y: 34, modifiers: 8 },
      {
        type: 'mousePressed',
        x: 12,
        y: 34,
        button: 'right',
        clickCount: 1,
        modifiers: 8,
      },
      {
        type: 'mouseMoved',
        x: 56,
        y: 78,
        button: 'right',
        buttons: 2,
        modifiers: 10,
      },
      {
        type: 'mouseMoved',
        x: 56,
        y: 78,
        button: 'right',
        buttons: 2,
        modifiers: 8,
      },
      {
        type: 'mouseReleased',
        x: 56,
        y: 78,
        button: 'right',
        clickCount: 1,
        modifiers: 8,
      },
    ],
  );
});

test('a release clears only the matching held button', async () => {
  const api = new API();
  await api.click({ x: 12, y: 34, action: 'down', button: 'right' });
  await api.click({ x: 12, y: 34, action: 'up' });
  await api.hover({ x: 23, y: 45 });
  assert.equal(api.client.calls.at(-1)?.params.buttons, 2);
  await api.click({ x: 12, y: 34 });
  await api.hover({ x: 56, y: 78 });
  assert.equal(api.client.calls.at(-1)?.params.buttons, 2);
  await api.click({ x: 56, y: 78, button: 'right' });
  await api.hover({ x: 23, y: 45 });
  assert.deepEqual(api.client.calls.at(-1)?.params, {
    type: 'mouseMoved',
    x: 23,
    y: 45,
  });
});

test('click navigation timeout prevents a delayed press and validates wait conditions', async () => {
  const api = new API();
  let presses = 0;
  api.client.handler = async (method, params) => {
    if (method === 'Input.dispatchMouseEvent' && params.type === 'mouseMoved')
      await new Promise((resolve) => setTimeout(resolve, 60));
    if (method === 'Input.dispatchMouseEvent' && params.type === 'mousePressed')
      presses++;
    return {};
  };
  await assert.rejects(
    api.click({ x: 12, y: 34, waitUntil: 'load', timeout: 20 }),
    /navigation/i,
  );
  assert.equal(presses, 0);
  await assert.rejects(
    api.click({ x: 12, y: 34, waitUntil: 'bogus' }),
    /Invalid waitUntil/,
  );
  await api.click({ x: 12, y: 34, waitUntil: null });
  assert.equal(presses, 1);
});

test('drag releases its button even when the last move fails again during cleanup', async () => {
  const api = new API();
  api.client.handler = async (method, params) => {
    if (
      method === 'Input.dispatchMouseEvent' &&
      params.type === 'mouseMoved' &&
      params.x === 20
    )
      throw new Error('move failed');
    return {};
  };
  await assert.rejects(
    api.drag({
      path: [
        { x: 10, y: 13 },
        { x: 60, y: 28 },
      ],
    }),
    /move failed/,
  );
  assert.deepEqual(api.client.calls.at(-1)?.params, {
    type: 'mouseReleased',
    x: 20,
    y: 16,
    button: 'left',
    clickCount: 1,
  });
  await api.hover({ x: 14, y: 24 });
  assert.deepEqual(api.client.calls.at(-1)?.params, {
    type: 'mouseMoved',
    x: 14,
    y: 24,
  });
});

test('wheel scroll prefers explicit coordinates, then the pointer, then the viewport center', async () => {
  const api = new API();
  api.client.handler = (method) =>
    method === 'Page.getLayoutMetrics'
      ? {
          cssVisualViewport: { clientWidth: 444, clientHeight: 330 },
        }
      : {};
  await api.scroll({ deltaX: 40 });
  await api.hover({ x: 54, y: 197 });
  await api.scroll({ deltaY: -70 });
  await api.scroll({ x: 8, y: 17, deltaX: 5, deltaY: 20, modifiers: ['Alt'] });
  assert.deepEqual(
    api.client.calls
      .filter(({ params }) => params.type === 'mouseWheel')
      .map(({ params }) => params),
    [
      { type: 'mouseWheel', x: 222, y: 165, deltaX: 40, deltaY: 0 },
      { type: 'mouseWheel', x: 54, y: 197, deltaX: 0, deltaY: -70 },
      { type: 'mouseWheel', x: 8, y: 17, deltaX: 5, deltaY: 20, modifiers: 1 },
    ],
  );
});

test('captures use raw CDP and return base64 and size', async () => {
  const api = new API();
  api.client.handler = () => ({ data: 'aGVsbG8=' });
  assert.equal(
    (await api.screenshot({ options: { type: 'png' } })).base64,
    'aGVsbG8=',
  );
  assert.equal((await api.pdf({})).size, 5);
  assert.deepEqual(
    api.client.calls
      .filter(
        (c) =>
          c.method === 'Page.captureScreenshot' ||
          c.method === 'Page.printToPDF',
      )
      .map((c) => c.method),
    ['Page.captureScreenshot', 'Page.printToPDF'],
  );
});

test('capture retries once after document replacement but leaves a slow unchanged document alone', async () => {
  const clock = Sinon.useFakeTimers();
  try {
    for (const swapped of [false, true]) {
      const api = new API();
      let finish!: (value: { data: string }) => void;
      let count = 0;
      api.client.handler = (method) => {
        if (method === 'Page.captureScreenshot') {
          if (++count === 1)
            return new Promise((resolve) => {
              finish = resolve;
            });
          return { data: 'cmV0cnk=' };
        }
        return undefined;
      };
      const pending = api.screenshot({ options: { timeout: 20_000 } });
      await clock.tickAsync(10);
      api.client.emit('Page.frameNavigated', {
        frame: {
          id: swapped ? 'main' : 'child',
          parentId: swapped ? undefined : 'main',
          loaderId: 'new',
          url: 'https://example.com/',
        },
      });
      await clock.tickAsync(5000);
      if (swapped) {
        await clock.tickAsync(5000);
        assert.equal((await pending).base64, 'cmV0cnk=');
        assert.equal(count, 2);
      } else {
        assert.equal(count, 1);
        finish({ data: 'c2xvdw==' });
        assert.equal((await pending).base64, 'c2xvdw==');
      }
      assert.equal(api.client.listenerCount('Page.frameNavigated'), 0);
      await api.close();
    }
  } finally {
    clock.restore();
  }
});

test('capture does not retry a replaced document after its deadline', async () => {
  const clock = Sinon.useFakeTimers();
  const api = new API();
  try {
    api.client.handler = (method) =>
      method === 'Page.captureScreenshot' ? new Promise(() => {}) : undefined;
    const pending = assert.rejects(
      api.screenshot({ options: { timeout: 200 } }),
      {
        name: 'Timeout',
        message: 'Timeout of 200ms reached while capturing screenshot',
      },
    );
    await clock.tickAsync(10);
    api.client.emit('Page.frameNavigated', {
      frame: { id: 'main', loaderId: 'new', url: 'https://example.com/' },
    });
    await clock.tickAsync(190);
    await pending;
    assert.equal(
      api.client.calls.filter((c) => c.method === 'Page.captureScreenshot')
        .length,
      1,
    );
    assert.equal(api.client.listenerCount('Page.frameNavigated'), 0);
    assert.equal(clock.countTimers(), 0);
  } finally {
    await api.close();
    clock.restore();
  }
});

test('element capture uses coordinates from the same scroll position as its rectangle', async () => {
  const api = new API();
  const node = {
    getBoundingClientRect: () => ({ x: 20, y: 30, width: 100, height: 80 }),
    scrollIntoView() {},
  };
  api.client.handler = async (method, params) => {
    if (method === 'Runtime.evaluate')
      return {
        result: {
          value: await runInNewContext(params.expression, {
            document: { querySelectorAll: () => [node] },
            getComputedStyle: () => ({}),
            scrollX: 10,
            scrollY: 15,
          }),
        },
      };
    if (method === 'Page.getLayoutMetrics')
      return { cssVisualViewport: { pageX: 110, pageY: 215 } };
    if (method === 'Page.captureScreenshot') return { data: 'b2s=' };
    return undefined;
  };
  await api.screenshot({
    selector: '#target',
    options: { fromSurface: false },
  });
  assert.deepEqual(
    api.client.calls.find((c) => c.method === 'Page.captureScreenshot')?.params
      .clip,
    { x: 30, y: 45, width: 100, height: 80, scale: 1 },
  );
  await api.close();
});

test('screenshot clips retain relative offsets and scale and reject empty intersections', async () => {
  const api = new API();
  api.client.value = { x: 20, y: 30, width: 100, height: 80 };
  api.client.handler = (method) =>
    method === 'Page.getFrameTree'
      ? { frameTree: { frame: { id: 'main' } } }
      : method === 'Page.getLayoutMetrics'
        ? {
            cssVisualViewport: {
              pageX: 10,
              pageY: 15,
              clientWidth: 300,
              clientHeight: 200,
            },
          }
        : method === 'Page.captureScreenshot'
          ? { data: 'aGVsbG8=' }
          : undefined;
  await api.screenshot({
    selector: 'button',
    options: { clip: { x: 5, y: 7, width: 40, height: 20 } },
  });
  assert.deepEqual(
    api.client.calls.find((c) => c.method === 'Page.captureScreenshot')?.params
      .clip,
    { x: 35, y: 52, width: 40, height: 20, scale: 1 },
  );
  await assert.rejects(
    api.screenshot({
      options: {
        clip: { x: 900, y: 900, width: 40, height: 20 },
        captureBeyondViewport: false,
      },
    }),
    BadRequest,
  );
  await api.screenshot({
    options: { clip: { x: 2, y: 3, width: 40, height: 20, scale: 2 } },
  });
  assert.equal(
    api.client.calls.filter((c) => c.method === 'Page.captureScreenshot').at(-1)
      ?.params.clip.scale,
    2,
  );
});

test('failed subresources exclude documents, cancellations and intentional rules', async () => {
  const api = new API();
  await api.setup();
  for (const [id, type, status, canceled, errorText] of [
    ['css', 'Stylesheet', 404, false, 'net::ERR_FAILED'],
    ['image', 'Image', 200, false, 'net::ERR_CONNECTION_RESET'],
    ['document', 'Document', 500, false, 'net::ERR_FAILED'],
    ['canceled', 'Stylesheet', 200, true, 'net::ERR_ABORTED'],
    ['blocked', 'Stylesheet', 200, false, 'net::ERR_BLOCKED_BY_CLIENT'],
    ['intentional', 'Stylesheet', 500, false, 'net::ERR_FAILED'],
  ] as const) {
    api.client.emit('Network.requestWillBeSent', {
      requestId: id,
      type,
      request: { url: `https://example.com/${id}`, method: 'GET', headers: {} },
    });
    api.client.emit('Network.responseReceived', {
      requestId: id,
      type,
      hasExtraInfo: true,
      response: { url: `https://example.com/${id}`, status, headers: {} },
    });
    api.client.emit('Network.loadingFailed', {
      requestId: id,
      canceled,
      errorText,
    });
  }
  await api.reject({ enabled: true, url: ['*/intentional'] });
  assert.deepEqual(api.failedSubResources(), { total: 2, stylesheets: 1 });
  await api.close();
});

test('intentional fulfillment survives regex cache eviction', async () => {
  const api = new API();
  await api.setup();
  try {
    await api.fulfill({ regex: ['(?<=/)asset-'], status: 404 });
    api.client.handler = (method) => {
      if (method === 'Fetch.fulfillRequest') api.client.emit('fulfilled');
    };
    for (let i = 0; i < 129; i++) {
      const id = String(i);
      const url = `https://example.com/asset-${id}`;
      const request = { url, method: 'GET', headers: {} };
      const publishRequest = () =>
        api.client.emit('Network.requestWillBeSent', {
          requestId: id,
          type: 'Image',
          request,
        });
      if (i !== 0) publishRequest();
      const fulfilled = once(api.client, 'fulfilled');
      api.client.emit('Fetch.requestPaused', {
        requestId: `fetch-${id}`,
        networkId: id,
        request,
        resourceType: 'Image',
      });
      await fulfilled;
      if (i === 0) {
        // The Fetch command can finish before Network publishes the request.
        await new Promise<void>((resolve) => setImmediate(resolve));
        publishRequest();
      }
      api.client.emit('Network.responseReceived', {
        requestId: id,
        type: 'Image',
        response: { url, status: 404, headers: {} },
      });
    }
    assert.deepEqual(api.failedSubResources(), { total: 0, stylesheets: 0 });
  } finally {
    await api.close();
  }
});

for (const [wait, operator, status, expected] of [
  [true, 'and', 200, null],
  [false, 'and', 200, null],
  [false, 'or', 500, 404],
  [false, 'and', 404, 404],
] as const) {
  test(`async response matching rechecks extra info (wait: ${wait}, ${operator} ${status})`, async () => {
    const api = new API();
    await api.setup();
    try {
      const url = 'https://example.com/asset';
      api.client.emit('Network.responseReceived', {
        requestId: 'asset',
        type: 'Image',
        hasExtraInfo: true,
        response: { url, status: 200, headers: {} },
      });
      const response = api.response({
        regex: ['(?<=/)asset$'],
        status: [status],
        operator,
        wait,
        timeout: 500,
        includeBody: false,
      });
      api.client.emit('Network.responseReceivedExtraInfo', {
        requestId: 'asset',
        statusCode: 404,
        headers: {},
      });
      assert.equal((await response)?.[0]?.status ?? null, expected);
    } finally {
      await api.close();
    }
  });
}

for (const kind of ['request', 'response'] as const) {
  test(`${kind} history keeps confirmed matches at the deadline`, async () => {
    const api = new API();
    await api.setup();
    const post = Worker.prototype.postMessage;
    const stub = Sinon.stub(Worker.prototype, 'postMessage').callsFake(
      function (this: Worker, message, transferList) {
        setTimeout(() => post.call(this, message, transferList), 150);
      },
    );
    try {
      const url = 'https://example.com/submit';
      for (const [id, method, address] of [
        ['first', 'POST', url],
        ['second', 'GET', 'https://example.com/asset'],
      ]) {
        api.client.emit('Network.requestWillBeSent', {
          requestId: id,
          type: 'Image',
          request: { url: address, method, headers: {} },
        });
        api.client.emit('Network.responseReceived', {
          requestId: id,
          type: 'Image',
          response: { url: address, status: 200, headers: {} },
        });
      }
      const result = await api[kind]({
        method: ['POST'],
        regex: ['(?<=/)asset$'],
        operator: 'or',
        wait: true,
        timeout: 50,
        includeBody: false,
      });
      assert.deepEqual(
        result?.map((record) => record.url),
        [url],
      );
    } finally {
      stub.restore();
      await api.close();
    }
  });
}

test('async response matching ignores history cleared by content', async () => {
  const api = new API();
  await api.setup();
  try {
    api.client.handler = (method) => {
      if (method === 'Page.getFrameTree')
        return { frameTree: { frame: { id: 'test', url: 'about:blank' } } };
      if (method === 'Page.setDocumentContent')
        api.client.emit('Page.lifecycleEvent', {
          frameId: 'test',
          loaderId: 'new',
          name: 'init',
        });
      return undefined;
    };
    api.client.emit('Network.responseReceived', {
      requestId: 'old',
      type: 'Image',
      response: {
        url: 'https://example.com/old/asset',
        status: 200,
        headers: {},
      },
    });
    const response = api.response({
      regex: ['(?<=/)asset$'],
      wait: true,
      timeout: 500,
      includeBody: false,
    });
    await api.content({ html: '<p>New document</p>', waitUntil: [] });
    assert.equal(await response, null);
  } finally {
    await api.close();
  }
});

test('a response snapshot waits for its initial regex scan', async () => {
  const api = new API();
  await api.setup();
  const post = Worker.prototype.postMessage;
  const stub = Sinon.stub(Worker.prototype, 'postMessage').callsFake(function (
    this: Worker,
    message,
    transferList,
  ) {
    setTimeout(() => post.call(this, message, transferList), 150);
  });
  try {
    const url = 'https://example.com/asset';
    api.client.emit('Network.responseReceived', {
      requestId: 'asset',
      type: 'Image',
      response: { url, status: 200, headers: {} },
    });
    const found = await api.response({
      regex: ['(?<=/)asset$'],
      wait: false,
      includeBody: false,
    });
    assert.deepEqual(
      found?.map((record) => record.url),
      [url],
    );
  } finally {
    stub.restore();
    await api.close();
  }
});

for (const [event, message, hint] of [
  ['console', 'evaluate timed out after 50ms', 'use the console subscription'],
  [
    'request',
    'waitForEvent: Waiting failed, timed out after 50ms for event request',
    'use waitForRequest',
  ],
  ['response', 'evaluate timed out after 50ms', 'use waitForResponse'],
  ['Console', 'evaluate timed out after 50ms'],
  ['app:ready', 'evaluate timed out after 50ms'],
  ['constructor', 'evaluate timed out after 50ms'],
  ['request', 'Target closed'],
] as const) {
  test(`waitForEvent preserves the error for ${event}: ${message}`, async () => {
    const api = new API();
    const original = new Error(message);
    api.client.handler = () => {
      throw original;
    };
    await assert.rejects(api.waitForEvent({ event, timeout: 50 }), (error) => {
      assert.equal(error, original);
      if (hint) {
        assert.ok(original.message.startsWith(message));
        assert.ok(
          original.message.includes(`If you meant a BrowserQL event, ${hint}`),
        );
      } else {
        assert.equal(original.message, message);
      }
      return true;
    });
  });
}

test('waitForEvent allows a DOM event named request', async () => {
  const api = new API();
  const { time } = await api.waitForEvent({ event: 'request', timeout: 50 });
  assert.equal(typeof time, 'number');
});

test('duration arguments reject timer overflow rather than firing immediately', async () => {
  const api = new API();
  for (const run of [
    () => api.waitForTimeout({ time: 3e9 }),
    () => api.waitForSelector({ selector: '#x', timeout: 3e9 }),
    () => api.waitForFunction({ fn: 'false', timeout: 3e9 }),
    () => api.waitForEvent({ event: 'later', timeout: 3e9 }),
    () => api.waitForNetworkIdle({ timeout: 3e9 }),
    () => api.waitForRequest({ urls: ['*'], timeout: 3e9 }),
    () => api.switchToWindow({ timeout: 3e9 }),
    () => api.screenshot({ options: { timeout: 3e9 } }),
    () => api.pdf({ options: { timeout: 3e9 } }),
    () => api.request({ wait: true, timeout: 3e9 }),
    () => api.response({ wait: true, timeout: 3e9 }),
  ])
    await assert.rejects(async () => run(), /2147483647/);
});

test('preferences treats null and zero as reads and rejects invalid viewport dimensions', async () => {
  const api = new API();
  api.preferences({ timeout: 1250 });
  assert.equal(api.preferences({ timeout: 0 }).timeout, 1250);
  assert.equal(api.preferences({ timeout: null }).timeout, 1250);
  await assert.rejects(api.viewport({ width: 0, height: 10 }), /dimensions/);
});

test('invalid primitive arguments keep their customer-input error classification', async () => {
  class LoadedScript extends API {
    protected override async fetchScript() {
      return '42';
    }
  }
  const api = new LoadedScript();
  api.client.value = 42;
  assert.equal(
    (await api.evaluate({ content: null, url: 'https://example.com/script' }))
      .value,
    42,
  );
  await assert.rejects(api.evaluate({ content: '' }), BadRequest);
  await assert.rejects(api.addScriptTag({ content: '' }), BadRequest);
  await assert.rejects(api.addStyleTag({ content: '' }), BadRequest);
  await assert.rejects(
    api.waitForSelector({ selector: 'input', visible: true, hidden: true }),
    BadRequest,
  );
  await assert.rejects(api.fulfill({ status: 200 }), BadRequest);
  await api.fulfill({ url: [], status: 200 });
  assert.throws(() => api.preferences({ timeout: -1 }), BadRequest);
});

test('commit navigation settles on the new main document without load', async () => {
  const api = new API();
  const waiting = api.waitForNavigation('commit', 20);
  api.client.emit('Page.frameNavigated', {
    frame: { id: 'main', loaderId: 'new', url: 'https://example.com/' },
  });
  assert.equal((await waiting).url, 'https://example.com/');
});

test('response waits release body listeners after the shared timeout budget', async () => {
  const api = new API();
  await api.setup();
  api.client.emit('Network.requestWillBeSent', {
    requestId: 'r',
    request: { url: 'https://example.com/', method: 'GET', headers: {} },
    type: 'Document',
  });
  api.client.emit('Network.responseReceived', {
    requestId: 'r',
    response: { url: 'https://example.com/', status: 200, headers: {} },
    type: 'Document',
  });
  const result = await api.response({ wait: true, timeout: 10, url: ['*'] });
  assert.equal(result?.[0].body, null);
  assert.equal(api.listeners('body'), 0);
});

test('Fetch handler failure fails closed rather than leaving a paused request', async () => {
  const api = new API();
  await api.setup();
  api.use(() => {
    throw new Error('handler failed');
  });
  api.client.emit('Fetch.requestPaused', {
    requestId: 'r',
    request: { url: 'https://example.com/', method: 'GET' },
    resourceType: 'Document',
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(
    api.client.calls.filter((c) => c.method === 'Fetch.failRequest').length,
    1,
  );
});

test('CSS queries enter open shadow roots without touching frame documents', async () => {
  const api = new API();
  const button = {
    id: 'shadow-button',
    childElementCount: 0,
    className: '',
    innerHTML: 'Save',
    innerText: 'Save',
    localName: 'button',
    outerHTML: '<button>Save</button>',
  };
  const host = {
    shadowRoot: {
      querySelectorAll: (selector: string) =>
        selector === 'button' ? [button] : [],
    },
  };
  const frame = {
    get contentDocument() {
      throw new Error('Unexpected frame access');
    },
  };
  const document = {
    querySelectorAll: (selector: string) =>
      selector === '*' ? [host, frame] : [],
  };
  api.client.handler = async (method, params) =>
    method === 'Runtime.evaluate'
      ? {
          result: {
            value: await runInNewContext(params.expression, { document }),
          },
        }
      : undefined;
  assert.equal(
    (await api.querySelector({ selector: 'button' })).id,
    'shadow-button',
  );
  assert.equal(await api.querySelectorAll({ selector: '.missing' }), null);
});

test('content preserves the status contract and evaluates on the supplied target', async () => {
  const api = new API();
  const secondary = new CDP();
  secondary.handler = (method, params) => {
    if (method === 'Page.getFrameTree')
      return {
        frameTree: {
          frame: { id: 'secondary', url: 'https://example.com/secondary' },
        },
      };
    if (method === 'Page.setDocumentContent')
      secondary.emit('Page.lifecycleEvent', {
        frameId: 'secondary',
        loaderId: 'new',
        name: 'init',
      });
    return method === 'Runtime.evaluate'
      ? {
          result: {
            value: params.expression.includes('location.href')
              ? 'https://example.com/secondary'
              : true,
          },
        }
      : {};
  };
  const result = await api.content({
    html: '<h1>Hello</h1>',
    cdp: secondary as any,
    waitUntil: [],
  });
  assert.equal(result.status, 200);
  assert.equal(result.url, 'https://example.com/secondary');
  assert.equal(api.client.calls.length, 0);
});

test('PDF accepts primitive marginTop and waits for requested fonts', async () => {
  const api = new API();
  api.client.handler = (method) =>
    method === 'Page.printToPDF'
      ? { data: 'aGVsbG8=' }
      : { result: { value: true } };
  await api.pdf({ options: { marginTop: '1in', waitForFonts: true } });
  const print = api.client.calls.find((c) => c.method === 'Page.printToPDF')!;
  assert.equal(print.params.marginTop, 1);
  assert.ok(
    api.client.calls.find(
      (c) =>
        c.method === 'Runtime.evaluate' &&
        c.params.expression.includes('document.fonts.ready'),
    ),
  );
});

test('PDF rejects long invalid dimensions without blocking', async function () {
  this.timeout(1000);
  const api = new API();
  await assert.rejects(
    api.pdf({ options: { width: '9'.repeat(40_000) + 'x' } }),
    /Invalid css unit/,
  );
  await assert.rejects(api.pdf({ options: { width: '612', height: '792' } }), {
    message: 'Invalid css unit: 612',
  });
});

test('cookie partition keys map sourceOrigin and preserve the result shape', async () => {
  const api = new API();
  api.client.handler = (method) =>
    method === 'Network.getCookies'
      ? {
          cookies: [
            {
              name: 'session',
              value: 'test',
              domain: 'example.com',
              path: '/',
              expires: -1,
              secure: false,
              httpOnly: false,
            },
          ],
        }
      : {
          result: {
            value: {
              url: 'https://example.com/',
              domain: 'example.com',
              path: '/',
            },
          },
        };
  const result = await api.cookies({
    cookies: [
      {
        name: 'session',
        value: 'test',
        url: 'https://example.com/',
        partitionKey: { sourceOrigin: 'https://example.com/' },
      },
    ],
  });
  assert.equal(
    api.client.calls.find((c) => c.method === 'Network.setCookies')!.params
      .cookies[0].partitionKey.topLevelSite,
    'https://example.com/',
  );
  assert.equal(result.cookies[0].sameSite, undefined);
  assert.equal(result.cookies[0].url, 'http://example.com/');
});

test('network idle excludes ongoing event streams', async () => {
  const api = new API();
  await api.setup();
  api.client.emit('Network.requestWillBeSent', {
    requestId: 'sse',
    type: 'EventSource',
    request: { url: 'http://example.com/sse', method: 'GET', headers: {} },
  });
  api.client.emit('Network.responseReceived', {
    requestId: 'sse',
    type: 'EventSource',
    response: {
      url: 'http://example.com/sse',
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    },
  });
  await api.waitForNetworkIdle({ idleTime: 5, timeout: 100 });
  await api.close();
});

test('close cancels network and navigation waits without retaining listeners', async () => {
  const api = new API();
  const request = api.waitForRequest({ urls: ['*'], timeout: 100 });
  const navigation = api.waitForNavigation('load', 100);
  const idle = api.waitForNetworkIdle({ idleTime: 50, timeout: 100 });
  const assertions = [
    assert.rejects(request, /closed/),
    assert.rejects(navigation, /no longer running/),
    assert.rejects(idle, /closed/),
  ];
  await api.close();
  await Promise.all(assertions);
  assert.equal(api.client.listenerCount('Page.frameNavigated'), 0);
  assert.equal(api.listeners('close'), 0);
});

test('network waits filter future events, reuse history and retain zero-timeout waits', async () => {
  const api = new API();
  await api.setup();
  try {
    for (const kind of ['request', 'response'] as const) {
      const wait = (timeout: number) =>
        kind === 'request'
          ? api.waitForRequest({ urls: ['*selected*'], timeout })
          : api.waitForResponse({ urls: ['*selected*'], timeout });
      const emit = (id: string) => {
        const record = {
          url: `https://example.com/${id}`,
          method: 'GET',
          headers: {},
          status: 201,
        };
        api.client.emit(
          kind === 'request'
            ? 'Network.requestWillBeSent'
            : 'Network.responseReceived',
          {
            requestId: id,
            type: 'Fetch',
            [kind]: record,
          },
        );
      };
      await assert.rejects(wait(10), new RegExp(`Network ${kind} timed out`));
      const waiting = wait(0);
      emit('unrelated');
      await new Promise((resolve) => setTimeout(resolve, 20));
      emit('selected');
      assert.deepEqual(
        (await waiting).map(({ id }) => id),
        ['selected'],
      );
      assert.deepEqual(
        (await wait(10)).map(({ id }) => id),
        ['selected'],
      );
    }
  } finally {
    await api.close();
  }
});

test('and filters require every supplied pattern, including patterns in one field', async () => {
  const api = new API();
  await api.setup();
  api.client.emit('Network.requestWillBeSent', {
    requestId: 'r',
    request: { url: 'https://example.com/path', method: 'GET', headers: {} },
    type: 'Document',
  });
  assert.equal(
    api.hasMadeRequest({
      urls: ['*example.com*', '*missing*'],
      operator: 'and',
    }),
    null,
  );
  assert.equal(
    api.hasMadeRequest({ urls: ['*example.com*', '*missing*'], operator: 'or' })
      ?.length,
    1,
  );
});

test('typing samples the whole requested delay range', async () => {
  const api = new API();
  api.client.value = { x: 1, y: 2, width: 10, height: 10 };
  const clock = Sinon.useFakeTimers();
  const random = Sinon.stub(Math, 'random').returns(0.5);
  try {
    let finished = false;
    const typing = api
      .type({ selector: 'input', text: 'a', delay: [10, 30] })
      .then(() => {
        finished = true;
      });
    await clock.tickAsync(10);
    assert.equal(finished, false);
    await clock.tickAsync(10);
    await typing;
    assert.equal(finished, true);
  } finally {
    random.restore();
    clock.restore();
  }
});

test('typing dispatches key events so native keyboard listeners receive text', async () => {
  const api = new API();
  api.client.value = { x: 1, y: 2, width: 10, height: 10 };
  await api.type({ selector: 'input', text: '', delay: [] as any });
  await api.type({ selector: 'input', text: '', delay: [0] as any });
  await api.type({ selector: 'input', text: 'a\n' });
  const keys = api.client.calls.filter(
    (c) => c.method === 'Input.dispatchKeyEvent',
  );
  assert.deepEqual(
    keys.map((c) => c.params.type),
    ['keyDown', 'keyUp', 'keyDown', 'keyUp'],
  );
  assert.equal(keys[2].params.key, 'Enter');
});

test('html with a selector returns its children rather than its wrapper', async () => {
  const api = new API();
  const node = {
    nodeType: 1,
    innerHTML: '<b>Hello</b>',
    childNodes: [{ markup: '<b>Hello</b>' }],
    outerHTML: '<section><b>Hello</b></section>',
    getBoundingClientRect: () => ({ x: 0, y: 0, width: 10, height: 10 }),
  };
  const document = {
    querySelectorAll: (selector: string) =>
      selector === 'section' ? [node] : [],
    documentElement: {},
  };
  class XMLSerializer {
    serializeToString(item: { markup: string }) {
      return item.markup;
    }
  }
  api.client.handler = async (method, params) =>
    method === 'Runtime.evaluate'
      ? {
          result: {
            value: await runInNewContext(params.expression, {
              document,
              Node: { ELEMENT_NODE: 1 },
              XMLSerializer,
              getComputedStyle: () => ({}),
            }),
          },
        }
      : undefined;
  assert.equal((await api.html({ selector: 'section' })).html, '<b>Hello</b>');
});

test('reject rules have priority over earlier fulfill rules', async () => {
  const api = new API();
  await api.setup();
  await api.fulfill({ url: ['*'], body: 'fallback' });
  await api.reject({ enabled: true, url: ['*blocked*'] });
  api.client.emit('Fetch.requestPaused', {
    requestId: 'r',
    request: { url: 'https://example.com/blocked', method: 'GET' },
    resourceType: 'Document',
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(
    api.client.calls.filter((c) => c.method === 'Fetch.failRequest').length,
    1,
  );
});

test('screenshot validates quality and clip before capture', async () => {
  const api = new API();
  await assert.rejects(
    api.screenshot({ options: { type: 'png', quality: 50 } }),
    /quality/,
  );
  await assert.rejects(
    api.screenshot({ options: { clip: { x: 0, y: 0, width: 0, height: 1 } } }),
    /clip/,
  );
  await assert.rejects(
    api.screenshot({ selector: '#x', options: { fullPage: true } }),
    /exclusive/,
  );
  assert.equal(api.client.calls.length, 0);
});

test('capture timeout restores transparent background overrides', async () => {
  const api = new API();
  api.client.handler = (method) =>
    method === 'Page.captureScreenshot' ? new Promise(() => {}) : {};
  await assert.rejects(
    api.screenshot({ options: { omitBackground: true, timeout: 10 } }),
    Timeout,
  );
  assert.equal(
    api.client.calls.at(-1)?.method,
    'Emulation.setDefaultBackgroundColorOverride',
  );
  assert.deepEqual(api.client.calls.at(-1)?.params, {});
});

test('capture and readback hooks run before CDP read operations', async () => {
  class Hooks extends API {
    readonly sequence: string[] = [];
    protected override async beforeReadback() {
      this.sequence.push('read');
    }
    protected override async beforeCapture() {
      this.sequence.push('capture');
    }
    protected override async beforeNavigate() {
      this.sequence.push('before');
    }
    protected override async afterNavigate() {
      this.sequence.push('after');
    }
    protected override async onClose() {
      this.sequence.push('close');
    }
  }
  const api = new Hooks();
  api.client.handler = (method) =>
    method === 'Page.captureScreenshot'
      ? { data: 'aGVsbG8=' }
      : { result: { value: true } };
  await api.evaluate({ content: 'true' });
  await api.screenshot({});
  await api.close();
  assert.deepEqual(api.sequence, ['read', 'capture', 'close']);
});

test('invalid and excessive network regexes are rejected when registered', async () => {
  const api = new API();
  for (const regex of ['(?=x', 'x'.repeat(201)]) {
    for (const run of [
      () => api.reject({ enabled: true, regex: [regex] }),
      () => api.fulfill({ regex: [regex], body: 'test' }),
      () => api.request({ regex: [regex], wait: false }),
      () => api.response({ regex: [regex], wait: false }),
      () =>
        api.text({
          clean: {
            removeRegex: true,
            regexes: [regex],
            removeNonTextNodes: false,
            removeAttributes: false,
            selectors: [],
          },
        }),
    ]) {
      await assert.rejects(run(), {
        name: 'BadRequest',
        extensions: { code: 'BAD_REQUEST' },
      });
    }
  }
});

test('network regexes reject and fulfill JS-only matches before continuing other requests', async () => {
  const api = new API();
  await api.setup();
  try {
    await api.reject({ enabled: true, regex: ['ads(?=/)'] });
    await api.fulfill({ regex: ['(?<=/)(ad)\\1$'], body: 'stub' });
    for (const [path, expected] of [
      ['/ads/banner', 'Fetch.failRequest'],
      ['/adad', 'Fetch.fulfillRequest'],
      ['/ads.txt', 'Fetch.continueRequest'],
    ]) {
      api.client.handler = (method) => {
        if (/^Fetch\.(fail|fulfill|continue)Request$/.test(method))
          api.client.emit('decision', method);
      };
      const decision = once(api.client, 'decision');
      api.client.emit('Fetch.requestPaused', {
        requestId: path,
        request: { url: `https://example.com${path}`, method: 'GET' },
        resourceType: 'Image',
      });
      assert.deepEqual(await decision, [expected]);
    }
  } finally {
    await api.close();
  }
});

test('a burst of paused requests does not bypass regex rules', async () => {
  const api = new API();
  await api.setup();
  try {
    await api.reject({ enabled: true, regex: ['ads(?=/)'] });
    const methods = new Map<string, string>();
    api.client.handler = (method, { requestId }) => {
      if (/^Fetch\.(fail|continue)Request$/.test(method)) {
        methods.set(requestId, method);
        if (methods.size === 300) api.client.emit('decisions');
      }
    };
    const done = once(api.client, 'decisions');
    for (let i = 0; i < 300; i++)
      api.client.emit('Fetch.requestPaused', {
        requestId: String(i),
        request: {
          url: `https://example.com/${i % 2 ? 'ads' : 'images'}/${i}`,
          method: 'GET',
        },
        resourceType: 'Image',
      });
    await done;
    for (let i = 0; i < 300; i++)
      assert.equal(
        methods.get(String(i)),
        i % 2 ? 'Fetch.failRequest' : 'Fetch.continueRequest',
      );
  } finally {
    await api.close();
  }
});

test('an indeterminate Fetch rule fails closed within one evaluation budget', async () => {
  const api = new API();
  await api.setup();
  const clock = Sinon.stub(performance, 'now').callThrough();
  const post = Sinon.stub(Worker.prototype, 'postMessage').callsFake(function (
    this: Worker,
  ) {
    clock.returns(performance.now() + 1500);
    this.emit('message', false);
  });
  try {
    await api.fulfill({ regex: ['ads(?=/)', 'assets(?=/)'], body: 'stub' });
    api.client.handler = (method) => {
      if (/^Fetch\.(fail|fulfill|continue)Request$/.test(method))
        api.client.emit('decision', method);
    };
    const decision = once(api.client, 'decision');
    api.client.emit('Fetch.requestPaused', {
      requestId: 'asset',
      request: { url: 'https://example.com/assets/logo', method: 'GET' },
      resourceType: 'Image',
    });
    assert.deepEqual(await decision, ['Fetch.failRequest']);
    assert.equal(post.callCount, 1);
  } finally {
    post.restore();
    clock.restore();
    await api.close();
  }
});

test('disabling reject applies to decisions still awaiting a regex result', async () => {
  const api = new API();
  await api.setup();
  const post = Worker.prototype.postMessage;
  const stub = Sinon.stub(Worker.prototype, 'postMessage').callsFake(function (
    this: Worker,
    message,
    transferList,
  ) {
    void api.reject({ enabled: false });
    post.call(this, message, transferList);
  });
  try {
    await api.reject({ enabled: true, regex: ['ads(?=/)'] });
    api.client.handler = (method) => {
      if (/^Fetch\.(fail|continue)Request$/.test(method))
        api.client.emit('decision', method);
    };
    const decision = once(api.client, 'decision');
    api.client.emit('Fetch.requestPaused', {
      requestId: 'asset',
      request: { url: 'https://example.com/ads/asset', method: 'GET' },
      resourceType: 'Image',
    });
    assert.deepEqual(await decision, ['Fetch.continueRequest']);
  } finally {
    stub.restore();
    await api.close();
  }
});

test('network regexes handle ambiguous alternations without blocking', function () {
  this.timeout(15000);
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import assert from 'node:assert/strict';
    import { BQLBrowserAPI } from '@browserless.io/browserless';
    import { EventEmitter } from 'node:events';
    class API extends BQLBrowserAPI {
      async setup() {
        this.mainCDP = new EventEmitter();
        this.mainCDP.send = async () => ({});
        await this.setupTarget(this.mainCDP, 'page');
      }
    }
    const api = new API({ browser: {}, config: {}, logger: {}, req: {} });
    await api.setup();
    api.mainCDP.emit('Network.requestWillBeSent', {
      requestId: 'r', type: 'Document',
      request: { url: 'https://example.com/' + 'a'.repeat(40000) + '!', method: 'GET', headers: {} },
    });
    const args = { regex: ['(a|aa)+$'], wait: false };
    assert.equal(await api.request(args), null);
    args.regex = ['example[.]com', 'missing'];
    assert.equal((await api.request(args)).length, 1);
    assert.equal(await api.request({ ...args, operator: 'and' }), null);
    assert.equal((await api.request({ ...args, regex: ['example[.]com', 'a+!$'], operator: 'and' })).length, 1);
    assert.equal(await api.request({ url: ['*a*a*a*a*a*a*a*a*b'], wait: false }), null);
    assert.equal((await api.request({ url: ['https://example.com/*!'], wait: false })).length, 1);
    api.waitForSelector = async () => ({});
    api.evaluate = async () => ({value: 'a'.repeat(40000) + '!', time: 0});
    const clean = {removeRegex:true, regexes:['(a|aa)+$'], removeNonTextNodes:false, removeAttributes:false, selectors:[]};
    assert.equal((await api.text({clean})).text, 'a'.repeat(40000) + '!');
    clean.regexes = ['A+'];
    assert.equal((await api.text({clean})).text, ' !');
  `,
    ],
    { timeout: 10000, encoding: 'utf8' },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

test('intentional document rejects return null status instead of navigate errors', async () => {
  const api = new API();
  await api.reject({ enabled: true, url: ['*blocked*'] });
  api.client.handler = (method) => {
    if (method !== 'Page.navigate') return undefined;
    api.client.emit('Page.frameNavigated', {
      frame: {
        id: 'main',
        loaderId: 'new',
        url: 'chrome-error://chromewebdata/',
      },
    });
    api.client.emit('Page.lifecycleEvent', {
      frameId: 'main',
      loaderId: 'new',
      name: 'load',
    });
    return { errorText: 'net::ERR_ABORTED' };
  };
  const result = await api.goto({ url: 'https://example.com/blocked' });
  assert.equal(result.status, null);
  assert.equal(result.rejected, true);
});

test('navigation error policy preserves settled responses and clears stale metadata', async () => {
  class SettledAPI extends API {
    protected override onNavigationError(_errorText: string): void {}
  }
  const api = new SettledAPI();
  const wait = Sinon.stub(api, 'waitForNavigation');
  api.client.handler = (method) =>
    method === 'Page.navigate'
      ? { errorText: 'net::ERR_CONNECTION_REFUSED' }
      : undefined;
  for (const [status, rejected, expected] of [
    [null, false, 'net::ERR_CONNECTION_REFUSED'],
    [200, false, null],
    [404, false, null],
    [null, true, null],
  ] as const) {
    const response = { status, rejected } as any;
    wait.resolves(response);
    assert.equal(await api.goto({ url: 'https://example.com' }), response);
    assert.equal(api.lastNavigationError(), expected);
  }
  wait.rejects(new Error('deadline'));
  await assert.rejects(api.goto({ url: 'https://example.com' }), /deadline/);
  assert.equal(api.lastNavigationError(), null);
  await api.close();
});

test('content waits for the new document and every requested lifecycle event', async () => {
  const api = new API();
  api.client.handler = (method) => {
    if (method === 'Page.getFrameTree')
      return {
        frameTree: {
          frame: { id: 'main', loaderId: 'same', url: 'about:blank' },
        },
      };
    if (method === 'Page.setDocumentContent') {
      api.client.emit('Page.lifecycleEvent', {
        frameId: 'main',
        loaderId: 'same',
        name: 'networkIdle',
      });
      api.client.emit('Page.lifecycleEvent', {
        frameId: 'main',
        loaderId: 'same',
        name: 'init',
      });
      api.client.emit('Page.lifecycleEvent', {
        frameId: 'main',
        loaderId: 'same',
        name: 'load',
      });
    }
    return { result: { value: 'about:blank' } };
  };
  let settled = false;
  const content = api
    .content({
      html: '<h1>new</h1>',
      waitUntil: ['load', 'networkIdle'],
      timeout: 100,
    })
    .then((result) => {
      settled = true;
      return result;
    });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(settled, false);
  api.client.emit('Page.lifecycleEvent', {
    frameId: 'main',
    loaderId: 'same',
    name: 'networkIdle',
  });
  assert.equal((await content).status, 200);
});

test('event streams deliver network payloads and cancellation wakes idle readers', async () => {
  const api = new API();
  await api.setup();
  const events = api.streamEvents<{ url: string }>('request');
  api.client.emit('Network.requestWillBeSent', {
    requestId: 'r',
    request: { url: 'https://example.com/data', method: 'POST', headers: {} },
    type: 'Fetch',
  });
  assert.equal((await events.next()).value.url, 'https://example.com/data');
  const idle = events.next();
  await events.return(undefined);
  assert.equal((await idle).done, true);
  assert.equal(api.listeners('request'), 0);
  const neverRead = api.streamEvents('request');
  await neverRead.return(undefined);
  assert.equal(api.listeners('request'), 0);
  const closing = api.streamEvents('response');
  const pending = closing.next();
  await api.close();
  assert.equal((await pending).done, true);
});

test('console capture emits serializable arguments and exception locations once', async () => {
  const api = new API();
  await api.setup();
  await api.ensureConsoleCapture();
  await api.ensureConsoleCapture();
  const events = api.streamEvents<any>('console');
  api.client.emit('Runtime.consoleAPICalled', {
    type: 'warning',
    args: [
      { type: 'string', value: 'hello' },
      { type: 'number', value: 42 },
    ],
    stackTrace: {
      callFrames: [
        { url: 'https://example.com/', lineNumber: 3, columnNumber: 7 },
      ],
    },
  });
  const message = (await events.next()).value;
  assert.equal(message.type, 'warning');
  assert.equal(message.text, 'hello 42');
  assert.deepEqual(message.args, ['"hello"', '42']);
  assert.equal(message.location.lineNumber, 3);
  api.client.emit('Runtime.exceptionThrown', {
    exceptionDetails: {
      text: 'Uncaught',
      exception: { description: 'Error: failed' },
      lineNumber: 8,
      columnNumber: 2,
    },
  });
  assert.equal((await events.next()).value.text, 'Error: failed');
  await events.return(undefined);
  await api.close();
});

test('response bodies use the originating target after a window switch', async () => {
  const api = new API();
  await api.setup();
  api.client.handler = (method) =>
    method === 'Network.getResponseBody'
      ? { body: 'original', base64Encoded: false }
      : {};
  api.client.emit('Network.requestWillBeSent', {
    requestId: 'r',
    request: { url: 'https://example.com/data', method: 'GET', headers: {} },
    type: 'Fetch',
  });
  api.client.emit('Network.responseReceived', {
    requestId: 'r',
    response: { url: 'https://example.com/data', status: 200, headers: {} },
    type: 'Fetch',
  });
  const body = api.getResponseBody('r', 100);
  api.mainCDP = new CDP() as any;
  api.client.emit('Network.loadingFinished', { requestId: 'r' });
  assert.deepEqual(await body, { body: 'original', base64Encoded: false });
  api.client.handler = () => {
    throw new Error('Response data no longer available');
  };
  assert.deepEqual(await api.getResponseBody('r'), {
    body: 'original',
    base64Encoded: false,
  });
  await api.close();
});

test('response body reads respect received-byte limits and pending reservations', async () => {
  const api = new API();
  await api.setup();
  let finish!: (body: any) => void;
  const reads: string[] = [];
  api.client.handler = (method, params) => {
    if (method !== 'Network.getResponseBody') return {};
    reads.push(params.requestId);
    if (params.requestId === 'pending')
      return new Promise((resolve) => {
        finish = resolve;
      });
    return { body: 'body', base64Encoded: false };
  };
  const response = (id: string, size: number, type = 'Fetch') => {
    api.client.emit('Network.responseReceived', {
      requestId: id,
      type,
      response: { url: `https://example.com/${id}`, status: 200, headers: {} },
    });
    for (const dataLength of [size / 2, size / 2])
      api.client.emit('Network.dataReceived', { requestId: id, dataLength });
    api.client.emit('Network.loadingFinished', { requestId: id });
  };
  response('pending', 6 * 1024 * 1024);
  response('budget', 6 * 1024 * 1024);
  response('large', 10 * 1024 * 1024 + 1);
  response('oversized', 20_000_001, 'Script');
  assert.deepEqual(reads, ['pending']);
  assert.equal(await api.getResponseBody('oversized'), null);
  assert.equal((await api.getResponseBody('large'))?.body, 'body');
  finish({ body: 'body', base64Encoded: false });
  await new Promise<void>((resolve) => setImmediate(resolve));
  response('released', 6 * 1024 * 1024);
  assert.deepEqual(reads, ['pending', 'large', 'released']);
  response('cache-boundary', 10 * 1024 * 1024, 'Document');
  assert.equal(reads.at(-1), 'cache-boundary');
  response('read-boundary', 20_000_000, 'Stylesheet');
  assert.equal(reads.at(-1), 'cache-boundary');
  assert.equal((await api.getResponseBody('read-boundary'))?.body, 'body');
  assert.equal(reads.at(-1), 'read-boundary');
  await api.close();
});

test('response fallback reads preserve decoded-body semantics and serialize concurrent callers', async () => {
  const api = new API();
  await api.setup();
  let active = 0;
  let peak = 0;
  const payloads = [
    'é'.repeat(6_000_000),
    'b'.repeat(8_000_000),
    Buffer.alloc(16_000_000, 7).toString('base64'),
  ];
  api.client.handler = async (method, params) => {
    if (method !== 'Network.getResponseBody') return {};
    peak = Math.max(peak, ++active);
    await new Promise<void>((resolve) => setImmediate(resolve));
    active--;
    return {
      body: payloads[Number(params.requestId)],
      base64Encoded: params.requestId === '2',
    };
  };
  for (let i = 0; i < payloads.length; i++) {
    api.client.emit('Network.responseReceived', {
      requestId: String(i),
      type: 'Fetch',
      response: { url: `https://example.com/${i}`, status: 200, headers: {} },
    });
    // Skip eager caching so this exercises the fallback path, not retained bodies.
    api.client.emit('Network.dataReceived', {
      requestId: String(i),
      dataLength: i === 2 ? 16_000_000 : 12_000_000,
    });
    api.client.emit('Network.loadingFinished', { requestId: String(i) });
  }
  const results = await Promise.all([
    api.response({ wait: false }),
    api.response({ wait: false }),
  ]);
  assert.equal(peak, 1);
  for (const records of results) {
    assert.equal(records?.length, 3);
    assert.equal(records?.[0].body, payloads[0]);
    assert.equal(records?.[1].body, payloads[1]);
    assert.equal(records?.[2].body?.length, payloads[2].length);
    assert.ok(records?.[2].body === payloads[2]);
    assert.equal(records?.[2].base64Encoded, true);
  }
  assert.equal(
    (await api.getResponseBody('2'))?.body.length,
    payloads[2].length,
  );
  await api.close();
});

for (const phase of ['initial', 'queued', 'invalidated'] as const) {
  test(`response body readback abandons ${phase} policy waits safely`, async () => {
    let release!: () => void;
    let calls = 0;
    class Paused extends API {
      protected override async beforeResponseBodyReadback() {
        if (++calls === (phase === 'initial' ? 1 : 2))
          await new Promise<void>((resolve) => (release = resolve));
      }
    }
    const api = new Paused();
    await api.setup();
    const seen: string[] = [];
    api.client.handler = (method, params) => {
      if (method === 'Network.getResponseBody') seen.push(params.requestId);
      return { body: 'ok', base64Encoded: false };
    };
    const response = () =>
      api.client.emit('Network.responseReceived', {
        requestId: 'old',
        type: 'Fetch',
        response: { url: 'https://example.com', status: 200, headers: {} },
      });
    try {
      response();
      api.client.emit('Network.dataReceived', {
        requestId: 'old',
        dataLength: 11_000_000,
      });
      api.client.emit('Network.loadingFinished', { requestId: 'old' });
      const waiting = api.getResponseBody(
        'old',
        phase === 'invalidated' ? 1000 : 25,
      );
      await new Promise<void>((resolve) => setImmediate(resolve));
      if (phase === 'invalidated') {
        response();
        release();
      }
      assert.equal(await waiting, null);
      assert.equal((await api.getResponseBody('fresh', 100))?.body, 'ok');
      release();
      await new Promise<void>((resolve) => setImmediate(resolve));
      assert.deepEqual(seen, ['fresh']);
    } finally {
      release?.();
      await api.close();
    }
  });
}

test('timed-out fallback reads retain their slot until CDP settles', async () => {
  const api = new API();
  await api.setup();
  const clock = Sinon.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout'],
  });
  let finish!: (value: any) => void;
  let reads = 0;
  api.client.handler = (method) => {
    if (method !== 'Network.getResponseBody') return {};
    reads++;
    return new Promise((resolve) => {
      finish = resolve;
    });
  };
  api.client.emit('Network.responseReceived', {
    requestId: 'slow',
    type: 'Fetch',
    response: { url: 'https://example.com/slow', status: 200, headers: {} },
  });
  api.client.emit('Network.dataReceived', {
    requestId: 'slow',
    dataLength: 11_000_000,
  });
  api.client.emit('Network.loadingFinished', { requestId: 'slow' });
  try {
    const first = api.getResponseBody('slow', 10);
    await clock.tickAsync(10);
    assert.equal(await first, null);
    const second = api.getResponseBody('slow', 10);
    await clock.tickAsync(10);
    assert.equal(await second, null);
    assert.equal(reads, 1);
    // A caller that already timed out stays abandoned even if the wall clock moves back.
    clock.setSystemTime(0);
    finish({ body: 'late', base64Encoded: false });
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(reads, 1);
    api.client.handler = () => ({ body: 'recovered', base64Encoded: false });
    assert.equal((await api.getResponseBody('slow', 100))?.body, 'recovered');
  } finally {
    await api.close();
    clock.restore();
  }
});

for (const wait of [false, true]) {
  test(`response wait:${wait} preserves its body timeout scope`, async () => {
    const api = new API();
    await api.setup();
    api.preferences({ timeout: 25 });
    for (const id of ['first', 'second'])
      api.client.emit('Network.responseReceived', {
        requestId: id,
        type: 'Fetch',
        response: {
          url: `https://example.com/${id}`,
          status: 200,
          headers: {},
        },
      });
    const clock = Sinon.useFakeTimers();
    let settled = false;
    try {
      const result = api.response({ wait }).then((records) => {
        settled = true;
        assert.deepEqual(
          records?.map(({ body }) => body),
          [null, null],
        );
      });
      await clock.tickAsync(25);
      assert.equal(settled, wait);
      if (!wait) await clock.tickAsync(25);
      assert.equal(settled, true);
      await result;
    } finally {
      await api.close();
      clock.restore();
    }
  });
}

test('response metadata can skip body reads while SDK calls include them by default', async () => {
  const api = new API();
  await api.setup();
  api.client.emit('Network.responseReceived', {
    requestId: 'pending',
    type: 'Fetch',
    response: { url: 'https://example.com/', status: 200, headers: {} },
  });
  const read = Sinon.stub(api, 'getResponseBody').resolves({
    body: 'body',
    base64Encoded: false,
  });
  const metadata = await api.response({
    wait: false,
    includeBody: false,
  });
  assert.equal(metadata?.[0].body, null);
  assert.equal(read.callCount, 0);
  assert.equal((await api.response({ wait: false }))?.[0].body, 'body');
  assert.equal(read.callCount, 1);
  await api.close();
});

test('response retention bounds bytes and entries while prioritizing documents', async () => {
  const api = new API();
  await api.setup();
  let available = true;
  const payloads = new Map<string, string>();
  api.client.handler = (method, params) => {
    if (method !== 'Network.getResponseBody') return {};
    if (!available) throw new Error('Body discarded');
    return { body: payloads.get(params.requestId) ?? '', base64Encoded: false };
  };
  const response = async (id: string, type: string, body: string) => {
    payloads.set(id, body);
    api.client.emit('Network.responseReceived', {
      requestId: id,
      type,
      response: { url: `https://example.com/${id}`, status: 200, headers: {} },
    });
    api.client.emit('Network.loadingFinished', { requestId: id });
    await new Promise<void>((resolve) => setImmediate(resolve));
  };
  await response('asset', 'Fetch', 'a'.repeat(6 * 1024 * 1024));
  await response('document', 'Document', 'd'.repeat(6 * 1024 * 1024));
  available = false;
  assert.equal(await api.getResponseBody('asset'), null);
  assert.equal(
    (await api.getResponseBody('document'))?.body.length,
    6 * 1024 * 1024,
  );
  available = true;
  await response('small', 'Fetch', 'kept');
  await response('oversized', 'Document', 'x'.repeat(10 * 1024 * 1024 + 1));
  for (let i = 0; i < 1001; i++) await response(`item-${i}`, 'Fetch', '');
  available = false;
  assert.equal(await api.getResponseBody('small'), null);
  assert.equal(await api.getResponseBody('oversized'), null);
  assert.equal(
    (await api.getResponseBody('document'))?.body.length,
    6 * 1024 * 1024,
  );
  assert.equal((await api.getResponseBody('item-1000'))?.body, '');
  available = true;
  payloads.set('pending-0', 'live fallback');
  for (let i = 0; i < 1001; i++) {
    const id = `pending-${i}`;
    api.client.emit('Network.requestWillBeSent', {
      requestId: id,
      type: 'XHR',
      request: { url: `https://example.com/${id}`, method: 'GET', headers: {} },
    });
    api.client.emit('Network.responseReceived', {
      requestId: id,
      type: 'XHR',
      response: { url: `https://example.com/${id}`, status: 200, headers: {} },
    });
  }
  assert.equal(
    (await api.getResponseBody('pending-0', 20))?.body,
    'live fallback',
  );
  await api.close();
});

test('response metadata pairs extra info across redirects in either arrival order', async () => {
  const api = new API();
  await api.setup();
  const emitResponse = (id: string, fromDiskCache = false) =>
    api.client.emit('Network.responseReceived', {
      requestId: id,
      type: 'Document',
      loaderId: id,
      hasExtraInfo: true,
      response: {
        url: `https://example.com/${id}`,
        status: 200,
        statusText: 'OK',
        headers: {},
        fromDiskCache,
      },
    });
  const extra = (id: string, statusCode: number) =>
    api.client.emit('Network.responseReceivedExtraInfo', {
      requestId: id,
      statusCode,
      headersText: `HTTP/1.1 ${statusCode} Network Status\r\n`,
      headers: {},
    });
  const redirect = (id: string) =>
    api.client.emit('Network.requestWillBeSent', {
      requestId: id,
      type: 'Document',
      redirectHasExtraInfo: true,
      redirectResponse: {},
      request: { url: `https://example.com/${id}`, method: 'GET', headers: {} },
    });
  const events = api.streamEvents<any>('response');
  extra('early', 301);
  redirect('early');
  extra('early', 304);
  emitResponse('early');
  assert.equal((await events.next()).value.status, 304);
  const navigation = api.waitForNavigation('commit', 100);
  redirect('late');
  emitResponse('late');
  api.client.emit('Page.frameNavigated', {
    frame: { id: 'main', loaderId: 'late', url: 'https://example.com/late' },
  });
  extra('late', 302);
  extra('late', 304);
  assert.equal((await navigation).status, 304);
  assert.equal((await events.next()).value.status, 304);
  assert.equal(api.hasReceivedResponse({ urls: ['*late'] })?.[0].status, 304);
  extra('cached', 304);
  emitResponse('cached', true);
  assert.equal((await events.next()).value.status, 200);
  await events.return(undefined);
  const fallback = api.waitForNavigation('commit', 10);
  emitResponse('missing');
  api.client.emit('Page.frameNavigated', {
    frame: {
      id: 'main',
      loaderId: 'missing',
      url: 'https://example.com/missing',
    },
  });
  assert.equal((await fallback).status, 200);
  const cancelled = api.waitForNavigation('commit', 0);
  emitResponse('closed');
  api.client.emit('Page.frameNavigated', {
    frame: {
      id: 'main',
      loaderId: 'closed',
      url: 'https://example.com/closed',
    },
  });
  const rejection = assert.rejects(cancelled, /no longer running/);
  await api.close();
  await rejection;
});

test('closing cancels readers while eager response capture is pending', async () => {
  const api = new API();
  await api.setup();
  let finish!: (value: any) => void;
  api.client.handler = (method) =>
    method === 'Network.getResponseBody'
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : {};
  api.client.emit('Network.responseReceived', {
    requestId: 'pending',
    type: 'Fetch',
    response: { url: 'https://example.com/', status: 200, headers: {} },
  });
  api.client.emit('Network.loadingFinished', { requestId: 'pending' });
  const read = api.getResponseBody('pending', 0);
  await Promise.resolve();
  await api.close();
  assert.equal(await read, null);
  finish({ body: 'late', base64Encoded: false });
  await Promise.resolve();
  assert.equal(await api.getResponseBody('pending'), null);
  assert.equal(api.listeners('body'), 0);
});

test('extension request handlers cannot override core rejection rules', async () => {
  const api = new API();
  await api.setup();
  await api.reject({ enabled: true, url: ['*blocked*'] });
  api.use(() => ({ method: 'Fetch.continueRequest' }));
  api.client.emit('Fetch.requestPaused', {
    requestId: 'r',
    request: { url: 'https://example.com/blocked', method: 'GET' },
    resourceType: 'Document',
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(api.client.calls.at(-1)?.method, 'Fetch.failRequest');
  await api.close();
});

test('closing during startup disposes late connections and prevents hooks from starting', async () => {
  let release!: () => void;
  let entered!: () => void;
  const connecting = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let disposed = 0;
  let started = false;
  const client = new CDP();
  client.dispose = () => {
    disposed++;
  };
  class StartingAPI extends BQLBrowserAPI {
    override async listPageTargets() {
      return [
        {
          id: 'page',
          type: 'page',
          title: '',
          url: 'about:blank',
          webSocketDebuggerUrl: 'ws://example.com/page',
        },
      ];
    }
    protected override async connect() {
      entered();
      await gate;
      return client as any;
    }
    protected override async onStart() {
      started = true;
    }
  }
  const api = new StartingAPI({
    browser: { wsEndpoint: () => 'ws://example.com/browser' } as any,
    config: {} as any,
    logger: {} as any,
    req: {} as any,
    blockConsentModals: false,
  });
  const startup = api.start();
  await connecting;
  await api.close();
  release();
  await assert.rejects(startup, /closed|no longer running/);
  assert.ok(disposed > 0);
  assert.equal(started, false);
});

test('bounding rectangles return null for absent elements without hiding evaluation failures', async () => {
  const api = new API();
  api.client.value = null;
  assert.equal(await api.getBoundingClientRect({ selector: '.missing' }), null);
  api.client.value = { x: 1, y: 2, width: 3, height: 4 };
  assert.equal(
    (await api.getBoundingClientRect({ selector: '.found' }))?.width,
    3,
  );
  api.client.handler = () => ({
    exceptionDetails: { text: 'Invalid selector' },
  });
  await assert.rejects(
    api.getBoundingClientRect({ selector: '[' }),
    /Invalid selector/,
  );
});

test('HTTP authentication is origin scoped and cancels repeated challenges', async () => {
  const api = new API();
  await api.setup();
  await api.authenticate({
    username: 'test-user',
    password: 'test-password',
    origin: 'https://example.com',
  });
  const challenge = (requestId: string, origin: string, source = 'Server') =>
    api.client.emit('Fetch.authRequired', {
      requestId,
      request: { url: origin + '/private' },
      authChallenge: { origin, source },
    });
  challenge('first', 'https://example.com');
  challenge('first', 'https://example.com');
  challenge('other', 'https://other.example.com');
  challenge('other-source', 'https://example.com', 'Proxy');
  await new Promise((resolve) => setTimeout(resolve, 0));
  const results = api.client.calls
    .filter((call) => call.method === 'Fetch.continueWithAuth')
    .map((call) => call.params.authChallengeResponse);
  assert.deepEqual(results, [
    {
      response: 'ProvideCredentials',
      username: 'test-user',
      password: 'test-password',
    },
    { response: 'CancelAuth' },
    { response: 'CancelAuth' },
    { response: 'Default' },
  ]);
  await assert.rejects(
    api.authenticate({ username: 'x', password: 'x', origin: 'invalid' }),
    /Invalid HTTP origin/,
  );
  await api.close();
});

test('custom authentication sources retain origin and retry limits', async () => {
  class CustomAuthAPI extends API {
    failPolicy = false;
    protected supportsAuthChallenge() {
      if (this.failPolicy) throw new Error('Policy unavailable');
      return true;
    }
  }
  const api = new CustomAuthAPI();
  await api.setup();
  await api.authenticate({
    username: 'test-user',
    password: 'test-password',
    origin: 'https://example.com',
  });
  for (const [requestId, origin] of [
    ['first', 'https://example.com'],
    ['first', 'https://example.com'],
    ['other', 'https://other.example.com'],
  ]) {
    api.client.emit('Fetch.authRequired', {
      requestId,
      authChallenge: { origin, source: 'Proxy' },
    });
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(
    api.client.calls
      .filter((call) => call.method === 'Fetch.continueWithAuth')
      .map((call) => call.params.authChallengeResponse),
    [
      {
        response: 'ProvideCredentials',
        username: 'test-user',
        password: 'test-password',
      },
      { response: 'CancelAuth' },
      { response: 'CancelAuth' },
    ],
  );
  api.failPolicy = true;
  assert.doesNotThrow(() =>
    api.client.emit('Fetch.authRequired', {
      requestId: 'failed-policy',
      authChallenge: { origin: 'https://example.com', source: 'Proxy' },
    }),
  );
  assert.deepEqual(api.client.calls.at(-1), {
    method: 'Fetch.continueWithAuth',
    params: {
      requestId: 'failed-policy',
      authChallengeResponse: { response: 'CancelAuth' },
    },
  });
  await api.close();
});

test('disconnect notifications distinguish active target loss, replacement and intentional close', async () => {
  const api = new API();
  api.browserCDP = new CDP() as any;
  await api.setup();
  let notifications = 0;
  const unsubscribe = api.onDisconnected(() => {
    notifications++;
  });
  unsubscribe();
  api.onDisconnected(() => {
    notifications++;
  });
  const replacement = new CDP();
  api.mainCDP = replacement as any;
  await api.setup();
  api.client.dispose();
  assert.equal(notifications, 0);
  assert.equal(api.hasErrored(), false);
  const stream = api.streamEvents('request');
  const pending = stream.next();
  replacement.dispose();
  assert.equal(notifications, 1);
  assert.equal(api.hasErrored(), true);
  assert.equal((await pending).done, true);
  await api.close();
  const intentional = new API();
  await intentional.setup();
  intentional.onDisconnected(() => {
    notifications++;
  });
  await intentional.close();
  assert.equal(notifications, 1);
});

test('tab-managing APIs recover from page closure without ignoring browser loss', async () => {
  const replacement = new CDP('survivor');
  class TabAPI extends API {
    protected closeOnPageDisconnect = false;
    override async listPageTargets() {
      return [
        {
          id: 'survivor',
          type: 'page',
          title: 'Survivor',
          url: 'about:blank',
          webSocketDebuggerUrl: replacement.url(),
        },
      ];
    }
    protected override async connect() {
      return replacement as any;
    }
  }
  const api = new TabAPI();
  const browser = new CDP('browser');
  api.browserCDP = browser as any;
  await api.setup();
  api.client.dispose();
  assert.equal(api.hasErrored(), false);
  assert.equal(
    (await api.switchToWindow({ targetId: 'survivor', timeout: 100 })).success,
    true,
  );
  assert.equal(api.getCurrentTargetId(), 'survivor');
  browser.dispose();
  assert.equal(api.hasErrored(), true);
  await api.close();
});

test('switching tabs does not carry over the pointer or held button', async () => {
  const next = new CDP('next');
  next.handler = (method) =>
    method === 'Page.getLayoutMetrics'
      ? { cssVisualViewport: { clientWidth: 444, clientHeight: 330 } }
      : undefined;
  class Switching extends API {
    override async listPageTargets() {
      return [
        {
          id: 'next',
          type: 'page',
          title: 'Next',
          url: 'about:blank',
          webSocketDebuggerUrl: next.url(),
        },
      ];
    }
    protected override async connect() {
      return next as any;
    }
  }
  const api = new Switching();
  try {
    await api.setup();
    await api.click({ x: 12, y: 34, action: 'down', button: 'right' });
    assert.equal(
      (await api.switchToWindow({ targetId: 'next', timeout: 500 })).success,
      true,
    );
    assert.deepEqual(await api.pointerPosition(), { x: null, y: null });
    const { x, y } = await api.scroll({ deltaY: 40 });
    assert.deepEqual({ x, y }, { x: 222, y: 165 });
    await api.hover({ x: 23, y: 45 });
    assert.deepEqual(next.calls.at(-1)?.params, {
      type: 'mouseMoved',
      x: 23,
      y: 45,
    });
  } finally {
    await api.close();
  }
});

test('tab-managing APIs reconnect when the selected target connection has closed', async () => {
  const replacement = new CDP('test');
  class TabAPI extends API {
    protected closeOnPageDisconnect = false;
    override async listPageTargets() {
      return [
        {
          id: 'test',
          type: 'page',
          title: 'Tab',
          url: 'about:blank',
          webSocketDebuggerUrl: replacement.url(),
        },
      ];
    }
    protected override async connect() {
      return replacement as any;
    }
  }
  const api = new TabAPI();
  api.browserCDP = new CDP('browser') as any;
  await api.setup();
  api.client.dispose();
  assert.equal(
    (await api.switchToWindow({ targetId: 'test', timeout: 100 })).success,
    true,
  );
  assert.equal(api.mainCDP, replacement);
  replacement.value = 'Recovered';
  assert.equal((await api.title()).value, 'Recovered');
  await api.close();
});

test('switching to a background tab replaces its closed connection', async () => {
  const stale = new CDP('background');
  const replacement = new CDP('background');
  class TabAPI extends API {
    override async getTargetForConnection() {
      return stale as any;
    }
    override async listPageTargets() {
      return [
        {
          id: 'background',
          type: 'page',
          title: 'Background',
          url: 'https://example.com/',
          webSocketDebuggerUrl: replacement.url(),
        },
      ];
    }
    protected override async connect() {
      return replacement as any;
    }
  }
  const api = new TabAPI();
  await api.navigateBackgroundTarget('background', 'https://example.com/');
  stale.dispose();
  stale.handler = () => {
    throw new Error('Connection closed');
  };
  try {
    assert.equal(
      (await api.switchToWindow({ targetId: 'background', timeout: 100 }))
        .success,
      true,
    );
    assert.equal(api.getCurrentTargetId(), 'background');
    assert.equal(stale.listenerCount('Network.responseReceived'), 0);
  } finally {
    await api.close();
  }
});

for (const title of ['Tab ?', 'Tab [12]']) {
  test(`window switching matches UTF-16 target titles for ${title}`, async () => {
    class Switching extends API {
      override async listPageTargets() {
        return ['Tab 😀', 'Tab 1'].map((title, index) => ({
          id: index === 0 ? 'emoji' : 'test',
          type: 'page',
          title,
          url: 'about:blank',
          webSocketDebuggerUrl: this.client.url(),
        }));
      }
    }
    const api = new Switching();
    await api.setup();
    try {
      assert.equal(
        (await api.switchToWindow({ title, timeout: 100 })).success,
        true,
      );
      assert.equal(api.getCurrentTargetId(), 'test');
      assert.equal(
        (
          await api.switchToWindow({
            title: title.replace('Tab', 'Missing'),
            timeout: 10,
          })
        ).success,
        false,
      );
      await assert.rejects(
        api.switchToWindow({ title: '!(Tab)', timeout: 10 }),
        /Glob is invalid or unsupported/,
      );
    } finally {
      await api.close();
    }
  });
}

test('window switching selects the first UTF-16 match rather than skipping emoji', async () => {
  class Switching extends API {
    protected override async connect() {
      return this.client as any;
    }
    override async listPageTargets() {
      return ['a😀', 'ab'].map((title, index) => ({
        id: index === 0 ? 'test' : 'ascii',
        type: 'page',
        title,
        url: 'about:blank',
        webSocketDebuggerUrl: this.client.url(),
      }));
    }
  }
  const api = new Switching();
  await api.setup();
  try {
    assert.equal(
      (await api.switchToWindow({ title: '*a?*', timeout: 100 })).success,
      true,
    );
    assert.deepEqual(
      api.client.calls
        .filter(({ method }) => method === 'Target.activateTarget')
        .map(({ params }) => params.targetId),
      ['test'],
    );
  } finally {
    await api.close();
  }
});

test('window switching rejects unsupported values without skipping targets and preserves targetId precedence', async () => {
  class Switching extends API {
    override async listPageTargets() {
      return ['\uE000', 'Supported'].map((title, index) => ({
        id: index === 0 ? 'reserved' : 'test',
        type: 'page',
        title,
        url: 'about:blank',
        webSocketDebuggerUrl: this.client.url(),
      }));
    }
  }
  const api = new Switching();
  await api.setup();
  try {
    await assert.rejects(
      api.switchToWindow({ title: '*', timeout: 10 }),
      /reserved private-use/,
    );
    assert.equal(
      (
        await api.switchToWindow({
          targetId: 'test',
          title: '**',
          timeout: 100,
        })
      ).success,
      true,
    );
  } finally {
    await api.close();
  }
});

for (const unsupported of ['\uE001', '\u2028']) {
  test(`window switching waits for the newest popup before ${JSON.stringify(unsupported)}`, async () => {
    class Switching extends API {
      polls = 0;
      override async listPageTargets() {
        const ready = ++this.polls > 1;
        return [unsupported, ready ? 'Popup ready' : 'Loading'].map(
          (title, index) => ({
            id: index === 0 ? 'old' : 'test',
            type: 'page',
            title,
            url: 'about:blank',
            webSocketDebuggerUrl: this.client.url(),
          }),
        );
      }
    }
    const api = new Switching();
    await api.setup();
    try {
      assert.equal(
        (
          await api.switchToWindow({
            title: 'Popup*',
            newest: true,
            timeout: 500,
          })
        ).success,
        true,
      );
      assert.equal(api.polls, 2);
      assert.deepEqual(
        api.client.calls
          .filter(({ method }) => method === 'Target.activateTarget')
          .map(({ params }) => params.targetId),
        ['test'],
      );
    } finally {
      await api.close();
    }
  });

  test(`window switching never falls through an earlier unsupported ${JSON.stringify(unsupported)}`, async () => {
    class Switching extends API {
      polls = 0;
      override async listPageTargets() {
        this.polls++;
        return [unsupported, 'Popup ready'].map((title, index) => ({
          id: index === 0 ? 'old' : 'test',
          type: 'page',
          title,
          url: 'about:blank',
          webSocketDebuggerUrl: this.client.url(),
        }));
      }
    }
    const api = new Switching();
    await api.setup();
    try {
      await assert.rejects(
        api.switchToWindow({ title: 'Popup*', timeout: 100 }),
        /unsupported/,
      );
      assert.ok(api.polls >= 2);
      assert.equal(
        api.client.calls.some(
          ({ method }) => method === 'Target.activateTarget',
        ),
        false,
      );
    } finally {
      await api.close();
    }
  });
}

test('window switching clears a selection error after the unsupported target disappears', async () => {
  class Switching extends API {
    polls = 0;
    override async listPageTargets() {
      return [
        {
          id: 'test',
          type: 'page',
          title: ++this.polls === 1 ? '\uE001' : 'Loading',
          url: 'about:blank',
          webSocketDebuggerUrl: this.client.url(),
        },
      ];
    }
  }
  const api = new Switching();
  await api.setup();
  try {
    assert.deepEqual(
      await api.switchToWindow({ title: 'Popup*', timeout: 100 }),
      { success: false, error: 'No matching window found' },
    );
    assert.ok(api.polls >= 2);
  } finally {
    await api.close();
  }
});

test('window switching polls past emoji titles until a delayed title matches', async () => {
  class Switching extends API {
    polls = 0;
    override async listPageTargets() {
      return [
        {
          id: 'test',
          type: 'page',
          title: ++this.polls === 1 ? 'Tab 😀' : 'Tab 1',
          url: 'about:blank',
          webSocketDebuggerUrl: this.client.url(),
        },
      ];
    }
  }
  const api = new Switching();
  await api.setup();
  try {
    assert.equal(
      (await api.switchToWindow({ title: 'Tab ?', timeout: 500 })).success,
      true,
    );
    assert.equal(api.polls, 2);
  } finally {
    await api.close();
  }
});

test('window switching recognizes restored document milestones without lifecycle replay', async () => {
  class Restored extends API {
    override async listPageTargets() {
      return [
        {
          id: 'test',
          type: 'page',
          title: 'Restored',
          url: 'https://example.com/',
          webSocketDebuggerUrl: this.client.url(),
        },
      ];
    }
  }
  const api = new Restored();
  await api.setup();
  api.client.emit('Page.frameNavigated', {
    type: 'BackForwardCacheRestore',
    frame: { id: 'main', loaderId: 'restored', url: 'https://example.com/' },
  });
  try {
    assert.equal(
      (
        await api.switchToWindow({
          targetId: 'test',
          waitUntil: 'load',
          timeout: 100,
        })
      ).success,
      true,
    );
  } finally {
    await api.close();
  }
});

test('window switching retries failed setup and retires only the outgoing target', async () => {
  const failed = new CDP('replacement');
  const replacement = new CDP('replacement');
  failed.handler = (method) => {
    if (method === 'Page.enable') throw new Error('setup race');
  };
  class Switching extends API {
    attempts = 0;
    override async listPageTargets() {
      return [
        {
          id: 'replacement',
          type: 'page',
          title: 'Next',
          url: 'https://example.com/next',
          webSocketDebuggerUrl: replacement.url(),
        },
      ];
    }
    protected override async connect() {
      return (++this.attempts === 1 ? failed : replacement) as any;
    }
    protected override async onTargetAttached(cdp: any) {
      if (cdp !== replacement) return;
      cdp.emit('Network.responseReceived', {
        requestId: 'new',
        type: 'Document',
        response: { url: 'https://example.com/next', status: 200, headers: {} },
      });
      cdp.emit('Network.loadingFinished', { requestId: 'new' });
    }
  }
  replacement.handler = (method) =>
    method === 'Network.getResponseBody'
      ? { body: 'retained', base64Encoded: false }
      : undefined;
  const api = new Switching();
  api.browserCDP = new CDP('browser') as any;
  await api.setup();
  let disconnected = 0;
  api.onDisconnected(() => disconnected++);
  const result = await api.switchToWindow({
    targetId: 'replacement',
    timeout: 500,
  });
  assert.equal(result.success, true);
  assert.equal(api.attempts, 2);
  assert.equal(failed._closed, true);
  assert.equal(api.client._closed, true);
  assert.equal(api.client.listenerCount('Network.responseReceived'), 0);
  assert.equal(replacement._closed, false);
  assert.equal(disconnected, 0);
  assert.equal((await api.getResponseBody('new'))?.body, 'retained');
  await api.close();
});

test('failed window activation retains the active target and reports the last error', async () => {
  const candidates: CDP[] = [];
  class Switching extends API {
    override async listPageTargets() {
      return [
        {
          id: 'next',
          type: 'page',
          title: 'Next',
          url: 'https://example.com/',
          webSocketDebuggerUrl: 'ws://localhost/devtools/page/next',
        },
      ];
    }
    protected override async connect() {
      const cdp = new CDP('next');
      candidates.push(cdp);
      return cdp as any;
    }
  }
  const api = new Switching();
  const browser = new CDP('browser');
  browser.handler = (method) => {
    if (method === 'Target.activateTarget')
      throw new Error('activation failed');
  };
  api.browserCDP = browser as any;
  await api.setup();
  const result = await api.switchToWindow({ targetId: 'next', timeout: 60 });
  assert.equal(result.success, false);
  assert.match(result.error!, /activation failed/);
  assert.equal(api.mainCDP, api.client);
  assert.equal(api.client._closed, false);
  assert.ok(candidates.length > 0 && candidates.every((c) => c._closed));
  await api.close();
});

test('a timed-out target setup cannot attach or activate after rollback', async () => {
  const candidate = new CDP('next');
  let resume!: () => void;
  const gate = new Promise<void>((resolve) => {
    resume = resolve;
  });
  class Switching extends API {
    override async listPageTargets() {
      return [
        {
          id: 'next',
          type: 'page',
          title: 'Next',
          url: 'https://example.com/',
          webSocketDebuggerUrl: candidate.url(),
        },
      ];
    }
    protected override async connect() {
      return candidate as any;
    }
    protected override async beforeTargetSetup(cdp: any) {
      if (cdp === candidate) await gate;
    }
  }
  const api = new Switching();
  const browser = new CDP('browser');
  api.browserCDP = browser as any;
  await api.setup();
  const result = await api.switchToWindow({ targetId: 'next', timeout: 10 });
  assert.equal(result.success, false);
  resume();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(api.mainCDP, api.client);
  assert.equal(candidate._closed, true);
  assert.equal(candidate.listenerCount('Network.responseReceived'), 0);
  assert.equal(
    browser.calls.some((call) => call.method === 'Target.activateTarget'),
    false,
  );
  await api.close();
});

test('windows identify the active page and browser contexts', async () => {
  const api = new API();
  api.client.handler = () => ({
    targetInfos: [
      {
        targetId: 'other',
        type: 'page',
        url: 'https://example.com/other',
        title: 'Other',
        browserContextId: 'isolated',
      },
      { targetId: 'test', type: 'page', url: 'about:blank', title: 'Current' },
      {
        targetId: 'worker',
        type: 'service_worker',
        url: 'https://example.com/sw.js',
      },
      { targetId: 'tools', type: 'page', url: 'devtools://devtools' },
      { targetId: 'internal', type: 'page', url: 'chrome://extensions' },
    ],
  });
  assert.deepEqual(await api.windows(), [
    {
      targetId: 'other',
      url: 'https://example.com/other',
      title: 'Other',
      active: false,
      browserContextId: 'isolated',
    },
    {
      targetId: 'test',
      url: 'about:blank',
      title: 'Current',
      active: true,
      browserContextId: 'default-context',
    },
  ]);
});

test('readback policy leaves internal input evaluation available', async () => {
  class Restricted extends API {
    protected override async beforeReadback() {
      throw new Error('Readback denied');
    }
  }
  const api = new Restricted();
  api.client.value = { x: 1, y: 2, width: 10, height: 10 };
  await api.click({ selector: 'button' });
  await api.type({ selector: 'input', text: 'x' });
  await assert.rejects(
    api.evaluate({ content: 'document.body.innerText' }),
    /Readback denied/,
  );
  await assert.rejects(api.cookies(), /Readback denied/);
});

test('input honors a target selected by an overridden element resolver', async () => {
  const secondary = new CDP();
  class Targeted extends API {
    override async waitForSelector() {
      return { x: 2, y: 4, width: 10, height: 20, cdp: secondary as any };
    }
  }
  const api = new Targeted();
  const result = await api.click({ selector: 'button' });
  assert.equal(result.cdp, secondary);
  assert.equal(secondary.calls.at(-1)?.method, 'Input.dispatchMouseEvent');
  assert.equal(api.client.calls.length, 0);
});

test('scroll coordinates are absolute and a page sweep returns to the top', async () => {
  const api = new API();
  let position = [17, 43];
  const positions: number[][] = [];
  const window = {
    scrollTo(x: number, y: number) {
      position = [x, y];
      positions.push(position);
    },
    scrollBy(x: number, y: number) {
      this.scrollTo(position[0] + x, position[1] + y);
    },
  };
  api.client.handler = async (method, params) => {
    if (method !== 'Runtime.evaluate') return {};
    const value = await runInNewContext(params.expression, {
      window,
      innerWidth: 80,
      innerHeight: 100,
      document: { documentElement: { scrollHeight: 250 } },
      setTimeout: (fn: () => void) => {
        fn();
      },
    });
    return { result: { value } };
  };
  await api.scroll({ x: 5, y: 11 });
  assert.deepEqual(position, [5, 11]);
  for (const [direction, expected] of [
    ['down', [5, 111]],
    ['right', [85, 111]],
    ['up', [85, 11]],
    ['left', [5, 11]],
  ] as const) {
    const params = { direction, wait: true };
    await api.scroll(params);
    assert.deepEqual(position, expected);
  }
  await api.scroll({ throughPage: true });
  assert.ok(positions.some(([, y]) => y >= 200));
  assert.deepEqual(position, [0, 0]);
});

test('markdown preserves ordered lists and code while dropping non-content nodes', async () => {
  class DocumentAPI extends API {
    constructor(private readonly source: string) {
      super();
    }
    override async html() {
      return { html: this.source, time: 0 };
    }
  }
  for (const [html, expected] of [
    [
      '<h1>Title</h1><ol><li>First</li><li>Second</li></ol><pre><code>const x = 1;</code></pre><script>hidden</script><style>hidden</style><noscript>hidden</noscript><iframe>hidden</iframe>',
      'Title\n=====\n\n1.  First\n2.  Second\n\n    const x = 1;',
    ],
    [
      '<!doctype html><html><head><title>Title</title><style>hidden</style><script>hidden</script></head><body><h2>Content</h2><noscript><b>hidden</b></noscript><iframe>hidden</iframe><p>Visible <code>code</code></p></body></html>',
      'Title\n\nContent\n-------\n\nVisible `code`',
    ],
    [
      '<head><title>Head only</title><script>x</script><style>y</style></head>',
      'Head only',
    ],
    [
      '<p>before<script>x</script>after<style>y</style>end<noscript>z</noscript><iframe>x</iframe></p>',
      'beforeafterend',
    ],
  ]) {
    const result = await new DocumentAPI(html).markdown();
    assert.equal(result.markdown, expected);
  }
});
