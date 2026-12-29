import {
  APITags,
  BrowserPage,
  BrowserlessRoutes,
  HTTPManagementRoutes,
  HTTPRoute,
  Methods,
  Request,
  contentTypes,
  jsonResponse,
  listBrowserPages,
  readLiveURLPath,
  unavailableOption,
} from '@browserless.io/browserless';
import { ServerResponse } from 'http';

export interface QuerySchema {
  token?: string;
}

export interface ResponseSchema {
  /** Open tabs, excluding internal browser pages. */
  pages: BrowserPage[];
}

export default class BrowserPagesGetRoute extends HTTPRoute {
  name = BrowserlessRoutes.BrowserPagesGetRoute;
  accepts = [contentTypes.any];
  auth = true;
  browser = null;
  concurrency = false;
  contentTypes = [contentTypes.json];
  description = `Lists the open tabs of a running browser. Requires ENABLE_LIVE_URL=true.`;
  method = Methods.get;
  path = HTTPManagementRoutes.browserPages;
  tags = [APITags.management];

  before = async (): Promise<boolean> => {
    // Kept for the API docs. The handler names the option that it refuses.
    this.querySchema = undefined;
    return true;
  };

  async handler(req: Request, res: ServerResponse): Promise<void> {
    const { browser } = readLiveURLPath(
      this.browserManager(),
      req.parsed.pathname,
    );
    const mint = req.parsed.searchParams.get('mint');
    if (mint !== null && mint !== 'false') throw unavailableOption('mint');
    const response: ResponseSchema = { pages: await listBrowserPages(browser) };

    return jsonResponse(res, 200, response);
  }
}
