// Append this leg's c8 totals to the GitHub job summary. Missing input is not
// a failure: the comment job reports legs that did not produce a report.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const summaryPath = process.env.GITHUB_STEP_SUMMARY;
const report = `${process.env.RUNNER_TEMP}/coverage/coverage-summary.json`;
if (!summaryPath) process.exit(0);
if (!existsSync(report)) {
  appendFileSync(summaryPath, 'Coverage report was not produced.\n');
  process.exit(0);
}
const { total = {} } = JSON.parse(readFileSync(report, 'utf8'));
const row = (name) => {
  const metric = total[name];
  if (!metric || metric.pct == null || metric.pct === 'Unknown') {
    return `| ${name} | n/a | n/a |`;
  }
  return `| ${name} | ${metric.pct}% | ${metric.covered}/${metric.total} |`;
};
appendFileSync(
  summaryPath,
  [
    '### Coverage (this leg)',
    '',
    'Report only. No coverage threshold is enforced.',
    '',
    '| Metric | Covered | Hit |',
    '| --- | ---: | ---: |',
    row('lines'),
    row('statements'),
    row('functions'),
    row('branches'),
    '',
  ].join('\n'),
);
