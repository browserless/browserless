import { cpus, totalmem } from 'node:os';
import { link, readFile, unlink, writeFile } from 'node:fs/promises';
import type { Config } from './config.js';
import { Logger } from './logger.js';
import type { Metrics } from './metrics.js';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export const TELEMETRY_DEFAULT_URL =
  'https://api.browserless.io/v1/oss/telemetry';
export type TelemetryEvent =
  'instance_started' | 'instance_heartbeat' | 'instance_stopped';

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IMAGES = [
  'chromium',
  'chrome',
  'edge',
  'firefox',
  'webkit',
  'multi',
  'sdk',
  'npm',
];
const { version } = createRequire(import.meta.url)('../package.json') as {
  version: string;
};

export const isTelemetryEnabled = (env: NodeJS.ProcessEnv): boolean =>
  !['true', '1', 'yes'].includes(
    env.DISABLE_TELEMETRY?.trim().toLowerCase() ?? '',
  ) &&
  !['true', '1'].includes(env.DO_NOT_TRACK ?? '') &&
  env.NODE_ENV !== 'test';

export const isCI = (env: NodeJS.ProcessEnv): boolean =>
  [
    'CI',
    'GITHUB_ACTIONS',
    'GITLAB_CI',
    'BUILDKITE',
    'CIRCLECI',
    'JENKINS_URL',
    'TF_BUILD',
  ].some((key) => Boolean(env[key]));

export class Telemetry {
  private readonly logger = new Logger('telemetry');
  private readonly env: NodeJS.ProcessEnv;
  private readonly fetch: typeof fetch;
  private readonly heartbeatMs: number;
  private interval?: NodeJS.Timeout;
  private state: 'idle' | 'starting' | 'started' | 'stopped' = 'idle';
  private instanceId = randomUUID() as string;
  private idPersisted = false;
  private previous?: ReturnType<Metrics['getLifetime']>;

  constructor(
    private readonly config: Pick<
      Config,
      'getDataDir' | 'getToken' | 'getConcurrent'
    >,
    private readonly metrics: Partial<Pick<Metrics, 'getLifetime'>>,
    opts: {
      env?: NodeJS.ProcessEnv;
      fetch?: typeof fetch;
      heartbeatMs?: number;
    } = {},
  ) {
    this.env = opts.env ?? process.env;
    this.fetch = opts.fetch ?? globalThis.fetch;
    this.heartbeatMs = opts.heartbeatMs ?? 24 * 60 * 60 * 1000;
  }

  public async start(): Promise<void> {
    if (this.state !== 'idle') return;
    if (!isTelemetryEnabled(this.env)) {
      this.logger.debug('Telemetry disabled');
      return;
    }
    this.state = 'starting';
    try {
      await this.loadInstanceId();
      if (this.state !== 'starting') return;
      this.state = 'started';
      console.info(
        'Anonymous usage telemetry is on. See https://github.com/browserless/browserless/blob/main/TELEMETRY.md — set DISABLE_TELEMETRY=true to turn it off.',
      );
      void this.send('instance_started');
      this.interval = setInterval(
        () => void this.send('instance_heartbeat'),
        this.heartbeatMs,
      ).unref();
    } catch {
      this.logger.debug('Could not start telemetry');
    }
  }

  public async stop(): Promise<void> {
    const started = this.state === 'started';
    this.state = 'stopped';
    clearInterval(this.interval);
    if (started) await this.send('instance_stopped', 1000);
  }

  private async loadInstanceId(): Promise<void> {
    const configuredId = this.env.TELEMETRY_INSTANCE_ID;
    if (configuredId && UUID_V4.test(configuredId)) {
      this.instanceId = configuredId;
      this.idPersisted = true;
      return;
    }
    try {
      const path = join(
        await this.config.getDataDir(),
        '.browserless-telemetry-id',
      );
      let savedId: string;
      try {
        savedId = (await readFile(path, 'utf8')).trim();
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return;
        // Publish a complete ID without replacing an existing file or racing
        // another process starting on the same data directory.
        const temp = `${path}.${this.instanceId}`;
        await writeFile(temp, `${this.instanceId}\n`, {
          mode: 0o600,
          flag: 'wx',
        });
        try {
          await link(temp, path);
          return;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') return;
          savedId = (await readFile(path, 'utf8')).trim();
        } finally {
          await unlink(temp).catch(() => {});
        }
      }
      if (UUID_V4.test(savedId)) {
        this.instanceId = savedId;
        this.idPersisted = true;
      }
    } catch {
      // An unavailable data directory leaves the ID in memory only.
    }
  }

  public buildPayload(event: TelemetryEvent): Record<string, unknown> {
    const image = this.env.BROWSERLESS_IMAGE ?? '';
    const concurrent = this.config.getConcurrent();
    const lifetime = this.metrics.getLifetime?.();
    const previous = this.previous;
    this.previous = lifetime;

    return {
      schema: 1,
      event,
      instance_id: this.instanceId,
      version: version.slice(0, 32),
      image: IMAGES.includes(image) ? image : 'npm',
      arch: process.arch,
      node: process.versions.node,
      cpus: Math.min(1024, cpus().length),
      memory_gb: Math.min(65536, Math.round(totalmem() / 2 ** 30)),
      uptime_hours: Math.round(process.uptime() / 360) / 10,
      id_persisted: this.idPersisted,
      ci: isCI(this.env),
      kubernetes: Boolean(this.env.KUBERNETES_SERVICE_HOST),
      token_set: this.config.getToken() !== null,
      ...(Number.isSafeInteger(concurrent) &&
        concurrent >= 0 &&
        concurrent <= 100000 && { concurrent_limit: concurrent }),
      ...(lifetime && {
        sessions: {
          successful: lifetime.successful - (previous?.successful ?? 0),
          error: lifetime.error - (previous?.error ?? 0),
          timedout: lifetime.timedout - (previous?.timedout ?? 0),
          queued: lifetime.queued - (previous?.queued ?? 0),
          rejected: lifetime.rejected - (previous?.rejected ?? 0),
          max_concurrent: lifetime.maxConcurrent,
        },
      }),
    };
  }

  protected async send(event: TelemetryEvent, timeoutMs = 3000): Promise<void> {
    try {
      const body = JSON.stringify(this.buildPayload(event));
      if (this.env.TELEMETRY_DEBUG === 'true') {
        console.info(`Telemetry (debug, not sent): ${body}`);
        return;
      }
      const response = await this.fetch(
        this.env.TELEMETRY_URL || TELEMETRY_DEFAULT_URL,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body,
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        },
      );
      if (response.body) await response.body.cancel();
    } catch {
      this.logger.debug('Could not send telemetry');
    }
  }
}
