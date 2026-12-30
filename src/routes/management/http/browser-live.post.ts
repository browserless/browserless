import {
  APITags,
  BrowserlessRoutes,
  HTTPManagementRoutes,
  HTTPRoute,
  LiveURLCreated,
  LiveURLOptions,
  Methods,
  REST_LIVE_URL_DEFAULTS,
  Request,
  contentTypes,
  createLiveURL,
  jsonResponse,
  readLiveURLPath,
} from '@browserless.io/browserless';
import { ServerResponse } from 'http';

export type BodySchema = Partial<LiveURLOptions>;

export interface QuerySchema {
  token?: string;
}

export type ResponseSchema = Omit<LiveURLCreated, 'browserId'>;

export default class BrowserLivePostRoute extends HTTPRoute {
  name = BrowserlessRoutes.BrowserLivePostRoute;
  accepts = [contentTypes.json, contentTypes.any];
  auth = true;
  browser = null;
  concurrency = false;
  contentTypes = [contentTypes.json];
  description = `Creates a live URL that lets a person watch a running browser, and control it with "interactable": true. Requires ENABLE_LIVE_URL=true.`;
  method = Methods.post;
  path = HTTPManagementRoutes.browserLive;
  tags = [APITags.management];

  before = async (): Promise<boolean> => {
    // Kept for the API docs. The handler names the option that it refuses.
    this.bodySchema = undefined;
    return true;
  };

  async handler(req: Request, res: ServerResponse): Promise<void> {
    const { browser } = readLiveURLPath(
      this.browserManager(),
      req.parsed.pathname,
    );
    const { liveURL, liveURLId, timeout, browserExpiresAt, targetId } =
      await createLiveURL(
        browser,
        req.body,
        REST_LIVE_URL_DEFAULTS,
        this.config().getExternalAddress(),
      );
    const response: ResponseSchema = {
      liveURL,
      liveURLId,
      timeout,
      browserExpiresAt,
      targetId,
    };

    return jsonResponse(res, 200, response);
  }
}
