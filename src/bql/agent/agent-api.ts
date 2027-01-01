import {
  EMPTY,
  Subject,
  exhaustMap,
  filter,
  first,
  firstValueFrom,
  from,
  timeout as rxTimeout,
  takeUntil,
  throwError,
  timer,
} from 'rxjs';
import { join, resolve, sep } from 'path';
import { mkdtemp, readFile, rm, stat, unlink } from 'fs/promises';
import { ProtocolError } from 'puppeteer-core';
import Queue from 'queue';
import { WebSocket } from 'ws';

import type { BQLBrowserAPI } from '../api/browser-api.js';
import { BadRequest } from '../../utils.js';
import type { Context } from '../context.js';
import type { Logger } from '../../logger.js';
import { findBlockedNavigationUrl } from '../../network-security.js';

import type { SnapshotParams, SnapshotResult } from './snapshot.js';
import type { UploadFileInput, UploadFilesResult } from './files.js';
import {
  attachFiles,
  inferMimeType,
  resolveMaxFileTransferBytes,
  uploadFilesIIFE,
} from './files.js';
import { getPageSnapshot } from './snapshot.js';

import type {
  AgentError,
  AgentResolver,
  AgentSession,
  BqlResolver,
  CommandRecord,
  ParsedEnvelope,
} from './types.js';
import {
  applyDefaults,
  errorTypeForAgent,
  listTabs,
  parseEnvelope,
  removeFromMRU,
  selectorMissSuggestion,
  touchMRU,
} from './utils.js';
import { AgentErrorCode } from './types.js';

export interface DownloadState {
  guid: string;
  filename: string;
  filePath: string | null;
  url?: string;
  totalBytes: number; // 0 until a progress event reports it
  receivedBytes: number;
  state: 'inProgress' | 'completed' | 'canceled';
}

// getDownloads briefly waits on in-flight downloads (bounded by size) so quick
// ones land on the same call; the rest are reported in-progress, not blocked on.
const DOWNLOAD_MIN_BYTES_PER_SEC = 512 * 1024; // assume ≥ 0.5 MB/s
const DOWNLOAD_MIN_WAIT_MS = 2_000;
const DOWNLOAD_MAX_WAIT_MS = 8_000;
const DOWNLOAD_STALL_MS = 6_000;
const MAX_TRACKED_DOWNLOADS = 20;
const MAX_PENDING_COMMANDS = 64;

const clamp = (n: number, lo: number, hi: number): number =>
  Math.min(Math.max(n, lo), hi);

// Time budget for a download given its (possibly unknown) total size.
const downloadWaitBudgetMs = (totalBytes: number): number =>
  totalBytes > 0
    ? clamp(
        (totalBytes / DOWNLOAD_MIN_BYTES_PER_SEC) * 1000,
        DOWNLOAD_MIN_WAIT_MS,
        DOWNLOAD_MAX_WAIT_MS,
      )
    : DOWNLOAD_MAX_WAIT_MS;

export class AgentAPI<C extends Context = Context> {
  readonly session: AgentSession;
  readonly agentResolvers: Record<string, AgentResolver>;
  protected readonly queue = new Queue({ concurrency: 1, autostart: true });
  private pendingCommandBytes = 0;
  #stepSeq = 0;
  // guid → download state, tracked from Browser.downloadWillBegin/downloadProgress.
  private readonly downloads = new Map<string, DownloadState>();
  // Prepared results own cleanup only after their socket write succeeds.
  private readonly downloadCleanup = new WeakMap<object, () => void>();
  // Emits the updated entry on every downloadProgress; awaitDownload waits on it.
  private readonly progress$ = new Subject<DownloadState>();
  private downloadCapturePromise?: Promise<void>;
  private downloadDir?: string;
  protected downloadsDisposed = false;
  private readonly downloadContexts = new Set<string | undefined>();
  private downloadCDP?: BQLBrowserAPI['browserCDP'];
  private readonly transferLimit: number;

  constructor(
    protected readonly context: C,
    protected readonly client: WebSocket,
    protected readonly logger: Logger,
    protected readonly bqlResolvers: Record<string, BqlResolver<C>>,
    initialTargetId: string,
    browserPort: number,
    private readonly ossLimits?: { maxPendingBytes: number },
  ) {
    this.session = {
      browserPort,
      currentTargetId: initialTargetId,
      mruTargets: [initialTargetId],
    };
    this.transferLimit = this.maxFileTransferBytes();
    this.agentResolvers = { ...this.agentMethods(), ...this.extraMethods() };
    void this.ensureDownloadCapture().catch((error) =>
      this.logger.error('Agent download capture setup failed:', error),
    );
  }

  protected extraMethods(): Record<string, AgentResolver> {
    return {};
  }

  protected rewriteCall(
    method: string,
    params: Record<string, unknown>,
  ): { method: string; params: Record<string, unknown> } | null {
    return { method, params };
  }

  protected captureGuard(): { verify(): void } | null {
    return null;
  }

  protected assertCapture(): void {
    this.captureGuard()?.verify();
  }

  protected redact(
    payload: Record<string, unknown>,
    _method?: string,
  ): unknown {
    void _method;
    return payload;
  }

  protected onCommandStart(_record: CommandRecord): void {
    void _record;
  }

  protected onCommandResult(
    _record: CommandRecord,
    _result: unknown,
  ): { ok: boolean; errorClass?: string } {
    void _record;
    void _result;
    return { ok: true };
  }

  protected onCommandReply(_record: CommandRecord, _result: unknown): void {
    void _record;
    void _result;
  }

  protected async onCommandSettled(_record: CommandRecord): Promise<void> {
    void _record;
  }

  protected classifyError(
    error: unknown,
    method: string,
  ): AgentError & { errorClass?: string } {
    return errorTypeForAgent(error, method);
  }

  protected async detectChallenges(
    _browserAPI: BQLBrowserAPI,
  ): Promise<unknown[]> {
    void _browserAPI;
    return [];
  }

  protected async addFrameElements(
    _browserAPI: BQLBrowserAPI,
    result: SnapshotResult,
    _params: SnapshotParams,
  ): Promise<SnapshotResult> {
    void _browserAPI;
    void _params;
    return result;
  }

  protected snapshotDeepSelectors(): boolean {
    return false;
  }

  protected snapshotTextTransform(): SnapshotParams['transformText'] {
    return undefined;
  }

  protected maxFileTransferBytes(): number {
    return resolveMaxFileTransferBytes(
      this.context.getRequest()?.headers?.['x-browserless-max-file-size-mb'],
    );
  }

  protected onFileTransfer(
    _event: 'File Uploaded' | 'Downloads Retrieved',
    _properties: Record<string, unknown>,
  ): void {
    void _event;
    void _properties;
  }

  protected async assertNavigation(url: string, _site: string): Promise<void> {
    void _site;
    const config = this.context.getConfig();
    if (
      findBlockedNavigationUrl(
        url,
        config.getBlockedURLPatterns(),
        config.getBlockedNetworkRanges(),
        config.getSelfNavigationHosts(),
      )
    ) {
      throw new Error('Navigation is blocked');
    }
  }

  protected unknownMethodHint(): string {
    return '. This method may require Browserless cloud or enterprise.';
  }

  protected browser(): Promise<BQLBrowserAPI> {
    return this.context.getBrowser();
  }

  protected async disposeBeforeContextClose(): Promise<void> {}

  async dispose(): Promise<void> {
    if (this.ossLimits) this.queue.end();
    await this.cleanupDownloads().catch((error) =>
      this.logger.error('Agent download cleanup error:', error),
    );
    try {
      await this.disposeBeforeContextClose();
    } finally {
      await this.context
        .close()
        .catch((error) =>
          this.logger.error('Agent context close error:', error),
        );
    }
  }

  protected ensureDownloadCapture(targetId?: string | null): Promise<void> {
    if (this.downloadsDisposed) return Promise.resolve();
    return (this.downloadCapturePromise = (
      this.downloadCapturePromise ?? Promise.resolve()
    )
      .catch(() => {})
      .then(() => this.setupDownloadCapture(targetId)));
  }

  protected async prepareDownloadCapture(
    _browser: BQLBrowserAPI,
  ): Promise<void> {
    void _browser;
  }

  protected get trackedDownloads(): Iterable<Readonly<DownloadState>> {
    return this.downloads.values();
  }

  protected onDownloadTracked(_download: Readonly<DownloadState>): void {
    void _download;
  }

  protected downloadMetadata(
    _download: Readonly<DownloadState>,
    _bytes: Buffer,
  ): Record<string, unknown> {
    void _download;
    void _bytes;
    return {};
  }

  protected onDownloadsPrepared(_downloads: Record<string, unknown>[]): void {
    void _downloads;
  }

  protected onDownloadsDisposed(): void {}

  private async setupDownloadCapture(targetId?: string | null): Promise<void> {
    const browserAPI = await this.browser();
    if (this.downloadsDisposed) return;
    const { browserCDP } = browserAPI;
    let browserContextId: string | undefined;
    if (targetId !== null) {
      const currentTargetId = targetId ?? browserAPI.getCurrentTargetId();
      if (currentTargetId === null) return;
      try {
        const { targetInfo } = (await browserCDP.send('Target.getTargetInfo', {
          targetId: currentTargetId,
        })) as { targetInfo: { browserContextId?: string } };
        browserContextId = targetInfo.browserContextId;
      } catch (error) {
        // A popup may close after its download completes. Existing capture
        // still owns those bytes; only this missing-target lookup is optional.
        if (
          targetId === undefined &&
          this.downloadCDP &&
          error instanceof ProtocolError &&
          error.originalMessage === 'No target with given id found'
        )
          return;
        throw error;
      }
    }
    if (this.downloadContexts.has(browserContextId)) return;
    await this.prepareDownloadCapture(browserAPI);
    const downloadRoot = await this.context.getConfig().getDownloadsDir();
    const downloadDir = (this.downloadDir ??= await mkdtemp(
      join(downloadRoot, 'agent-'),
    ));

    // Only the attached context is ours to configure. Keep this on the stable
    // browser connection: detaching a page session resets its download policy.
    await browserCDP.send('Browser.setDownloadBehavior', {
      behavior: 'allowAndName',
      downloadPath: downloadDir,
      eventsEnabled: true,
      browserContextId,
    });
    this.downloadContexts.add(browserContextId);
    if (this.downloadCDP) return;
    this.downloadCDP = browserCDP;

    browserCDP.on?.('Browser.downloadWillBegin', (p) => {
      if (this.downloadsDisposed) return;
      const { guid, suggestedFilename, url } = p as {
        guid: string;
        suggestedFilename: string;
        url?: string;
      };
      this.logger.info(
        `[agent download] willBegin: ${suggestedFilename} (${guid})`,
      );
      const entry = this.getOrCreateDownload(guid);
      if (!entry.filename) entry.filename = suggestedFilename;
      entry.url ??= url;
    });
    browserCDP.on?.('Browser.downloadProgress', (p) => {
      if (this.downloadsDisposed) return;
      const { guid, state, totalBytes, receivedBytes } = p as {
        guid: string;
        state: 'inProgress' | 'completed' | 'canceled';
        totalBytes?: number;
        receivedBytes?: number;
      };
      this.logger.debug(
        `[agent download] progress: ${guid} ${state} ${receivedBytes ?? 0}/${totalBytes ?? 0}`,
      );
      const entry = this.getOrCreateDownload(guid);
      if (typeof totalBytes === 'number' && totalBytes > 0) {
        entry.totalBytes = totalBytes;
      }
      if (typeof receivedBytes === 'number') {
        entry.receivedBytes = receivedBytes;
      }
      entry.state = state;
      this.progress$.next(entry);
    });
  }

  // Get-or-insert the entry for a guid (progress can arrive before willBegin).
  private getOrCreateDownload(guid: string): DownloadState {
    const existing = this.downloads.get(guid);
    if (existing) return existing;
    // Evict oldest (insertion order) once at the ceiling, before inserting.
    while (this.downloads.size >= MAX_TRACKED_DOWNLOADS) {
      const oldest = this.downloads.keys().next().value;
      if (oldest === undefined) break;
      this.downloads.delete(oldest);
    }
    const entry: DownloadState = {
      guid,
      filename: '',
      filePath: this.downloadDir
        ? this.safeDownloadPath(this.downloadDir, guid)
        : null,
      totalBytes: 0,
      receivedBytes: 0,
      state: 'inProgress',
    };
    this.downloads.set(guid, entry);
    this.onDownloadTracked(entry);
    return entry;
  }

  // Resolve once the download settles, exceeds the cap, stalls (no progress for
  // DOWNLOAD_STALL_MS), or its size-derived time budget elapses.
  private awaitDownload(
    entry: DownloadState,
    maxBytes: number,
  ): Promise<unknown> {
    const settled = (e: DownloadState) =>
      e.state !== 'inProgress' || e.totalBytes > maxBytes;
    if (settled(entry)) return Promise.resolve();
    return firstValueFrom(
      this.progress$.pipe(
        filter((e) => e.guid === entry.guid),
        rxTimeout({ each: DOWNLOAD_STALL_MS, with: () => EMPTY }),
        takeUntil(timer(downloadWaitBudgetMs(entry.totalBytes))),
        first(settled, null),
      ),
    );
  }

  // Best-effort cancel of an over-cap download so it stops using bandwidth
  private async cancelDownload(guid: string): Promise<void> {
    this.downloads.delete(guid);
    // GUIDs are browser-unique, but cancellation is context-scoped. The browser
    // rejects a GUID in any context other than the one that owns it.
    await Promise.all(
      [...this.downloadContexts].map((browserContextId) =>
        this.downloadCDP
          ?.send('Browser.cancelDownload', { guid, browserContextId })
          .catch(() => {}),
      ),
    );
  }

  // Only Chromium's GUID selects a file; the website's filename is metadata.
  private safeDownloadPath(
    downloadDir: string,
    filename: string,
  ): string | null {
    const filePath = join(downloadDir, filename);
    return resolve(filePath).startsWith(resolve(downloadDir) + sep)
      ? filePath
      : null;
  }

  // Best-effort cancel of tracked downloads, then remove only our directory.
  protected async cleanupDownloads(): Promise<void> {
    this.downloadsDisposed = true;
    try {
      this.onDownloadsDisposed();
    } finally {
      await this.downloadCapturePromise?.catch(() => {});
      await Promise.all(
        [...this.downloads.keys()].map((guid) => this.cancelDownload(guid)),
      );
      this.downloads.clear();
      if (this.downloadDir) {
        await rm(this.downloadDir, { recursive: true, force: true });
      }
    }
  }

  isKnownMethod(method: string): boolean {
    return (
      Object.hasOwn(this.agentResolvers, method) ||
      Object.hasOwn(this.bqlResolvers, method)
    );
  }

  enqueue(msg: ParsedEnvelope): void {
    this.queue.push(() => this.dispatch(msg));
  }

  handleMessage(data: WebSocket.RawData): void {
    if (this.client.readyState !== WebSocket.OPEN) return;
    const bytes = Array.isArray(data)
      ? data.reduce((sum, chunk) => sum + chunk.byteLength, 0)
      : data.byteLength;
    if (
      this.ossLimits &&
      (this.queue.length >= MAX_PENDING_COMMANDS ||
        this.pendingCommandBytes + bytes > this.ossLimits.maxPendingBytes)
    ) {
      this.client.close(1013, 'Agent command queue is full');
      return;
    }
    const msg = parseEnvelope(data, this.client);
    if (!msg) return;
    if (!this.isKnownMethod(msg.method)) {
      this.send({
        id: msg.id,
        error: {
          code: AgentErrorCode.UNKNOWN_METHOD,
          message: `Unknown method: ${msg.method}${this.unknownMethodHint()}`,
          retryable: false,
        },
      });
      return;
    }
    if (!this.ossLimits) {
      this.enqueue(msg);
      return;
    }
    this.pendingCommandBytes += bytes;
    this.queue.push(async () => {
      try {
        if (this.client.readyState === WebSocket.OPEN) await this.dispatch(msg);
      } finally {
        this.pendingCommandBytes -= bytes;
      }
    });
  }

  /** The tab this connection is currently driving. */
  public getActiveTargetId(): string | null {
    return this.session.currentTargetId;
  }

  getStepCount(): number {
    return this.#stepSeq;
  }

  private async fillFileChooser(
    files: UploadFileInput[],
  ): Promise<UploadFilesResult> {
    const noPicker = () =>
      new BadRequest(
        'uploadFile needs a "selector" when no file picker is waiting. Click the upload button first.',
      );
    const chooser = this.context.startedBrowser?.()?.takeFileChooser?.();
    if (!chooser) throw noPicker();
    if (!chooser.multiple && files.length > 1)
      return { ok: false, error: 'SingleFileOnly' };

    const { cdp, backendNodeId } = chooser;
    const { object } = await cdp
      .send('DOM.resolveNode', { backendNodeId })
      .catch((error: unknown) => {
        if (
          error instanceof Error &&
          error.message.includes('No node with given id found')
        ) {
          throw noPicker();
        }
        throw error;
      });
    const { objectId } = object;
    if (!objectId) throw noPicker();
    try {
      const { result } = await cdp.send('Runtime.callFunctionOn', {
        objectId,
        functionDeclaration: attachFiles.toString(),
        arguments: [{ value: files }, { value: false }, { value: true }],
        returnByValue: true,
      });
      return result.value ?? { ok: false, error: 'UploadFailed' };
    } finally {
      void cdp.send('Runtime.releaseObject', { objectId }).catch(() => {});
    }
  }

  private agentMethods(): Record<string, AgentResolver> {
    return {
      uploadFile: async (params) => {
        const { selector, files } = params as {
          selector?: string;
          files?: UploadFileInput[];
        };
        if (!Array.isArray(files) || files.length === 0) {
          throw new BadRequest('uploadFile requires a non-empty "files" array');
        }

        const maxBytes = this.transferLimit;
        const normalized = files.map((f) => ({
          ...f,
          mimeType: f.mimeType ?? inferMimeType(f.name),
        }));
        const totalBytes = files.reduce(
          (sum, f) => sum + Buffer.byteLength(f.content ?? '', 'base64'),
          0,
        );
        const baseProps = {
          file_count: files.length,
          total_bytes: totalBytes,
          mime_types: [...new Set(normalized.map((f) => f.mimeType))],
        };

        if (totalBytes > maxBytes) {
          this.onFileTransfer('File Uploaded', {
            ...baseProps,
            too_large: true,
            success: false,
          });
          return { ok: false, error: 'FileTooLarge', maxBytes };
        }

        try {
          let result: UploadFilesResult;
          if (selector) {
            const res = (await this.bqlResolvers.evaluate(
              { content: uploadFilesIIFE(selector, normalized) },
              this.context,
            )) as { value?: UploadFilesResult };
            result = res?.value ?? { ok: false, error: 'UploadFailed' };
          } else {
            result = await this.fillFileChooser(normalized);
          }
          this.onFileTransfer('File Uploaded', {
            ...baseProps,
            too_large: false,
            success: result.ok === true,
          });
          return result;
        } catch (e) {
          this.onFileTransfer('File Uploaded', {
            ...baseProps,
            too_large: false,
            success: false,
            error: 'UploadFailed',
          });
          throw e;
        }
      },

      getDownloads: async () => {
        this.assertCapture();
        await this.ensureDownloadCapture();
        const maxBytes = this.transferLimit;

        const entries = [...this.downloads];

        // Let in-flight downloads settle (bounded by size) so ones triggered
        // earlier in the batch surface now instead of forcing the caller to poll.
        await Promise.all(
          entries
            .filter(([, d]) => d.state === 'inProgress')
            .map(([, d]) => this.awaitDownload(d, maxBytes)),
        );

        const downloads = [];
        const cleanup: Array<() => void> = [];
        let remaining = this.ossLimits ? 4 * Math.ceil(maxBytes / 3) : Infinity;
        for (const [guid, d] of entries) {
          // Known to exceed the cap: never wait for or transfer it. Report
          // metadata + the source URL so the caller can fetch it directly.
          if (d.state !== 'completed' && d.totalBytes > maxBytes) {
            downloads.push({
              filename: d.filename,
              size: d.totalBytes,
              error: 'FileTooLarge',
              maxBytes,
              sourceUrl: d.url,
            });
            cleanup.push(() => void this.cancelDownload(guid));
            continue;
          }
          // Still downloading: report progress (don't drain) so the caller sees
          // it and collects it on a later browser touch.
          if (d.state === 'inProgress') {
            downloads.push({
              filename: d.filename,
              inProgress: true,
              receivedBytes: d.receivedBytes,
              totalBytes: d.totalBytes,
              sourceUrl: d.url,
            });
            continue;
          }
          if (d.state !== 'completed') {
            cleanup.push(() => void this.downloads.delete(guid));
            continue;
          }

          const filePath = d.filePath;
          if (!filePath) {
            downloads.push({
              filename: d.filename,
              error: 'ReadFailed',
              message: 'Invalid download path',
            });
            cleanup.push(() => void this.downloads.delete(guid));
            continue;
          }

          try {
            // Completed Chromium downloads already have their final size on disk.
            const { size } = await stat(filePath);
            const base = {
              filename: d.filename,
              mimeType: inferMimeType(d.filename),
              size,
            };
            if (size > maxBytes) {
              downloads.push({
                ...base,
                error: 'FileTooLarge',
                maxBytes,
                sourceUrl: d.url,
              });
            } else {
              const encodedSize = 4 * Math.ceil(size / 3);
              if (encodedSize > remaining) {
                downloads.push({
                  ...base,
                  inProgress: true,
                  receivedBytes: size,
                  totalBytes: size,
                  sourceUrl: d.url,
                });
                continue;
              }
              const bytes = await readFile(filePath);
              downloads.push({
                ...this.downloadMetadata(d, bytes),
                ...base,
                data: bytes.toString('base64'),
              });
              remaining -= encodedSize;
            }
          } catch (e) {
            downloads.push({
              filename: d.filename,
              error: 'ReadFailed',
              message: e instanceof Error ? e.message : String(e),
            });
          }
          cleanup.push(() => {
            void unlink(filePath).catch(() => {});
            this.downloads.delete(guid);
          });
        }

        this.onDownloadsPrepared(downloads);
        this.assertCapture();
        const result = { downloads };
        const properties = {
          download_count: downloads.length,
          total_bytes: downloads.reduce(
            (sum, d) => sum + (d.size ?? d.totalBytes ?? 0),
            0,
          ),
          oversized_count: downloads.filter((d) => d.error === 'FileTooLarge')
            .length,
          failed_count: downloads.filter((d) => d.error === 'ReadFailed')
            .length,
          in_progress_count: downloads.filter((d) => d.inProgress).length,
        };
        this.downloadCleanup.set(result, () => {
          cleanup.forEach((action) => action());
          if (properties.download_count > 0)
            this.onFileTransfer('Downloads Retrieved', properties);
        });
        return result;
      },

      snapshot: async (params) => {
        const guard = this.captureGuard();
        guard?.verify();
        const browserAPI = await this.browser();
        const { targetId, ...snapshotParams } = params as SnapshotParams & {
          targetId?: string;
        };
        snapshotParams.deepSelectors = this.snapshotDeepSelectors();
        snapshotParams.transformText = this.snapshotTextTransform();

        let result;
        if (targetId && targetId !== this.session.currentTargetId) {
          const targets = await browserAPI.listPageTargets();
          const target = targets.find((t) => t.id === targetId);
          if (!target) {
            throw new Error(`No target with given id: ${targetId}`);
          }
          const conn = await browserAPI.getTargetForConnection(target.id);
          try {
            result = await getPageSnapshot(conn as never, snapshotParams);
          } finally {
            conn.dispose();
          }
        } else {
          result = await getPageSnapshot(browserAPI.mainCDP, snapshotParams);
          // Only the active tab gets iframe enrichment — peeks (targetId set)
          // stay cheap and iframe targets can't be cleanly attributed to a
          // backgrounded tab.
          result = await this.addFrameElements(
            browserAPI,
            result,
            snapshotParams,
          );
        }

        // Best-effort: detection runs against mainCDP via the BQL evaluator,
        // so targetId peeks always report against the active tab.
        const detectedChallenges = await this.detectChallenges(browserAPI);

        // Enrich with multi-tab context so agents notice popups and
        // target=_blank without a separate getTabs round-trip.
        const tabs = await listTabs(
          this.session.browserPort,
          this.session.currentTargetId,
        );
        guard?.verify();
        return {
          ...result,
          tabs,
          activeTargetId: this.session.currentTargetId,
          detectedChallenges,
        };
      },

      getTabs: async () => {
        const tabs = await listTabs(
          this.session.browserPort,
          this.session.currentTargetId,
        );
        return { tabs, activeTargetId: this.session.currentTargetId };
      },

      switchTab: async (params) => {
        const { targetId, timeout } = params as {
          targetId?: string;
          timeout?: number;
        };
        if (!targetId) {
          throw new BadRequest('switchTab is required to provide a targetId');
        }

        const browserAPI = await this.browser();
        await this.ensureDownloadCapture(targetId);
        const result = await browserAPI.switchToWindow({ targetId, timeout });
        if (!result.success) {
          throw new Error(result.error);
        }

        this.session.currentTargetId = browserAPI.getCurrentTargetId();
        touchMRU(this.session, this.session.currentTargetId);
        return {
          success: true,
          targetId: this.session.currentTargetId,
          url: result.url,
          title: result.title,
        };
      },

      createTab: async (params) => {
        const {
          url,
          activate = true,
          waitUntil,
          timeout,
        } = params as {
          url?: string;
          activate?: boolean;
          waitUntil?: string;
          timeout?: number;
        };

        const browserAPI = await this.browser();
        // Vet the destination the caller actually asked for, before anything is
        // created, so rejection cannot consume a tab slot or switch the session.
        // This initial check does not replace the request-time redirect guard.
        const destination = url ?? 'about:blank';
        await this.assertNavigation(destination, 'agent createTab');

        // Create inertly in both branches. Background navigation must wait for
        // the browser-owned policy transport, not race target attachment.
        await this.ensureDownloadCapture(null);
        const createResult = (await browserAPI.browserCDP.send(
          'Target.createTarget',
          { url: 'about:blank' },
        )) as { targetId: string | null } | null;

        // Without a new target ID, switching would select an existing page.
        const newTargetId = createResult?.targetId;
        if (!newTargetId) {
          throw new Error('Tab limit exceeded (maxPages)');
        }

        if (activate) {
          await this.ensureDownloadCapture(newTargetId);
          const switchResult = await browserAPI.switchToWindow({
            targetId: newTargetId,
            timeout,
          });
          if (!switchResult.success) {
            throw new Error(switchResult.error);
          }
          this.session.currentTargetId = browserAPI.getCurrentTargetId();
          touchMRU(this.session, this.session.currentTargetId);

          if (url) {
            await browserAPI.goto({ url, waitUntil, timeout });
          }
        } else {
          try {
            await browserAPI.navigateBackgroundTarget(
              newTargetId,
              destination,
              timeout,
              waitUntil,
            );
          } catch (error) {
            const cleanupTimeout = Math.min(timeout || 2000, 2000);
            await firstValueFrom(
              from(
                browserAPI.browserCDP.send('Target.closeTarget', {
                  targetId: newTargetId,
                }),
              ).pipe(
                rxTimeout({
                  first: cleanupTimeout,
                  with: () =>
                    throwError(
                      () =>
                        new Error(
                          `"Background target cleanup" timed out after ${cleanupTimeout}ms`,
                        ),
                    ),
                }),
              ),
            ).catch((cleanupError) => {
              this.logger.error(
                'Failed to close background target after setup failure:',
                cleanupError,
              );
            });
            throw error;
          }
        }

        // Re-list to report accurate title/url for the new tab.
        const tabs = await listTabs(
          this.session.browserPort,
          this.session.currentTargetId,
        );
        const info = tabs.find((t) => t.targetId === newTargetId);
        return {
          targetId: newTargetId,
          url: info?.url ?? url ?? 'about:blank',
          title: info?.title ?? '',
          active: info?.active ?? activate,
        };
      },

      closeTab: async (params) => {
        const { targetId } = params as { targetId?: string };
        if (!targetId) {
          throw new BadRequest('closeTab is required to provide a targetId');
        }

        const browserAPI = await this.browser();

        const before = await browserAPI.listPageTargets();
        if (!before.some((t) => t.id === targetId)) {
          throw new Error(`No target with given id: ${targetId}`);
        }

        const wasActive = this.session.currentTargetId === targetId;

        await browserAPI.browserCDP.send('Target.closeTarget', { targetId });
        // Chromium can acknowledge the close before removing the target from
        // the list that getTabs and active-tab recovery read.
        const remaining = await firstValueFrom(
          timer(0, 25).pipe(
            exhaustMap(() => browserAPI.listPageTargets()),
            filter(
              (targets) => !targets.some((target) => target.id === targetId),
            ),
            rxTimeout({ first: 2000 }),
          ),
        );
        removeFromMRU(this.session, targetId);

        if (!wasActive) {
          return {
            success: true,
            activeTargetId: this.session.currentTargetId,
          };
        }

        // Active tab closed: pick the MRU survivor (target IDs are opaque,
        // so we can't sort by recency); fall back to any remaining tab.
        const remainingIds = new Set(remaining.map((t) => t.id));
        const next =
          this.session.mruTargets.find((id) => remainingIds.has(id)) ??
          remaining[0]?.id ??
          null;

        if (!next) {
          this.session.currentTargetId = null;
          return { success: true, activeTargetId: null };
        }

        try {
          await this.ensureDownloadCapture(next);
        } catch (error) {
          this.logger.error(
            'Failed to configure download capture after closing active tab',
            error,
          );
          this.session.currentTargetId = null;
          return { success: true, activeTargetId: null };
        }
        const switchResult = await browserAPI.switchToWindow({
          targetId: next,
        });
        if (!switchResult.success) {
          this.session.currentTargetId = null;
          return { success: true, activeTargetId: null };
        }
        this.session.currentTargetId = browserAPI.getCurrentTargetId();
        touchMRU(this.session, this.session.currentTargetId);
        return {
          success: true,
          activeTargetId: this.session.currentTargetId,
        };
      },
    };
  }
  private async dispatch(msg: ParsedEnvelope): Promise<void> {
    const { id } = msg;
    const call = this.isKnownMethod(msg.method)
      ? this.rewriteCall(msg.method, msg.params ?? {})
      : null;
    const method = call?.method ?? msg.method;
    const agentResolver =
      call && Object.hasOwn(this.agentResolvers, method)
        ? this.agentResolvers[method]
        : undefined;
    const bqlResolver =
      call && Object.hasOwn(this.bqlResolvers, method)
        ? this.bqlResolvers[method]
        : undefined;
    if (!agentResolver && !bqlResolver) {
      await this.sendError({
        id,
        error: new Error(`${AgentErrorCode.UNKNOWN_METHOD}: ${method}`),
        method,
      });
      return;
    }

    const { _prompt, ...params } = call!.params;
    const record: CommandRecord = {
      id,
      seq: ++this.#stepSeq,
      method,
      params,
      prompt: typeof _prompt === 'string' ? _prompt : undefined,
      startedAt: Date.now(),
    };
    let commandStarted = false;
    try {
      this.onCommandStart(record);
      commandStarted = true;
      const resolvedParams = this.commandDefaults(method, params);
      if (!agentResolver) await this.beforeBqlCommand(method, resolvedParams);
      const guard = method === 'snapshot' ? this.captureGuard() : null;
      const result = agentResolver
        ? await agentResolver(resolvedParams)
        : await bqlResolver!(resolvedParams, this.context);
      guard?.verify();
      if (method === 'snapshot') {
        const challenges = (result as { detectedChallenges?: unknown } | null)
          ?.detectedChallenges;
        record.challengeDetected =
          Array.isArray(challenges) && challenges.length > 0;
      }
      Object.assign(record, this.onCommandResult(record, result));
      if (!agentResolver && method === 'switchToWindow') {
        try {
          this.session.currentTargetId = (
            await this.browser()
          ).getCurrentTargetId();
          touchMRU(this.session, this.session.currentTargetId);
        } catch {
          // The target may have closed during the switch.
        }
        await this.ensureDownloadCapture();
      }
      if (
        [
          'click',
          'type',
          'checkbox',
          'select',
          'hover',
          'scroll',
          'evaluate',
          'uploadFile',
        ].includes(method)
      ) {
        await this.context.startedBrowser?.()?.settleFileChooser?.();
      }
      await this.send({ id, result }, method);
      this.onCommandReply(record, result);
    } catch (error) {
      const classified = this.classifyError(error, method);
      record.ok = false;
      record.errorCode =
        (error as { code?: string } | null)?.code ?? classified.code;
      record.errorClass = classified.errorClass;
      this.logger.error(`Agent method "${method}" error:`, error);
      await this.sendError({ id, error, method, params: call!.params });
    } finally {
      if (commandStarted) {
        record.settledAt = Date.now();
        try {
          await this.onCommandSettled(record);
        } catch (error) {
          this.logger.error('Agent command settlement hook failed:', error);
        }
      }
    }
  }

  protected async beforeBqlCommand(
    method: string,
    params: Record<string, unknown>,
  ): Promise<void> {
    // Any browser action may trigger a download. Set up the selected context
    // first; a later command can retry if this attempt fails.
    await this.ensureDownloadCapture(
      method === 'switchToWindow' && typeof params.targetId === 'string'
        ? params.targetId
        : undefined,
    );
  }

  protected commandDefaults(
    method: string,
    params: Record<string, unknown>,
  ): Record<string, unknown> {
    return applyDefaults(method, params);
  }

  private async sendError({
    id,
    error,
    method,
    params,
  }: {
    id: string | number;
    error: unknown;
    method: string;
    params?: Record<string, unknown>;
  }): Promise<void> {
    if (this.client.readyState !== WebSocket.OPEN) return;
    const { errorClass: _errorClass, ...classified } = this.classifyError(
      error,
      method,
    );
    void _errorClass;
    if (classified.code === AgentErrorCode.BROWSER_CRASHED) {
      this.send({ id, error: classified });
      this.client.close(1011, 'Browser session ended');
      return;
    }
    if (classified.code === AgentErrorCode.SELECTOR_NOT_FOUND) {
      const selector =
        typeof params?.selector === 'string' ? params.selector : '';
      const suggestion = selectorMissSuggestion(
        method,
        selector,
        false,
        classified.suggestion,
      );
      try {
        const guard = this.captureGuard();
        guard?.verify();
        const browser = await this.browser();
        const transformText = this.snapshotTextTransform();
        const snapshot = await this.addFrameElements(
          browser,
          await getPageSnapshot(browser.mainCDP, {
            deepSelectors: this.snapshotDeepSelectors(),
            transformText,
          }),
          { transformText },
        );
        guard?.verify();
        this.send({ id, error: { ...classified, suggestion, snapshot } });
        return;
      } catch (captureError) {
        if (
          this.classifyError(captureError, method).code ===
          AgentErrorCode.CAPTURE_BLOCKED
        ) {
          classified.suggestion = `${suggestion} No snapshot attached: capture protection is active.`;
        }
      }
    }
    this.send({ id, error: classified });
  }

  private send(
    payload: Record<string, unknown>,
    method?: string,
  ): void | Promise<void> {
    if (this.client.readyState === WebSocket.OPEN) {
      if (method === 'getDownloads') this.assertCapture();
      const notices = this.context.startedBrowser?.()?.takeNotices?.();
      const frame = JSON.stringify(
        this.redact({ ...payload, ...notices }, method),
      );
      const result = payload.result;
      const cleanup =
        method === 'getDownloads' &&
        typeof result === 'object' &&
        result !== null
          ? this.downloadCleanup.get(result)
          : undefined;
      if (cleanup) {
        return new Promise<void>((resolve, reject) => {
          this.client.send(frame, (error) =>
            error ? reject(error) : resolve(),
          );
        }).then(() => {
          cleanup();
          this.downloadCleanup.delete(result as object);
        });
      }
      this.client.send(frame);
    }
  }
}
