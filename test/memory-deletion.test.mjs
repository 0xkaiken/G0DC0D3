import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { Store } from '../src/store.mjs';
import { MemoryStore } from '../src/memory.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'godmode-memory-delete-'));
  let store = new Store(dir);
  let memory = new MemoryStore(store);
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const marker = 'zebracanaryxyqv1234';
  let id;
  for (let i = 0; i < 30; i++) {
    const unique = createHash('sha256').update(String(i)).digest('hex');
    const row = memory.saveMemory({ title: unique.slice(0, 16), content: i === 0 ? marker : unique });
    if (i === 0) id = row.memory.id;
  }
  // Force an older merged index segment: tiny freshly inserted rows alone do
  // not reproduce FTS5's retained delete-key entries.
  store.db.exec("INSERT INTO memories_fts(memories_fts) VALUES('optimize'); PRAGMA wal_checkpoint(TRUNCATE)");
  return {
    dir, marker, id, get store() { return store; }, get memory() { return memory; },
    restart() { store.close(); store = new Store(dir); memory = new MemoryStore(store); },
    retained() { return ['state.sqlite', 'state.sqlite-wal', 'memory.md'].filter(name => existsSync(join(dir, name)) && readFileSync(join(dir, name)).includes(Buffer.from(marker))); },
  };
}

test('deleting a memory removes old FTS terms and current database/journal bytes', t => {
  const f = fixture(t);
  assert.ok(f.retained().length);
  f.memory.deleteMemory(f.id);
  assert.deepEqual(f.retained(), []);
  assert.equal(f.memory.listMemories({ limit: 100 }).memories.length, 29);
  f.restart();
  assert.equal(f.memory.searchMemories({ query: f.marker }).memories.length, 0);
  assert.deepEqual(f.retained(), []);
});

test('editing a memory removes superseded words without deleting unrelated memories', t => {
  const f = fixture(t);
  f.memory.updateMemory(f.id, { content: 'Replacement synthetic fact.' });
  assert.deepEqual(f.retained(), []);
  assert.equal(f.memory.listMemories({ limit: 100 }).memories.length, 30);
  assert.match(f.memory.searchMemories({ query: 'Replacement' }).memories[0].content, /Replacement/);
});

test('legacy FTS indexes are rebuilt once to remove old deletion remnants', t => {
  const f = fixture(t);
  f.store.db.exec("INSERT INTO memories_fts(memories_fts, rank) VALUES('secure-delete', 0)");
  f.store._stmt('DELETE FROM memories WHERE id = ?').run(f.id);
  f.store._stmt('DELETE FROM memories_fts WHERE id = ?').run(f.id);
  f.memory.syncMarkdown();
  f.store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  assert.ok(f.retained().includes('state.sqlite'), 'fixture contains the historical FTS remnant');
  f.restart();
  assert.deepEqual(f.retained(), []);
  assert.equal(f.memory.listMemories({ limit: 100 }).memories.length, 29);
});

test('hard forget and bulk delete share complete memory deletion semantics', t => {
  for (const action of ['forget', 'bulk']) {
    const f = fixture(t);
    f.memory.updateMemory(f.id, { pinned: true });
    const result = action === 'forget'
      ? f.memory.forgetMemories({ query: f.marker, hard: true })
      : f.memory.bulkAction([f.id], 'delete');
    assert.equal(result.forgottenCount ?? result.affected, 1);
    assert.deepEqual(f.retained(), []);
    assert.ok(!f.memory.getControlPolicy().pinnedIds.includes(f.id));
  }
});

test('an FTS deletion failure rolls back the memory and control policy', t => {
  const f = fixture(t);
  f.memory.updateMemory(f.id, { pinned: true });
  f.store.db.exec('DROP TABLE memories_fts');
  assert.throws(() => f.memory.deleteMemory(f.id), /memories_fts/);
  assert.equal(f.memory.listMemories({ limit: 100 }).memories.length, 30);
  assert.ok(f.memory.getControlPolicy().pinnedIds.includes(f.id));
});
