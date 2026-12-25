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
import type {
  GraphQLArgument,
  GraphQLInputField,
  GraphQLInputType,
} from 'graphql';
import {
  coerceInputLiteral,
  coerceInputValue,
  isInputObjectType,
  isListType,
  isNonNullType,
} from 'graphql';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import { setTimeout as delay } from 'node:timers/promises';

export type QuerySchema = AgentQuerySchema;

function schemaDefault({
  default: input,
  defaultValue,
  type,
}: GraphQLArgument | GraphQLInputField): unknown {
  if (!input) return defaultValue;
  return input.literal
    ? coerceInputLiteral(input.literal, type)
    : coerceInputValue(input.value, type);
}

// JSON agent commands accept some values the GraphQL transport does not (for
// example lowercase waitUntil values). Apply schema defaults without coercion.
function inputDefaults(value: unknown, type: GraphQLInputType): unknown {
  if (value == null) return value;
  if (isNonNullType(type)) return inputDefaults(value, type.ofType);
  if (isListType(type) && Array.isArray(value))
    return value.map((item) => inputDefaults(item, type.ofType));
  if (
    !isInputObjectType(type) ||
    typeof value !== 'object' ||
    Array.isArray(value)
  )
    return value;
  const input = { ...value } as Record<string, unknown>;
  for (const field of Object.values(type.getFields())) {
    if (Object.hasOwn(input, field.name)) {
      input[field.name] = inputDefaults(input[field.name], field.type);
    } else {
      const fallback = schemaDefault(field);
      if (fallback !== undefined) input[field.name] = fallback;
    }
  }
  return input;
}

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
        async (params, context) => {
          const args = { ...params };
          for (const arg of field.args) {
            if (Object.hasOwn(args, arg.name)) {
              args[arg.name] = inputDefaults(args[arg.name], arg.type);
            } else {
              const fallback = schemaDefault(arg);
              if (fallback !== undefined) args[arg.name] = fallback;
            }
          }
          return field.resolve!(undefined, args, context, undefined!);
        },
      ]),
    );
    const config = this.config();
    // Allow base64 plus the JSON envelope unless the operator sets a limit.
    const defaultMaxPayload =
      4 * Math.ceil((MAX_FILE_TRANSFER_MB * 1024 * 1024) / 3) + 1024 * 1024;
    const maxPayload = config.getMaxPayloadSize(defaultMaxPayload);
    const server = new WebSocketServer({
      noServer: true,
      maxPayload,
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
            reportFileChoosers: true,
          });
          const agent = new AgentAPI(
            context,
            client,
            logger,
            resolvers,
            id,
            browserPort,
            {
              maxPendingBytes: maxPayload > 0 ? maxPayload : defaultMaxPayload,
            },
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
