import {
  APITags,
  BrowserlessRoutes,
  Logger,
  Request,
  WebSocketRoute,
  WebsocketRoutes,
  findLiveLink,
  getFinalPathSegment,
  markSocketAsProxied,
} from '@browserless.io/browserless';
import { LiveViewerSession, endLiveViewer } from '../../../live-url-viewer.js';
import { Duplex } from 'stream';
import { WebSocketServer } from 'ws';

export default class LiveViewerWebSocketRoute extends WebSocketRoute {
  name = BrowserlessRoutes.LiveViewerWebSocketRoute;
  // Whoever has the ID of a live URL may open it.
  auth = false;
  browser = null;
  concurrency = false;
  description = `Streams a browser to the page that a live URL opens. Requires ENABLE_LIVE_URL=true.`;
  path = WebsocketRoutes.liveViewer;
  tags = [APITags.management];

  protected server?: WebSocketServer;

  async handler(
    req: Request,
    socket: Duplex,
    head: Buffer,
    logger: Logger,
  ): Promise<void> {
    this.server ??= new WebSocketServer({
      noServer: true,
      perMessageDeflate: false,
      maxPayload: 1_048_576,
    });
    const { server } = this;
    await new Promise<void>((resolve) => {
      socket.once('close', () => resolve());
      server.handleUpgrade(req, socket, head, (client) => {
        markSocketAsProxied(socket);
        client.on('error', (error) =>
          logger.debug(`Live URL viewer error: ${error}`),
        );
        // A page cannot read why an upgrade was refused, so always accept it.
        const link = findLiveLink(
          getFinalPathSegment(req.parsed.pathname) ?? '',
        );
        if (link) new LiveViewerSession(link, client, logger).start();
        else endLiveViewer(client, 'notFound');
      });
    });
  }
}
