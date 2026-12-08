import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { MemoryStore } from '../src/memory.mjs';
import { Broker } from '../src/broker.mjs';

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'g0d-memory-boundaries-'));
  const workspace = path.join(root, 'project');
  await mkdir(workspace);
  const store = new Store(path.join(root, 'state'));
  const memory = new MemoryStore(store);
  const broker = new Broker({ store, memory, browser: { closeAll: async () => {} }, daemons: { closeAll: async () => {} } });
  const task = store.createTask({ id: randomUUID(), title: 'Memory boundary check',
    objective: 'Review the widget conventions', workspace, status: 'running', epoch: 1 });
  t.after(async () => {
    await broker.close();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  const call = (name, args = {}) => broker.execute(task.id, { id: randomUUID(), name, args }, { epoch: task.epoch });
  return { root, workspace, store, memory, broker, task, call };
}

test('muted memories stay visible to the owner but never reach agent search, including fallback search', async t => {
  const { memory, store, call } = await fixture(t);
  const hidden = memory.saveMemory({ title: 'Private widget convention', content: 'Widget account marker: hidden-canary', kind: 'convention' }).memory;
  const visible = memory.saveMemory({ title: 'Public widget convention', content: 'Widget layout uses eight columns.', kind: 'fact' }).memory;
  memory.updateMemory(hidden.id, { muted: true });
  assert.ok(memory.searchMemories({ query: 'hidden-canary' }).memories.some(m => m.id === hidden.id), 'owner can inspect muted data');
  for (const hasFts of [true, false]) {
    store.hasMemoryFts = hasFts;
    for (const query of ['', 'widget', 'hidden-canary']) {
      const result = await call('memory.search', { query });
      assert.equal(result.ok, true);
      assert.ok(!result.memories.some(m => m.id === hidden.id), `muted data leaked through ${hasFts ? 'FTS' : 'fallback'} query ${query}`);
      if (!query) assert.ok(result.memories.some(m => m.id === visible.id));
    }
  }
});

test('agent deletion cannot cross project scope even with a known memory ID', async t => {
  const { memory, workspace, call } = await fixture(t);
  const foreign = memory.saveMemory({ title: 'Other project', content: 'Separate project decision.', scope: `project:${workspace}-other` }).memory;
  const local = memory.saveMemory({ title: 'This project', content: 'Current project decision.', scope: `project:${workspace}` }).memory;
  const global = memory.saveMemory({ title: 'Global preference', content: 'Prefer short replies.' }).memory;
  const rejected = await call('memory.delete', { id: foreign.id });
  assert.equal(rejected.deleted, false);
  assert.ok(memory.listMemories({ scope: foreign.scope }).memories.some(m => m.id === foreign.id));
  assert.equal((await call('memory.delete', { id: local.id })).deleted, true);
  assert.equal((await call('memory.delete', { id: global.id })).deleted, true);
  assert.equal(memory.deleteMemory(foreign.id).deleted, true, 'owner management retains access to every scope');
});

test('project pins survive more than 200 unrelated global memories', async t => {
  const { memory, store, workspace, task } = await fixture(t);
  const pin = memory.saveMemory({ title: 'Pinned project convention', content: 'Always preserve the serialization boundary.', scope: `project:${workspace}`, kind: 'convention' }).memory;
  const now = new Date().toISOString();
  store.transaction(() => {
    const insert = store._stmt('INSERT INTO memories(id, scope, title, content, tags, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?)');
    for (let i = 0; i < 240; i++) insert.run(randomUUID(), 'global', `Global entry ${i}`, `Unrelated historic note ${i}`, '[]', now, now);
  });
  memory.updateMemory(pin.id, { pinned: true });
  memory.saveMemory({ title: 'Widget layout', content: 'Widget columns form a grid.', scope: `project:${workspace}`, kind: 'fact' });
  const picked = memory.relevantForTask({ ...task, title: 'Widget arrangement', objective: 'Widget layout' }, { limit: 1 });
  assert.equal(picked[0]?.id, pin.id, 'a pinned project entry is fetched directly, independent of owner list pagination');
});

test('muted entries do not crowd active retrieval out of its candidate budget', async t => {
  const { memory, store, task } = await fixture(t);
  const visible = memory.saveMemory({ title: 'Visible preference', content: 'Keep replies concise.', kind: 'preference', importance: 0.1 }).memory;
  const ids = [];
  const now = new Date().toISOString();
  store.transaction(() => {
    const insert = store._stmt('INSERT INTO memories(id, scope, title, content, tags, kind, importance, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (let i = 0; i < 80; i++) {
      const id = randomUUID(); ids.push(id);
      insert.run(id, 'global', `Muted preference ${i}`, `Widget preference ${i}`, '[]', 'preference', 1, now, now);
    }
  });
  memory.updateControlPolicy({ mutedIds: ids });
  assert.ok(memory.relevantForTask(task, { limit: 3 }).some(m => m.id === visible.id));
});

test('memory project scope treats symlink aliases consistently across save, search and automatic recall', async t => {
  const { memory, workspace, root, task } = await fixture(t);
  const alias = path.join(root, 'alias');
  await symlink(workspace, alias);
  const saved = memory.saveMemory({ title: 'Widget alias convention', content: 'Preserve widget event ordering.', scope: `project:${alias}`, kind: 'convention' }).memory;
  assert.ok(memory.searchMemories({ query: 'widget', scope: `project:${workspace}`, includeGlobal: false }).memories.some(m => m.id === saved.id));
  assert.ok(memory.relevantForTask(task).some(m => m.id === saved.id));
  assert.ok(memory.relevantForTask({ ...task, sourcePath: alias }).some(m => m.id === saved.id));
});
