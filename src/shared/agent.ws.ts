import {
  APITags,
  AgentAPI,
  AgentQuerySchema,
  BqlResolver,
  BrowserWebsocketRoute,
  BrowserlessRoutes,
  ChromiumCDP,
  Logger,
  MAX_FILE_TRANSFER_MB,
  Request,
  WebsocketRoutes,
  attachHeartbeat,
  markSocketAsProxied,
  waitForCDPReady,
} from '@browserless.io/browserless';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import { setTimeout as delay } from 'node:timers/promises';

export type QuerySchema = AgentQuerySchema;

export default class ChromiumAgentWebsocketRoute extends BrowserWebsocketRoute<ChromiumCDP> {
  name = BrowserlessRoutes.ChromiumAgentWebsocketRoute;
  path = [WebsocketRoutes.chromiumAgent];
  browser = ChromiumCDP;
  tags = [APITags.browserWS];
  auth = true;
  concurrency = true;
  description =
    'Send JSON commands for BrowserQL, page snapshots, tabs, uploads, and downloads.';

  async handler(
    req: Request,
    socket: Duplex,
    head: Buffer,
    logger: Logger,
    browser: ChromiumCDP,
  ): Promise<void> {
    const browserPort = Number(new URL(browser.wsEndpoint()!).port);
    const deadline = Date.now() + 5000;
    let target = await waitForCDPReady(browserPort);
    while (!target && !socket.destroyed && Date.now() < deadline) {
      await delay(500);
      target = await waitForCDPReady(browserPort);
    }
    if (!target || socket.destroyed) {
      socket.destroy();
      return;
    }

    const { id } = target;
    const bql = this.bql();
    const fields = {
      ...bql.schema.getQueryType()!.getFields(),
      ...bql.schema.getMutationType()!.getFields(),
    };
    const resolvers: Record<string, BqlResolver> = Object.fromEntries(
      Object.entries(fields).map(([name, field]) => [
        name,
        async (params, context) =>
          field.resolve!(undefined, params, context, undefined!),
      ]),
    );
    const config = this.config();
    const server = new WebSocketServer({
      noServer: true,
      // Allow base64 plus the JSON envelope unless the operator sets a limit.
      maxPayload: config.getMaxPayloadSize(
        4 * Math.ceil((MAX_FILE_TRANSFER_MB * 1024 * 1024) / 3) + 1024 * 1024,
      ),
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const onClose = () => resolve();
        socket.once('close', onClose);
        server.handleUpgrade(req, socket, head, (client) => {
          socket.off('close', onClose);
          markSocketAsProxied(socket);
          const context = bql.createContext({
            req,
            browser,
            config,
            logger,
            blockConsentModals: false,
            closeOnPageDisconnect: false,
          });
          const agent = new AgentAPI(
            context,
            client,
            logger,
            resolvers,
            id,
            browserPort,
          );
          const stopHeartbeat = attachHeartbeat(client, logger);
          client.on('message', (data) => agent.handleMessage(data));
          client.on('error', (error) =>
            logger.error('Agent WebSocket error:', error),
          );
          client.once('close', () => {
            stopHeartbeat();
            agent.dispose().then(resolve, reject);
          });
        });
      });
    } finally {
      server.close();
    }
  }
}
