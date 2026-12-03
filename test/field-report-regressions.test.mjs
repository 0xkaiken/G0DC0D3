import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { decideTurnAction, normalizeProgressState } from '../src/recovery-controller.mjs';
import { validateTool } from '../src/tool-schema.mjs';
import { buildContext } from '../src/context-builder.mjs';
import { Store } from '../src/store.mjs';
import { Broker } from '../src/broker.mjs';
import { validateMessage, messageCharLimit } from '../src/runtime-helpers.mjs';

test('decideTurnAction breaks runaway research/inspection loops with zero file writes', () => {
  const baseTask = { id: 't1', calls: 15, policy: { maxCalls: 300, mode: 'adaptive', maxAttempts: 15 } };

  // Normal <= 13 turn research continues uninterrupted
  const ok13 = decideTurnAction({
    task: baseTask,
    progressState: normalizeProgressState({ noArtifactTurns: 13, noNewObservationTurns: 0, noArtifactCoachCount: 0 }),
    callsSinceSwitch: 5,
    hasEligibleFallback: true,
  });
  assert.equal(ok13.action, 'continue');

  // Turn 14: issues bounded coaching directive
  const coach14 = decideTurnAction({
    task: baseTask,
    progressState: normalizeProgressState({ noArtifactTurns: 14, noNewObservationTurns: 0, noArtifactCoachCount: 0 }),
    callsSinceSwitch: 5,
    hasEligibleFallback: true,
  });
  assert.equal(coach14.action, 'coach');
  assert.equal(coach14.code, 'NO_ARTIFACT_COACH');
  assert.equal(coach14.nextState.noArtifactCoachCount, 1);

  // Turn 24 after coaching: switches model / changes strategy
  const escalate24 = decideTurnAction({
    task: { ...baseTask, calls: 25 },
    progressState: normalizeProgressState({ noArtifactTurns: 24, noNewObservationTurns: 0, noArtifactCoachCount: 1 }),
    callsSinceSwitch: 5,
    hasEligibleFallback: true,
  });
  assert.equal(escalate24.action, 'switch_model');
  assert.equal(escalate24.code, 'NO_PROGRESS');
  assert.equal(escalate24.nextState.noArtifactCoachCount, 2);

  // Turn 32 after escalation: stops cleanly instead of spinning to 160 calls
  const stop32 = decideTurnAction({
    task: { ...baseTask, calls: 33 },
    progressState: normalizeProgressState({ noArtifactTurns: 32, noNewObservationTurns: 0, noArtifactCoachCount: 2 }),
    callsSinceSwitch: 5,
    hasEligibleFallback: true,
  });
  assert.equal(stop32.action, 'stop');
  assert.equal(stop32.code, 'NO_PROGRESS');
  assert.match(stop32.reason, /32 consecutive inspection turns/i);
});

test('browser tool schemas accept viewport on browser.screenshot and waitMs up to 15000', () => {
  assert.doesNotThrow(() => validateTool('browser.screenshot', { fullPage: true, viewport: { width: 1280, height: 800 } }));
  assert.doesNotThrow(() => validateTool('browser.open', { url: 'https://example.com', waitMs: 10000 }));
  assert.doesNotThrow(() => validateTool('browser.act', { action: 'wait', waitMs: 12000 }));
});

test('buildContext excludes abandoned message replies immediately preceding CONTENT_RESTRICTION switch', () => {
  const task = { id: 't-cr', objective: 'Build a landing page', workspaceKind: 'conversation', contractVersion: 1, policy: { maxCalls: 60 } };
  const history = [
    { seq: 1, type: 'model.request', data: { providerId: 'prov-a' } },
    { seq: 2, type: 'model.response', data: { providerId: 'prov-a', response: { type: 'message', text: 'I cannot clone that site, here is partial <html', finish: 'done' } } },
    { seq: 3, type: 'model.switched', data: { from: 'prov-a', to: 'prov-b', reason: 'CONTENT_RESTRICTION' } },
    { seq: 4, type: 'model.request', data: { providerId: 'prov-b' } },
  ];
  const ctx = buildContext({ task, history, files: [], snapshotHash: 'abc', learning: null, memories: [], provider: { id: 'prov-b', capabilities: {} } });
  const leaked = ctx.history.some(ev => ev.type === 'model.response' && String(ev.data?.response?.text || '').includes('partial <html'));
  assert.equal(leaked, false, 'Fallback model should not receive abandoned refused/truncated HTML from prior model');
});

test('Broker repo.read gives actionable hints on API screenshot URLs and .g0dc0d3 paths', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'g0d-field-'));
  const dataDir = path.join(tmp, 'data');
  const ws = path.join(tmp, 'ws');
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(ws, { recursive: true });
  const store = new Store(dataDir);
  const task = store.createTask({
    id: 'task-field-1',
    objective: 'Inspect page',
    workspace: ws,
    workspaceKind: 'project',
    status: 'running',
    epoch: 1,
    providerId: 'mock',
    providers: ['mock'],
    policy: { maxCalls: 50 },
  });
  const broker = new Broker({ store, evaluator: null, memory: null, browser: null });
  await assert.rejects(
    () => broker._runReadOnly(task, task.id, { id: 'c1', name: 'repo.read', args: { path: '/api/tasks/task-field-1/browser/screenshot' } }),
    (err) => err.code === 'INVALID_TOOL' && /@artifacts\/browser-screenshot\.png/i.test(err.message)
  );
  await assert.rejects(
    () => broker._runReadOnly(task, task.id, { id: 'c2', name: 'repo.read', args: { path: '.g0dc0d3/screenshots/shot.png' } }),
    (err) => err.code === 'PATH_DENIED' && /@artifacts\/browser-screenshot\.png/i.test(err.message)
  );
  store.close();
  await fs.rm(tmp, { recursive: true, force: true });
});

test('validateMessage supports long 250k plain messages and 500k attached-file pastes', () => {
  assert.doesNotThrow(() => validateMessage('x'.repeat(60000)));
  assert.doesNotThrow(() => validateMessage('<attached_file name="pasted-1.txt">\n' + 'y'.repeat(300000) + '\n</attached_file>'));
  assert.equal(messageCharLimit('<attached_file name="a.txt">hi</attached_file>', 250000), 500000);
});

test('buildContext sanitizes refusal text from recovery.started, model.switched, and recoverySummary', () => {
  const ctx = buildContext({
    task: {
      id: 't-refusal-meta',
      title: 'T',
      objective: 'Build deliverable.html',
      policy: { maxCalls: 20, maxAttempts: 4 },
      calls: 2,
      recoveries: 1,
      lastIncident: {
        code: 'CONTENT_RESTRICTION',
        kind: 'refusal',
        diagnosis: 'content_restriction',
        message: 'I cannot do that. <html><head><meta garbled',
      },
    },
    history: [
      { seq: 1, type: 'model.request', data: { providerId: 'p1', call: 1 } },
      { seq: 2, type: 'model.response', data: { providerId: 'p1', response: { type: 'message', text: 'I cannot do that. <html><head><meta garbled', finish: 'refusal' } } },
      {
        seq: 3,
        type: 'recovery.started',
        data: {
          diagnosis: 'content_restriction',
          triggerCode: 'CONTENT_RESTRICTION',
          triggerDetail: 'I cannot do that. <html><head><meta garbled',
          incident: { code: 'CONTENT_RESTRICTION', kind: 'refusal', message: 'I cannot do that. <html><head><meta garbled' },
        },
      },
      {
        seq: 4,
        type: 'model.switched',
        data: { from: 'p1', to: 'p2', reason: 'CONTENT_RESTRICTION', reasonDetail: 'I cannot do that. <html><head><meta garbled' },
      },
    ],
    files: [],
    snapshotHash: 'abc',
  });
  const serialized = JSON.stringify({ history: ctx.history, recoverySummary: ctx.task.recoverySummary });
  assert.equal(serialized.includes('<meta garbled'), false, 'Abandoned refusal HTML must not leak via recovery/switch metadata');
});

test('scopedPath allows explicit dist/build/normal paths while blocking protected dirs and traversal with clear message', async () => {
  const { scopedPath } = await import('../src/broker.mjs');
  const tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'g0d-scope-')));
  try {
    await fs.mkdir(path.join(tmp, 'dist'), { recursive: true });
    await fs.writeFile(path.join(tmp, 'dist', 'bundle.js'), 'export const ok = true;\n');
    await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmp, 'src', 'app.js'), 'export const a = 1;\n');
    const resDist = await scopedPath(tmp, 'dist/bundle.js');
    assert.equal(resDist.endsWith(path.join('dist', 'bundle.js')), true);
    const resSlash = await scopedPath(tmp, 'src//./app.js');
    assert.equal(resSlash.endsWith(path.join('src', 'app.js')), true);
    await assert.rejects(() => scopedPath(tmp, '.git/HEAD'), (err) => err.code === 'PATH_DENIED' && err.message.includes('".git"'));
    await assert.rejects(() => scopedPath(tmp, '../outside.txt'), (err) => err.code === 'PATH_DENIED' && err.message.includes('".."'));
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
