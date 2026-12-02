import test from 'node:test';
import assert from 'node:assert/strict';
import { runLongFormEval } from '../bench/long-form-eval.mjs';

test('Long-form evaluation release gate passes all scenarios under bounded budgets', async () => {
  const report = await runLongFormEval();
  for (const r of report.results) {
    assert.equal(r.passed, true, `Long-form eval case "${r.id}" failed: ${r.detail}`);
  }
  assert.equal(report.failed, 0);
  assert.equal(report.passed, 4);
});
