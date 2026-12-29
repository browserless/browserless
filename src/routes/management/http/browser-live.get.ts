import {
  APITags,
  BrowserlessRoutes,
  HTTPManagementRoutes,
  HTTPRoute,
  LiveURLStatus,
  Methods,
  Request,
  contentTypes,
  getLiveURLStatus,
  jsonResponse,
  readLiveURLPath,
  unknownLiveURL,
} from '@browserless.io/browserless';
import { ServerResponse } from 'http';

export interface QuerySchema {
  token?: string;
}

export type ResponseSchema = LiveURLStatus;

export default class BrowserLiveGetRoute extends HTTPRoute {
  name = BrowserlessRoutes.BrowserLiveGetRoute;
  accepts = [contentTypes.any];
  auth = true;
  browser = null;
  concurrency = false;
  contentTypes = [contentTypes.json];
  description = `Returns the status of a live URL, and whether a person is viewing it. Requires ENABLE_LIVE_URL=true.`;
  method = Methods.get;
  path = HTTPManagementRoutes.browserLiveId;
  tags = [APITags.management];

  async handler(req: Request, res: ServerResponse): Promise<void> {
    const { browserId, liveURLId } = readLiveURLPath(
      this.browserManager(),
      req.parsed.pathname,
    );
    const status = getLiveURLStatus(browserId, liveURLId);
    if (!status) throw unknownLiveURL(liveURLId);

    return jsonResponse(res, 200, status);
  }
}
