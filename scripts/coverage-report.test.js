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

test('every browser leg uploads coverage and one comment job merges it', async () => {
  const runner = await read('scripts/ci/run-covered-tests.sh');
  const caller = await read('.github/workflows/pr-checks.yml');
  const chrome = await read('.github/workflows/docker-chrome.yml');
  for (const file of [
    '.github/workflows/docker-chrome.yml',
    '.github/workflows/docker-chromium.yml',
    '.github/workflows/docker-edge.yml',
    '.github/workflows/docker-firefox.yml',
    '.github/workflows/docker-webkit.yml',
    '.github/workflows/docker-multi.yml',
  ]) {
    const workflow = await read(file);
    assert.match(workflow, /run-covered-tests\.sh/);
    assert.match(workflow, /actions\/upload-artifact@v7\.0\.2/);
    assert.doesNotMatch(workflow, /actions: write/);
    assert.doesNotMatch(workflow, /pull-requests: write/);
  }
  assert.match(runner, /chmod 777 "\$coverage_dir"/);
  assert.match(runner, /-e COVERAGE=1/);
  assert.match(runner, /-e COVERAGE_DIR=\/coverage/);
  assert.match(runner, /-v "\$coverage_dir:\/coverage"/);
  assert.match(runner, /blessuser/);
  assert.match(chrome, /coverage-chrome-/);
  assert.match(caller, /test-chromium/);
  assert.match(caller, /needs:[\s\S]*test-multi/);
  assert.match(caller, /pull-requests: write/);
  assert.match(caller, /actions\/download-artifact@v8\.0\.2/);
  assert.match(caller, /name: coverage-merged/);
  assert.doesNotMatch(caller, /actions: write/);
  const commentJob = caller.slice(caller.indexOf('coverage-comment:'));
  assert.match(commentJob, /pull-requests: write/);
  assert.doesNotMatch(
    caller.slice(0, caller.indexOf('coverage-comment:')),
    /pull-requests: write/,
  );
});
