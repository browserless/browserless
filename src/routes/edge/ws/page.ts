import {
  BrowserlessRoutes,
  EdgeCDP,
  Request,
} from '@browserless.io/browserless';
import {
  default as Page,
  QuerySchema,
  pageCreationAuthPolicy,
} from '../../../shared/page.ws.js';

export default class EdgePageWebSocketRoute extends Page {
  name = BrowserlessRoutes.EdgePageWebSocketRoute;
  browser = EdgeCDP;
  auth = (req: Request) => pageCreationAuthPolicy(this.config(), req);
}

export { QuerySchema };
