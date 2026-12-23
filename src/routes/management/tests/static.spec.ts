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

  before(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'browserless-static-names-'));
    staticDir = path.join(root, 'static');
    await mkdir(path.join(staticDir, 'sub dir'), { recursive: true });
    await mkdir(path.join(staticDir, 'debugger'), { recursive: true });
    await writeFile(path.join(staticDir, 'plain.txt'), 'plain');
    await writeFile(path.join(staticDir, 'my report.txt'), 'spaced');
    await writeFile(path.join(staticDir, 'café.txt'), 'accented');
    await writeFile(path.join(staticDir, 'sub dir', 'index.html'), 'index');
    await writeFile(path.join(staticDir, 'debugger', 'index.html'), 'debugger');
    await writeFile(path.join(root, 'secret.txt'), 'secret');

    const config = new Config();
    config.setStatic(staticDir);
    config.hasDebugger = async () => false;
    const route = new (
      StaticGetRoute as unknown as new (...args: unknown[]) => StaticGetRoute
    )(null, config, null, null, null, null, null);

    server = http.createServer(async (req, res) => {
      const request = req as Request;
      request.parsed = new URL(req.url ?? '/', 'http://localhost');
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
    expect((await get('/debugger%2findex.html')).status).to.equal(404);
    expect((await get('/sub%20dir/..%2fdebugger/')).status).to.equal(404);
  });

  it('serves an encoded index.html path without a broken redirect', async () => {
    const r = await get('/sub%20dir/index%2ehtml');
    expect(r.status).to.equal(200);
    expect(await r.text()).to.equal('index');
  });
});
