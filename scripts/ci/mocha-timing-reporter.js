// Spec reporter plus a JSON duration file. Console output and pass/fail stay
// with Mocha's spec reporter. Set MOCHA_TIMING_FILE to write the JSON.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Spec } from 'mocha/lib/reporters/spec.js';

export default class TimingSpec extends Spec {
  constructor(runner, options) {
    super(runner, options);
    const tests = [];
    runner.on('test end', (test) => {
      tests.push({
        title: test.fullTitle(),
        duration: typeof test.duration === 'number' ? test.duration : 0,
        state: test.state || 'unknown',
        file: test.file || '',
      });
    });
    runner.on('end', () => {
      const out = process.env.MOCHA_TIMING_FILE;
      if (!out) return;
      mkdirSync(path.dirname(out), { recursive: true });
      const stats = runner.stats || {};
      writeFileSync(
        out,
        JSON.stringify({
          stats: {
            tests: stats.tests ?? tests.length,
            passes: stats.passes ?? 0,
            failures: stats.failures ?? 0,
            pending: stats.pending ?? 0,
            duration:
              stats.duration ??
              tests.reduce((sum, test) => sum + test.duration, 0),
          },
          tests,
        }),
      );
    });
  }
}
