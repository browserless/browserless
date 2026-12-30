import {
  APITags,
  BrowserlessRoutes,
  HTTPManagementRoutes,
  HTTPRoute,
  Methods,
  Request,
  contentTypes,
} from '@browserless.io/browserless';
import { ServerResponse } from 'http';
import { liveViewerPage } from '../../../live-url-page.js';

export type ResponseSchema = string;

export default class LiveViewerGetRoute extends HTTPRoute {
  name = BrowserlessRoutes.LiveViewerGetRoute;
  accepts = [contentTypes.any];
  // Whoever has the ID of a live URL may open it. The page itself is static.
  auth = false;
  browser = null;
  concurrency = false;
  contentTypes = [contentTypes.html];
  description = `The page that a live URL opens. Requires ENABLE_LIVE_URL=true.`;
  method = Methods.get;
  path = HTTPManagementRoutes.liveViewer;
  tags = [APITags.management];

  async handler(_req: Request, res: ServerResponse): Promise<void> {
    res.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Type': `${contentTypes.html}; charset=utf-8`,
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(liveViewerPage);
  }
}
