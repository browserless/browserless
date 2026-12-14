import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { tmpdir } from 'node:os';

const exec = promisify(execFile);
const installer = new URL('./install-debugger.js', import.meta.url).href;

for (const scenario of ['success', 'invalid archive', 'missing assets']) {
  test(`debugger installer uses private staging and cleans up: ${scenario}`, async (t) => {
    const cwd = await mkdtemp(join(tmpdir(), 'debugger-test-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    const temp = join(cwd, 'temp');
    await mkdir(temp);
    await mkdir(join(cwd, 'package/static'), { recursive: true });
    await writeFile(join(cwd, 'package/static/index.html'), 'fixture debugger');
    await writeFile(join(cwd, 'package/README'), 'fixture package');
    const archive = join(cwd, 'fixture.tgz');
    if (scenario === 'invalid archive') {
      await writeFile(archive, 'not a tar archive');
    } else {
      await exec(
        'tar',
        [
          '-czf',
          archive,
          scenario === 'success' ? 'package' : 'package/README',
        ],
        { cwd },
      );
    }

    const archiveURL = 'https://example.invalid/debugger.tgz';
    const source = `
      import assert from 'node:assert/strict';
      import { readFile, readdir, stat } from 'node:fs/promises';
      import { join } from 'node:path';
      globalThis.fetch = async (url) => {
        if (url === 'https://registry.npmjs.org/@browserless.io/debugger/') {
          return Response.json({ versions: { '1.0.0': { dist: { tarball: ${JSON.stringify(archiveURL)} } } } });
        }
        assert.equal(url, ${JSON.stringify(archiveURL)});
        const temp = ${JSON.stringify(temp)};
        const entries = await readdir(temp);
        const modes = await Promise.all(entries.map(async (entry) => (await stat(join(temp, entry))).mode & 0o777));
        console.log(JSON.stringify(modes));
        return new Response(await readFile(${JSON.stringify(archive)}));
      };
      await import(${JSON.stringify(installer)});
    `;
    const run = exec(process.execPath, ['--input-type=module', '-e', source], {
      cwd,
      env: { ...process.env, TMPDIR: temp, TMP: temp, TEMP: temp },
      timeout: 5000,
    });

    let stdout;
    if (scenario === 'success') {
      ({ stdout } = await run);
      assert.equal(
        await readFile(join(cwd, 'static/debugger/index.html'), 'utf8'),
        'fixture debugger',
      );
    } else {
      await assert.rejects(run, (error) => {
        ({ stdout } = error);
        assert.equal(error.code, 1);
        assert.match(
          error.stderr,
          scenario === 'invalid archive'
            ? /Couldn't download debugger/
            : /ENOENT/,
        );
        return true;
      });
    }
    assert.deepEqual(
      await readdir(temp),
      [],
      'no staging remains after the installer exits',
    );
    if (process.platform !== 'win32') {
      assert.deepEqual(
        JSON.parse(stdout),
        [0o700],
        'one owner-only staging directory exists at download time',
      );
    }
  });
}
