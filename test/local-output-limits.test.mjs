import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalProviderManager } from '../src/local-providers.mjs';
const input = { model: 'Qwen4-8B-fixture', baseUrl: 'http://127.0.0.1:8080/v1', stack: 'mlx', contextWindow: 32768 };
async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'godmode-local-limits-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const providers = new Map();
  const manager = await createLocalProviderManager({ dataDir, providers });
  return { dataDir, providers, manager };
}
test('local registration honors and persists initial and maximum output limits', async t => {
  const f = await fixture(t);
  const row = await f.manager.register({ ...input, maxOutputTokens: 2048, maxOutputTokensCeiling: 4096 });
  const provider = f.providers.get(row.id);
  assert.equal(provider.maxOutputTokens, 2048);
  assert.equal(provider.maxOutputTokensCeiling, 4096);
  assert.equal(row.entry.maxOutputTokensCeiling, 4096);
  const saved = JSON.parse(await readFile(join(f.dataDir, 'local-providers.json'), 'utf8')).providers[0];
  assert.equal(saved.maxOutputTokensCeiling, 4096);
  const restoredProviders = new Map();
  await createLocalProviderManager({ dataDir: f.dataDir, providers: restoredProviders });
  assert.equal(restoredProviders.get(row.id).maxOutputTokens, 2048);
  assert.equal(restoredProviders.get(row.id).maxOutputTokensCeiling, 4096);
  await f.manager.register({ ...input, label: 'Renamed model' });
  assert.equal(f.providers.get(row.id).maxOutputTokensCeiling, 4096, 'renaming/reconnecting cannot reset the limit');
  assert.equal(f.providers.get(row.id).maxOutputTokens, 2048);
});
test('local defaults and public limits match the constructed provider', async t => {
  const f = await fixture(t);
  const row = await f.manager.register(input);
  assert.equal(f.providers.get(row.id).maxOutputTokens, row.entry.maxOutputTokens);
  assert.equal(f.providers.get(row.id).maxOutputTokensCeiling, row.entry.maxOutputTokensCeiling);
});
test('invalid explicit local limits are rejected without replacing the connection', async t => {
  const f = await fixture(t);
  const row = await f.manager.register({ ...input, maxOutputTokens: 1024, maxOutputTokensCeiling: 2048 });
  for (const limits of [{ maxOutputTokens: 0 }, { maxOutputTokensCeiling: 1000000 }, { maxOutputTokens: 4096, maxOutputTokensCeiling: 2048 }]) {
    await assert.rejects(f.manager.register({ ...input, ...limits }), /output|ceiling/i);
    assert.equal(f.providers.get(row.id).maxOutputTokensCeiling, 2048);
  }
  await f.manager.register({ ...input, maxOutputTokensCeiling: 512 });
  assert.equal(f.providers.get(row.id).maxOutputTokens, 512);
  assert.equal(f.providers.get(row.id).maxOutputTokensCeiling, 512);
});
