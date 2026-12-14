import type { CDPLaunchOptions } from '../../types.js';
import type { Context } from '../context.js';
import type { SystemQueryParameters } from '../../http.js';

export type AgentResolver = (
  params: Record<string, unknown>,
) => Promise<unknown>;
export type BqlResolver<C extends Context = Context> = (
  params: Record<string, unknown>,
  context: C,
) => Promise<unknown>;

export interface AgentQuerySchema extends SystemQueryParameters {
  launch?: CDPLaunchOptions | string;
}

export interface CommandRecord {
  seq: number;
  id: number | string;
  method: string;
  params: Record<string, unknown>;
  prompt?: string;
  startedAt: number;
  settledAt?: number;
  ok?: boolean;
  errorClass?: string;
  errorCode?: string;
  challengeDetected?: boolean;
}
// Generic and semantic error codes for better agent inference.
export const AgentErrorCode = {
  SELECTOR_NOT_FOUND: 'SELECTOR_NOT_FOUND',
  NAVIGATION_TIMEOUT: 'NAVIGATION_TIMEOUT',
  TIMEOUT: 'TIMEOUT',
  BROWSER_CRASHED: 'BROWSER_CRASHED',
  INVALID_PARAMS: 'INVALID_PARAMS',
  UNKNOWN_METHOD: 'UNKNOWN_METHOD',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  TAB_NOT_FOUND: 'TAB_NOT_FOUND',
  TAB_CLOSED: 'TAB_CLOSED',
  TAB_LIMIT_EXCEEDED: 'TAB_LIMIT_EXCEEDED',
  CAPTURE_BLOCKED: 'CAPTURE_BLOCKED',
};

export interface AgentError {
  code: string;
  message: string;
  retryable: boolean;
  suggestion?: string;
}

export interface TabInfo {
  targetId: string;
  url: string;
  title: string;
  active: boolean;
}

// JSON-RPC envelope for an incoming agent command.
export interface ParsedEnvelope {
  id: number | string;
  method: string;
  params?: Record<string, unknown>;
}

export interface AgentSession {
  browserPort: number;
  currentTargetId: string | null;
  // Most-recently-used first. DevTools target IDs are opaque hashes, so sorting
  // by id gives no recency information — we track MRU explicitly to pick a
  // sensible fallback when the active tab is closed.
  mruTargets: string[];
}
// Default params merged into each agent command before dispatch. User-supplied
// params override defaults.
export const METHOD_DEFAULTS: Record<string, Record<string, unknown>> = {
  type: {
    delay: [50, 200],
    scroll: true,
    wait: true,
    visible: false,
    interactable: true,
    timeout: 5000,
  },
  click: { scroll: true, wait: true, visible: false, timeout: 5000 },
  hover: { scroll: true, wait: true, visible: false, timeout: 5000 },
  select: { scroll: true, wait: true, visible: false, timeout: 5000 },
  checkbox: { scroll: true, wait: true, visible: false, timeout: 5000 },
  scroll: { selector: 'body', direction: 'down', wait: true, visible: false },
  goto: { waitUntil: 'domcontentloaded', timeout: 30000 },
  text: { timeout: 5000, visible: false },
  html: { timeout: 5000, visible: false },
  waitForSelector: { timeout: 10000, visible: false },
  waitForTimeout: {},
  waitForRequest: { timeout: 30000 },
  waitForResponse: { timeout: 30000 },
  createTab: { waitUntil: 'domcontentloaded', timeout: 30000, activate: true },
  switchTab: { timeout: 5000 },
  closeTab: { timeout: 5000 },
};
