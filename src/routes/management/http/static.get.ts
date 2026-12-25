import {
  APITags,
  BrowserlessRoutes,
  HTTPManagementRoutes,
  HTTPRoute,
  Logger,
  Methods,
  NotFound,
  Request,
  contentTypes,
  fileExists,
  getTokenFromRequest,
  mimeTypes,
} from '@browserless.io/browserless';
import { createReadStream, promises as fs } from 'fs';
import { ServerResponse } from 'http';
import path from 'path';

const isWithin = (root: string, file: string): boolean => {
  const relative = path.relative(root, file);
  return (
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
};

const encodePathname = (pathname: string): string =>
  pathname.split('/').map(encodeURIComponent).join('/');

const findFiles = async (
  root: string,
  pathname: string,
  allowBundledAssets = false,
) => {
  const realRoot = await fs.realpath(root).catch(() => undefined);
  if (!realRoot) return [];

  const prefix = realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep;
  // Older distributions link static/assets to the bundled sibling directory.
  // Only the built-in asset mount may resolve there, never other static paths.
  const assetMount = path.join(root, 'assets');
  const bundledAssets = path.join(realRoot, '..', 'assets');
  const isBundledAssetMount =
    allowBundledAssets &&
    (pathname === '/assets' || pathname.startsWith('/assets/')) &&
    (await fs.realpath(assetMount).catch(() => undefined)) === bundledAssets;
  const file = path.join(root, pathname);
  const matches = await Promise.all(
    [file, path.join(file, 'index.html')].map(async (candidate) => {
      if (!isWithin(root, candidate)) return;
      const resolved = await fs.realpath(candidate).catch(() => undefined);
      if (
        resolved &&
        (resolved.startsWith(prefix) ||
          (isBundledAssetMount &&
            isWithin(assetMount, candidate) &&
            resolved.startsWith(bundledAssets + path.sep))) &&
        (await fileExists(resolved))
      ) {
        return { candidate, resolved };
      }
      return undefined;
    }),
  );
  return matches.filter((match) => match !== undefined);
};

// Server-side patch for the archived debugger UI's stale ?token= bug
// (#5560) — merges the token into an existing same-host baseURL, leaving
// a different host's untouched. Token is read client-side from
// location.search, never embedded server-side, to avoid leaking it.
const DEBUGGER_INDEX_PATHS = new Set(['/debugger/', '/debugger/index.html']);
const DEBUGGER_TOKEN_RESET_SCRIPT =
  "<script>var p=location.pathname;if(p.endsWith('index.html'))p=p.slice(0,-10);if(!p.endsWith('/'))p+='/';var k='browserless-debugger:'+location.origin+p;var s;try{s=JSON.parse(localStorage.getItem(k)||'{}');}catch(e){localStorage.removeItem(k);s=null;}if(s){var t=new URLSearchParams(location.search).get('token');var w=function(e){console.warn('browserless-debugger: could not save the updated token, storage may be full',e);};if(s.apiSettings&&typeof s.apiSettings.baseURL==='string'&&t){try{var u=new URL(s.apiSettings.baseURL);if(u.host===location.host&&u.searchParams.get('token')!==t){u.searchParams.set('token',t);s.apiSettings.baseURL=u.href;try{localStorage.setItem(k,JSON.stringify(s));}catch(e){w(e);}}}catch(e){delete s.apiSettings.baseURL;try{localStorage.setItem(k,JSON.stringify(s));}catch(e){w(e);}}}}</script>";

const injectDebuggerTokenResetScript = (
  html: string,
  logger: Logger,
): string => {
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(
      /<head[^>]*>/i,
      (tag) => `${tag}${DEBUGGER_TOKEN_RESET_SCRIPT}`,
    );
  }
  logger.warn(
    'Debugger index has no <head> tag; prepending the reset script instead',
  );
  return `${DEBUGGER_TOKEN_RESET_SCRIPT}${html}`;
};

const streamFile = (
  logger: Logger,
  res: ServerResponse,
  file: string,
  contentType?: string,
): Promise<void> =>
  new Promise((resolve, reject) => {
    if (contentType) {
      logger.debug(`Setting content-type ${contentType}`);
      res.setHeader('Content-Type', contentType);
    }

    return createReadStream(file)
      .on('error', (error) => {
        if (error) {
          logger.error(`Error finding file ${file}, sending 404`);
          return reject(
            new NotFound(`Request for file "${file}" was not found`),
          );
        }
      })
      .on('end', resolve)
      .pipe(res);
  });

export default class StaticGetRoute extends HTTPRoute {
  name = BrowserlessRoutes.StaticGetRoute;
  accepts = [contentTypes.any];
  auth = false;
  browser = null;
  concurrency = false;
  contentTypes = [contentTypes.any];
  description = `Serves static files inside of this "static" directory. Content-types will vary depending on the type =of file being returned.`;
  method = Methods.get;
  path = HTTPManagementRoutes.static;
  tags = [APITags.management];
  async handler(
    req: Request,
    res: ServerResponse,
    logger: Logger,
  ): Promise<unknown> {
    const { pathname } = req.parsed;
    const config = this.config();

    // The URL keeps the path percent-encoded, but files on disk have the
    // decoded names (spaces, non-ASCII). Decode once up front so debugger
    // guards and static lookups evaluate the same path.
    let filePath: string;
    try {
      filePath = decodeURIComponent(pathname);
    } catch {
      throw new NotFound(
        `No route or file found for resource ${req.method}: ${pathname}`,
      );
    }
    if (filePath.includes('\0')) {
      throw new NotFound(
        `No route or file found for resource ${req.method}: ${pathname}`,
      );
    }
    const normalizedPath = path.posix.normalize(
      filePath.split(path.sep).join('/'),
    );

    // The reset script reads the token from location.search, so check the
    // `?token=` the client sent (kept as req.queryToken, since
    // moveTokenToHeader() strips it), and the header token only when there is
    // none. A proxy's own Authorization header then can't hide a valid
    // `?token=`, and a valid header can't vouch for a wrong one.
    const configuredToken = config.getToken();
    const requestToken = req.queryToken ?? getTokenFromRequest(req);
    const resetDebuggerSettings =
      DEBUGGER_INDEX_PATHS.has(normalizedPath) &&
      !!requestToken &&
      configuredToken !== null &&
      (Array.isArray(configuredToken)
        ? configuredToken
        : [configuredToken]
      ).includes(requestToken);

    // Applies regardless of token validity: a token-less response cached by
    // a browser or CDN could later shadow a valid-token request for the
    // same URL, so the reset script would never even reach the client.
    if (DEBUGGER_INDEX_PATHS.has(normalizedPath)) {
      res.setHeader('Cache-Control', 'no-store');
    }

    if (pathname === '/.well-known/appspecific/com.chrome.devtools.json') {
      const payload = JSON.stringify({
        workspace: {
          root: process.cwd(),
          uuid: 'browserless-devtools-workspace',
        },
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(payload);
      return;
    }

    const lowerPath = normalizedPath.toLowerCase();
    if (
      (lowerPath === '/debugger' || lowerPath.startsWith('/debugger/')) &&
      !(await config.hasDebugger())
    ) {
      throw new NotFound(
        `No route or file found for resource ${req.method}: ${pathname}`,
      );
    }

    const lookups = [findFiles(config.getStatic(), filePath, true)];
    const sdkDir = this.staticSDKDir();
    if (sdkDir) lookups.push(findFiles(sdkDir, filePath));
    const files = (await Promise.all(lookups)).flat();

    if (!files.length) {
      throw new NotFound(
        `No route or file found for resource ${req.method}: ${pathname}`,
      );
    }

    if (files.length > 1) {
      logger.warn(
        `Multiple files found for request to "${pathname}". Only the first file is served, so please name your files uniquely.`,
      );
    }

    const [{ candidate, resolved }] = files;

    const redirectTo = (targetPathname: string) => {
      // moveTokenToHeader() strips ?token= from req.parsed.search, so re-add
      // it from req.queryToken. Without one, keep the query string as sent.
      let search = req.parsed.search;
      if (req.queryToken) {
        const params = new URLSearchParams(search);
        params.set('token', req.queryToken);
        search = `?${params}`;
      }
      res.writeHead(301, { Location: targetPathname + search });
      res.end();
    };

    // The bundled debugger UI's router.js and localStorage key read raw
    // location.pathname, so encoded or non-canonical aliases must redirect to
    // the canonical path before serving or injecting the token-reset script.
    if (
      DEBUGGER_INDEX_PATHS.has(normalizedPath) &&
      pathname !== normalizedPath
    ) {
      redirectTo(normalizedPath);
      return;
    }

    // If we resolved to a directory's index.html but the browser-visible URL
    // lacks a literal trailing slash (or hides a directory separator behind
    // percent-encoding), redirect so relative asset URLs resolve correctly.
    const hasEncodedSeparator =
      /%2f/i.test(pathname) || (path.sep === '\\' && /%5c/i.test(pathname));
    const rawTail = pathname.slice(pathname.lastIndexOf('/') + 1);
    const hasValidRawIndexPath =
      !hasEncodedSeparator &&
      (rawTail === '' || decodeURIComponent(rawTail) === 'index.html');
    if (path.basename(candidate) === 'index.html' && !hasValidRawIndexPath) {
      const targetPath = hasEncodedSeparator
        ? encodePathname(
            normalizedPath.endsWith('/') ||
              normalizedPath.endsWith('/index.html')
              ? normalizedPath
              : `${normalizedPath}/`,
          )
        : `${pathname}/`;
      redirectTo(targetPath);
      return;
    }

    if (resetDebuggerSettings) {
      logger.debug(
        `Serving debugger index with a localStorage reset script injected, since a valid token was provided`,
      );
      const html = await fs.readFile(resolved, 'utf-8');
      res.setHeader('Content-Type', 'text/html');
      res.end(injectDebuggerTokenResetScript(html, logger));
      return;
    }

    logger.debug(`Serving static file "${resolved}"`);
    return streamFile(
      logger,
      res,
      resolved,
      mimeTypes.get(path.extname(candidate)),
    );
  }
}
