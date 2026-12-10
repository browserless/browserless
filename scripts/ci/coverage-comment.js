// Post or replace one pull-request comment for coverage across every test leg.
// Run from the repository root. Exits 0 when the token cannot write, so a fork
// PR does not fail the job. A missing leg is reported, not fatal.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MARKER = '<!-- browserless-chrome-coverage -->';
export const COVERAGE_COMMENT_AUTHOR = 'github-actions[bot]';

export const LEGS = [
  ['coverage-chrome-amd64', 'Chrome amd64', 'smoke'],
  ['coverage-chrome-arm64', 'Chrome arm64', 'full'],
  ['coverage-chromium', 'Chromium', 'smoke'],
  ['coverage-edge', 'Edge', 'smoke'],
  ['coverage-firefox', 'Firefox', 'smoke'],
  ['coverage-webkit', 'WebKit', 'smoke'],
  ['coverage-multi', 'Multi', 'full'],
];

export const displayPath = (file) => {
  const prefix = '/usr/src/app/';
  const at = file.indexOf(prefix);
  if (at >= 0) return file.slice(at + prefix.length);
  return file.replace(/^\.\//, '');
};

const escapeCell = (value) =>
  String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');

export const formatPct = (metric) => {
  if (
    !metric ||
    metric.pct == null ||
    metric.pct === 'Unknown' ||
    metric.pct === 'n/a'
  ) {
    return 'n/a';
  }
  return `${metric.pct}%`;
};

export const formatHit = (metric) => {
  if (!metric || metric.total == null) return 'n/a';
  return `${metric.covered}/${metric.total}`;
};

export const formatDuration = (seconds) => {
  if (seconds == null || Number.isNaN(Number(seconds))) return 'n/a';
  const total = Math.max(0, Math.round(Number(seconds)));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (minutes === 0) return `${rest}s`;
  return `${minutes}m ${rest}s`;
};

const formatMs = (ms) => {
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms)}ms`;
};

const ratio = (hit, total) => {
  if (!total) return { pct: 'n/a', covered: hit, total };
  const value = (100 * hit) / total;
  const pct = Number.isInteger(value) ? String(value) : value.toFixed(2);
  return { pct, covered: hit, total };
};

export const parseLcov = (text) => {
  const files = new Map();
  let current = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('SF:')) {
      const file = displayPath(line.slice(3).trim());
      current = files.get(file);
      if (!current) {
        current = {
          lines: new Map(),
          fns: new Map(),
          fnNames: new Map(),
          branches: new Map(),
        };
        files.set(file, current);
      }
    } else if (line.startsWith('FN:') && current) {
      const rest = line.slice(3);
      const comma = rest.indexOf(',');
      if (comma < 0) continue;
      const lineNo = rest.slice(0, comma);
      const name = rest.slice(comma + 1);
      const queue = current.fnNames.get(name) ?? [];
      queue.push(lineNo);
      current.fnNames.set(name, queue);
    } else if (line.startsWith('DA:') && current) {
      const [rawLine, rawCount] = line.slice(3).split(',');
      const lineNo = Number(rawLine);
      const count = Number(rawCount);
      if (!Number.isFinite(lineNo)) continue;
      current.lines.set(
        lineNo,
        (current.lines.get(lineNo) ?? 0) + (Number.isFinite(count) ? count : 0),
      );
    } else if (line.startsWith('FNDA:') && current) {
      const rest = line.slice(5);
      const comma = rest.indexOf(',');
      if (comma < 0) continue;
      const count = Number(rest.slice(0, comma));
      const name = rest.slice(comma + 1);
      const queue = current.fnNames.get(name);
      const lineNo = queue?.length ? queue.shift() : '';
      const key = lineNo ? `${lineNo}\0${name}` : name;
      current.fns.set(
        key,
        (current.fns.get(key) ?? 0) + (Number.isFinite(count) ? count : 0),
      );
    } else if (line.startsWith('BRDA:') && current) {
      const parts = line.slice(5).split(',');
      if (parts.length < 4) continue;
      const key = `${parts[0]}:${parts[1]}:${parts[2]}`;
      const taken = parts[3] === '-' ? 0 : Number(parts[3]);
      current.branches.set(
        key,
        (current.branches.get(key) ?? 0) + (Number.isFinite(taken) ? taken : 0),
      );
    } else if (line === 'end_of_record') {
      if (current) delete current.fnNames;
      current = null;
    }
  }
  return files;
};

const countHits = (map) => {
  let total = 0;
  let hit = 0;
  for (const count of map.values()) {
    total += 1;
    if (count > 0) hit += 1;
  }
  return { hit, total };
};

export const summarizeFiles = (files) => {
  let linesHit = 0;
  let linesTotal = 0;
  let fnHit = 0;
  let fnTotal = 0;
  let brHit = 0;
  let brTotal = 0;
  for (const rec of files.values()) {
    const lines = countHits(rec.lines);
    const fns = countHits(rec.fns);
    const branches = countHits(rec.branches);
    linesHit += lines.hit;
    linesTotal += lines.total;
    fnHit += fns.hit;
    fnTotal += fns.total;
    brHit += branches.hit;
    brTotal += branches.total;
  }
  return {
    lines: ratio(linesHit, linesTotal),
    functions: ratio(fnHit, fnTotal),
    branches: ratio(brHit, brTotal),
  };
};

const bump = (map, key, count) => {
  map.set(key, (map.get(key) ?? 0) + count);
};

export const mergeFiles = (legs) => {
  const files = new Map();
  for (const leg of legs) {
    for (const [file, rec] of leg) {
      let merged = files.get(file);
      if (!merged) {
        merged = {
          lines: new Map(),
          fns: new Map(),
          branches: new Map(),
        };
        files.set(file, merged);
      }
      for (const [line, count] of rec.lines) bump(merged.lines, line, count);
      for (const [name, count] of rec.fns) bump(merged.fns, name, count);
      // Each leg already turned V8 ranges into its own branch records. A
      // subrange whose count matched its parent can be missing, so two legs
      // that took opposite paths can both record that branch as uncovered.
      for (const [key, count] of rec.branches)
        bump(merged.branches, key, count);
    }
  }
  return files;
};

export const uniqueLineCounts = (legs) => {
  const owners = new Map();
  legs.forEach((files, index) => {
    for (const [file, rec] of files) {
      for (const [line, count] of rec.lines) {
        if (count <= 0) continue;
        const key = `${file}\0${line}`;
        let set = owners.get(key);
        if (!set) {
          set = new Set();
          owners.set(key, set);
        }
        set.add(index);
      }
    }
  });
  const unique = legs.map(() => 0);
  for (const set of owners.values()) {
    if (set.size === 1) unique[[...set][0]] += 1;
  }
  return unique;
};

export const formatLcov = (files) => {
  let out = '';
  for (const [file, rec] of [...files.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    out += `SF:${file}\n`;
    const lines = [...rec.lines.entries()].sort((a, b) => a[0] - b[0]);
    let hit = 0;
    for (const [line, count] of lines) {
      out += `DA:${line},${count}\n`;
      if (count > 0) hit += 1;
    }
    out += `LF:${lines.length}\nLH:${hit}\n`;
    const fns = [...rec.fns.entries()];
    for (const [key] of fns) {
      const sep = key.indexOf('\0');
      if (sep < 0) continue;
      out += `FN:${key.slice(0, sep)},${key.slice(sep + 1)}\n`;
    }
    let fnHit = 0;
    for (const [key, count] of fns) {
      const sep = key.indexOf('\0');
      const name = sep < 0 ? key : key.slice(sep + 1);
      out += `FNDA:${count},${name}\n`;
      if (count > 0) fnHit += 1;
    }
    out += `FNF:${rec.fns.size}\nFNH:${fnHit}\n`;
    let branchHit = 0;
    for (const [key, count] of rec.branches) {
      const [line, block, branch] = key.split(':');
      out += `BRDA:${line},${block},${branch},${count}\n`;
      if (count > 0) branchHit += 1;
    }
    out += `BRF:${rec.branches.size}\nBRH:${branchHit}\nend_of_record\n`;
  }
  return out;
};

const readJson = (file) =>
  existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;

export const loadLeg = (dir) => {
  const lcovPath = path.join(dir, 'lcov.info');
  const hasLcov = existsSync(lcovPath);
  const timing = readJson(path.join(dir, 'mocha-timing.json'));
  const elapsedPath = path.join(dir, 'elapsed-seconds.txt');
  const elapsed = existsSync(elapsedPath)
    ? Number(readFileSync(elapsedPath, 'utf8').trim())
    : null;
  if (!hasLcov && !timing && elapsed == null) return null;
  const files = hasLcov ? parseLcov(readFileSync(lcovPath, 'utf8')) : null;
  const slowest = [...(timing?.tests ?? [])]
    .filter((test) => test.state !== 'pending')
    .sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0))
    .slice(0, 5);
  return {
    files,
    stats: files ? summarizeFiles(files) : null,
    tests: timing?.stats?.tests ?? null,
    elapsed: Number.isFinite(elapsed) ? elapsed : null,
    testDurationMs: timing?.stats?.duration ?? null,
    slowest,
  };
};

export const coverageCommentBody = ({
  legs,
  union,
  files,
  runUrl,
  sha,
} = {}) => {
  const totalRows = ['lines', 'functions', 'branches'].map(
    (name) =>
      `| ${name} | ${formatPct(union?.[name])} | ${formatHit(union?.[name])} |`,
  );
  const legRows = (legs ?? []).map((leg) => {
    const suite = leg.suite ?? '';
    if (!leg.present) {
      return `| ${leg.label} | ${suite} | missing | missing | missing | missing | missing | missing |`;
    }
    const unique = leg.uniqueLines == null ? 'n/a' : leg.uniqueLines;
    return `| ${leg.label} | ${suite} | ${formatPct(leg.stats?.lines)} | ${formatPct(leg.stats?.functions)} | ${formatPct(leg.stats?.branches)} | ${leg.tests ?? 'n/a'} | ${formatDuration(leg.elapsed)} | ${unique} |`;
  });
  const fileRows = [...(files ?? [])]
    .sort((a, b) => a.file.localeCompare(b.file))
    .map(
      (file) =>
        `| \`${escapeCell(file.file)}\` | ${formatPct(file.lines)} | ${formatPct(file.functions)} | ${formatPct(file.branches)} |`,
    );
  const slowLines = [];
  for (const leg of legs ?? []) {
    if (!leg.present || !leg.slowest?.length) continue;
    slowLines.push(
      `**${leg.label}** (${formatDuration(leg.elapsed)} step, ${formatMs(leg.testDurationMs ?? 0)} in tests)`,
    );
    slowLines.push('');
    for (const test of leg.slowest) {
      slowLines.push(`- ${formatMs(test.duration)} ${escapeCell(test.title)}`);
    }
    slowLines.push('');
  }
  const lines = [
    MARKER,
    '### Test coverage',
    '',
    'Report only. No coverage threshold is enforced. This comment is updated in place. Totals are the union of the full-suite legs. Smoke legs run `@smoke` only and do not add to that union. Unique lines are covered by that full leg and no other full leg.',
    '',
    '| Metric | Covered | Hit |',
    '| --- | ---: | ---: |',
    ...totalRows,
    '',
    '| Leg | Suite | Lines | Functions | Branches | Tests | Step | Unique lines |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...legRows,
    '',
  ];
  if (runUrl) lines.push(`Run: ${runUrl}`);
  if (sha) lines.push(`Commit: \`${sha}\``);
  if (runUrl || sha) lines.push('');
  lines.push(
    '<details>',
    '<summary>Slowest tests</summary>',
    '',
    ...(slowLines.length ? slowLines : ['No timing data.', '']),
    '</details>',
    '',
    '<details>',
    '<summary>Per-file coverage (union)</summary>',
    '',
    '| File | Lines | Functions | Branches |',
    '| --- | ---: | ---: | ---: |',
    ...fileRows,
    '',
    '</details>',
    '',
  );
  let body = lines.join('\n');
  const max = 60000;
  if (body.length > max) {
    body = `${body.slice(0, max)}\n\nTable truncated to fit the comment limit.\n`;
  }
  return body;
};

const perFileStats = (files) =>
  [...files.entries()].map(([file, rec]) => {
    const lines = countHits(rec.lines);
    const fns = countHits(rec.fns);
    const branches = countHits(rec.branches);
    return {
      file,
      lines: ratio(lines.hit, lines.total),
      functions: ratio(fns.hit, fns.total),
      branches: ratio(branches.hit, branches.total),
    };
  });

export const collectLegs = (root) => {
  const loaded = LEGS.map(([id, label, suite]) => {
    const dir = path.join(root, id);
    const data = existsSync(dir) ? loadLeg(dir) : null;
    return { id, label, suite, present: Boolean(data), data };
  });
  const covered = loaded.filter(
    (leg) => leg.suite === 'full' && leg.present && leg.data.files,
  );
  const unique = uniqueLineCounts(covered.map((leg) => leg.data.files));
  let uniqueIndex = 0;
  const legs = loaded.map((leg) => {
    if (!leg.present) {
      return { label: leg.label, suite: leg.suite, present: false };
    }
    const counted = leg.suite === 'full' && leg.data.files;
    const uniqueLines = counted ? unique[uniqueIndex] : null;
    if (counted) uniqueIndex += 1;
    return {
      label: leg.label,
      suite: leg.suite,
      present: true,
      uniqueLines,
      ...leg.data,
    };
  });
  const merged = mergeFiles(covered.map((leg) => leg.data.files));
  return {
    legs,
    union: summarizeFiles(merged),
    files: perFileStats(merged),
    merged,
  };
};

export const findCoverageComment = (comments) =>
  comments.find(
    (comment) =>
      comment?.user?.login === COVERAGE_COMMENT_AUTHOR &&
      typeof comment?.body === 'string' &&
      comment.body.includes(MARKER),
  );

const api = async (pathname, { method = 'GET', body, token }) => {
  const root = process.env.GITHUB_API_URL ?? 'https://api.github.com';
  const response = await fetch(`${root}${pathname}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return response;
};

const skip = (message) => {
  console.log(message);
};

export const main = async () => {
  const head = process.env.PR_HEAD_REPO ?? '';
  const repository = process.env.GITHUB_REPOSITORY ?? '';
  if (head && repository && head !== repository) {
    skip('Fork pull request; not posting the coverage comment.');
    return;
  }
  const pr = process.env.PR_NUMBER ?? '';
  if (!/^[1-9]\d*$/.test(pr)) {
    skip('No pull request number; not posting the coverage comment.');
    return;
  }
  const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? '';
  if (!token) {
    skip('No token available; not posting the coverage comment.');
    return;
  }
  if (!repository.includes('/')) {
    skip('GITHUB_REPOSITORY is unset; not posting the coverage comment.');
    return;
  }

  const root = process.env.COVERAGE_ROOT ?? 'coverage-artifacts';
  const report = collectLegs(root);
  const mergedPath = process.env.MERGED_LCOV ?? '';
  if (mergedPath && report.legs.some((leg) => leg.present)) {
    mkdirSync(path.dirname(mergedPath), { recursive: true });
    writeFileSync(mergedPath, formatLcov(report.merged));
  }
  const runUrl = process.env.GITHUB_RUN_ID
    ? `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${repository}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : '';
  const body = coverageCommentBody({
    legs: report.legs,
    union: report.union,
    files: report.files,
    runUrl,
    sha: process.env.GITHUB_SHA ?? '',
  });

  const comments = [];
  let searchComplete = false;
  for (let page = 1; page <= 10; page += 1) {
    const response = await api(
      `/repos/${repository}/issues/${pr}/comments?per_page=100&page=${page}`,
      { token },
    );
    if (response.status === 401 || response.status === 403) {
      skip(`Coverage comment skipped: GitHub API returned ${response.status}.`);
      return;
    }
    if (!response.ok) {
      throw new Error(
        `Listing pull request comments failed with HTTP ${response.status}`,
      );
    }
    const batch = await response.json();
    if (!Array.isArray(batch)) {
      throw new Error('Comment list was not an array');
    }
    comments.push(...batch);
    if (batch.length < 100) {
      searchComplete = true;
      break;
    }
  }

  const existing = findCoverageComment(comments);
  if (!existing && !searchComplete) {
    skip(
      'Coverage comment search did not reach the last page; not creating another comment.',
    );
    return;
  }
  const response = existing
    ? await api(`/repos/${repository}/issues/comments/${existing.id}`, {
        method: 'PATCH',
        body: { body },
        token,
      })
    : await api(`/repos/${repository}/issues/${pr}/comments`, {
        method: 'POST',
        body: { body },
        token,
      });
  if (response.status === 401 || response.status === 403) {
    skip(`Coverage comment skipped: GitHub API returned ${response.status}.`);
    return;
  }
  if (!response.ok) {
    throw new Error(
      `${existing ? 'Updating' : 'Creating'} the coverage comment failed with HTTP ${response.status}`,
    );
  }
  const saved = await response.json();
  if (saved?.html_url) console.log(saved.html_url);
};

const isDirectRun = () => {
  if (!process.argv[1]) return false;
  return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
};

if (isDirectRun()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
