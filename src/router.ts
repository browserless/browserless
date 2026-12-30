import {
  AfterResponse,
  BrowserHTTPRoute,
  BrowserInstance,
  BrowserManager,
  BrowserWebsocketRoute,
  Config,
  HTTPManagementRoutes,
  HTTPRoute,
  Hooks,
  Limiter,
  Logger,
  Methods,
  PathTypes,
  Request,
  Response,
  Route,
  WebSocketRoute,
  WorkerLifecycle,
  WorkerWithdrawn,
  closeProxiedSocket,
  contentTypes,
  isConnected,
  isSocketProxied,
  writeResponse,
} from '@browserless.io/browserless';
import { EventEmitter } from 'events';
import micromatch from 'micromatch';
import stream from 'stream';

// Returned when the connection was already closed before any route lifecycle
// or limiter work could begin, so after() isn't fired for a request that never
// executed.
const ROUTE_DID_NOT_RUN = Symbol('route-did-not-run');

const safeStringify = (value: unknown): string | undefined => {
  try {
    return JSON.stringify(value);
  } catch {
    return undefined;
  }
};

interface AcceptMediaRange {
  type: string;
  subtype: string;
  q: number;
}

const QVALUE_RE = /^(?:0(?:\.\d*)?|1(?:\.0*)?|\.\d+)$/;

// Splits a header value on a single-character delimiter outside double-quoted
// strings, honoring backslash escapes inside quotes per RFC 9110 §5.6.4.
const splitOutsideQuotes = (
  input: string,
  delimiter: string,
): { parts: string[]; balanced: boolean } => {
  const parts: string[] = [];
  let start = 0;
  let inQuotes = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inQuotes = false;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      parts.push(input.slice(start, i));
      start = i + 1;
    }
  }

  parts.push(input.slice(start));
  return { parts, balanced: !inQuotes };
};

// Parses an HTTP Accept header into RFC 9110 media ranges with quality weights.
// Missing or empty headers default to */* with q=1.
const parseAcceptHeader = (header?: string): AcceptMediaRange[] => {
  const raw = header?.trim();
  if (!raw) {
    return [{ type: '*', subtype: '*', q: 1 }];
  }

  const ranges: AcceptMediaRange[] = [];

  for (const part of splitOutsideQuotes(raw, ',').parts) {
    const { parts: tokens, balanced } = splitOutsideQuotes(part, ';');
    if (!balanced) {
      continue;
    }

    const [rawMediaRange, ...params] = tokens;
    const mediaRange = rawMediaRange.trim().toLowerCase();
    if (!mediaRange) {
      continue;
    }

    const slashIdx = mediaRange.indexOf('/');
    if (slashIdx <= 0 || slashIdx === mediaRange.length - 1) {
      continue;
    }

    const type = mediaRange.slice(0, slashIdx).trim();
    const subtype = mediaRange.slice(slashIdx + 1).trim();
    if (
      !type ||
      !subtype ||
      subtype.includes('/') ||
      /\s/.test(type) ||
      /\s/.test(subtype) ||
      (type === '*' && subtype !== '*')
    ) {
      continue;
    }

    let q = 1;
    let validQ = true;
    for (const param of params) {
      const eqIdx = param.indexOf('=');
      if (eqIdx === -1) {
        continue;
      }

      const key = param.slice(0, eqIdx).trim().toLowerCase();
      if (key === 'q') {
        const rawQ = param.slice(eqIdx + 1).trim();
        if (!QVALUE_RE.test(rawQ)) {
          validQ = false;
        } else {
          q = Number(rawQ);
        }
        break;
      }
    }

    if (validQ) {
      ranges.push({ type, subtype, q });
    }
  }

  return ranges;
};

// Evaluates whether a route's advertised response content type is acceptable
// under the parsed Accept media ranges using RFC 9110 specificity rules
// (exact type/subtype > type/* > */*).
const isContentTypeAcceptable = (
  routeContentType: string,
  acceptRanges: AcceptMediaRange[],
): boolean => {
  const normalized = routeContentType.trim().toLowerCase();
  if (normalized === contentTypes.any) {
    // A route advertising */* can satisfy any acceptable media range.
    return acceptRanges.some((r) => r.q > 0);
  }

  const slashIdx = normalized.indexOf('/');
  if (slashIdx <= 0 || slashIdx === normalized.length - 1) {
    return false;
  }

  const type = normalized.slice(0, slashIdx);
  const subtype = normalized.slice(slashIdx + 1);

  let bestSpecificity = -1;
  let bestQ = 0;

  for (const range of acceptRanges) {
    let specificity = -1;
    if (range.type === type && range.subtype === subtype) {
      specificity = 2;
    } else if (range.type === type && range.subtype === '*') {
      specificity = 1;
    } else if (range.type === '*' && range.subtype === '*') {
      specificity = 0;
    }

    if (specificity > bestSpecificity) {
      bestSpecificity = specificity;
      bestQ = range.q;
    } else if (specificity === bestSpecificity && range.q > bestQ) {
      bestQ = range.q;
    }
  }

  return bestSpecificity >= 0 && bestQ > 0;
};

export class Router extends EventEmitter {
  protected log = new Logger('router');
  protected httpRoutes: Array<HTTPRoute | BrowserHTTPRoute> = [];
  protected webSocketRoutes: Array<WebSocketRoute | BrowserWebsocketRoute> = [];
  protected hooks: Hooks;
  protected lifecycle = new WorkerLifecycle();
  protected timedOutBrowsers = new WeakMap<
    Request,
    { browser?: BrowserInstance; launched: boolean; timedOut?: boolean }
  >();
  // Glob-to-regex compilation is expensive enough to matter when it runs
  // per-route per-request, so matchers are compiled once at registration.
  protected pathMatchers = new WeakMap<
    HTTPRoute | BrowserHTTPRoute | WebSocketRoute | BrowserWebsocketRoute,
    Array<(test: string) => boolean>
  >();

  constructor(
    protected config: Config,
    protected browserManager: BrowserManager,
    protected limiter: Limiter,
    protected logger: typeof Logger,
    hooks?: Hooks,
  ) {
    super();
    // Keep hooks optional to avoid breaking SDK consumers that subclass Router
    // and forward only the original 4 ctor args. The default Hooks.after() is
    // a no-op, so the silent failure mode here is "no after() firing for
    // concurrency=false routes" — same as before this PR — and a startup warn
    // makes it diagnosable.
    if (hooks) {
      this.hooks = hooks;
    } else {
      this.hooks = new Hooks();
      this.log.warn(
        'Router constructed without explicit hooks — after() will use the no-op default for concurrency=false routes. SDK consumers subclassing Router should forward hooks via super(...).',
      );
    }
    this.setLifecycle(this.lifecycle);
  }

  public setLifecycle(lifecycle: WorkerLifecycle) {
    this.lifecycle.off('withdraw', this.onWithdraw);
    this.lifecycle = lifecycle;
    lifecycle.on('withdraw', this.onWithdraw);
  }

  // Queue scheduling only: drop queued fresh work now instead of when it
  // reaches the execution gate. Kept jobs still revalidate when they run.
  protected onWithdraw = () => {
    this.limiter.rejectWaiting(
      (req, route) =>
        (!route || !!(route as Route & { browser?: unknown }).browser) &&
        !this.browserManager.isExistingBrowserRequest(req as Request, route),
    );
  };

  /**
   * While not running, refuse fresh-launch requests before limiter admission,
   * so they get a 503 instead of a capacity 429 or a place in the queue. Runs
   * after the server's token auth. The classifier (the route's
   * `targetsExistingBrowser` declaration, else the request path) only lets
   * existing-browser requests take the normal path, where they are still
   * resolved against live browsers; the launch gate in BrowserManager stays
   * authoritative.
   */
  protected rejectFreshIfWithdrawn(
    route: Route & { browser?: unknown },
    req: Request,
  ) {
    if (
      route.browser &&
      !this.browserManager.isExistingBrowserRequest(req, route)
    ) {
      this.lifecycle.assertAdmitting(req);
    }
  }

  /**
   * After terminal closure, which application routes may still run (e.g.
   * health/status). Default: none. Runs after token auth, so it never
   * discloses state to unauthenticated callers. Work from admitted routes is
   * still counted and awaited by the ordered terminal stop.
   */
  protected isAdmittedWhenClosed(route: Route, req: Request): boolean {
    void route;
    void req;
    return false;
  }

  /** After terminal closure, refuse every non-admitted routed request. */
  protected rejectIfClosed(route: Route, req: Request) {
    if (
      this.lifecycle.isAdmissionClosed &&
      !this.isAdmittedWhenClosed(route, req)
    ) {
      throw new WorkerWithdrawn(
        `worker_closed: not admitting application requests (${this.lifecycle.state})`,
      );
    }
  }

  /**
   * Gate a routed request synchronously, then count it from entry: this
   * covers the async limiter admission (health check) before the job is
   * queued or its handler runs.
   */
  protected admitRoutedRequest<T>(
    route: Route,
    req: Request,
    run: () => Promise<T>,
  ): Promise<T> {
    if (this.isAdmittedWhenClosed(route, req)) {
      // Status/control work: may run after closure and never blocks it.
      this.lifecycle.admitAfterClose(req);
    } else {
      this.rejectIfClosed(route, req);
    }
    this.rejectFreshIfWithdrawn(route, req);
    return this.lifecycle.track('route-request', run(), {
      owner: req,
      required: false,
    });
  }

  /**
   * Count a route's original handler promise until it settles, which can be
   * after the response closed. Returns it unchanged.
   */
  protected trackHandler<T>(p: Promise<T>, req: Request): Promise<T> {
    return this.lifecycle.track('route-handler', p, {
      owner: req,
      required: false,
    });
  }

  protected routeMatches(
    route:
      HTTPRoute | BrowserHTTPRoute | WebSocketRoute | BrowserWebsocketRoute,
    pathname: string,
  ): boolean {
    const matchers = this.pathMatchers.get(route);
    if (matchers) {
      return matchers.some((m) => m(pathname));
    }
    // Routes added without going through register* (SDK subclasses
    // mutating the arrays directly) fall back to per-call compilation.
    return (route.path as Array<PathTypes>).some((p) =>
      micromatch.isMatch(pathname, p),
    );
  }

  protected compilePathMatchers(
    route:
      HTTPRoute | BrowserHTTPRoute | WebSocketRoute | BrowserWebsocketRoute,
  ) {
    this.pathMatchers.set(
      route,
      (route.path as Array<PathTypes>).map((p) =>
        micromatch.matcher(p as string),
      ),
    );
  }

  protected getTimeout(req: Request) {
    const timer = req.parsed.searchParams.get('timeout');

    return timer ? +timer : undefined;
  }

  protected onQueueFullHTTP(_req: Request, res: Response) {
    this.log.debug(`Queue is full, sending 429 response`);
    return writeResponse(res, 429, 'Too many requests');
  }

  protected onQueueFullWebSocket(_req: Request, socket: stream.Duplex) {
    this.log.debug(`Queue is full, sending 429 response`);
    return writeResponse(socket, 429, 'Too many requests');
  }

  protected onHTTPTimeout(_req: Request, res: Response) {
    this.log.error(`HTTP job has timedout, sending 429 response`);
    return writeResponse(res, 408, 'Request has timed out');
  }

  protected async releaseTimedOutBrowser(req: Request): Promise<void> {
    const entry = this.timedOutBrowsers.get(req);
    if (!entry) return;
    entry.timedOut = true;
    if (!entry.browser) return;
    this.timedOutBrowsers.delete(req);
    if (!entry.launched) return;

    try {
      this.log.debug(`HTTP job timed out, force-closing its browser`);
      await this.browserManager.forceClose(entry.browser);
    } catch (err) {
      this.log.error(`Error force-closing timed-out HTTP browser: ${err}`);
    }
  }

  // 1013 ("Try Again Later") is the closest standard close code to a timeout.
  protected onWebsocketTimeout(_req: Request, socket: stream.Duplex) {
    if (isSocketProxied(socket)) {
      this.log.error(
        `Websocket job has timedout mid-session, sending WS close 1013`,
      );
      return closeProxiedSocket(socket, 1013, 'Request has timed out');
    }
    this.log.error(
      `Websocket job has timedout before proxying, sending 408 response`,
    );
    return writeResponse(socket, 408, 'Request has timed out');
  }

  /**
   * Wraps a route handler so that the `after()` lifecycle hook fires when the
   * handler resolves or rejects, for routes that bypass the Limiter
   * (`concurrency = false`). Without this, downstream after()-driven behavior
   * (metrics, audit, SDK overrides) would silently disappear for those routes.
   *
   * Skips firing when the handler returns the ROUTE_DID_NOT_RUN sentinel —
   * that means the connection had already closed before the handler ran, so
   * recording the request would be inaccurate.
   */
  protected wrapWithAfterHook<TArgs extends [Request, ...unknown[]], TResult>(
    handler: (...args: TArgs) => Promise<TResult | typeof ROUTE_DID_NOT_RUN>,
    route?: Route,
  ): (...args: TArgs) => Promise<TResult | typeof ROUTE_DID_NOT_RUN> {
    return async (...args: TArgs) => {
      const start = Date.now();
      const [req] = args;
      try {
        const result = await handler(...args);
        if (result !== ROUTE_DID_NOT_RUN) {
          this.fireAfterHook({ req, start, status: 'successful', route });
        }
        return result;
      } catch (err) {
        const error =
          err instanceof Error
            ? err
            : Object.assign(
                new Error(
                  typeof err === 'string'
                    ? err
                    : (safeStringify(err) ?? 'Unknown Error'),
                ),
                { cause: err },
              );
        this.fireAfterHook({ req, start, status: 'error', error, route });
        throw error;
      }
    };
  }

  protected fireAfterHook(jobInfo: AfterResponse) {
    // SDK overrides of Hooks.after may throw synchronously or return a
    // rejected promise. Promise.resolve(...) normalizes both shapes so a
    // broken hook never breaks the response path.
    const after = Promise.resolve().then(() => this.hooks.after(jobInfo));
    // Counted (and a rejection recorded) without delaying the response.
    this.lifecycle.track('after-hook', after, { owner: jobInfo.req });
    after.catch((err) => {
      this.log.error(`Error in after() hook: ${err}`);
    });
  }

  protected wrapHTTPHandler(
    route: HTTPRoute | BrowserHTTPRoute,
    handler: HTTPRoute['handler'] | BrowserHTTPRoute['handler'],
  ) {
    return async (req: Request, res: Response) => {
      if (!isConnected(res)) {
        this.log.warn(`HTTP Request has closed prior to running`);
        throw new Error(`Request closed prior to writing results`);
      }
      const logger = new this.logger(route.name, req);
      if (
        Object.getPrototypeOf(route) instanceof BrowserHTTPRoute &&
        'browser' in route &&
        route.browser
      ) {
        const entry: {
          browser?: BrowserInstance;
          launched: boolean;
          timedOut?: boolean;
        } = {
          launched: false,
        };
        this.timedOutBrowsers.set(req, entry);
        const browser = await this.browserManager.getBrowserForRequest(
          req,
          route,
          logger,
        );
        entry.browser = browser;
        entry.launched = this.browserManager.isBrowserOwner(req, browser);
        if (entry.timedOut) void this.releaseTimedOutBrowser(req);

        if (!isConnected(res) || entry.timedOut) {
          this.timedOutBrowsers.delete(req);
          this.log.warn(`HTTP Request has closed prior to running`);
          if (!entry.timedOut || !entry.launched) {
            this.browserManager.complete(browser);
          }
          throw new Error(`Request closed prior to writing results`);
        }

        if (!browser) {
          this.timedOutBrowsers.delete(req);
          return writeResponse(res, 500, `Error loading the browser`);
        }

        try {
          this.log.trace(`Running found HTTP handler.`);
          return await Promise.race([
            this.trackHandler(handler(req, res, logger, browser), req),
            new Promise((resolve, reject) => {
              res.once('close', () => {
                if (!res.writableEnded) {
                  reject(new Error(`Request closed prior to writing results`));
                }
                this.log.trace(`Response has been written, resolving`);
                resolve(null);
              });
            }),
          ]);
        } finally {
          this.timedOutBrowsers.delete(req);
          this.log.trace(`HTTP Request handler has finished.`);
          if (!entry.timedOut || !entry.launched) {
            this.browserManager.complete(browser);
          }
        }
      }

      return this.trackHandler(
        (handler as HTTPRoute['handler'])(req, res, logger),
        req,
      );
    };
  }

  protected wrapWebSocketHandler(
    route: WebSocketRoute | BrowserWebsocketRoute,
    handler: WebSocketRoute['handler'] | BrowserWebsocketRoute['handler'],
  ) {
    return async (req: Request, socket: stream.Duplex, head: Buffer) => {
      if (!isConnected(socket)) {
        this.log.warn(`WebSocket Request has closed prior to running`);
        return ROUTE_DID_NOT_RUN;
      }
      const logger = new this.logger(route.name, req);
      if (
        Object.getPrototypeOf(route) instanceof BrowserWebsocketRoute &&
        'browser' in route &&
        route.browser
      ) {
        const browser = await this.browserManager.getBrowserForRequest(
          req,
          route,
          logger,
        );

        if (!isConnected(socket)) {
          this.log.warn(`WebSocket Request has closed prior to running`);
          this.browserManager.complete(browser);
          return ROUTE_DID_NOT_RUN;
        }

        if (!browser) {
          return writeResponse(socket, 500, `Error loading the browser.`);
        }

        try {
          this.log.trace(`Running found WebSocket handler.`);
          await this.trackHandler(
            handler(req, socket, head, logger, browser),
            req,
          );
        } finally {
          this.log.trace(`WebSocket Request handler has finished.`);
          this.browserManager.complete(browser);
        }
        return;
      }
      return this.trackHandler(
        (handler as WebSocketRoute['handler'])(req, socket, head, logger),
        req,
      );
    };
  }

  public registerHTTPRoute(
    route: HTTPRoute | BrowserHTTPRoute,
  ): HTTPRoute | BrowserHTTPRoute {
    this.log.trace(
      `Registering HTTP ${route.method.toUpperCase()} ${route.path}`,
    );

    const bound = route.handler.bind(route);
    const wrapped = this.wrapHTTPHandler(route, bound);

    // Invariant: exactly one of limiter.limit / wrapWithAfterHook wraps the
    // handler, so hooks.after() fires exactly once per request.
    const handler = route.concurrency
      ? this.limiter.limit(
          wrapped,
          this.onQueueFullHTTP.bind(this),
          (req, res) => {
            try {
              this.onHTTPTimeout(req, res);
            } finally {
              void this.releaseTimedOutBrowser(req);
            }
          },
          this.getTimeout.bind(this),
          route.bypassLimits?.bind(route),
          route,
          (req) => this.rejectFreshIfWithdrawn(route, req),
        )
      : this.wrapWithAfterHook(wrapped, route);

    route.handler = async (req: Request, res: Response) => {
      if (!isConnected(res)) {
        this.log.warn(`HTTP Request has closed prior to running`);
        return ROUTE_DID_NOT_RUN;
      }
      return this.admitRoutedRequest(route, req, () => handler(req, res));
    };

    route.path = Array.isArray(route.path) ? route.path : [route.path];
    this.compilePathMatchers(route);
    const registeredPaths = this.httpRoutes.map((r) => r.path).flat();
    const duplicatePaths = registeredPaths.filter((path) =>
      route.path.includes(path),
    );

    if (duplicatePaths.length) {
      this.log.warn(`Found duplicate routes: ${duplicatePaths.join(', ')}`);
    }
    this.httpRoutes.push(route);

    return route;
  }

  public registerWebSocketRoute(
    route: WebSocketRoute | BrowserWebsocketRoute,
  ): WebSocketRoute | BrowserWebsocketRoute {
    this.log.trace(`Registering WebSocket "${route.path}"`);

    const bound = route.handler.bind(route);
    const wrapped = this.wrapWebSocketHandler(route, bound);

    // Invariant: exactly one of limiter.limit / wrapWithAfterHook wraps the
    // handler, so hooks.after() fires exactly once per request.
    const handler = route.concurrency
      ? this.limiter.limit(
          wrapped,
          this.onQueueFullWebSocket.bind(this),
          this.onWebsocketTimeout.bind(this),
          this.getTimeout.bind(this),
          route.bypassLimits?.bind(route),
          route,
          (req) => this.rejectFreshIfWithdrawn(route, req),
        )
      : this.wrapWithAfterHook(wrapped, route);

    route.handler = async (
      req: Request,
      socket: stream.Duplex,
      head: Buffer,
    ) => {
      return this.admitRoutedRequest(route, req, () =>
        handler(req, socket, head),
      );
    };
    route.path = Array.isArray(route.path) ? route.path : [route.path];
    this.compilePathMatchers(route);
    const registeredPaths = this.webSocketRoutes.map((r) => r.path).flat();
    const duplicatePaths = registeredPaths.filter((path) =>
      route.path.includes(path),
    );

    if (duplicatePaths.length) {
      this.log.warn(`Found duplicate routes: ${duplicatePaths.join(', ')}`);
    }
    this.webSocketRoutes.push(route);
    return route;
  }

  public getStaticHandler() {
    return this.httpRoutes.find((route) =>
      route.path.includes(HTTPManagementRoutes.static),
    ) as HTTPRoute;
  }

  public async getRouteForHTTPRequest(req: Request) {
    const acceptRanges = parseAcceptHeader(req.headers['accept']);
    const contentType = (req.headers['content-type']
      ?.split(';')[0]
      ?.trim()
      .toLowerCase() || undefined) as contentTypes | undefined;

    return (
      this.httpRoutes.find(
        (r) =>
          this.routeMatches(r, req.parsed.pathname) &&
          r.method === (req.method?.toLocaleLowerCase() as Methods) &&
          r.contentTypes.some((routeContentType) =>
            isContentTypeAcceptable(routeContentType, acceptRanges),
          ) &&
          (r.accepts.includes(contentTypes.any) ||
            (Boolean(contentType) &&
              r.accepts.includes(contentType as contentTypes))),
      ) ||
      (req.method?.toLowerCase() === 'get' ? this.getStaticHandler() : null)
    );
  }

  public async getRouteForWebSocketRequest(req: Request) {
    const { pathname } = req.parsed;

    return this.webSocketRoutes.find((r) => this.routeMatches(r, pathname));
  }

  /**
   * Implement any browserless-core-specific shutdown logic here.
   * Calls the empty-SDK stop method for downstream implementations.
   */
  public async shutdown() {
    this.httpRoutes = [];
    this.webSocketRoutes = [];
    return await this.stop();
  }

  /**
   * Left blank for downstream SDK modules to optionally implement.
   */
  public stop() {}
}
