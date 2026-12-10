import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const reporter = fileURLToPath(
  new URL('./mocha-timing-reporter.js', import.meta.url),
);
const mocha = fileURLToPath(
  new URL('../../node_modules/mocha/bin/mocha.js', import.meta.url),
);

test('timing reporter keeps spec output and writes durations', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mocha-timing-'));
  const spec = path.join(dir, 'sample.spec.js');
  const timing = path.join(dir, 'missing', 'mocha-timing.json');
  writeFileSync(
    spec,
    "const assert = require('node:assert');\ndescribe('sample', function () {\n  it('passes quickly', function () { assert.equal(1, 1); });\n});\n",
  );
  const result = spawnSync(
    process.execPath,
    [mocha, '--no-config', '--no-package', '--reporter', reporter, spec],
    {
      encoding: 'utf8',
      env: { ...process.env, MOCHA_TIMING_FILE: timing },
    },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /passes quickly/);
  assert.match(result.stdout, /passing/);
  const report = JSON.parse(readFileSync(timing, 'utf8'));
  assert.equal(report.stats.passes, 1);
  assert.equal(report.tests.length, 1);
  assert.equal(report.tests[0].state, 'passed');
  assert.equal(typeof report.tests[0].duration, 'number');
});
