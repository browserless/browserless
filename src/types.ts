import * as http from 'http';
import * as stream from 'stream';
import {
  APITags,
  BrowserQL,
  Browserless,
  ChromiumCDP,
  ChromiumPlaywright,
  Config,
  ErrorCode,
  FirefoxPlaywright,
  HTTPManagementRoutes,
  HTTPRoutes,
  Logger,
  Methods,
  Metrics,
  Request,
  WebKitPlaywright,
  WebsocketRoutes,
  contentTypes,
} from '@browserless.io/browserless';
import {
  HTTPRequest,
  Page,
  ResponseForRequest,
  ScreenshotOptions,
} from 'puppeteer-core';

export type PathTypes =
  HTTPRoutes | WebsocketRoutes | HTTPManagementRoutes | string;

export interface BeforeRequest {
  head?: Buffer;
  req: http.IncomingMessage;
  res?: http.ServerResponse;
  socket?: stream.Duplex;
}

export interface AfterResponse {
  req: Request;
  start: number;
  status: 'successful' | 'error' | 'timedout';
  error?: Error;
  /**
   * The route that handled the request, when one matched — so `after()`
   * consumers can identify which route ran without re-matching the request
   * against the router. Omitted when no route ran (e.g. an unmatched 404).
   */
  route?: Route;
}

export interface BrowserHook {
  browser: BrowserInstance;
  req: Request;
}

export interface PageHook {
  meta: URL;
  page: Page;
}

export interface RouteParams {
  config: Config;
  metrics: Metrics;
  schema?: unknown;
}

/**
 * The type of browser required to run this route or handler.
 */
export type BrowserClasses =
  | typeof ChromiumCDP
  | typeof ChromiumPlaywright
  | typeof FirefoxPlaywright
  | typeof WebKitPlaywright;

export type BrowserInstance =
  ChromiumCDP | ChromiumPlaywright | FirefoxPlaywright | WebKitPlaywright;

export interface BrowserJSON {
  Browser: string;
  'Protocol-Version': string;
  'User-Agent': string;
  'V8-Version': string;
  'WebKit-Version': string;
}

/**
 * The default launch options or a function, accepting
 * the request object, that produces the launch options.
 */
type defaultLaunchOptions =
  | CDPLaunchOptions
  | BrowserlessLaunch
  | ((req: Request) => CDPLaunchOptions | BrowserlessLaunch);

export abstract class Route<Req extends Request = Request> {
  constructor(
    protected _browserManager: Browserless['browserManager'],
    protected _config: Browserless['config'],
    protected _fileSystem: Browserless['fileSystem'],
    protected _metrics: Browserless['metrics'],
    protected _monitoring: Browserless['monitoring'],
    protected _staticSDKDir: Browserless['staticSDKDir'],
    protected _limiter: Browserless['limiter'],
    protected _bql?: BrowserQL,
  ) {}

  /**
   * A unique name to identify this route. Used in downstream
   * SDKs to potentially remove or disable.
   */
  abstract name: string;

  /**
   * Whether the route requires an API token. With a configured token, true
   * requires valid credentials before the body is read or schemas validated,
   * and false makes the route public. A function decides per request, after
   * input validation, so it sees validated query parameters and body: false
   * lets that request through without credentials, while true, any other
   * result or an error requires them (401). Valid credentials always pass.
   * See `strictAuthPolicy` for a stricter contract. STRICT_TOKEN_USE overrides
   * this on non-exempt routes. Without a token, policies stay inert.
   */
  auth: boolean | ((req: Req) => Promise<boolean>) = true;

  /**
   * Opt-in for a function-valued `auth`: callers always need valid credentials,
   * checked with `Token.isTokenValid` before the body is read or schemas are
   * validated (401), and the function must then resolve to exactly true.
   * False, other results and errors return 403 without counting toward
   * unauthorized metrics.
   */
  strictAuthPolicy?: boolean;

  /**
   * The schematic of the submitted BODY (typically)
   * an object when the route is json-based. This is generated
   * automatically if your route defines a BodySchema type.
   */
  bodySchema?: unknown;

  /**
   * The query parameters accepted by the route, defined in
   * an object format. This is auto-generated for you if your
   * route defines and exports a QuerySchema type.
   */
  querySchema?: unknown;

  /**
   * The structure of the routes response when successful. This
   * is auto-generated for you if your route defines a ResponseSchema
   * type and exports it in your route.
   */
  responseSchema?: unknown;

  /**
   * Whether the route should be bound by the global
   * concurrency limit defined in your configuration.
   */
  concurrency: boolean = true;

  /**
   * Optional per-request predicate. When it returns true, the limiter skips
   * both the CPU/memory health-check rejection and the queue-capacity
   * rejection for this request. Timeouts, metrics, and after-hooks still
   * apply. Useful for lightweight requests (e.g. reconnects to an in-flight
   * browser) that should not be turned away by host load or admission caps.
   */
  bypassLimits?: (req: Req) => boolean;

  /**
   * Optional per-request predicate: whether this request attaches to an
   * already-running browser instead of launching one. Used only to schedule
   * work while the worker is withdrawn: fresh launches are refused at entry
   * and dropped from the queue, while existing-browser requests keep the
   * normal path. It grants nothing; the target is still resolved, and any
   * launch still gated, when the request runs. It can run at entry, during
   * limiter admission and in the withdrawal sweep, so keep it synchronous,
   * side-effect free and non-throwing.
   *
   * When defined, its result (true or false) is what the default
   * `BrowserManager.isExistingBrowserRequest` returns for this route; when
   * undefined, as on the built-in routes, the request path is classified as
   * before. Subclasses inherit it, so redeclare it when a subclass changes
   * what its paths target.
   */
  targetsExistingBrowser?: (req: Req) => boolean;

  /**
   * Description of the route and what it does. This description
   * is then used in the embedded documentation site.
   */
  description?: string;

  /**
   * Helper function to load the browser-manager instance. Defined
   * and injected by browserless after initialization.
   * @returns BrowserManager
   */
  browserManager = () => this._browserManager;

  /** Resolve the shared BrowserQL service only when a handler needs it. */
  bql = () => (this._bql ??= new BrowserQL());

  /**
   * Helper function that loads the config module. Defined and injected by
   * browserless after initialization.
   * @returns Config
   */
  config = () => this._config;

  /**
   * Helper function that loads the file-system module
   * for interacting with file-systems. Defined and injected by
   * browserless after initialization.
   * @returns FileSystem
   */
  fileSystem = () => this._fileSystem;

  /**
   * Helper function that loads the metrics module for
   * collecting and aggregating statistics. Defined and injected by
   * browserless after initialization.
   * @returns Metrics
   */
  metrics = () => this._metrics;

  /**
   * Helper function that loads the monitoring module useful
   * for monitoring system health. Defined and injected by
   * browserless after initialization.
   * @returns Monitor
   */
  monitoring = () => this._monitoring;

  /**
   * When running in an SDK environment, this returns the fully-qualified
   * directory of that static directory. When "null" then no SDK directory
   * has been set.
   * @returns {string | null} The full path location of the SDK's static directory
   */
  staticSDKDir = () => this._staticSDKDir;

  /**
   * Helper function that loads the limiter module into the router's
   * handler scope.
   * @returns Limiter
   */
  limiter = () => this._limiter;

  /**
   * The HTTP path that this route handles, eg '/my-route' OR an
   * array of paths that this route can handle.
   */
  abstract path: PathTypes | Array<PathTypes>;

  /**
   * Optional per-route error codes beyond the defaults (400, 401, 404, 408, 429, 500).
   * Merged with the global error codes in the OpenAPI documentation.
   */
  errorCodes?: Record<number, ErrorCode>;

  /**
   * The tag(s) for the route to categorize it in the
   * documentation portal
   */
  abstract tags: APITags[];
}

/**
 * A primitive HTTP-based route that doesn't require a
 * browser in order to fulfill requests. Used by downstream HTTPRoute
 * and WebSocketRoute
 */
abstract class BasicHTTPRoute<
  Req extends Request = Request,
> extends Route<Req> {
  /**
   * The allowed Content-Types that this route can read and handle.
   * If a request comes in with a Content-Type of 'application/json', then
   * this accepts would need to include ["application/json"] in order to not 404
   */
  abstract accepts: Array<contentTypes>;

  /**
   * The Content-Types that this route will respond with, and must match the Accepts
   * Header from a client if present. If a request comes in with an Accepts of "application/json"
   * then the contentTypes here would need to include ["application/json"] in order to not 404.
   */
  abstract contentTypes: Array<contentTypes>;

  /**
   * The allowed methods ("GET", "POST", etc) this route can utilize and match against.
   */
  abstract method: Methods;

  /**
   * A function that can run before the requests is parsed and any query or body validation is run.
   * Useful if you need to alter something about the request to conform it or otherwise. This
   * hook is ran after any "global" hooks have run.
   */
  before?: (req: Req, res: http.ServerResponse) => Promise<boolean>;
}

/**
 * A HTTP-based route, with a handler, that can fulfill requests without
 * a browser required.
 */
export abstract class HTTPRoute<
  Req extends Request = Request,
  Log extends Logger = Logger,
> extends BasicHTTPRoute<Req> {
  /**
   * Handles an inbound HTTP request, and supplies the Request and Response objects from node's HTTP request event
   */
  abstract handler(
    req: Req,
    res: http.ServerResponse,
    logger: Log,
  ): Promise<unknown>;
}

/**
 * A HTTP-based route, with a handler, that can fulfill requests but
 * requires a browser in order to do so. Handler will then be called
 * with a 3rd argument of the browser class specified.
 */
export abstract class BrowserHTTPRoute<
  Browser extends BrowserInstance = BrowserInstance,
  Req extends Request = Request,
  Log extends Logger = Logger,
> extends BasicHTTPRoute<Req> {
  defaultLaunchOptions?: defaultLaunchOptions;

  abstract browser: BrowserClasses;

  /**
   * Handles an inbound HTTP request with a 3rd param of the predefined
   * browser used for the route -- only Chrome CDP is support currently.
   *
   * All handler argument types default to the built-in types, but downstream
   * SDK projects can supply their own (a subclass or a wider type) via the
   * `Browser`, `Req`, and `Log` type parameters to get accurate typing inside
   * their handler without casting.
   */
  abstract handler(
    req: Req,
    res: http.ServerResponse,
    logger: Log,
    browser: Browser,
  ): Promise<unknown>;

  /**
   * An optional function to automatically set up or handle new page
   * creation. Useful for injecting behaviors or other functionality.
   */
  onNewPage?: (url: URL, page: Page) => Promise<void>;
}

/**
 * A WebSocket-based route, with a handler, that can fulfill requests
 * that do not require a browser in order to operate.
 */
export abstract class WebSocketRoute<
  Req extends Request = Request,
  Log extends Logger = Logger,
> extends Route<Req> {
  browser = null;

  /**
   * Handles an inbound Websocket request, and handles the connection
   */
  abstract handler(
    req: Req,
    socket: stream.Duplex,
    head: Buffer,
    logger: Log,
  ): Promise<unknown>;

  /**
   * Handles an inbound HTTP request, and supplies the Request and Response objects from node's HTTP request event
   */
  before?: (req: Req, socket: stream.Duplex, head: Buffer) => Promise<boolean>;
}

/**
 * A WebSocket-based route, with a handler, that can fulfill requests
 * that need a browser. Handler is called with an additional argument of
 * browser (the browser class required to run the route).
 */
export abstract class BrowserWebsocketRoute<
  Browser extends BrowserInstance = BrowserInstance,
  Req extends Request = Request,
  Log extends Logger = Logger,
> extends Route<Req> {
  abstract browser: BrowserClasses;

  defaultLaunchOptions?: defaultLaunchOptions;

  /**
   * Handles an inbound Websocket request, and handles the connection
   * with the prior set browser being injected.
   *
   * All handler argument types default to the built-in types, but downstream
   * SDK projects can supply their own (a subclass or a wider type) via the
   * `Browser`, `Req`, and `Log` type parameters to get accurate typing inside
   * their handler without casting.
   */
  abstract handler(
    req: Req,
    socket: stream.Duplex,
    head: Buffer,
    logger: Log,
    browser: Browser,
  ): Promise<unknown>;

  /**
   * An optional function to automatically set up or handle new page
   * creation. Useful for injecting behaviors or other functionality.
   */
  onNewPage?: (url: URL, page: Page) => Promise<void>;

  /**
   * Handles an inbound HTTP request, and supplies the Request and Response objects from node's HTTP request event
   */
  before?: (req: Req, socket: stream.Duplex, head: Buffer) => Promise<boolean>;
}

interface BrowserlessLaunch {
  stealth?: boolean;
}

export interface CDPLaunchOptions extends BrowserlessLaunch {
  args?: string[];
  defaultViewport?: {
    deviceScaleFactor?: number;
    hasTouch?: boolean;
    height: number;
    isLandscape?: boolean;
    isMobile?: boolean;
    width: number;
  };
  devtools?: boolean;
  dumpio?: boolean;
  headless?: boolean | 'shell';
  ignoreDefaultArgs?: boolean | string[];
  /** @deprecated use acceptInsecureCerts field instead */
  ignoreHTTPSErrors?: boolean;
  acceptInsecureCerts?: boolean;
  slowMo?: number;
  stealth?: boolean;
  timeout?: number;
  userDataDir?: string;
  waitForInitialPage?: boolean;
  // `launch` is a passthrough to puppeteer.launch(): the parsed object is
  // spread straight to the launcher, which ignores keys it doesn't recognize.
  // Forward launcher options outside this documented subset rather than
  // rejecting the connection.
  [key: string]: unknown;
}

export interface BrowserLauncherOptions {
  options: BrowserServerOptions;
  pwVersion?: string;
  req?: Request;
  stealth?: boolean;
}

export interface BrowserServerOptions {
  args?: string[];
  chromiumSandbox?: boolean;
  devtools?: boolean;
  downloadsPath?: string;
  /**
   * Environment for the browser process. Honored by both puppeteer.launch and
   * playwright.launchServer. Set server-side to give the session its own TMPDIR
   * (see generateScratchDir); a caller-supplied value is merged under it, since
   * a session must not be able to point its scratch back at the shared temp dir.
   *
   * That merge happens on the object handed to `launch` only. It is kept off
   * the session's stored `launchOptions`, which /sessions serves verbatim.
   */
  env?: Record<string, string | undefined>;
  headless?: boolean;
  ignoreDefaultArgs?: boolean | string[];
  proxy?: {
    bypass?: string;
    password?: string;
    server: string;
    username?: string;
  };
  timeout?: number;
  tracesDir?: string;
  // `launch` is a passthrough to playwright.launchServer(): the parsed object
  // is spread straight to the launcher, which ignores keys it doesn't
  // recognize. Forward launcher options outside this documented subset rather
  // than rejecting the connection.
  [key: string]: unknown;
}

export interface BrowserlessSession {
  id: string;
  initialConnectURL: string;
  isTempDataDir: boolean;
  launchOptions: CDPLaunchOptions | BrowserServerOptions;
  numbConnected: number;
  resolver(val: unknown): void;
  routePath: string | string[];
  /**
   * This session's TMPDIR, removed on close. Unlike userDataDir it is always
   * browserless-owned, so it is reclaimed whether or not the caller supplied
   * their own data dir.
   */
  scratchDir: string | null;
  startedOn: number;
  trackingId?: string;
  ttl: number;
  userDataDir: string | null;
}

export interface BrowserlessSessionJSON {
  browser: string;
  browserId: string;
  cpu: number | null;
  id: string | null;
  initialConnectURL: string;
  killURL: string | null;
  launchOptions: CDPLaunchOptions | BrowserServerOptions;
  memoryBytes: number | null;
  numbConnected: number;
  routePath: string | string[];
  startedOn: number;
  timeAliveMs: number;
  trackingId?: string;
  userDataDir: string | null;
}

export interface BrowserlessSessionFullJSON extends BrowserlessSessionJSON {
  pages: {
    title: string;
    url: string;
  }[];
}

export type ContextValue =
  | string
  | number
  | boolean
  | null
  | ContextValue[]
  | { [key: string]: ContextValue };

export type UnwrapPromise<T> = T extends Promise<infer U> ? U : T;

export type WaitForFunctionOptions = {
  /**
   * The function, or statement, to be evaluated in browser context
   */
  fn: string;

  /**
   * An interval at which the pageFunction is executed, defaults to raf.
   * If polling is a number, then it is treated as an interval in milliseconds
   * at which the function would be executed. If polling is a string,
   * then it can be one of the following values: "raf" or "mutation"
   */
  polling?: string | number;

  /**
   * Maximum time to wait for in milliseconds. Defaults to 30000 (30 seconds).
   * Pass 0 to disable timeout.
   */
  timeout?: number;
};

export type WaitForSelectorOptions = {
  hidden?: boolean;
  selector: string;
  timeout?: number;
  visible?: boolean;
};

export type WaitForEventOptions = {
  event: string;
  timeout?: number;
};
export interface ScreenshotSizeOptions {
  height?: number;
  scale?: number;
  width?: number;
}

export interface ScrapeElementSelector {
  selector: string;
  timeout?: number;
}

export interface ScrapeDebugOptions {
  console?: boolean;
  cookies?: boolean;
  html?: boolean;
  network?: boolean;
  screenshot?: boolean;
}

export interface OutBoundRequest {
  headers: unknown;
  method: string;
  url: string;
}

export interface InBoundRequest {
  headers: unknown;
  status: number;
  url: string;
}

export const debugScreenshotOpts: ScreenshotOptions = {
  encoding: 'base64',
  fullPage: true,
  quality: 20,
  type: 'jpeg',
};

/**
 * When bestAttempt is set to true, browserless attempt to proceed
 * when "awaited" events fail or timeout. This includes things like
 * goto, waitForSelector, and more.
 */
export type bestAttempt = boolean;

/**
 * Whether or not to allow JavaScript to run on the page.
 */
export type setJavaScriptEnabled = boolean;

/**
 * A regex of up to 200 characters used to reject matching request URLs.
 */
export type rejectRequestPattern = string;
export type rejectResourceTypes = ReturnType<HTTPRequest['resourceType']>;

/**
 * A URL pattern and the response to use for matching requests.
 */
export type requestInterceptors = {
  /**
   * A regex of up to 200 characters matched against the request URL.
   */
  pattern: string;
  response: Partial<Omit<ResponseForRequest, 'body'>> & {
    /**
     * A string representation of the body to return. Can be a base64-encoded
     * string but please omit any leading content-type data (eg "data:image/png;base64,").
     */
    body?: string;
  };
};

export interface IResourceLoad {
  cpu: number | null;
  memory: number | null;
}

export interface IBrowserlessPressure {
  cpu: number | null;
  date: number;
  isAvailable: boolean;
  maxConcurrent: number;
  maxQueued: number;
  memory: number | null;
  message: string;
  queued: number;
  reason: string;
  recentlyRejected: number;
  running: number;
}

export interface IBrowserlessMetricTotals {
  error: number;
  estimatedMonthlyUnits: number;
  maxConcurrent: number;
  maxTime: number;
  meanTime: number;
  minTime: number;
  minutesOfMetricsAvailable: number;
  queued: number;
  rejected: number;
  sessionTimes: number[];
  successful: number;
  timedout: number;
  totalTime: number;
  unhealthy: number;
  units: number;
}

export interface IBrowserlessStats {
  cpu: number | null;
  date: number;
  error: number;
  maxConcurrent: number;
  maxTime: number;
  meanTime: number;
  memory: number | null;
  minTime: number;
  queued: number;
  rejected: number;
  sessionTimes: number[];
  successful: number;
  timedout: number;
  totalTime: number;
  unauthorized: number;
  unhealthy: number;
  units: number;
}

export interface CDPJSONPayload {
  /**
   * The description of the target. Generally the page's title.
   */
  description: string;

  /**
   * The fully-qualified URL of the Devtools inspector app.
   */
  devtoolsFrontendUrl: string;

  /**
   * A Unique Id for the underlying target.
   */
  id: string;

  /**
   * The title of the target. For pages this is the page's title.
   */
  title: string;

  /**
   * The type of target, generally "page" or "background_page".
   */
  type: string;

  /**
   * The current URL the target is consuming or visiting.
   */
  url: string;

  /**
   * The target or page's WebSocket Debugger URL. Primarily used for legacy
   * libraries to connect and inspect or remote automate this target.
   */
  webSocketDebuggerUrl: string;
}

export const BrowserlessChromeRoutes = {
  ChromeBQLPostRoute: 'ChromeBQLPostRoute',
  ChromeBQLWebsocketRoute: 'ChromeBQLWebsocketRoute',
  ChromeBrowserWebSocketRoute: 'ChromeBrowserWebSocketRoute',
  ChromeCDPWebSocketRoute: 'ChromeCDPWebSocketRoute',
  ChromeContentPostRoute: 'ChromeContentPostRoute',
  ChromeDownloadPostRoute: 'ChromeDownloadPostRoute',
  ChromeFunctionConnectWebSocketRoute: 'ChromeFunctionConnectWebSocketRoute',
  ChromeFunctionPostRoute: 'ChromeFunctionPostRoute',
  ChromeJSONListGetRoute: 'ChromeJSONListGetRoute',
  ChromeJSONNewPutRoute: 'ChromeJSONNewPutRoute',
  ChromeJSONProtocolGetRoute: 'ChromeJSONProtocolGetRoute',
  ChromeJSONVersionGetRoute: 'ChromeJSONVersionGetRoute',
  ChromePDFPostRoute: 'ChromePDFPostRoute',
  ChromePageWebSocketRoute: 'ChromePageWebSocketRoute',
  ChromePerformancePostRoute: 'ChromePerformancePostRoute',
  ChromePlaywrightWebSocketRoute: 'ChromePlaywrightWebSocketRoute',
  ChromeScrapePostRoute: 'ChromeScrapePostRoute',
  ChromeScreenshotPostRoute: 'ChromeScreenshotPostRoute',
};

export const BrowserlessEdgeRoutes = {
  EdgeBQLPostRoute: 'EdgeBQLPostRoute',
  EdgeBQLWebsocketRoute: 'EdgeBQLWebsocketRoute',
  EdgeBrowserWebSocketRoute: 'EdgeBrowserWebSocketRoute',
  EdgeCDPWebSocketRoute: 'EdgeCDPWebSocketRoute',
  EdgeContentPostRoute: 'EdgeContentPostRoute',
  EdgeDownloadPostRoute: 'EdgeDownloadPostRoute',
  EdgeFunctionConnectWebSocketRoute: 'EdgeFunctionConnectWebSocketRoute',
  EdgeFunctionPostRoute: 'EdgeFunctionPostRoute',
  EdgeJSONListGetRoute: 'EdgeJSONListGetRoute',
  EdgeJSONNewPutRoute: 'EdgeJSONNewPutRoute',
  EdgeJSONProtocolGetRoute: 'EdgeJSONProtocolGetRoute',
  EdgeJSONVersionGetRoute: 'EdgeJSONVersionGetRoute',
  EdgePDFPostRoute: 'EdgePDFPostRoute',
  EdgePageWebSocketRoute: 'EdgePageWebSocketRoute',
  EdgePerformancePostRoute: 'EdgePerformancePostRoute',
  EdgePlaywrightWebSocketRoute: 'EdgePlaywrightWebSocketRoute',
  EdgeScrapePostRoute: 'EdgeScrapePostRoute',
  EdgeScreenshotPostRoute: 'EdgeScreenshotPostRoute',
};

export const BrowserlessChromiumRoutes = {
  ChromiumAgentCapabilitiesGetRoute: 'ChromiumAgentCapabilitiesGetRoute',
  ChromiumAgentWebsocketRoute: 'ChromiumAgentWebsocketRoute',
  ChromiumBQLPostRoute: 'ChromiumBQLPostRoute',
  ChromiumBQLWebsocketRoute: 'ChromiumBQLWebsocketRoute',
  ChromiumBrowserWebSocketRoute: 'ChromiumBrowserWebSocketRoute',
  ChromiumCDPWebSocketRoute: 'ChromiumCDPWebSocketRoute',
  ChromiumContentPostRoute: 'ChromiumContentPostRoute',
  ChromiumDownloadPostRoute: 'ChromiumDownloadPostRoute',
  ChromiumFunctionConnectWebSocketRoute:
    'ChromiumFunctionConnectWebSocketRoute',
  ChromiumFunctionPostRoute: 'ChromiumFunctionPostRoute',
  ChromiumJSONListGetRoute: 'ChromiumJSONListGetRoute',
  ChromiumJSONNewPutRoute: 'ChromiumJSONNewPutRoute',
  ChromiumJSONProtocolGetRoute: 'ChromiumJSONProtocolGetRoute',
  ChromiumJSONVersionGetRoute: 'ChromiumJSONVersionGetRoute',
  ChromiumPDFPostRoute: 'ChromiumPDFPostRoute',
  ChromiumPageWebSocketRoute: 'ChromiumPageWebSocketRoute',
  ChromiumPerformancePostRoute: 'ChromiumPerformancePostRoute',
  ChromiumPlaywrightWebSocketRoute: 'ChromiumPlaywrightWebSocketRoute',
  ChromiumScrapePostRoute: 'ChromiumScrapePostRoute',
  ChromiumScreenshotPostRoute: 'ChromiumScreenshotPostRoute',
};

export const BrowserlessFirefoxRoutes = {
  FirefoxPlaywrightWebSocketRoute: 'FirefoxPlaywrightWebSocketRoute',
};

export const BrowserlessWebKitRoutes = {
  WebKitPlaywrightWebSocketRoute: 'WebKitPlaywrightWebSocketRoute',
};

export const BrowserlessManagementRoutes = {
  ActiveGetRoute: 'ActiveGetRoute',
  BrowserLiveDeleteRoute: 'BrowserLiveDeleteRoute',
  BrowserLiveGetRoute: 'BrowserLiveGetRoute',
  BrowserLivePostRoute: 'BrowserLivePostRoute',
  BrowserPagesGetRoute: 'BrowserPagesGetRoute',
  ConfigGetRoute: 'ConfigGetRoute',
  KillGetRoute: 'KillGetRoute',
  LiveViewerGetRoute: 'LiveViewerGetRoute',
  LiveViewerWebSocketRoute: 'LiveViewerWebSocketRoute',
  MetaGetRoute: 'MetaGetRoute',
  MetricsGetRoute: 'MetricsGetRoute',
  MetricsTotalGetRoute: 'MetricsTotalGetRoute',
  PressureGetRoute: 'PressureGetRoute',
  SessionsGetRoute: 'SessionsGetRoute',
  StaticGetRoute: 'StaticGetRoute',
};

export const BrowserlessRoutes = {
  ...BrowserlessChromeRoutes,
  ...BrowserlessChromiumRoutes,
  ...BrowserlessEdgeRoutes,
  ...BrowserlessFirefoxRoutes,
  ...BrowserlessWebKitRoutes,
  ...BrowserlessManagementRoutes,
};
