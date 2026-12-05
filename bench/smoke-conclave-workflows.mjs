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
  await waitFor(`document.querySelectorAll('[data-workflow-model]').length === 4`);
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
  if (process.env.CONCLAVE_SCREENSHOT_DIR) {
    await session.captureScreenshot();
    await fs.writeFile(path.join(process.env.CONCLAVE_SCREENSHOT_DIR, 'conclave-workflow-mobile.png'), pool.getLatestScreenshot(sid).buffer);
  }
  await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await pool.act(sid, { action: 'click', selector: '#conclave-launch-btn', waitMs: 100 });
  await waitFor(`G0DApp.getState().tasks.some(t => t.title?.includes('Draft & review'))`);
  const taskId = app.runtime.store.listTaskSummaries().find(t => t.title.includes('Draft & review')).id;
  await app.runtime.runs.get(taskId)?.promise;
  assert.equal(app.runtime.getTask(taskId).conclaveState.workflowId, 'draft-review');
  assert.equal(app.runtime.getTask(taskId).status, 'completed');
  assert.deepEqual(await ev(`workflowErrors`), []);
  console.log('PASS: guided launch, all role models, keyboard + pointer arrangement, fixed payload, custom mode, 390px layout, backend completion, zero CSP/rejection errors.');
} finally {
  await pool.closeAll();
  await app.close();
  await fs.rm(dir, { recursive: true, force: true });
}
