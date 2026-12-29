import {
  APITags,
  BrowserlessRoutes,
  HTTPManagementRoutes,
  HTTPRoute,
  Methods,
  Request,
  contentTypes,
  endLiveURL,
  readLiveURLPath,
  unknownLiveURL,
  writeResponse,
} from '@browserless.io/browserless';
import { ServerResponse } from 'http';

export interface QuerySchema {
  token?: string;
}

export type ResponseSchema = string;

export default class BrowserLiveDeleteRoute extends HTTPRoute {
  name = BrowserlessRoutes.BrowserLiveDeleteRoute;
  accepts = [contentTypes.any];
  auth = true;
  browser = null;
  concurrency = false;
  contentTypes = [contentTypes.any];
  description = `Closes a live URL. The browser keeps running. Requires ENABLE_LIVE_URL=true.`;
  method = Methods.delete;
  path = HTTPManagementRoutes.browserLiveId;
  tags = [APITags.management];

  async handler(req: Request, res: ServerResponse): Promise<void> {
    const { browserId, liveURLId } = readLiveURLPath(
      this.browserManager(),
      req.parsed.pathname,
    );
    if (endLiveURL(browserId, liveURLId) !== 'ended') {
      throw unknownLiveURL(liveURLId);
    }

    return writeResponse(res, 204, '');
  }
}
