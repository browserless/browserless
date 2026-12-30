import {
  BadRequest,
  BrowserInstance,
  BrowserManager,
  ChromiumCDP,
  NotFound,
  getFinalPathSegment,
  makeExternalURL,
} from '@browserless.io/browserless';
import type { Connection, Protocol } from 'puppeteer-core';
import { BrowserlessManagementRoutes } from './types.js';
import { CDPSessionEvent } from 'puppeteer-core/internal/api/CDPSession.js';
import { connectCDP } from './bql/cdp.js';
import { randomBytes } from 'node:crypto';

export interface BrowserPage {
  /** Page target identifier for POST /browser/{id}/live. */
  targetId: string;
  url: string;
  title: string;
  /** The most recently used tab. */
  active: boolean;
  /** Isolated browser context identifier, or default-context. */
  browserContextId: string;
}

export interface LiveURLOptions {
  /** Page targetId from GET /browser/{id}/pages. Defaults to the active tab. */
  targetId?: string;
  /** Allow the viewer to click and type. */
  interactable: boolean;
  /** Link lifetime in milliseconds. */
  timeout: number;
  /** Integer image quality from 1 to 100. */
  quality: number;
  /** Image format. png only accepts explicit quality 100. */
  type: 'jpeg' | 'png';
  /** Plain text shown to the person who opens the link. */
  instructions?: string;
}

export interface LiveURLDefaults {
  interactable: boolean;
  timeout: number;
  maxTimeout: number;
}

export interface LiveURLCreated {
  browserId: string;
  browserExpiresAt: null;
  targetId: string;
  liveURLId: string;
  liveURL: string;
  timeout: number;
}

export type LiveURLEndReason = 'timeout' | 'closed' | 'userDone';

export interface LiveURLStatus {
  status: 'open' | 'expired' | 'closed';
  reason: null | LiveURLEndReason;
  feedback: null;
  interactable: boolean;
  viewerCount: number;
  /** When the link ends, in epoch milliseconds. */
  expiresAt: number;
}

export interface LiveURLCompletion {
  liveURLId: string;
  targetId: string;
  reason: LiveURLEndReason | 'viewerDisconnected';
}

type LiveURLDialog = Protocol.Page.JavascriptDialogOpeningEvent;

/** The connected person. */
export interface LiveURLViewer {
  /** Called when the link has ended. */
  end(reason: LiveURLEndReason): void;
  /** Called when a dialog opens in the page, and with null when it closes. */
  showDialog(dialog: LiveURLDialog | null): void;
}

export const REST_LIVE_URL_DEFAULTS: LiveURLDefaults = {
  interactable: false,
  timeout: 900_000,
  maxTimeout: 900_000,
};

// 2^31 - 1 is the longest delay that a Node.js timer accepts.
export const BQL_LIVE_URL_DEFAULTS: LiveURLDefaults = {
  interactable: true,
  timeout: 30_000,
  maxTimeout: 2_147_483_647,
};

export const liveURLRoutes: string[] = [
  BrowserlessManagementRoutes.BrowserPagesGetRoute,
  BrowserlessManagementRoutes.BrowserLivePostRoute,
  BrowserlessManagementRoutes.BrowserLiveGetRoute,
  BrowserlessManagementRoutes.BrowserLiveDeleteRoute,
  BrowserlessManagementRoutes.LiveViewerGetRoute,
  BrowserlessManagementRoutes.LiveViewerWebSocketRoute,
];

const OPTION_NAMES = [
  'targetId',
  'interactable',
  'timeout',
  'quality',
  'type',
  'instructions',
];
const MAX_INSTRUCTIONS_LENGTH = 2048;
// A reload must not count as leaving.
const VIEWER_GRACE_MS = 2_000;

type CompletionListener = (event: LiveURLCompletion) => void;

const links = new Map<string, LiveLink>();
const openLinks = new Map<string, LiveLink>();
const completionListeners = new Map<string, Set<CompletionListener>>();

/** Refuses an option that only the hosted and enterprise products have. */
export const unavailableOption = (name: string): BadRequest =>
  new BadRequest(`"${name}" is not available in open source Browserless.`);

/** One live URL. It ends once and reports exactly one completion. */
export class LiveLink {
  public readonly id = randomBytes(16).toString('hex');
  public reason: LiveURLEndReason | null = null;
  /** The JavaScript dialog that is open in the page. */
  public dialog: LiveURLDialog | null = null;
  protected cdp?: Connection;
  protected readonly expiresAt: number;
  protected viewer: LiveURLViewer | null = null;
  protected reported = false;
  protected expiry: NodeJS.Timeout;
  protected grace?: NodeJS.Timeout;

  constructor(
    public readonly browserId: string,
    public readonly targetId: string,
    /** CDP address of the browser. It never leaves the server. */
    public readonly browserEndpoint: string,
    public readonly options: LiveURLOptions,
  ) {
    this.expiresAt = Date.now() + options.timeout;
    this.expiry = setTimeout(() => this.end('timeout'), options.timeout);
    this.expiry.unref();
  }

  /**
   * Follows the page for as long as the link is open. The browser accepts an
   * answer to a dialog only from a connection that was there when the dialog
   * opened. A person who comes later or reloads needs this one.
   */
  public watch(cdp: Connection): void {
    const setDialog = (dialog: LiveURLDialog | null) => {
      this.dialog = dialog;
      this.viewer?.showDialog(dialog);
    };
    this.cdp = cdp;
    cdp.on(CDPSessionEvent.Disconnected, () => this.end('closed'));
    cdp.on('Inspector.targetCrashed', () => this.end('closed'));
    cdp.on('Page.javascriptDialogOpening', setDialog);
    cdp.on('Page.javascriptDialogClosed', () => setDialog(null));
    // Nothing waits for the answer. An open dialog or a busy page delays it.
    cdp.send('Page.enable').catch(() => {});
  }

  public answerDialog(accept: boolean, promptText?: string): void {
    this.cdp
      ?.send('Page.handleJavaScriptDialog', { accept, promptText })
      .catch(() => {});
  }

  /** Takes the only viewer place. Returns false when it is not free. */
  public attach(viewer: LiveURLViewer): boolean {
    if (this.reason || this.viewer) return false;
    clearTimeout(this.grace);
    this.viewer = viewer;
    return true;
  }

  public detach(viewer: LiveURLViewer): void {
    if (this.viewer !== viewer) return;
    this.viewer = null;
    if (this.reason) return;
    this.grace = setTimeout(
      () => this.report('viewerDisconnected'),
      VIEWER_GRACE_MS,
    );
    this.grace.unref();
  }

  public end(reason: LiveURLEndReason): boolean {
    if (this.reason) return false;
    this.reason = reason;
    clearTimeout(this.expiry);
    clearTimeout(this.grace);
    if (openLinks.get(this.browserId) === this) {
      openLinks.delete(this.browserId);
    }
    this.viewer?.end(reason);
    this.viewer = null;
    // Ended links are kept for their status. Their connection is not.
    this.cdp?.dispose();
    this.cdp = undefined;
    this.report(reason);
    return true;
  }

  public status(): LiveURLStatus {
    return {
      status:
        this.reason === null
          ? 'open'
          : this.reason === 'timeout'
            ? 'expired'
            : 'closed',
      reason: this.reason,
      feedback: null,
      interactable: this.options.interactable,
      viewerCount: this.viewer ? 1 : 0,
      expiresAt: this.expiresAt,
    };
  }

  protected report(reason: LiveURLCompletion['reason']): void {
    if (this.reported) return;
    this.reported = true;
    const event = { liveURLId: this.id, targetId: this.targetId, reason };
    completionListeners
      .get(this.browserId)
      ?.forEach((listener) => listener(event));
  }
}

/**
 * Checks live URL options and fills in the defaults. The agent socket does not
 * validate arguments, so every type is checked here.
 */
export const parseLiveURLOptions = (
  input: unknown,
  defaults: LiveURLDefaults,
): LiveURLOptions => {
  const body =
    input === undefined || input === null || input === '' ? {} : input;
  if (typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequest('Request body must be a JSON object.');
  }
  const options = body as Record<string, unknown>;
  for (const name of Object.keys(options)) {
    if (options[name] !== undefined && !OPTION_NAMES.includes(name)) {
      throw unavailableOption(name);
    }
  }
  const { targetId, interactable, timeout, quality, type, instructions } =
    options;
  if (targetId !== undefined && typeof targetId !== 'string') {
    throw new BadRequest(`The 'targetId' value must be a string.`);
  }
  if (interactable !== undefined && typeof interactable !== 'boolean') {
    throw new BadRequest(`The 'interactable' value must be a boolean.`);
  }
  if (type !== undefined && type !== 'jpeg' && type !== 'png') {
    throw new BadRequest(`The 'type' value must be "jpeg" or "png".`);
  }
  if (quality !== undefined) {
    if (type === 'png' && (quality as number) < 100) {
      throw new BadRequest('"type" must be "jpeg" when setting a quality');
    }
    if (
      !Number.isInteger(quality) ||
      (quality as number) < 1 ||
      (quality as number) > 100
    ) {
      throw new BadRequest('"quality" must be between "1" or "100"');
    }
  }
  if (
    timeout !== undefined &&
    (!Number.isInteger(timeout) || (timeout as number) <= 0)
  ) {
    throw new BadRequest(
      `The 'timeout' value must be a whole number of milliseconds greater than 0. Received "${timeout}".`,
    );
  }
  if (instructions !== undefined && typeof instructions !== 'string') {
    throw new BadRequest(`The 'instructions' value must be a string.`);
  }
  return {
    targetId,
    interactable: interactable ?? defaults.interactable,
    timeout: Math.min(
      (timeout as number | undefined) ?? defaults.timeout,
      defaults.maxTimeout,
    ),
    quality: (quality as number | undefined) ?? 70,
    type: type ?? 'jpeg',
    instructions:
      instructions?.trim().slice(0, MAX_INSTRUCTIONS_LENGTH) || undefined,
  };
};

const getBrowserEndpoint = (browser: BrowserInstance): string => {
  if (!(browser instanceof ChromiumCDP)) {
    throw new BadRequest(
      'Live URLs need a Chromium, Chrome or Edge browser that was not started through Playwright.',
    );
  }
  const endpoint = browser.wsEndpoint();
  if (!endpoint) throw new NotFound('The browser is no longer running.');
  return endpoint;
};

/** Waits for the browser. It or its tab can close at any time. */
const fromBrowser = async <T>(answer: Promise<T>): Promise<T> => {
  try {
    return await answer;
  } catch (error) {
    if ((error as Error).name === 'TimeoutError') throw error;
    throw new NotFound('The browser or the tab has just closed.');
  }
};

/** The CDP address of one page of a browser. */
export const getPageEndpoint = (
  browserEndpoint: string,
  targetId: string,
): string => {
  const page = new URL(browserEndpoint);
  page.pathname = `/devtools/page/${targetId}`;
  return page.href;
};

/** Lists the page targets of a browser, the most recently used one first. */
export const listPageTargetIds = async (
  browserEndpoint: string,
): Promise<string[]> => {
  const response = await fetch(
    `http://${new URL(browserEndpoint).host}/json/list`,
    { signal: AbortSignal.timeout(5_000) },
  );
  const targets = (await response.json()) as Array<{
    id: string;
    type: string;
  }>;
  return targets.filter((t) => t.type === 'page').map((t) => t.id);
};

/** Lists the open tabs of a browser, the most recently used one first. */
export const listBrowserPages = async (
  browser: BrowserInstance,
): Promise<BrowserPage[]> => {
  const endpoint = getBrowserEndpoint(browser);
  const cdp = await fromBrowser(connectCDP(endpoint));
  try {
    const [ids, { targetInfos }] = await fromBrowser(
      Promise.all([listPageTargetIds(endpoint), cdp.send('Target.getTargets')]),
    );
    // `/json/list` knows the order, and only CDP knows the browser context.
    return ids
      .map((id) => targetInfos.find((target) => target.targetId === id))
      .filter((target) => !!target)
      .filter(({ url }) => !/^(chrome|devtools):/.test(url))
      .map(({ targetId, url, title, browserContextId }, index) => ({
        targetId,
        url,
        title,
        active: index === 0,
        browserContextId: browserContextId ?? 'default-context',
      }));
  } finally {
    cdp.dispose();
  }
};

const forgetBrowser = (browserId: string): void => {
  openLinks.get(browserId)?.end('closed');
  for (const [id, link] of links) {
    if (link.browserId === browserId) links.delete(id);
  }
  completionListeners.delete(browserId);
};

/** Creates a live URL. An open live URL of the same browser ends first. */
export const createLiveURL = async (
  browser: BrowserInstance,
  input: unknown,
  defaults: LiveURLDefaults,
  externalAddress: string,
): Promise<LiveURLCreated> => {
  const options = parseLiveURLOptions(input, defaults);
  const endpoint = getBrowserEndpoint(browser);
  const browserId = getFinalPathSegment(endpoint)!;
  const pages = await listBrowserPages(browser);
  const page =
    options.targetId === undefined
      ? pages[0]
      : pages.find(({ targetId }) => targetId === options.targetId);
  if (!page) {
    throw options.targetId === undefined
      ? new NotFound(`No page to stream for browser "${browserId}".`)
      : new BadRequest(
          `No open page with targetId "${options.targetId}" in this browser.`,
        );
  }
  const cdp = await fromBrowser(
    connectCDP(getPageEndpoint(endpoint, page.targetId)),
  );
  // The browser can close in the meantime. Its links end with it.
  getBrowserEndpoint(browser);

  openLinks.get(browserId)?.end('closed');
  if (![...links.values()].some((link) => link.browserId === browserId)) {
    browser.once('close', () => forgetBrowser(browserId));
  }
  const link = new LiveLink(browserId, page.targetId, endpoint, options);
  link.watch(cdp);
  links.set(link.id, link);
  openLinks.set(browserId, link);

  return {
    browserId,
    browserExpiresAt: null,
    targetId: page.targetId,
    liveURLId: link.id,
    liveURL: makeExternalURL(externalAddress, '/live/', `?i=${link.id}`),
    timeout: options.timeout,
  };
};

/** Finds a link by the ID in its address, whatever browser it belongs to. */
export const findLiveLink = (liveURLId: string): LiveLink | null =>
  links.get(liveURLId) ?? null;

const findBrowserLink = (browserId: string, liveURLId: string) => {
  const link = findLiveLink(liveURLId);
  return link?.browserId === browserId ? link : null;
};

export const getLiveURLStatus = (
  browserId: string,
  liveURLId: string,
): LiveURLStatus | null =>
  findBrowserLink(browserId, liveURLId)?.status() ?? null;

export const endLiveURL = (
  browserId: string,
  liveURLId: string,
): 'ended' | 'already-ended' | 'unknown' => {
  const link = findBrowserLink(browserId, liveURLId);
  if (!link) return 'unknown';
  return link.end('closed') ? 'ended' : 'already-ended';
};

/** Reports the completion of every live URL of a browser. */
export const onLiveURLComplete = (
  browserId: string,
  listener: CompletionListener,
): (() => void) => {
  const listeners = completionListeners.get(browserId) ?? new Set();
  completionListeners.set(browserId, listeners.add(listener));
  return () => {
    listeners.delete(listener);
    if (!listeners.size && completionListeners.get(browserId) === listeners) {
      completionListeners.delete(browserId);
    }
  };
};

/** Resolves the browser and the link that a `/browser/…` path names. */
export const readLiveURLPath = (
  browserManager: BrowserManager,
  pathname: string,
): { browser: BrowserInstance; browserId: string; liveURLId: string } => {
  const [, , browserId = '', , liveURLId = ''] = pathname.split('/');
  const browser = browserManager.findBrowser(browserId);
  if (!browser) {
    throw new NotFound(`Browser ID "${browserId}" is not currently running.`);
  }
  return { browser, browserId, liveURLId };
};

export const unknownLiveURL = (liveURLId: string): NotFound =>
  new NotFound(`Live URL "${liveURLId}" wasn't found.`);
