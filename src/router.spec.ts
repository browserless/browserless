/* eslint-disable no-unused-expressions */
import * as http from 'http';
import * as stream from 'stream';
import { EventEmitter } from 'events';
import {
  APITags,
  BrowserHTTPRoute,
  BrowserManager,
  ChromiumCDP,
  Config,
  HTTPRoute,
  Hooks,
  Limiter,
  Logger,
  Methods,
  Metrics,
  Monitoring,
  Request,
  Router,
  WebHooks,
  WebSocketRoute,
  contentTypes,
  markSocketAsProxied,
} from '@browserless.io/browserless';
import Sinon from 'sinon';
import { expect } from 'chai';

const { spy } = Sinon;
const monitorings: Monitoring[] = [];
const trackMonitoring = (m: Monitoring): Monitoring => {
  monitorings.push(m);
  return m;
};

class TestHTTPRoute extends HTTPRoute {
  public accepts = [contentTypes.any];
  public auth = false;
  public contentTypes = [contentTypes.text];
  public description = 'test';
  public method = Methods.get;
  public name = 'test-http';
  public path: string | string[] = '/__test__';
  public tags: APITags[] = [];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(public override handler: any) {
    super(
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
    );
  }
}

class TestBrowserHTTPRoute extends BrowserHTTPRoute {
  public accepts = [contentTypes.any];
  public auth = false;
  public browser = ChromiumCDP;
  public contentTypes = [contentTypes.text];
  public description = 'test';
  public method = Methods.get;
  public name = 'test-browser-http';
  public path: string | string[] = '/__test_browser__';
  public tags: APITags[] = [];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(public override handler: any) {
    super(
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
    );
  }
}

class TestWebSocketRoute extends WebSocketRoute {
  public auth = false;
  public description = 'test';
  public name = 'test-ws';
  public path: string | string[] = '/__test_ws__';
  public tags: APITags[] = [];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(public override handler: any) {
    super(
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
    );
  }
}

// Advertises */* as its response type, like /function and /download. POST so
// an unmatched request resolves to null, not the GET static fallback.
class TestWildcardResponseRoute extends HTTPRoute {
  public accepts = [contentTypes.json, contentTypes.javascript];
  public auth = false;
  public contentTypes = [contentTypes.any];
  public description = 'test';
  public method = Methods.post;
  public name = 'test-wildcard';
  public path: string | string[] = '/__wildcard__';
  public tags: APITags[] = [];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(public override handler: any) {
    super(
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
    );
  }
}

// Advertises a concrete response type: a specific Accept must match that type,
// and a foreign one is rejected.
class TestConcreteResponseRoute extends HTTPRoute {
  public accepts = [contentTypes.json, contentTypes.javascript];
  public auth = false;
  public contentTypes = [contentTypes.text];
  public description = 'test';
  public method = Methods.post;
  public name = 'test-concrete';
  public path: string | string[] = '/__concrete__';
  public tags: APITags[] = [];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(public override handler: any) {
    super(
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
    );
  }
}

const makeRequest = (): Request => {
  const req = new http.IncomingMessage(
    null as unknown as import('net').Socket,
  ) as Request;
  req.url = '/__test__';
  req.method = 'GET';
  req.parsed = new URL('http://localhost/__test__');
  req.body = undefined;
  req.queryParams = {};
  return req;
};

const makeResponse = (): http.ServerResponse => {
  // Must look like an http.ServerResponse (writeHead present) and have a
  // writable socket so the router treats it as a live HTTP connection.
  const fake = {
    writable: true,
    writableEnded: false,
    socket: { writable: true },
    writeHead: () => fake,
    end: () => fake,
    write: () => true,
    once: () => fake,
    on: () => fake,
    setHeader: () => fake,
    removeHeader: () => fake,
    getHeader: () => undefined,
  };
  return fake as unknown as http.ServerResponse;
};

const makeSocket = (): stream.Duplex => {
  const fake = {
    writable: true,
    end: () => fake,
    write: () => true,
    once: () => fake,
    on: () => fake,
    destroy: () => fake,
  };
  return fake as unknown as stream.Duplex;
};

const buildRouter = (RouterClass: typeof Router = Router) => {
  const config = new Config();
  config.setConcurrent(2);
  config.setQueued(2);
  config.setTimeout(-1);

  const metrics = new Metrics();
  const monitoring = trackMonitoring(new Monitoring(config));
  const webhooks = Sinon.createStubInstance(WebHooks);
  const hooks = Sinon.createStubInstance(Hooks);
  hooks.after.resolves(undefined);
  const limiter = new Limiter(config, metrics, monitoring, webhooks, hooks);
  const browserManager = Sinon.createStubInstance(BrowserManager);

  const router = new RouterClass(
    config,
    browserManager,
    limiter,
    Logger,
    hooks,
  );

  return { router, hooks, limiter, config, metrics, browserManager };
};

// Resolves when the Limiter dispatches its next 'end' event. Used to wait
// deterministically for the queue's async success/error path to fire after().
const limiterEnded = (limiter: Limiter): Promise<void> =>
  new Promise<void>((resolve) => {
    limiter.addEventListener('end', () => resolve());
  });

// Lets queued microtasks drain — used after firing a route handler so that
// fire-and-forget paths like `Promise.resolve().then(...).catch(...)` inside
// fireAfterHook have a chance to settle before we assert.
const flushMicrotasks = (): Promise<void> =>
  new Promise<void>((resolve) => setImmediate(resolve));

describe('Router', () => {
  afterEach(() => {
    monitorings.forEach((m) => m.stop());
    monitorings.length = 0;
  });

  describe('HTTP timeout browser cleanup', () => {
    const runJob = async ({
      existing = false,
      successful = false,
      rejectClose = false,
      lateAcquisition = false,
      RouterClass = Router,
    } = {}) => {
      const { router, config, browserManager } = buildRouter(RouterClass);
      config.setTimeout(30);
      const browser = {} as never;
      browserManager.getBrowserForRequest.resolves(browser);
      let acquire!: () => void;
      if (lateAcquisition) {
        browserManager.getBrowserForRequest.returns(
          new Promise((resolve) => (acquire = () => resolve(browser))),
        );
      }
      browserManager.isBrowserOwner.returns(!existing);
      const forceClose = browserManager.forceClose.resolves();
      if (rejectClose) forceClose.rejects(new Error('close failed'));
      const internals = router as unknown as {
        onHTTPTimeout(req: Request, res: http.ServerResponse): void;
        log: Logger;
      };
      const timeout = Sinon.spy(internals, 'onHTTPTimeout');
      const error = Sinon.spy(internals.log, 'error');
      const response = makeResponse();
      const events = new EventEmitter();
      Sinon.stub(response, 'once').callsFake((event, listener) => {
        events.once(event, listener);
        return response;
      });
      const end = Sinon.stub(response, 'end').callsFake(() => {
        Object.defineProperty(response, 'writableEnded', { value: true });
        events.emit('close');
        if (lateAcquisition) {
          Object.defineProperty(response.socket, 'writable', { value: false });
          queueMicrotask(acquire);
        }
        return response;
      });
      const writeHead = Sinon.spy(response, 'writeHead');
      let finish!: () => void;
      const pending = new Promise<void>((resolve) => (finish = resolve));
      const route = new TestBrowserHTTPRoute(async () => {
        if (successful) {
          await new Promise((resolve) => setTimeout(resolve, 20));
          response.end('ok');
        } else await pending;
      });
      route.concurrency = true;
      router.registerHTTPRoute(route);
      try {
        await route
          .handler(makeRequest(), response, new Logger('test'), browser)
          .catch((err: Error) => {
            if (!lateAcquisition) throw err;
            expect(err.message).to.equal(
              'Request closed prior to writing results',
            );
          });
        await flushMicrotasks();
        return {
          browser,
          forceClose,
          complete: browserManager.complete,
          timeout,
          error,
          end,
          writeHead,
        };
      } finally {
        finish();
      }
    };

    it('force-closes a launched browser once while returning the usual 408', async () => {
      const { browser, forceClose, timeout, writeHead } = await runJob();
      expect(forceClose.calledOnceWithExactly(browser)).to.be.true;
      expect(timeout.calledOnce).to.be.true;
      expect(writeHead.firstCall.args[0]).to.equal(408);
    });

    it('does not force-close an existing browser on timeout', async () => {
      const { forceClose, timeout } = await runJob({ existing: true });
      expect(timeout.calledOnce).to.be.true;
      expect(forceClose.called).to.be.false;
    });

    for (const existing of [false, true]) {
      it(`cleans up a late ${existing ? 'existing' : 'launched'} browser after timeout`, async () => {
        const { browser, forceClose, complete, timeout } = await runJob({
          existing,
          lateAcquisition: true,
        });
        expect(timeout.calledOnce).to.be.true;
        expect(forceClose.callCount).to.equal(existing ? 0 : 1);
        expect(forceClose.calledOnceWithExactly(browser)).to.equal(!existing);
        expect(complete.callCount).to.equal(existing ? 1 : 0);
        expect(complete.calledOnceWithExactly(browser)).to.equal(existing);
      });
    }

    it('cleans up even when an SDK timeout override does not call super', async () => {
      class SDKRouter extends Router {
        protected override onHTTPTimeout(
          _req: Request,
          res: http.ServerResponse,
        ) {
          res.end('custom timeout');
        }
      }
      const { browser, forceClose, timeout, end } = await runJob({
        RouterClass: SDKRouter,
      });
      expect(timeout.calledOnce).to.be.true;
      expect(end.callCount).to.equal(1);
      expect(end.firstCall.args[0]).to.equal('custom timeout');
      expect(forceClose.calledOnceWithExactly(browser)).to.be.true;
    });

    it('leaves successfully completed jobs alone', async () => {
      const { forceClose, timeout } = await runJob({ successful: true });
      expect(timeout.called).to.be.false;
      expect(forceClose.called).to.be.false;
    });

    it('logs cleanup rejections without breaking the timeout response', async () => {
      const { forceClose, error, writeHead } = await runJob({
        rejectClose: true,
      });
      expect(forceClose.calledOnce).to.be.true;
      expect(writeHead.firstCall.args[0]).to.equal(408);
      expect(
        error.args.some(([message]) =>
          String(message).includes('close failed'),
        ),
      ).to.be.true;
    });
  });

  describe('HTTP route after() lifecycle', () => {
    it('fires after() once with status "successful" for concurrency=true routes', async () => {
      const { router, hooks, limiter } = buildRouter();
      const inner = spy(async () => 'ok');
      const route = new TestHTTPRoute(inner);
      route.concurrency = true;
      router.registerHTTPRoute(route);

      const ended = limiterEnded(limiter);
      await (
        route.handler as (
          req: Request,
          res: http.ServerResponse,
        ) => Promise<unknown>
      )(makeRequest(), makeResponse());
      await ended;

      expect(inner.calledOnce).to.be.true;
      expect(hooks.after.callCount).to.equal(1);
      expect(hooks.after.firstCall.args[0]).to.have.property(
        'status',
        'successful',
      );
    });

    it('fires after() with status "error" when the response closes during browser startup', async () => {
      const { router, hooks, limiter, browserManager } = buildRouter();
      const response = makeResponse();
      const browser = {} as never;
      const inner = spy(async () => 'ok');
      const route = new TestBrowserHTTPRoute(inner);
      route.concurrency = true;

      browserManager.getBrowserForRequest.callsFake(async () => {
        (response.socket as { writable: boolean }).writable = false;
        return browser;
      });

      router.registerHTTPRoute(route);

      const ended = limiterEnded(limiter);
      let caught: unknown;
      try {
        await (
          route.handler as (
            req: Request,
            res: http.ServerResponse,
          ) => Promise<unknown>
        )(makeRequest(), response);
      } catch (err) {
        caught = err;
      }
      await ended;

      expect(caught).to.be.instanceOf(Error);
      expect((caught as Error).message).to.equal(
        'Request closed prior to writing results',
      );
      expect(inner.called).to.be.false;
      expect(browserManager.complete.calledOnceWith(browser)).to.be.true;
      expect(hooks.after.callCount).to.equal(1);
      expect(hooks.after.firstCall.args[0]).to.have.property('status', 'error');
      expect(hooks.after.firstCall.args[0]).to.have.property('error', caught);
    });

    it('fires after() once with status "successful" for concurrency=false routes', async () => {
      const { router, hooks } = buildRouter();
      const inner = spy(async () => 'ok');
      const route = new TestHTTPRoute(inner);
      route.concurrency = false;
      router.registerHTTPRoute(route);

      await (
        route.handler as (
          req: Request,
          res: http.ServerResponse,
        ) => Promise<unknown>
      )(makeRequest(), makeResponse());

      expect(inner.calledOnce).to.be.true;
      expect(hooks.after.callCount).to.equal(1);
      expect(hooks.after.firstCall.args[0]).to.have.property(
        'status',
        'successful',
      );
    });

    it('fires after() exactly once with status "error" when handler rejects (concurrency=false)', async () => {
      const { router, hooks } = buildRouter();
      const boom = new Error('boom');
      const inner = spy(async () => {
        throw boom;
      });
      const route = new TestHTTPRoute(inner);
      route.concurrency = false;
      router.registerHTTPRoute(route);

      let caught: unknown;
      try {
        await (
          route.handler as (
            req: Request,
            res: http.ServerResponse,
          ) => Promise<unknown>
        )(makeRequest(), makeResponse());
      } catch (err) {
        caught = err;
      }

      expect(caught).to.equal(boom);
      expect(hooks.after.callCount).to.equal(1);
      const payload = hooks.after.firstCall.args[0];
      expect(payload).to.have.property('status', 'error');
      expect(payload).to.have.property('error', boom);
    });

    it('fires after() exactly once (no double-fire) for concurrency=true routes', async () => {
      const { router, hooks, limiter } = buildRouter();
      const inner = spy(async () => 'ok');
      const route = new TestHTTPRoute(inner);
      route.concurrency = true;
      router.registerHTTPRoute(route);

      const ended = limiterEnded(limiter);
      await (
        route.handler as (
          req: Request,
          res: http.ServerResponse,
        ) => Promise<unknown>
      )(makeRequest(), makeResponse());
      await ended;

      expect(hooks.after.callCount).to.equal(1);
    });

    it('does not propagate when hooks.after throws synchronously (concurrency=false)', async () => {
      const { router, hooks } = buildRouter();
      hooks.after.throws(new Error('hook-sync-boom'));
      const inner = spy(async () => 'ok');
      const route = new TestHTTPRoute(inner);
      route.concurrency = false;
      router.registerHTTPRoute(route);

      const result = await (
        route.handler as (
          req: Request,
          res: http.ServerResponse,
        ) => Promise<unknown>
      )(makeRequest(), makeResponse());
      await flushMicrotasks();

      expect(inner.calledOnce).to.be.true;
      expect(result).to.equal('ok');
    });

    it('does not propagate when hooks.after returns a rejected promise (concurrency=false)', async () => {
      const { router, hooks } = buildRouter();
      hooks.after.rejects(new Error('hook-async-boom'));
      const inner = spy(async () => 'ok');
      const route = new TestHTTPRoute(inner);
      route.concurrency = false;
      router.registerHTTPRoute(route);

      const result = await (
        route.handler as (
          req: Request,
          res: http.ServerResponse,
        ) => Promise<unknown>
      )(makeRequest(), makeResponse());
      await flushMicrotasks();

      expect(inner.calledOnce).to.be.true;
      expect(result).to.equal('ok');
    });

    it('skips after() when the response was already closed before the handler ran (concurrency=false)', async () => {
      const { router, hooks } = buildRouter();
      const inner = spy(async () => 'ok');
      const route = new TestHTTPRoute(inner);
      route.concurrency = false;
      router.registerHTTPRoute(route);

      const closedRes = makeResponse();
      // Simulate a client that has already disconnected.
      (closedRes.socket as { writable: boolean }).writable = false;

      await (
        route.handler as (
          req: Request,
          res: http.ServerResponse,
        ) => Promise<unknown>
      )(makeRequest(), closedRes);

      expect(inner.called).to.be.false;
      expect(hooks.after.callCount).to.equal(0);
    });

    it('skips after() when the response closed before limiter admission', async () => {
      const { router, hooks } = buildRouter();
      const inner = spy(async () => 'ok');
      const route = new TestHTTPRoute(inner);
      route.concurrency = true;
      router.registerHTTPRoute(route);

      const closedRes = makeResponse();
      (closedRes.socket as { writable: boolean }).writable = false;

      await (
        route.handler as (
          req: Request,
          res: http.ServerResponse,
        ) => Promise<unknown>
      )(makeRequest(), closedRes);
      await flushMicrotasks();

      expect(inner.called).to.be.false;
      expect(hooks.after.callCount).to.equal(0);
    });

    it('fires after() with status "error" when the response closes in the limiter queue', async () => {
      const { router, hooks, limiter, config } = buildRouter();
      config.setConcurrent(1);

      let startFirst!: () => void;
      const firstStarted = new Promise<void>((resolve) => {
        startFirst = resolve;
      });
      let finishFirst!: () => void;
      const firstFinished = new Promise<void>((resolve) => {
        finishFirst = resolve;
      });
      const inner = spy(async () => {
        if (inner.callCount === 1) {
          startFirst();
          await firstFinished;
        }
        return 'ok';
      });
      const route = new TestHTTPRoute(inner);
      route.concurrency = true;
      router.registerHTTPRoute(route);

      const ended = limiterEnded(limiter);
      const first = (
        route.handler as (
          req: Request,
          res: http.ServerResponse,
        ) => Promise<unknown>
      )(makeRequest(), makeResponse());
      await firstStarted;

      const queuedResponse = makeResponse();
      let queuedError: unknown;
      const queued = (
        route.handler as (
          req: Request,
          res: http.ServerResponse,
        ) => Promise<unknown>
      )(makeRequest(), queuedResponse).catch((err) => {
        queuedError = err;
      });
      (queuedResponse.socket as { writable: boolean }).writable = false;
      finishFirst();

      await Promise.all([first, queued]);
      await ended;

      expect(queuedError).to.be.instanceOf(Error);
      expect((queuedError as Error).message).to.equal(
        'Request closed prior to writing results',
      );
      expect(inner.callCount).to.equal(1);
      expect(hooks.after.callCount).to.equal(2);
      expect(hooks.after.firstCall.args[0]).to.have.property(
        'status',
        'successful',
      );
      expect(hooks.after.secondCall.args[0]).to.have.property(
        'status',
        'error',
      );
      expect(hooks.after.secondCall.args[0]).to.have.property(
        'error',
        queuedError,
      );
    });
  });

  describe('WebSocket route after() lifecycle', () => {
    it('fires after() once with status "successful" for concurrency=true routes', async () => {
      const { router, hooks, limiter } = buildRouter();
      const inner = spy(async () => undefined);
      const route = new TestWebSocketRoute(inner);
      route.concurrency = true;
      router.registerWebSocketRoute(route);

      const ended = limiterEnded(limiter);
      await (
        route.handler as (
          req: Request,
          socket: stream.Duplex,
          head: Buffer,
        ) => Promise<unknown>
      )(makeRequest(), makeSocket(), Buffer.alloc(0));
      await ended;

      expect(inner.calledOnce).to.be.true;
      expect(hooks.after.callCount).to.equal(1);
      expect(hooks.after.firstCall.args[0]).to.have.property(
        'status',
        'successful',
      );
    });

    it('fires after() once with status "successful" for concurrency=false routes', async () => {
      const { router, hooks } = buildRouter();
      const inner = spy(async () => undefined);
      const route = new TestWebSocketRoute(inner);
      route.concurrency = false;
      router.registerWebSocketRoute(route);

      await (
        route.handler as (
          req: Request,
          socket: stream.Duplex,
          head: Buffer,
        ) => Promise<unknown>
      )(makeRequest(), makeSocket(), Buffer.alloc(0));

      expect(inner.calledOnce).to.be.true;
      expect(hooks.after.callCount).to.equal(1);
      expect(hooks.after.firstCall.args[0]).to.have.property(
        'status',
        'successful',
      );
    });

    it('fires after() exactly once with status "error" when handler rejects (concurrency=false)', async () => {
      const { router, hooks } = buildRouter();
      const boom = new Error('ws-boom');
      const inner = spy(async () => {
        throw boom;
      });
      const route = new TestWebSocketRoute(inner);
      route.concurrency = false;
      router.registerWebSocketRoute(route);

      let caught: unknown;
      try {
        await (
          route.handler as (
            req: Request,
            socket: stream.Duplex,
            head: Buffer,
          ) => Promise<unknown>
        )(makeRequest(), makeSocket(), Buffer.alloc(0));
      } catch (err) {
        caught = err;
      }

      expect(caught).to.equal(boom);
      expect(hooks.after.callCount).to.equal(1);
      const payload = hooks.after.firstCall.args[0];
      expect(payload).to.have.property('status', 'error');
      expect(payload).to.have.property('error', boom);
    });

    it('fires after() exactly once (no double-fire) for concurrency=true routes', async () => {
      const { router, hooks, limiter } = buildRouter();
      const inner = spy(async () => undefined);
      const route = new TestWebSocketRoute(inner);
      route.concurrency = true;
      router.registerWebSocketRoute(route);

      const ended = limiterEnded(limiter);
      await (
        route.handler as (
          req: Request,
          socket: stream.Duplex,
          head: Buffer,
        ) => Promise<unknown>
      )(makeRequest(), makeSocket(), Buffer.alloc(0));
      await ended;

      expect(hooks.after.callCount).to.equal(1);
    });

    it('skips after() when the socket was already closed before the handler ran (concurrency=false)', async () => {
      const { router, hooks } = buildRouter();
      const inner = spy(async () => undefined);
      const route = new TestWebSocketRoute(inner);
      route.concurrency = false;
      router.registerWebSocketRoute(route);

      const closedSocket = makeSocket();
      (closedSocket as { writable: boolean }).writable = false;

      await (
        route.handler as (
          req: Request,
          socket: stream.Duplex,
          head: Buffer,
        ) => Promise<unknown>
      )(makeRequest(), closedSocket, Buffer.alloc(0));

      expect(inner.called).to.be.false;
      expect(hooks.after.callCount).to.equal(0);
    });
  });

  describe('getRouteForHTTPRequest — Accept vs a route that returns */*', () => {
    const makePostRequest = (
      accept?: string,
      contentType = 'application/json',
      path = '/__wildcard__',
    ): Request => {
      const req = new http.IncomingMessage(
        null as unknown as import('net').Socket,
      ) as Request;
      req.url = path;
      req.method = 'POST';
      req.parsed = new URL(`http://localhost${path}`);
      req.body = undefined;
      req.queryParams = {};
      if (accept !== undefined) req.headers['accept'] = accept;
      req.headers['content-type'] = contentType;
      return req;
    };

    it('matches when the client sends a specific Accept (e.g. application/json)', async () => {
      const { router } = buildRouter();
      router.registerHTTPRoute(new TestWildcardResponseRoute(() => undefined));

      const route = await router.getRouteForHTTPRequest(
        makePostRequest('application/json'),
      );

      expect(route?.name).to.equal('test-wildcard');
    });

    it('matches with Accept: */* and with no Accept header', async () => {
      const { router } = buildRouter();
      router.registerHTTPRoute(new TestWildcardResponseRoute(() => undefined));

      expect(
        (await router.getRouteForHTTPRequest(makePostRequest('*/*')))?.name,
      ).to.equal('test-wildcard');
      expect(
        (await router.getRouteForHTTPRequest(makePostRequest(undefined)))?.name,
      ).to.equal('test-wildcard');
    });

    it('does not match when the Content-Type is unsupported', async () => {
      const { router } = buildRouter();
      router.registerHTTPRoute(new TestWildcardResponseRoute(() => undefined));

      const route = await router.getRouteForHTTPRequest(
        makePostRequest('application/json', 'text/plain'),
      );

      expect(route).to.be.null;
    });

    it('a concrete-response route still requires a matching Accept', async () => {
      const { router } = buildRouter();
      router.registerHTTPRoute(new TestConcreteResponseRoute(() => undefined));

      // An Accept matching the declared response type.
      expect(
        (
          await router.getRouteForHTTPRequest(
            makePostRequest('text/plain', 'application/json', '/__concrete__'),
          )
        )?.name,
      ).to.equal('test-concrete');

      // A foreign Accept must not match a concrete-type route.
      expect(
        await router.getRouteForHTTPRequest(
          makePostRequest('image/png', 'application/json', '/__concrete__'),
        ),
      ).to.be.null;
    });
  });

  describe('getRouteForHTTPRequest — RFC 9110 Accept and Content-Type matching', () => {
    class TestAnyAcceptsRoute extends HTTPRoute {
      public accepts = [contentTypes.any];
      public auth = false;
      public contentTypes = [contentTypes.json];
      public description = 'test';
      public method = Methods.put;
      public name = 'test-any-accepts';
      public path: string | string[] = '/__any_accepts__';
      public tags: APITags[] = [];

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      constructor(public override handler: any) {
        super(
          null as never,
          null as never,
          null as never,
          null as never,
          null as never,
          null as never,
          null as never,
        );
      }
    }

    class TestImageResponseRoute extends HTTPRoute {
      public accepts = [contentTypes.json];
      public auth = false;
      public contentTypes = [contentTypes.png, contentTypes.jpeg];
      public description = 'test';
      public method = Methods.post;
      public name = 'test-image';
      public path: string | string[] = '/__image__';
      public tags: APITags[] = [];

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      constructor(public override handler: any) {
        super(
          null as never,
          null as never,
          null as never,
          null as never,
          null as never,
          null as never,
          null as never,
        );
      }
    }

    const makeHTTPRequest = ({
      accept,
      contentType,
      method = 'POST',
      path = '/__concrete__',
    }: {
      accept?: string;
      contentType?: string;
      method?: string;
      path?: string;
    }): Request => {
      const req = new http.IncomingMessage(
        null as unknown as import('net').Socket,
      ) as Request;
      req.url = path;
      req.method = method;
      req.parsed = new URL(`http://localhost${path}`);
      req.body = undefined;
      req.queryParams = {};
      if (accept !== undefined) req.headers['accept'] = accept;
      if (contentType !== undefined) req.headers['content-type'] = contentType;
      return req;
    };

    it('matches comma-separated Accept entries with whitespace and parameters', async () => {
      const { router } = buildRouter();
      router.registerHTTPRoute(new TestConcreteResponseRoute(() => undefined));

      expect(
        (
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept: 'application/json, text/plain',
              contentType: 'application/json',
            }),
          )
        )?.name,
      ).to.equal('test-concrete');

      expect(
        (
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept:
                'application/json;q=0.9, text/plain; charset=utf-8; q=0.8',
              contentType: 'application/json',
            }),
          )
        )?.name,
      ).to.equal('test-concrete');

      expect(
        (
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept: 'text/html, *; q=.2, */*; q=.2',
              contentType: 'application/json',
            }),
          )
        )?.name,
      ).to.equal('test-concrete');
    });

    it('matches type-level Accept wildcards like image/* and text/*', async () => {
      const { router } = buildRouter();
      router.registerHTTPRoute(new TestConcreteResponseRoute(() => undefined));
      router.registerHTTPRoute(new TestImageResponseRoute(() => undefined));

      expect(
        (
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept: 'text/*',
              contentType: 'application/json',
              path: '/__concrete__',
            }),
          )
        )?.name,
      ).to.equal('test-concrete');

      expect(
        (
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept: 'image/*;q=0.9',
              contentType: 'application/json',
              path: '/__image__',
            }),
          )
        )?.name,
      ).to.equal('test-image');

      expect(
        await router.getRouteForHTTPRequest(
          makeHTTPRequest({
            accept: 'application/*',
            contentType: 'application/json',
            path: '/__concrete__',
          }),
        ),
      ).to.be.null;
    });

    it('respects q=0 exclusions and media-range specificity', async () => {
      const { router } = buildRouter();
      router.registerHTTPRoute(new TestConcreteResponseRoute(() => undefined));
      router.registerHTTPRoute(new TestWildcardResponseRoute(() => undefined));
      router.registerHTTPRoute(new TestImageResponseRoute(() => undefined));

      // Exact type explicitly rejected even when a broader wildcard is present.
      expect(
        await router.getRouteForHTTPRequest(
          makeHTTPRequest({
            accept: 'text/plain;q=0, */*;q=0.8',
            contentType: 'application/json',
            path: '/__concrete__',
          }),
        ),
      ).to.be.null;

      expect(
        await router.getRouteForHTTPRequest(
          makeHTTPRequest({
            accept: 'text/plain;q=0, text/*;q=0.5',
            contentType: 'application/json',
            path: '/__concrete__',
          }),
        ),
      ).to.be.null;

      // Another declared response type on the route can still match */*.
      expect(
        (
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept: 'image/png;q=0, */*;q=0.8',
              contentType: 'application/json',
              path: '/__image__',
            }),
          )
        )?.name,
      ).to.equal('test-image');

      // */*;q=0 rejects both concrete and */* routes.
      expect(
        await router.getRouteForHTTPRequest(
          makeHTTPRequest({
            accept: '*/*;q=0',
            contentType: 'application/json',
            path: '/__concrete__',
          }),
        ),
      ).to.be.null;

      expect(
        await router.getRouteForHTTPRequest(
          makeHTTPRequest({
            accept: '*/*;q=0',
            contentType: 'application/json',
            path: '/__wildcard__',
          }),
        ),
      ).to.be.null;

      // Wildcard route still matches if at least one acceptable type remains.
      expect(
        (
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept: 'text/plain;q=0, application/json',
              contentType: 'application/json',
              path: '/__wildcard__',
            }),
          )
        )?.name,
      ).to.equal('test-wildcard');
    });

    it('ignores malformed Accept media ranges and invalid q values', async () => {
      const { router } = buildRouter();
      router.registerHTTPRoute(new TestConcreteResponseRoute(() => undefined));

      for (const badAccept of [
        'text/plain;q=invalid',
        'text/plain;q=1.5',
        'text/plain;q=-0.1',
        '*/plain',
        'not-a-media-type',
      ]) {
        expect(
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept: badAccept,
              contentType: 'application/json',
            }),
          ),
          `expected ${badAccept} not to match`,
        ).to.be.null;
      }
    });

    it('trims whitespace around Content-Type media types and parameters', async () => {
      const { router } = buildRouter();
      router.registerHTTPRoute(new TestConcreteResponseRoute(() => undefined));

      expect(
        (
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept: 'text/plain',
              contentType: 'application/json ; charset=utf-8',
            }),
          )
        )?.name,
      ).to.equal('test-concrete');

      expect(
        (
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept: 'text/plain',
              contentType: '  APPLICATION/JSON  ',
            }),
          )
        )?.name,
      ).to.equal('test-concrete');
    });

    it('matches routes advertising accepts=[*/*] with or without a Content-Type header', async () => {
      const { router } = buildRouter();
      router.registerHTTPRoute(new TestAnyAcceptsRoute(() => undefined));

      expect(
        (
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept: 'application/json',
              method: 'PUT',
              path: '/__any_accepts__',
            }),
          )
        )?.name,
      ).to.equal('test-any-accepts');

      expect(
        (
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept: 'application/json',
              contentType: 'application/json; charset=utf-8',
              method: 'PUT',
              path: '/__any_accepts__',
            }),
          )
        )?.name,
      ).to.equal('test-any-accepts');
    });

    it('accepts RFC 9110 trailing-dot qvalues (q=1. and q=0.)', async () => {
      const { router } = buildRouter();
      router.registerHTTPRoute(new TestAnyAcceptsRoute(() => undefined));
      router.registerHTTPRoute(new TestWildcardResponseRoute(() => undefined));

      expect(
        (
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept: '*/*;q=1.',
              method: 'PUT',
              path: '/__any_accepts__',
            }),
          )
        )?.name,
      ).to.equal('test-any-accepts');

      expect(
        await router.getRouteForHTTPRequest(
          makeHTTPRequest({
            accept: '*/*;q=0.',
            method: 'PUT',
            path: '/__any_accepts__',
          }),
        ),
      ).to.be.null;

      expect(
        await router.getRouteForHTTPRequest(
          makeHTTPRequest({
            accept: '*/*;q=0.',
            contentType: 'application/json',
            path: '/__wildcard__',
          }),
        ),
      ).to.be.null;
    });

    it('handles quoted Accept parameter values containing delimiters and escapes', async () => {
      const { router } = buildRouter();
      router.registerHTTPRoute(new TestConcreteResponseRoute(() => undefined));

      // Quoted ';q=0' inside parameter value must not be parsed as quality=0.
      expect(
        (
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept: '*/*;note="a;q=0;b";q=1',
              contentType: 'application/json',
            }),
          )
        )?.name,
      ).to.equal('test-concrete');

      // Quoted comma must not split the media range and drop the trailing q=0.
      expect(
        await router.getRouteForHTTPRequest(
          makeHTTPRequest({
            accept: 'text/plain;x="a,b";q=0',
            contentType: 'application/json',
          }),
        ),
      ).to.be.null;

      // Escaped quotes inside a quoted string must not end the quoted value early.
      expect(
        (
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept: 'text/plain;note="a\\";q=0";q=0.8',
              contentType: 'application/json',
            }),
          )
        )?.name,
      ).to.equal('test-concrete');

      // Escaped backslash immediately before a closing quote must end the quote cleanly.
      expect(
        await router.getRouteForHTTPRequest(
          makeHTTPRequest({
            accept: 'text/plain;note="a\\\\";q=0',
            contentType: 'application/json',
          }),
        ),
      ).to.be.null;

      // Unterminated quoted parameter value makes the range malformed and discarded.
      expect(
        await router.getRouteForHTTPRequest(
          makeHTTPRequest({
            accept: 'text/plain;note="unterminated;q=0',
            contentType: 'application/json',
          }),
        ),
      ).to.be.null;

      // A valid preceding media range still matches even if a later range has an unterminated quote.
      expect(
        (
          await router.getRouteForHTTPRequest(
            makeHTTPRequest({
              accept: 'text/plain;q=0.9, application/json;note="unterminated',
              contentType: 'application/json',
            }),
          )
        )?.name,
      ).to.equal('test-concrete');
    });
  });
});

describe('Router websocket timeout (#5591)', () => {
  const timeout = (router: Router, socket: stream.Duplex) =>
    (
      router as unknown as {
        onWebsocketTimeout: (req: Request, s: stream.Duplex) => unknown;
      }
    ).onWebsocketTimeout({} as Request, socket);

  it('sends a plain 408 for a socket that never started proxying', () => {
    const { router } = buildRouter();
    const socket = new stream.PassThrough();
    timeout(router, socket);
    expect(socket.read()?.toString()).to.include('Request has timed out');
  });

  it('sends a real close frame (1013) for a proxied socket', () => {
    const { router } = buildRouter();
    const socket = new stream.PassThrough();
    markSocketAsProxied(socket);
    timeout(router, socket);
    const frame = socket.read() as Buffer;
    expect(frame[0]).to.equal(0x88);
    expect(frame.readUInt16BE(2)).to.equal(1013);
  });
});
