/* eslint-disable no-unused-expressions */
import {
  Config,
  Hooks,
  Limiter,
  Metrics,
  Monitoring,
  WebHooks,
  WorkerLifecycle,
  WorkerWithdrawn,
  sleep,
} from '@browserless.io/browserless';
import Sinon from 'sinon';
import { expect } from 'chai';

const { spy } = Sinon;
const asyncNoop = () => Promise.resolve(undefined);
const noop = () => undefined;
const webHooks = Sinon.createStubInstance(WebHooks);
const hooks = Sinon.createStubInstance(Hooks);

const monitorings: Monitoring[] = [];
const trackMonitoring = (m: Monitoring): Monitoring => {
  monitorings.push(m);
  return m;
};

describe(`Limiter`, () => {
  afterEach(() => {
    monitorings.forEach((m) => m.stop());
    monitorings.length = 0;

    webHooks.callFailedHealthURL.resetHistory();
    webHooks.callQueueAlertURL.resetHistory();
    webHooks.callRejectAlertURL.resetHistory();
    webHooks.callTimeoutAlertURL.resetHistory();
    webHooks.callErrorAlertURL.resetHistory();

    hooks.before.resetHistory();
    hooks.after.resetHistory();
    hooks.browser.resetHistory();
    hooks.page.resetHistory();
  });

  it('limits and queues function calls, calls hooks, and calls queue alert urls', async () => {
    return new Promise((resolve, reject) => {
      const config = new Config();
      config.setQueueAlertURL('https://one.one.one.one');

      const monitoring = trackMonitoring(new Monitoring(config));
      const metrics = new Metrics();

      config.setConcurrent(1);
      config.setQueued(1);
      config.setTimeout(-1);

      const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
      const handler = spy();
      const job = limiter.limit(handler, asyncNoop, asyncNoop, noop);

      job();
      job();

      expect(handler.calledOnce).to.be.true;

      limiter.addEventListener('end', () => {
        try {
          expect(hooks.after.called).to.be.true;
          expect(handler.calledTwice).to.be.true;
          expect(webHooks.callQueueAlertURL.calledOnce).to.be.true;
          expect(metrics.get().queued).to.equal(1);
          expect(metrics.get().maxConcurrent).to.equal(1);
          expect(metrics.get().successful).to.equal(2);
        } catch (e) {
          return reject(e);
        }
        resolve(undefined);
      });
    });
  });

  it('passes through arguments', () =>
    new Promise((resolve, reject) => {
      const args = ['one', 'two', 'three'];
      const config = new Config();
      const metrics = new Metrics();
      const monitoring = trackMonitoring(new Monitoring(config));
      config.setConcurrent(1);
      config.setQueued(0);
      config.setTimeout(-1);

      const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
      const handler = spy();
      const job = limiter.limit(handler, asyncNoop, asyncNoop, noop);
      // @ts-ignore will fix later
      job(...args);
      expect(handler.args[0]).to.eql(args);

      limiter.addEventListener('end', () => {
        try {
          expect(hooks.after.args[0][0]).to.have.property('start');
          expect(hooks.after.args[0][0]).to.have.property(
            'status',
            'successful',
          );
        } catch (e) {
          return reject(e);
        }
        resolve(undefined);
      });
    }));

  it('waits to run jobs until the first are done', async () => {
    const config = new Config();
    const monitoring = trackMonitoring(new Monitoring(config));
    const metrics = new Metrics();
    config.setConcurrent(1);
    config.setQueued(1);
    config.setTimeout(-1);

    const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
    const handlerOne = () => new Promise((r) => setTimeout(r, 50));
    const handlerTwo = spy();

    const jobOne = limiter.limit(handlerOne, asyncNoop, asyncNoop, noop);
    const jobTwo = limiter.limit(handlerTwo, asyncNoop, asyncNoop, noop);

    const wait = jobOne();
    jobTwo();

    expect(handlerTwo.calledOnce).to.be.false;
    await wait;
    await sleep(10);
    expect(handlerTwo.calledOnce).to.be.true;
  });

  it('continues to process jobs even if an earlier job errors', (d) => {
    const config = new Config();
    const monitoring = trackMonitoring(new Monitoring(config));
    const metrics = new Metrics();

    config.setConcurrent(1);
    config.setQueued(1);
    config.setTimeout(-1);

    const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
    const errorJob = () =>
      Promise.reject(new Error('Danger, danger. High voltage!'));
    const okJob = spy();

    const jobOne = limiter.limit(errorJob, asyncNoop, asyncNoop, noop);
    const jobTwo = limiter.limit(okJob, asyncNoop, asyncNoop, noop);

    jobOne();
    jobTwo();

    limiter.addEventListener('end', () => {
      expect(okJob.calledOnce).to.be.true;
      d(undefined);
    });
  });

  it('settles job accounting when an after-hook throws synchronously', async () => {
    const config = new Config();
    const lifecycle = new WorkerLifecycle();
    const customHooks = Sinon.createStubInstance(Hooks);
    customHooks.after.throws(new Error('billing unavailable'));
    const limiter = new Limiter(
      config,
      new Metrics(),
      trackMonitoring(new Monitoring(config)),
      webHooks,
      customHooks,
    );
    limiter.setLifecycle(lifecycle);
    await limiter.limit(
      async (_req: object) => undefined,
      asyncNoop,
      asyncNoop,
      noop,
    )({});
    await sleep(0);
    expect(lifecycle.snapshot().tracked).to.deep.equal({});
    expect(lifecycle.snapshot().failures.map((f) => f.message)).to.deep.equal([
      'billing unavailable',
    ]);
  });

  it('keeps admission open until settled jobs hand off to their after-hooks', async () => {
    class CustomLimiter extends Limiter {
      // Existing extension fields must not collide with internal job tracking.
      public activeJobs = 'extension-owned state';
      protected handleSuccess() {}
      protected handleFail() {}
    }
    for (const LimiterClass of [Limiter, CustomLimiter]) {
      for (const fails of [false, true]) {
        const config = new Config();
        const lifecycle = new WorkerLifecycle();
        const monitoring = trackMonitoring(new Monitoring(config));
        const limiter = new LimiterClass(
          config,
          new Metrics(),
          monitoring,
          webHooks,
          hooks,
        );
        limiter.setLifecycle(lifecycle);
        const req = {};
        const job = limiter.limit(
          async (received: object) => {
            expect(received).to.equal(req);
            if (fails) throw new Error('handler failed');
          },
          asyncNoop,
          asyncNoop,
          noop,
        );
        const request = lifecycle.track('route-request', job(req), {
          owner: req,
          required: false,
        });
        lifecycle.withdraw({ bootId: lifecycle.bootId, generation: 0 });
        const close = () =>
          lifecycle.tryCloseAdmission({
            bootId: lifecycle.bootId,
            generation: lifecycle.generation,
          });
        const snapshot = await request.then(close, close);
        expect(snapshot.state).to.equal('withdrawn');
        await sleep(0);
        expect(lifecycle.snapshot().tracked).to.deep.equal({});
        await lifecycle.whenIdle();
        expect((await close()).drainComplete).to.equal(true);
        expect(lifecycle.snapshot().failures).to.deep.equal([]);
      }
    }
  });

  it('clears ended-queue tracking only after its active job settles', async () => {
    for (const endAt of ['event', 'start', 'pending', 'settled']) {
      for (const fails of [false, true]) {
        const config = new Config();
        const lifecycle = new WorkerLifecycle();
        const monitoring = trackMonitoring(new Monitoring(config));
        const limiter = new Limiter(
          config,
          new Metrics(),
          monitoring,
          webHooks,
          hooks,
        );
        limiter.setLifecycle(lifecycle);
        if (endAt === 'event') {
          limiter.addEventListener('start', () => limiter.end());
        }
        let finish!: () => void;
        const pending = new Promise<void>((resolve) => (finish = resolve));
        let started!: () => void;
        const entered = new Promise<void>((resolve) => (started = resolve));
        const job = limiter.limit(
          async () => {
            if (endAt === 'start') limiter.end();
            started();
            await pending;
            if (fails) throw new Error('handler failed');
          },
          asyncNoop,
          asyncNoop,
          noop,
        );
        const request = job();
        await entered;
        lifecycle.withdraw({ bootId: lifecycle.bootId, generation: 0 });
        const close = () =>
          lifecycle.tryCloseAdmission({
            bootId: lifecycle.bootId,
            generation: lifecycle.generation,
          });
        if (endAt === 'pending') limiter.end();
        if (endAt === 'settled') {
          request.then(
            () => limiter.end(),
            () => limiter.end(),
          );
        }
        expect((await close()).state).to.equal('withdrawn');
        finish();
        await request.catch(noop);
        await sleep(0);
        expect((await close()).drainComplete).to.equal(true);
        expect(lifecycle.snapshot().tracked).to.deep.equal({});
      }
    }
  });

  it('keeps timed-out execution tracked until it settles', async () => {
    for (const fails of [false, true]) {
      const config = new Config();
      config.setTimeout(10);
      const lifecycle = new WorkerLifecycle();
      const limiter = new Limiter(
        config,
        new Metrics(),
        trackMonitoring(new Monitoring(config)),
        webHooks,
        hooks,
      );
      limiter.setLifecycle(lifecycle);
      let finish!: () => void;
      const pending = new Promise<void>((resolve) => (finish = resolve));
      const timedout = new Promise<void>((resolve) =>
        limiter.addEventListener('timeout', () => resolve(), { once: true }),
      );
      const request = limiter
        .limit(
          async () => {
            await pending;
            if (fails) throw new Error('late failure');
          },
          noop,
          noop,
          noop,
        )()
        .catch(noop);
      await timedout;
      await sleep(0);
      lifecycle.withdraw({ bootId: lifecycle.bootId, generation: 0 });
      const close = () =>
        lifecycle.tryCloseAdmission({
          bootId: lifecycle.bootId,
          generation: lifecycle.generation,
        });
      try {
        expect((await close()).state).to.equal('withdrawn');
      } finally {
        finish();
        await request;
      }
      await lifecycle.whenIdle();
      expect((await close()).drainComplete).to.equal(true);
    }
  });

  it('withdrawal rejection finishes running metrics without an error alert', async () => {
    const config = new Config();
    const metrics = new Metrics();
    const monitoring = trackMonitoring(new Monitoring(config));
    const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
    let failures = 0;
    for (const error of [new WorkerWithdrawn(), new Error('unexpected')]) {
      const job = limiter.limit(
        async () => {
          throw error;
        },
        asyncNoop,
        asyncNoop,
        noop,
      );
      await job().catch(noop);
      await sleep(0);
      expect(metrics.get()).to.have.property('running', 0);
      expect(metrics.get().maxConcurrent).to.equal(1);
      expect(metrics.get().error).to.equal(++failures);
      expect(webHooks.callErrorAlertURL.callCount).to.equal(
        error instanceof WorkerWithdrawn ? 0 : 1,
      );
    }
  });

  it('bubbles up errors', async () => {
    const config = new Config();
    const monitoring = trackMonitoring(new Monitoring(config));
    const metrics = new Metrics();
    const error = new Error('WOW');

    config.setConcurrent(1);
    config.setQueued(1);
    config.setTimeout(-1);

    const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
    const spy = () => new Promise((_r, rej) => rej(error));

    const job = limiter.limit(spy, asyncNoop, asyncNoop, noop);
    await job().catch(noop);

    limiter.addEventListener('error', (res) => {
      // 'end' callback fires before the failed callback hooks do, so nextTick to wait
      process.nextTick(() => {
        expect(res.detail.error).to.eql(error);
        expect(metrics.get().successful).to.eql(0);
        expect(metrics.get().error).to.eql(1);
        expect(webHooks.callErrorAlertURL.getCalls()[0].firstArg).to.include(
          error,
        );
        expect(webHooks.callErrorAlertURL.calledOnce).to.be.true;
        expect(hooks.after.args[0][0]).to.have.property('status', 'error');
      });
    });
  });

  it('calls an error handler with arguments if there are too many function calls', () => {
    const args = ['one', 'two', 'three'];
    const config = new Config();
    const monitoring = trackMonitoring(new Monitoring(config));
    const metrics = new Metrics();
    config.setConcurrent(1);
    config.setQueued(0);
    config.setTimeout(-1);

    const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);

    const handler = spy();
    const onError = spy();
    const job = limiter.limit(handler, onError, noop, noop);

    job();
    // @ts-ignore
    job(...args);

    expect(webHooks.callRejectAlertURL.calledOnce).to.be.true;
    expect(handler.calledOnce).to.be.true;
    expect(onError.calledOnce).to.be.true;
    expect(onError.args[0]).to.eql(args);
  });

  it('calls a timeout handler with arguments if a job takes too long', () =>
    new Promise((resolve, reject) => {
      const args = ['one', 'two', 'three'];
      const config = new Config();
      const metrics = new Metrics();
      const monitoring = trackMonitoring(new Monitoring(config));
      config.setConcurrent(1);
      config.setQueued(0);
      config.setTimeout(10);

      let timer: NodeJS.Timer;
      const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
      const handler = () =>
        new Promise((d) => (timer = global.setTimeout(d, 1000)));

      const onTimeout = (...calledArgs: unknown[]) => {
        clearTimeout(timer as unknown as number);
        expect(calledArgs).to.eql(args);
        expect(webHooks.callTimeoutAlertURL.calledOnce).to.be.true;
      };

      const job = limiter.limit(handler, noop, onTimeout, noop);

      // @ts-ignore
      job(...args);

      limiter.addEventListener('end', () => {
        try {
          expect(hooks.after.args[0][0]).to.have.property('status', 'timedout');
        } catch (e) {
          return reject(e);
        }
        resolve(undefined);
      });
    }));

  it('allows overriding the timeouts', async () => {
    const config = new Config();
    const metrics = new Metrics();
    const monitoring = trackMonitoring(new Monitoring(config));
    config.setConcurrent(2);
    config.setQueued(0);
    config.setTimeout(1);

    const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
    const onTimeout = spy();
    const handler = async () => new Promise((r) => setTimeout(r, 10));

    const job = limiter.limit(handler, noop, onTimeout, noop);
    const jobTwo = limiter.limit(handler, noop, onTimeout, () => 20);

    job();
    jobTwo();

    await sleep(25);

    expect(onTimeout.calledOnce).to.be.true;
  });

  it(`doesn't call a timeout handler if the job finishes in time`, async () => {
    const config = new Config();
    const metrics = new Metrics();
    const monitoring = trackMonitoring(new Monitoring(config));
    config.setConcurrent(1);
    config.setQueued(0);
    config.setTimeout(20);

    const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
    const handler = () => new Promise((r) => setTimeout(r, 1));
    const timeout = spy();
    const job = limiter.limit(handler, noop, timeout, noop);
    await job();

    expect(timeout.called).not.to.be.true;
    expect(webHooks.callTimeoutAlertURL.calledOnce).not.to.be.true;
  });

  it(`doesn't time out jobs when the timeout is set to -1 at startup`, async () => {
    const config = new Config();
    const metrics = new Metrics();
    const monitoring = trackMonitoring(new Monitoring(config));
    config.setConcurrent(1);
    config.setQueued(0);
    config.setTimeout(-1);

    const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
    expect(limiter.timeout).to.equal(0);
    const handler = () => new Promise((r) => setTimeout(r, 20));
    const timeout = spy();
    const job = limiter.limit(handler, noop, timeout, noop);
    await job();

    expect(timeout.called).not.to.be.true;
    expect(webHooks.callTimeoutAlertURL.called).not.to.be.true;
  });

  it(`won't add items to the queue when reached`, () =>
    new Promise((r) => {
      const config = new Config();
      const monitoring = trackMonitoring(new Monitoring(config));
      const metrics = new Metrics();
      config.setConcurrent(1);
      config.setQueued(0);
      config.setTimeout(-1);

      const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);

      const handler = spy();
      const job = limiter.limit(handler, noop, noop, noop);

      job();
      job();

      expect(limiter.length).to.equal(1);

      limiter.addEventListener('end', () => {
        expect(limiter.length).to.equal(0);
        expect(handler.calledOnce).to.be.true;
        expect(webHooks.callRejectAlertURL.calledOnce).to.be.true;
        r(undefined);
      });
    }));

  it(`won't add items when health is bad`, () =>
    new Promise((r) => {
      const config = new Config();
      config.enableHealthChecks(true);
      config.setCPULimit(1);
      config.setMemoryLimit(1);

      const monitoring = trackMonitoring(new Monitoring(config));
      const metrics = new Metrics();
      config.setConcurrent(10);
      config.setQueued(10);
      config.setTimeout(-1);

      const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);

      const handler = spy();
      const job = limiter.limit(handler, noop, noop, noop);

      job().catch(() => {
        expect(limiter.length).to.equal(0);
        expect(handler.calledOnce).to.be.false;
        expect(webHooks.callFailedHealthURL.calledOnce).to.be.true;
        r(undefined);
      });
    }));

  it(`will add items when health is good`, () =>
    new Promise((r) => {
      const config = new Config();
      config.enableHealthChecks(true);
      config.setCPULimit(100);
      config.setMemoryLimit(100);

      const metrics = new Metrics();
      const monitoring = trackMonitoring(new Monitoring(config));
      config.setConcurrent(10);
      config.setQueued(10);
      config.setTimeout(-1);

      const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);

      const handler = spy();
      const job = limiter.limit(handler, noop, noop, noop);

      job();

      limiter.addEventListener('end', () => {
        expect(limiter.length).to.equal(0);
        expect(handler.calledOnce).to.be.true;
        expect(webHooks.callFailedHealthURL.calledOnce).to.be.false;
        r(undefined);
      });
    }));

  it('excludes queue wait time from the reported job duration', async () => {
    const config = new Config();
    const monitoring = trackMonitoring(new Monitoring(config));
    const metrics = new Metrics();
    config.setConcurrent(1);
    config.setQueued(1);

    const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
    limiter.timeout = 10000;

    const queueWaitMs = 200;
    const executionMs = 50;

    const blockingHandler = async () => sleep(queueWaitMs);
    const queuedHandler = async () => sleep(executionMs);

    const blockingJob = limiter.limit(
      blockingHandler,
      asyncNoop,
      asyncNoop,
      noop,
    );
    const queuedJob = limiter.limit(queuedHandler, asyncNoop, asyncNoop, noop);

    const queuedAt = Date.now();
    blockingJob();
    await queuedJob();
    await sleep(50);

    const afterArgs = hooks.after.getCall(1).args[0];
    const billedStart: number = afterArgs.start;

    // The billed start must be AFTER the queue wait ended
    expect(billedStart - queuedAt).to.be.greaterThanOrEqual(queueWaitMs - 20);

    // The billed duration should approximate execution time, not execution + wait
    const billedDuration = Date.now() - billedStart;
    expect(billedDuration).to.be.lessThan(executionMs + 150);
  });

  it('rejects via overCapacityFn when MachineStatsSource reports CPU overloaded', async () => {
    const sandbox = Sinon.createSandbox();
    try {
      const config = new Config();
      config.setConcurrent(5);
      config.setQueued(5);
      config.setTimeout(-1);
      // MAX_CPU_PERCENT defaults to 99; force a low ceiling.
      sandbox.stub(config, 'getCPULimit').returns(10);
      sandbox.stub(config, 'getHealthChecksEnabled').returns(true);

      const overloadedSource = {
        name: 'fake-overloaded',
        read: async () => ({ cpu: 0.95, memory: 0.1 }),
      };
      const monitoring = new Monitoring(config, overloadedSource);
      const metrics = new Metrics();

      const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
      const overCapacity = sandbox.spy();
      const handler = sandbox.spy(asyncNoop);

      const job = limiter.limit(handler, overCapacity, asyncNoop, noop);
      let rejection: Error | undefined;
      await job().catch((err) => {
        rejection = err as Error;
      });

      expect(rejection).to.be.instanceOf(Error);
      expect(rejection?.message).to.match(/health check/i);
      expect(overCapacity.calledOnce).to.be.true;
      expect(handler.called).to.be.false;
      expect(metrics.get().rejected).to.equal(1);
    } finally {
      sandbox.restore();
    }
  });

  it('skips health-check rejection when bypassLimitsFn returns true', async () => {
    const sandbox = Sinon.createSandbox();
    try {
      const config = new Config();
      config.setConcurrent(5);
      config.setQueued(5);
      config.setTimeout(-1);
      sandbox.stub(config, 'getCPULimit').returns(10);
      sandbox.stub(config, 'getHealthChecksEnabled').returns(true);

      const overloadedSource = {
        name: 'fake-overloaded',
        read: async () => ({ cpu: 0.95, memory: 0.1 }),
      };
      const monitoring = trackMonitoring(
        new Monitoring(config, overloadedSource),
      );
      const metrics = new Metrics();

      const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
      const overCapacity = sandbox.spy();
      const handler = sandbox.spy(async (_label: string) => undefined);
      const bypass = sandbox.stub<[string], boolean>().returns(true);

      const job = limiter.limit(handler, overCapacity, asyncNoop, noop, bypass);
      await job('arg-zero');

      expect(bypass.calledOnceWith('arg-zero')).to.be.true;
      expect(overCapacity.called).to.be.false;
      expect(handler.calledOnce).to.be.true;
      expect(metrics.get().rejected).to.equal(0);
    } finally {
      sandbox.restore();
    }
  });

  it('skips queue-capacity rejection when bypassLimitsFn returns true', async () => {
    const sandbox = Sinon.createSandbox();
    try {
      const config = new Config();
      config.setConcurrent(1);
      config.setQueued(0);
      config.setTimeout(-1);

      const monitoring = trackMonitoring(new Monitoring(config));
      const metrics = new Metrics();

      const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
      const overCapacity = sandbox.spy();
      const slow = async (_label: string) => sleep(50);
      const reconnect = sandbox.spy(async (_label: string) => undefined);
      const bypass = (label: string) => label === 'reconnect';

      const slowJob = limiter.limit(
        slow,
        overCapacity,
        asyncNoop,
        noop,
        bypass,
      );
      const reconnectJob = limiter.limit(
        reconnect,
        overCapacity,
        asyncNoop,
        noop,
        bypass,
      );

      const slowPromise = slowJob('fresh');
      await reconnectJob('reconnect');

      expect(reconnect.calledOnce).to.be.true;
      expect(overCapacity.called).to.be.false;
      await slowPromise;
    } finally {
      sandbox.restore();
    }
  });

  it('rejects when bypassLimitsFn throws instead of hanging', async () => {
    const sandbox = Sinon.createSandbox();
    try {
      const config = new Config();
      config.setConcurrent(5);
      config.setQueued(5);
      config.setTimeout(-1);

      const monitoring = trackMonitoring(new Monitoring(config));
      const metrics = new Metrics();

      const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
      const handler = sandbox.spy(asyncNoop);
      const overCapacity = sandbox.spy();
      const bypass = () => {
        throw new Error('predicate exploded');
      };

      const job = limiter.limit(handler, overCapacity, asyncNoop, noop, bypass);
      let rejection: Error | undefined;
      await job().catch((err) => {
        rejection = err as Error;
      });

      expect(rejection).to.be.instanceOf(Error);
      expect(rejection?.message).to.equal('predicate exploded');
      expect(handler.called).to.be.false;
      expect(overCapacity.calledOnce).to.be.true;
      expect(webHooks.callRejectAlertURL.calledOnce).to.be.true;
      expect(metrics.get().rejected).to.equal(1);
    } finally {
      sandbox.restore();
    }
  });

  it('still rejects when bypassLimitsFn returns false', async () => {
    const sandbox = Sinon.createSandbox();
    try {
      const config = new Config();
      config.setConcurrent(5);
      config.setQueued(5);
      config.setTimeout(-1);
      sandbox.stub(config, 'getCPULimit').returns(10);
      sandbox.stub(config, 'getHealthChecksEnabled').returns(true);

      const overloadedSource = {
        name: 'fake-overloaded',
        read: async () => ({ cpu: 0.95, memory: 0.1 }),
      };
      const monitoring = trackMonitoring(
        new Monitoring(config, overloadedSource),
      );
      const metrics = new Metrics();

      const limiter = new Limiter(config, metrics, monitoring, webHooks, hooks);
      const overCapacity = sandbox.spy();
      const handler = sandbox.spy(asyncNoop);
      const bypass = sandbox.stub().returns(false);

      const job = limiter.limit(handler, overCapacity, asyncNoop, noop, bypass);
      let rejection: Error | undefined;
      await job().catch((err) => {
        rejection = err as Error;
      });

      expect(rejection).to.be.instanceOf(Error);
      expect(rejection?.message).to.match(/health check/i);
      expect(overCapacity.calledOnce).to.be.true;
      expect(handler.called).to.be.false;
    } finally {
      sandbox.restore();
    }
  });
});
