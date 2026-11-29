import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { Runtime } from '../src/runtime.mjs';
import { evaluateTask } from '../src/evaluator.mjs';

test('v0.3.4 sequential reads of different line ranges in a large file never trip stall_read_loop or force-compact', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'g0d-v034-data-'));
  const wsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'g0d-v034-ws-'));
  const bigLines = Array.from({ length: 1800 }, (_, i) => `// line ${i + 1}: const v${i + 1} = ${i + 1};`).join('\n');
  await fs.writeFile(path.join(wsDir, 'index.html'), bigLines, 'utf8');

  let step = 0;
  const sequentialReaderProvider = {
    id: 'seq-reader',
    label: 'Sequential Reader',
    model: 'seq-reader',
    kind: 'live',
    tier: 'standard',
    available: true,
    async turn() {
      step++;
      if (step <= 9) {
        const startLine = (step - 1) * 200 + 1;
        const endLine = startLine + 199;
        return {
          type: 'tool',
          calls: [{ id: `r_${step}`, name: 'repo.read', args: { path: 'index.html', startLine, endLine } }],
        };
      }
      return {
        type: 'message',
        text: 'Read all 1,800 lines of index.html cleanly with zero false stall or compaction!',
        finish: 'done',
      };
    },
  };

  const runtime = new Runtime({
    dataDir,
    providers: new Map([['seq-reader', sequentialReaderProvider]]),
    evaluator: evaluateTask,
    startScheduler: false,
  });
  try {
    const task = await runtime.createTask({
      title: 'Large file sequential read',
      objective: 'Inspect index.html thoroughly and summarize it.',
      workspace: wsDir,
      workspaceKind: 'conversation',
      providers: ['seq-reader'],
      acceptance: { mode: 'owner' },
    });
    const done = await runtime.run(task.id);
    const events = runtime.store.getEvents(task.id);
    const compactedEvents = events.filter(e => e.type === 'task.compacted');
    assert.ok(['completed', 'waiting_input'].includes(done.status), `Expected completed/waiting_input, got ${done.status}`);
    assert.notEqual(done.blocker?.code, 'NO_PROGRESS', 'Must not set a NO_PROGRESS blocker on sequential slice reads');
    assert.equal(compactedEvents.length, 0, 'Must never force-compact on sequential reads of distinct line ranges');
    assert.equal(step, 10);
  } finally {
    await runtime.close();
    await fs.rm(dataDir, { recursive: true, force: true });
    await fs.rm(wsDir, { recursive: true, force: true });
  }
});

test('v0.3.4 broker repo.read default window handles 32 KiB offset reads and 750-line slices + calm UX contracts', async () => {
  const brokerSrc = await fs.readFile(new URL('../src/broker.mjs', import.meta.url), 'utf8');
  const appSrc = await fs.readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.ok(brokerSrc.includes('startLine + 749'), 'lineMode window should allow up to 750 lines per read');
  assert.ok(brokerSrc.includes('limit = call.args.limit || 32768'), 'offset mode default should be 32 KiB');
  assert.ok(!appSrc.includes('class="compact-summary-card"'), 'Main chat prose must not splash Compacted cards');
  assert.ok(appSrc.includes("Thinking… (click to inspect)"), 'Live thinking ticker should stay calm by default');
});
