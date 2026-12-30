import {
  BadRequest,
  ChromiumCDP,
  Config,
  Logger,
  Request,
  Timeout,
} from '@browserless.io/browserless';
import type {
  CDPSessionEvents,
  Connection,
  PDFOptions,
  Protocol,
} from 'puppeteer-core';
import {
  type NetworkRegex,
  compileRE2,
  compileRegex,
  matchesGlob as glob,
  interceptionBudget,
} from '../patterns.js';
import {
  Observable,
  Subscription,
  exhaustMap,
  filter as filterRecords,
  finalize,
  firstValueFrom,
  from,
  fromEvent,
  fromEventPattern,
  map,
  merge,
  of,
  startWith,
  tap,
  throwError,
  timeout as throwTimeout,
} from 'rxjs';
import { CDPSessionEvent } from 'puppeteer-core/internal/api/CDPSession.js';
import { EventEmitter } from 'node:events';
import { RE2JS } from 're2js';
import { Script } from 'node:vm';
import TurndownService from 'turndown';

const restoredLifecycleEvents = [
  'load',
  'domcontentloaded',
  'networkidle',
  'networkalmostidle',
  'firstmeaningfulpaint',
  'firstcontentfulpaint',
  'interactivetime',
];

export interface BQLBrowserAPIOptions {
  browser: ChromiumCDP;
  config: Config;
  logger: Logger;
  req: Request;
  blockConsentModals: boolean;
  closeOnPageDisconnect?: boolean;
}
export interface ConsoleEvent {
  type: string;
  text: string;
  args: string[];
  location: {
    url: string | null;
    lineNumber: number | null;
    columnNumber: number | null;
  } | null;
  timestamp: number;
}

export type WaitUntil = string | string[];
export type Operator = 'and' | 'or' | 'AND' | 'OR';
export interface EvaluateOptions {
  content?: string | null;
  url?: string | null;
  timeout?: number;
  executionTimeout?: number;
  cdp?: Connection;
}
type Filter = {
  url?: string[];
  regex?: string[];
  method?: string[];
  type?: string[];
  status?: number[];
  operator?: Operator;
};
const mouseButtons = { left: 1, right: 2, middle: 4, back: 8, forward: 16 };
const modifierKeys = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };
type MouseButton = keyof typeof mouseButtons;
type ClickAction = 'click' | 'down' | 'up';
type Point = { x: number; y: number };
type PointerOptions = {
  coordinates?: 'css' | 'screenshot' | null;
  modifiers?: (keyof typeof modifierKeys)[] | null;
};
type ElementArgs = {
  selector: string;
  cdp?: Connection;
  timeout?: number;
  visible?: boolean;
  hidden?: boolean;
  wait?: boolean;
  scroll?: boolean;
  checkInteractable?: boolean;
};
export interface SelectorNode {
  id: string;
  class: string[];
  innerHTML: string;
  innerText: string;
  attributes: Record<string, string>;
  attribute(args: { name: string }): {
    name: string;
    value: string | undefined;
  };
  mapSelector(args: ElementArgs): Promise<SelectorNode[]>;
}
interface PageTarget {
  id: string;
  type: string;
  title: string;
  url: string;
  webSocketDebuggerUrl: string;
}
type ReadArgs = Partial<ElementArgs> & {
  clean?: {
    removeNonTextNodes: boolean;
    removeAttributes: boolean;
    removeRegex: boolean;
    regexes: string[];
    selectors: string[];
    attributes?: string[];
    mode?: 'ALLOW' | 'DENY';
  };
  rewrite?: {
    baseURL: string;
    resources: Array<{ url: string; path: string }>;
  };
};
type NetworkRecord = {
  id: string;
  url: string;
  method: string;
  type: string;
  headers: Record<string, string>;
  status?: number;
  loaderId?: string;
  response?: Protocol.Network.Response;
  bodyDenied?: boolean;
};
interface ResponseOrigin {
  cdp: Connection;
  pending: boolean;
  failed: boolean;
  received: number;
  oversized?: boolean;
  type: string;
  body?: Protocol.Network.GetResponseBodyResponse;
  size: number;
}
interface ResponseMetadata {
  extra: Protocol.Network.ResponseReceivedExtraInfoEvent[];
  redirects: number;
  pending?: {
    record: NetworkRecord;
    ready: Promise<void>;
    resolve: () => void;
  };
}
export type FetchDecision = {
  method:
    'Fetch.failRequest' | 'Fetch.fulfillRequest' | 'Fetch.continueRequest';
  params?: Record<string, unknown>;
};
export type RequestHandler = (
  event: Protocol.Fetch.RequestPausedEvent,
  cdp: Connection,
) => Promise<FetchDecision | void> | FetchDecision | void;
export type PDFOptionsInput = Omit<
  Protocol.Page.PrintToPDFRequest,
  | 'paperWidth'
  | 'paperHeight'
  | 'marginTop'
  | 'marginBottom'
  | 'marginLeft'
  | 'marginRight'
> & {
  width?: string | number;
  height?: string | number;
  format?: string;
  marginTop?: string | number;
  marginBottom?: string | number;
  marginLeft?: string | number;
  marginRight?: string | number;
  margin?: PDFOptions['margin'];
  fullPage?: boolean;
  waitForFonts?: boolean;
  waitForImages?: boolean;
  timeout?: number;
  omitBackground?: boolean;
  tagged?: boolean;
  outline?: boolean;
};

const compiledRegexes = new WeakMap<Filter, NetworkRegex[]>();
const compileRegexes = (filter: Filter): NetworkRegex[] => {
  const cached = compiledRegexes.get(filter);
  if (cached) return cached;
  for (const pattern of filter.url ?? []) glob('', pattern);
  const regexes = (filter.regex ?? []).map((pattern) => compileRegex(pattern));
  compiledRegexes.set(filter, regexes);
  return regexes;
};
type MatchRecord = {
  url: string;
  method: string;
  type: string;
  status?: number;
};
const isAnd = (f: Filter) => (f.operator ?? 'or').toLowerCase() === 'and';
// Undefined means the remaining regex group determines the result.
const nonRegexMatch = (r: MatchRecord, f: Filter, and: boolean) => {
  const check = <T>(items: T[], predicate: (item: T) => boolean) =>
    and ? items.every(predicate) : items.some(predicate);
  const checks: boolean[] = [];
  if (f.url?.length) checks.push(check(f.url, (p) => glob(r.url, p)));
  if (f.method?.length)
    checks.push(
      check(f.method, (m) => m.toLowerCase() === r.method.toLowerCase()),
    );
  if (f.type?.length)
    checks.push(check(f.type, (t) => t.toLowerCase() === r.type.toLowerCase()));
  if (f.status?.length)
    checks.push(check(f.status, (status) => status === r.status));
  if (f.regex?.length && check(checks, Boolean) === and) return undefined;
  return !checks.length || check(checks, Boolean);
};

const matches = (r: MatchRecord, f: Filter) => {
  const and = isAnd(f);
  const matched = nonRegexMatch(r, f, and);
  if (matched !== undefined) return matched;
  // Synchronous navigation/resource bookkeeping can reuse a worker result
  // from interception, but must never start a JavaScript match itself.
  const test = (pattern: NetworkRegex) =>
    pattern.cachedTest
      ? pattern.cachedTest(r.url)
      : pattern.test(r.url) === true;
  const regexes = compileRegexes(f);
  return and ? regexes.every(test) : regexes.some(test);
};

const matchNetwork = async (
  r: MatchRecord,
  f: Filter,
  signal?: AbortSignal,
  budget?: ReturnType<typeof interceptionBudget>,
) => {
  const and = isAnd(f);
  const matched = nonRegexMatch(r, f, and);
  if (matched !== undefined) return matched;
  let unavailable = false;
  for (const pattern of compileRegexes(f)) {
    if (signal?.aborted) return false;
    const result = await pattern.test(r.url, budget);
    if (result === undefined) unavailable = true;
    else if (result !== and) return !and;
  }
  return unavailable ? undefined : and;
};
const duration = (ms: number): number => {
  if (!Number.isFinite(ms) || ms < 0 || ms > 2147483647)
    throw new BadRequest('Duration must be between 0 and 2147483647ms');
  return ms;
};
const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, duration(ms)));
const bounded = async <T>(
  promise: Promise<T>,
  timeout: number,
  label: string,
  timeoutError?: () => Error,
): Promise<T> => {
  duration(timeout);
  if (!timeout) return promise;
  return firstValueFrom(
    from(promise).pipe(
      throwTimeout({
        first: timeout,
        with: () =>
          throwError(
            () =>
              timeoutError?.() ??
              new Error(`${label} timed out after ${timeout}ms`),
          ),
      }),
    ),
  );
};

// BrowserQL alternatives for names that can also be custom DOM events.
const BROWSERQL_EVENT_HINTS = new Map([
  ['console', 'use the console subscription to receive console messages'],
  ['request', 'use waitForRequest to wait for a network request'],
  ['response', 'use waitForResponse to wait for a network response'],
]);

/** Raw CDP primitives. Subclasses add policy through the protected hooks. */
export class BQLBrowserAPI {
  public mainCDP!: Connection;
  public browserCDP!: Connection;
  protected readonly browser: ChromiumCDP;
  protected readonly config: Config;
  protected readonly logger: Logger;
  protected readonly req: Request;
  protected readonly blockConsentModals: boolean;
  protected readonly events = new EventEmitter();
  // Tab-managing subclasses can recover after a page closes; browser loss is fatal.
  protected closeOnPageDisconnect = true;
  protected readonly requestPipeline = {
    use: (handler: RequestHandler) => {
      this.handlers.push(handler);
      return () => {
        this.handlers = this.handlers.filter((h) => h !== handler);
      };
    },
  };
  private pointers = new WeakMap<Connection, Point>();
  private heldButtons = new WeakMap<Connection, MouseButton>();

  /** Modifier keys held down by the keyboard actions (CDP bit field). */
  protected heldModifiers = 0;
  protected inputDriver = {
    move: async (cdp: Connection, x: number, y: number, modifiers = 0) => {
      const button = this.heldButtons.get(cdp);
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x,
        y,
        ...(button && { button, buttons: mouseButtons[button] }),
        ...(modifiers && { modifiers }),
      });
      this.pointers.set(cdp, { x, y });
    },
    click: async (
      cdp: Connection,
      x: number,
      y: number,
      signal?: AbortSignal,
      {
        action = 'click',
        button = 'left',
        clickCount = 1,
        modifiers = 0,
      }: {
        action?: ClickAction;
        button?: MouseButton;
        clickCount?: number;
        modifiers?: number;
      } = {},
    ) => {
      signal?.throwIfAborted();
      const event = { x, y, button, ...(modifiers && { modifiers }) };
      if (action === 'up') {
        try {
          await this.inputDriver.move(cdp, x, y, modifiers);
        } finally {
          if (this.heldButtons.get(cdp) === button)
            this.heldButtons.delete(cdp);
          await cdp.send('Input.dispatchMouseEvent', {
            ...event,
            type: 'mouseReleased',
            clickCount,
          });
        }
        return;
      }
      await this.inputDriver.move(cdp, x, y, modifiers);
      signal?.throwIfAborted();
      for (
        let count = action === 'down' ? clickCount : 1;
        count <= clickCount;
        count++
      ) {
        await cdp.send('Input.dispatchMouseEvent', {
          ...event,
          type: 'mousePressed',
          clickCount: count,
        });
        if (action === 'down') {
          this.heldButtons.set(cdp, button);
          return;
        }
        await cdp.send('Input.dispatchMouseEvent', {
          ...event,
          type: 'mouseReleased',
          clickCount: count,
        });
        if (this.heldButtons.get(cdp) === button) this.heldButtons.delete(cdp);
      }
    },
    type: async (cdp: Connection, text: string, delay?: [number, number]) => {
      for (const character of text) {
        const special =
          character === '\n' || character === '\r'
            ? {
                key: 'Enter',
                code: 'Enter',
                windowsVirtualKeyCode: 13,
                text: '\r',
              }
            : character === '\t'
              ? { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }
              : { key: character, text: character };
        await cdp.send('Input.dispatchKeyEvent', {
          type: 'keyDown',
          ...special,
        });
        await cdp.send('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key: special.key,
          ...(special.code
            ? {
                code: special.code,
                windowsVirtualKeyCode: special.windowsVirtualKeyCode,
              }
            : {}),
        });
        if (delay)
          await pause(
            delay[0] + Math.floor(Math.random() * (delay[1] - delay[0] + 1)),
          );
      }
    },
  };
  private timeout = 30_000;
  private closed = false;
  private handlers: RequestHandler[] = [];
  private rules: Array<{ filter: Filter; decision: FetchDecision }> = [];
  private readonly regexSession = Symbol();
  private requests = new Map<string, NetworkRecord>();
  private responses = new Map<string, NetworkRecord>();
  private failedRequests = new Set<string>();
  private navigationError: string | null = null;
  private responseOrigins = new Map<string, ResponseOrigin>();
  private responseBodyBytes = 0;
  private responseBodyPendingBytes = 0;
  private responseBodyRead = Promise.resolve();
  private responseMetadata = new Map<string, ResponseMetadata>();
  // Outlives navigation resets so queued and in-flight reads stay denied.
  private deniedResponseBodies = new Set<string>();
  private networkOwners = new Map<string, Connection>();
  private intentionalInterceptions = new WeakSet<NetworkRecord>();
  private earlyInterceptions = new WeakMap<Connection, Map<string, string>>();
  private inflight = new Set<string>();
  protected pendingRequests = new WeakMap<Connection, Map<string, number>>();
  private clients = new Set<Connection>();
  private cleanup: Array<() => void> = [];
  private targetCleanup = new Map<Connection, Array<() => void>>();
  private userAgentValue?: string;
  private headers: Record<string, string> = {};
  private jsEnabled = true;
  private mediaType = '';
  private viewportOverride?: {
    metrics: Protocol.Emulation.SetDeviceMetricsOverrideRequest;
    touch: Protocol.Emulation.SetTouchEmulationEnabledRequest;
  };
  private starting?: Promise<void>;
  private targetOrder = new Map<string, number>();
  // Keep one configured connection per background-created tab. Reuse it on
  // activation so the page never has two owners for request interception.
  private readonly backgroundTargets = new Map<string, Connection>();
  private targetSequence = 0;
  private rejectedDocuments = new Set<Connection>();
  protected currentFrames = new WeakMap<Connection, Protocol.Page.Frame>();
  private currentLifecycle = new WeakMap<
    Connection,
    { loaderId: string; events: Set<string> }
  >();
  protected consoleCapture = false;
  private httpAuth?: { username: string; password: string; origin?: string };
  private authChallenges = new WeakMap<
    Connection,
    Map<string, { attempted: boolean; networkId?: string }>
  >();

  protected get isJavaScriptEnabled(): boolean {
    return this.jsEnabled;
  }

  constructor(options: BQLBrowserAPIOptions) {
    this.browser = options.browser;
    this.config = options.config;
    this.logger = options.logger;
    this.req = options.req;
    this.blockConsentModals = options.blockConsentModals;
    this.closeOnPageDisconnect = options.closeOnPageDisconnect ?? true;
    this.events.setMaxListeners(0);
  }

  protected async onStart(
    _mainCDP: Connection,
    _browserCDP: Connection,
  ): Promise<void> {
    void _mainCDP;
    void _browserCDP;
  }
  protected async onTargetAttached(
    _cdp: Connection,
    _kind: string,
  ): Promise<void> {
    void _cdp;
    void _kind;
  }
  protected async beforeNavigate(_url?: string): Promise<void> {
    void _url;
  }
  protected async afterNavigate(_result: unknown): Promise<void> {
    void _result;
  }
  protected async beforeReadback(): Promise<void> {}
  protected async beforeResponseBodyReadback(): Promise<void> {
    await this.beforeReadback();
  }
  /**
   * Decide whether a response body may be exposed, before any eager body read.
   * Returning false keeps the response metadata but withholds its body from
   * eager caching and from every later read, including queued consumers.
   */
  protected allowResponseBody(
    _event: Protocol.Network.ResponseReceivedEvent,
    _cdp: Connection,
  ): boolean {
    void _event;
    void _cdp;
    return true;
  }
  protected supportsAuthChallenge(challenge: Protocol.Fetch.AuthChallenge) {
    return challenge.source === 'Server';
  }
  protected async beforeCapture(): Promise<void> {}
  protected getCaptureViewportState(): {
    metrics?: Protocol.Emulation.SetDeviceMetricsOverrideRequest;
    touch?: Protocol.Emulation.SetTouchEmulationEnabledRequest;
  } {
    return this.viewportOverride ?? {};
  }
  protected async onClose(): Promise<void> {}
  protected async beforeTargetSetup(
    _cdp: Connection,
    _kind: string,
  ): Promise<void> {
    void _cdp;
    void _kind;
  }
  protected async setupRuntime(cdp: Connection): Promise<void> {
    await cdp.send('Runtime.enable');
  }
  protected async beforeRequestRules(
    _event: Protocol.Fetch.RequestPausedEvent,
    _cdp: Connection,
  ): Promise<FetchDecision | void> {
    void _event;
    void _cdp;
  }
  protected async applyUserAgent(
    cdp: Connection,
    userAgent: string,
  ): Promise<void> {
    await cdp.send('Network.setUserAgentOverride', { userAgent });
  }
  protected resolveSelector(selector: string): string {
    if (selector.trimStart().startsWith('<'))
      throw new Error('Deep iframe selectors are not supported');
    return selector;
  }

  protected async connect(url: string): Promise<Connection> {
    const { Connection: RawConnection } = await import('puppeteer-core');
    const { NodeWebSocketTransport } =
      await import('puppeteer-core/internal/node/NodeWebSocketTransport.js');
    const logger = () => undefined;
    const transport = await NodeWebSocketTransport.create(
      url,
      undefined,
      logger,
    );
    const Constructor = RawConnection as unknown as new (
      ...args: unknown[]
    ) => Connection;
    return new Constructor(
      url,
      transport,
      undefined,
      undefined,
      undefined,
      undefined,
      logger,
    );
  }

  public start(): Promise<void> {
    if (this.closed)
      return Promise.reject(new Error('Browser is no longer running'));
    return (this.starting ??= (async () => {
      const endpoint = this.browser.wsEndpoint();
      if (!endpoint) throw new Error('Browser has no CDP endpoint');
      const targets = await this.listPageTargets();
      const page =
        targets.find((t) => !/^(chrome|devtools):/.test(t.url)) ??
        (await this.fetchTarget<PageTarget>('/json/new?about:blank', 'PUT'));
      if (!page?.webSocketDebuggerUrl)
        throw new Error('No available page target');
      this.mainCDP = await this.connect(page.webSocketDebuggerUrl);
      this.browserCDP = await this.connect(endpoint);
      if (this.closed) {
        this.mainCDP.dispose();
        this.browserCDP.dispose();
        throw new Error('Browser is no longer running');
      }
      this.observeDisconnect(this.browserCDP);
      targets
        .filter((t) => t.id !== page.id)
        .sort((a, b) => a.id.localeCompare(b.id))
        .forEach((t) => this.observeTarget(t.id));
      this.observeTarget(page.id);
      const created = (event: Protocol.Target.TargetCreatedEvent) => {
        if (event.targetInfo.type === 'page')
          this.observeTarget(event.targetInfo.targetId);
      };
      const destroyed = (event: Protocol.Target.TargetDestroyedEvent) => {
        this.targetOrder.delete(event.targetId);
        const connection = this.backgroundTargets.get(event.targetId);
        if (connection) {
          this.backgroundTargets.delete(event.targetId);
          this.retireTarget(connection);
        }
      };
      this.browserCDP.on('Target.targetCreated', created);
      this.browserCDP.on('Target.targetDestroyed', destroyed);
      this.cleanup.push(() => {
        this.browserCDP.off('Target.targetCreated', created);
        this.browserCDP.off('Target.targetDestroyed', destroyed);
      });
      await this.browserCDP.send('Target.setDiscoverTargets', {
        discover: true,
      });
      await this.setupTarget(this.mainCDP, 'page');
      if (this.closed) throw new Error('Browser is no longer running');
      await this.onStart(this.mainCDP, this.browserCDP);
    })().catch(async (error: unknown) => {
      await this.close();
      throw error;
    }));
  }

  protected async fetchTarget<T>(path: string, method = 'GET'): Promise<T> {
    const endpoint = this.browser.wsEndpoint();
    if (!endpoint) throw new Error('Browser has no CDP endpoint');
    const base = new URL(endpoint);
    base.protocol = base.protocol === 'wss:' ? 'https:' : 'http:';
    const response = await fetch(new URL(path, base), {
      method,
      signal: AbortSignal.timeout(this.timeout || 30_000),
    });
    if (!response.ok) throw new Error('Unable to query browser targets');
    return response.json();
  }

  public async getTargetForConnection(targetId: string): Promise<Connection> {
    const endpoint = this.browser.wsEndpoint();
    if (!endpoint) throw new Error('Browser has no CDP endpoint');
    return this.connect(
      new URL(`/devtools/page/${encodeURIComponent(targetId)}`, endpoint).href,
    );
  }

  public async navigateBackgroundTarget(
    targetId: string,
    url: string,
    timeout = this.timeout,
    waitUntil?: WaitUntil,
  ): Promise<void> {
    await this.assertNavigationAllowed(url);
    const conn = await this.getTargetForConnection(targetId);
    this.backgroundTargets.set(targetId, conn);
    try {
      await this.setupTarget(conn, 'page');
    } catch (error) {
      this.backgroundTargets.delete(targetId);
      this.retireTarget(conn);
      throw error;
    }
    const waiting = waitUntil
      ? this.waitForDocument(waitUntil, timeout, conn)
      : undefined;
    const navigate = conn
      .send('Page.navigate', { url }, { timeout })
      .then(({ errorText }) => {
        if (errorText) throw new Error(errorText);
      });
    await Promise.all([navigate, waiting]);
  }

  private notices: Record<string, unknown[]> = {};
  /** Queue a page event for the agent's next reply, keeping the latest 20. */
  protected notice(kind: string, detail: unknown): void {
    this.notices[kind] = [...(this.notices[kind] ?? []), detail].slice(-20);
  }
  public takeNotices(): Record<string, unknown[]> {
    const { notices } = this;
    this.notices = {};
    return notices;
  }

  protected async setupTarget(cdp: Connection, kind: string): Promise<void> {
    if (this.clients.has(cdp)) return;
    this.clients.add(cdp);
    this.retiredTargets.delete(cdp);
    const cleanup: Array<() => void> = [];
    this.targetCleanup.set(cdp, cleanup);
    this.observeDisconnect(cdp, cleanup);
    await this.beforeTargetSetup(cdp, kind);
    if (this.closed || !this.clients.has(cdp))
      throw new Error('Target setup cancelled');
    const pending = new Map<string, number>();
    this.pendingRequests.set(cdp, pending);
    const listen = <E extends keyof CDPSessionEvents>(
      event: E,
      handler: (event: CDPSessionEvents[E]) => void,
    ) => {
      cdp.on(event, handler);
      cleanup.push(() => cdp.off(event, handler));
    };
    listen(
      'Page.frameNavigated',
      (event: Protocol.Page.FrameNavigatedEvent) => {
        if (!event.frame.parentId) {
          this.currentFrames.set(cdp, event.frame);
          if (event.type === 'BackForwardCacheRestore')
            this.currentLifecycle.set(cdp, {
              loaderId: event.frame.loaderId,
              events: new Set(restoredLifecycleEvents),
            });
          else if (
            this.currentLifecycle.get(cdp)?.loaderId !== event.frame.loaderId
          )
            this.currentLifecycle.delete(cdp);
        }
      },
    );
    listen(
      'Page.lifecycleEvent',
      (event: Protocol.Page.LifecycleEventEvent) => {
        if (event.frameId !== this.currentFrames.get(cdp)?.id) return;
        let state = this.currentLifecycle.get(cdp);
        if (state?.loaderId !== event.loaderId) {
          state = { loaderId: event.loaderId, events: new Set() };
          this.currentLifecycle.set(cdp, state);
        }
        state.events.add(event.name.toLowerCase().replace('candidate', ''));
      },
    );
    listen(
      'Network.requestWillBeSent',
      (e: Protocol.Network.RequestWillBeSentEvent) => {
        if (cdp !== this.mainCDP) return;
        this.networkOwners.set(e.requestId, cdp);
        if (e.redirectResponse && e.redirectHasExtraInfo) {
          const metadata = this.metadataFor(e.requestId);
          if (metadata.extra.length) metadata.extra.shift();
          else metadata.redirects++;
        }
        const record = {
          id: e.requestId,
          ...e.request,
          type: (e.type ?? '').toLowerCase(),
          loaderId: e.loaderId,
        };
        this.requests.set(e.requestId, record);
        const early = this.earlyInterceptions.get(cdp);
        if (early?.get(record.id) === record.url)
          this.intentionalInterceptions.add(record);
        early?.delete(record.id);
        this.inflight.add(e.requestId);
        pending.set(e.requestId, Date.now());
        this.events.emit('network-change');
        this.events.emit('request', this.requests.get(e.requestId));
      },
    );
    listen(
      'Network.responseReceived',
      (e: Protocol.Network.ResponseReceivedEvent) => {
        if (cdp !== this.mainCDP) return;
        this.networkOwners.set(e.requestId, cdp);
        const request = this.requests.get(e.requestId);
        let bodyAllowed = false;
        try {
          bodyAllowed = this.allowResponseBody(e, cdp);
        } catch {
          this.logger.error?.('Response body policy failed');
        }
        this.responses.set(e.requestId, {
          id: e.requestId,
          url: e.response.url,
          method: request?.method ?? 'GET',
          type: e.type.toLowerCase(),
          headers: e.response.headers,
          status: e.response.status,
          loaderId: e.loaderId,
          response: e.response,
          ...(bodyAllowed ? {} : { bodyDenied: true }),
        });
        this.dropResponseOrigin(e.requestId, true);
        this.deniedResponseBodies.delete(e.requestId);
        if (bodyAllowed) {
          if (this.responseOrigins.size >= 1000) {
            const victim = this.responseBodyEvictionOrder().next().value;
            if (victim) this.dropResponseOrigin(victim[0], false);
          }
          this.responseOrigins.set(e.requestId, {
            cdp,
            pending: true,
            failed: false,
            received: 0,
            type: e.type.toLowerCase(),
            size: 0,
          });
        } else {
          this.deniedResponseBodies.add(e.requestId);
          if (this.deniedResponseBodies.size > 1000)
            this.deniedResponseBodies.delete(
              this.deniedResponseBodies.values().next().value!,
            );
        }
        const contentType = Object.entries(e.response.headers ?? {})
          .find(([name]) => name.toLowerCase() === 'content-type')?.[1]
          ?.toLowerCase();
        if (
          e.type === 'EventSource' ||
          e.type === 'WebSocket' ||
          contentType?.startsWith('text/event-stream') ||
          contentType?.startsWith('multipart/x-mixed-replace')
        ) {
          pending.delete(e.requestId);
          this.inflight.delete(e.requestId);
          this.events.emit('network-change');
        }
        const record = this.responses.get(e.requestId)!;
        if (
          request?.url === record.url &&
          this.intentionalInterceptions.has(request)
        )
          this.intentionalInterceptions.add(record);
        const metadata = this.metadataFor(e.requestId);
        const extra = e.hasExtraInfo ? metadata.extra.shift() : undefined;
        if (e.hasExtraInfo && !extra) {
          metadata.pending?.resolve();
          let resolve!: () => void;
          const ready = new Promise<void>((done) => {
            resolve = done;
          });
          metadata.pending = { record, ready, resolve };
        } else {
          this.publishResponse(record, extra);
        }
      },
    );
    listen('Network.responseReceivedExtraInfo', (event) => {
      if (cdp !== this.mainCDP) return;
      this.networkOwners.set(event.requestId, cdp);
      const metadata = this.metadataFor(event.requestId);
      if (metadata.redirects) {
        metadata.redirects--;
      } else if (metadata.pending) {
        const pending = metadata.pending;
        metadata.pending = undefined;
        this.publishResponse(pending.record, event);
        pending.resolve();
      } else if (metadata.extra.length < 1000) {
        metadata.extra.push(event);
      }
    });
    listen('Network.dataReceived', ({ requestId, dataLength }) => {
      const origin = this.responseOrigins.get(requestId);
      if (origin?.cdp === cdp) origin.received += dataLength;
    });
    for (const event of [
      'Network.loadingFinished',
      'Network.loadingFailed',
    ] as const)
      listen(
        event,
        (e: { requestId: string; canceled?: boolean; errorText?: string }) => {
          pending.delete(e.requestId);
          const challenges = this.authChallenges.get(cdp);
          for (const [id, challenge] of challenges ?? []) {
            if (challenge.networkId === e.requestId) challenges!.delete(id);
          }
          const origin = this.responseOrigins.get(e.requestId);
          if (origin?.cdp === cdp) {
            if (event === 'Network.loadingFinished') {
              void this.captureResponseBody(e.requestId, origin);
            } else {
              origin.pending = false;
              origin.failed = true;
              this.events.emit('body', e.requestId);
            }
          }
          if (cdp !== this.mainCDP) return;
          if (
            event === 'Network.loadingFailed' &&
            !e.canceled &&
            e.errorText !== 'net::ERR_BLOCKED_BY_CLIENT'
          ) {
            this.failedRequests.add(e.requestId);
          }
          this.inflight.delete(e.requestId);
          this.events.emit('network-change');
        },
      );
    listen(
      'Runtime.consoleAPICalled',
      (event: Protocol.Runtime.ConsoleAPICalledEvent) => {
        if (!this.consoleCapture || cdp !== this.mainCDP) return;
        const values = event.args.map((arg) =>
          arg.value !== undefined
            ? arg.value
            : (arg.unserializableValue ?? arg.description ?? arg.type),
        );
        const frame = event.stackTrace?.callFrames[0];
        this.events.emit('console', {
          type: event.type,
          text: values
            .map((value) =>
              typeof value === 'string' ? value : JSON.stringify(value),
            )
            .join(' '),
          args: values.map((value) => JSON.stringify(value)),
          location: frame
            ? {
                url: frame.url || null,
                lineNumber: frame.lineNumber,
                columnNumber: frame.columnNumber,
              }
            : null,
          timestamp: Date.now(),
        } satisfies ConsoleEvent);
      },
    );
    listen(
      'Runtime.exceptionThrown',
      (event: Protocol.Runtime.ExceptionThrownEvent) => {
        if (!this.consoleCapture || cdp !== this.mainCDP) return;
        const details = event.exceptionDetails;
        const text = details.exception?.description ?? details.text;
        this.events.emit('console', {
          type: 'error',
          text,
          args: [JSON.stringify(text)],
          location: {
            url: details.url || null,
            lineNumber: details.lineNumber,
            columnNumber: details.columnNumber,
          },
          timestamp: Date.now(),
        } satisfies ConsoleEvent);
      },
    );
    listen(
      'Page.javascriptDialogOpening',
      (event: Protocol.Page.JavascriptDialogOpeningEvent) => {
        const answer = this.dialogAnswer(cdp, event);
        if (!answer) return;
        this.notice('dialogs', {
          type: event.type,
          message: event.message.slice(0, 2_000),
          url: event.url.slice(0, 2_000),
          accepted: answer.accept,
          ...(event.type === 'prompt' && {
            defaultPrompt: event.defaultPrompt?.slice(0, 2_000) ?? '',
          }),
        });
        // Someone else may have answered first; either way the page moves on.
        void cdp.send('Page.handleJavaScriptDialog', answer).catch(() => {});
      },
    );
    await cdp.send('Page.enable');
    const { frameTree } = await cdp.send('Page.getFrameTree');
    if (frameTree) this.currentFrames.set(cdp, frameTree.frame);
    await this.setupRuntime(cdp);
    await cdp.send('Network.enable');
    await cdp.send('Page.setLifecycleEventsEnabled', { enabled: true });
    await this.configureFetch(cdp);
    await this.applyTargetPreferences(cdp);
    if (this.closed || !this.clients.has(cdp))
      throw new Error('Target setup cancelled');
    await this.onTargetAttached(cdp, kind);
  }

  protected dialogAnswer(
    _cdp: Connection,
    { type }: Protocol.Page.JavascriptDialogOpeningEvent,
  ): { accept: boolean } | null {
    void _cdp;
    return { accept: type === 'alert' || type === 'beforeunload' };
  }

  private async applyTargetPreferences(cdp: Connection): Promise<void> {
    await cdp.send('Network.setExtraHTTPHeaders', { headers: this.headers });
    await cdp.send('Emulation.setScriptExecutionDisabled', {
      value: !this.jsEnabled,
    });
    if (this.userAgentValue)
      await this.applyUserAgent(cdp, this.userAgentValue);
    if (this.mediaType)
      await cdp.send('Emulation.setEmulatedMedia', { media: this.mediaType });
  }

  public async ensureConsoleCapture(): Promise<void> {
    if (this.consoleCapture) return;
    await this.mainCDP.send('Runtime.enable');
    this.consoleCapture = true;
  }

  /** Bounded event stream; cancellation also wakes a pending next(). */
  public streamEvents<T = unknown>(event: string): AsyncGenerator<T> {
    const buffer: T[] = [];
    let ended = this.closed;
    let wake: (() => void) | undefined;
    const data = (value: T) => {
      if (ended) return;
      if (buffer.length === 1000) buffer.shift();
      buffer.push(value);
      wake?.();
      wake = undefined;
    };
    const end = () => {
      ended = true;
      buffer.length = 0;
      this.events.off(event, data);
      this.events.off('close', end);
      wake?.();
      wake = undefined;
    };
    if (!ended) {
      this.events.on(event, data);
      this.events.once('close', end);
    }
    const iterator = (async function* () {
      try {
        while (!ended) {
          if (buffer.length) yield buffer.shift()!;
          else
            await new Promise<void>((resolve) => {
              wake = resolve;
            });
        }
      } finally {
        end();
      }
    })();
    const finish = iterator.return.bind(iterator);
    iterator.return = (value) => {
      end();
      return finish(value);
    };
    return iterator;
  }

  protected async assertNavigationAllowed(url: string): Promise<void> {
    if (!this.config.getBlockedURLPatterns) return;
    const { findBlockedNavigationUrl } =
      await import('@browserless.io/browserless');
    if (
      findBlockedNavigationUrl(
        url,
        this.config.getBlockedURLPatterns(),
        this.config.getBlockedNetworkRanges(),
        this.config.getSelfNavigationHosts(),
      )
    )
      throw new Error('Navigation is blocked');
  }

  private fetchConnections = new WeakSet<Connection>();
  private authOwners = new WeakMap<Connection, Promise<void>>();
  private retiredTargets = new WeakSet<Connection>();

  private observeAuthOwner(owner: Connection): Promise<void> {
    // Later callers share the first observation, so none arms Fetch before
    // Network.enable has settled for this owner.
    let observed = this.authOwners.get(owner);
    if (!observed) {
      observed = this.startAuthObservation(owner);
      this.authOwners.set(owner, observed);
    }
    return observed;
  }

  private async startAuthObservation(owner: Connection): Promise<void> {
    const completed = ({ requestId }: { requestId: string }) => {
      const challenges = this.authChallenges.get(owner);
      for (const [id, challenge] of challenges ?? []) {
        if (challenge.networkId === requestId) challenges!.delete(id);
      }
    };
    const cleanup = () => {
      owner.off('Network.loadingFinished', completed);
      owner.off('Network.loadingFailed', completed);
      owner.off(CDPSessionEvent.Disconnected, cleanup);
      this.authOwners.delete(owner);
      this.authChallenges.delete(owner);
      const index = this.cleanup.indexOf(cleanup);
      if (index !== -1) this.cleanup.splice(index, 1);
    };
    owner.on('Network.loadingFinished', completed);
    owner.on('Network.loadingFailed', completed);
    owner.on(CDPSessionEvent.Disconnected, cleanup);
    // External transports can survive control-target retirement. Observe their
    // completion until they disconnect or this API closes, without disposing them.
    this.cleanup.push(cleanup);
    try {
      await owner.send('Network.enable');
    } catch (error) {
      cleanup();
      throw error;
    }
  }

  /**
   * Bind shared dispatch to a transport without transferring its lifetime.
   * Supply its event owner so Network completion is observed before Fetch is armed.
   * A callback returns false when the API has closed without answering; an
   * external transport owner must then settle that request under its own policy.
   */
  protected async configureFetch(
    cdp: Connection,
    bind?: (
      handlers: {
        requestPaused(
          event: Protocol.Fetch.RequestPausedEvent,
          owner: Connection,
        ): Promise<boolean>;
        authRequired(
          event: Protocol.Fetch.AuthRequiredEvent,
          owner: Connection,
        ): Promise<boolean>;
      },
      handleAuthRequests: boolean,
    ) => Promise<void>,
    eventOwner: Connection = cdp,
  ): Promise<void> {
    if (this.closed) throw new Error('Browser is no longer running');
    const handlers = {
      requestPaused: async (
        event: Protocol.Fetch.RequestPausedEvent,
        owner: Connection,
      ) => {
        if (this.closed) return false;
        if (this.httpAuth) {
          let challenges = this.authChallenges.get(owner);
          if (!challenges)
            this.authChallenges.set(owner, (challenges = new Map()));
          challenges.set(event.requestId, {
            attempted: false,
            networkId: event.networkId,
          });
        }
        return this.dispatchFetch(event, owner, cdp);
      },
      authRequired: async (
        event: Protocol.Fetch.AuthRequiredEvent,
        owner: Connection,
      ) => {
        if (this.closed) return false;
        let authChallengeResponse: Protocol.Fetch.AuthChallengeResponse = {
          response: 'Default',
        };
        try {
          if (
            this.httpAuth &&
            this.supportsAuthChallenge(event.authChallenge)
          ) {
            let challenges = this.authChallenges.get(owner);
            if (!challenges)
              this.authChallenges.set(owner, (challenges = new Map()));
            const challenge = challenges.get(event.requestId) ?? {
              attempted: false,
            };
            const allowed =
              !this.httpAuth.origin ||
              event.authChallenge.origin === this.httpAuth.origin;
            authChallengeResponse =
              allowed && !challenge.attempted
                ? {
                    response: 'ProvideCredentials',
                    username: this.httpAuth.username,
                    password: this.httpAuth.password,
                  }
                : { response: 'CancelAuth' };
            challenge.attempted = true;
            challenges.set(event.requestId, challenge);
          }
        } catch (error) {
          authChallengeResponse = { response: 'CancelAuth' };
          this.logFetchReplyError(error);
        }
        await owner.send('Fetch.continueWithAuth', {
          requestId: event.requestId,
          authChallengeResponse,
        });
        return true;
      },
    };
    if (bind) {
      await this.observeAuthOwner(eventOwner);
      if (this.closed) throw new Error('Browser is no longer running');
      // A target retired while the owner was observed must not be bound.
      if (this.retiredTargets.has(cdp))
        throw new Error('Target is no longer attached');
      await bind(handlers, !!this.httpAuth);
      return;
    }
    if (!this.fetchConnections.has(cdp)) {
      const paused = (event: Protocol.Fetch.RequestPausedEvent) => {
        void handlers
          .requestPaused(event, cdp)
          .catch((error) => this.logFetchReplyError(error));
      };
      const auth = (event: Protocol.Fetch.AuthRequiredEvent) => {
        void handlers
          .authRequired(event, cdp)
          .catch((error) => this.logFetchReplyError(error));
      };
      cdp.on('Fetch.requestPaused', paused);
      cdp.on('Fetch.authRequired', auth);
      this.fetchConnections.add(cdp);
      this.targetCleanup.get(cdp)?.push(() => {
        cdp.off('Fetch.requestPaused', paused);
        cdp.off('Fetch.authRequired', auth);
        this.fetchConnections.delete(cdp);
      });
    }
    await cdp.send('Fetch.enable', {
      patterns: [{ urlPattern: '*', requestStage: 'Request' }],
      handleAuthRequests: !!this.httpAuth,
    });
  }

  private async dispatchFetch(
    event: Protocol.Fetch.RequestPausedEvent,
    cdp: Connection,
    target: Connection,
  ): Promise<boolean> {
    // Request rules cannot decide an already received response a second time.
    if (
      event.responseStatusCode !== undefined ||
      event.responseErrorReason !== undefined
    ) {
      await cdp.send('Fetch.continueRequest', { requestId: event.requestId });
      return true;
    }
    let decision: FetchDecision | undefined;
    try {
      await this.assertNavigationAllowed(event.request.url);
    } catch {
      decision = {
        method: 'Fetch.failRequest',
        params: { errorReason: 'Failed' },
      };
    }
    if (!decision) {
      try {
        decision = (await this.beforeRequestRules(event, cdp)) || undefined;
      } catch {
        decision = {
          method: 'Fetch.failRequest',
          params: { errorReason: 'Failed' },
        };
        this.logger.error?.('Request policy failed');
      }
    }
    let ruleDecision: FetchDecision | undefined;
    if (!decision) {
      const resource = { ...event.request, type: event.resourceType };
      const budget = interceptionBudget(this.regexSession);
      for (const method of ['Fetch.failRequest', 'Fetch.fulfillRequest']) {
        for (const rule of this.rules) {
          if (this.closed) return false;
          if (rule.decision.method !== method) continue;
          const matched = await matchNetwork(
            resource,
            rule.filter,
            undefined,
            budget,
          );
          if (!this.rules.includes(rule)) continue;
          if (matched === undefined) {
            this.logger.error?.('Network regex evaluation unavailable');
            decision = {
              method: 'Fetch.failRequest',
              params: { errorReason: 'Failed' },
            };
            break;
          }
          if (matched) {
            decision = ruleDecision = rule.decision;
            break;
          }
        }
        if (decision) break;
      }
    }
    if (this.closed) return false;
    if (!decision)
      for (const handler of this.handlers) {
        try {
          decision = (await handler(event, cdp)) || undefined;
        } catch {
          decision = {
            method: 'Fetch.failRequest',
            params: { errorReason: 'Failed' },
          };
          this.logger.error?.('Request handler failed');
        }
        if (decision || this.closed) break;
      }
    // External transports may survive API close while a hook is still awaiting.
    // Let their owner resume the request without applying stale API state.
    if (this.closed) return false;
    decision ??= { method: 'Fetch.continueRequest' };
    const intentionalDocumentReject =
      event.resourceType === 'Document' &&
      decision.method === 'Fetch.failRequest' &&
      ruleDecision === decision &&
      (!this.currentFrames.has(target) ||
        this.currentFrames.get(target)?.id === event.frameId);
    if (intentionalDocumentReject) this.rejectedDocuments.add(target);
    const networkId = event.networkId;
    const intercepted =
      ruleDecision && networkId && this.networkOwners.get(networkId) === target
        ? this.requests.get(networkId)
        : undefined;
    let early = this.earlyInterceptions.get(target);
    if (ruleDecision && networkId && !intercepted && target === this.mainCDP) {
      if (!early) this.earlyInterceptions.set(target, (early = new Map()));
    }
    try {
      await cdp.send(decision.method, {
        ...decision.params,
        requestId: event.requestId,
      });
    } catch (error) {
      if (decision.method !== 'Fetch.failRequest')
        await cdp
          .send('Fetch.failRequest', {
            requestId: event.requestId,
            errorReason: 'Failed',
          })
          .catch(() => {});
      throw error;
    }
    let record = intercepted;
    if (
      ruleDecision &&
      networkId &&
      !record &&
      early &&
      this.earlyInterceptions.get(target) === early &&
      target === this.mainCDP
    ) {
      const owner = this.networkOwners.get(networkId);
      if (owner === target) record = this.requests.get(networkId);
      if (!record && (!owner || owner === target)) {
        if (early.size >= 1000) early.delete(early.keys().next().value!);
        early.set(networkId, event.request.url);
      }
    }
    if (record && record.url === event.request.url) {
      this.intentionalInterceptions.add(record);
      // The response can arrive before the Fetch command's acknowledgement.
      if (this.requests.get(record.id) === record) {
        const response = this.responses.get(record.id);
        if (response?.url === record.url)
          this.intentionalInterceptions.add(response);
      }
    }
    if (intentionalDocumentReject)
      this.events.emit('document-rejected', target, event.request.url);
    return true;
  }

  protected logFetchReplyError(_error: unknown): void {
    void _error;
    this.logger.error?.('Fetch reply failed');
  }

  public preferences({ timeout }: { timeout?: number | null }) {
    if (timeout !== undefined && timeout !== null && timeout !== 0) {
      if (!Number.isFinite(timeout) || timeout < 0)
        throw new BadRequest('Invalid timeout');
      this.timeout = timeout;
    }
    return { timeout: this.timeout };
  }

  public async evaluate(args: EvaluateOptions) {
    await this.beforeReadback();
    // The resolver owns the async execution deadline, independently of URL fetch.
    return this.evaluateInternal(args, 0);
  }

  protected async evaluateInternal(
    {
      content,
      url,
      timeout = 10_000,
      executionTimeout = 0,
      cdp = this.mainCDP,
    }: EvaluateOptions,
    runtimeTimeout = timeout,
    // Runtime.evaluate returns caller-defined JSON, not a fixed browser schema.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): Promise<{ value: any; time: number; unserializableValue?: string }> {
    duration(timeout);
    duration(executionTimeout);
    duration(runtimeTimeout);
    if (!content && !url)
      throw new BadRequest('One of "content" or "url" is required');
    if (content && url)
      throw new BadRequest('Only one of "content" or "url" is allowed');
    if (url) content = await this.fetchScript(url, timeout, cdp);
    const start = Date.now();
    const body = content!.trim();
    let end = body.length;
    while (body[end - 1] === ';') end--;
    const expression = body.slice(0, end).trimEnd();
    let isExpression = false;
    try {
      new Script(`(async() => (\n${expression}\n))`);
      isExpression = true;
    } catch {}
    const result = await bounded(
      cdp.send('Runtime.evaluate', {
        expression: `(async() => {\n${isExpression ? `return (\n${expression}\n);` : body}\n})()`,
        returnByValue: true,
        awaitPromise: true,
        ...(executionTimeout > 0 ? { timeout: executionTimeout } : {}),
      }),
      runtimeTimeout,
      'evaluate',
    );
    if (result.exceptionDetails)
      throw new Error(
        result.exceptionDetails.exception?.description ??
          result.exceptionDetails.text,
      );
    const remote = result.result;
    const value = remote.unserializableValue
      ? ((
          { NaN, Infinity, '-Infinity': -Infinity, '-0': -0 } as Record<
            string,
            unknown
          >
        )[remote.unserializableValue] ?? remote.unserializableValue)
      : remote.value;
    return {
      value,
      time: Date.now() - start,
      ...(remote.unserializableValue === undefined
        ? {}
        : { unserializableValue: remote.unserializableValue }),
    };
  }
  public url() {
    return this.evaluateInternal({ content: 'location.href' }, 0);
  }
  public title() {
    return this.evaluateInternal({ content: 'document.title' }, 0);
  }

  protected async fetchScript(
    url: string,
    timeout: number,
    cdp = this.mainCDP,
  ): Promise<string> {
    await this.assertNavigationAllowed(url);
    // Browser fetch retains the session proxy, cookies, headers and request rules.
    // It also observes the current page's CORS/CSP policy; there is no Node fallback.
    const { value } = await this.evaluateInternal({
      cdp,
      timeout: timeout || 30_000,
      content: `(async () => {
        const response = await fetch(${JSON.stringify(url)}, { signal: AbortSignal.timeout(${timeout || 30_000}) });
        const reader = response.body?.getReader();
        try {
          if (!response.ok) throw new Error('Error getting script from URL');
          const limit = 10 * 1024 * 1024;
          if (Number(response.headers.get('content-length')) > limit) throw new Error('Script exceeds 10 MiB download limit');
          const decoder = new TextDecoder();
          let size = 0, text = '';
          if (reader) for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > limit) throw new Error('Script exceeds 10 MiB download limit');
            text += decoder.decode(value, { stream: true });
          }
          return text + decoder.decode();
        } finally { await reader?.cancel(); }
      })()`,
    });
    return value;
  }

  protected readonly pierceShadowRoots: boolean = true;

  protected selectorExpression(selector: string, root = 'document'): string {
    selector = this.resolveSelector(selector);
    const literal = JSON.stringify(selector).replace(
      /[<>\u2028\u2029]/g,
      (character) =>
        `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );
    return `((root) => {
      const result = [];
      const visit = (scope) => {
        result.push(...scope.querySelectorAll(${literal}));
        if (${this.pierceShadowRoots}) for (const el of scope.querySelectorAll('*')) if (el.shadowRoot) visit(el.shadowRoot);
      };
      try {
        if (root) visit(root);
      } catch (error) {
        if (error.name !== 'SyntaxError') throw error;
        const selected = (0, eval)(${literal});
        return selected == null ? [] : selected instanceof Element ? [selected] : Array.from(selected);
      }
      return result;
    })(${root})`;
  }
  public async querySelectorAll({
    selector,
    cdp = this.mainCDP,
    timeout,
    visible = false,
  }: ElementArgs) {
    const query = this.selectorExpression(selector);
    const { value } = await this.evaluate({
      cdp,
      timeout,
      content: `${query}.filter(el => {
        if (!${!!visible}) return true;
        const r = el.getBoundingClientRect(), style = getComputedStyle(el);
        return r.width && r.height && style.visibility !== 'hidden' && style.display !== 'none' && el.checkVisibility?.({checkOpacity:true, checkVisibilityCSS:true}) !== false;
      }).map(el => ({ id: el.id, childElementCount: el.childElementCount, className: el.className, innerHTML: el.innerHTML, innerText: el.innerText, localName: el.localName, outerHTML: el.outerHTML }))`,
    });
    return value?.length ? value : null;
  }
  public async querySelector(args: ElementArgs) {
    return (await this.querySelectorAll(args))?.[0] ?? null;
  }
  public async mapSelector(
    {
      selector,
      cdp = this.mainCDP,
      timeout,
      wait,
      parent,
      parentIdx,
    }: ElementArgs & { parent?: string; parentIdx?: number },
    root = 'document',
  ): Promise<SelectorNode[]> {
    await this.waitForSelector({
      selector: parent ?? selector,
      cdp,
      timeout: wait ? timeout : 100,
      visible: false,
    });
    if (parent !== undefined)
      root = `${this.selectorExpression(parent, root)}[${parentIdx ?? 0}]`;
    const { value } = await this.evaluate({
      cdp,
      content: `${this.selectorExpression(selector, root)}.map(el => ({ id: el.id, class: [...el.classList], innerHTML: el.innerHTML, innerText: el.innerText, attributes: Object.fromEntries([...el.attributes].map(a => [a.name,a.value])) }))`,
    });
    return (value ?? []).map((node: SelectorNode, index: number) => ({
      ...node,
      attribute: ({ name }: { name: string }) => ({
        name,
        value: node.attributes[name],
      }),
      mapSelector: (args: ElementArgs) =>
        this.mapSelector(
          { ...args, cdp, parent: selector, parentIdx: index },
          root,
        ),
    }));
  }
  public async waitForSelector({
    selector,
    cdp = this.mainCDP,
    timeout = this.timeout,
    visible,
    hidden,
    checkInteractable,
  }: ElementArgs) {
    if (visible && hidden)
      throw new BadRequest('visible and hidden are mutually exclusive');
    const query = this.selectorExpression(selector);
    const start = Date.now();
    do {
      const { value } = await this.evaluateInternal({
        cdp,
        timeout: timeout ? Math.max(1, timeout - (Date.now() - start)) : 0,
        content: `(() => {
        const el = ${query}[0];
        if (!el) return ${hidden ? '{ x:0,y:0,width:0,height:0 }' : 'null'};
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        const shown = !!(r.width && r.height && style.visibility !== 'hidden' && style.display !== 'none' && el.checkVisibility?.({checkOpacity:true, checkVisibilityCSS:true}) !== false);
        if (${!!hidden}) return shown ? null : {x:0,y:0,width:0,height:0};
        if (${!!visible} && !shown) return null;
        if (${!!checkInteractable} && (el.disabled || style.pointerEvents === 'none')) return null;
        return {x:r.x,y:r.y,width:r.width,height:r.height,documentX:r.x+globalThis.scrollX,documentY:r.y+globalThis.scrollY};
      })()`,
      });
      if (value) return { ...value, cdp };
      if (this.closed) throw new Error('Browser is no longer running');
      await pause(50);
    } while (!timeout || Date.now() - start < timeout);
    throw new Error(
      `Timeout of ${timeout}ms reached waiting for DOM selector "${selector}"`,
    );
  }
  public async getBoundingClientRect(args: ElementArgs) {
    if (this.closed) return null;
    const cdp = args.cdp ?? this.mainCDP;
    const { value } = await this.evaluateInternal({
      cdp,
      timeout: args.timeout,
      content: `(() => {
      const el = ${this.selectorExpression(args.selector)}[0];
      if (!el) return null;
      const r = el.getBoundingClientRect(); const style = getComputedStyle(el);
      if (${!!args.visible} && (!r.width || !r.height || style.visibility === 'hidden' || style.display === 'none' || el.checkVisibility?.({checkOpacity:true, checkVisibilityCSS:true}) === false)) return null;
      return {x:r.x,y:r.y,width:r.width,height:r.height};
    })()`,
    });
    return value ? { ...value, cdp } : null;
  }
  public async click(
    args: Partial<ElementArgs> &
      PointerOptions & {
        x?: number;
        y?: number;
        waitUntil?: string | null;
        button?: MouseButton | null;
        action?: ClickAction | null;
        clickCount?: number | null;
      } = {},
  ) {
    const button = this.mouseButton(args.button);
    const action = args.action ?? 'click';
    if (!['click', 'down', 'up'].includes(action))
      throw new BadRequest('action must be one of: click, down, up');
    const clickCount = args.clickCount ?? 1;
    if (![1, 2, 3].includes(clickCount))
      throw new BadRequest('clickCount must be 1, 2 or 3');
    const modifiers = this.pointerModifiers(args);
    const waitUntil = args.waitUntil ?? undefined;
    if (
      waitUntil !== undefined &&
      ![
        'commit',
        'load',
        'domContentLoaded',
        'firstMeaningfulPaint',
        'firstContentfulPaint',
        'interactiveTime',
        'networkIdle',
        'networkAlmostIdle',
      ].includes(waitUntil)
    )
      throw new BadRequest(`Invalid waitUntil "${waitUntil}" for click`);
    const start = Date.now();
    const timeout = args.timeout ?? this.timeout;
    const timeoutError = () =>
      new Error(
        `Timeout of ${timeout.toLocaleString()}ms reached waiting for page navigation`,
      );
    const remaining = () => {
      if (waitUntil === undefined || timeout <= 0) return timeout;
      const left = timeout - (Date.now() - start);
      if (left <= 0) throw timeoutError();
      return left;
    };
    let cdp = args.cdp ?? this.mainCDP;
    let { x, y } = args;
    if (args.selector) {
      if (args.scroll)
        await this.scroll({
          ...args,
          selector: args.selector,
          ...(waitUntil !== undefined && { timeout: remaining() }),
        });
      const rect = await this.waitForSelector({
        ...args,
        selector: args.selector,
        cdp,
        timeout: args.wait
          ? waitUntil === undefined
            ? args.timeout
            : remaining()
          : waitUntil !== undefined && timeout > 0
            ? Math.min(100, remaining())
            : 100,
      });
      x = rect.x + rect.width / 2;
      y = rect.y + rect.height / 2;
      cdp = rect.cdp;
    }
    if (!Number.isFinite(x) || !Number.isFinite(y))
      throw new Error('click requires a selector or x and y');
    if (!args.selector && args.coordinates === 'screenshot') {
      const scale = await this.screenshotScale(cdp);
      x = x! / scale;
      y = y! / scale;
    }
    const budget = remaining();
    const abort = waitUntil === undefined ? undefined : new AbortController();
    const timer =
      abort && timeout > 0
        ? setTimeout(() => abort.abort(timeoutError()), budget)
        : undefined;
    const navigating =
      waitUntil === undefined
        ? undefined
        : this.waitForNavigation(waitUntil, budget, cdp);
    const pressing = this.inputDriver.click(cdp, x!, y!, abort?.signal, {
      action,
      button,
      clickCount,
      modifiers,
    });
    let navigation;
    try {
      [navigation] = await Promise.all([navigating, pressing]);
    } catch (error) {
      abort?.abort(error);
      await pressing.catch(() => {});
      throw error;
    } finally {
      clearTimeout(timer);
    }
    return {
      cdp,
      selector: args.selector,
      x,
      y,
      time: Date.now() - start,
      ...(navigation !== undefined && { navigation }),
    };
  }
  public async hover(
    args: Partial<ElementArgs> & PointerOptions & { x?: number; y?: number },
  ) {
    const start = Date.now();
    const modifiers = this.pointerModifiers(args);
    let cdp = args.cdp ?? this.mainCDP;
    let { x, y } = args;
    if (args.selector) {
      if (args.scroll) await this.scroll({ ...args, selector: args.selector });
      const rect = await this.waitForSelector({
        ...args,
        selector: args.selector,
        cdp,
        timeout: args.wait ? args.timeout : 100,
      });
      x = rect.x + rect.width / 2;
      y = rect.y + rect.height / 2;
      cdp = rect.cdp;
    }
    if (!Number.isFinite(x) || !Number.isFinite(y))
      throw new Error('hover requires a selector or x and y');
    if (!args.selector && args.coordinates === 'screenshot') {
      const scale = await this.screenshotScale(cdp);
      x = x! / scale;
      y = y! / scale;
    }
    await this.inputDriver.move(cdp, x!, y!, modifiers);
    return { cdp, selector: args.selector, x, y, time: Date.now() - start };
  }
  public async type(
    args: ElementArgs & {
      text: string;
      delay?: [] | [number] | [number, number];
      interactable?: boolean;
    },
  ) {
    const start = Date.now();
    const delay: [number, number] | undefined = args.delay?.length
      ? [args.delay[0]!, args.delay[1] ?? args.delay[0]!]
      : undefined;
    if (delay) {
      if (args.delay!.length > 2)
        throw new BadRequest('Typing delay requires a [min, max] range');
      delay.forEach(duration);
      delay.sort((a, b) => a - b);
    }
    const result = await this.click({
      ...args,
      checkInteractable: args.interactable ?? true,
    });
    await this.inputDriver.type(result.cdp, args.text, delay);
    return { ...result, text: args.text, time: Date.now() - start };
  }

  private mouseButton(button: MouseButton | null | undefined): MouseButton {
    const value = button ?? 'left';
    if (typeof value !== 'string' || !Object.hasOwn(mouseButtons, value))
      throw new BadRequest(
        'button must be one of: left, right, middle, back, forward',
      );
    return value;
  }

  private pointerModifiers({ coordinates, modifiers }: PointerOptions) {
    if (
      coordinates != null &&
      coordinates !== 'css' &&
      coordinates !== 'screenshot'
    )
      throw new BadRequest('coordinates must be one of: css, screenshot');
    let bits = this.heldModifiers;
    if (modifiers == null) return bits;
    if (
      !Array.isArray(modifiers) ||
      modifiers.some(
        (key) => typeof key !== 'string' || !Object.hasOwn(modifierKeys, key),
      )
    )
      throw new BadRequest(
        'modifiers must be one of: Alt, Control, Meta, Shift',
      );
    for (const key of modifiers) bits |= modifierKeys[key];
    return bits;
  }

  private async screenshotScale(cdp: Connection) {
    const { value } = await this.evaluateInternal({
      cdp,
      content: 'window.devicePixelRatio * (window.visualViewport?.scale ?? 1)',
    });
    return typeof value === 'number' && Number.isFinite(value) && value > 0
      ? value
      : 1;
  }

  public async drag(
    args: PointerOptions & { path: Point[]; button?: MouseButton | null },
  ) {
    const start = Date.now();
    if (
      !Array.isArray(args.path) ||
      args.path.length < 2 ||
      args.path.some(
        (point) => !Number.isFinite(point?.x) || !Number.isFinite(point?.y),
      )
    )
      throw new BadRequest(
        'path must be a list of at least two { x, y } points',
      );
    const button = this.mouseButton(args.button);
    const modifiers = this.pointerModifiers(args);
    const cdp = this.mainCDP;
    const scale =
      args.coordinates === 'screenshot' ? await this.screenshotScale(cdp) : 1;
    const [first, ...rest] = args.path.map(({ x, y }) => ({
      x: x / scale,
      y: y / scale,
    }));
    let current = first;
    await this.inputDriver.click(cdp, first.x, first.y, undefined, {
      action: 'down',
      button,
      modifiers,
    });
    try {
      for (const next of rest) {
        const { x, y } = current;
        for (let step = 1; step <= 5; step++) {
          current =
            step === 5
              ? next
              : {
                  x: x + ((next.x - x) * step) / 5,
                  y: y + ((next.y - y) * step) / 5,
                };
          await this.inputDriver.move(cdp, current.x, current.y, modifiers);
        }
      }
    } finally {
      // HTML drag and drop needs the repeated move before release.
      await this.inputDriver.click(cdp, current.x, current.y, undefined, {
        action: 'up',
        button,
        modifiers,
      });
    }
    return { ...current, time: Date.now() - start };
  }

  public async pointerPosition(): Promise<{
    x: number | null;
    y: number | null;
  }> {
    return this.pointers.get(this.mainCDP) ?? { x: null, y: null };
  }

  public async checkbox(args: ElementArgs & { checked?: boolean }) {
    const start = Date.now();
    const rect = await this.waitForSelector({
      ...args,
      timeout: args.wait ? args.timeout : 100,
    });
    const readChecked = () =>
      this.evaluateInternal({
        cdp: rect.cdp,
        timeout: args.timeout,
        content: `(() => { const el = ${this.selectorExpression(args.selector)}[0]; if (!el || el.tagName !== 'INPUT' || !['checkbox','radio'].includes(el.type)) throw new Error('Element must be a checkbox or a radio button'); return el.checked; })()`,
      });
    const { value: checked } = await readChecked();
    const target = args.checked ?? !checked;
    if (checked === target)
      return {
        selector: args.selector,
        x: rect.x + rect.width / 2,
        y: rect.y + rect.height / 2,
        time: Date.now() - start,
      };
    const result = await this.click({ ...args, cdp: rect.cdp });
    if ((await readChecked()).value !== target)
      throw new Error('Checked status did not change after clicking');
    return { ...result, time: Date.now() - start };
  }
  public async select(args: ElementArgs & { value: string | string[] }) {
    const start = Date.now();
    await this.waitForSelector({
      ...args,
      timeout: args.wait ? args.timeout : 100,
    });
    if (args.scroll) await this.scroll(args);
    const values = Array.isArray(args.value) ? args.value : [args.value];
    const cdp = args.cdp ?? this.mainCDP;
    const { value } = await this.evaluateInternal({
      cdp,
      content: `(() => {
      const el = ${this.selectorExpression(args.selector)}[0];
      if (!(el instanceof HTMLSelectElement)) throw new Error('Element is not a select');
      const values = new Set(${JSON.stringify(values)}); let chosen = false;
      if (values.size && ![...el.options].some(option => values.has(option.value))) throw new Error('No option matches the requested value');
      for (const option of el.options) { const selected = values.has(option.value) && (el.multiple || !chosen); option.selected = selected; if (selected) chosen = true; }
      if (!chosen) el.selectedIndex = -1;
      el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true}));
      return [...el.selectedOptions].map(o => o.value);
    })()`,
    });
    return { cdp, selector: args.selector, value, time: Date.now() - start };
  }
  public async scroll(
    args: Partial<ElementArgs> &
      PointerOptions & {
        x?: number;
        y?: number;
        deltaX?: number | null;
        deltaY?: number | null;
        throughPage?: boolean;
        direction?: 'up' | 'down' | 'left' | 'right';
      },
  ) {
    const start = Date.now();
    const cdp = args.cdp ?? this.mainCDP;
    if (args.deltaX != null || args.deltaY != null) {
      const deltaX = args.deltaX ?? 0;
      const deltaY = args.deltaY ?? 0;
      if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY))
        throw new BadRequest('deltaX and deltaY must be numbers');
      if (args.selector != null || args.throughPage)
        throw new BadRequest(
          'deltaX and deltaY must be used without selector or throughPage',
        );
      let { x, y } = args;
      if ((x == null) !== (y == null))
        throw new BadRequest('x and y must be given together');
      const modifiers = this.pointerModifiers(args);
      const pointer = this.pointers.get(cdp);
      if (x != null && y != null) {
        if (!Number.isFinite(x) || !Number.isFinite(y))
          throw new BadRequest('x and y must be numbers');
        if (args.coordinates === 'screenshot') {
          const scale = await this.screenshotScale(cdp);
          x /= scale;
          y /= scale;
        }
      } else if (pointer) {
        ({ x, y } = pointer);
      } else {
        const { cssVisualViewport } = await cdp.send('Page.getLayoutMetrics');
        x = cssVisualViewport.clientWidth / 2;
        y = cssVisualViewport.clientHeight / 2;
      }
      await this.inputDriver.move(cdp, x, y, modifiers);
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x,
        y,
        deltaX,
        deltaY,
        ...(modifiers && { modifiers }),
      });
      await pause(100);
      return { cdp, x, y, selector: args.selector, time: Date.now() - start };
    }
    if (
      args.throughPage &&
      (args.selector || args.x !== undefined || args.y !== undefined)
    )
      throw new Error(
        'throughPage cannot be combined with coordinates or selector',
      );
    const byDirection =
      !args.throughPage &&
      !args.selector &&
      args.x === undefined &&
      args.y === undefined &&
      args.direction;
    if (
      !args.throughPage &&
      !args.selector &&
      args.x === undefined &&
      args.y === undefined &&
      !args.direction
    )
      throw new Error('scroll requires coordinates or selector');
    if (args.selector)
      await this.waitForSelector({
        ...args,
        selector: args.selector,
        timeout: args.wait ? args.timeout : 100,
      });
    await this.evaluateInternal({
      cdp,
      timeout: args.timeout,
      content: args.selector
        ? `${this.selectorExpression(args.selector)}[0].scrollIntoView({block:'center',inline:'center'})`
        : args.throughPage
          ? `(async() => { const deadline = Date.now() + ${args.timeout ?? this.timeout}; try { for (let y=0; y < (document.documentElement?.scrollHeight ?? 0) && Date.now() < deadline; y += Math.max(1, innerHeight)) { window.scrollTo(0,y); await new Promise(r => setTimeout(r,50)); } } finally { window.scrollTo(0,0); } })()`
          : byDirection
            ? `window.scrollBy(${byDirection === 'left' ? '-innerWidth' : byDirection === 'right' ? 'innerWidth' : '0'},${byDirection === 'up' ? '-innerHeight' : byDirection === 'down' ? 'innerHeight' : '0'})`
            : `window.scrollTo(${args.x ?? 0},${args.y ?? 0})`,
    });
    // Allow the composited surface to catch up before a following capture.
    if (args.selector) await pause(100);
    return {
      cdp,
      x: args.x,
      y: args.y,
      selector: args.selector,
      time: Date.now() - start,
    };
  }

  private async read(args: ReadArgs, mode: 'html' | 'text'): Promise<string> {
    const regexes = args.clean?.removeRegex
      ? args.clean.regexes.map((pattern) =>
          compileRE2(pattern, RE2JS.CASE_INSENSITIVE),
        )
      : [];
    const selector = args.selector ?? 'html';
    const query = this.selectorExpression(selector);
    await this.waitForSelector({ ...args, selector });
    const { value } = await this.evaluate({
      cdp: args.cdp,
      timeout: args.timeout,
      content: `(() => {
      const source = ${mode === 'html' && !args.selector ? 'document' : `${query}[0]`};
      const clean = ${JSON.stringify(args.clean ?? null)};
      if (${mode === 'text'}) {
        if (!clean?.removeNonTextNodes || !clean.selectors.length) return source.innerText ?? source.textContent ?? '';
        if (getComputedStyle(source).display === 'none') {
          const root = document.implementation.createHTMLDocument('').importNode(source, true);
          for (const selector of clean.selectors) for (const node of root.querySelectorAll(selector)) node.remove();
          return root.textContent;
        }
        let output = '', breaks = 0, preserved = false;
        const newline = (count = 1) => {
          if (!preserved) output = output.replace(/[ \\t]+$/, '');
          breaks = Math.max(breaks, count);
        };
        const append = (text, pre = false) => {
          if (!pre) {
            text = text.replace(/[ \\t\\n\\r\\f]+/g, ' ');
            if (breaks || !output || /[ \\t\\n\\r\\f]$/.test(output)) text = text.replace(/^ +/, '');
          }
          if (!text) return;
          if (breaks && output) output += '\\n'.repeat(breaks);
          breaks = 0; output += text; preserved = pre;
        };
        const visit = (node) => {
          if (node.nodeType === Node.TEXT_NODE) {
            const style = getComputedStyle(node.parentElement);
            if (style.visibility !== 'visible') return;
            const range = document.createRange(); range.selectNodeContents(node);
            if (![...range.getClientRects()].some(rect => rect.width && rect.height)) return;
            let text = node.textContent;
            if (style.textTransform === 'uppercase') text = text.toUpperCase();
            if (style.textTransform === 'lowercase') text = text.toLowerCase();
            if (style.textTransform === 'capitalize') text = text.replace(/\\b\\w/g, char => char.toUpperCase());
            append(text, /^(pre|break-spaces)/.test(style.whiteSpace)); return;
          }
          if (node.nodeType !== Node.ELEMENT_NODE) return;
          if (node !== source && clean.selectors.some(selector => node.matches(selector))) return;
          const style = getComputedStyle(node);
          if (style.display === 'none' || style.contentVisibility === 'hidden') return;
          if (node.tagName === 'OPTION') { newline(); append(node.textContent); newline(); return; }
          if (node.tagName === 'BR') { if (style.visibility === 'visible') append('\\n', true); return; }
          const cell = style.display === 'table-cell';
          const block = !cell && !['inline', 'inline-block', 'inline-flex', 'inline-grid', 'contents'].includes(style.display);
          const count = node.tagName === 'P' ? 2 : 1;
          if (block) newline(count);
          if (node.tagName === 'DETAILS' && !node.open) {
            const summary = [...node.children].find(child => child.tagName === 'SUMMARY');
            if (summary) visit(summary);
          } else for (const child of node.childNodes) visit(child);
          if (cell && node.nextElementSibling) append('\\t', true);
          if (block) newline(count);
        };
        visit(source);
        return output;
      }
      const root = ${!!(args.clean || args.rewrite)}
        ? (source.nodeType === Node.DOCUMENT_NODE ? source.cloneNode(true) : document.implementation.createHTMLDocument('').importNode(source, true))
        : source;
      const rewrite = ${JSON.stringify(args.rewrite ?? null)};
      if (rewrite) {
        const paths = new Map(rewrite.resources.map(r => [r.url, r.path]));
        const replace = raw => {
          try { return paths.get(new URL(raw, rewrite.baseURL).href) ?? raw; }
          catch { return raw; }
        };
        for (const el of root.querySelectorAll('[src],[href],[srcset]')) for (const name of ['src','href','srcset']) {
          const raw = el.getAttribute(name); if (!raw) continue;
          const value = name === 'srcset' ? raw.split(',').map(candidate => {
            const parts = candidate.trim().split(/\\s+/);
            if (parts[0]) parts[0] = replace(parts[0]);
            return parts.join(' ');
          }).join(', ') : replace(raw);
          el.setAttribute(name, value);
        }
      }
      if (clean?.removeNonTextNodes) for (const sel of clean.selectors) for (const el of root.querySelectorAll(sel)) el.remove();
      if (clean?.removeAttributes) for (const el of root.querySelectorAll('*')) for (const attr of [...el.attributes]) {
        const listed = clean.attributes?.includes(attr.name) ?? false;
        if (!clean.attributes || (clean.mode === 'ALLOW' ? !listed : listed)) el.removeAttribute(attr.name);
      }
      return root.nodeType === Node.ELEMENT_NODE ? root.innerHTML : [...root.childNodes].map(node => node === root.documentElement ? node.outerHTML : new XMLSerializer().serializeToString(node)).join('');
    })()`,
    });
    return regexes.reduce(
      (text, regex) => regex.matcher(text).replaceAll(' '),
      value as string,
    );
  }
  public async html(args: ReadArgs = {}) {
    const start = Date.now();
    return { html: await this.read(args, 'html'), time: Date.now() - start };
  }
  public async text(args: ReadArgs = {}) {
    const start = Date.now();
    return { text: await this.read(args, 'text'), time: Date.now() - start };
  }
  public async markdown(args: ReadArgs = {}) {
    const start = Date.now();
    const { html } = await this.html(args);
    const markdown = new TurndownService()
      .remove(['script', 'style', 'noscript', 'iframe'])
      .turndown(html)
      .trim();
    return { markdown, time: Date.now() - start };
  }

  public waitForNavigation(
    waitUntil: WaitUntil = 'load',
    timeout = this.timeout,
    cdp = this.mainCDP,
  ): Promise<{
    ip: string | null;
    port: number | null;
    url: string | null;
    text: string | null;
    status: number | null;
    time: number;
    rejected?: boolean;
  }> {
    return this.waitForDocument(waitUntil, timeout, cdp);
  }
  protected async waitForDocument(
    waitUntil: WaitUntil,
    timeout: number,
    cdp: Connection,
    documentOpen = false,
    currentDocument = false,
  ): ReturnType<BQLBrowserAPI['waitForNavigation']> {
    duration(timeout);
    const start = Date.now();
    const waits = (Array.isArray(waitUntil) ? waitUntil : [waitUntil]).map(
      (w) => w.toLowerCase(),
    );
    const navigation$ = new Observable<
      ReturnType<BQLBrowserAPI['waitForNavigation']>
    >((subscriber) => {
      if (this.closed) {
        subscriber.error(new Error('Browser is no longer running'));
        return;
      }
      let frame = currentDocument ? this.currentFrames.get(cdp) : undefined;
      let opened = !documentOpen;
      let graceTimer: ReturnType<typeof setTimeout> | undefined;
      let quietTimer: ReturnType<typeof setTimeout> | undefined;
      let graceLoader: string | undefined;
      let relaxed = false;
      let settled = false;
      const seen = new Map<string, Set<string>>();
      const cached = currentDocument
        ? this.currentLifecycle.get(cdp)
        : undefined;
      if (cached && cached.loaderId === frame?.loaderId)
        seen.set(cached.loaderId, new Set(cached.events));
      const documents = new Map<string, Protocol.Network.Response>();
      const listeners = new Subscription();
      const cleanup = () => {
        clearTimeout(graceTimer);
        clearTimeout(quietTimer);
        listeners.unsubscribe();
      };
      const failed = (error: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        subscriber.error(error);
      };
      const closed = () => failed(new Error('Browser is no longer running'));
      const finish = (url: string, loader?: string) => {
        if (settled) return;
        settled = true;
        cleanup();
        const record = loader
          ? [...this.responses.values()].find(
              (r) => r.loaderId === loader && r.type === 'document',
            )
          : undefined;
        const metadata = record
          ? this.responseMetadata.get(record.id)?.pending
          : undefined;
        const rejected =
          this.rejectedDocuments.has(cdp) ||
          this.rules.some(
            (rule) =>
              rule.decision.method === 'Fetch.failRequest' &&
              matches({ url, method: 'GET', type: 'Document' }, rule.filter),
          );
        const error = rejected || url.startsWith('chrome-error:');
        const ready = metadata
          ? bounded(
              metadata.ready,
              timeout ? Math.max(1, timeout - (Date.now() - start)) : 0,
              'Response metadata',
            ).catch(() => undefined)
          : Promise.resolve();
        subscriber.next(
          ready.then(() => {
            if (this.closed) throw new Error('Browser is no longer running');
            const r =
              record?.response ?? (loader ? documents.get(loader) : undefined);
            return {
              ip: error ? null : (r?.remoteIPAddress ?? null),
              port: error ? null : (r?.remotePort ?? null),
              url,
              text: error ? null : r?.statusText || 'ok',
              status: error ? null : (r?.status ?? 200),
              time: Date.now() - start,
              rejected,
            };
          }),
        );
      };
      const check = () => {
        if (settled || !frame || !opened) return;
        const events = seen.get(frame.loaderId) ?? new Set<string>();
        if (graceLoader !== frame.loaderId) {
          clearTimeout(graceTimer);
          clearTimeout(quietTimer);
          graceLoader = undefined;
          relaxed = false;
        }
        if (
          !graceLoader &&
          waits.some((w) => w === 'networkidle' || w === 'networkidle0') &&
          events.has('networkalmostidle')
        ) {
          graceLoader = frame.loaderId;
          const settle = () => {
            relaxed = true;
            check();
          };
          graceTimer = setTimeout(
            settle,
            Math.min(
              30_000,
              timeout
                ? Math.max(0, timeout - (Date.now() - start)) / 2
                : 30_000,
            ),
          );
          progress();
        }
        if (
          waits.every(
            (w) =>
              w === 'commit' ||
              ((w === 'networkidle' || w === 'networkidle0') &&
                relaxed &&
                events.has('networkalmostidle')) ||
              events.has(
                w === 'networkidle0'
                  ? 'networkidle'
                  : w === 'networkidle2'
                    ? 'networkalmostidle'
                    : w,
              ),
          )
        )
          finish(frame.url, frame.loaderId);
      };
      const progress = () => {
        if (settled) return;
        clearTimeout(quietTimer);
        if (graceLoader && !this.pendingRequests.get(cdp)?.size) {
          quietTimer = setTimeout(() => {
            relaxed = true;
            check();
          }, 1000);
        }
      };
      const navigated = (e: Protocol.Page.FrameNavigatedEvent) => {
        if (!e.frame.parentId && opened) {
          frame = e.frame;
          if (e.type === 'BackForwardCacheRestore') {
            seen.set(frame.loaderId, new Set(restoredLifecycleEvents));
          }
          check();
        }
      };
      const lifecycle = (e: Protocol.Page.LifecycleEventEvent) => {
        if (
          e.frameId !== (frame ?? this.currentFrames.get(cdp))?.id &&
          (frame || this.currentFrames.has(cdp))
        )
          return;
        if (documentOpen && e.name === 'init') {
          const current = this.currentFrames.get(cdp);
          if (!current) return;
          frame = { ...current, loaderId: e.loaderId };
          opened = true;
          seen.delete(e.loaderId);
        }
        const events = seen.get(e.loaderId) ?? new Set<string>();
        events.add(e.name.toLowerCase().replace('candidate', ''));
        seen.set(e.loaderId, events);
        check();
      };
      const response = (e: Protocol.Network.ResponseReceivedEvent) => {
        if (e.type !== 'Document') return;
        documents.set(e.loaderId, e.response);
        const contentType =
          e.response.mimeType ??
          Object.entries(e.response.headers ?? {}).find(
            ([name]) => name.toLowerCase() === 'content-type',
          )?.[1];
        if (
          e.frameId === (frame ?? this.currentFrames.get(cdp))?.id &&
          contentType?.toLowerCase().includes('application/pdf')
        ) {
          finish(e.response.url, e.loaderId);
        }
      };
      const documentRejected = (target: Connection, url: string) => {
        if (target === cdp) finish(url);
      };
      const event$ = <K extends keyof CDPSessionEvents>(name: K) =>
        fromEventPattern<CDPSessionEvents[K]>(
          (handler) => cdp.on(name, handler),
          (handler) => cdp.off(name, handler),
        );
      listeners.add(
        merge(
          event$('Page.frameNavigated').pipe(tap(navigated)),
          event$('Page.lifecycleEvent').pipe(tap(lifecycle)),
          event$('Network.responseReceived').pipe(tap(response)),
          merge(
            event$('Network.dataReceived'),
            event$('Network.loadingFinished'),
            event$('Network.loadingFailed'),
            fromEvent(this.events, 'network-change'),
          ).pipe(tap(progress)),
          fromEvent(this.events, 'close').pipe(tap(closed)),
          fromEvent(this.events, 'failure').pipe(tap(failed)),
          fromEvent<[Connection, string]>(
            this.events,
            'document-rejected',
          ).pipe(tap(([target, url]) => documentRejected(target, url))),
        ).subscribe({ error: failed }),
      );
      if (currentDocument) check();
      return () => {
        settled = true;
        cleanup();
      };
    });
    return firstValueFrom(
      timeout
        ? navigation$.pipe(
            throwTimeout({
              first: timeout,
              with: () =>
                throwError(
                  () => new Timeout(`Navigation timed out after ${timeout}ms`),
                ),
            }),
          )
        : navigation$,
    );
  }
  private resetNetwork(preserveRecords = false) {
    if (!preserveRecords) {
      this.requests.clear();
      this.responses.clear();
      this.failedRequests.clear();
      this.networkOwners.clear();
    }
    this.earlyInterceptions.delete(this.mainCDP);
    this.clearResponseMetadata();
    for (const id of this.responseOrigins.keys())
      this.dropResponseOrigin(id, true);
    this.inflight.clear();
    this.pendingRequests.get(this.mainCDP)?.clear();
    this.rejectedDocuments.clear();
    this.events.emit('network-change');
  }

  protected isIntentionalResource(resource: {
    url: string;
    method: string;
    type: string;
  }): boolean {
    return this.rules.some(
      ({ filter, decision }) =>
        (decision.method === 'Fetch.failRequest' ||
          decision.method === 'Fetch.fulfillRequest') &&
        matches(resource, filter),
    );
  }

  public failedSubResources(): { total: number; stylesheets: number } {
    const failed = new Map<string, NetworkRecord>();
    for (const id of this.failedRequests) {
      const request = this.requests.get(id);
      if (request) failed.set(id, request);
    }
    // Responses are recorded before extra-info arrives, so pending HTTP errors
    // are counted too, without counting the same request twice.
    for (const [id, response] of this.responses) {
      if ((response.status ?? 0) >= 400) failed.set(id, response);
    }
    let total = 0;
    let stylesheets = 0;
    for (const resource of failed.values()) {
      if (
        resource.type === 'document' ||
        this.intentionalInterceptions.has(resource) ||
        this.isIntentionalResource(resource)
      )
        continue;
      total++;
      if (resource.type === 'stylesheet') stylesheets++;
    }
    return { total, stylesheets };
  }

  private async navigate(
    command: 'Page.navigate' | 'Page.reload' | 'Page.navigateToHistoryEntry',
    params:
      | Protocol.Page.NavigateRequest
      | Protocol.Page.ReloadRequest
      | Protocol.Page.NavigateToHistoryEntryRequest,
    args: { waitUntil?: WaitUntil; timeout?: number },
    url?: string,
  ) {
    if (this.closed) throw new Error('Browser is no longer running');
    if (url) await this.assertNavigationAllowed(url);
    await this.beforeNavigate(url);
    this.resetNetwork(command !== 'Page.navigate');
    this.navigationError = null;
    const cdp = this.mainCDP;
    let errorText: string | null = null;
    let timedOut = false;
    const waiting = this.waitForNavigation(args.waitUntil, args.timeout).catch(
      (error: unknown) => {
        if (error instanceof Timeout) {
          timedOut = true;
          void cdp.send('Page.stopLoading').catch(() => {});
        }
        throw error;
      },
    );
    const sent = cdp
      .send(command, params)
      .then((r) => {
        if (timedOut || !r || !('errorText' in r) || !r.errorText) return false;
        const intentional =
          this.rejectedDocuments.has(this.mainCDP) ||
          (!!url &&
            this.rules.some(
              (rule) =>
                rule.decision.method === 'Fetch.failRequest' &&
                matches({ url, method: 'GET', type: 'Document' }, rule.filter),
            ));
        errorText = r.errorText;
        if (!intentional) this.onNavigationError(r.errorText);
        return intentional;
      })
      .catch((error: unknown) => {
        if (timedOut) return false;
        this.events.emit('failure', error);
        throw error;
      });
    const [result, intentional] = await Promise.all([waiting, sent]);
    if (intentional)
      Object.assign(result, {
        rejected: true,
        status: null,
        text: null,
        ip: null,
        port: null,
      });
    this.navigationError =
      result.status == null && !result.rejected ? errorText : null;
    await this.afterNavigate(result);
    return result;
  }

  protected onNavigationError(errorText: string): void {
    throw new Error(errorText);
  }

  public lastNavigationError(): string | null {
    return this.navigationError;
  }

  public goto({
    url,
    referer,
    referrerPolicy,
    ...args
  }: {
    url: string;
    waitUntil?: WaitUntil;
    timeout?: number;
    referer?: string;
    referrerPolicy?: string;
  }) {
    return this.navigate(
      'Page.navigate',
      {
        url,
        referrer: referer,
        ...(referrerPolicy
          ? {
              referrerPolicy: referrerPolicy.replace(/-./g, (m) =>
                m[1].toUpperCase(),
              ) as Protocol.Page.ReferrerPolicy,
            }
          : {}),
      },
      args,
      url,
    );
  }
  public reload(args: {
    waitUntil?: WaitUntil;
    timeout?: number;
  }): Promise<Awaited<ReturnType<BQLBrowserAPI['waitForNavigation']>> | null> {
    return this.navigate('Page.reload', {}, args);
  }
  protected async history(
    delta: number,
    args: { waitUntil?: WaitUntil; timeout?: number },
  ) {
    const history = await this.mainCDP.send('Page.getNavigationHistory');
    const entry = history.entries[history.currentIndex + delta];
    return entry
      ? this.navigate(
          'Page.navigateToHistoryEntry',
          { entryId: entry.id },
          args,
          entry.url,
        )
      : null;
  }
  public back(args: { waitUntil?: WaitUntil; timeout?: number }) {
    return this.history(-1, args);
  }
  public forward(args: { waitUntil?: WaitUntil; timeout?: number }) {
    return this.history(1, args);
  }
  public async content({
    html,
    cdp = this.mainCDP,
    timeout = this.timeout,
    waitUntil = 'load',
  }: {
    html: string;
    cdp?: Connection;
    timeout?: number;
    waitUntil?: WaitUntil;
  }) {
    const start = Date.now();
    await this.beforeNavigate();
    const { frameTree } = await cdp.send('Page.getFrameTree');
    this.currentFrames.set(cdp, frameTree.frame);
    this.resetNetwork();
    const waiting = this.waitForDocument(waitUntil, timeout, cdp, true);
    const set = cdp
      .send('Page.setDocumentContent', { frameId: frameTree.frame.id, html })
      .catch((error: unknown) => {
        this.events.emit('failure', error);
        throw error;
      });
    await Promise.all([waiting, set]);
    const { value: url } = await this.evaluateInternal({
      cdp,
      content: 'location.href',
    });
    const result = { url, status: 200, time: Date.now() - start };
    await this.afterNavigate(result);
    return result;
  }

  public async cookies({
    cookies,
    cdp = this.mainCDP,
  }: {
    cookies?: Array<
      Omit<Protocol.Network.CookieParam, 'partitionKey'> & {
        partitionKey?: { sourceOrigin: string; hasCrossSiteAncestor?: boolean };
      }
    >;
    cdp?: Connection;
  } = {}) {
    const start = Date.now();
    const { value: location } = await this.evaluate({
      cdp,
      content:
        '({url:location.href,domain:location.hostname,path:location.pathname})',
    });
    const urls = new Set<string>([location.url]);
    if (cookies?.length) {
      for (const cookie of cookies)
        if (
          !cookie.name ||
          cookie.value === undefined ||
          (!cookie.url && !cookie.domain)
        )
          throw new Error('Cookie name, value, and URL or domain are required');
      const items = cookies.map((cookie) => {
        if (cookie.url) urls.add(cookie.url);
        else
          for (const scheme of ['http', 'https'])
            urls.add(
              `${scheme}://${cookie.domain!.replace(/^\./, '')}${cookie.path ?? '/'}`,
            );
        return {
          ...cookie,
          partitionKey: cookie.partitionKey
            ? {
                topLevelSite: cookie.partitionKey.sourceOrigin,
                hasCrossSiteAncestor:
                  cookie.partitionKey.hasCrossSiteAncestor ?? false,
              }
            : undefined,
        };
      });
      for (const cookie of items)
        await cdp.send('Network.deleteCookies', {
          name: cookie.name,
          url: cookie.url,
          domain: cookie.domain,
          path: cookie.path,
          partitionKey: cookie.partitionKey,
        });
      await cdp.send('Network.setCookies', { cookies: items });
    }
    const result = await cdp.send('Network.getCookies', { urls: [...urls] });
    return {
      cookies: result.cookies.map((cookie) => ({
        name: cookie.name,
        value: cookie.value,
        url: cookie.domain
          ? `${cookie.secure ? 'https' : 'http'}://${cookie.domain.replace(/^\./, '')}${cookie.path || '/'}`
          : location.url,
        domain: cookie.domain || location.domain,
        path: cookie.path || location.path,
        expires: cookie.expires,
        secure: cookie.secure || false,
        httpOnly: cookie.httpOnly || false,
        sameSite: cookie.sameSite,
      })),
      time: Date.now() - start,
    };
  }
  public async setExtraHTTPHeaders({
    headers,
  }: {
    headers: Record<string, string> | Array<{ name: string; value: string }>;
  }) {
    const start = Date.now();
    this.headers = Array.isArray(headers)
      ? Object.fromEntries(headers.map((h) => [h.name, h.value]))
      : headers;
    await this.mainCDP.send('Network.setExtraHTTPHeaders', {
      headers: this.headers,
    });
    return {
      headers: Object.entries(this.headers).map(([name, value]) => ({
        name,
        value,
      })),
      time: Date.now() - start,
    };
  }
  public async userAgent({ userAgent }: { userAgent: string }) {
    const start = Date.now();
    this.userAgentValue = userAgent;
    await this.applyUserAgent(this.mainCDP, userAgent);
    return { userAgent, time: Date.now() - start };
  }
  public async authenticate({
    username,
    password,
    origin,
  }: {
    username: string;
    password: string;
    origin?: string;
  }) {
    const start = Date.now();
    if (origin !== undefined) {
      let parsed: URL;
      try {
        parsed = new URL(origin);
      } catch {
        throw new Error('Invalid HTTP origin');
      }
      if (
        !['http:', 'https:'].includes(parsed.protocol) ||
        parsed.username ||
        parsed.password ||
        parsed.pathname !== '/' ||
        parsed.search ||
        parsed.hash
      )
        throw new Error('Invalid HTTP origin');
      origin = parsed.origin;
    }
    this.httpAuth = { username, password, origin };
    this.authChallenges = new WeakMap();
    await this.configureFetch(this.mainCDP);
    return { status: null, text: null, url: null, time: Date.now() - start };
  }
  public async javaScriptEnabled({
    enabled = true,
    cdp = this.mainCDP,
  }: {
    enabled?: boolean;
    cdp?: Connection;
  }) {
    const start = Date.now();
    this.jsEnabled = enabled;
    await cdp.send('Emulation.setScriptExecutionDisabled', { value: !enabled });
    return { enabled, time: Date.now() - start };
  }
  public async viewport({
    width,
    height,
    deviceScaleFactor = 1,
    mobile = false,
    hasTouch = false,
    landscape = false,
    maxTouchPoints = 1,
  }: {
    width: number;
    height: number;
    deviceScaleFactor?: number;
    mobile?: boolean;
    hasTouch?: boolean;
    landscape?: boolean;
    maxTouchPoints?: number;
  }) {
    const start = Date.now();
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < 1 ||
      height < 1 ||
      !Number.isFinite(deviceScaleFactor) ||
      deviceScaleFactor < 0
    )
      throw new Error('Invalid viewport dimensions');
    width = Math.floor(width);
    height = Math.floor(height);
    const metrics: Protocol.Emulation.SetDeviceMetricsOverrideRequest = {
      width,
      height,
      deviceScaleFactor,
      mobile,
      screenOrientation: {
        type: landscape ? 'landscapePrimary' : 'portraitPrimary',
        angle: landscape ? 90 : 0,
      },
    };
    const touch: Protocol.Emulation.SetTouchEmulationEnabledRequest = {
      enabled: hasTouch,
      maxTouchPoints,
    };
    await this.mainCDP.send('Emulation.setDeviceMetricsOverride', metrics);
    await this.mainCDP.send('Emulation.setTouchEmulationEnabled', touch);
    this.viewportOverride = { metrics, touch };
    return {
      width,
      height,
      deviceScaleFactor,
      mobile,
      hasTouch,
      landscape,
      time: Date.now() - start,
    };
  }
  public async emulateMediaType({
    type,
    cdp = this.mainCDP,
  }: {
    type: 'screen' | 'print';
    cdp?: Connection;
  }) {
    const start = Date.now();
    this.mediaType = type;
    await cdp.send('Emulation.setEmulatedMedia', { media: type });
    return { type, time: Date.now() - start };
  }

  private async captureThroughNavigation<T>(
    send: (assertCurrent: () => void) => Promise<T>,
    timeout: number,
    label: string,
    cdp: Connection,
  ): Promise<T> {
    const start = Date.now();
    const remaining = () => Math.max(0, timeout - (Date.now() - start));
    const expired = () =>
      new Timeout(
        `Timeout of ${timeout}ms reached while capturing ${label.toLowerCase()}`,
      );
    let generation = 0;
    let finished = false;
    let signalSwap!: () => void;
    const swapped = new Promise<never>((_, reject) => {
      signalSwap = () => reject(new Error('Capture document changed'));
    });
    void swapped.catch(() => undefined);
    const navigated = (event: Protocol.Page.FrameNavigatedEvent) => {
      if (event.frame.parentId) return;
      generation++;
      signalSwap();
    };
    const attempt = () => {
      const initialGeneration = generation;
      return send(() => {
        if (finished || !remaining()) throw expired();
        if (generation !== initialGeneration)
          throw new Error('Capture document changed');
      });
    };
    cdp.on('Page.frameNavigated', navigated);
    try {
      const pending = attempt();
      let checkpointExpired = false;
      let checkpoint: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          pending,
          new Promise<never>((_, reject) => {
            checkpoint = setTimeout(
              () => {
                checkpointExpired = true;
                reject(expired());
              },
              Math.min(5000, timeout),
            );
          }),
        ]);
      } catch (error) {
        if (!generation && checkpointExpired) {
          if (!remaining()) throw expired();
          try {
            return await bounded(
              Promise.race([pending, swapped]),
              remaining(),
              label,
              expired,
            );
          } catch (failure) {
            if (!generation) throw failure;
          }
        } else if (!generation) throw error;
      } finally {
        clearTimeout(checkpoint);
      }
      if (!remaining()) throw expired();
      const settleWindow = Math.min(5000, remaining());
      await bounded(
        this.waitForNavigation('domContentLoaded', settleWindow, cdp),
        settleWindow,
        label,
      ).catch(() => undefined);
      if (!remaining()) throw expired();
      return await bounded(attempt(), remaining(), label, expired);
    } finally {
      finished = true;
      cdp.off('Page.frameNavigated', navigated);
    }
  }

  public async screenshot({
    selector,
    options = {},
    cdp = this.mainCDP,
  }: {
    selector?: string;
    options?: {
      type?: 'png' | 'jpeg' | 'webp';
      quality?: number;
      fullPage?: boolean;
      omitBackground?: boolean;
      clip?: {
        x?: number;
        y?: number;
        width?: number;
        height?: number;
        scale?: number;
      };
      captureBeyondViewport?: boolean;
      fromSurface?: boolean;
      optimizeForSpeed?: boolean;
      timeout?: number;
      waitForImages?: boolean;
    };
    cdp?: Connection;
  } = {}) {
    const start = Date.now();
    duration(options.timeout ?? this.timeout);
    await this.beforeCapture();
    if (
      options.quality !== undefined &&
      (!Number.isFinite(options.quality) ||
        options.quality < 0 ||
        options.quality > 100 ||
        !['jpeg', 'webp'].includes(options.type ?? 'png'))
    )
      throw new BadRequest(
        'Screenshot quality must be between 0 and 100 for jpeg or webp',
      );
    if (
      options.clip &&
      (['width', 'height'] as const).some(
        (key) =>
          !(selector && options.clip![key] === undefined) &&
          (!Number.isFinite(options.clip![key]) || options.clip![key]! <= 0),
      )
    )
      throw new BadRequest('Invalid screenshot clip');
    if ((selector || options.clip) && options.fullPage)
      throw new BadRequest('selector or clip and fullPage are exclusive');
    if (options.waitForImages) await this.waitForImages(cdp, options.timeout);
    let clip: Protocol.Page.Viewport | undefined =
      options.clip && !selector
        ? {
            x: options.clip.x!,
            y: options.clip.y!,
            width: options.clip.width!,
            height: options.clip.height!,
            scale: options.clip.scale ?? 1,
          }
        : undefined;
    const captureBeyondViewport =
      selector || options.clip || options.fullPage
        ? (options.captureBeyondViewport ?? true)
        : false;
    if (selector) {
      const deadline =
        Date.now() + Math.min(options.timeout || this.timeout, this.timeout);
      const remaining = () => {
        const time = deadline - Date.now();
        if (time <= 0) throw new Error('Screenshot selector timed out');
        return time;
      };
      await this.waitForSelector({
        selector,
        cdp,
        visible: true,
        timeout: remaining(),
      });
      await this.scroll({ selector, cdp, timeout: remaining() });
      const rect = await this.waitForSelector({
        selector,
        cdp,
        visible: true,
        timeout: remaining(),
      });
      const metrics =
        rect.documentX === undefined || rect.documentY === undefined
          ? await cdp.send('Page.getLayoutMetrics')
          : undefined;
      const viewport = metrics?.cssVisualViewport ?? metrics?.cssLayoutViewport;
      clip = {
        x:
          (rect.documentX ?? rect.x + viewport!.pageX) + (options.clip?.x ?? 0),
        y:
          (rect.documentY ?? rect.y + viewport!.pageY) + (options.clip?.y ?? 0),
        width: options.clip?.width ?? rect.width,
        height: options.clip?.height ?? rect.height,
        scale: options.clip?.scale ?? 1,
      };
    }
    if (clip && !captureBeyondViewport) {
      const metrics = await cdp.send('Page.getLayoutMetrics');
      const viewport = metrics.cssVisualViewport ?? metrics.cssLayoutViewport;
      const x = Math.max(clip.x, viewport.pageX);
      const y = Math.max(clip.y, viewport.pageY);
      clip = {
        ...clip,
        x,
        y,
        width: Math.max(
          0,
          Math.min(clip.x + clip.width, viewport.pageX + viewport.clientWidth) -
            x,
        ),
        height: Math.max(
          0,
          Math.min(
            clip.y + clip.height,
            viewport.pageY + viewport.clientHeight,
          ) - y,
        ),
      };
    }
    if (
      clip &&
      (!Number.isFinite(clip.x) ||
        !Number.isFinite(clip.y) ||
        !Number.isFinite(clip.width * clip.scale) ||
        !Number.isFinite(clip.height * clip.scale) ||
        clip.width * clip.scale < 1 ||
        clip.height * clip.scale < 1)
    )
      throw new BadRequest('Invalid screenshot clip');
    const omitBackground =
      options.omitBackground && (options.type ?? 'png') !== 'jpeg';
    if (omitBackground)
      await cdp.send('Emulation.setDefaultBackgroundColorOverride', {
        color: { r: 0, g: 0, b: 0, a: 0 },
      });
    let restoreViewport: (() => Promise<void>) | undefined;
    try {
      if (options.fullPage && !captureBeyondViewport) {
        const { cssContentSize } = await cdp.send('Page.getLayoutMetrics');
        const prior = this.getCaptureViewportState();
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          ...prior.metrics,
          width: Math.ceil(cssContentSize.width),
          height: Math.ceil(cssContentSize.height),
          screenWidth: Math.ceil(cssContentSize.width),
          screenHeight: Math.ceil(cssContentSize.height),
          deviceScaleFactor: prior.metrics?.deviceScaleFactor ?? 1,
          mobile: prior.metrics?.mobile ?? false,
        });
        restoreViewport = async () => {
          if (prior.metrics) {
            await cdp.send('Emulation.setDeviceMetricsOverride', prior.metrics);
            if (prior.touch)
              await cdp.send('Emulation.setTouchEmulationEnabled', prior.touch);
          } else await cdp.send('Emulation.clearDeviceMetricsOverride');
        };
      }
      await cdp.send('Page.bringToFront');
      const { data } = await this.captureThroughNavigation(
        async (assertCurrent) => {
          if ((options.fromSurface ?? true) && captureBeyondViewport) {
            const { frameTree } = await cdp.send('Page.getFrameTree');
            assertCurrent();
            const { executionContextId } = await cdp.send(
              'Page.createIsolatedWorld',
              {
                frameId: frameTree.frame.id,
                worldName: 'browserless-screenshot',
              },
            );
            assertCurrent();
            const result = await cdp.send('Runtime.evaluate', {
              contextId: executionContextId,
              expression:
                'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
              awaitPromise: true,
            });
            if (result.exceptionDetails)
              throw new Error('Unable to prepare screenshot paint');
          }
          assertCurrent();
          return cdp.send('Page.captureScreenshot', {
            format: options.type ?? 'png',
            quality:
              options.quality === undefined
                ? undefined
                : Math.round(options.quality),
            ...(clip ? { clip } : {}),
            captureBeyondViewport,
            fromSurface: options.fromSurface ?? true,
            optimizeForSpeed: options.optimizeForSpeed ?? false,
          });
        },
        options.timeout || this.timeout,
        'Screenshot',
        cdp,
      );
      return {
        base64: data,
        format: options.type ?? 'png',
        time: Date.now() - start,
      };
    } finally {
      await restoreViewport?.().catch(() =>
        this.logger.warn?.('Failed to restore capture viewport'),
      );
      if (omitBackground)
        await cdp
          .send('Emulation.setDefaultBackgroundColorOverride')
          .catch(() =>
            this.logger.warn?.('Failed to restore screenshot background'),
          );
    }
  }
  public async pdf({
    options = {},
    cdp = this.mainCDP,
  }: { options?: PDFOptionsInput; cdp?: Connection } = {}) {
    const start = Date.now();
    duration(options.timeout ?? this.timeout);
    await this.beforeCapture();
    if (options.waitForFonts)
      await this.evaluateInternal({
        cdp,
        timeout: options.timeout,
        content: 'document.fonts.ready.then(() => true)',
      });
    if (options.waitForImages) await this.waitForImages(cdp, options.timeout);
    if (options.fullPage && (options.format || options.height))
      throw new Error('fullPage is exclusive with format and height');
    const inches = (
      value: string | number | undefined,
      fallback: number,
    ): number => {
      if (value === undefined) return fallback;
      if (typeof value === 'number') return value;
      const match = /^(-?(?:\d+(?:\.\d+)?|\.\d+))\s*(px|in|cm|mm|pt|pc)$/i.exec(
        value.trim(),
      );
      if (!match) throw new BadRequest(`Invalid css unit: ${value}`);
      return (
        Number(match[1]) *
        {
          px: 1 / 96,
          in: 1,
          cm: 1 / 2.54,
          mm: 1 / 25.4,
          pt: 1 / 72,
          pc: 1 / 6,
        }[match[2].toLowerCase()]!
      );
    };
    const formats: Record<string, [number, number]> = {
      letter: [8.5, 11],
      legal: [8.5, 14],
      tabloid: [11, 17],
      ledger: [17, 11],
      a0: [33.1102, 46.811],
      a1: [23.3858, 33.1102],
      a2: [16.5354, 23.3858],
      a3: [11.6929, 16.5354],
      a4: [8.2677, 11.6929],
      a5: [5.8268, 8.2677],
      a6: [4.1339, 5.8268],
    };
    const format = options.format
      ? formats[options.format.toLowerCase()]
      : undefined;
    if (options.format && !format) throw new Error('Invalid paper format');
    const paperWidth = format?.[0] ?? inches(options.width, 8.5);
    let paperHeight = format?.[1] ?? inches(options.height, 11);
    if (options.fullPage)
      paperHeight =
        (await cdp.send('Page.getLayoutMetrics')).cssContentSize.height / 96;
    if (options.omitBackground)
      await cdp.send('Emulation.setDefaultBackgroundColorOverride', {
        color: { r: 0, g: 0, b: 0, a: 0 },
      });
    try {
      await cdp.send('Page.bringToFront');
      const { data } = await this.captureThroughNavigation(
        async (assertCurrent) => {
          assertCurrent();
          return cdp.send('Page.printToPDF', {
            landscape: options.landscape,
            displayHeaderFooter: options.displayHeaderFooter,
            headerTemplate: options.headerTemplate,
            footerTemplate: options.footerTemplate,
            printBackground: options.printBackground,
            scale: options.scale,
            paperWidth,
            paperHeight,
            marginTop:
              options.marginTop === undefined &&
              options.margin?.top === undefined
                ? undefined
                : inches(options.marginTop ?? options.margin?.top, 0),
            marginBottom:
              options.marginBottom === undefined &&
              options.margin?.bottom === undefined
                ? undefined
                : inches(options.marginBottom ?? options.margin?.bottom, 0),
            marginLeft:
              options.marginLeft === undefined &&
              options.margin?.left === undefined
                ? undefined
                : inches(options.marginLeft ?? options.margin?.left, 0),
            marginRight:
              options.marginRight === undefined &&
              options.margin?.right === undefined
                ? undefined
                : inches(options.marginRight ?? options.margin?.right, 0),
            pageRanges: options.pageRanges,
            preferCSSPageSize: options.preferCSSPageSize,
            generateTaggedPDF: options.generateTaggedPDF ?? options.tagged,
            generateDocumentOutline:
              options.generateDocumentOutline ?? options.outline,
          });
        },
        options.timeout || this.timeout,
        'PDF',
        cdp,
      );
      return {
        base64: data,
        size: Buffer.from(data, 'base64').length,
        time: Date.now() - start,
      };
    } finally {
      if (options.omitBackground)
        await cdp.send('Emulation.setDefaultBackgroundColorOverride');
    }
  }
  private async waitForImages(cdp: Connection, timeout = this.timeout) {
    await this.evaluateInternal({
      cdp,
      timeout,
      content: `Promise.all([...document.images].filter(img => !img.complete).map(img => new Promise(resolve => {
      const done = () => { img.removeEventListener('load',done); img.removeEventListener('error',done); resolve(); };
      img.addEventListener('load',done); img.addEventListener('error',done);
    })))`,
    });
  }

  private async inject(
    kind: 'script' | 'style',
    {
      url,
      content,
      id,
      type,
      cdp = this.mainCDP,
    }: {
      url?: string;
      content?: string;
      id?: string;
      type?: string;
      cdp?: Connection;
    },
  ) {
    const start = Date.now();
    if (!url && !content)
      throw new BadRequest('One of "url" or "content" is required');
    await this.evaluateInternal({
      cdp,
      content: `(async() => {
      const el = document.createElement(${JSON.stringify(kind === 'style' && url ? 'link' : kind)});
      if (${JSON.stringify(id ?? '')}) el.id = ${JSON.stringify(id ?? '')};
      if (${JSON.stringify(type ?? '')}) el.type = ${JSON.stringify(type ?? '')};
      ${url ? (kind === 'script' ? `el.src = ${JSON.stringify(url)};` : `el.rel = 'stylesheet'; el.href = ${JSON.stringify(url)};`) : `el.textContent = ${JSON.stringify(content)};`}
      const host = document.head || document.body;
      if (!host) { document.documentElement?.appendChild(el); return; }
      ${url ? "const loaded = new Promise((resolve,reject) => { el.onload = resolve; el.onerror = () => reject(new Error('Unable to load resource')); });" : ''}
      host.appendChild(el); ${url ? 'await loaded;' : ''}
    })()`,
    });
    return { time: Date.now() - start };
  }
  public addScriptTag(args: {
    url?: string;
    content?: string;
    id?: string;
    type?: string;
    cdp?: Connection;
  }) {
    return this.inject('script', args);
  }
  public addStyleTag(args: {
    url?: string;
    content?: string;
    cdp?: Connection;
  }) {
    return this.inject('style', args);
  }

  public async waitForFunction({
    fn,
    polling = 100,
    pollingType,
    timeout = this.timeout,
    cdp = this.mainCDP,
  }: {
    fn: string;
    polling?: number;
    pollingType?: 'raf' | 'mutation';
    timeout?: number;
    cdp?: Connection;
  }) {
    const start = Date.now();
    if (!Number.isFinite(polling) || polling < 0)
      throw new BadRequest('Cannot poll with non-positive interval');
    duration(polling);
    await bounded(
      this.evaluateInternal(
        {
          cdp,
          timeout,
          content: `new Promise((resolve,reject) => {
      let timer, deadline, observer, frame, finished = false;
      const finish = (error) => { if (finished) return; finished = true; clearTimeout(timer); clearTimeout(deadline); observer?.disconnect(); if (frame !== undefined) cancelAnimationFrame(frame); error ? reject(error) : resolve(true); };
      const tick = async () => { if (finished) return; try { let value = (${fn}); if (typeof value === 'function') value = value(); if (await value) return finish(); } catch(error) { return finish(error); }
        if (${JSON.stringify(pollingType)} === 'raf') frame = requestAnimationFrame(tick);
        else if (${JSON.stringify(pollingType)} === 'mutation') { observer = new MutationObserver(() => { observer.disconnect(); tick(); }); observer.observe(document,{subtree:true,childList:true,attributes:true}); }
        else timer = setTimeout(tick,${polling});
      };
      if (${timeout}) deadline = setTimeout(() => finish(new Error('waitForFunction: Waiting failed, timeout ${timeout}ms exceeded')),${timeout}); tick();
    })`,
        },
        0,
      ),
      timeout,
      'waitForFunction',
      () =>
        new Error(
          `Error: waitForFunction: Waiting failed, timeout ${timeout}ms exceeded`,
        ),
    );
    return { time: Date.now() - start };
  }
  private eventTracker(event: string) {
    return `(() => {
      const key = '__bqlWatchedEvents';
      const events = globalThis[key] ?? Object.defineProperty(globalThis, key, {
        value: Object.create(null), configurable: true,
      })[key];
      const name = ${JSON.stringify(event)};
      if (Object.prototype.hasOwnProperty.call(events, name)) return true;
      events[name] = false;
      const record = () => { events[name] = true; };
      document.addEventListener(name, record, {once:true});
      window.addEventListener(name, record, {once:true});
      return true;
    })()`;
  }
  public async watchEvent({
    event,
    cdp = this.mainCDP,
  }: {
    event: string;
    cdp?: Connection;
  }) {
    const start = Date.now();
    const source = this.eventTracker(event);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source });
    await this.evaluateInternal({ cdp, content: source });
    return { time: Date.now() - start };
  }
  public async waitForEvent({
    event,
    timeout = this.timeout,
    cdp = this.mainCDP,
  }: {
    event: string;
    timeout?: number;
    cdp?: Connection;
  }) {
    const start = Date.now();
    try {
      await this.evaluateInternal({
        cdp,
        timeout,
        content: `new Promise((resolve,reject) => {
      const name = ${JSON.stringify(event)}; if (globalThis.__bqlWatchedEvents?.[name] === true) return resolve(true);
      let timer; const cleanup = () => { clearTimeout(timer); document.removeEventListener(name,done); window.removeEventListener(name,done); };
      const done = () => { cleanup(); resolve(true); };
      document.addEventListener(name,done,{once:true}); window.addEventListener(name,done,{once:true});
      if (${timeout}) timer = setTimeout(() => { cleanup(); reject(new Error('waitForEvent: Waiting failed, timed out after ${timeout}ms for event ' + name)); },${timeout});
    })`,
      });
    } catch (error) {
      const hint = BROWSERQL_EVENT_HINTS.get(event);
      if (hint && error instanceof Error && /timed out/i.test(error.message)) {
        error.message += ` (waitForEvent only hears DOM events dispatched on the page's document or window. If you meant a BrowserQL event, ${hint}.)`;
      }
      throw error;
    }
    return { time: Date.now() - start };
  }
  public waitForTimeout({ time }: { time: number }) {
    return pause(time).then(() => ({ time }));
  }
  public waitForNetworkIdle({
    idleTime = 500,
    concurrency = 0,
    timeout = this.timeout,
  }: { idleTime?: number; concurrency?: number; timeout?: number } = {}) {
    duration(idleTime);
    duration(timeout);
    if (idleTime < 0 || concurrency < 0)
      return Promise.reject(new Error('Invalid idle time or concurrency'));
    const start = Date.now();
    return new Promise<{ time: number }>((resolve, reject) => {
      let idle: ReturnType<typeof setTimeout> | undefined,
        deadline: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        clearTimeout(idle);
        clearTimeout(deadline);
        this.events.off('network-change', check);
        this.events.off('close', closed);
      };
      const closed = () => {
        cleanup();
        reject(new Error('Browser closed while waiting'));
      };
      const check = () => {
        if (this.inflight.size > concurrency) {
          clearTimeout(idle);
          idle = undefined;
        } else
          idle ??= setTimeout(() => {
            cleanup();
            resolve({ time: Date.now() - start });
          }, idleTime);
      };
      this.events.on('network-change', check);
      this.events.once('close', closed);
      if (timeout)
        deadline = setTimeout(() => {
          cleanup();
          reject(
            new Error(
              `Timeout of ${timeout}ms reached waiting for network idle`,
            ),
          );
        }, timeout);
      check();
    });
  }
  private filterArgs(args: {
    urls?: string[];
    methods?: string[];
    types?: string[];
    statuses?: number[];
    operator?: Operator;
  }): Filter {
    return {
      url: args.urls,
      method: args.methods,
      type: args.types,
      status: args.statuses,
      operator: args.operator,
    };
  }
  public hasMadeRequest(args: {
    urls?: string[];
    methods?: string[];
    types?: string[];
    operator?: Operator;
  }) {
    const found = [...this.requests.values()]
      .filter((r) => matches(r, this.filterArgs(args)))
      .map(({ id, url, method, type, headers }) => ({
        id,
        url,
        method,
        type,
        headers,
      }));
    return found.length ? found : null;
  }
  public hasReceivedResponse(args: {
    urls?: string[];
    methods?: string[];
    types?: string[];
    statuses?: number[];
    operator?: Operator;
  }) {
    const found = [...this.responses.values()]
      .filter((r) => matches(r, this.filterArgs(args)))
      .map(({ id, url, method, type, headers, status }) => ({
        id,
        url,
        method,
        type,
        headers,
        status,
      }));
    return found.length ? found : null;
  }
  private async waitNetwork(
    kind: 'request' | 'response',
    filter: Filter,
    timeout = this.timeout,
    snapshot = false,
  ): Promise<NetworkRecord[]> {
    duration(timeout);
    const regexes = compileRegexes(filter);
    const history = kind === 'request' ? this.requests : this.responses;
    const records = () => [...history.values()];
    const hasFallback = regexes.some((pattern) => pattern.cachedTest);
    const oneScan = snapshot && hasFallback;
    const cancellation = new AbortController();
    const decisions = new WeakMap<
      NetworkRecord,
      { status?: number; match: boolean }
    >();
    const confirmed = (candidates: NetworkRecord[]) =>
      candidates.filter((record) => {
        const decision = decisions.get(record);
        return (
          history.get(record.id) === record &&
          decision?.match &&
          (!filter.status?.length || decision.status === record.status)
        );
      });
    const snapshotRecords = oneScan ? records() : undefined;
    let revision = 0;
    const find = async () => {
      // Coalesce events during a worker scan without losing a newly arrived
      // match or building a queue of scans for a busy page.
      for (;;) {
        const scanned = revision;
        const candidates = snapshotRecords ?? records();
        for (const record of candidates) {
          if (cancellation.signal.aborted) return [];
          if (history.get(record.id) !== record) continue;
          const { status } = record;
          let decision = decisions.get(record);
          if (!decision || decision.status !== status) {
            decision = {
              status,
              match:
                (await matchNetwork(record, filter, cancellation.signal)) ===
                true,
            };
            decisions.set(record, decision);
          }
        }
        // Navigation can clear history without emitting a request or response.
        const live = candidates.filter(
          (record) => history.get(record.id) === record,
        );
        if (!oneScan && scanned !== revision) continue;
        // Recheck both matches and misses if extra info changed their status.
        if (
          filter.status?.length &&
          live.some((r) => decisions.get(r)?.status !== r.status)
        )
          continue;
        return live.filter((record) => decisions.get(record)?.match);
      }
    };
    const changes$ = fromEvent(this.events, kind).pipe(startWith(null));
    const scans$ = hasFallback
      ? changes$.pipe(
          tap(() => revision++),
          exhaustMap(find),
        )
      : changes$.pipe(map(() => records().filter((r) => matches(r, filter))));
    const network$ = merge(
      fromEvent(this.events, 'close').pipe(
        map((): never => {
          throw new Error('Browser closed while waiting');
        }),
      ),
      oneScan
        ? scans$
        : scans$.pipe(filterRecords((found) => found.length > 0)),
    ).pipe(finalize(() => cancellation.abort()));
    const deadline = oneScan ? this.timeout : timeout;
    return firstValueFrom(
      deadline
        ? network$.pipe(
            throwTimeout({
              first: deadline,
              with: () => {
                const found = hasFallback
                  ? confirmed(snapshotRecords ?? records())
                  : [];
                return found.length
                  ? of(found)
                  : throwError(() => new Error(`Network ${kind} timed out`));
              },
            }),
          )
        : network$,
    );
  }
  public waitForRequest(args: {
    urls?: string[];
    methods?: string[];
    types?: string[];
    operator?: Operator;
    timeout?: number;
  }) {
    return this.waitNetwork('request', this.filterArgs(args), args.timeout);
  }
  public waitForResponse(args: {
    urls?: string[];
    methods?: string[];
    types?: string[];
    statuses?: number[];
    operator?: Operator;
    timeout?: number;
  }) {
    return this.waitNetwork('response', this.filterArgs(args), args.timeout);
  }
  public async getResponseBody(
    id: string,
    timeout = this.timeout,
  ): Promise<{ body: string; base64Encoded: boolean } | null> {
    const deadline = timeout ? Date.now() + timeout : undefined;
    const origin = this.responseOrigins.get(id);
    let abandoned = false;
    // Denials outlive resets; a reused ID gets a new origin, which ends this read.
    const unavailable = () =>
      this.deniedResponseBodies.has(id) ||
      abandoned ||
      this.closed ||
      this.responseOrigins.get(id) !== origin ||
      origin?.failed ||
      origin?.oversized ||
      (origin && origin.received > 20_000_000) ||
      (deadline !== undefined && Date.now() >= deadline);
    const remaining = () => (deadline ? Math.max(1, deadline - Date.now()) : 0);
    const timedOut = new Error('Response body timed out');
    const checkPolicy = () =>
      bounded(
        this.beforeResponseBodyReadback(),
        remaining(),
        'Response body',
        () => timedOut,
      );
    if (this.deniedResponseBodies.has(id)) return null;
    // The denial list is bounded, so with a body policy in place an untracked
    // ID may be a denial that aged out. Only tracked, allowed IDs may be read.
    if (
      !origin &&
      this.allowResponseBody !== BQLBrowserAPI.prototype.allowResponseBody
    )
      return null;
    try {
      await checkPolicy();
    } catch (error) {
      if (error === timedOut) return null;
      throw error;
    }
    try {
      if (unavailable()) return null;
      if (origin?.pending)
        await new Promise<void>((resolve, reject) => {
          let timer: ReturnType<typeof setTimeout> | undefined;
          const done = (finished: string) => {
            if (finished === id && !origin?.pending) {
              cleanup();
              resolve();
            }
          };
          const closed = () => {
            cleanup();
            reject(new Error('Browser closed'));
          };
          const cleanup = () => {
            clearTimeout(timer);
            this.events.off('body', done);
            this.events.off('close', closed);
          };
          this.events.on('body', done);
          this.events.once('close', closed);
          if (timeout)
            timer = setTimeout(() => {
              cleanup();
              reject(new Error('Response body timed out'));
            }, remaining());
        });
      if (unavailable()) return null;
      if (origin?.body) return origin.body;
      // Serialize fallback reads across callers. A timed-out CDP read still owns
      // its slot until it settles, rather than allowing abandoned reads to pile up.
      const read = this.responseBodyRead.then(async () => {
        if (unavailable()) return null;
        await checkPolicy();
        if (unavailable()) return null;
        const body = await (origin?.cdp ?? this.mainCDP).send(
          'Network.getResponseBody',
          {
            requestId: id,
          },
        );
        return unavailable() ? null : body;
      });
      this.responseBodyRead = read.then(
        () => undefined,
        () => undefined,
      );
      return await bounded(read, remaining(), 'Response body');
    } catch {
      abandoned = true;
      return null;
    }
  }
  private *responseBodyEvictionOrder() {
    for (const document of [false, true])
      for (const entry of this.responseOrigins)
        if ((entry[1].type === 'document') === document) yield entry;
  }
  private metadataFor(id: string): ResponseMetadata {
    const existing = this.responseMetadata.get(id);
    if (existing) return existing;
    if (this.responseMetadata.size >= 1000) {
      const [oldest, value] = this.responseMetadata.entries().next().value!;
      value.pending?.resolve();
      this.responseMetadata.delete(oldest);
      if (!this.requests.has(oldest) && !this.responses.has(oldest))
        this.networkOwners.delete(oldest);
    }
    const created: ResponseMetadata = { extra: [], redirects: 0 };
    this.responseMetadata.set(id, created);
    return created;
  }
  private publishResponse(
    record: NetworkRecord,
    extra?: Protocol.Network.ResponseReceivedExtraInfoEvent,
  ) {
    if (extra && record.response && !record.response.fromDiskCache) {
      record.status = extra.statusCode;
      record.response = {
        ...record.response,
        status: extra.statusCode,
        statusText:
          extra.headersText
            ?.split(/\r?\n/, 1)[0]
            ?.match(/^\S+\s+\d+\s+(.+)$/)?.[1] || record.response.statusText,
      };
    }
    this.events.emit('response', record);
  }
  private clearResponseMetadata() {
    for (const metadata of this.responseMetadata.values())
      metadata.pending?.resolve();
    this.responseMetadata.clear();
  }
  private dropResponseOrigin(id: string, cancelled: boolean) {
    const origin = this.responseOrigins.get(id);
    if (!origin) return;
    this.responseOrigins.delete(id);
    this.responseBodyBytes -= origin.size;
    origin.size = 0;
    origin.body = undefined;
    origin.pending = false;
    origin.failed = cancelled;
    this.events.emit('body', id);
  }
  private async captureResponseBody(id: string, origin: ResponseOrigin) {
    const limit = 10 * 1024 * 1024;
    let reserved = 0;
    try {
      // Chromium's inspector buffer excludes some resources, such as scripts.
      // Use received bytes rather than encoded length to bound those reads too.
      if (origin.received > 20_000_000) {
        origin.oversized = true;
        return;
      }
      if (
        origin.received > limit ||
        (origin.type !== 'document' &&
          this.responseBodyBytes +
            this.responseBodyPendingBytes +
            origin.received >
            limit)
      )
        return;
      reserved = origin.received;
      this.responseBodyPendingBytes += reserved;
      const body = await origin.cdp.send('Network.getResponseBody', {
        requestId: id,
      });
      if (this.responseOrigins.get(id) !== origin || origin.body) return;
      const size = Buffer.byteLength(body.body, 'utf8');
      if (size > limit) return;
      if (origin.type === 'document') {
        for (const [, candidate] of this.responseBodyEvictionOrder()) {
          if (this.responseBodyBytes + size <= limit) break;
          this.responseBodyBytes -= candidate.size;
          candidate.size = 0;
          candidate.body = undefined;
        }
      }
      if (this.responseBodyBytes + size > limit) return;
      origin.body = body;
      origin.size = size;
      this.responseBodyBytes += size;
    } catch {
      // A later read may still succeed if Chrome has not discarded the body.
    } finally {
      this.responseBodyPendingBytes -= reserved;
      origin.pending = false;
      this.events.emit('body', id);
    }
  }
  public async request(args: Filter & { wait: boolean; timeout?: number }) {
    args = { ...args };
    if (args.wait) duration(args.timeout ?? this.timeout);
    compileRegexes(args);
    const records = await this.waitNetwork(
      'request',
      args,
      args.wait ? args.timeout : 100,
      !args.wait,
    ).catch(() => null);
    return (
      (records?.length ? records : null)?.map(
        ({ url, method, type, headers }) => ({
          url,
          method,
          type,
          headers: Object.entries(headers).map(([name, value]) => ({
            name,
            value,
          })),
        }),
      ) ?? null
    );
  }
  public async response(
    args: Filter & { wait: boolean; timeout?: number; includeBody?: boolean },
  ) {
    args = { ...args };
    if (args.wait) duration(args.timeout ?? this.timeout);
    compileRegexes(args);
    const grant = args.wait ? (args.timeout ?? this.timeout) : undefined;
    const deadline = grant ? Date.now() + grant : undefined;
    const records = await this.waitNetwork(
      'response',
      args,
      args.wait ? args.timeout : 100,
      !args.wait,
    ).catch(() => null);
    if (!records?.length) return null;
    const results = [];
    for (const {
      id,
      url,
      method,
      type,
      headers,
      status,
      bodyDenied,
    } of records) {
      const body =
        bodyDenied ||
        args.includeBody === false ||
        (deadline && Date.now() >= deadline)
          ? null
          : await this.getResponseBody(
              id,
              deadline ? Math.max(1, deadline - Date.now()) : grant,
            );
      results.push({
        id,
        url,
        method,
        type,
        status,
        headers: Object.entries(headers).map(([name, value]) => ({
          name,
          value,
        })),
        ...(body ?? { body: null, base64Encoded: false }),
      });
    }
    return results;
  }
  public async reject({ enabled, ...filter }: Filter & { enabled: boolean }) {
    const start = Date.now();
    if (!enabled)
      this.rules = this.rules.filter(
        (r) => r.decision.method !== 'Fetch.failRequest',
      );
    else {
      this.validateFilter(filter);
      this.rules.push({
        filter,
        decision: {
          method: 'Fetch.failRequest',
          params: { errorReason: 'Failed' },
        },
      });
    }
    return { enabled, time: Date.now() - start };
  }
  private validateFilter(filter: Filter) {
    if (
      ![filter.url, filter.regex, filter.method, filter.type].some(
        (v) => v !== undefined && v !== null,
      )
    )
      throw new BadRequest(
        'One of URL, regex, method or type must be specified',
      );
    compileRegexes(filter);
  }
  public async fulfill({
    status = 200,
    contentType,
    body,
    base64Body,
    headers = [],
    ...filter
  }: Omit<Filter, 'status'> & {
    status?: number;
    contentType?: string;
    body?: string;
    base64Body?: string | null;
    headers?: Array<{ name: string; value: string }>;
  }) {
    const start = Date.now();
    this.validateFilter(filter);
    if (!Number.isInteger(status) || status < 100 || status > 599)
      throw new BadRequest('Fulfill status must be an integer from 100 to 599');
    if (
      base64Body != null &&
      (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64Body) ||
        base64Body.length % 4 === 1 ||
        (base64Body.includes('=') && base64Body.length % 4 !== 0))
    )
      throw new BadRequest('Fulfill base64Body must contain valid base64');
    const encodedBody =
      base64Body != null
        ? base64Body.padEnd(Math.ceil(base64Body.length / 4) * 4, '=')
        : body === undefined
          ? undefined
          : Buffer.from(body).toString('base64');
    const responseHeaders = headers.filter(
      ({ name }) => !contentType || name.toLowerCase() !== 'content-type',
    );
    if (contentType)
      responseHeaders.unshift({ name: 'Content-Type', value: contentType });
    if (
      encodedBody !== undefined &&
      !responseHeaders.some(
        ({ name }) => name.toLowerCase() === 'content-length',
      )
    ) {
      responseHeaders.push({
        name: 'Content-Length',
        value: String(Buffer.from(encodedBody, 'base64').byteLength),
      });
    }
    this.rules.push({
      filter,
      decision: {
        method: 'Fetch.fulfillRequest',
        params: {
          responseCode: status,
          responseHeaders: responseHeaders.length ? responseHeaders : undefined,
          body: encodedBody,
        },
      },
    });
    return { time: Date.now() - start };
  }
  public async listPageTargets(): Promise<PageTarget[]> {
    return (await this.fetchTarget<PageTarget[]>('/json/list')).filter(
      (t) => t.type === 'page',
    );
  }
  public async windows() {
    const { targetInfos } = await this.browserCDP.send('Target.getTargets');
    return targetInfos
      .filter(
        (target) =>
          target.type === 'page' &&
          !target.url.startsWith('chrome') &&
          !target.url.startsWith('devtools'),
      )
      .map((target) => ({
        targetId: target.targetId,
        url: target.url,
        title: target.title,
        active: target.targetId === this.getCurrentTargetId(),
        browserContextId: target.browserContextId ?? 'default-context',
      }));
  }
  public getCurrentTargetId(): string | null {
    return this.mainCDP?.url().split('/').pop() ?? null;
  }
  private observeTarget(id: string) {
    if (!this.targetOrder.has(id))
      this.targetOrder.set(id, this.targetSequence++);
  }
  public async switchToWindow({
    targetId,
    url,
    title,
    newest = false,
    timeout = 5000,
    waitUntil,
  }: {
    targetId?: string;
    url?: string;
    title?: string;
    newest?: boolean;
    timeout?: number;
    waitUntil?: WaitUntil;
  }) {
    duration(timeout);
    const start = Date.now();
    let lastError: string | undefined;
    let selectionError: unknown;
    do {
      if (this.closed)
        return { success: false, error: 'Browser is no longer running' };
      const targets = await this.listPageTargets();
      targets.forEach((t) => this.observeTarget(t.id));
      if (newest)
        targets.sort(
          (a, b) => this.targetOrder.get(b.id)! - this.targetOrder.get(a.id)!,
        );
      let target: PageTarget | undefined;
      selectionError = undefined;
      try {
        target = targets.find((t) =>
          targetId
            ? t.id === targetId
            : (!url || glob(t.url, url)) && (!title || glob(t.title, title)),
        );
      } catch (error) {
        // Preserve ordering: never skip an unsupported candidate. A later
        // poll may find a matching popup before reaching that candidate.
        selectionError = error;
      }
      if (target) {
        const previous = this.mainCDP;
        const previousId = this.getCurrentTargetId();
        const stored = this.backgroundTargets.get(target.id);
        const stale = (
          stored as (Connection & { readonly _closed?: boolean }) | undefined
        )?._closed;
        const background = stale ? undefined : stored;
        if (stale && stored) {
          this.backgroundTargets.delete(target.id);
          this.retireTarget(stored);
        }
        let next: Connection | undefined;
        try {
          next =
            target.id === this.getCurrentTargetId() &&
            !(previous as Connection & { readonly _closed?: boolean })._closed
              ? previous
              : (background ??
                (await this.connect(target.webSocketDebuggerUrl)));
          this.mainCDP = next;
          await bounded(
            (async () => {
              if (next && next === background) {
                await this.configureFetch(next);
                await this.applyTargetPreferences(next);
              } else {
                await this.setupTarget(next!, 'page');
              }
              if (this.closed || this.mainCDP !== next)
                throw new Error('Target setup cancelled');
              await this.browserCDP.send('Target.activateTarget', {
                targetId: target.id,
              });
              if (waitUntil)
                await this.waitForDocument(
                  waitUntil,
                  Math.max(1, timeout - (Date.now() - start)),
                  next!,
                  false,
                  true,
                );
            })(),
            Math.max(1, timeout - (Date.now() - start)),
            'Window setup',
          );
          if (this.closed) throw new Error('Browser is no longer running');
          const { value: currentTitle } = await bounded(
            this.title(),
            Math.max(1, timeout - (Date.now() - start)),
            'Window title',
          );
          if (stale) this.backgroundTargets.set(target.id, next);
          if (
            next !== previous &&
            (!stale || previous !== stored) &&
            this.backgroundTargets.get(previousId ?? '') !== previous
          )
            this.retireTarget(previous);
          return { success: true, url: target.url, title: currentTitle };
        } catch (error) {
          this.mainCDP = previous;
          if (
            next &&
            next !== previous &&
            this.backgroundTargets.get(target.id) !== next
          )
            this.retireTarget(next);
          lastError = error instanceof Error ? error.message : String(error);
        }
      }
      await pause(50);
    } while (Date.now() - start < timeout);
    if (selectionError) throw selectionError;
    return {
      success: false,
      error: lastError
        ? `Timeout of ${timeout}ms reached while switching browser window. Last error: ${lastError}`
        : 'No matching window found',
    };
  }

  private retireTarget(cdp: Connection) {
    this.retiredTargets.add(cdp);
    this.targetCleanup.get(cdp)?.forEach((cleanup) => cleanup());
    this.targetCleanup.delete(cdp);
    this.clients.delete(cdp);
    this.earlyInterceptions.delete(cdp);
    for (const [id, owner] of this.networkOwners) {
      if (owner !== cdp) continue;
      this.requests.delete(id);
      this.responses.delete(id);
      this.inflight.delete(id);
      this.responseMetadata.get(id)?.pending?.resolve();
      this.responseMetadata.delete(id);
      this.dropResponseOrigin(id, true);
      this.networkOwners.delete(id);
    }
    this.pendingRequests.delete(cdp);
    this.currentFrames.delete(cdp);
    this.currentLifecycle.delete(cdp);
    this.rejectedDocuments.delete(cdp);
    this.authChallenges.delete(cdp);
    cdp.dispose();
    this.events.emit('network-change');
  }
  public async getWindowSize() {
    const { value } = await this.evaluate({
      content: '({width:innerWidth,height:innerHeight})',
    });
    return value;
  }
  public async getPageSize(cdp = this.mainCDP) {
    const { cssContentSize } = await cdp.send('Page.getLayoutMetrics');
    return { width: cssContentSize.width, height: cssContentSize.height };
  }
  public hasErrored() {
    // Raw Connection exposes this getter, but its public declaration omits it.
    const connections = [this.mainCDP, this.browserCDP] as Array<
      Connection & { readonly _closed?: boolean }
    >;
    return (
      this.closed ||
      connections.some(
        (cdp) =>
          cdp?._closed &&
          (cdp === this.browserCDP || this.closeOnPageDisconnect),
      )
    );
  }
  public onDisconnected(listener: () => void): () => void {
    this.events.on('disconnected', listener);
    return () => {
      this.events.off('disconnected', listener);
    };
  }
  private observeDisconnect(cdp: Connection, cleanup = this.cleanup): void {
    const disconnected = () => {
      if (
        this.closed ||
        (cdp !== this.browserCDP &&
          (cdp !== this.mainCDP || !this.closeOnPageDisconnect))
      )
        return;
      this.events.emit('disconnected');
      void this.close().catch(() =>
        this.logger.error?.('Browser cleanup failed'),
      );
    };
    cdp.on(CDPSessionEvent.Disconnected, disconnected);
    cleanup.push(() => cdp.off(CDPSessionEvent.Disconnected, disconnected));
  }
  public async close() {
    if (this.closed) return;
    this.closed = true;
    this.clearResponseMetadata();
    this.events.emit('close');
    try {
      await this.onClose();
    } finally {
      this.cleanup.splice(0).forEach((fn) => fn());
      const mainWasRegistered = this.clients.has(this.mainCDP);
      for (const cdp of this.clients) this.retireTarget(cdp);
      this.backgroundTargets.clear();
      if (!mainWasRegistered) this.mainCDP?.dispose();
      this.browserCDP?.dispose();
      this.clients.clear();
      this.responseOrigins.clear();
      this.deniedResponseBodies.clear();
      this.responseBodyBytes = 0;
      this.clearResponseMetadata();
      this.httpAuth = undefined;
      this.authChallenges = new WeakMap();
      this.events.removeAllListeners();
    }
  }
}

export default BQLBrowserAPI;
