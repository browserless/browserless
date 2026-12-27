import { strict as assert } from 'node:assert';
import { once, EventEmitter } from 'node:events';
import { readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Context } from '../context.js';
import { AgentAPI } from './agent-api.js';
import type { CommandRecord } from './types.js';

describe('AgentAPI extension hooks', () => {
  it('distinguishes a picker resolution timeout from a missing input', async () => {
    const replies = new EventEmitter();
    let failure = '';
    const api = new AgentAPI(
      {
        getRequest: () => ({ headers: {} }),
        startedBrowser: () => ({
          takeFileChooser: () => ({
            backendNodeId: 42,
            cdp: {
              send: async () => {
                throw new Error(failure);
              },
            },
          }),
        }),
        close: async () => {},
      } as unknown as Context,
      {
        readyState: 1,
        send: (frame: string) => replies.emit('reply', JSON.parse(frame)),
      } as never,
      { info() {}, debug() {}, error() {} } as never,
      {},
      'target',
      0,
    );
    try {
      for (const [message, code] of [
        ['DOM.resolveNode timed out', 'TIMEOUT'],
        ['No node with given id found', 'INVALID_PARAMS'],
      ]) {
        failure = message;
        const reply = once(replies, 'reply');
        api.enqueue({
          id: code,
          method: 'uploadFile',
          params: { files: [{ content: 'YQ==' }] },
        });
        assert.equal((await reply)[0].error.code, code);
      }
    } finally {
      await api.dispose();
    }
  });

  it('includes queued dialog notices in an unknown-method reply', () => {
    const dialogs = [{ type: 'alert', message: 'Hello', accepted: true }];
    let notices: { dialogs?: typeof dialogs } = { dialogs };
    const replies: unknown[] = [];
    const api = new AgentAPI(
      {
        getRequest: () => ({ headers: {} }),
        startedBrowser: () => ({
          takeNotices: () => {
            const pending = notices;
            notices = {};
            return pending;
          },
        }),
      } as unknown as Context,
      {
        readyState: 1,
        send: (frame: string) => replies.push(JSON.parse(frame)),
      } as never,
      { info() {}, debug() {}, error() {} } as never,
      {},
      'target',
      0,
    );
    const error = {
      code: 'UNKNOWN_METHOD',
      message:
        'Unknown method: unsupported. This method may require Browserless cloud or enterprise.',
      retryable: false,
    };
    for (const id of [1, 2]) {
      api.handleMessage(
        Buffer.from(JSON.stringify({ id, method: 'unsupported' })),
      );
    }
    assert.deepEqual(replies, [
      { id: 1, error, dialogs },
      { id: 2, error },
    ]);
  });

  it('keeps completed downloads for the next reply when the current batch is full', async () => {
    const cdp = new EventEmitter();
    const replies = new EventEmitter();
    let directory = '';
    class SmallTransferAgent extends AgentAPI {
      protected override maxFileTransferBytes() {
        return 8;
      }
    }
    const api = new SmallTransferAgent(
      {
        getConfig: () => ({ getDownloadsDir: async () => tmpdir() }),
        getBrowser: async () => ({
          getCurrentTargetId: () => 'target',
          browserCDP: Object.assign(cdp, {
            send: async (method: string, params: { downloadPath: string }) => {
              if (method === 'Target.getTargetInfo') return { targetInfo: {} };
              directory = params.downloadPath;
              return {};
            },
          }),
        }),
        close: async () => {},
      } as unknown as Context,
      {
        readyState: 1,
        send: (frame: string, done: () => void) => {
          done();
          replies.emit('reply', JSON.parse(frame));
        },
      } as never,
      { info() {}, debug() {}, error() {} } as never,
      {},
      'target',
      0,
      { maxPendingBytes: 1024 },
    );
    const collect = async (id: number) => {
      const reply = once(replies, 'reply');
      api.handleMessage(
        Buffer.from(JSON.stringify({ id, method: 'getDownloads' })),
      );
      return (await reply)[0].result.downloads;
    };
    try {
      assert.deepEqual(await collect(1), []);
      for (const [guid, data] of [
        ['first', '1234567'],
        ['second', 'abcdef'],
      ]) {
        await writeFile(join(directory, guid), data);
        cdp.emit('Browser.downloadWillBegin', {
          guid,
          suggestedFilename: `${guid}.txt`,
        });
        cdp.emit('Browser.downloadProgress', {
          guid,
          state: 'completed',
          totalBytes: data.length,
          receivedBytes: data.length,
        });
      }
      const first = await collect(2);
      assert.deepEqual(
        first.map(({ filename, data }: { filename: string; data?: string }) => [
          filename,
          data,
        ]),
        [
          ['first.txt', 'MTIzNDU2Nw=='],
          ['second.txt', undefined],
        ],
      );
      assert.equal(first[1].inProgress, true);
      const second = await collect(3);
      assert.equal(second.length, 1);
      assert.equal(second[0].data, 'YWJjZGVm');
      assert.deepEqual(await collect(4), []);
    } finally {
      await api.dispose();
    }
  });

  it('waits for capture before browser commands and cleans up despite a throwing hook', async () => {
    const events = new EventEmitter();
    let markReady!: () => void;
    let markConfiguring!: () => void;
    const ready = new Promise<void>((resolve) => {
      markReady = resolve;
    });
    const configuring = new Promise<void>((resolve) => {
      markConfiguring = resolve;
    });
    let directory = '';
    let captureReady = false;
    class AgentWithFailingHook extends AgentAPI {
      protected override onDownloadsDisposed() {
        throw new Error('disposal hook failed');
      }
    }
    const api = new AgentWithFailingHook(
      {
        getRequest: () => ({ headers: {} }),
        getConfig: () => ({ getDownloadsDir: async () => tmpdir() }),
        getBrowser: async () => ({
          getCurrentTargetId: () => 'target',
          browserCDP: {
            send: async (method: string, params: { downloadPath: string }) => {
              if (method === 'Target.getTargetInfo') return { targetInfo: {} };
              directory = params.downloadPath;
              markConfiguring();
              return ready;
            },
          },
        }),
        close: async () => {},
      } as unknown as Context,
      {
        readyState: 1,
        send: (frame: string) => events.emit('reply', JSON.parse(frame)),
      } as never,
      { error() {} } as never,
      { click: async () => ({ captureReady }) },
      'target',
      0,
    );
    try {
      const reply = once(events, 'reply');
      api.enqueue({ id: 1, method: 'click', params: { selector: 'a' } });
      await configuring;
      await new Promise<void>((resolve) => setImmediate(resolve));
      captureReady = true;
      markReady();
      assert.deepEqual((await reply)[0], {
        id: 1,
        result: { captureReady: true },
      });
    } finally {
      markReady();
      await api.dispose();
      if (directory) {
        try {
          await assert.rejects(readdir(directory), { code: 'ENOENT' });
        } finally {
          await rm(directory, { recursive: true, force: true });
        }
      }
    }
  });

  it('runs overrides serially, separates the prompt and checks capture before writing', async () => {
    const events = new EventEmitter();
    const started: CommandRecord[] = [];
    const settled: number[] = [];
    let unblock!: () => void;
    const hold = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    class SpyAgentAPI extends AgentAPI {
      protected override extraMethods() {
        return {
          snapshot: async (params: Record<string, unknown>) => {
            await hold;
            return { snapshot: params };
          },
        };
      }
      protected override rewriteCall(
        method: string,
        params: Record<string, unknown>,
      ) {
        return method === 'skip' ? null : { method, params };
      }
      protected override captureGuard() {
        return {
          verify() {
            throw new Error('capture refused');
          },
        };
      }
      protected override redact(payload: Record<string, unknown>) {
        return { ...payload, verified: true };
      }
      protected override onCommandStart(record: CommandRecord) {
        started.push(record);
      }
      protected override async onCommandSettled(record: CommandRecord) {
        settled.push(record.seq);
        if (record.seq === 1) throw new Error('settlement hook failed');
      }
    }
    const context = {
      getRequest: () => ({ headers: {} }),
      getBrowser: async () => ({ getCurrentTargetId: () => null }),
      close: async () => {},
    } as unknown as Context;
    const api = new SpyAgentAPI(
      context,
      {
        readyState: 1,
        send: (frame: string) => events.emit('message', JSON.parse(frame)),
      } as never,
      { error() {} } as never,
      {
        echo: async (params: unknown) => params,
        skip: async () => ({ unreachable: true }),
      },
      'initial-target',
      0,
    );

    const first = once(events, 'message');
    api.enqueue({
      id: 1,
      method: 'snapshot',
      params: { _prompt: 'describe', targetId: 'first' },
    });
    api.enqueue({
      id: 2,
      method: 'echo',
      params: { _prompt: 'echo', value: 'visible' },
    });
    assert.deepEqual(
      started.map(({ id, prompt, params }) => ({ id, prompt, params })),
      [{ id: 1, prompt: 'describe', params: { targetId: 'first' } }],
    );
    unblock();
    const [refused] = await first;
    assert.equal(refused.id, 1);
    assert.equal(refused.error.message, 'capture refused');
    assert.equal(refused.result, undefined);
    const [echo] = await once(events, 'message');
    assert.deepEqual(echo, {
      id: 2,
      result: { value: 'visible' },
      verified: true,
    });
    assert.deepEqual(settled, [1, 2]);
    const skipped = once(events, 'message');
    api.enqueue({ id: 3, method: 'skip' });
    const [unknown] = await skipped;
    assert.equal(unknown.error.code, 'UNKNOWN_METHOD');
    assert.equal(api.getStepCount(), 2);
    await api.dispose();
  });

  it('closes the context when a subclass disposal hook fails', async () => {
    class FailingAgentAPI extends AgentAPI {
      protected override async disposeBeforeContextClose() {
        throw new Error('hook failed');
      }
    }
    let closed = false;
    const context = {
      getRequest: () => ({ headers: {} }),
      getBrowser: async () => ({ getCurrentTargetId: () => null }),
      close: async () => {
        closed = true;
      },
    } as unknown as Context;
    const api = new FailingAgentAPI(
      context,
      {} as never,
      { error() {} } as never,
      {},
      'initial-target',
      0,
    );

    await assert.rejects(api.dispose(), /hook failed/);
    assert.equal(closed, true);
  });
});
