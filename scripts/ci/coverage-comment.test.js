import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  MARKER,
  collectLegs,
  coverageCommentBody,
  displayPath,
  findCoverageComment,
  formatPct,
  mergeFiles,
  parseLcov,
  uniqueLineCounts,
} from './coverage-comment.js';

const script = fileURLToPath(new URL('./coverage-comment.js', import.meta.url));

const run = (env) =>
  spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, ...env },
  });

test('comment body has one marker, union totals, and a collapsed per-file table', () => {
  const body = coverageCommentBody({
    union: {
      lines: { pct: '89.96', covered: 10, total: 12 },
      functions: { pct: '80', covered: 4, total: 5 },
      branches: { pct: 'n/a', covered: 0, total: 0 },
    },
    legs: [
      {
        label: 'Chrome amd64',
        suite: 'smoke',
        present: true,
        stats: {
          lines: { pct: '50', covered: 1, total: 2 },
          functions: { pct: '100', covered: 1, total: 1 },
          branches: { pct: '0', covered: 0, total: 2 },
        },
        tests: 3,
        elapsed: 75,
        uniqueLines: 4,
        testDurationMs: 1200,
        slowest: [{ title: 'slow test', duration: 1200 }],
      },
      { label: 'Firefox', suite: 'full', present: false },
    ],
    files: [
      {
        file: 'external/after.js',
        lines: { pct: '100', covered: 1, total: 1 },
        functions: { pct: '100', covered: 1, total: 1 },
        branches: { pct: '100', covered: 1, total: 1 },
      },
      {
        file: 'src/token.ts',
        lines: { pct: '50', covered: 1, total: 2 },
        functions: { pct: '100', covered: 1, total: 1 },
        branches: { pct: '0', covered: 0, total: 2 },
      },
    ],
    runUrl: 'https://github.com/browserless/browserless/actions/runs/1',
    sha: 'abc123',
  });
  assert.equal(body.split(MARKER).length, 2);
  assert.match(body, /\| lines \| 89\.96% \| 10\/12 \|/);
  assert.match(body, /\| Firefox \| full \| missing \|/);
  assert.match(
    body,
    /\| Chrome amd64 \| smoke \| 50% \| 100% \| 0% \| 3 \| 1m 15s \| 4 \|/,
  );
  assert.match(body, /<details>/);
  assert.match(body, /Per-file coverage \(union\)/);
  assert.match(body, /`external\/after\.js`/);
  assert.match(body, /`src\/token\.ts`/);
  assert.ok(body.indexOf('external/after.js') < body.indexOf('src/token.ts'));
  assert.match(body, /slow test/);
  assert.equal(formatPct(undefined), 'n/a');
  assert.equal(displayPath('/usr/src/app/src/utils.ts'), 'src/utils.ts');
});

test('unique lines count coverage that no other leg hit', () => {
  const chrome = parseLcov(
    'SF:/usr/src/app/src/a.ts\nDA:1,1\nDA:2,1\nend_of_record\n',
  );
  const firefox = parseLcov('SF:src/a.ts\nDA:2,3\nDA:3,0\nend_of_record\n');
  assert.deepEqual(uniqueLineCounts([chrome, firefox]), [1, 0]);
  const merged = mergeFiles([chrome, firefox]);
  assert.equal(merged.get('src/a.ts').lines.get(1), 1);
  assert.equal(merged.get('src/a.ts').lines.get(2), 4);

  const root = mkdtempSync(path.join(tmpdir(), 'legs-'));
  const leg = path.join(root, 'coverage-chrome-arm64');
  mkdirSync(leg);
  writeFileSync(
    path.join(leg, 'lcov.info'),
    'SF:src/a.ts\nDA:1,1\nend_of_record\n',
  );
  writeFileSync(path.join(leg, 'elapsed-seconds.txt'), '90\n');
  writeFileSync(
    path.join(leg, 'mocha-timing.json'),
    JSON.stringify({ stats: { tests: 2, duration: 500 }, tests: [] }),
  );
  const report = collectLegs(root);
  assert.equal(
    report.legs.find((item) => item.label === 'Firefox').present,
    false,
  );
  assert.equal(
    report.legs.find((item) => item.label === 'Chrome arm64').uniqueLines,
    1,
  );
  assert.equal(report.union.lines.covered, 1);

  const smoke = path.join(root, 'coverage-firefox');
  mkdirSync(smoke);
  writeFileSync(path.join(smoke, 'elapsed-seconds.txt'), '40\n');
  writeFileSync(
    path.join(smoke, 'mocha-timing.json'),
    JSON.stringify({
      stats: { tests: 7, duration: 8000 },
      tests: [
        { title: 'Image smoke @smoke boots', duration: 100, state: 'passed' },
      ],
    }),
  );
  const withSmoke = collectLegs(root);
  const firefoxLeg = withSmoke.legs.find((item) => item.label === 'Firefox');
  assert.equal(firefoxLeg.present, true);
  assert.equal(firefoxLeg.suite, 'smoke');
  assert.equal(firefoxLeg.uniqueLines, null);
  assert.equal(firefoxLeg.tests, 7);
  assert.equal(withSmoke.union.lines.covered, 1);
});

test('same-named functions stay distinct by source line', () => {
  const first = parseLcov(
    [
      'SF:src/a.ts',
      'FN:10,resolve',
      'FN:20,resolve',
      'FNDA:1,resolve',
      'FNDA:0,resolve',
      'end_of_record',
      '',
    ].join('\n'),
  );
  const rec = first.get('src/a.ts');
  assert.equal(rec.fns.size, 2);
  assert.equal(rec.fns.get('10\0resolve'), 1);
  assert.equal(rec.fns.get('20\0resolve'), 0);
  const merged = mergeFiles([
    first,
    parseLcov(
      'SF:src/a.ts\nFN:10,resolve\nFN:20,resolve\nFNDA:0,resolve\nFNDA:4,resolve\nend_of_record\n',
    ),
  ]);
  assert.equal(merged.get('src/a.ts').fns.get('10\0resolve'), 1);
  assert.equal(merged.get('src/a.ts').fns.get('20\0resolve'), 4);
});

test('finds an existing comment by the hidden marker and bot author', () => {
  const bot = { login: 'github-actions[bot]' };
  const comments = [
    { id: 1, user: { login: 'someone' }, body: `${MARKER}\nquoted` },
    { id: 2, user: bot, body: `${MARKER}\n### Chrome amd64 coverage` },
  ];
  assert.equal(findCoverageComment(comments)?.id, 2);
  assert.equal(
    findCoverageComment([{ user: { login: 'someone' }, body: MARKER }]),
    undefined,
  );
  assert.equal(findCoverageComment([{ user: bot, body: 'nope' }]), undefined);
});

test('skips fork pull requests and missing reports without calling GitHub', () => {
  const fork = run({
    PR_NUMBER: '5752',
    PR_HEAD_REPO: 'someone/browserless',
    GITHUB_REPOSITORY: 'browserless/browserless',
    GITHUB_TOKEN: 'unused',
  });
  assert.equal(fork.status, 0, fork.stderr);
  assert.match(fork.stdout, /Fork pull request/);

  const noToken = run({
    PR_NUMBER: '5752',
    PR_HEAD_REPO: 'browserless/browserless',
    GITHUB_REPOSITORY: 'browserless/browserless',
  });
  assert.equal(noToken.status, 0, noToken.stderr);
  assert.match(noToken.stdout, /No token available/);

  const noPr = run({
    GITHUB_REPOSITORY: 'browserless/browserless',
    GITHUB_TOKEN: 'unused',
    COVERAGE_ROOT: mkdtempSync(path.join(tmpdir(), 'coverage-comment-')),
  });
  assert.equal(noPr.status, 0, noPr.stderr);
  assert.match(noPr.stdout, /No pull request number/);
});
