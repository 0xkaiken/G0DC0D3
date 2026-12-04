import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createLocalEngineManager, scanLocalGgufModels } from '../src/local-engine.mjs';
import { createApp } from '../src/server.mjs';

test('local-engine: scanLocalGgufModels finds LM Studio & G0DM0D3 GGUFs and skips mmproj & secondary shards', async () => {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'g0d-gguf-scan-'));
  const homeDir = path.join(root, 'home');
  const dataDir = path.join(root, 'data');
  try {
    const lmDir = path.join(homeDir, '.lmstudio', 'models', 'bartowski', 'Qwen3-32B');
    const ownDir = path.join(dataDir, 'models');
    await fs.mkdir(lmDir, { recursive: true });
    await fs.mkdir(ownDir, { recursive: true });

    await fs.writeFile(path.join(lmDir, 'Qwen3-32B-Q4_K_M.gguf'), Buffer.alloc(1024));
    await fs.writeFile(path.join(lmDir, 'mmproj-model-f16.gguf'), Buffer.alloc(1024));
    await fs.writeFile(path.join(lmDir, 'model-00002-of-00002.gguf'), Buffer.alloc(1024));
    await fs.writeFile(path.join(ownDir, 'DeepSeek-R1-8B.gguf'), Buffer.alloc(1024));

    const found = await scanLocalGgufModels({ dataDir, homeDir, minBytes: 512 });
    assert.equal(found.length, 2);
    const names = found.map(m => m.fileName).sort();
    assert.deepEqual(names, ['DeepSeek-R1-8B.gguf', 'Qwen3-32B-Q4_K_M.gguf']);
    assert.equal(found.find(m => m.fileName === 'Qwen3-32B-Q4_K_M.gguf')?.source, 'lmstudio');
    assert.equal(found.find(m => m.fileName === 'DeepSeek-R1-8B.gguf')?.source, 'g0dm0d3');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('local-engine: enforces model root confinement, Local-Only install guard, and HTTP CSRF', async () => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'g0d-engine-api-'));
  const mgr = createLocalEngineManager({
    dataDir: dir,
    homeDir: dir,
    getPrivacy: () => ({ localOnly: true }),
  });
  await assert.rejects(
    () => mgr.start({ modelPath: '/etc/passwd' }),
    err => err.code === 'MODEL_PATH_DENIED' && err.status === 403
  );
  // Symlink inside dataDir/models pointing outside allowed roots must also be denied
  const outsideFile = path.join(tmpdir(), `g0d-outside-${Date.now()}.gguf`);
  const modelsDir = path.join(dir, 'models');
  await fs.mkdir(modelsDir, { recursive: true });
  await fs.writeFile(outsideFile, Buffer.alloc(64));
  const evilLink = path.join(modelsDir, 'escape.gguf');
  await fs.symlink(outsideFile, evilLink);
  try {
    await assert.rejects(
      () => mgr.start({ modelPath: evilLink }),
      err => err.code === 'MODEL_PATH_DENIED' && err.status === 403
    );
  } finally {
    await fs.rm(outsideFile, { force: true }).catch(() => {});
  }
  await assert.rejects(
    () => mgr.installEngine(),
    err => err.code === 'PRIVACY_LOCAL_ONLY' && err.status === 403
  );

  const app = await createApp({ dataDir: dir, auth: false });
  const baseUrl = await app.listen(0);
  try {
    const statusRes = await fetch(`${baseUrl}/api/local-engine/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(typeof statusJson.binaryInstalled, 'boolean');
    assert.ok(Array.isArray(statusJson.ggufModels));

    const csrfRes = await fetch(`${baseUrl}/api/local-engine/start`, {
      method: 'POST',
      body: JSON.stringify({ modelPath: '/etc/passwd' }),
    });
    assert.equal(csrfRes.status, 403);
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
