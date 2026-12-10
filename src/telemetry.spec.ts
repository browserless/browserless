import {
  Metrics,
  Telemetry,
  isCI,
  isTelemetryEnabled,
} from '@browserless.io/browserless';
import { expect } from 'chai';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { stub } from 'sinon';

const instanceId = '0b5f6a1e-8c2d-4f3a-9b7e-1d2c3b4a5f60';
const config = {
  getToken: () => 'fixture-token-value',
  getConcurrent: () => 10,
  getDataDir: async (): Promise<string> => {
    throw new Error('unavailable');
  },
};

describe('OSS telemetry', () => {
  it('honors both opt-out switches and disables sending in tests', () => {
    for (const value of ['true', 'TRUE', '1', ' yes ']) {
      expect(isTelemetryEnabled({ DISABLE_TELEMETRY: value })).to.equal(false);
    }
    for (const value of ['false', '0', '']) {
      expect(isTelemetryEnabled({ DISABLE_TELEMETRY: value })).to.equal(true);
    }
    for (const value of ['1', 'true']) {
      expect(isTelemetryEnabled({ DO_NOT_TRACK: value })).to.equal(false);
    }
    expect(isTelemetryEnabled({ DO_NOT_TRACK: '0' })).to.equal(true);
    expect(isTelemetryEnabled({ NODE_ENV: 'test' })).to.equal(false);
    expect(isTelemetryEnabled({})).to.equal(true);
  });

  it('recognizes non-empty CI flags', () => {
    expect(isCI({})).to.equal(false);
    expect(isCI({ CI: '' })).to.equal(false);
    for (const flag of [
      'CI',
      'GITHUB_ACTIONS',
      'GITLAB_CI',
      'BUILDKITE',
      'CIRCLECI',
      'JENKINS_URL',
      'TF_BUILD',
    ]) {
      expect(isCI({ [flag]: 'true' }), flag).to.equal(true);
    }
  });

  it('sends only allow-listed fields and session deltas across resets', () => {
    const metrics = new Metrics();
    const telemetry = new Telemetry(config, metrics, {
      env: {
        BROWSERLESS_IMAGE: 'chromium',
        KUBERNETES_SERVICE_HOST: '192.0.2.20',
      },
    });
    for (let i = 0; i < 5; i++) metrics.addSuccessful(1);
    const first = telemetry.buildPayload('instance_started');
    expect(first).to.have.all.keys(
      'schema',
      'event',
      'instance_id',
      'version',
      'image',
      'arch',
      'node',
      'cpus',
      'memory_gb',
      'uptime_hours',
      'id_persisted',
      'ci',
      'kubernetes',
      'token_set',
      'concurrent_limit',
      'sessions',
    );
    expect(first).to.include({
      token_set: true,
      kubernetes: true,
      image: 'chromium',
    });
    expect(JSON.stringify(first)).not.to.match(
      /fixture-token-value|192\.0\.2\.20/,
    );
    expect(first.sessions).to.have.property('successful', 5);
    metrics.reset();
    for (let i = 0; i < 3; i++) metrics.addSuccessful(1);
    expect(
      telemetry.buildPayload('instance_heartbeat').sessions,
    ).to.have.property('successful', 3);
    const custom = new Telemetry(
      config,
      {},
      { env: { BROWSERLESS_IMAGE: 'unrecognized' } },
    ).buildPayload('instance_started');
    expect(custom.image).to.equal('npm');
    expect(custom).not.to.have.property('sessions');
  });

  it('persists a random ID when possible and honors a configured UUID', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'browserless-telemetry-'));
    const noNetwork = stub().resolves(new Response(null, { status: 204 }));
    async function start(
      env: NodeJS.ProcessEnv,
      getDataDir: () => Promise<string>,
    ) {
      const telemetry = new Telemetry(
        { ...config, getDataDir },
        new Metrics(),
        { env, fetch: noNetwork },
      );
      await telemetry.start();
      try {
        return telemetry.buildPayload('instance_started');
      } finally {
        await telemetry.stop();
      }
    }
    try {
      const first = await start(
        { TELEMETRY_INSTANCE_ID: 'abc' },
        async () => dir,
      );
      expect(first.id_persisted).to.equal(false);
      expect(first.instance_id).to.match(/^[\da-f-]{36}$/);
      expect(
        (await readFile(join(dir, '.browserless-telemetry-id'), 'utf8')).trim(),
      ).to.equal(first.instance_id);
      expect(await start({}, async () => dir)).to.include({
        instance_id: first.instance_id,
        id_persisted: true,
      });
      const idFile = join(dir, '.browserless-telemetry-id');
      await writeFile(idFile, 'operator-owned content');
      expect(await start({}, async () => dir)).to.include({
        id_persisted: false,
      });
      expect(await readFile(idFile, 'utf8')).to.equal('operator-owned content');
      expect(
        await start({ TELEMETRY_INSTANCE_ID: instanceId }, config.getDataDir),
      ).to.include({ instance_id: instanceId, id_persisted: true });
      expect(await start({}, config.getDataDir))
        .to.include({ id_persisted: false })
        .and.have.property('instance_id')
        .that.matches(/^[\da-f-]{36}$/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('posts start, heartbeat and stop without credentials, then clears the timer', async () => {
    const post = stub().resolves(new Response(null, { status: 204 }));
    const telemetry = new Telemetry(config, new Metrics(), {
      env: {},
      fetch: post,
      heartbeatMs: 10,
    });
    await telemetry.start();
    try {
      await delay(50);
    } finally {
      await telemetry.stop();
    }
    expect(post.firstCall.args[0]).to.equal(
      'https://api.browserless.io/v1/oss/telemetry',
    );
    expect(post.firstCall.args[1]).to.include({ method: 'POST' });
    expect(post.firstCall.args[1].headers).to.deep.equal({
      'content-type': 'application/json',
    });
    const events = post.args.map(([, init]) => JSON.parse(init.body).event);
    expect(events[0]).to.equal('instance_started');
    expect(events.slice(1, -1)).to.include('instance_heartbeat');
    expect(events.at(-1)).to.equal('instance_stopped');
    await delay(30);
    expect(post.callCount).to.equal(events.length);
  });

  it('does not post or read the data directory after opt-out', async () => {
    const post = stub();
    const getDataDir = stub().resolves('never read');
    const telemetry = new Telemetry({ ...config, getDataDir }, new Metrics(), {
      env: { DISABLE_TELEMETRY: 'true' },
      fetch: post,
      heartbeatMs: 10,
    });
    await telemetry.start();
    await delay(30);
    await telemetry.stop();
    expect(post.callCount).to.equal(0);
    expect(getDataDir.callCount).to.equal(0);
  });

  it('previews without sending and honors the URL override for real sends', async () => {
    const post = stub().rejects(new Error('unavailable'));
    const info = stub(console, 'info');
    try {
      const debug = new Telemetry(config, new Metrics(), {
        env: { TELEMETRY_DEBUG: 'true' },
        fetch: post,
      });
      await debug.start();
      await debug.stop();
      expect(post.callCount).to.equal(0);
      expect(
        info.args.some(
          ([line]) =>
            line.includes('Telemetry (debug, not sent):') &&
            line.includes('instance_started'),
        ),
      ).to.equal(true);
    } finally {
      info.restore();
    }
    const telemetry = new Telemetry(config, new Metrics(), {
      env: { TELEMETRY_URL: 'http://127.0.0.1:4100/probe' },
      fetch: post,
    });
    await telemetry.start();
    await telemetry.stop();
    expect(post.callCount).to.equal(2);
    expect(post.firstCall.args[0]).to.equal('http://127.0.0.1:4100/probe');
  });
});
