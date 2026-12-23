import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'mocha';
import { BQLBrowserAPI } from '@browserless.io/browserless';

describe('raw CDP browser primitives', () => {
  const cleanup: Array<() => unknown> = [];
  afterEach(async function () {
    this.timeout(10_000);
    for (const clean of cleanup.reverse()) await clean();
    cleanup.length = 0;
  });
  it('work against Chromium', async function () {
    if (!process.env.CHROME_PATH) this.skip();
    this.timeout(30_000);
    const profile = await mkdtemp(join(tmpdir(), 'bql-core-'));
    const chrome = spawn(
      process.env.CHROME_PATH!,
      [
        '--headless',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--remote-debugging-port=0',
        `--user-data-dir=${profile}`,
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    cleanup.push(async () => {
      const exited = once(chrome, 'exit');
      chrome.kill('SIGTERM');
      await exited;
      await rm(profile, { recursive: true, force: true, maxRetries: 5 });
    });
    const endpoint = await new Promise<string>((resolve, reject) => {
      let output = '';
      const timer = setTimeout(
        () => reject(new Error('Chromium startup timed out')),
        10_000,
      );
      chrome.stderr.on('data', (chunk) => {
        output += chunk.toString();
        const match = /DevTools listening on (ws:\/\/\S+)/.exec(output);
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });
      chrome.once('error', reject);
    });
    let authRequests = 0;
    let scriptHeader: string | string[] | undefined;
    let slowLoad: Promise<void> | undefined;
    const server = createServer((req, res) => {
      res.setHeader('Content-Type', 'text/html');
      if (req.url === '/slow') {
        slowLoad = once(res, 'close').then(() => undefined);
        return;
      }
      if (req.url === '/auth') {
        authRequests++;
        res.setHeader('Cache-Control', 'no-store');
        if (
          req.headers.authorization !==
          `Basic ${Buffer.from('fixture:password').toString('base64')}`
        ) {
          res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="fixture"' });
          res.end('Authentication required');
        } else res.end('Authenticated');
        return;
      }
      if (req.url === '/data') {
        res.end('fixture body');
        return;
      }
      if (req.url === '/delayed404') {
        setTimeout(() => {
          res.writeHead(404);
          res.end('<title>Missing destination</title>');
        }, 150);
        return;
      }
      if (req.url === '/script' || req.url === '/script?ok') {
        scriptHeader = req.headers['x-script-test'];
        res.end('window.injected = 42;');
        return;
      }
      res.end(`<!doctype html><html><head><title>Core fixture</title></head><body>
      <h1>Heading</h1><section id="read"><b>Hello</b></section>
      <button id="click" onclick="window.clicks=(window.clicks||0)+1">Click</button>
      <input id="input"><input id="check" type="checkbox">
      <input id="radio" type="radio"><input id="prevented" type="checkbox" onclick="event.preventDefault()">
      <select id="select"><option value="a">A</option><option value="b">B</option></select>
      <div id="host"></div><div style="height:2000px"></div>
      <script>document.querySelector('#host').attachShadow({mode:'open'}).innerHTML='<button id="shadow">Shadow</button>'; document.querySelector('#input').addEventListener('keydown',()=>window.keys=(window.keys||0)+1);</script>
      </body></html>`);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    cleanup.push(
      () =>
        new Promise<void>((resolve, reject) => {
          server.closeAllConnections();
          server.close((error) => (error ? reject(error) : resolve()));
        }),
    );
    const address = server.address() as { port: number };
    const origin = `http://127.0.0.1:${address.port}`;
    const cdn = createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      if (req.url === '/redirect') {
        res.writeHead(302, { Location: '/script' });
        res.end();
      } else res.end('42');
    });
    cdn.listen(0, '127.0.0.1');
    await once(cdn, 'listening');
    cleanup.push(() => {
      cdn.closeAllConnections();
      return new Promise<void>((resolve) => cdn.close(() => resolve()));
    });
    const cdnURL = `http://127.0.0.1:${(cdn.address() as { port: number }).port}`;
    const api = new BQLBrowserAPI({
      browser: { wsEndpoint: () => endpoint } as any,
      config: {} as any,
      logger: { error() {} } as any,
      req: {} as any,
      blockConsentModals: false,
    });
    cleanup.push(() => api.close());
    await api.start();
    api.preferences({ timeout: 3000 });
    await api.content({
      html: '<button id="hidden" style="opacity:0">Hidden</button>',
    });
    await assert.rejects(
      api.waitForSelector({ selector: '#hidden', visible: true, timeout: 100 }),
      /Timeout/,
    );
    await api.waitForSelector({
      selector: '#hidden',
      hidden: true,
      timeout: 100,
    });
    for (const content of ['NaN', 'Infinity', '-0', '10n'])
      assert.ok((await api.evaluate({ content })).unserializableValue);
    const pointsPdf = await api.pdf({
      options: { format: 'a4', marginTop: '12pt', marginBottom: '1pc' },
    });
    const box = /\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/.exec(
      Buffer.from(pointsPdf.base64, 'base64').toString('latin1'),
    );
    assert.ok(box);
    assert.ok(Math.abs(Number(box[1]) - 595.92) < 0.01);
    assert.ok(Math.abs(Number(box[2]) - 841.92) < 0.01);
    assert.equal((await api.evaluate({ url: `${cdnURL}/script` })).value, 42);
    assert.equal((await api.goto({ url: origin })).status, 200);
    assert.equal((await api.evaluate({ url: `${cdnURL}/redirect` })).value, 42);
    await api.ensureConsoleCapture();
    const consoleEvents = api.streamEvents<{ text: string; args: string[] }>(
      'console',
    );
    await api.evaluate({ content: 'console.log("fixture", null, 42)' });
    const consoleEvent = (await consoleEvents.next()).value;
    assert.equal(consoleEvent.text, 'fixture null 42');
    assert.deepEqual(consoleEvent.args, ['"fixture"', 'null', '42']);
    await consoleEvents.return(undefined);
    await api.authenticate({
      username: 'fixture',
      password: 'password',
      origin: 'https://example.com',
    });
    assert.equal(
      (
        await api.evaluate({
          content:
            "fetch('/auth').then(async r => { await r.text(); return r.status; })",
        })
      ).value,
      401,
    );
    assert.equal(authRequests, 1);
    authRequests = 0;
    await api.authenticate({ username: 'fixture', password: 'wrong', origin });
    assert.equal(
      (
        await api.evaluate({
          content:
            "fetch('/auth').then(async r => { await r.text(); return r.status; })",
        })
      ).value,
      401,
    );
    assert.equal(authRequests, 2);
    await api.authenticate({
      username: 'fixture',
      password: 'password',
      origin,
    });
    assert.equal(
      (
        await api.evaluate({
          content:
            "fetch('/auth').then(async r => { await r.text(); return r.status; })",
        })
      ).value,
      200,
    );
    assert.equal(
      await api.getBoundingClientRect({ selector: '.missing' }),
      null,
    );
    assert.equal((await api.title()).value, 'Core fixture');
    assert.equal((await api.url()).value, `${origin}/`);
    assert.equal(
      (await api.querySelector({ selector: '#shadow' })).innerText,
      'Shadow',
    );
    assert.equal(
      (await api.querySelectorAll({ selector: 'button' })).length,
      2,
    );
    await api.evaluate({
      content: `document.body.insertAdjacentHTML('beforeend', '<div class="visibility-test" id="hidden-first" style="display:none">Hidden</div><div class="visibility-test" id="shown">Visible</div><div class="visibility-test" style="visibility:hidden">Hidden</div><div class="visibility-test" style="opacity:0">Transparent</div><div class="visibility-test" style="width:0;height:0">Zero size</div><div class="visibility-test" id="offscreen" style="position:absolute;top:10000px">Offscreen</div>')`,
    });
    assert.equal(
      (await api.querySelector({ selector: '.visibility-test' })).id,
      'hidden-first',
    );
    assert.equal(
      (
        await api.querySelectorAll({
          selector: '.visibility-test',
          visible: false,
        })
      ).length,
      6,
    );
    assert.equal(
      (await api.querySelector({ selector: '.visibility-test', visible: true }))
        .id,
      'shown',
    );
    assert.deepEqual(
      (
        await api.querySelectorAll({
          selector: '.visibility-test',
          visible: true,
        })
      ).map((el: { id: string }) => el.id),
      ['shown', 'offscreen'],
    );
    assert.equal(
      await api.querySelector({ selector: '#hidden-first', visible: true }),
      null,
    );
    assert.equal(
      await api.querySelectorAll({ selector: '#hidden-first', visible: true }),
      null,
    );
    assert.equal(
      (
        await api.querySelectorAll({
          selector: 'document.querySelectorAll("input")',
        })
      ).length,
      4,
    );
    await api.click({ selector: 'document.querySelectorAll("input")[1]' });
    assert.equal(
      (
        await api.evaluate({
          content: 'document.querySelector("#check").checked',
        })
      ).value,
      true,
    );
    const mapped = await api.mapSelector({ selector: 'section' });
    assert.equal(
      (await mapped[0].mapSelector({ selector: 'b' }))[0].innerText,
      'Hello',
    );
    await api.evaluate({
      content: `document.body.insertAdjacentHTML('beforeend', '<article><div class="row"><span>First</span></div></article><article><div class="row"><span>Second</span></div></article>')`,
    });
    const articles = await api.mapSelector({ selector: 'article' });
    const rows = await articles[1].mapSelector({ selector: '.row' });
    assert.equal(
      (await rows[0].mapSelector({ selector: 'span' }))[0].innerText,
      'Second',
    );
    const cleaned = await api.html({
      clean: {
        removeNonTextNodes: true,
        selectors: ['button'],
        removeAttributes: true,
        attributes: ['id'],
        mode: 'DENY',
        removeRegex: false,
        regexes: [],
      },
    });
    assert.ok(!cleaned.html.includes('>Click</button>'));
    assert.ok(!cleaned.html.includes('id="read"'));
    assert.equal(
      (await api.querySelector({ selector: '#click' })).innerText,
      'Click',
    );
    assert.equal(
      (
        await api.text({
          selector: '#read',
          clean: {
            removeNonTextNodes: true,
            selectors: ['b'],
            removeAttributes: false,
            removeRegex: false,
            regexes: [],
          },
        })
      ).text,
      '',
    );
    assert.equal((await api.text({ selector: '#read' })).text, 'Hello');
    await api.evaluate({
      content: `
      window.readConstructors = 0;
      customElements.define('read-probe', class extends HTMLElement { constructor() { super(); window.readConstructors++; } });
      document.body.insertAdjacentHTML('beforeend', '<div id="read-probe"><div>Hello</div><div>World</div><b>Remove</b><span hidden>Secret</span><span style="display:none">Hidden</span><div>line1<br>line2</div><script>ignored</script><read-probe></read-probe></div>');
    `,
    });
    const textClean = {
      removeNonTextNodes: true,
      selectors: ['b'],
      removeAttributes: false,
      removeRegex: false,
      regexes: [],
    };
    assert.equal(
      (await api.text({ selector: '#read-probe', clean: textClean })).text,
      'Hello\nWorld\nline1\nline2',
    );
    await api.html({ selector: '#read-probe', clean: textClean });
    assert.equal(
      (await api.evaluate({ content: 'window.readConstructors' })).value,
      1,
    );
    await api.evaluate({
      content: `document.querySelector('#read-probe').remove()`,
    });
    for (const html of [
      '<div>Hello</div>\n<div>World</div><div>Tight</div>',
      '<div>Hello </div><div>World</div>',
      'a&nbsp;&nbsp;&nbsp;b',
      '<select><option>Opt1</option><option>Opt2</option></select>',
      '<pre>function x() {\n    return 1;\n}</pre>',
      '<table><tbody><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></tbody></table>',
      '<div style="visibility:hidden">Hidden<span style="visibility:visible">Shown</span></div>',
      '<details><summary>Sum</summary>ClosedBody</details>',
      '<p>First</p><p style="text-transform:uppercase">second</p>',
    ]) {
      await api.evaluate({
        content: `document.querySelector('#read').innerHTML = ${JSON.stringify(html)}`,
      });
      const expected = (await api.text({ selector: '#read' })).text;
      assert.equal(
        (await api.text({ selector: '#read', clean: textClean })).text,
        expected,
        html,
      );
    }
    await api.evaluate({
      content: `document.querySelector('#read').style.display = 'none'; document.querySelector('#read').innerHTML = 'HiddenRootText<b>Removed</b>';`,
    });
    assert.equal(
      (await api.text({ selector: '#read', clean: textClean })).text,
      'HiddenRootText',
    );
    await api.evaluate({
      content: `document.querySelector('#read').style.display = ''; document.querySelector('#read').innerHTML = '<b>Hello</b>'`,
    });
    await api.evaluate({
      content: `document.querySelector('#read').insertAdjacentHTML('beforeend', '<a href="/original">Link</a>')`,
    });
    const rewritten = await api.html({
      selector: '#read',
      rewrite: {
        baseURL: origin,
        resources: [{ url: origin + '/original', path: '/offline' }],
      },
    });
    assert.ok(rewritten.html.includes('href="/offline"'));
    assert.equal(
      (
        await api.evaluate({
          content: `document.querySelector('#read a').getAttribute('href')`,
        })
      ).value,
      '/original',
    );
    await api.evaluate({
      content: `document.querySelector('#read a').remove()`,
    });
    await assert.rejects(
      api.querySelector({ selector: '< iframe button' }),
      /not supported/,
    );
    await api.click({
      selector: '#click',
      visible: true,
      wait: true,
      scroll: true,
    });
    assert.equal((await api.evaluate({ content: 'window.clicks' })).value, 1);
    await api.type({
      selector: '#input',
      text: 'hello',
      visible: true,
      wait: true,
    });
    assert.equal(
      (
        await api.evaluate({
          content: "document.querySelector('#input').value",
        })
      ).value,
      'hello',
    );
    assert.equal((await api.evaluate({ content: 'window.keys' })).value, 5);
    await api.checkbox({ selector: '#check' });
    const unchanged = await api.checkbox({ selector: '#check', checked: true });
    assert.ok('x' in unchanged && 'y' in unchanged);
    assert.equal(typeof unchanged.x, 'number');
    assert.equal(typeof unchanged.y, 'number');
    await api.checkbox({ selector: '#radio', checked: true });
    assert.equal(
      (
        await api.evaluate({
          content: "document.querySelector('#radio').checked",
        })
      ).value,
      true,
    );
    await assert.rejects(
      api.checkbox({ selector: '#prevented', checked: true }),
      /Checked status did not change after clicking/,
    );
    assert.equal(
      (
        await api.evaluate({
          content: "document.querySelector('#check').checked",
        })
      ).value,
      true,
    );
    assert.deepEqual(
      (await api.select({ selector: '#select', value: 'b' })).value,
      ['b'],
    );
    await assert.rejects(
      api.select({ selector: '#select', value: 'missing' }),
      /No option matches/,
    );
    assert.equal(
      (
        await api.evaluate({
          content: "document.querySelector('#select').value",
        })
      ).value,
      'b',
    );
    await api.hover({ selector: '#click', scroll: true });
    await api.scroll({ y: 100 });
    assert.equal((await api.html({ selector: '#read' })).html, '<b>Hello</b>');
    assert.equal((await api.text({ selector: '#read' })).text, 'Hello');
    assert.match(
      (await api.markdown({ selector: 'body' })).markdown,
      /^Heading\n=======\n/,
    );
    assert.equal(
      (await api.mapSelector({ selector: 'button', wait: true }))[0].attribute({
        name: 'id',
      }).value,
      'click',
    );
    await api.addScriptTag({ content: 'window.tag = true' });
    await api.addStyleTag({ content: 'body { background: rgb(1, 2, 3); }' });
    await api.setExtraHTTPHeaders({ headers: { 'X-Script-Test': 'session' } });
    assert.equal((await api.evaluate({ url: `${origin}/script` })).value, 42);
    assert.equal(scriptHeader, 'session');
    await api.reject({ enabled: true, regex: ['(?<=/)script$'] });
    await assert.rejects(api.evaluate({ url: `${origin}/script` }), /fetch/i);
    assert.equal(
      (await api.evaluate({ url: `${origin}/script?ok` })).value,
      42,
    );
    await api.reject({ enabled: false });
    await api.setExtraHTTPHeaders({ headers: {} });
    assert.equal((await api.evaluate({ content: '1 + 1 // two' })).value, 2);
    assert.equal(
      (await api.evaluate({ content: 'return 5 // five' })).value,
      5,
    );
    assert.equal(
      (await api.evaluate({ content: 'window.injected' })).value,
      42,
    );
    await api.watchEvent({ event: 'fixture' });
    await api.evaluate({
      content: "window.dispatchEvent(new Event('fixture'))",
    });
    await api.waitForEvent({ event: 'fixture' });
    await assert.rejects(
      api.waitForEvent({ event: 'request', timeout: 50 }),
      /timed out[\s\S]*use waitForRequest/,
    );
    await assert.rejects(
      api.waitForEvent({ event: 'app:never', timeout: 50 }),
      (error) =>
        error instanceof Error &&
        /timed out/i.test(error.message) &&
        !error.message.includes('is not one'),
    );
    await api.watchEvent({ event: 'request' });
    await api.evaluate({
      content: "window.dispatchEvent(new Event('request'))",
    });
    await api.waitForEvent({ event: 'request', timeout: 100 });
    for (const event of ['constructor', '__proto__']) {
      await api.watchEvent({ event });
      await api.watchEvent({ event });
      await assert.rejects(api.waitForEvent({ event, timeout: 15 }));
      await api.evaluate({
        content: `window.dispatchEvent(new Event(${JSON.stringify(event)}))`,
      });
      await api.watchEvent({ event });
      await api.waitForEvent({ event, timeout: 100 });
    }
    await api.waitForFunction({
      fn: '() => window.tag === true',
      pollingType: 'raf',
    });
    await api.viewport({ width: 800, height: 600, hasTouch: true });
    await api.emulateMediaType({ type: 'print' });
    assert.equal(
      (await api.evaluate({ content: "matchMedia('print').matches" })).value,
      true,
    );
    const screenshot = await api.screenshot({
      options: { type: 'png', fullPage: true },
    });
    assert.equal(
      Buffer.from(screenshot.base64, 'base64').subarray(1, 4).toString(),
      'PNG',
    );
    assert.ok(Buffer.from(screenshot.base64, 'base64').readUInt32BE(20) > 2000);
    const scaled = await api.screenshot({
      selector: '#read',
      options: {
        type: 'png',
        clip: { x: 0, y: 0, width: 40, height: 20, scale: 2 },
      },
    });
    const scaledPng = Buffer.from(scaled.base64, 'base64');
    assert.equal(scaledPng.readUInt32BE(16), 80);
    assert.equal(scaledPng.readUInt32BE(20), 40);
    await api.evaluate({
      content: `document.querySelector('#read').style.cssText = 'width:40px;height:20px'`,
    });
    const scaleOnly = await api.screenshot({
      selector: '#read',
      options: { clip: { scale: 2 } as any },
    });
    assert.equal(Buffer.from(scaleOnly.base64, 'base64').readUInt32BE(16), 80);
    assert.equal(Buffer.from(scaleOnly.base64, 'base64').readUInt32BE(20), 40);
    const resized = await api.screenshot({
      options: { fullPage: true, captureBeyondViewport: false },
    });
    assert.ok(Buffer.from(resized.base64, 'base64').readUInt32BE(20) > 2000);
    assert.equal((await api.evaluate({ content: 'innerHeight' })).value, 600);
    const pdf = await api.pdf({
      options: { format: 'a4', marginTop: '1cm', waitForFonts: true },
    });
    assert.equal(
      Buffer.from(pdf.base64, 'base64').subarray(0, 4).toString(),
      '%PDF',
    );
    const sizedPdf = await api.pdf({ options: { width: 2, height: 3 } });
    assert.match(
      Buffer.from(sizedPdf.base64, 'base64').toString(),
      /\/MediaBox\s*\[0 0 144 216\]/,
    );
    await api.cookies({
      cookies: [{ name: 'fixture', value: 'ok', url: origin }],
    });
    assert.equal(
      (await api.cookies()).cookies.find((c) => c.name === 'fixture')?.value,
      'ok',
    );
    await api.setExtraHTTPHeaders({
      headers: [{ name: 'X-Fixture', value: 'yes' }],
    });
    await api.userAgent({ userAgent: 'Core fixture browser' });
    await api.fulfill({
      url: ['*/data'],
      operator: 'or',
      status: 202,
      base64Body: 'aW50ZXJjZXB0ZWQ',
      contentType: 'text/plain',
    });
    const responseEvents = api.streamEvents<{ id: string; status: number }>(
      'response',
    );
    await api.evaluate({
      content: "fetch('/data').then(r=>r.text()).then(v=>window.body=v)",
    });
    const responseEvent = (await responseEvents.next()).value;
    assert.equal(responseEvent.status, 202);
    assert.equal(
      (await api.getResponseBody(responseEvent.id))?.body,
      'intercepted',
    );
    await responseEvents.return(undefined);
    assert.equal(
      (await api.evaluate({ content: 'window.body' })).value,
      'intercepted',
    );
    const requests = await api.request({ url: ['*/data'], wait: true });
    assert.equal(
      requests?.[0].headers.find((h) => h.name.toLowerCase() === 'x-fixture')
        ?.value,
      'yes',
    );
    assert.equal(
      (await api.response({ url: ['*/data'], wait: true }))?.[0].status,
      202,
    );
    await api.reject({ enabled: true, url: ['*/blocked'], operator: 'or' });
    assert.equal(
      (
        await api.evaluate({
          content: "fetch('/blocked').then(()=>false,()=>true)",
        })
      ).value,
      true,
    );
    await api.reject({ enabled: false });
    await api.waitForNetworkIdle({ idleTime: 10 });
    await assert.rejects(
      api.goto({ url: `${origin}/slow`, timeout: 500 }),
      /Navigation timed out/,
    );
    assert.ok(slowLoad, 'Chromium sent the slow request');
    await slowLoad;
    assert.equal((await api.goto({ url: `${origin}/` })).status, 200);
    await api.goto({ url: `${origin}/second`, waitUntil: 'domContentLoaded' });
    assert.equal((await api.back({ waitUntil: 'load' }))?.url, `${origin}/`);
    assert.equal(
      (await api.forward({ waitUntil: 'load' }))?.url,
      `${origin}/second`,
    );
    await api.reload({ waitUntil: 'load' });
    const created = await api.browserCDP.send('Target.createTarget', {
      url: `${origin}/window`,
    });
    assert.equal(
      (
        await api.switchToWindow({
          targetId: created.targetId,
          waitUntil: 'load',
        })
      ).success,
      true,
    );
    assert.equal((await api.url()).value, `${origin}/window`);
    const latest = await api.browserCDP.send('Target.createTarget', {
      url: `${origin}/newest`,
    });
    assert.equal(
      (await api.switchToWindow({ newest: true, waitUntil: 'load' })).success,
      true,
    );
    assert.equal(api.getCurrentTargetId(), latest.targetId);
    assert.equal(
      (
        await api.content({
          html: '<html><body><h1>New content</h1></body></html>',
          waitUntil: 'load',
        })
      ).status,
      200,
    );
    assert.equal((await api.text({ selector: 'h1' })).text, 'New content');
    await api.content({
      html: `<button id="navigate" onmousedown="location.href='${origin}/clicked'">Navigate</button>`,
    });
    const clickArgs = {
      selector: '#navigate',
      waitUntil: 'load',
      timeout: 2000,
    };
    const clicked = await api.click(clickArgs);
    assert.equal(Reflect.get(clicked, 'navigation')?.status, 200);
    assert.equal(Reflect.get(clicked, 'navigation')?.url, `${origin}/clicked`);
    await assert.rejects(
      api.click({ ...clickArgs, selector: '#click', timeout: 100 }),
      /navigation/i,
    );
    assert.equal((await api.evaluate({ content: 'window.clicks' })).value, 1);
    for (const action of ['goto', 'click'] as const) {
      await api.goto({ url: `${origin}/` });
      await api.evaluate({
        content: `addEventListener('beforeunload', () => history.replaceState({}, ''));
          document.body.insertAdjacentHTML('afterbegin', '<a id="leave" href="/delayed404">Leave</a>')`,
      });
      const navigation =
        action === 'goto'
          ? await api.goto({ url: `${origin}/delayed404`, timeout: 2000 })
          : (await api.click({ ...clickArgs, selector: '#leave' })).navigation;
      assert.equal(navigation?.status, 404, action);
      assert.equal(navigation?.url, `${origin}/delayed404`, action);
    }
    await api.goto({ url: `${origin}/` });
    await api.evaluate({
      content: `document.body.insertAdjacentHTML('afterbegin', '<a id="hash" href="#section">Hash</a>')`,
    });
    await assert.rejects(
      api.click({ ...clickArgs, selector: '#hash', timeout: 250 }),
      /navigation.*timed out/i,
    );
    assert.equal((await api.url()).value, `${origin}/#section`);
    await api.reject({ enabled: true, url: ['*/blocked-document'] });
    const rejected = await api.goto({ url: `${origin}/blocked-document` });
    assert.equal(rejected.rejected, true);
    assert.equal(rejected.status, null);
    await assert.rejects(
      api.evaluate({
        content: 'while (true) {}',
        executionTimeout: 20,
        timeout: 1000,
      }),
    );
    assert.equal(
      (await api.evaluate({ content: '1 + 2', timeout: 1000 })).value,
      3,
    );
    await api.javaScriptEnabled({ enabled: false });
    const disconnected = new Promise<void>((resolve) =>
      api.onDisconnected(resolve),
    );
    api.browserCDP.dispose();
    await disconnected;
    assert.equal(api.hasErrored(), true);
  });
});
