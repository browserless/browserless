import {
  BadRequest,
  CDPJSONPayload,
  Logger,
  TooManyRequests,
  fetchJson,
} from '../../exports.js';
import { WebSocket } from 'ws';

import {
  AgentError,
  AgentErrorCode,
  AgentSession,
  METHOD_DEFAULTS,
  ParsedEnvelope,
  TabInfo,
} from './types.js';
import type { SnapshotElement } from './snapshot.js';

const isDeepSelector = (s: string) => s.startsWith('< ');

export class CDPSocketClosedError extends Error {
  readonly socketKind: 'browser' | 'target' | 'unknown';

  constructor(method: string, ws: Pick<WebSocket, 'url'>, cause?: unknown) {
    super(`CDP socket closed while waiting for method: ${method}`, { cause });
    this.name = 'CDPSocketClosedError';
    const kind =
      ws.url && URL.canParse(ws.url)
        ? new URL(ws.url).pathname.match(/^\/devtools\/(browser|page)\//)?.[1]
        : undefined;
    this.socketKind =
      kind === 'browser' ? 'browser' : kind === 'page' ? 'target' : 'unknown';
  }
}

export class CDPSessionDetachedError extends Error {
  constructor(method: string) {
    super(`CDP session detached while waiting for method: ${method}`);
    this.name = 'CDPSessionDetachedError';
  }
}

export const applyDefaults = (
  method: string,
  params: Record<string, unknown> | null | undefined,
): Record<string, unknown> => {
  const safe: Record<string, unknown> = params ?? {};
  const defaults = METHOD_DEFAULTS[method];
  if (!defaults) return safe;
  return { ...defaults, ...safe };
};

// Rung 2: the deep `< ` selector was tried and still missed, so snapshot
// refinement is exhausted — hand the model the vision path.
export const VISION_SELECTOR_TIP =
  "Snapshot cannot surface this element — it lives in a shadow root or a nested/cross-origin iframe a deep selector cannot reach. Switch to vision: take a viewport `screenshot` (not fullPage), read the target's pixel coordinates from the image, and `click` with { x, y } (raw screenshot pixels — the server maps them to the page). Return to snapshot once elements resolve again.";

// Only suggest screenshots when the caller can use them.
export const selectorMissSuggestion = (
  method: string,
  selector: string,
  secretsArmed: boolean,
  fallback: string | undefined,
): string | undefined =>
  method === 'click' && isDeepSelector(selector) && !secretsArmed
    ? VISION_SELECTOR_TIP
    : fallback;

// Preserve snapshot metadata while omitting form values.
export const omitSnapshotElementValues = (
  elements: SnapshotElement[],
): SnapshotElement[] =>
  elements.map(({ value, ...rest }) => {
    void value;
    return rest;
  });

const getErrorMessage = (error: unknown): string =>
  error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : '';

// Map raw browser/CDP errors onto structured errors the agent can reason about
export const errorTypeForAgent = (
  error: unknown,
  method: string,
): AgentError => {
  if (
    error instanceof CDPSocketClosedError ||
    error instanceof CDPSessionDetachedError
  ) {
    if (
      error instanceof CDPSessionDetachedError ||
      error.socketKind === 'target'
    ) {
      return {
        code: AgentErrorCode.TAB_CLOSED,
        message: error.message,
        retryable: false,
        suggestion:
          error instanceof CDPSessionDetachedError
            ? 'The tab or frame this command targeted was closed or replaced. Call getTabs, or take a snapshot before retrying.'
            : 'The tab was closed. Call getTabs to see remaining tabs.',
      };
    }
    if (error.socketKind === 'browser') {
      return {
        code: AgentErrorCode.BROWSER_CRASHED,
        message: 'Browser session has ended unexpectedly',
        retryable: false,
      };
    }
    return {
      code: AgentErrorCode.INTERNAL_ERROR,
      message: error.message,
      retryable: false,
    };
  }
  const msg = getErrorMessage(error);

  if (msg === 'Deep iframe selectors are not supported') {
    return {
      code: AgentErrorCode.INVALID_PARAMS,
      message: `${msg}. This feature may require Browserless cloud or enterprise.`,
      retryable: false,
    };
  }

  if (
    msg.includes('No target with given id') ||
    msg.includes('Target not found') ||
    msg.includes('Cannot find target')
  ) {
    return {
      code: AgentErrorCode.TAB_NOT_FOUND,
      message: msg,
      retryable: false,
      suggestion: 'Call getTabs to refresh the list of available tabs.',
    };
  }

  if (
    msg.includes('Target already detached') ||
    msg.includes('Cannot find context with specified id')
  ) {
    return {
      code: AgentErrorCode.TAB_CLOSED,
      message: msg,
      retryable: false,
      suggestion: 'The tab was closed. Call getTabs to see remaining tabs.',
    };
  }

  if (
    msg.includes('Tab limit exceeded') ||
    msg.includes('Too many pages') ||
    msg.includes('maxPages')
  ) {
    return {
      code: AgentErrorCode.TAB_LIMIT_EXCEEDED,
      message: msg,
      retryable: false,
      suggestion:
        'Close an unused tab with closeTab before creating a new one.',
    };
  }

  if (
    msg.includes('Target closed') ||
    msg.includes('Session closed') ||
    msg.includes('Connection closed')
  ) {
    return {
      code: AgentErrorCode.BROWSER_CRASHED,
      message: 'Browser session has ended unexpectedly',
      retryable: false,
    };
  }

  if (
    msg.includes('waiting for DOM selector') ||
    msg.includes('not found on the page') ||
    msg.includes('No element found for selector') ||
    msg.includes('No node found for selector') ||
    msg.includes('failed to find element matching selector')
  ) {
    return {
      code: AgentErrorCode.SELECTOR_NOT_FOUND,
      message: msg,
      retryable: true,
      suggestion:
        'The element may be inside a shadow DOM. Retry with a deep selector: prefix with "< " (e.g., "< button#deny"). If that also fails, re-snapshot the page.',
    };
  }

  if (
    msg.includes('Navigation timeout') ||
    (method === 'goto' && msg.includes('Timeout'))
  ) {
    return {
      code: AgentErrorCode.NAVIGATION_TIMEOUT,
      message: msg,
      retryable: true,
      suggestion:
        'Retry with a longer timeout or waitUntil: "domcontentloaded".',
    };
  }

  if (msg.includes('Timeout') || msg.includes('timed out')) {
    return {
      code: AgentErrorCode.TIMEOUT,
      message: msg,
      retryable: true,
      suggestion: 'Retry with a longer timeout.',
    };
  }

  if (
    msg.includes('Unknown method') ||
    msg.includes(AgentErrorCode.UNKNOWN_METHOD)
  ) {
    return {
      code: AgentErrorCode.UNKNOWN_METHOD,
      message: msg,
      retryable: false,
    };
  }

  if (
    error instanceof BadRequest ||
    msg.includes('expects one of') ||
    msg.includes('is required') ||
    msg.includes('must be')
  ) {
    return {
      code: AgentErrorCode.INVALID_PARAMS,
      message: msg,
      retryable: false,
    };
  }

  if (error instanceof TooManyRequests) {
    return {
      code: AgentErrorCode.RATE_LIMITED,
      message: msg,
      retryable: true,
      suggestion: 'Wait a moment and retry.',
    };
  }

  return {
    code: AgentErrorCode.INTERNAL_ERROR,
    message: msg || 'Internal server error',
    retryable: false,
  };
};

const fetchPageTargets = async (
  port: number,
): Promise<Array<CDPJSONPayload>> => {
  const targets = (await fetchJson(`http://127.0.0.1:${port}/json/list`).catch(
    () => [],
  )) as Array<CDPJSONPayload>;
  return targets.filter(
    (t) =>
      t.type === 'page' &&
      !t.url.startsWith('chrome') &&
      !t.url.startsWith('devtools'),
  );
};

export const waitForCDPReady = async (
  port: number,
): Promise<CDPJSONPayload | null> => {
  const targets = await fetchPageTargets(port);
  return targets[0] ?? null;
};

export const listTabs = async (
  port: number,
  activeTargetId: string | null,
): Promise<TabInfo[]> => {
  const targets = await fetchPageTargets(port);
  return targets.map((t) => ({
    targetId: t.id,
    url: t.url,
    title: t.title,
    active: t.id === activeTargetId,
  }));
};

export const touchMRU = (
  session: AgentSession,
  targetId: string | null,
): void => {
  if (!targetId) return;
  session.mruTargets = [
    targetId,
    ...session.mruTargets.filter((id) => id !== targetId),
  ];
};

export const removeFromMRU = (
  session: AgentSession,
  targetId: string,
): void => {
  session.mruTargets = session.mruTargets.filter((id) => id !== targetId);
};

// Parse a JSON-RPC message from raw WS data
export const parseEnvelope = (
  data: WebSocket.RawData,
  client: WebSocket,
  onReject?: (reason: 'invalid_json' | 'missing_id_or_method') => void,
): ParsedEnvelope | null => {
  let msg: unknown;

  try {
    msg = JSON.parse(data.toString());
  } catch {
    onReject?.('invalid_json');
    client.send(
      JSON.stringify({ id: null, error: { message: 'Invalid JSON' } }),
    );
    return null;
  }

  const envelope =
    msg !== null && typeof msg === 'object' && !Array.isArray(msg)
      ? (msg as Record<string, unknown>)
      : null;
  const id = envelope?.id;
  const validId = typeof id === 'string' || typeof id === 'number';
  if (!validId || typeof envelope?.method !== 'string' || !envelope.method) {
    onReject?.('missing_id_or_method');
    client.send(
      JSON.stringify({
        id: validId ? id : null,
        error: { message: 'Missing required "id" or "method" field' },
      }),
    );
    return null;
  }

  return envelope as unknown as ParsedEnvelope;
};

// Ping every 15s. Terminate if we go a full interval without pong
export const attachHeartbeat = (
  client: WebSocket,
  logger: Logger,
): (() => void) => {
  let isAlive = true;
  client.on('pong', () => {
    isAlive = true;
  });

  const heartbeat = setInterval(() => {
    if (!isAlive) {
      logger.warn('Agent WebSocket: no pong received, terminating');
      clearInterval(heartbeat);
      client.terminate();
      return;
    }
    isAlive = false;
    client.ping();
  }, 15_000);

  return () => clearInterval(heartbeat);
};
