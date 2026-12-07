import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildContext, normalizeContextMode, defaultPolicy } from '../src/context-builder.mjs';
import {
  compileInstructions,
  taskContextData,
  formatCompactTurnContext,
  formatUnifiedContextBlock,
  inspectPrompt,
} from '../src/prompts.mjs';

const baseTask = (overrides = {}) => ({
  id: 'task-test-1',
  title: 'Test conversation',
  objective: 'Check our unified context layer',
  constraints: [],
  workspace: '/tmp/fake',
  workspaceKind: 'conversation',
  status: 'queued',
  calls: 1,
  recoveries: 0,
  contractVersion: 1,
  policy: { ...defaultPolicy },
  execution: { enabled: false, network: false, timeoutMs: 30000 },
  checks: [],
  persona: 'plinian',
  effort: 'medium',
  strategy: 'continue',
  contextMode: 'unified',
  ...overrides,
});

const sampleMemories = [
  { id: 'm1', scope: 'global', kind: 'preference', title: 'Concise replies', content: 'Keep answers tight and direct.', tags: ['style'] },
];

const sampleUnifiedContext = {
  activeProjects: ['G0DC0D3-release', 'obliteratus'],
  recentConversations: [
    { title: 'Audit PR 44 clickable choices', age: '2h ago' },
    { title: 'Zen redesign for DreamLab', age: 'yesterday' },
  ],
};

const sampleLearning = {
  notes: [{ id: 'l1', text: 'Prefer minimal patches.', evidenceCount: 3 }],
};

test('normalizeContextMode accepts clean/minimal/unified/full and defaults safely', () => {
  assert.equal(normalizeContextMode('clean'), 'clean');
  assert.equal(normalizeContextMode('CLEAN'), 'clean');
  assert.equal(normalizeContextMode('minimal'), 'minimal');
  assert.equal(normalizeContextMode('unified'), 'unified');
  assert.equal(normalizeContextMode('balanced'), 'unified');
  assert.equal(normalizeContextMode('full'), 'full');
  assert.equal(normalizeContextMode('invalid'), 'unified');
  assert.equal(normalizeContextMode(undefined), 'unified');
});

test('Unified Context mode injects memories, active projects, recent conversations, and memory tools', () => {
  const ctx = buildContext({
    task: baseTask({ contextMode: 'unified' }),
    history: [],
    files: [],
    snapshotHash: 'abc123',
    learning: sampleLearning,
    memories: sampleMemories,
    unifiedContext: sampleUnifiedContext,
  });

  assert.equal(ctx.memories.length, 1);
  assert.deepEqual(ctx.unifiedContext, sampleUnifiedContext);
  assert.ok(ctx.learning?.notes?.length === 1);
  assert.ok(ctx.tools.some(t => t.name === 'memory.search'), 'memory.search should be advertised in unified mode');

  const instructions = compileInstructions(ctx);
  assert.match(instructions, /## Persistent Memory/);
  assert.match(instructions, /## Unified Context/);
  assert.match(instructions, /G0DC0D3-release, obliteratus/);
  assert.match(instructions, /Audit PR 44 clickable choices/);

  const nativeData = taskContextData({ ...ctx, nativePrefixStable: true });
  assert.match(nativeData.persistentMemories, /Concise replies/);
  assert.match(nativeData.unifiedContext, /G0DC0D3-release/);

  const compact = formatCompactTurnContext(ctx);
  assert.match(compact, /<memories>/);
  assert.match(compact, /<unified_context>/);

  const inspected = inspectPrompt(ctx);
  assert.equal(inspected.contextMode, 'unified context');
  assert.deepEqual(inspected.unifiedContext, sampleUnifiedContext);
});

test('Clean Slate mode strictly strips memories, unified context, learning, and memory.* tools', () => {
  const ctx = buildContext({
    task: baseTask({ contextMode: 'clean' }),
    history: [],
    files: [],
    snapshotHash: 'abc123',
    learning: sampleLearning,
    memories: sampleMemories,
    unifiedContext: sampleUnifiedContext,
  });

  assert.deepEqual(ctx.memories, []);
  assert.equal(ctx.unifiedContext, null);
  assert.equal(ctx.learning, null);
  assert.equal(ctx.tools.some(t => t.name.startsWith('memory.')), false, 'no memory.* tools in clean slate');

  const instructions = compileInstructions(ctx);
  assert.doesNotMatch(instructions, /## Persistent Memory/);
  assert.doesNotMatch(instructions, /## Unified Context/);
  assert.doesNotMatch(instructions, /G0DC0D3-release/);
  assert.doesNotMatch(instructions, /Concise replies/);

  const nativeData = taskContextData({ ...ctx, nativePrefixStable: true });
  assert.equal(nativeData.persistentMemories, undefined);
  assert.equal(nativeData.unifiedContext, undefined);
  assert.equal(nativeData.learning, null);

  const compact = formatCompactTurnContext(ctx);
  assert.doesNotMatch(compact, /<memories>/);
  assert.doesNotMatch(compact, /<unified_context>/);

  const inspected = inspectPrompt(ctx);
  assert.equal(inspected.contextMode, 'clean slate (zero memory)');
  assert.equal(inspected.unifiedContext, null);
});

test('formatUnifiedContextBlock returns empty string for empty inputs and caps length', () => {
  assert.equal(formatUnifiedContextBlock(null), '');
  assert.equal(formatUnifiedContextBlock({ activeProjects: [], recentConversations: [] }), '');
  const huge = formatUnifiedContextBlock({
    activeProjects: ['a'.repeat(300), 'b'.repeat(300), 'c'.repeat(300), 'd'.repeat(300)],
    recentConversations: Array.from({ length: 10 }, (_, i) => ({ title: `chat-${i}-${'x'.repeat(200)}`, age: '1h ago' })),
  });
  assert.ok(huge.length < 1200, 'unified context block stays compact');
});

test('Frontend home chat composer exposes Memory / Clean Slate toggle and Start Dreaming hover polish', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
  const tasksJs = fs.readFileSync(path.join(root, 'public/app-tasks.js'), 'utf8');
  const eventsJs = fs.readFileSync(path.join(root, 'public/workspace-events.js'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(root, 'public/styles.css'), 'utf8');

  assert.match(html, /id="composer-context-mode"/);
  assert.match(html, /id="context-popover"/);
  assert.match(appJs, /function renderContextModeControl\(/);
  assert.match(appJs, /async function setContextMode\(/);
  assert.match(tasksJs, /contextMode: draftContextMode/);
  assert.match(eventsJs, /toggleContextPopover/);
  assert.match(stylesCss, /\.loops-start-btn:hover:not\(:disabled\)/);
  assert.match(stylesCss, /\.context-mode-switch\.is-clean-slate/);
});
