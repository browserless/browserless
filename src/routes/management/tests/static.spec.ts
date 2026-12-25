import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises';
import { Config, Logger, Request } from '@browserless.io/browserless';
import type { AddressInfo } from 'net';
import { expect } from 'chai';

import StaticGetRoute from '../http/static.get.js';

// Calls the static route's handler directly, so these run without a browser.
describe('Static file names', function () {
  let root: string;
  let staticDir: string;
  let server: http.Server;
  let port: number;
  let debuggerEnabled = false;

  before(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'browserless-static-names-'));
    staticDir = path.join(root, 'static');
    await mkdir(path.join(staticDir, 'sub dir'), { recursive: true });
    await mkdir(path.join(staticDir, 'debugger'), { recursive: true });
    await writeFile(path.join(staticDir, 'plain.txt'), 'plain');
    await writeFile(path.join(staticDir, 'my report.txt'), 'spaced');
    await writeFile(path.join(staticDir, 'café.txt'), 'accented');
    await writeFile(path.join(staticDir, 'sub dir', 'index.html'), 'index');
    await writeFile(
      path.join(staticDir, 'debugger', 'index.html'),
      '<html><head><title>Debugger</title></head><body>debugger</body></html>',
    );
    if (process.platform !== 'win32') {
      await writeFile(
        path.join(staticDir, 'debugger\\index.html'),
        'literal-backslash',
      );
    }
    await writeFile(path.join(root, 'secret.txt'), 'secret');

    const config = new Config();
    config.setStatic(staticDir);
    config.setToken('TEST_TOKEN');
    config.hasDebugger = async () => debuggerEnabled;
    const route = new (
      StaticGetRoute as unknown as new (...args: unknown[]) => StaticGetRoute
    )(null, config, null, null, null, null, null);

    server = http.createServer(async (req, res) => {
      const request = req as Request;
      const parsed = new URL(req.url ?? '/', 'http://localhost');
      const queryToken = parsed.searchParams.get('token');
      if (queryToken !== null) {
        request.queryToken = queryToken;
        parsed.searchParams.delete('token');
      }
      request.parsed = parsed;
      try {
        await route.handler(request, res, new Logger('static-spec'));
      } catch (e) {
        res.writeHead((e as Error).name === 'NotFound' ? 404 : 500);
        res.end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    port = (server.address() as AddressInfo).port;
  });

  beforeEach(() => {
    debuggerEnabled = false;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });

  const get = (target: string) =>
    fetch(`http://localhost:${port}${target}`, { redirect: 'manual' });

  it('serves a file whose name has a space', async () => {
    const r = await get('/my%20report.txt');
    expect(r.status).to.equal(200);
    expect(await r.text()).to.equal('spaced');
  });

  it('serves a file whose name has non-ASCII characters', async () => {
    const r = await get(`/${encodeURIComponent('café.txt')}`);
    expect(r.status).to.equal(200);
    expect(await r.text()).to.equal('accented');
  });

  it('redirects and serves the index of a directory whose name has a space', async () => {
    const redirect = await get('/sub%20dir');
    expect(redirect.status).to.equal(301);
    expect(redirect.headers.get('location')).to.equal('/sub%20dir/');
    const r = await get('/sub%20dir/');
    expect(r.status).to.equal(200);
    expect(await r.text()).to.equal('index');
  });

  it('still serves plain names', async () => {
    const r = await get('/plain.txt');
    expect(r.status).to.equal(200);
    expect(await r.text()).to.equal('plain');
  });

  it('returns 404 for a malformed escape', async () => {
    expect((await get('/my%E0%A4%A.txt')).status).to.equal(404);
  });

  it('does not let encoded dot segments leave the static directory', async () => {
    expect((await get('/%2e%2e/secret.txt')).status).to.equal(404);
    expect((await get('/..%2fsecret.txt')).status).to.equal(404);
  });

  it('does not let percent-encoding bypass the disabled debugger guard', async () => {
    expect((await get('/%64ebugger/')).status).to.equal(404);
    expect((await get('/%44ebugger/index.html')).status).to.equal(404);
    expect((await get('/Debugger/')).status).to.equal(404);
    expect((await get('/%2fdebugger/index.html')).status).to.equal(404);
    expect((await get('/debugger%2findex.html')).status).to.equal(404);
    expect((await get('/sub%20dir/..%2fdebugger/')).status).to.equal(404);
  });

  it('serves an encoded index.html path without a broken redirect', async () => {
    const r = await get('/sub%20dir/index%2ehtml');
    expect(r.status).to.equal(200);
    expect(await r.text()).to.equal('index');
  });

  it('redirects encoded directory separators to literal separators for index.html', async () => {
    const trailingEncoded = await get('/sub%20dir%2f');
    expect(trailingEncoded.status).to.equal(301);
    expect(trailingEncoded.headers.get('location')).to.equal('/sub%20dir/');

    const indexEncoded = await get('/sub%20dir%2findex.html');
    expect(indexEncoded.status).to.equal(301);
    expect(indexEncoded.headers.get('location')).to.equal(
      '/sub%20dir/index.html',
    );

    const bothEncoded = await get('/sub%20dir%2findex%2ehtml');
    expect(bothEncoded.status).to.equal(301);
    expect(bothEncoded.headers.get('location')).to.equal(
      '/sub%20dir/index.html',
    );
  });

  it('redirects encoded debugger index paths to the canonical URL while preserving token', async () => {
    debuggerEnabled = true;

    const encodedIndex = await get('/debugger/index%2ehtml?token=TEST_TOKEN');
    expect(encodedIndex.status).to.equal(301);
    expect(encodedIndex.headers.get('location')).to.equal(
      '/debugger/index.html?token=TEST_TOKEN',
    );
    expect(encodedIndex.headers.get('cache-control')).to.equal('no-store');

    const canonical = await get('/debugger/index.html?token=TEST_TOKEN');
    expect(canonical.status).to.equal(200);
    expect(canonical.headers.get('cache-control')).to.equal('no-store');
    expect(await canonical.text()).to.include('browserless-debugger:');

    const encodedDir = await get('/%64ebugger/?token=TEST_TOKEN&foo=1');
    expect(encodedDir.status).to.equal(301);
    expect(encodedDir.headers.get('location')).to.equal(
      '/debugger/?foo=1&token=TEST_TOKEN',
    );
    expect(encodedDir.headers.get('cache-control')).to.equal('no-store');
  });

  it('keeps literal backslashes in POSIX filenames distinct from debugger paths', async function () {
    if (process.platform === 'win32') {
      this.skip();
    }

    const disabledRes = await get('/debugger%5cindex.html');
    expect(disabledRes.status).to.equal(200);
    expect(await disabledRes.text()).to.equal('literal-backslash');

    debuggerEnabled = true;
    const enabledRes = await get('/debugger%5cindex.html?token=TEST_TOKEN');
    expect(enabledRes.status).to.equal(200);
    expect(enabledRes.headers.get('cache-control')).to.equal(null);
    expect(await enabledRes.text()).to.equal('literal-backslash');
  });
});
