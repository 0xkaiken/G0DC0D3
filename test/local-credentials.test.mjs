import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLocalProviderManager } from '../src/local-providers.mjs';

const input = { model: 'owned-fixture', baseUrl: 'http://127.0.0.1:11434/v1', contextWindow: 4096, apiKey: 'SYNTHETIC_LOCAL_KEY' };
async function fixture(t) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'godmode-local-keys-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const records = new Map();
  const keychain = { read: async id => records.get(id), write: async (id, value) => records.set(id, structuredClone(value)), delete: async id => records.delete(id) };
  const providers = new Map();
  const filename = path.join(dataDir, 'local-providers.json');
  const manager = await createLocalProviderManager({ dataDir, providers, keychain });
  return { dataDir, records, keychain, providers, filename, manager };
}

test('local keys use the existing credential store, restore and delete without plaintext settings', async t => {
  const f = await fixture(t);
  const registered = await f.manager.register(input);
  assert.equal(registered.entry.credentialStorage, 'keychain');
  const raw = await fs.readFile(f.filename, 'utf8');
  assert.doesNotMatch(raw, /SYNTHETIC_LOCAL_KEY|"apiKey"/);
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(f.filename)).mode & 0o777, 0o600);
  }
  const saved = JSON.parse(raw).providers[0];
  assert.match(saved.credentialRef, /^local_[0-9a-f]{32}$/);
  const restored = await createLocalProviderManager({ dataDir: f.dataDir, providers: new Map(), keychain: f.keychain });
  assert.deepEqual(restored.secrets(), [input.apiKey]);
  assert.equal(restored.list().registered[0].reconnectRequired, false);
  await restored.remove(registered.id);
  assert.equal(f.records.size, 0);
  assert.equal(JSON.parse(await fs.readFile(f.filename, 'utf8')).providers.length, 0);
});

test('without a credential store new keys are session-only and missing keys cannot route on restart', async t => {
  const f = await fixture(t);
  const manager = await createLocalProviderManager({ dataDir: f.dataDir, providers: new Map() });
  const registered = await manager.register(input);
  assert.equal(registered.entry.credentialStorage, 'session');
  assert.deepEqual(manager.secrets(), [input.apiKey]);
  assert.doesNotMatch(await fs.readFile(f.filename, 'utf8'), /SYNTHETIC_LOCAL_KEY/);
  const providers = new Map();
  const restored = await createLocalProviderManager({ dataDir: f.dataDir, providers });
  assert.equal(providers.has(registered.id), false);
  assert.equal(restored.list().registered[0].reconnectRequired, true);
  const noKey = await restored.register({ ...input, apiKey: '', model: 'keyless-fixture' });
  assert.equal(noKey.entry.credentialStorage, 'none');
  assert.equal(providers.has(noKey.id), true, 'keyless local servers still restore normally');
});

test('editing a saved endpoint or credential reference cannot retarget its stored key', async t => {
  const f = await fixture(t);
  const registered = await f.manager.register(input);
  const saved = JSON.parse(await fs.readFile(f.filename, 'utf8'));
  saved.providers[0].baseUrl = 'https://different-endpoint.invalid/v1';
  await fs.writeFile(f.filename, JSON.stringify(saved));
  let reads = 0;
  const providers = new Map();
  const restored = await createLocalProviderManager({ dataDir: f.dataDir, providers, keychain: { ...f.keychain, read: async id => { reads++; return f.records.get(id); } } });
  assert.equal(reads, 0);
  assert.equal(providers.has(registered.id), false);
  assert.deepEqual(restored.secrets(), []);
  assert.equal(restored.list().registered[0].reconnectRequired, true);
});

test('legacy local keys migrate only after verified readback; failures preserve recovery', async t => {
  const f = await fixture(t);
  const legacy = JSON.stringify({ version: 1, providers: [input] });
  await fs.writeFile(f.filename, legacy, { mode: 0o600 });
  const failed = await createLocalProviderManager({ dataDir: f.dataDir, providers: new Map(), keychain: { ...f.keychain, read: async () => null } });
  assert.equal(await fs.readFile(f.filename, 'utf8'), legacy);
  assert.equal(failed.list().registered[0].credentialStorage, 'legacy-file');
  assert.deepEqual(failed.secrets(), [input.apiKey]);
  const migrated = await createLocalProviderManager({ dataDir: f.dataDir, providers: new Map(), keychain: f.keychain });
  assert.equal(migrated.list().registered[0].credentialStorage, 'keychain');
  assert.doesNotMatch(await fs.readFile(f.filename, 'utf8'), /SYNTHETIC_LOCAL_KEY/);
});

test('failed key update or settings save retains the previous active provider and credential', async t => {
  const f = await fixture(t);
  const registered = await f.manager.register(input);
  const previous = f.providers.get(registered.id);
  const oldRead = f.keychain.read;
  f.keychain.read = async () => { throw new Error('Store locked'); };
  await assert.rejects(f.manager.register({ ...input, apiKey: 'NEW_SYNTHETIC_KEY' }), /Store locked/);
  assert.equal(f.records.size, 1, 'failed read must not delete the existing record');
  f.keychain.read = oldRead;
  const oldFile = await fs.readFile(f.filename);
  await fs.rm(f.filename); await fs.mkdir(f.filename);
  await assert.rejects(f.manager.register({ ...input, apiKey: 'NEW_SYNTHETIC_KEY' }));
  assert.equal(f.providers.get(registered.id), previous);
  assert.equal(previous.available, true);
  assert.deepEqual(f.manager.secrets(), [input.apiKey]);
  assert.equal([...f.records.values()][0].key, input.apiKey);
  await fs.rmdir(f.filename); await fs.writeFile(f.filename, oldFile);
});

test('concurrent register/remove is serialized and a locked store keeps removal retryable', async t => {
  const f = await fixture(t);
  const registered = await f.manager.register(input);
  await Promise.all([f.manager.register({ ...input, apiKey: 'ROTATED_KEY' }), f.manager.remove(registered.id)]);
  assert.equal(f.providers.size, 0);
  assert.equal(f.records.size, 0);
  await f.manager.register(input);
  f.keychain.delete = async () => { throw new Error('Store locked'); };
  await assert.rejects(f.manager.remove(registered.id), /Store locked/);
  assert.equal(f.providers.get(registered.id).available, true);
  assert.equal(f.manager.list().registered.length, 1);
});
