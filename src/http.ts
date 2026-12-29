import {
  BrowserServerOptions,
  CDPLaunchOptions,
} from '@browserless.io/browserless';

import http from 'http';

export interface ErrorCode {
  readonly code: number;
  readonly description: string;
  readonly message: string;
}

export const errorCodes = {
  400: {
    code: 400,
    description: `The request contains errors or didn't properly encode content.`,
    message: 'HTTP/1.1 400 Bad Request',
  },
  401: {
    code: 401,
    description: `The request is missing, or contains bad, authorization credentials.`,
    message: 'HTTP/1.1 401 Unauthorized',
  },
  403: {
    code: 403,
    description: `The request targets a destination that is not allowed.`,
    message: 'HTTP/1.1 403 Forbidden',
  },
  404: {
    code: 404,
    description: `Resource couldn't be found.`,
    message: 'HTTP/1.1 404 Not Found',
  },
  408: {
    code: 408,
    description: `The request took has taken too long to process.`,
    message: 'HTTP/1.1 408 Request Timeout',
  },
  429: {
    code: 429,
    description: `Too many requests are currently being processed.`,
    message: 'HTTP/1.1 429 Too Many Requests',
  },
  500: {
    code: 500,
    description: `An internal error occurred when handling the request.`,
    message: 'HTTP/1.1 500 Internal Server Error',
  },
  503: {
    code: 503,
    description: `Service is unavailable.`,
    message: 'HTTP/1.1 503 Service Unavailable',
  },
} as const satisfies Record<number, ErrorCode>;

export const okCodes = {
  200: {
    code: 200,
    description: `The request ran successfully and returned an OK response.`,
    message: 'HTTP/1.1 200 OK',
  },
  204: {
    code: 204,
    description: `The request ran successfully, but no response was necessary.`,
    message: 'HTTP/1.1 204 No Content',
  },
} as const satisfies Record<number, ErrorCode>;

export const codes = {
  ...errorCodes,
  ...okCodes,
} as const satisfies Record<number, ErrorCode>;

export enum contentTypes {
  any = '*/*',
  html = 'text/html',
  javascript = 'application/javascript',
  jpeg = 'image/jpeg',
  json = 'application/json',
  pdf = 'application/pdf',
  png = 'image/png',
  text = 'text/plain',
  zip = 'application/zip',
}

export enum encodings {
  utf8 = 'UTF-8',
}

export enum Methods {
  delete = 'delete',
  get = 'get',
  post = 'post',
  put = 'put',
}

export enum WebsocketRoutes {
  '/' = '?(/)',
  browser = '/devtools/browser/*',
  chrome = '/chrome?(/)',
  chromeBQL = '/chrome/bql?(/)',
  chromePlaywright = '/chrome/playwright?(/)',
  chromium = '/chromium?(/)',
  chromiumAgent = '/chromium/agent?(/)',
  chromiumBQL = '/chromium/bql?(/)',
  chromiumPlaywright = '/chromium/playwright?(/)',
  edge = '/edge?(/)',
  edgeBQL = '/edge/bql?(/)',
  edgePlaywright = '/edge/playwright?(/)',
  firefoxPlaywright = '/firefox/playwright?(/)',
  functionClientConnect = '/function/connect/*',
  liveViewer = '/live/*',
  page = '/devtools/page/*',
  playwrightChrome = '/playwright/chrome?(/)',
  playwrightChromium = '/playwright/chromium?(/)',
  playwrightFirefox = '/playwright/firefox?(/)',
  playwrightWebkit = '/playwright/webkit?(/)',
  webkitPlaywright = '/webkit/playwright?(/)',
}

export enum HTTPRoutes {
  chromeBQL = '/chrome/bql?(/)',
  chromeContent = '/chrome/content?(/)',
  chromeDownload = '/chrome/download?(/)',
  chromeFunction = '/chrome/function?(/)',
  chromePdf = '/chrome/pdf?(/)',
  chromePerformance = '/chrome/performance?(/)',
  chromeScrape = '/chrome/scrape?(/)',
  chromeScreenshot = '/chrome/screenshot?(/)',
  edgeBQL = '/edge/bql?(/)',
  edgeContent = '/edge/content?(/)',
  edgeDownload = '/edge/download?(/)',
  edgeFunction = '/edge/function?(/)',
  edgePdf = '/edge/pdf?(/)',
  edgePerformance = '/edge/performance?(/)',
  edgeScrape = '/edge/scrape?(/)',
  edgeScreenshot = '/edge/screenshot?(/)',
  chromiumBQL = '/chromium/bql?(/)',
  chromiumContent = '/chromium/content?(/)',
  chromiumDownload = '/chromium/download?(/)',
  chromiumFunction = '/chromium/function?(/)',
  chromiumPdf = '/chromium/pdf?(/)',
  chromiumPerformance = '/chromium/performance?(/)',
  chromiumScrape = '/chromium/scrape?(/)',
  chromiumScreenshot = '/chromium/screenshot?(/)',
  content = '/content?(/)',
  download = '/download?(/)',
  function = '/function?(/)',
  jsonList = '/json/list?(/)',
  jsonNew = '/json/new?(/)',
  jsonProtocol = '/json/protocol?(/)',
  jsonVersion = '/json/version?(/)',
  pdf = '/pdf?(/)',
  performance = '/performance?(/)',
  scrape = '/scrape?(/)',
  screenshot = '/screenshot?(/)',
}

export enum HTTPManagementRoutes {
  active = '/active?(/)',
  browserLive = '/browser/*/live',
  browserLiveId = '/browser/*/live/*',
  browserPages = '/browser/*/pages',
  config = '/config?(/)',
  kill = '/kill/+([0-9a-zA-Z-_])?(/)',
  liveViewer = '/live?(/)',
  meta = '/meta?(/)',
  metrics = '/metrics?(/)',
  metricsTotal = '/metrics/total?(/)',
  pressure = '/pressure?(/)',
  sessions = '/sessions?(/)',
  static = '/',
}

export enum APITags {
  BQL = 'BrowserQL APIs',
  browserAPI = 'Browser REST APIs',
  browserWS = 'Browser WebSocket APIs',
  management = 'Management REST APIs',
}

export interface Request extends http.IncomingMessage {
  body: unknown;
  parsed: URL;
  queryParams: Record<string, unknown>;
  // The `?token=` value as supplied in the query string, before
  // moveTokenToHeader() strips it. A header the client already sent takes
  // precedence over it there, so this keeps it for redirects and the debugger.
  queryToken?: string;
  // The TOKEN_HEADER name when it isn't Authorization, so getTokenFromRequest()
  // reads the token from the same header moveTokenToHeader() writes it to.
  tokenHeader?: string;
}

export type Response = http.ServerResponse;

export interface SystemQueryParameters {
  /**
   * Whether or nor to load ad-blocking extensions for the session.
   * This currently uses uBlock-Lite and may cause certain sites
   * to not load properly.
   */
  blockAds?: boolean;

  /** Ruleset IDs to load when `blockAds` is enabled, as CSV or JSON-array text. */
  blockAdsInclude?: string;

  /**
   * Launch options, which can be either an object
   * of puppeteer.launch options or playwright.launchServer
   * options, depending on the API. Must be either JSON
   * object, or a base64-encoded JSON object.
   */
  launch?: CDPLaunchOptions | BrowserServerOptions | string;

  /**
   * Override the system-level timeout for this request.
   * Accepts a value in milliseconds.
   */
  timeout?: number;

  /**
   * The authorization token
   */
  token?: string;

  /**
   * Custom session identifier
   */
  trackingId?: string;

  /**
   * Name of an authenticated profile to hydrate into the browser at launch.
   * The profile's cookies, localStorage and IndexedDB are injected via CDP
   * before your code runs. No-op in builds without a profile subsystem.
   */
  profile?: string;
}
