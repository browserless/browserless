import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const read = (relativePath) => readFile(path.join(root, relativePath), 'utf8');

test('test.sh is valid bash and keeps the uncovered mocha command', async () => {
  const source = await read('scripts/test.sh');
  const syntax = spawnSync('bash', ['-n', path.join(root, 'scripts/test.sh')]);
  assert.equal(syntax.status, 0, syntax.stderr.toString());
  assert.match(
    source,
    /else\n {2}\.\/node_modules\/\.bin\/mocha --timeout 45000 --slow 10000 --exit \$@ && kill -TERM \$xvfb\nfi\n?$/,
  );
  assert.match(source, /if \[ "\$\{COVERAGE:-\}" = "1" \]; then/);
  assert.match(source, /--reporter=lcov/);
  assert.match(source, /--reporter=json-summary/);
  assert.match(source, /--reporter=text-summary/);
  assert.match(source, /--reports-dir="\$\{COVERAGE_DIR:-coverage\}"/);
  assert.match(source, /--outDir "\$mapped"/);
  assert.match(source, /mktemp -d \.\/\.coverage-map\.XXXXXX/);
  assert.match(source, /&& kill -TERM \$xvfb/);
  assert.doesNotMatch(source, /--check-coverage|--100\b|--lines\b/);
});

test('production builds do not emit source maps', async () => {
  const tsconfig = JSON.parse(await read('tsconfig.json'));
  const coverage = JSON.parse(await read('tsconfig.coverage.json'));
  const pkg = JSON.parse(await read('package.json'));
  const baseDockerfile = await read('docker/base/Dockerfile');

  assert.notEqual(tsconfig.compilerOptions.sourceMap, true);
  assert.notEqual(tsconfig.compilerOptions.inlineSources, true);
  assert.equal(coverage.extends, './tsconfig.json');
  assert.equal(coverage.compilerOptions.sourceMap, true);
  assert.equal(coverage.compilerOptions.inlineSources, true);
  assert.equal(pkg.scripts['build:ts'], 'tsc && node scripts/build-bql.js');
  assert.match(pkg.scripts['build:tests'], /tsc -p tsconfig\.coverage\.json/);
  assert.match(pkg.scripts.coverage, /tsc -p tsconfig\.coverage\.json/);
  assert.match(pkg.scripts.coverage, /npm run build:function/);
  assert.equal(pkg.files.includes('tsconfig.coverage.json'), false);
  assert.match(
    baseDockerfile,
    /COPY CHANGELOG\.md LICENSE NOTICE\.txt README\.md tsconfig\.json \.\//,
  );
  assert.doesNotMatch(baseDockerfile, /tsconfig\.coverage\.json/);
});

test('c8 excludes specs and build scripts and does not set a threshold', async () => {
  const pkg = JSON.parse(await read('package.json'));
  const exclude = pkg.c8.exclude;
  assert.equal(pkg.c8['exclude-after-remap'], true);
  for (const pattern of [
    'coverage/**',
    '**/*.d.ts',
    '**/*.spec.js',
    '**/*.spec.ts',
    '**/scripts/**',
  ]) {
    assert.equal(exclude.includes(pattern), true, pattern);
  }
  assert.equal(pkg.c8['check-coverage'], undefined);
  assert.equal(pkg.c8.lines, undefined);
  assert.equal(pkg.c8.statements, undefined);
  assert.equal(pkg.c8.functions, undefined);
  assert.equal(pkg.c8.branches, undefined);
  assert.doesNotMatch(pkg.scripts.coverage, /--check-coverage|--100\b/);
});

test('Chrome amd64 CI collects a report without a second summary on retry', async () => {
  const workflow = await read('.github/workflows/docker-chrome.yml');
  const caller = await read('.github/workflows/pr-checks.yml');
  const retryAt = workflow.indexOf('name: Test the Chrome image');
  const summarizeAt = workflow.indexOf('name: Summarize coverage');
  assert.ok(retryAt > 0 && summarizeAt > retryAt);
  const retryBlock = workflow.slice(retryAt, summarizeAt);

  assert.doesNotMatch(workflow, /actions: write/);
  assert.match(workflow, /pull-requests: write/);
  assert.match(workflow, /persist-credentials: false/);
  assert.match(workflow, /USER blessuser|blessuser/);
  assert.match(retryBlock, /chmod 777 "\$coverage_dir"/);
  assert.match(retryBlock, /-e COVERAGE=1/);
  assert.match(retryBlock, /-e COVERAGE_DIR=\/coverage/);
  assert.match(retryBlock, /-v "\$coverage_dir:\/coverage"/);
  assert.match(
    retryBlock,
    /docker run --ipc=host -e CI=true --entrypoint \.\/scripts\/test\.sh ghcr\.io\/browserless\/chrome:"\$NODE_VERSION"/,
  );
  assert.doesNotMatch(retryBlock, /GITHUB_STEP_SUMMARY/);
  assert.match(
    workflow,
    /if: always\(\) && matrix\.platform == 'linux\/amd64'/,
  );
  assert.match(workflow, /uses: actions\/upload-artifact@v7\.0\.2/);
  assert.match(workflow, /uses: actions\/download-artifact@v8\.0\.2/);
  assert.match(workflow, /name: coverage-report/);
  assert.match(workflow, /browserless-chrome-coverage|coverage-comment\.js/);
  assert.doesNotMatch(workflow, /check-coverage|--lines\b/);
  assert.doesNotMatch(caller, /actions: write/);
  assert.match(
    caller,
    /test-chrome:[\s\S]*?pull-requests: write[\s\S]*?docker-chrome\.yml/,
  );
});
