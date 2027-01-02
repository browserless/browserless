import * as fs from 'fs/promises';
import {
  BLESS_PAGE_IDENTIFIER,
  ChromeCDP,
  ChromePlaywright,
  ChromiumCDP,
  ChromiumPlaywright,
  Config,
  EdgeCDP,
  EdgePlaywright,
  FirefoxPlaywright,
  Request,
  WaitForEventOptions,
  WaitForFunctionOptions,
  WebKitPlaywright,
  codes,
  contentTypes,
  encodings,
  encryptionAlgo,
  encryptionSep,
} from '@browserless.io/browserless';
import {
  GoToOptions,
  Page,
  PuppeteerLifeCycleEvent,
  SetContentWaitForOptions,
} from 'puppeteer-core';
import { type InspectOptions, formatWithOptions } from 'node:util';
import playwright, { CDPSession } from 'playwright-core';
import { Duplex } from 'stream';
import { ServerResponse } from 'http';
import crypto from 'crypto';
import debug from 'debug';
import { fileURLToPath } from 'url';
import gradient from 'gradient-string';
import { homedir } from 'os';
import micromatch from 'micromatch';
import path from 'path';

const isHTTP = (
  writeable: ServerResponse | Duplex,
): writeable is ServerResponse => {
  return (writeable as ServerResponse).writeHead !== undefined;
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const getAuthHeaderToken = (header: string) => {
  // The auth scheme is case-insensitive (RFC 9110, section 11.1), and the
  // credentials follow it after one or more spaces or tabs.
  const [scheme = '', credentials = ''] = header.trim().split(/\s+/);

  if (scheme.toLowerCase() === 'basic') {
    const token = Buffer.from(credentials, 'base64')
      .toString()
      .replace(':', '');
    return token;
  }

  if (scheme.toLowerCase() === 'bearer') {
    return credentials;
  }

  return null;
};

/**
 * RegEx to match the Playwright version from the innitial request header.
 *
 * @example
 * const userAgent = "Playwright/1.43.1 (x64; windows 10.0) node/20.11";
 * userAgent.match(pwVersionRegex);
 * // ["Playwright/1.43", "1.43"]
 */
export const pwVersionRegex = /Playwright\/(\d+\.\d+)/;
export const buildDir: string = path.join(path.resolve(), 'build');
export const tsExtension = '.d.ts';
export const jsonExtension = '.json';
export const jsExtension = '.js';
export const isWin = process.platform === 'win32';

export const defaultHeadlessScreen = { width: 1920, height: 1080 } as const;

export const makeDefaultScreenInfoArg = (opts: {
  args?: string[];
  headless?: boolean | 'shell';
  ignoreDefaultArgs?: boolean | string[];
}): string | null => {
  const args = opts.args ?? [];
  const headless =
    args.some((arg) => arg.startsWith('--headless')) ||
    (opts.headless !== false && opts.ignoreDefaultArgs !== true);
  if (!headless || args.some((arg) => arg.startsWith('--screen-info'))) {
    return null;
  }

  const windowSize = [...args]
    .reverse()
    .find((arg) => /^--window-size=(\d+),(\d+)$/.test(arg))
    ?.match(/^--window-size=(\d+),(\d+)$/);
  const width = Math.max(
    defaultHeadlessScreen.width,
    Number(windowSize?.[1] ?? 0),
  );
  const height = Math.max(
    defaultHeadlessScreen.height,
    Number(windowSize?.[2] ?? 0),
  );
  return `--screen-info={${width}x${height}}`;
};

export const id = (): string => crypto.randomUUID();

/**
 * Normalizes a full-path by adding the `file://` protocol if needed.
 *
 * @param filepath - The file path to normalize.
 * @returns The normalized file path.
 */
export const normalizeFileProtocol = (filepath: string) => {
  if (isWin) {
    if (filepath.startsWith('file:///')) return filepath;

    return 'file:///' + filepath;
  }

  return filepath;
};

/**
 * Generates a random, Chromium-compliant page ID with "BLESS"
 * prepended. This prepended text signals to other parts of the
 * system that this is a Browserless-created ID so it can be appropriately
 * handled.
 *
 * @returns {string} A random Page ID
 */
export const pageID = (): string => {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const id = Array.from({ length: 32 - BLESS_PAGE_IDENTIFIER.length })
    .map(() => chars[Math.floor(Math.random() * chars.length)])
    .join('');

  return `${BLESS_PAGE_IDENTIFIER}${id}`;
};

// Matches a character itself or its percent-encoded form. An address inside
// another address is encoded once more, which turns "%69" into "%2569".
const encodable = (char: string, hex: string): string =>
  `(?:${char}|%(?:25)*${hex})`;
const slash = encodable('/', '2f');
const liveURLIdPattern = new RegExp(
  // A mistyped address can have other path segments in front of the ID.
  `(${slash}live${slash}(?:[^\\s?&=%"/]{0,64}${slash}){0,4}?|` +
    encodable('[?&]', '(?:3f|26)') +
    encodable('i', '69') +
    encodable('=', '3d') +
    `|Live URL ")${encodable('[0-9a-f]', '(?:3\\d|[46][1-6])')}{32}`,
  'gi',
);

/**
 * Hides live URL IDs in text. Anyone who has the ID can open the link, so it
 * must not reach the logs, percent-encoded or not.
 */
export const redactLiveURLId = (text: string): string =>
  text.replace(liveURLIdPattern, '$1[redacted]');

export const createLogger = (domain: string): debug.Debugger => {
  const logger = debug(`browserless.io:${domain}`);
  // Loggers made with `.extend()` inherit this function.
  logger.log = (...args: unknown[]) =>
    debug.log(
      redactLiveURLId(
        formatWithOptions((debug.inspectOpts ?? {}) as InspectOptions, ...args),
      ),
    );
  return logger;
};

const errorLog = createLogger('error');

export const dedent = (
  strings: string | string[],
  ...values: string[]
): string => {
  const raw = Array.isArray(strings) ? strings : [strings];

  let result = '';

  for (let i = 0; i < raw.length; i++) {
    result += raw[i]
      // join lines when there is a suppressed newline
      .replace(/\\\n[ \t]*/g, '')
      // handle escaped back-ticks
      .replace(/\\`/g, '`');

    if (i < values.length) {
      result += values[i];
    }
  }

  // now strip indentation
  const lines = result.split('\n');
  let mIndent: number | null = null;
  lines.forEach((l) => {
    const m = l.match(/^(\s+)\S+/);
    if (m) {
      const indent = m[1].length;
      if (!mIndent) {
        // this is the first indented line
        mIndent = indent;
      } else {
        mIndent = Math.min(mIndent, indent);
      }
    }
  });

  if (mIndent !== null) {
    const m = mIndent;
    result = lines.map((l) => (l[0] === ' ' ? l.slice(m) : l)).join('\n');
  }

  return (
    result
      // dedent eats leading and trailing whitespace too
      .trim()
      // handle escaped newlines at the end to ensure they don't get stripped too
      .replace(/\\n/g, '\n')
  );
};

export const isConnected = (connection: Duplex | ServerResponse): boolean =>
  isHTTP(connection) ? !!connection.socket?.writable : !!connection.writable;

export const writeResponse = (
  writeable: Duplex | ServerResponse,
  httpCode: keyof typeof codes,
  message: string | Error,
  contentType: contentTypes = contentTypes.text,
): void => {
  if (!isConnected(writeable)) {
    return;
  }

  const isJSON = contentType.includes(contentTypes.json);
  const isError = httpCode >= 400;
  const httpMessage = codes[httpCode];
  let responseContentType = contentType;
  if (isError) {
    responseContentType = isJSON ? contentTypes.json : contentTypes.text;
  }
  const contentTypeHeader = responseContentType
    .toLowerCase()
    .includes('charset=')
    ? responseContentType
    : `${responseContentType}; charset=${encodings.utf8}`;
  const body =
    isJSON && isError
      ? JSON.stringify({
          error: message instanceof Error ? message.message : message,
        })
      : message;

  if (isHTTP(writeable)) {
    const response = writeable;
    if (!response.headersSent) {
      response.writeHead(httpMessage.code, {
        'Content-Type': contentTypeHeader,
      });
      response.end(body + '\n');
    }
    return;
  }

  const httpResponse = [
    httpMessage.message,
    `Content-Type: ${contentTypeHeader}`,
    'Content-Encoding: UTF-8',
    'Accept-Ranges: bytes',
    'Connection: keep-alive',
    '\r\n',
    body,
  ].join('\r\n');

  writeable.write(httpResponse);
  writeable.end();
  return;
};

// Sockets already handed to http-proxy's `.ws()` are WS-framed; plain HTTP
// text written to them corrupts the stream, so timeouts must check this first.
const proxiedSockets = new WeakSet<Duplex>();

export const markSocketAsProxied = (socket: Duplex): void => {
  proxiedSockets.add(socket);
};

export const isSocketProxied = (socket: Duplex): boolean =>
  proxiedSockets.has(socket);

const CLOSE_DRAIN_MS = 500;

/**
 * Sends an unmasked RFC 6455 close frame on an already-upgraded socket, then
 * destroys it. Never throws: a payload that doesn't fit a single frame just
 * tears the socket down.
 */
export const closeProxiedSocket = (
  socket: Duplex,
  code: number,
  reason: string,
): void => {
  if (!isConnected(socket)) {
    return;
  }

  const payload = Buffer.concat([
    Buffer.from([code >> 8, code & 0xff]),
    Buffer.from(reason, 'utf8'),
  ]);
  if (payload.length > 125) {
    socket.destroy();
    return;
  }

  // 0x88 = FIN + close opcode; server frames are never masked.
  const frame = Buffer.concat([Buffer.from([0x88, payload.length]), payload]);
  const finish = () => {
    clearTimeout(timer);
    if (!socket.destroyed) {
      socket.destroy();
    }
  };
  const timer = setTimeout(finish, CLOSE_DRAIN_MS);
  timer.unref?.();
  socket.write(frame, finish);
};

export const jsonResponse = (
  response: ServerResponse,
  httpCode: keyof typeof codes = 200,
  json: unknown = {},
  allowNull = true,
): void => {
  const httpMessage = codes[httpCode];
  const CTTHeader = `${contentTypes.json}; charset=${encodings.utf8}`;

  if (!response.headersSent) {
    response.writeHead(httpMessage.code, { 'Content-Type': CTTHeader });
    response.end(removeNullStringify(json, allowNull));
    return;
  }

  return;
};

export const fetchJson = (
  url: string,
  init?: RequestInit | undefined,
): Promise<unknown> =>
  fetch(url, init).then((res) => {
    if (!res.ok) {
      throw res;
    }
    return res.json();
  });

export const getTokenFromRequest = (req: Request) => {
  if (req.tokenHeader) {
    // TOKEN_HEADER: only that header is read, and it carries the raw token.
    // A ?token= a hook puts back on the URL doesn't override it.
    const header = req.headers[req.tokenHeader];
    return typeof header === 'string' && header ? header : null;
  }
  const authHeader = req.headers.authorization;
  const tokenParam = req.parsed.searchParams.get('token');
  // An empty ?token= carries no credential, so it must not hide the header.
  return tokenParam || getAuthHeaderToken(authHeader || '');
};

// NOTE, if proxying request elsewhere, you must re-stream the body again
export const readRequestBody = async (
  req: Request,
  maxSize: number = 10485760,
): Promise<string> => {
  return new Promise((resolve, reject) => {
    const body: Uint8Array[] = [];
    let hasResolved = false;
    let totalSize = 0;

    const resolveOnce = (results: string) => {
      if (hasResolved) {
        return;
      }
      hasResolved = true;
      resolve(results);
    };

    const rejectOnce = (error: Error) => {
      if (hasResolved) {
        return;
      }
      hasResolved = true;
      reject(error);
    };

    req
      .on('data', (chunk) => {
        totalSize += chunk.length;
        if (totalSize > maxSize) {
          rejectOnce(
            new BadRequest(
              `Request payload size (${totalSize} bytes) exceeds maximum allowed size of ${maxSize} bytes`,
            ),
          );
          return;
        }
        body.push(chunk);
      })
      .on('end', () => {
        const final = Buffer.concat(body).toString();
        resolveOnce(final);
      })
      .on('aborted', () => {
        resolveOnce('');
      })
      .on('error', (error) => {
        rejectOnce(error);
      });
  });
};

export const safeParse = (maybeJson: string): unknown | null => {
  try {
    return JSON.parse(maybeJson);
  } catch {
    return null;
  }
};

const sensitiveBodyFields = [
  'authenticate',
  'authorization',
  'cookies',
  'headers',
  'password',
  'setExtraHTTPHeaders',
  'token',
];

/**
 * Returns a shallow copy of a request body safe for logging: fields that can
 * carry credentials (cookies, auth headers, passwords) are replaced with a
 * `[redacted]` marker.
 */
export const redactSensitiveBodyFields = (body: unknown): unknown => {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return body;
  }
  return Object.fromEntries(
    Object.entries(body).map(([key, value]) => [
      key,
      sensitiveBodyFields.includes(key) && value !== undefined
        ? '[redacted]'
        : value,
    ]),
  );
};

export const removeNullStringify = (
  json: unknown,
  allowNull = true,
): string => {
  return JSON.stringify(
    json,
    (_key, value) => {
      if (allowNull) return value;
      if (value !== null) return value;
    },
    '  ',
  );
};

export const jsonOrString = (maybeJson: string): unknown | string =>
  safeParse(maybeJson) ?? maybeJson;

export const generateDataDir = async (
  sessionId: string = id(),
  config: Config,
): Promise<string> => {
  const baseDirectory = await config.getDataDir();
  const dataDirPath = path.join(
    baseDirectory,
    `browserless-data-dir-${sessionId}`,
  );

  if (await exists(dataDirPath)) {
    debug(`Data directory already exists, not creating "${dataDirPath}"`);
    return dataDirPath;
  }

  debug(`Generating user-data-dir at ${dataDirPath}`);

  await fs.mkdir(dataDirPath, { recursive: true }).catch((err) => {
    throw new ServerError(
      `Error creating data-directory "${dataDirPath}": ${err}`,
    );
  });

  return dataDirPath;
};

/**
 * Create this session's scratch directory, to be handed to the browser as
 * TMPDIR. Fails the session launch when it cannot be created: falling back to
 * the inherited shared temp dir would restore the disk leak this isolation is
 * intended to prevent.
 *
 * The directory name is a short slice of the session id, NOT the whole thing.
 * Chrome's process singleton puts a unix socket beneath TMPDIR and appends ~45
 * bytes of its own ("/org.chromium.Chromium.XXXXXX/SingletonSocket"); a full
 * 36-char uuid here pushes the total past sun_path's 108-byte cap and Chrome
 * exits at startup with "Socket path too long". 48 bits is ample against
 * collision between concurrent sessions, which is all this must be unique
 * across.
 */
export const generateScratchDir = async (
  sessionId: string = id(),
  config: Config,
): Promise<string> => {
  const scratchDirPath = path.join(
    config.getScratchDir(),
    sessionId.replace(/-/g, '').slice(0, 12),
  );

  await fs.mkdir(scratchDirPath, { recursive: true }).catch((err) => {
    throw new ServerError(
      `Error creating scratch directory "${scratchDirPath}": ${err}`,
    );
  });

  return scratchDirPath;
};

export const readBody = async (
  req: Request,
  maxSize: number = 10485760,
): Promise<ReturnType<typeof safeParse>> => {
  if (
    typeof req.body === 'string' &&
    (isBase64Encoded(req.body) || req.body.startsWith('{'))
  ) {
    return safeParse(convertIfBase64(req.body));
  }
  const body = await readRequestBody(req, maxSize);

  return req.headers['content-type']?.includes(contentTypes.json)
    ? safeParse(body)
    : body;
};

/**
 * Lists the path of Chromes (stable) install since
 * no library or utility out there does it including playwright.
 */
export const chromeExecutablePath = () => {
  if (process.platform === 'win32') {
    // Windows always includes the ProgramFiles variable in the environment
    return `${process.env['ProgramFiles']}\\Google\\Chrome\\Application\\chrome.exe`;
  }

  if (process.platform === 'darwin') {
    return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  }

  return '/usr/bin/google-chrome-stable';
};

export const edgeExecutablePath = () => {
  if (process.platform === 'win32') {
    // Windows always includes the ProgramFiles variable in the environment
    return `${process.env['ProgramFiles(x86)']}\\Microsoft\\Edge\\Application\\msedge.exe`;
  }

  if (process.platform === 'darwin') {
    return '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
  }

  return '/usr/bin/microsoft-edge-stable';
};

export const getRouteFiles = async (config: Config): Promise<string[][]> => {
  const routes = config.getRoutes();
  const foundRoutes: string[] = await fs
    .readdir(routes)
    .then((dirs) =>
      dirs.flatMap((d) => [
        path.join(routes, d, 'ws'),
        path.join(routes, d, 'http'),
      ]),
    )
    .catch(() => []);

  const [httpRouteFolders, wsRouteFolders] = foundRoutes.reduce(
    ([http, ws]: [string[], string[]], routePath) => {
      if (routePath.endsWith('http')) {
        http.push(routePath);
      }

      if (routePath.endsWith('ws')) {
        ws.push(routePath);
      }

      return [http, ws];
    },
    [[], []],
  );

  const [httpDirs, wsDirs] = await Promise.all([
    await Promise.all(
      httpRouteFolders.map((r) =>
        fs
          .readdir(r)
          .then((files) => files.map((f) => path.join(r, f)))
          .catch(() => []),
      ),
    ),
    await Promise.all(
      wsRouteFolders.map((r) =>
        fs
          .readdir(r)
          .then((files) => files.map((f) => path.join(r, f)))
          .catch(() => []),
      ),
    ),
  ]);

  return [httpDirs.flat(), wsDirs.flat()];
};

export const make404 = (...messages: string[]): string => {
  const [title, ...rest] = messages;

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="utf-8">
      <title>Not Found</title>
    </head>
    <style>
    body {
      padding: 50px;
      width: 960px;
      margin: 0 auto;
    }
    pre {
      overflow-wrap: break-word;
      white-space: break-spaces;
    }
    </style>
    <body><div style="background-image: url(&quot;data:image/svg+xml;base64,PHN2ZyBoZWlnaHQ9JzMwMHB4JyB3aWR0aD0nMzAwcHgnICBmaWxsPSIjMDAwMDAwIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGRhdGEtbmFtZT0i0KHQu9C+0LkgMSIgdmlld0JveD0iMCAwIDEyOCAxMjgiIHg9IjBweCIgeT0iMHB4Ij48dGl0bGU+aWNfcXVlc3Rpb25fbWFya193aW5kb3c8L3RpdGxlPjxjaXJjbGUgY3g9IjExNiIgY3k9IjEyIiByPSIyIj48L2NpcmNsZT48Y2lyY2xlIGN4PSIxMDgiIGN5PSIxMiIgcj0iMiI+PC9jaXJjbGU+PGNpcmNsZSBjeD0iMTAwIiBjeT0iMTIiIHI9IjIiPjwvY2lyY2xlPjxwYXRoIGQ9Ik0xMjEsMEg3QTcsNywwLDAsMCwwLDdWMTIxYTcsNywwLDAsMCw3LDdIMTIxYTcsNywwLDAsMCw3LTdWN0E3LDcsMCwwLDAsMTIxLDBaTTcsNEgxMjFhMywzLDAsMCwxLDMsM1YyMEg0VjdBMywzLDAsMCwxLDcsNFpNMTIxLDEyNEg3YTMsMywwLDAsMS0zLTNWMjRIMTI0VjEyMUEzLDMsMCwwLDEsMTIxLDEyNFoiPjwvcGF0aD48cGF0aCBkPSJNNjQsNDcuNTJhMTQsMTQsMCwwLDAtMTQsMTQsMiwyLDAsMCwwLDQsMCwxMCwxMCwwLDEsMSwyMCwwYzAsMy44My0yLjEyLDYuMS00LjgxLDlDNjYsNzQsNjIsNzguMjQsNjIsODYuMjNhMiwyLDAsMSwwLDQsMGMwLTYuNDEsMy05LjYsNi4xNC0xM0M3NSw3MC4xNSw3OCw2Nyw3OCw2MS41NEExNCwxNCwwLDAsMCw2NCw0Ny41MloiPjwvcGF0aD48Y2lyY2xlIGN4PSI2NCIgY3k9Ijk2LjIzIiByPSIyLjI1Ij48L2NpcmNsZT48L3N2Zz4=&quot;); background-repeat: no-repeat; height: 75px; background-size: contain; background-position: 50%;"></div>
      <pre style="font-size: 24px; font-weight: bold">404: ${title}</pre>
      <pre>${rest.join('\n')}</pre>
    </body>
    </html>
    `;
};

/**
 * Returns a Promise that will automatically resolve
 * after the provided number of milliseconds.
 *
 * @param {number} time
 * @returns {Promise}
 */
export const sleep = (time: number): Promise<void> =>
  new Promise((r) => setTimeout(r, time));

/**
 * Returns a boolean if a given filepath (directory or file)
 * exists in the file system. Uses stat internally.
 *
 * @param {string} path The file or folder path
 * @returns {boolean}
 */
export const exists = async (path: string): Promise<boolean> => {
  return !!(await fs.stat(path).catch(() => false));
};

/**
 * Returns a boolean if a given file, not directory,
 * exists in the file system. Uses stat internally.
 *
 * @param {string} path The file or folder path
 * @returns {boolean}
 */
export const fileExists = async (path: string): Promise<boolean> =>
  fs
    .stat(path)
    .then((stat) => stat.isFile())
    .catch(() => false);

const isBase64 =
  /^([0-9a-zA-Z+/]{4})*(([0-9a-zA-Z+/]{2}==)|([0-9a-zA-Z+/]{3}=))?$/;

export const isBase64Encoded = (item: string): boolean => isBase64.test(item);

export const convertIfBase64 = (item: string): string =>
  isBase64Encoded(item) ? Buffer.from(item, 'base64').toString() : item;

export const availableBrowsers = Promise.all([
  exists(playwright.chromium.executablePath()),
  exists(playwright.firefox.executablePath()),
  exists(playwright.webkit.executablePath()),
  exists(chromeExecutablePath()),
  exists(edgeExecutablePath()),
]).then(
  ([chromiumExists, firefoxExists, webkitExists, chromeExists, edgeExists]) => {
    const availableBrowsers = [];

    if (chromiumExists) {
      availableBrowsers.push(ChromiumCDP, ChromiumPlaywright);
    }

    if (chromeExists) {
      availableBrowsers.push(ChromeCDP, ChromePlaywright);
    }

    if (firefoxExists) {
      availableBrowsers.push(FirefoxPlaywright);
    }

    if (webkitExists) {
      availableBrowsers.push(WebKitPlaywright);
    }

    if (edgeExists) {
      availableBrowsers.push(EdgeCDP, EdgePlaywright);
    }

    return availableBrowsers;
  },
);

export const queryParamsToObject = (
  params: URLSearchParams,
): Record<string, unknown> =>
  [...params.entries()].reduce(
    (accum, [key, value]) => {
      accum[key] =
        value === '' || value === undefined || value === null ? true : value;
      return accum;
    },
    {} as ReturnType<typeof queryParamsToObject>,
  );

// Evaluates `fn` in the page. If it defines a function, that function is
// called: a sync one counts for the value it returns, an async one is awaited
// and then counts as met. Anything else is used as it is, including existing
// functions such as `window.jQuery`, whose source isn't part of `fn`. A bound
// function hides its source, so there the call to `.bind` has to be in `fn`.
const wrapUserFunction = (fn: string) => `((value) => {
  const fn = ${JSON.stringify(fn)};
  const isDefinition =
    typeof value === 'function' &&
    (fn.includes(String(value)) ||
      (String(value.name).startsWith('bound ') && fn.includes('.bind(')));
  if (!isDefinition) {
    return value;
  }
  const isAsync = Object.prototype.toString.call(value) === '[object AsyncFunction]';
  return isAsync ? value().then(() => true) : value();
})((${fn}
))`;

export const waitForFunction = async (
  page: Page,
  opts: WaitForFunctionOptions,
): Promise<void> => {
  const { fn, polling, timeout } = opts;
  const wrappedFn = wrapUserFunction(fn);
  // @ts-ignore objects are valid arguments into evaluate
  return page.waitForFunction(wrappedFn, { polling, timeout });
};

export const waitForEvent = async (
  page: Page,
  opts: WaitForEventOptions,
): Promise<void> => {
  const awaitEvent = async (event: string) => {
    await new Promise<void>((resolve) => {
      document.addEventListener(event, () => resolve(), { once: true });
      window.addEventListener(event, () => resolve(), { once: true });
    });
  };

  const timeout = opts.timeout || 30000;

  await Promise.race([
    page.evaluate(awaitEvent, opts.event),
    sleep(timeout).then(() => {
      throw new Timeout(`Timed out waiting for event "${opts.event}"'`);
    }),
  ]);
};

/**
 * Scrolls through the web-page to trigger any lazy-loaded
 * assets to load up. Currently doesn't support infinite-loading
 * pages as they'll increase the length of the page.
 *
 * @param page Page
 */
export const scrollThroughPage = async (page: Page) => {
  const viewport = (await page.viewport()) || {
    height: 480,
    width: 640,
  }; // default Puppeteer viewport

  await page.evaluate((bottomThreshold) => {
    const scrollInterval = 100;
    const scrollStep = Math.floor(window.innerHeight / 2);

    function bottomPos() {
      return window.pageYOffset + window.innerHeight;
    }

    return new Promise((resolve) => {
      function scrollDown() {
        window.scrollBy(0, scrollStep);

        if (document.body.scrollHeight - bottomPos() < bottomThreshold) {
          window.scrollTo(0, 0);
          setTimeout(resolve, 500);
          return;
        }

        setTimeout(scrollDown, scrollInterval);
      }

      scrollDown();
    });
  }, viewport.height);
};

export const noop = (): void => {};

export const once = <A extends unknown[], R, T>(
  fn: (this: T, ...arg: A) => R,
): ((this: T, ...arg: A) => R | undefined) => {
  let done = false;
  return function (this: T, ...args: A) {
    return done ? void 0 : ((done = true), fn.apply(this, args));
  };
};

export const getRandomNegativeInt = (): number => {
  return Math.floor(Math.random() * 1000000000) * -1;
};

/**
 * Converts an inbound req.url string to a valid URL object.
 * Handles cases where browserless might be behind a path or reverse proxy.
 *
 * @param url The inbound url, generally req.url
 * @param config The config object
 * @returns The full URL object
 */
export const convertPathToURL = (url: string, config: Config): URL => {
  const external = config.getExternalAddress();
  const fullInboundURL = new URL(url, external).href;
  const internalPath = fullInboundURL.replace(external, '');

  return new URL(internalPath, config.getServerAddress());
};

export const makeExternalURL = (
  externalAddress: string,
  ...parts: string[]
): string => {
  const externalURL = new URL(externalAddress);

  return new URL(path.join(externalURL.pathname, ...parts), externalAddress)
    .href;
};

export class BadRequest extends Error {
  get extensions() {
    return { code: 'BAD_REQUEST' };
  }

  constructor(message: string) {
    super(message);
    this.name = 'BadRequest';
    this.message = message;
    errorLog(this.message);
  }
}

export class TooManyRequests extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TooManyRequests';
    this.message = message;
    errorLog(this.message);
  }
}

export class ServerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServerError';
    this.message = message;
    errorLog(this.message);
  }
}
/**
 * Configuration that must stop the server from starting.
 */
export class InvalidConfig extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidConfig';
    this.message = message;
    errorLog(this.message);
  }
}
export class Unauthorized extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Unauthorized';
    this.message = message;
    errorLog(this.message);
  }
}
export class NotFound extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFound';
    this.message = message;
    errorLog(this.message);
  }
}
export class Forbidden extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Forbidden';
    this.message = message;
    errorLog(this.message);
  }
}
export class Timeout extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Timeout';
    this.message = message;
    errorLog(this.message);
  }
}

export const bestAttemptCatch =
  (bestAttempt: boolean) =>
  (err: Error): void => {
    if (bestAttempt) return;
    throw err;
  };

/**
 * Errors thrown by `page.content()` (and other CDP evaluations) when the
 * page's execution context is torn down by an in-flight navigation — e.g. a
 * client-side redirect fired right after `DOMContentLoaded`. These are
 * transient: retrying once the DOM settles yields the serialized markup.
 */
const navigationTeardownError =
  /(Execution context was destroyed|Cannot find context with specified id|Session closed|frame got detached)/i;

/**
 * Reads a page's serialized HTML, tolerating in-flight navigations.
 *
 * `page.content()` evaluates in the page's execution context; when a
 * client-side redirect navigates the page mid-read, that context is destroyed
 * and the call throws. Rather than surfacing a 500, wait for the navigation to
 * settle and re-read, up to `retries` times.
 */
export const getPageContent = async (
  page: Page,
  {
    retries = 3,
    timeout = 30_000,
  }: { retries?: number; timeout?: number } = {},
): Promise<string> => {
  try {
    return await page.content();
  } catch (err) {
    const isTeardown =
      err instanceof Error && navigationTeardownError.test(err.message);

    if (retries <= 0 || !isTeardown) {
      throw err;
    }

    await page
      .waitForNavigation({ timeout, waitUntil: 'domcontentloaded' })
      .catch(noop);

    return getPageContent(page, { retries: retries - 1, timeout });
  }
};

/**
 * Adapts goto-style options for `page.setContent`. puppeteer-core 24.43.1
 * removed `networkidle0`/`networkidle2` from setContent's `waitUntil`
 * (they were always no-ops for `setContent`, which fires no network).
 */
export const toSetContentOptions = (
  options?: GoToOptions,
): SetContentWaitForOptions | undefined => {
  if (!options) return options;
  const { waitUntil, ...rest } = options;
  if (waitUntil === undefined) return rest;
  const events = Array.isArray(waitUntil) ? waitUntil : [waitUntil];
  const supported = events.filter(
    (
      e,
    ): e is Exclude<PuppeteerLifeCycleEvent, 'networkidle0' | 'networkidle2'> =>
      e !== 'networkidle0' && e !== 'networkidle2',
  );
  if (supported.length === 0) return rest;
  return {
    ...rest,
    waitUntil: Array.isArray(waitUntil) ? supported : supported[0],
  };
};

export const parseBooleanParam = (
  params: URLSearchParams,
  name: string,
  defaultValue: boolean,
) => {
  const value = params.get(name);

  if (value === null) {
    return defaultValue;
  }

  // ?param format (no specified value)
  if (value === '' || value === 'true') {
    return true;
  }

  if (value === 'false') {
    return false;
  }

  return defaultValue;
};

export const parseNumberParam = (
  params: URLSearchParams,
  name: string,
  defaultValue: number,
) => {
  const value = params.get(name);

  if (value === null) {
    return defaultValue;
  }

  // ?param format (no specified value)
  if (value === '') {
    return defaultValue;
  }

  const numb = +value;

  if (isNaN(numb)) {
    return defaultValue;
  }

  return numb;
};

export const parseStringParam = (
  params: URLSearchParams,
  name: string,
  defaultValue: string,
): string => {
  const value = params.get(name);

  if (value === null) {
    return defaultValue;
  }

  return value;
};

const encryptionVersion = 'v1';
const fileEncryptionVersion = 'v2';
const authenticatedEncryption = 'aes-256-gcm';
const authTagLength = 16;
const scryptOptions = { N: 16384, r: 8, p: 1 };
const fileKey = (secret: Buffer, salt: Buffer) =>
  crypto.scryptSync(secret, salt, 32, scryptOptions);
const deriveFileKey = (secret: Buffer, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(secret, salt, 32, scryptOptions, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });

const sealFile = (text: string, key: Buffer, salt: Buffer, version: string) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(authenticatedEncryption, key, iv, {
    authTagLength,
  });
  if (version === fileEncryptionVersion) cipher.setAAD(Buffer.from(version));

  return [
    version,
    salt.toString('hex'),
    iv.toString('hex'),
    cipher.update(text, 'utf8', 'hex') + cipher.final('hex'),
    cipher.getAuthTag().toString('hex'),
  ].join(encryptionSep);
};

export const encrypt = (text: string, secret: Buffer) => {
  const salt = crypto.randomBytes(16);
  return sealFile(text, fileKey(secret, salt), salt, encryptionVersion);
};

export const createFileEncryptor = async (secret: Buffer) => {
  const salt = crypto.randomBytes(16);
  const key = await deriveFileKey(secret, salt);
  return (text: string) => sealFile(text, key, salt, fileEncryptionVersion);
};

const parseSealedFile = (parts: string[]) => {
  const [version, salt, iv, encrypted, tag] = parts;
  if (
    parts.length !== 5 ||
    salt.length !== 32 ||
    iv.length !== 24 ||
    tag.length !== authTagLength * 2 ||
    encrypted.length % 2 !== 0 ||
    parts.slice(1).some((part) => /[^0-9a-f]/i.test(part))
  ) {
    throw new ServerError('Bad or invalid encrypted format');
  }
  return {
    salt: Buffer.from(salt, 'hex'),
    open(key: Buffer) {
      const decipher = crypto.createDecipheriv(
        authenticatedEncryption,
        key,
        Buffer.from(iv, 'hex'),
        { authTagLength },
      );
      if (version === fileEncryptionVersion)
        decipher.setAAD(Buffer.from(version));
      decipher.setAuthTag(Buffer.from(tag, 'hex'));
      return Buffer.concat([
        decipher.update(encrypted, 'hex'),
        decipher.final(),
      ]).toString('utf8');
    },
  };
};

export const decrypt = (
  encryptedText: string,
  secret: Buffer | null,
  legacySecret: Buffer | null = secret,
) => {
  const parts = encryptedText.split(encryptionSep);
  if (parts[0] === encryptionVersion || parts[0] === fileEncryptionVersion) {
    const file = parseSealedFile(parts);
    if (!secret)
      throw new ServerError('Encrypted reads require a private token or key');
    return file.open(fileKey(secret, file.salt));
  }

  const [encrypted, iv] = parts;
  if (
    !legacySecret ||
    parts.length !== 2 ||
    iv.length !== 32 ||
    !encrypted.length ||
    encrypted.length % 32 !== 0 ||
    parts.some((part) => /[^0-9a-f]/i.test(part))
  ) {
    throw new ServerError('Bad or invalid encrypted format');
  }
  const decipher = crypto.createDecipheriv(
    encryptionAlgo,
    legacySecret,
    Buffer.from(iv, 'hex'),
  );
  return decipher.update(encrypted, 'hex', 'utf8') + decipher.final('utf8');
};

export const decryptFile = async (
  text: string,
  secret: Buffer | null,
  token: Buffer | null,
  legacyKey: Buffer,
) => {
  const parts = text.split(encryptionSep);
  const version = parts[0];
  if (version !== encryptionVersion && version !== fileEncryptionVersion) {
    return decrypt(text, null, legacyKey);
  }
  const file = parseSealedFile(parts);
  const readSecret = version === encryptionVersion ? token : secret;
  if (!readSecret)
    throw new ServerError('Encrypted reads require a private token or key');
  return file.open(await deriveFileKey(readSecret, file.salt));
};

interface RequestInitTimeout extends RequestInit {
  timeout?: number;
}

export const fetchTimeout = async (
  input: RequestInfo | URL,
  initWithTimeout?: RequestInitTimeout,
) => {
  if (!initWithTimeout) return await fetch(input);
  const { timeout, ...init } = initWithTimeout;

  if (!timeout) return await fetch(input, init);

  const controller = new AbortController();
  const id = setTimeout(
    () => controller.abort(new Error(`TimeoutError`)),
    timeout,
  );
  let res;

  try {
    res = await fetch(input, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(id);
  }
  return res;
};

export const untildify = (path: string) => {
  const homeDir = homedir();

  return homeDir ? path.replace(/^~(?=$|\/|\\)/, homeDir) : path;
};

export const printLogo = (docsLink: string, debugURL?: string | boolean) => `
---------------------------------------------------------
| browserless.io
| To read documentation and more, load in your browser:
|
| OpenAPI: ${docsLink}
| Full Documentation: https://docs.browserless.io/ ${
  /*prettier-ignore*/
  debugURL ? `
| Debbuger: ${debugURL}` : ""
}
---------------------------------------------------------
${gradient(
  '#ff1a8c',
  '#ffea00',
)(`

█▓▒
████▒
████▒
████▒   ▒██▓▒
████▒   ▒████
████▒   ▒████
████▒   ▒████
████▒   ▒████
████▒   ▒████
████▒   ▒██████▓▒
████▒   ▒██████████▒
████▒   ▒██████▓████
████▒   ▒█▓▓▒  ▒████
████▒          ▒████
████▒       ▒▓██████
████▒   ▒▓████████▓▒
████▓▓████████▓▒
██████████▓▒
  ▓███▓▒

`)}`;

export const getCDPClient = (page: Page): CDPSession => {
  // @ts-ignore using internal CDP client
  const c = page._client;

  return typeof c === 'function' ? c.call(page) : c;
};

export const ublockLitePath = path.join(
  __dirname,
  '..',
  'extensions',
  'ublocklite',
);

export const isMatch = (text: string, pattern: string) => {
  return micromatch.isMatch(text, pattern, { bash: true });
};

export const getFinalPathSegment = (pathname: string): string | undefined =>
  pathname.split(/[?#&]/)[0].split('/').filter(Boolean).pop();

/**
 * Canonicalize a candidate URL value so trivial obfuscations cannot bypass a
 * prefix-based blocklist:
 *
 *   - `FILE:///etc/passwd` / `File:///etc/passwd` — Chromium normalizes URL
 *     schemes case-insensitively; force-lowercase.
 *   - `  file:///etc/passwd` / `\tfile://...` — WHATWG URL parsing trims
 *     leading whitespace before parsing.
 *   - `f\x01ile://...` (embedded control char) — `new URL()` parses
 *     `file://...` cleanly after we strip ASCII control chars, so the
 *     canonical lower-cased form goes through the `try` branch. The
 *     `catch` fallback is only reached if a value remains unparseable
 *     after stripping.
 *   - `file:/etc/passwd` (single slash) — `new URL()` canonicalizes to
 *     `file:///etc/passwd`, matching Chromium's behavior.
 *   - `view-source:file:///etc/passwd` — view-source is a wrapper that loads
 *     the inner URL; strip recursively before matching.
 *
 * Returns a lower-cased canonical form. Falls back to a stripped/lowercased
 * raw string when `new URL()` cannot parse — prefix matching still works.
 */
export const normalizeUrlForBlocklist = (value: string): string => {
  // Strip ASCII control chars (including embedded NUL) before any parsing
  // attempt — Chromium drops these during URL canonicalization, so a
  // `\0file://…` payload would otherwise reach the fallback branch with the
  // NUL intact and fail prefix matching.
  let s = value.trim().replace(/[\x00-\x1f]/g, '');
  while (/^view-source:/i.test(s)) s = s.slice('view-source:'.length);
  try {
    return new URL(s).href.toLowerCase();
  } catch {
    return s.toLowerCase();
  }
};

/**
 * Walks a JSON-RPC message tree looking for any field named `url`
 * (case-insensitive) whose value, after `normalizeUrlForBlocklist`, begins
 * with one of the supplied patterns. Returns the matched pattern, or `null`
 * when nothing matches.
 *
 * Source of truth for the blocklist is `Config.getBlockedURLPatterns()`; the
 * CDP request-event guard reads the same patterns. This helper additionally
 * normalizes the candidate URL because Playwright JSON-RPC frames carry the
 * client's raw string, while puppeteer's `page.on('request')` sees a URL
 * Chromium has already canonicalized.
 *
 * Only inspects keys named `url` (case-insensitive — `URL`, `Url` match
 * too). JSON values that happen to contain a `file://` substring in
 * arbitrary user data (e.g. the return value of `page.evaluate()`) are
 * left alone.
 */
export const findBlockedUrlInMessage = (
  message: unknown,
  patterns: string[],
): string | null => {
  if (patterns.length === 0) return null;
  const lcPatterns = patterns.map((p) => p.toLowerCase());
  const stack: unknown[] = [message];
  while (stack.length) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object') continue;
    for (const [k, v] of Object.entries(cur as Record<string, unknown>)) {
      if (k.toLowerCase() === 'url' && typeof v === 'string') {
        const norm = normalizeUrlForBlocklist(v);
        const idx = lcPatterns.findIndex((p) => norm.startsWith(p));
        if (idx !== -1) return patterns[idx];
      }
      if (v && typeof v === 'object') stack.push(v);
    }
  }
  return null;
};

/**
 * Decode a `ws` frame payload to a UTF-8 string regardless of binary/text
 * opcode. Under the default `binaryType: 'nodebuffer'` (ws ≥ 8, which this
 * package pins), `ws` delivers both text and binary frames as a `Buffer`;
 * the `Buffer[]` branch is defensive against `binaryType: 'fragments'` (not
 * enabled by callers) and the `ArrayBuffer` branch covers `'arraybuffer'`.
 *
 * Decoding every frame — including binary ones — is deliberate: we cannot
 * assume the upstream server only honors text-opcode JSON. If a JSON
 * command were shipped as a binary frame and the bridge skipped it, the
 * filter would be bypassable.
 */
export const wsFrameToString = (
  data: Buffer | ArrayBuffer | Buffer[],
): string => {
  if (Buffer.isBuffer(data)) return data.toString('utf-8');
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf-8');
  return Buffer.from(data).toString('utf-8');
};
