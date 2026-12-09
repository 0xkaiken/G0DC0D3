import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.mjs';
import { BrowserPool } from '../src/browser-env.mjs';
import { waitFor } from './helpers/wait-for.mjs';

test('first-run local setup, separate recall control and storage disclosure work in the browser without granting execution', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'g0d-sovereignty-ui-'));
  const app = await createApp({ dataDir: dir, providers: new Map(), auth: false, startScheduler: false });
  const pool = new BrowserPool(), id = 'owner-controls-ui';
  t.after(async () => { await pool.closeAll(); await app.close(); rmSync(dir, { recursive: true, force: true }); });
  const permissions = app.runtime.getGlobalPermissions();
  const root = await app.listen(0);
  const evaluate = async expression => JSON.parse((await pool.evaluate(id, { expression: `JSON.stringify(${expression})` })).result);
  await pool.open(id, { url: root + '/', viewport: { width: 1100, height: 800 } });
  await waitFor(() => evaluate(`Boolean(window.G0DApp && !refreshing && document.querySelector('#setup-dialog[open]'))`), 'first-run setup');
  // CLI discovery changes the dialog height independently of /api/state.
  // Aim the physical click after that layout and the opening animation settle.
  await waitFor(() => evaluate(`!document.querySelector('#setup-refresh').disabled && document.querySelector('#setup-dialog').getAnimations().every(a => a.playState === 'finished')`), 'setup discovery and opening animation settled');
  await pool.act(id, { action: 'click', selector: '#setup-local' });
  await waitFor(() => evaluate(`document.querySelector('#settings-dialog').open && document.activeElement.id === 'local-model-url'`), 'local model form focused').catch(async error => {
    error.message += `: ${JSON.stringify(await evaluate(`({ settingsOpen: document.querySelector('#settings-dialog').open, setupOpen: document.querySelector('#setup-dialog').open, active: document.activeElement?.id, localVisible: document.querySelector('#local-model-url')?.checkVisibility() })`))}`;
    throw error;
  });
  assert.equal(app.runtime.providers.size, 0);
  assert.deepEqual(app.runtime.getGlobalPermissions(), permissions);
  await pool.evaluate(id, { expression: `openSettings('tools')` });
  await waitFor(() => evaluate(`Boolean(document.querySelector('#privacy-recall-other-chats')?.checkVisibility() && document.querySelector('#privacy-recall-other-chats').checked)`), 'privacy toggle loaded and enabled');
  await pool.evaluate(id, { expression: `document.querySelector('#privacy-recall-other-chats').scrollIntoView({block:'center',behavior:'instant'})` });
  let lastPosition = '', stableSamples = 0;
  await waitFor(async () => {
    const position = await evaluate(`(() => { const r=document.querySelector('#privacy-recall-other-chats').getBoundingClientRect(); return [r.x,r.y,r.width,r.height]; })()`);
    const next = JSON.stringify(position);
    stableSamples = next === lastPosition ? stableSamples + 1 : 0;
    lastPosition = next;
    return stableSamples >= 2;
  }, 'privacy switch scroll position to settle before pointer interaction');
  await pool.act(id, { action: 'click', selector: '#privacy-recall-other-chats' });
  await waitFor(() => app.runtime.getPrivacy().settings.recallOtherChats === false, 'saved cross-chat opt-out');
  await pool.evaluate(id, { expression: `openSettings('memory')` });
  await waitFor(() => evaluate(`Boolean(document.querySelector('a[href="/api/privacy/export"]'))`), 'portable export displayed');
  assert.match(await evaluate(`document.querySelector('#memory-list').textContent`), /stored in plaintext/);
  assert.equal(await evaluate(`document.querySelectorAll('#memory-list [style]').length`), 0);
  assert.deepEqual(app.runtime.getGlobalPermissions(), permissions);
});
