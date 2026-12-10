// Post or replace one pull-request comment for the Chrome amd64 coverage run.
// Run from the repository root. Exits 0 when there is nothing to post or the
// token cannot write, so a fork PR does not fail the job.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const MARKER = '<!-- browserless-chrome-coverage -->';
export const COVERAGE_COMMENT_AUTHOR = 'github-actions[bot]';

const METRICS = ['lines', 'statements', 'functions', 'branches'];

export const displayPath = (file) => {
  const prefix = '/usr/src/app/';
  const at = file.indexOf(prefix);
  if (at >= 0) return file.slice(at + prefix.length);
  return file.replace(/^\.\//, '');
};

const escapeCell = (value) =>
  String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');

export const formatPct = (metric) => {
  if (!metric || metric.pct == null || metric.pct === 'Unknown') return 'n/a';
  return `${metric.pct}%`;
};

export const formatHit = (metric) => {
  if (!metric || metric.total == null) return 'n/a';
  return `${metric.covered}/${metric.total}`;
};

export const coverageCommentBody = (summary, { runUrl, sha } = {}) => {
  const total = summary.total ?? {};
  const totalRows = METRICS.map(
    (name) =>
      `| ${name} | ${formatPct(total[name])} | ${formatHit(total[name])} |`,
  );
  const files = Object.keys(summary)
    .filter((name) => name !== 'total')
    .sort((a, b) => displayPath(a).localeCompare(displayPath(b)));
  const fileRows = files.map((file) => {
    const entry = summary[file] ?? {};
    return `| \`${escapeCell(displayPath(file))}\` | ${METRICS.map((name) =>
      formatPct(entry[name]),
    ).join(' | ')} |`;
  });
  const lines = [
    MARKER,
    '### Chrome amd64 coverage',
    '',
    'Report only. No coverage threshold is enforced. This comment is updated in place on later runs.',
    '',
    '| Metric | Covered | Hit |',
    '| --- | ---: | ---: |',
    ...totalRows,
    '',
  ];
  if (runUrl) lines.push(`Run: ${runUrl}`);
  if (sha) lines.push(`Commit: \`${sha}\``);
  if (runUrl || sha) lines.push('');
  lines.push(
    '<details>',
    '<summary>Per-file coverage</summary>',
    '',
    '| File | Lines | Statements | Functions | Branches |',
    '| --- | ---: | ---: | ---: | ---: |',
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
  const summaryPath = process.env.COVERAGE_SUMMARY ?? '';
  if (!summaryPath || !existsSync(summaryPath)) {
    skip(
      'Coverage summary was not produced; not posting the coverage comment.',
    );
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

  const summary = JSON.parse(readFileSync(summaryPath, 'utf8'));
  const runUrl = process.env.GITHUB_RUN_ID
    ? `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${repository}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : '';
  const body = coverageCommentBody(summary, {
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
