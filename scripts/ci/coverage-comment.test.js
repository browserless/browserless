import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  MARKER,
  coverageCommentBody,
  displayPath,
  findCoverageComment,
  formatPct,
} from './coverage-comment.js';

const script = fileURLToPath(new URL('./coverage-comment.js', import.meta.url));

const run = (env) =>
  spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, ...env },
  });

test('comment body has one marker, totals, and a collapsed per-file table', () => {
  const body = coverageCommentBody(
    {
      total: {
        lines: { pct: 89.96, covered: 10, total: 12 },
        statements: { pct: 89.96, covered: 10, total: 12 },
        functions: { pct: 80, covered: 4, total: 5 },
        branches: { pct: 'Unknown', covered: 0, total: 0 },
      },
      '/usr/src/app/src/token.ts': {
        lines: { pct: 50, covered: 1, total: 2 },
        statements: { pct: 50, covered: 1, total: 2 },
        functions: { pct: 100, covered: 1, total: 1 },
        branches: { pct: 0, covered: 0, total: 2 },
      },
      '/usr/src/app/external/after.js': {
        lines: { pct: 100, covered: 1, total: 1 },
        statements: { pct: 100, covered: 1, total: 1 },
        functions: { pct: 100, covered: 1, total: 1 },
        branches: { pct: 100, covered: 1, total: 1 },
      },
    },
    {
      runUrl: 'https://github.com/browserless/browserless/actions/runs/1',
      sha: 'abc123',
    },
  );
  assert.equal(body.split(MARKER).length, 2);
  assert.match(body, /\| lines \| 89\.96% \| 10\/12 \|/);
  assert.match(body, /\| branches \| n\/a \| 0\/0 \|/);
  assert.match(body, /<details>/);
  assert.match(body, /<\/details>/);
  assert.match(body, /`external\/after\.js`/);
  assert.match(body, /`src\/token\.ts`/);
  assert.ok(body.indexOf('external/after.js') < body.indexOf('src/token.ts'));
  assert.equal(formatPct(undefined), 'n/a');
  assert.equal(displayPath('/usr/src/app/src/utils.ts'), 'src/utils.ts');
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

  const missing = run({
    PR_NUMBER: '5752',
    PR_HEAD_REPO: 'browserless/browserless',
    GITHUB_REPOSITORY: 'browserless/browserless',
    GITHUB_TOKEN: 'unused',
    COVERAGE_SUMMARY: path.join(tmpdir(), 'missing-coverage-summary.json'),
  });
  assert.equal(missing.status, 0, missing.stderr);
  assert.match(missing.stdout, /was not produced/);

  const dir = mkdtempSync(path.join(tmpdir(), 'coverage-comment-'));
  const summary = path.join(dir, 'coverage-summary.json');
  writeFileSync(summary, '{"total":{}}');
  const noPr = run({
    COVERAGE_SUMMARY: summary,
    GITHUB_REPOSITORY: 'browserless/browserless',
    GITHUB_TOKEN: 'unused',
  });
  assert.equal(noPr.status, 0, noPr.stderr);
  assert.match(noPr.stdout, /No pull request number/);
});
