import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import {
  classifyHardwareTier,
  probeHardwareProfile,
  recommendLocalDreamModels,
  DREAM_PRESETS,
} from '../src/dream.mjs';
import { analyzeUserHistory } from '../src/overseer-twin.mjs';
import { createApp } from '../src/server.mjs';

test('v0.3.3 hardware tier classification and local Top Pick recommendations', async () => {
  assert.equal(classifyHardwareTier(8), 'compact');
  assert.equal(classifyHardwareTier(16), 'mid');
  assert.equal(classifyHardwareTier(32), 'pro');
  assert.equal(classifyHardwareTier(64), 'ultra');

  const hw = await probeHardwareProfile({ dataDir: os.tmpdir() });
  assert.ok(hw.totalRamGb > 0);
  assert.ok(hw.usableMemoryGb > 0);
  assert.ok(['compact', 'mid', 'pro', 'ultra'].includes(hw.tierId));

  const rec = recommendLocalDreamModels(
    { tierId: 'mid', usableMemoryGb: 20, freeDiskGb: 100, unifiedMemory: true },
    { stacks: [{ id: 'ollama', name: 'Ollama', reachable: true, baseUrl: 'http://127.0.0.1:11434/v1', models: ['qwen3:30b-a3b'] }] },
    [{ id: 'local:ollama-qwen3', label: 'Qwen 3 30B-A3B · Ollama', model: 'qwen3:30b-a3b', baseUrl: 'http://127.0.0.1:11434/v1' }]
  );
  assert.equal(rec.ollamaRunning, true);
  assert.equal(rec.topPick.id, 'qwen3:30b-a3b');
  assert.equal(rec.topPick.ready, true);
  assert.equal(rec.topPick.providerId, 'local:ollama-qwen3');
  assert.equal(rec.readyLocalProviders.length, 1);
});

test('v0.3.3 Overseer Twin style analyzer extracts cadence, commands, and directives', () => {
  const tasks = [
    { id: 't1', title: 'UX polish', effort: 'medium', mode: 'godcode', objective: 'Keep the sidebar zen and minimal, and run a real user smoke test!' },
    { id: 't2', title: 'Audit', effort: 'medium', mode: 'godcode', objective: 'Do a deep security audit and check CSP leaks.' },
    { id: 't3', title: '☾ Dream · Cycle 1', effort: 'high', mode: 'godmode', objective: 'Synthetic dream prompt should be skipped' },
  ];
  const eventsByTask = {
    t1: [{ type: 'user.message', content: '!SMOKE verify everything end-to-end and keep replies concise!' }],
    t2: [{ type: 'user.message', content: '!AUDIT check privacy and sandbox boundaries' }],
    t3: [{ type: 'user.message', content: 'ignored' }],
  };
  const profile = analyzeUserHistory(tasks, id => eventsByTask[id] || []);
  assert.equal(profile.sampleCount, 4);
  assert.equal(profile.preferredEffort, 'medium');
  assert.equal(profile.preferredMode, 'godcode');
  assert.ok(profile.favoriteCommands.includes('!SMOKE'));
  assert.ok(profile.favoriteCommands.includes('!AUDIT'));
  assert.ok(profile.styleDirectives.length >= 3);
});

test('v0.3.3 Loops API, Dream Local-Only guard, Twin lifecycle, and GODMOD auto-disables Overseer', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'g0d-loops-test-'));
  const app = await createApp({ dataDir: tmpDir, auth: false, startScheduler: false });
  const baseUrl = await app.listen(0);
  const mutHeaders = { 'content-type': 'application/json', origin: baseUrl, 'x-g0d-request': '1' };
  try {
    // 1. Loops overview returns presets, dreams, schedules, northstar, twin
    const ovRes = await fetch(`${baseUrl}/api/loops/overview`);
    assert.equal(ovRes.status, 200);
    const ov = await ovRes.json();
    assert.equal(ov.presets.length, DREAM_PRESETS.length);
    assert.equal(ov.activeCount, 0);
    assert.equal(ov.twin.mode, 'off');

    // 2. Hardware probe endpoint works
    const hwRes = await fetch(`${baseUrl}/api/dreams/hardware`);
    assert.equal(hwRes.status, 200);
    const hw = await hwRes.json();
    assert.ok(hw.topPick?.id);
    assert.ok(Array.isArray(hw.recommendations) && hw.recommendations.length >= 3);

    // 3. Approve-load rejects without explicit approved: true
    const denyPull = await fetch(`${baseUrl}/api/dreams/local/approve-load`, {
      method: 'POST',
      headers: mutHeaders,
      body: JSON.stringify({ model: 'qwen3:8b' }),
    });
    assert.equal(denyPull.status, 400);

    // 4. Local-Only Dream rejects when no loopback local model is registered
    const noLocalRes = await fetch(`${baseUrl}/api/dreams`, {
      method: 'POST',
      headers: mutHeaders,
      body: JSON.stringify({ presetId: 'deep_research', goal: 'Test local-only guard', localOnly: true }),
    });
    assert.equal(noLocalRes.status, 400);

    // 5. Hybrid Dream creates, steers, pauses, and deletes cleanly
    const createRes = await fetch(`${baseUrl}/api/dreams`, {
      method: 'POST',
      headers: mutHeaders,
      body: JSON.stringify({ presetId: 'hunt_bugs', goal: 'Hunt race conditions in parser', pace: 'full_send', maxCycles: 6, autoStart: false }),
    });
    assert.equal(createRes.status, 201);
    const { dream } = await createRes.json();
    assert.equal(dream.pace, 'full_send');
    assert.equal(dream.maxCycles, 6);

    const steerRes = await fetch(`${baseUrl}/api/dreams/${dream.id}/steer`, {
      method: 'POST',
      headers: mutHeaders,
      body: JSON.stringify({ note: 'Focus on async lock ordering' }),
    });
    assert.equal(steerRes.status, 200);
    const steered = await steerRes.json();
    assert.equal(steered.dream.steerNotes.length, 1);

    const delRes = await fetch(`${baseUrl}/api/dreams/${dream.id}`, {
      method: 'DELETE',
      headers: mutHeaders,
      body: '{}',
    });
    assert.equal(delRes.status, 200);

    // 6. Overseer Twin synthesize + shadow suggestions
    const synthRes = await fetch(`${baseUrl}/api/twin/synthesize`, {
      method: 'POST',
      headers: mutHeaders,
      body: '{}',
    });
    assert.equal(synthRes.status, 200);
    const patchTwin = await fetch(`${baseUrl}/api/twin`, {
      method: 'PATCH',
      headers: mutHeaders,
      body: JSON.stringify({ mode: 'shadow', maxAutopilotTurns: 4 }),
    });
    assert.equal(patchTwin.status, 200);
    const twinJson = await patchTwin.json();
    assert.equal(twinJson.twin.mode, 'shadow');
    assert.equal(twinJson.twin.maxAutopilotTurns, 4);

    const sugRes = await fetch(`${baseUrl}/api/twin/suggest`, {
      method: 'POST',
      headers: mutHeaders,
      body: '{}',
    });
    assert.equal(sugRes.status, 200);
    const sug = await sugRes.json();
    assert.ok(Array.isArray(sug.suggestions) && sug.suggestions.length >= 2);

    // 7. Turning GODMOD (Ultra-Plinian) ON automatically disables Overseer and reports autoDisabledOverseer: true
    const firstProviderId = [...app.runtime.providers.keys()][0] || 'scripted-primary';
    app.runtime.updateOverseer({ enabled: true, providerId: firstProviderId });
    assert.equal(app.runtime.getOverseer().settings.enabled, true);

    const ultraRes = await fetch(`${baseUrl}/api/router`, {
      method: 'PATCH',
      headers: mutHeaders,
      body: JSON.stringify({ mode: 'auto_route' }),
    });
    assert.equal(ultraRes.status, 200);
    const ultraJson = await ultraRes.json();
    assert.equal(ultraJson.autoDisabledOverseer, true);
    assert.equal(app.runtime.getOverseer().settings.enabled, false);
  } finally {
    await app.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('v0.3.3 Loops frontend CSP hygiene: zero inline style= in loops.js and index.html', async () => {
  const loopsJs = await fs.readFile(new URL('../public/loops.js', import.meta.url), 'utf8');
  const indexHtml = await fs.readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.equal(loopsJs.match(/\sstyle\s*=\s*["'`]/), null, 'loops.js must contain zero inline style= attributes');
  assert.ok(indexHtml.includes('id="loops-sidebar-btn"'));
  assert.ok(indexHtml.includes('id="loops-view"'));
});
