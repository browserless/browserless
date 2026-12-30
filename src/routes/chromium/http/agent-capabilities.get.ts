import {
  APITags,
  BrowserlessRoutes,
  HTTPRoute,
  Methods,
  Request,
  contentTypes,
  jsonResponse,
} from '@browserless.io/browserless';
import { ServerResponse } from 'node:http';

export interface ResponseSchema {
  version: 1;
  route: '/chromium/agent';
  capabilities: Record<string, { available: boolean; primitives: string[] }>;
}

const manifest: ResponseSchema = {
  version: 1,
  route: '/chromium/agent',
  capabilities: {
    snapshot: { available: true, primitives: ['snapshot'] },
    'enterprise-session-options': { available: false, primitives: [] },
    'rest-live-viewer': { available: false, primitives: [] },
    mouse: { available: true, primitives: ['drag', 'pointerPosition'] },
    tabs: {
      available: true,
      primitives: ['getTabs', 'createTab', 'switchTab', 'closeTab'],
    },
    uploads: { available: true, primitives: ['uploadFile'] },
    dialogs: { available: true, primitives: [] },
    downloads: { available: true, primitives: ['getDownloads'] },
  },
};

export default class ChromiumAgentCapabilitiesGetRoute extends HTTPRoute {
  name = BrowserlessRoutes.ChromiumAgentCapabilitiesGetRoute;
  auth = true;
  accepts = [contentTypes.any];
  concurrency = false;
  contentTypes = [contentTypes.json];
  description = 'Returns the versioned capabilities of the Chromium agent.';
  method = Methods.get;
  path = ['/chromium/agent/capabilities'];
  tags = [APITags.management];

  async handler(_req: Request, res: ServerResponse): Promise<void> {
    return jsonResponse(res, 200, manifest);
  }
}
