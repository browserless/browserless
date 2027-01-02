import { expect } from 'chai';
import fs from 'fs/promises';
import { ServerResponse } from 'http';
import { Socket } from 'net';
import os from 'os';
import path from 'path';
import { PassThrough } from 'stream';
import {
  Config,
  Logger,
  NotFound,
  closeProxiedSocket,
  contentTypes,
  createLogger,
  generateScratchDir,
  getFinalPathSegment,
  getPageContent,
  getTokenFromRequest,
  isSocketProxied,
  makeDefaultScreenInfoArg,
  markSocketAsProxied,
  redactLiveURLId,
  toSetContentOptions,
  waitForFunction,
  writeResponse,
} from '@browserless.io/browserless';
import { Page } from 'puppeteer-core';
import type { Request } from '@browserless.io/browserless';
import debug from 'debug';
import sinon from 'sinon';

describe('Utils', () => {
  describe('#makeDefaultScreenInfoArg', () => {
    const cases: [
      Parameters<typeof makeDefaultScreenInfoArg>[0],
      string | null,
    ][] = [
      [{}, '--screen-info={1920x1080}'],
      [{ args: ['--window-size=1280,1024'] }, '--screen-info={1920x1080}'],
      [{ args: ['--window-size=2560,1440'] }, '--screen-info={2560x1440}'],
      [{ args: ['--window-size=2560,900'] }, '--screen-info={2560x1080}'],
      [
        { args: ['--window-size=1000,1000', '--window-size=3000,2000'] },
        '--screen-info={3000x2000}',
      ],
      [
        { args: ['--window-size=3000,2000', '--window-size=1000,1200'] },
        '--screen-info={1920x1200}',
      ],
      [{ args: ['--window-size=abc'] }, '--screen-info={1920x1080}'],
      [
        { args: ['--window-size=2560,1440', '--window-size=abc'] },
        '--screen-info={2560x1440}',
      ],
      [{ args: ['--screen-info={800x600}'] }, null],
      [{ args: ['--screen-info', '{1280x720}'] }, null],
      [{ headless: false }, null],
      [
        { headless: false, args: ['--headless=new'] },
        '--screen-info={1920x1080}',
      ],
      [{ ignoreDefaultArgs: true }, null],
      [
        { ignoreDefaultArgs: true, args: ['--headless=new'] },
        '--screen-info={1920x1080}',
      ],
      [{ headless: 'shell' }, '--screen-info={1920x1080}'],
    ];
    for (const [options, expected] of cases) {
      it(`resolves ${JSON.stringify(options)} to ${expected}`, () => {
        expect(makeDefaultScreenInfoArg(options)).to.equal(expected);
      });
    }
  });

  describe('#getFinalPathSegment', () => {
    it('returns the final path segment', () => {
      expect(
        getFinalPathSegment(
          'https://www.browserless.io/some/random/path/segment',
        ),
      ).to.equal('segment');
    });

    it('returns the final path segment with trailing slashes', () => {
      expect(
        getFinalPathSegment(
          'https://www.browserless.io/some/random/path/segment/',
        ),
      ).to.equal('segment');
    });

    it('returns the final path segment with URLs that have query params', () => {
      expect(
        getFinalPathSegment(
          'https://www.browserless.io/some/random/path/segment?foo=bar',
        ),
      ).to.equal('segment');
    });

    it('returns the final path segment with URLs that have fragments', () => {
      expect(
        getFinalPathSegment(
          'https://www.browserless.io/some/random/path/segment#foo=bar',
        ),
      ).to.equal('segment');
    });

    it('returns the final path segment with trailing slashes, query-params and fragments', () => {
      expect(
        getFinalPathSegment(
          'https://www.browserless.io/some/random/path/segment/?foo=bar&baz=qux#hello=world',
        ),
      ).to.equal('segment');
    });

    it('returns the final path segment with trailing slashes, query-params and fragments on websockets', () => {
      expect(
        getFinalPathSegment(
          'wss://www.browserless.io/some/random/path/segment/?foo=bar&baz=qux#hello=world',
        ),
      ).to.equal('segment');
    });

    it('returns the final path segment with malformed URLs', () => {
      expect(
        getFinalPathSegment(
          'wss://www.browserless.io/some/random/path/segment/&bad=query',
        ),
      ).to.equal('segment');
    });
  });

  describe('#writeResponse', () => {
    const createMockResponse = () => {
      const socket = new Socket();
      const res = new ServerResponse({ method: 'GET' } as any);
      res.assignSocket(socket);

      let writtenHead: { code?: number; headers?: Record<string, string> } = {};
      let body = '';

      res.writeHead = ((code: number, headers?: any) => {
        writtenHead = { code, headers };
        return res;
      }) as any;

      res.end = ((data?: any) => {
        body = typeof data === 'string' ? data : '';
        return res;
      }) as any;

      return { res, getHead: () => writtenHead, getBody: () => body };
    };

    it('returns plain text by default', () => {
      const { res, getHead, getBody } = createMockResponse();
      writeResponse(res, 400, 'Bad request');

      expect(getHead().code).to.equal(400);
      expect(getHead().headers?.['Content-Type']).to.include('text/plain');
      expect(getBody()).to.equal('Bad request\n');
    });

    it('returns plain text when contentType is text', () => {
      const { res, getHead, getBody } = createMockResponse();
      writeResponse(res, 404, 'Not found', contentTypes.text);

      expect(getHead().code).to.equal(404);
      expect(getHead().headers?.['Content-Type']).to.include('text/plain');
      expect(getBody()).to.equal('Not found\n');
    });

    it('uses plain text for non-JSON errors', () => {
      const { res, getHead, getBody } = createMockResponse();
      const message = '<script>globalThis.exploited = true</script>';
      writeResponse(res, 400, message, contentTypes.html);

      expect(getHead().headers?.['Content-Type']).to.equal(
        'text/plain; charset=UTF-8',
      );
      expect(getBody()).to.equal(`${message}\n`);

      const socket = new PassThrough();
      writeResponse(socket, 400, message, contentTypes.html);
      expect(socket.read()?.toString()).to.include(
        'Content-Type: text/plain; charset=UTF-8',
      );
    });

    it('returns JSON error object when contentType is json', () => {
      const { res, getHead, getBody } = createMockResponse();
      writeResponse(res, 400, 'Missing parameter', contentTypes.json);

      expect(getHead().code).to.equal(400);
      expect(getHead().headers?.['Content-Type']).to.include(
        'application/json',
      );
      const parsed = JSON.parse(getBody().trim());
      expect(parsed).to.deep.equal({ error: 'Missing parameter' });
    });

    it('returns JSON for 500 errors when contentType is json', () => {
      const { res, getHead, getBody } = createMockResponse();
      writeResponse(res, 500, 'Internal server error', contentTypes.json);

      expect(getHead().code).to.equal(500);
      expect(getHead().headers?.['Content-Type']).to.include(
        'application/json',
      );
      const parsed = JSON.parse(getBody().trim());
      expect(parsed).to.deep.equal({ error: 'Internal server error' });
    });

    it('returns JSON when contentType header includes json with charset', () => {
      const { res, getHead, getBody } = createMockResponse();
      writeResponse(
        res,
        408,
        'Validation failed',
        'application/json; charset=utf-8' as contentTypes,
      );

      expect(getHead().code).to.equal(408);
      expect(getHead().headers?.['Content-Type']).to.equal(
        'application/json; charset=UTF-8',
      );
      const parsed = JSON.parse(getBody().trim());
      expect(parsed).to.deep.equal({ error: 'Validation failed' });
    });
  });

  describe('#getPageContent', () => {
    const makePage = (
      content: () => Promise<string>,
      waitForNavigation: () => Promise<unknown> = () => Promise.resolve(),
    ): { page: Page; contentCalls: () => number } => {
      const calls = { count: 0 };
      const page = {
        content: () => {
          calls.count += 1;
          return content();
        },
        waitForNavigation,
      } as unknown as Page;
      return { contentCalls: () => calls.count, page };
    };

    it('returns markup on the first successful read', async () => {
      const { page, contentCalls } = makePage(() =>
        Promise.resolve('<html></html>'),
      );
      expect(await getPageContent(page)).to.equal('<html></html>');
      expect(contentCalls()).to.equal(1);
    });

    it('retries after a navigation teardown error and returns markup', async () => {
      const results = [
        () =>
          Promise.reject(
            new Error(
              'Execution context was destroyed, most likely because of a navigation.',
            ),
          ),
        () => Promise.resolve('<html>ok</html>'),
      ];
      const { page, contentCalls } = makePage(() => results.shift()!());
      expect(await getPageContent(page)).to.equal('<html>ok</html>');
      expect(contentCalls()).to.equal(2);
    });

    it('rethrows non-navigation errors without retrying', async () => {
      const { page, contentCalls } = makePage(() =>
        Promise.reject(new Error('boom')),
      );
      let thrown: Error | undefined;
      await getPageContent(page).catch((err) => {
        thrown = err;
      });
      expect(thrown?.message).to.equal('boom');
      expect(contentCalls()).to.equal(1);
    });

    it('rethrows the teardown error once retries are exhausted', async () => {
      const { page, contentCalls } = makePage(() =>
        Promise.reject(new Error('Execution context was destroyed')),
      );
      let thrown: Error | undefined;
      await getPageContent(page, { retries: 2 }).catch((err) => {
        thrown = err;
      });
      expect(thrown?.message).to.include('Execution context was destroyed');
      expect(contentCalls()).to.equal(3);
    });
  });

  describe('#toSetContentOptions', () => {
    it('returns undefined when input is undefined', () => {
      expect(toSetContentOptions(undefined)).to.equal(undefined);
    });

    it('passes through options without waitUntil', () => {
      expect(toSetContentOptions({ timeout: 1000 })).to.deep.equal({
        timeout: 1000,
      });
    });

    it('passes through supported scalar waitUntil', () => {
      expect(toSetContentOptions({ waitUntil: 'load' })).to.deep.equal({
        waitUntil: 'load',
      });
    });

    it('strips a scalar networkidle waitUntil', () => {
      expect(toSetContentOptions({ waitUntil: 'networkidle0' })).to.deep.equal(
        {},
      );
      expect(
        toSetContentOptions({ timeout: 5, waitUntil: 'networkidle2' }),
      ).to.deep.equal({ timeout: 5 });
    });

    it('filters networkidle entries out of waitUntil arrays', () => {
      expect(
        toSetContentOptions({
          waitUntil: ['load', 'networkidle0', 'domcontentloaded'],
        }),
      ).to.deep.equal({ waitUntil: ['load', 'domcontentloaded'] });
    });

    it('drops waitUntil entirely when only networkidle values were supplied', () => {
      expect(
        toSetContentOptions({
          waitUntil: ['networkidle0', 'networkidle2'],
        }),
      ).to.deep.equal({});
    });
  });

  describe('#waitForFunction', () => {
    // Evaluates the predicate the way the page would: functions are called,
    // strings are evaluated as expressions in the global scope.
    const evaluatePredicate = async (fn: string): Promise<unknown> => {
      let predicate: unknown;
      const page = {
        waitForFunction: (arg: unknown) => {
          predicate = arg;
          return Promise.resolve();
        },
      } as unknown as Page;
      await waitForFunction(page, { fn });
      const g = globalThis as unknown as { document?: unknown };
      const previous = g.document;
      g.document = { querySelector: () => null };
      try {
        return typeof predicate === 'function'
          ? await predicate()
          : (0, eval)(predicate as string);
      } finally {
        g.document = previous;
      }
    };

    it('evaluates a sync function that mentions async for its own value', async () => {
      expect(
        await evaluatePredicate(
          '() => document.querySelector(".async-loaded") !== null',
        ),
      ).to.equal(false);
    });

    it('evaluates a plain expression that mentions async or await for its own value', async () => {
      expect(
        await evaluatePredicate(
          'document.querySelector(".async-loaded") !== null',
        ),
      ).to.equal(false);
      expect(
        await evaluatePredicate('document.querySelector("#await-me") !== null'),
      ).to.equal(false);
    });

    it('awaits async function definitions and treats them as met', async () => {
      const definitions = [
        'async () => { await Promise.resolve(); return false; }',
        '  async function () { return false; }',
        '(async () => false)',
        '/* wait */ async () => false',
        '// wait\r\nasync () => false',
        'async /* wait */ () => false',
        'async π => false',
        'async () => false // wait',
      ];
      for (const fn of definitions) {
        expect(await evaluatePredicate(fn), fn).to.equal(true);
      }
    });

    it('calls sync function definitions and uses the value they return', async () => {
      const definitions = [
        '() => false',
        ' () => false',
        'function () { return false; }',
        'asyncEl => false',
        '() => new Promise(async (resolve) => resolve(false))',
      ];
      for (const fn of definitions) {
        expect(await evaluatePredicate(fn), fn).to.equal(false);
      }
    });

    it('uses the resolved value of an async function that is already called', async () => {
      expect(await evaluatePredicate('(async () => false)()')).to.equal(false);
    });

    it('calls definitions that are bound in the expression', async () => {
      expect(
        await evaluatePredicate('function () { return false; }.bind(null)'),
      ).to.equal(false);
      expect(await evaluatePredicate('(() => false).bind(null)')).to.equal(
        false,
      );
      expect(
        await evaluatePredicate('(async () => false).bind(null)'),
      ).to.equal(true);
    });

    it('does not call an existing function that the expression refers to', async () => {
      const g = globalThis as unknown as { library?: () => never };
      const library = () => {
        throw new Error('should not be called');
      };
      try {
        for (const existing of [library, library.bind(null)]) {
          g.library = existing;
          expect(await evaluatePredicate('globalThis.library')).to.equal(
            existing,
          );
        }
      } finally {
        delete g.library;
      }
    });
  });
});

describe('#getTokenFromRequest', () => {
  const withAuth = (authorization: string) =>
    ({
      headers: { authorization },
      parsed: new URL('http://localhost/'),
    }) as unknown as Request;
  const basic = (credentials: string) =>
    Buffer.from(credentials).toString('base64');

  it('reads a Bearer token whatever the case of the scheme', () => {
    for (const scheme of ['Bearer', 'bearer', 'BEARER']) {
      expect(getTokenFromRequest(withAuth(`${scheme} abc-123`))).to.equal(
        'abc-123',
      );
    }
  });

  it('reads a Basic token whatever the case of the scheme', () => {
    for (const scheme of ['Basic', 'basic', 'BASIC']) {
      expect(
        getTokenFromRequest(withAuth(`${scheme} ${basic('abc-123:')}`)),
      ).to.equal('abc-123');
    }
  });

  it('accepts more than one space or a tab after the scheme', () => {
    expect(getTokenFromRequest(withAuth('Bearer  abc-123'))).to.equal(
      'abc-123',
    );
    expect(getTokenFromRequest(withAuth('Bearer\tabc-123'))).to.equal(
      'abc-123',
    );
  });

  it('falls back to the Authorization header when ?token= is empty', () => {
    const req = {
      headers: { authorization: 'Bearer abc-123' },
      parsed: new URL('http://localhost/?token='),
    } as unknown as Request;
    expect(getTokenFromRequest(req)).to.equal('abc-123');
  });

  it('ignores other schemes and schemes that only start with Bearer', () => {
    expect(getTokenFromRequest(withAuth('Digest abc-123'))).to.equal(null);
    expect(getTokenFromRequest(withAuth('BearerToken abc-123'))).to.equal(null);
  });
});

describe('#generateScratchDir', () => {
  const config = new Config();

  before(async () => {
    const scratchRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), 'browserless-scratch-spec-'),
    );
    (config as unknown as { scratchDir: string }).scratchDir = scratchRoot;
  });

  after(async () => {
    await fs.rm(config.getScratchDir(), { recursive: true, force: true });
  });

  it('creates the directory under the configured scratch root', async () => {
    const scratchDir = await generateScratchDir(undefined, config);

    expect(scratchDir).to.be.a('string');
    expect(path.dirname(scratchDir!)).to.equal(config.getScratchDir());
    await fs.access(scratchDir!);
  });

  it('defaults the scratch root to a sibling of the data-dir root', () => {
    const originalScratchDir = process.env.SCRATCH_DIR;

    try {
      delete process.env.SCRATCH_DIR;
      expect(new Config().getScratchDir()).to.equal(
        path.join(os.tmpdir(), 'browserless-scratch-dirs'),
      );
    } finally {
      if (originalScratchDir === undefined) {
        delete process.env.SCRATCH_DIR;
      } else {
        process.env.SCRATCH_DIR = originalScratchDir;
      }
    }
  });

  /**
   * Chrome's process singleton puts a unix socket beneath TMPDIR and appends
   * ~45 bytes of its own, which sun_path caps at 108 in total. A full 36-char
   * session id here made Chrome exit at startup with "Socket path too long".
   */
  it('shortens the session id so a unix socket still fits beneath it', async () => {
    const sessionId = 'f0cb34d8-a697-4326-ae72-b71217b69f04';
    const scratchDir = await generateScratchDir(sessionId, config);
    const segment = path.basename(scratchDir!);

    expect(segment).to.have.length.of.at.most(16);
    expect(segment).to.not.equal(sessionId);
    // Still derived from the session, so scratch stays attributable.
    expect(sessionId.replace(/-/g, '')).to.include(segment);
  });

  it('throws when the root cannot be created', async () => {
    const unwritable = new Config();
    // A path under a regular file can never be created.
    const blockerRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), 'scratch-blocker-'),
    );
    const blocker = path.join(blockerRoot, 'file');
    await fs.writeFile(blocker, '');
    (unwritable as unknown as { scratchDir: string }).scratchDir = path.join(
      blocker,
      'nested',
    );

    try {
      let error: Error | undefined;
      await generateScratchDir(undefined, unwritable).catch((err) => {
        error = err;
      });

      expect(error).to.be.instanceOf(Error);
      expect(error?.message).to.include('Error creating scratch directory');
    } finally {
      await fs.rm(blockerRoot, { recursive: true, force: true });
    }
  });
});

describe('WebSocket close signal (#5591)', () => {
  it('tracks a socket as proxied only after it is marked', () => {
    const socket = new PassThrough();
    expect(isSocketProxied(socket)).to.be.false;
    markSocketAsProxied(socket);
    expect(isSocketProxied(socket)).to.be.true;
  });

  it('writes an unmasked close frame with the given code and reason', (done) => {
    const socket = new PassThrough();
    const chunks: Buffer[] = [];
    socket.on('data', (c: Buffer) => chunks.push(c));
    socket.on('close', () => {
      const frame = Buffer.concat(chunks);
      const reason = 'Request has timed out';
      expect(frame[0]).to.equal(0x88);
      expect(frame[1]).to.equal(2 + reason.length);
      expect(frame.readUInt16BE(2)).to.equal(1013);
      expect(frame.subarray(4).toString('utf8')).to.equal(reason);
      done();
    });
    closeProxiedSocket(socket, 1013, 'Request has timed out');
  });

  it('does nothing harmful on an already-closed socket', () => {
    const socket = new PassThrough();
    socket.destroy();
    expect(() => closeProxiedSocket(socket, 1013, 'x')).to.not.throw();
  });
});

describe('Live URL IDs in the log', () => {
  const id = '0123456789abcdef0123456789abcdef';
  const other = 'fedcba9876543210fedcba9876543210';

  it('replaces the ID in every form, at every place and in any case', () => {
    for (const [text, expected] of [
      [`/live/${id}`, '/live/[redacted]'],
      [`/browser/x/live/${id}?a=1`, '/browser/x/live/[redacted]?a=1'],
      [`http://h/live/?i=${id}`, 'http://h/live/?i=[redacted]'],
      [`/live/?a=1&i=${id}&b=2`, '/live/?a=1&i=[redacted]&b=2'],
      [`/live//${id}`, '/live//[redacted]'],
      [`/live/x/${id}?a=1`, '/live/x/[redacted]?a=1'],
      [`/live/${id}/live/${other}`, '/live/[redacted]/live/[redacted]'],
      [
        `/live/?i=${id}/x/live/${other}`,
        '/live/?i=[redacted]/x/live/[redacted]',
      ],
      [`url=%2Flive%2F%2F${id}`, 'url=%2Flive%2F%2F[redacted]'],
      [`url=%2Flive%2Fx%2Fy%2F${id}`, 'url=%2Flive%2Fx%2Fy%2F[redacted]'],
      [`Live URL "${id}" wasn't`, `Live URL "[redacted]" wasn't`],
      [`/LIVE/${id.toUpperCase()}`, '/LIVE/[redacted]'],
      [`/live/${id} then ?i=${other}`, '/live/[redacted] then ?i=[redacted]'],
      [`/live/?i=%30${id.slice(1)}`, '/live/?i=[redacted]'],
      [`/live/?%69=${id}`, '/live/?%69=[redacted]'],
      [
        `?url=http%3A%2F%2Fh%2Flive%2F%3Fi%3D${id}&x=1`,
        '?url=http%3A%2F%2Fh%2Flive%2F%3Fi%3D[redacted]&x=1',
      ],
      [`url=%2Flive%2F${id}`, 'url=%2Flive%2F[redacted]'],
      [`url=%2Flive%2F%3F%2569%3D${id}`, 'url=%2Flive%2F%3F%2569%3D[redacted]'],
      [
        `url=%252Flive%252F%253Fi%253D%252530${id.slice(1)}`,
        'url=%252Flive%252F%253Fi%253D[redacted]',
      ],
    ]) {
      expect(redactLiveURLId(text)).to.equal(expected);
    }
  });

  it('leaves other text alone', () => {
    for (const text of ['', 'GET: /sessions', `/kill/${id}`, '/live/index']) {
      expect(redactLiveURLId(text)).to.equal(text);
    }
  });

  describe('loggers', () => {
    let log: sinon.SinonStub;
    let namespaces: string;

    beforeEach(() => {
      log = sinon.stub(debug, 'log');
      namespaces = debug.disable();
      debug.enable('browserless.io:redaction*,browserless.io:error');
    });

    afterEach(() => {
      log.restore();
      debug.enable(namespaces);
    });

    const output = () => log.getCalls().map(({ args }) => args.join(' '));

    it('redacts strings, objects and errors, also after extend()', () => {
      for (const logger of [
        createLogger('redaction'),
        createLogger('redaction').extend('child'),
      ]) {
        log.resetHistory();
        logger(`GET: /live/${id}`);
        logger('%s %o', 'request', { url: `/browser/x/live/${id}` });
        logger(new Error(`Live URL "${id}" wasn't found.`));
        logger('%s of %d', 'one', 2);
        const lines = output();
        expect(lines).to.have.length(4);
        expect(lines.join('\n')).to.not.include(id);
        for (const line of lines.slice(0, 3)) {
          expect(line).to.include('[redacted]');
        }
        expect(lines[3]).to.include('one of 2');
      }
    });

    it('redacts the request path in front of a line, and error classes', () => {
      new Logger('redaction', {
        method: 'get',
        parsed: new URL(`http://localhost/browser/x/live/${id}`),
        headers: {},
        socket: { remoteAddress: '127.0.0.1' },
      } as unknown as Request).info('Hello');
      new NotFound(`Live URL "${id}" wasn't found.`);
      const lines = output();
      expect(lines).to.have.length(2);
      expect(lines[0]).to.include('/browser/x/live/[redacted]');
      expect(lines[0]).to.include('Hello');
      expect(lines[1]).to.include('Live URL "[redacted]"');
    });
  });
});
