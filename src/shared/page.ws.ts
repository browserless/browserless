import {
  APITags,
  BLESS_PAGE_IDENTIFIER,
  BrowserWebsocketRoute,
  BrowserlessRoutes,
  CDPLaunchOptions,
  ChromiumCDP,
  Config,
  Logger,
  Request,
  SystemQueryParameters,
  WebsocketRoutes,
  dedent,
  getFinalPathSegment,
  isValidPageCapabilityID,
} from '@browserless.io/browserless';
import { Duplex } from 'stream';

export interface QuerySchema extends SystemQueryParameters {
  launch?: CDPLaunchOptions | string;
}

/**
 * Auth policy for page routes that allow connections without a token. Joining
 * an existing page stays public. Creating a new page (a Browserless page ID)
 * needs the token or a valid, unexpired page URL issued by `/json/new`.
 * Returns false when the request may proceed without credentials.
 */
export const pageCreationAuthPolicy = async (
  config: Config,
  req: Request,
): Promise<boolean> => {
  if (!req.parsed.pathname.includes(BLESS_PAGE_IDENTIFIER)) {
    return false;
  }
  const id = getFinalPathSegment(req.parsed.pathname) ?? '';
  return !isValidPageCapabilityID(config, id);
};

export default class ChromiumPageWebSocketRoute extends BrowserWebsocketRoute {
  name = BrowserlessRoutes.ChromiumPageWebSocketRoute;
  auth: BrowserWebsocketRoute['auth'] = true;
  browser = ChromiumCDP;
  concurrency = false;
  description = dedent(
    `Connect to an existing page in Chromium with a library like
    chrome-remote-interface or others that work the page websocketDebugger
    URL. You can get this unique URL by calling the /json/list API
    or by finding the page's unique ID from your library of choice.`,
  );
  path = WebsocketRoutes.page;
  tags = [APITags.browserWS];
  async handler(
    req: Request,
    socket: Duplex,
    head: Buffer,
    _logger: Logger,
    browser: ChromiumCDP,
  ): Promise<void> {
    return browser.proxyPageWebSocket(req, socket, head);
  }
}
