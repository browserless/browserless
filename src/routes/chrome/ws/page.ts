import {
  BrowserlessRoutes,
  ChromeCDP,
  Request,
} from '@browserless.io/browserless';
import {
  default as Page,
  QuerySchema,
  pageCreationAuthPolicy,
} from '../../../shared/page.ws.js';

export default class ChromePageWebSocketRoute extends Page {
  name = BrowserlessRoutes.ChromePageWebSocketRoute;
  browser = ChromeCDP;
  auth = (req: Request) => pageCreationAuthPolicy(this.config(), req);
}

export { QuerySchema };
