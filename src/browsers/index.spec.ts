import {
  BadRequest,
  BrowserHTTPRoute,
  BrowserInstance,
  BrowserManager,
  BrowserlessSession,
  BrowserWebsocketRoute,
  ChromiumCDP,
  ChromiumPlaywright,
  Config,
  FileSystem,
  Hooks,
  Logger,
  Request,
} from '@browserless.io/browserless';
import Sinon from 'sinon';
import { expect } from 'chai';

// A plain object, not a real browser class instance, is deliberately NOT
// `instanceof` any class in `chromeBrowsers` — the CDP page-enumeration
// branch in generateSessionJson is exercised separately, via the subclass
// below overriding browserIsChrome/fetchBrowserJSON instead of needing a
// real browser or network call.
const makeFakeBrowser = (pid: number | null) =>
  ({
    constructor: { name: 'FakeBrowser' },
    isRunning: () => true,
    keepUntil: () => 0,
    process: () => (pid === null ? null : { pid }),
    wsEndpoint: () => null,
  }) as unknown as BrowserInstance;

const makeSession = (id: string): BrowserlessSession => ({
  id,
  initialConnectURL: 'http://localhost/',
  isTempDataDir: true,
  launchOptions: {},
  numbConnected: 1,
  resolver: () => undefined,
  routePath: '/',
  scratchDir: null,
  startedOn: Date.now(),
  ttl: 0,
  userDataDir: null,
});

// Exposes the protected methods under test and lets each test swap in a
// canned process tree instead of calling the real `si.processes()`.
class TestBrowserManager extends BrowserManager {
  public fakeTree: ReturnType<BrowserManager['getProcessTree']> | null = null;
  public fakeChromePages: Array<{
    type: string;
    webSocketDebuggerUrl: string;
  }> | null = null;
  public getProcessTreeCallCount = 0;

  protected override async getProcessTree() {
    this.getProcessTreeCallCount++;
    return this.fakeTree ? await this.fakeTree : null;
  }

  protected override browserIsChrome() {
    return this.fakeChromePages !== null;
  }

  protected override async fetchBrowserJSON<T>(): Promise<T | null> {
    return this.fakeChromePages as unknown as T;
  }

  // Defaults to 1 core so tree-summing tests aren't coupled to the
  // core-count scaling, which has its own dedicated test below.
  public async callGenerateSessionJson(
    browser: BrowserInstance,
    session: BrowserlessSession,
    numCores = 1,
  ) {
    const processTree = await this.getProcessTree();
    return (
      this as unknown as {
        generateSessionJson: (
          b: BrowserInstance,
          s: BrowserlessSession,
          t: unknown,
          n: number,
        ) => Promise<unknown[]>;
      }
    ).generateSessionJson(browser, session, processTree, numCores);
  }

  // Bypasses getBrowserForRequest()'s full launch flow — tests only need a
  // session present in the map, not a real browser connection.
  public addFakeSession(browser: BrowserInstance, session: BrowserlessSession) {
    this.browsers.set(browser, session);
  }

  public isRefreshTimerRunning(): boolean {
    return this.processTreeRefreshTimer !== null;
  }

  public setLastProcessTreePollAt(ms: number): void {
    this.lastProcessTreePollAt = ms;
  }

  public tickProcessTreeRefresh(): void {
    this.processTreeRefreshTick();
  }

  public stopRefreshForTest(): void {
    this.stopProcessTreeRefresh();
  }

  public setSeenPids(pids: number[]): void {
    this.seenPids = new Set(pids);
  }

  public setLastProcessTreeRefreshAt(ms: number): void {
    this.lastProcessTreeRefreshAt = ms;
  }

  public callComputeColdPids(pids: number[]): Set<number> {
    return this.computeColdPids(pids);
  }
}

const makeManager = () =>
  new TestBrowserManager(
    new Config(),
    new Hooks(),
    new FileSystem(new Config()),
  );

describe('BrowserManager Chromium request launch arguments', () => {
  const sandbox = Sinon.createSandbox();
  afterEach(() => sandbox.restore());

  const requestLaunch = (
    browser: BrowserHTTPRoute['browser'],
    launch: string,
  ) => {
    const parsed = new URL('http://localhost/chromium');
    parsed.searchParams.set('launch', launch);
    return makeManager().getBrowserForRequest(
      { headers: {}, parsed } as Request,
      { browser, path: '/chromium' } as BrowserWebsocketRoute,
      new Logger('launch-test'),
    );
  };

  for (const Browser of [ChromiumCDP, ChromiumPlaywright]) {
    it(`rejects restricted request arguments before ${Browser.name} launch`, async () => {
      const launch = sandbox
        .stub(Browser.prototype, 'launch')
        .rejects(new Error('unexpected launch'));
      sandbox.stub(Browser.prototype, 'close').resolves();
      const flags = [
        '--browser-subprocess-path',
        '--gpu-launcher',
        '--renderer-cmd-prefix',
        '--utility-cmd-prefix',
        '--zygote-cmd-prefix',
      ];
      const jsonCases = flags.map((arg) => JSON.stringify({ args: [arg] }));
      const encoded = Buffer.from(
        JSON.stringify({ args: ['-renderer-cmd-prefix='] }),
      ).toString('base64');

      for (const input of [...jsonCases, encoded, '{"args":[123]}']) {
        const error = await requestLaunch(Browser, input).catch(
          (err: unknown) => err,
        );
        expect(error).to.be.instanceOf(BadRequest);
      }
      for (const arg of [
        '\u0085--renderer-cmd-prefix',
        '--renderer-cmd-prefix\u0085',
      ]) {
        const error = await withPlatform('win32', () =>
          requestLaunch(Browser, JSON.stringify({ args: [arg] })).catch(
            (err: unknown) => err,
          ),
        );
        expect(error).to.be.instanceOf(BadRequest);
      }
      expect(launch.called).to.equal(false);
    });
  }

  it('forwards ordinary request switches and other launch options unchanged', async () => {
    const reachedLauncher = new Error('synthetic launch stopped');
    const launch = sandbox
      .stub(ChromiumCDP.prototype, 'launch')
      .rejects(reachedLauncher);
    sandbox.stub(ChromiumCDP.prototype, 'close').resolves();
    const options = {
      args: ['--window-size=1234,789', '--lang=es-MX'],
      headless: false,
      protocolTimeout: 42_000,
    };

    const error = await requestLaunch(
      ChromiumCDP,
      JSON.stringify(options),
    ).catch((err: unknown) => err);
    expect(error).to.equal(reachedLauncher);
    expect(launch.firstCall.args[0].options).to.include({
      headless: false,
      protocolTimeout: 42_000,
    });
    expect(launch.firstCall.args[0].options.args).to.deep.equal(options.args);
  });
});

describe('BrowserManager forceClose', () => {
  it('closes connected, kept-alive sessions and is idempotent after eviction', async () => {
    const manager = makeManager();
    let closed = 0;
    const browser = {
      ...makeFakeBrowser(null),
      close: async () => {
        closed++;
      },
      keepUntil: () => Date.now() + 60_000,
    } as unknown as BrowserInstance;
    const session = makeSession('timed-out');
    session.numbConnected = 2;
    manager.addFakeSession(browser, session);

    await manager.forceClose(browser);
    await manager.forceClose(browser);
    expect(closed).to.equal(1);
    expect(await manager.getAllSessions()).to.deep.equal([]);
  });

  it('ignores an unknown browser without closing it', async () => {
    const manager = makeManager();
    let closed = false;
    const browser = {
      ...makeFakeBrowser(null),
      close: async () => {
        closed = true;
      },
    } as unknown as BrowserInstance;
    await manager.forceClose(browser);
    expect(closed).to.equal(false);
  });
});

// sumProcessTree's cpu scaling reads process.platform directly - stub it
// for the duration of a test to exercise a specific platform's behavior.
const withPlatform = async <T>(
  platform: NodeJS.Platform,
  fn: () => Promise<T>,
): Promise<T> => {
  const original = process.platform;
  Object.defineProperty(process, 'platform', {
    configurable: true,
    value: platform,
  });
  try {
    return await fn();
  } finally {
    Object.defineProperty(process, 'platform', {
      configurable: true,
      value: original,
    });
  }
};

describe('BrowserManager session stats (#5615)', () => {
  it('sums cpu and memory across a process and its descendants', async () => {
    const manager = makeManager();
    manager.fakeTree = Promise.resolve({
      byPid: new Map([
        [100, { cpu: 10, memRss: 1000, parentPid: 1, pid: 100 }],
        [101, { cpu: 5, memRss: 500, parentPid: 100, pid: 101 }],
        [102, { cpu: 2, memRss: 200, parentPid: 101, pid: 102 }],
        // A sibling of pid 100, not a descendant — must not be counted.
        [200, { cpu: 99, memRss: 99999, parentPid: 1, pid: 200 }],
      ]),
      childrenByParentPid: new Map([
        [1, [100, 200]],
        [100, [101]],
        [101, [102]],
      ]),
      coldPids: new Set(),
    } as never);

    const [session] = (await manager.callGenerateSessionJson(
      makeFakeBrowser(100),
      makeSession('a'),
    )) as Array<{ cpu: number; memoryBytes: number; type: string }>;

    expect(session.type).to.equal('browser');
    // 10 + 5 + 2, not the sibling's 99.
    expect(session.cpu).to.equal(17);
    // (1000 + 500 + 200) KB, normalized to bytes.
    expect(session.memoryBytes).to.equal(1700 * 1024);
  });

  it('reports null when the session has no process', async () => {
    const manager = makeManager();
    manager.fakeTree = Promise.resolve({
      byPid: new Map(),
      childrenByParentPid: new Map(),
      coldPids: new Set(),
    } as never);

    const [session] = (await manager.callGenerateSessionJson(
      makeFakeBrowser(null),
      makeSession('b'),
    )) as Array<{ cpu: number | null; memoryBytes: number | null }>;

    expect(session.cpu).to.be.null;
    expect(session.memoryBytes).to.be.null;
  });

  it('reports null, not a crash, when the process list could not be read', async () => {
    const manager = makeManager();
    manager.fakeTree = Promise.resolve(null) as never;

    const [session] = (await manager.callGenerateSessionJson(
      makeFakeBrowser(100),
      makeSession('c'),
    )) as Array<{ cpu: number | null; memoryBytes: number | null }>;

    expect(session.cpu).to.be.null;
    expect(session.memoryBytes).to.be.null;
  });

  it('scales cpu by core count on Linux, which normalizes across all cores', async () => {
    const manager = makeManager();
    manager.fakeTree = Promise.resolve({
      byPid: new Map([
        // systeminformation reports this as a share of all cores combined
        // (25 = one full core saturated on a 4-core host) on Linux.
        [100, { cpu: 25, memRss: 1000, parentPid: 1, pid: 100 }],
      ]),
      childrenByParentPid: new Map(),
      coldPids: new Set(),
    } as never);

    const [session] = (await withPlatform('linux', () =>
      manager.callGenerateSessionJson(
        makeFakeBrowser(100),
        makeSession('e'),
        4,
      ),
    )) as Array<{ cpu: number }>;

    expect(session.cpu).to.equal(100);
  });

  it('does not scale cpu on macOS, which already reports it per-core', async () => {
    const manager = makeManager();
    manager.fakeTree = Promise.resolve({
      byPid: new Map([
        // ps -axo pcpu on macOS already means "one full core" at 100,
        // same as the value systeminformation reports here.
        [100, { cpu: 98, memRss: 1000, parentPid: 1, pid: 100 }],
      ]),
      childrenByParentPid: new Map(),
      coldPids: new Set(),
    } as never);

    const [session] = (await withPlatform('darwin', () =>
      manager.callGenerateSessionJson(
        makeFakeBrowser(100),
        makeSession('f'),
        10,
      ),
    )) as Array<{ cpu: number }>;

    expect(session.cpu).to.equal(98);
  });

  it('does not scale cpu on Windows, whose denominator is not core-time', async () => {
    const manager = makeManager();
    manager.fakeTree = Promise.resolve({
      byPid: new Map([
        // systeminformation's Windows cpu is a share of the *listed
        // processes'* summed CPU time, not actual core-time - a single
        // dominant process already reads near 100% here on an idle host.
        [100, { cpu: 97, memRss: 1000, parentPid: 1, pid: 100 }],
      ]),
      childrenByParentPid: new Map(),
      coldPids: new Set(),
    } as never);

    const [session] = (await withPlatform('win32', () =>
      manager.callGenerateSessionJson(
        makeFakeBrowser(100),
        makeSession('h'),
        8,
      ),
    )) as Array<{ cpu: number }>;

    expect(session.cpu).to.equal(97);
  });

  it('reports cpu as null, but memory as available, for a process with no prior sample', async () => {
    const manager = makeManager();
    manager.fakeTree = Promise.resolve({
      byPid: new Map([
        [100, { cpu: 50, memRss: 1000, parentPid: 1, pid: 100 }],
        [101, { cpu: 5, memRss: 500, parentPid: 100, pid: 101 }],
      ]),
      childrenByParentPid: new Map([[100, [101]]]),
      // pid 101 (e.g. a renderer that just spawned) has no prior sample -
      // its cpu reading is systeminformation's lifetime-average fallback.
      coldPids: new Set([101]),
    } as never);

    const [session] = (await manager.callGenerateSessionJson(
      makeFakeBrowser(100),
      makeSession('g'),
    )) as Array<{ cpu: number | null; memoryBytes: number }>;

    expect(session.cpu).to.be.null;
    expect(session.memoryBytes).to.equal(1500 * 1024);
  });

  it('skips reading the process list when there are no sessions', async () => {
    const manager = makeManager();

    const result = await manager.getAllSessions();

    expect(result).to.deep.equal([]);
    // Forking `ps` for an empty /sessions response is pure waste.
    expect(manager.getProcessTreeCallCount).to.equal(0);
  });

  it('does not duplicate the browser-level numbers onto page entries', async () => {
    const manager = makeManager();
    manager.fakeTree = Promise.resolve({
      byPid: new Map([
        [100, { cpu: 40, memRss: 4096, parentPid: 1, pid: 100 }],
      ]),
      childrenByParentPid: new Map(),
      coldPids: new Set(),
    } as never);
    manager.fakeChromePages = [
      {
        type: 'page',
        webSocketDebuggerUrl: 'ws://127.0.0.1:1/devtools/page/abc',
      },
    ];

    const browser = makeFakeBrowser(100);
    (browser as unknown as { wsEndpoint: () => string }).wsEndpoint = () =>
      'ws://127.0.0.1:1/devtools/browser/root';

    const results = (await manager.callGenerateSessionJson(
      browser,
      makeSession('d'),
    )) as Array<{ cpu: unknown; memoryBytes: unknown; type: string }>;

    const [browserEntry, pageEntry] = results;
    expect(browserEntry.type).to.equal('browser');
    expect(browserEntry.cpu).to.equal(40);

    expect(pageEntry.type).to.equal('page');
    // A per-page reading isn't tracked — the field must be absent, not a
    // copy of the browser-level number, so JSON output doesn't look like
    // each page has its own separate (and wrong) measurement.
    expect(pageEntry.cpu).to.be.undefined;
    expect(pageEntry.memoryBytes).to.be.undefined;
  });

  it('starts the background refresh only once /sessions is polled, not on session launch', async () => {
    const manager = makeManager();
    manager.fakeTree = Promise.resolve({
      byPid: new Map(),
      childrenByParentPid: new Map(),
      coldPids: new Set(),
    } as never);

    manager.addFakeSession(makeFakeBrowser(100), makeSession('i'));
    expect(manager.isRefreshTimerRunning()).to.be.false;

    await manager.getAllSessions();
    expect(manager.isRefreshTimerRunning()).to.be.true;
    manager.stopRefreshForTest();
  });

  it('self-stops the background refresh after an idle gap with no /sessions polls', async () => {
    const manager = makeManager();
    manager.fakeTree = Promise.resolve({
      byPid: new Map(),
      childrenByParentPid: new Map(),
      coldPids: new Set(),
    } as never);

    manager.addFakeSession(makeFakeBrowser(100), makeSession('j'));
    await manager.getAllSessions();
    expect(manager.isRefreshTimerRunning()).to.be.true;

    manager.setLastProcessTreePollAt(Date.now() - 31_000);
    manager.tickProcessTreeRefresh();
    expect(manager.isRefreshTimerRunning()).to.be.false;
  });

  it('treats every pid as cold on the very first sample', () => {
    const manager = makeManager();

    const cold = manager.callComputeColdPids([100, 101]);

    expect(cold.has(100)).to.be.true;
    expect(cold.has(101)).to.be.true;
  });

  it('does not treat an already-seen pid as cold after a short gap', () => {
    const manager = makeManager();
    manager.setSeenPids([100]);
    manager.setLastProcessTreeRefreshAt(Date.now() - 1000);

    const cold = manager.callComputeColdPids([100]);

    expect(cold.has(100)).to.be.false;
  });

  it('treats an already-seen pid as cold again after a long gap since the last real sample', () => {
    const manager = makeManager();
    manager.setSeenPids([100]);
    // Longer than 2x processTreeCacheMs (2000ms) - e.g. the refresh timer
    // was stopped during an idle gap, then /sessions was polled again.
    manager.setLastProcessTreeRefreshAt(Date.now() - 10_000);

    const cold = manager.callComputeColdPids([100]);

    expect(cold.has(100)).to.be.true;
  });
});
