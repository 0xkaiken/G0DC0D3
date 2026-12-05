// Loopback-only browser smoke: no paid model calls or user data.
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createApp } from '../src/server.mjs';
import { BrowserPool } from '../src/browser-env.mjs';

const dir = await fs.mkdtemp(path.join(tmpdir(), 'g0d-workflow-ui-'));
const models = [['neon', 'Neon'], ['astra', 'Astra']].map(([id, label]) => ({
  id: `local:${id}`, label, model: id, kind: 'http', tier: 'frontier', available: true,
  baseUrl: 'http://127.0.0.1:11434/v1',
  async turn() { return { type: 'message', text: 'Fixture draft or review. Checks NOT RUN.', finish: 'done' }; },
  async draft() { return { type: 'message', text: 'Fixture final brief. Checks NOT RUN.', finish: 'done' }; },
  close() {},
}));
const app = await createApp({ dataDir: dir, auth: false, providers: new Map(models.map(p => [p.id, p])), cliDiscovery: { probes: [] }, startScheduler: false });
const pool = new BrowserPool();
const sid = 'workflow-smoke';
const ev = async expression => JSON.parse((await pool.evaluate(sid, { expression: `(async () => JSON.stringify(await (${expression})))()` })).result);
const waitFor = async expression => {
  for (let i = 0; i < 80; i++) {
    if (await ev(expression)) return;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error(`Timed out: ${expression}`);
};
try {
  const root = await app.listen(0);
  await pool.open(sid, { url: root, viewport: { width: 1440, height: 1100 }, waitMs: 700 }, { privacy: { localOnly: false } });
  await ev(`(() => {
    window.workflowErrors = [];
    addEventListener('unhandledrejection', e => workflowErrors.push(String(e.reason)));
    document.addEventListener('securitypolicyviolation', e => workflowErrors.push(e.violatedDirective));
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    G0DConclave.open({ lens: 'stage', launchpad: true });
    document.querySelector('#conclave-expand').click();
    return true;
  })()`);
  await waitFor(`document.querySelectorAll('[data-workflow-model]').length === 2`);
  assert.equal(await ev(`G0DConclaveWorkflows.getInput().workflowId`), 'pair-review');
  // The catalog drives every shape; switching preserves each shape's own choices.
  for (const [id, count] of [['pair-review', 2], ['independent-audit', 4], ['draft-review', 4]]) {
    await ev(`(() => { document.querySelector('[data-workflow-preset="${id}"]').click(); return true; })()`);
    assert.equal(await ev(`document.querySelectorAll('[data-workflow-model]').length`), count);
    assert.equal(await ev(`document.querySelectorAll('.cwf-badge').length`), 4);
    assert.match(await ev(`document.querySelector('.cwf-capabilities').textContent`), /No test execution/);
  }
  assert.equal(await ev(`document.querySelector('.conclave-standby-bar').classList.contains('clp-guided')`), true);
  await ev(`(() => {
    const set = (slot, model) => { const s = document.querySelector('[data-workflow-model="' + slot + '"]'); s.value = model; s.dispatchEvent(new Event('change', { bubbles: true })); };
    set('drafter', 'local:neon'); set('reviewer', 'local:astra'); set('test-planner', 'local:astra'); set('finalizer', 'local:neon');
    document.querySelector('#conclave-mission-input').value = 'Design a reliable local model setup flow, then review the proposal and plan smoke checks.';
    window.workflowBefore = G0DConclaveWorkflows.getInput();
    document.querySelector('[data-workflow-move="drafter"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    return true;
  })()`);
  assert.equal(await ev(`document.querySelector('[data-workflow-slot="drafter"]').closest('[data-workflow-position]').dataset.workflowPosition`), '0');
  assert.deepEqual(await ev(`G0DConclaveWorkflows.getInput()`), await ev(`workflowBefore`), 'Layout must not change role assignments or the execution payload');
  await ev(`(() => { document.querySelector('[data-workflow-preset="independent-audit"]').click(); return true; })()`);
  assert.deepEqual(await ev(`G0DConclaveWorkflows.getInput().workflowAssignments`), {}, 'Assignments must not bleed into another preset');
  await ev(`(() => { document.querySelector('[data-workflow-preset="draft-review"]').click(); return true; })()`);
  assert.deepEqual(await ev(`G0DConclaveWorkflows.getInput()`), await ev(`workflowBefore`));
  // Real pointer input, including capture and drop, moves the draft card back to its initial cell.
  const points = await ev(`(() => {
    const a = document.querySelector('[data-workflow-move="drafter"]').getBoundingClientRect();
    const b = document.querySelector('[data-workflow-position="3"]').getBoundingClientRect();
    return { x: a.x + a.width / 2, y: a.y + a.height / 2, tx: b.x + b.width / 2, ty: b.y + b.height / 2 };
  })()`);
  const session = pool.sessions.get(sid);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: points.x, y: points.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: points.tx, y: points.ty, button: 'left', buttons: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: points.tx, y: points.ty, button: 'left', clickCount: 1 });
  assert.equal(await ev(`document.querySelector('[data-workflow-slot="drafter"]').closest('[data-workflow-position]').dataset.workflowPosition`), '3');
  assert.deepEqual(await ev(`G0DConclaveWorkflows.getInput()`), await ev(`workflowBefore`));
  if (process.env.CONCLAVE_SCREENSHOT_DIR) {
    await fs.mkdir(process.env.CONCLAVE_SCREENSHOT_DIR, { recursive: true });
    await pool.screenshot(sid, {});
    await fs.writeFile(path.join(process.env.CONCLAVE_SCREENSHOT_DIR, 'conclave-workflow-desktop.png'), pool.getLatestScreenshot(sid).buffer);
  }
  await ev(`(() => { document.querySelector('[data-workflow-mode="custom"]').click(); return true; })()`);
  assert.equal(await ev(`G0DConclaveWorkflows.getInput()`), null);
  assert.equal(await ev(`getComputedStyle(document.querySelector('.clp-custom-modes')).display !== 'none'`), true);
  await ev(`(() => { document.querySelector('[data-workflow-mode="guided"]').click(); return true; })()`);
  assert.deepEqual(await ev(`G0DConclaveWorkflows.getInput()`), await ev(`workflowBefore`));
  await session.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await ev(`new Promise(resolve => requestAnimationFrame(() => resolve(true)))`);
  assert.equal(await ev(`(() => { const e = document.querySelector('#conclave-workflow-picker'); return e.scrollWidth <= e.clientWidth + 1; })()`), true, 'Workflow must fit a narrow viewport');
  assert.equal(await ev(`getComputedStyle(document.querySelector('.cwf-handle')).display`), 'none');
  for (const id of ['pair-review', 'independent-audit', 'draft-review']) {
    await ev(`(() => { document.querySelector('[data-workflow-preset="${id}"]').click(); return true; })()`);
    assert.equal(await ev(`(() => { const e = document.querySelector('#conclave-workflow-picker'); return e.scrollWidth <= e.clientWidth + 1; })()`), true, `${id} must fit at 390px`);
    assert.equal(await ev(`(() => { const cards = [...document.querySelectorAll('[data-workflow-slot]')]; return cards.every(c => c.getBoundingClientRect().height > 0); })()`), true);
  }
  if (process.env.CONCLAVE_SCREENSHOT_DIR) {
    await session.captureScreenshot();
    await fs.writeFile(path.join(process.env.CONCLAVE_SCREENSHOT_DIR, 'conclave-workflow-mobile.png'), pool.getLatestScreenshot(sid).buffer);
  }
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await pool.act(sid, { action: 'click', selector: '#conclave-launch-btn', waitMs: 100 });
  await waitFor(`G0DApp.getState().tasks.some(t => t.title?.includes('Draft & Review'))`);
  const taskId = app.runtime.store.listTaskSummaries().find(t => t.title.includes('Draft & Review')).id;
  await app.runtime.runs.get(taskId)?.promise;
  assert.equal(app.runtime.getTask(taskId).conclaveState.workflowId, 'draft-review');
  assert.equal(app.runtime.getTask(taskId).status, 'completed');
  for (const [id, name] of [['pair-review', 'Pair Review'], ['independent-audit', 'Independent Audit']]) {
    await waitFor(`(() => { const t = G0DApp.getSelectedData()?.task; return t?.status === 'completed' && !t.draining && !t.crewBusy; })()`);
    await ev(`(() => { G0DConclave.open({ lens: 'stage', launchpad: true }); return true; })()`);
    await waitFor(`document.querySelector('#conclave-new-mission-btn')?.classList.contains('hidden') === false`);
    await pool.act(sid, { action: 'click', selector: '#conclave-new-mission-btn', waitMs: 50 });
    await waitFor(`getComputedStyle(document.querySelector('.conclave-standby-bar')).display !== 'none'`);
    await waitFor(`document.querySelector('[data-workflow-preset="${id}"]') !== null`);
    await waitFor(`document.querySelector('#conclave-launch-btn')?.disabled === false`);
    await ev(`(() => {
      document.querySelector('[data-workflow-preset="${id}"]').click();
      document.querySelector('#conclave-mission-input').value = 'SMOKE_${id}: Review a local setup proposal and identify missing checks.';
      document.querySelector('#conclave-launch-btn').click(); return true;
    })()`);
    // Launch may attach to the selected chat. Identify the actual durable run.
    let launched;
    for (let attempt = 0; attempt < 80; attempt++) {
      launched = app.runtime.store.listTaskSummaries().map(t => app.runtime.getTask(t.id)).find(t => t.conclaveState?.workflowId === id);
      if (launched) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(launched, `${name} launches from the UI: ${JSON.stringify(await ev(`({ input: G0DConclaveWorkflows.getInput(), errors: workflowErrors, toasts: [...document.querySelectorAll('[role="status"], .toast')].map(e => e.textContent), selected: G0DApp.getState().selectedId, tasks: G0DApp.getState().tasks.map(t => ({id:t.id, status:t.status, title:t.title})) })`))}`);
    await app.runtime.runs.get(launched.id)?.promise;
    assert.equal(app.runtime.getTask(launched.id).status, 'completed');
  }
  assert.deepEqual(await ev(`workflowErrors`), []);
  console.log('PASS: all three presets launch, isolated assignments, capability badges, keyboard + pointer arrangement, fixed payload, custom mode, 390px layouts, backend completion, zero CSP/rejection errors.');
} finally {
  await pool.closeAll();
  await app.close();
  await fs.rm(dir, { recursive: true, force: true });
}
