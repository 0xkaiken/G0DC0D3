import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { normalizePolicy, effectiveTurnTimeoutMs } from '../src/context-builder.mjs';
for (const tier of ['local', 'standard']) for (const effort of ['fast', 'medium', 'high', 'max']) {
  test(`explicit request timeout is not enlarged for ${tier} ${effort}`, () => {
    const policy = normalizePolicy({ requestTimeoutMs: 30000 });
    assert.equal(effectiveTurnTimeoutMs({ effort, policy }, { tier }), 30000);
    assert.equal(policy.explicitRequestTimeout, true);
    assert.equal(normalizePolicy({ mode: 'ask' }, policy).explicitRequestTimeout, true);
  });
}
test('automatic default patience remains available without an owner timeout', () => {
  const policy = normalizePolicy();
  assert.equal(policy.explicitRequestTimeout, false);
  assert.equal(effectiveTurnTimeoutMs({ effort: 'medium', policy }, { tier: 'local' }), 900000);
  const adaptive = normalizePolicy({ requestTimeoutMs: 300000, explicitRequestTimeout: false });
  assert.equal(effectiveTurnTimeoutMs({ effort: 'high', policy: adaptive }, { tier: 'standard' }), 360000);
});
test('legacy saved timeouts without an intent marker remain upper bounds', () => {
  const legacy = { requestTimeoutMs: 30000 };
  assert.equal(effectiveTurnTimeoutMs({ effort: 'max', policy: legacy }, { tier: 'local' }), 30000);
  const updated = normalizePolicy({ mode: 'ask' }, legacy);
  assert.equal(updated.explicitRequestTimeout, true);
});
test('the UI distinguishes untouched defaults from an edited request limit', async () => {
  let saved = {};
  const source = await readFile(new URL('../public/recovery.js', import.meta.url), 'utf8');
  const ui = vm.runInNewContext(source + '\nRecoveryUI', { localStorage: { getItem: () => JSON.stringify(saved) } });
  assert.equal(ui.policy(null).explicitRequestTimeout, false);
  saved = { policy: ui.updatedPolicy({ requestTimeoutMs: 30000 }) };
  assert.equal(ui.policy(null).explicitRequestTimeout, true);
  assert.equal(effectiveTurnTimeoutMs({ effort: 'high', policy: normalizePolicy(ui.policy(null)) }, { tier: 'local' }), 30000);
  saved = { policy: { requestTimeoutMs: 45000 } };
  assert.equal(ui.policy(null).explicitRequestTimeout, true, 'legacy saved custom limits are not silently treated as automatic');
});

test('invalid timeout intent is rejected instead of silently enabling automatic extension', () => {
  assert.throws(() => normalizePolicy({ explicitRequestTimeout: 'false' }), /must be a boolean/);
});
