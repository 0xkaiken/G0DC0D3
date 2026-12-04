import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createApp } from '../src/server.mjs';
import { BrowserPool } from '../src/browser-env.mjs';
import {
  buildHeuristicCast,
  detectDeliverableShape,
  extractConclaveSignals,
  extractDecisionForks,
  runConclaveSession,
} from '../src/conclave-engine.mjs';

test('detectDeliverableShape and extractDecisionForks classify missions and strip XML cleanly', () => {
  assert.equal(detectDeliverableShape('Audit our auth.mjs for race conditions and security bugs').kind, 'code_audit');
  assert.equal(detectDeliverableShape('Compare CRDTs vs SQLite WAL sync architecture tradeoffs').kind, 'architecture_decision');
  assert.equal(detectDeliverableShape('Deep research dossier with primary citations on LLM caching').kind, 'research_dossier');
  assert.equal(detectDeliverableShape('Write a launch landing page for our studio app').kind, 'ready_deliverable');

  const raw = [
    'SQLite WAL replication is simpler for single-writer desktop apps, while CRDTs shine for multi-device concurrent edits.',
    '<decision_fork title="Offline conflict policy" kind="tension" detail="Choose between deterministic LWW or full CRDT merges">',
    '  <option label="Last-Write-Wins (Simpler)">Adopt timestamp-ordered LWW with audit log</option>',
    '  <option label="CRDT Merge (Conflict-free)">Adopt Yjs-style CRDT state sync</option>',
    '</decision_fork>',
  ].join('\n\n');

  const parsed = extractDecisionForks(raw, { slug: 'architect', displayName: 'Architect' }, 1);
  assert.equal(parsed.forks.length, 1);
  assert.equal(parsed.forks[0].title, 'Offline conflict policy');
  assert.equal(parsed.forks[0].kind, 'tension');
  assert.equal(parsed.forks[0].options.length, 2);
  assert.equal(parsed.forks[0].options[0].label, 'Last-Write-Wins (Simpler)');
  assert.equal(parsed.cleanText.includes('<decision_fork'), false);
  assert.equal(parsed.cleanText.includes('SQLite WAL replication'), true);

  const sigRaw = 'Verified WAL path.\n<signal kind="verified">src/store.mjs:27 WAL enabled</signal>\n<signal kind="stop" target="explore">Missing conflict archive</signal>';
  const parsedSig = extractConclaveSignals(sigRaw, { slug: 'reviewer', displayName: 'Reviewer' }, 2);
  assert.equal(parsedSig.signals.length, 2);
  assert.equal(parsedSig.signals[0].kind, 'verified');
  assert.equal(parsedSig.signals[1].kind, 'stop');
  assert.equal(parsedSig.signals[1].target, 'explore');
  assert.equal(parsedSig.cleanText.includes('<signal'), false);
});

test('Conclave Centaur E2E: parsed <decision_fork> surfaces in Your Calls, human directives inject into Round 2 & Synthesis, and Chamber renders live in Chromium', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'g0d-centaur-e2e-'));
  const seenRound2Prompts = [];
  let seenSynthPrompt = '';

  const stubProvider = {
    id: 'openrouter:anthropic-claude-sonnet-5.5',
    label: 'Claude Sonnet 5.5 · OpenRouter',
    model: 'anthropic/claude-sonnet-5.5',
    kind: 'http',
    tier: 'frontier',
    available: true,
    capabilities: { tools: true, nativeTools: true, portableContext: true },
    async draft(messages) {
      const userMsg = messages.find(m => m.role === 'user')?.content || '';
      seenSynthPrompt = userMsg;
      return {
        type: 'message',
        finish: 'done',
        text: '## Executive Decision Memo\n\nRecommended: **SQLite WAL + deterministic LWW** per binding Human Editor Directive.',
      };
    },
    async turn({ task }) {
      const obj = String(task.objective || '');
      if (obj.includes('Round 2 (Peer Cross-Examination)')) {
        seenRound2Prompts.push(obj);
        return {
          type: 'message',
          finish: 'done',
          text: 'Updated position honoring the human directive: keep WAL replication simple and auditable.',
        };
      }
      if (obj.includes('Member #1')) {
        return {
          type: 'message',
          finish: 'done',
          text: [
            'Opening position: SQLite WAL replication gives sub-millisecond local reads with zero CRDT overhead.',
            '<decision_fork title="Offline conflict policy" kind="tension" detail="Simple LWW vs multi-writer CRDT merge">',
            '<option label="LWW + Audit Log">Use LWW with conflict archive</option>',
            '<option label="CRDT Merge">Use CRDT merge engine</option>',
            '</decision_fork>',
          ].join('\n\n'),
        };
      }
      return {
        type: 'message',
        finish: 'done',
        text: 'Skeptic position: verify offline multi-device edits do not silently clobber user notes.',
      };
    },
  };

  const app = await createApp({
    dataDir: dir,
    auth: false,
    providers: new Map([[stubProvider.id, stubProvider]]),
    cliDiscovery: { probes: [] },
  });
  const root = await app.listen(0);
  const pool = new BrowserPool();
  const sid = 'centaur-e2e';

  try {
    const task = await app.runtime.createTask({
      title: 'Sync Engine Architecture',
      objective: 'Compare CRDTs vs SQLite WAL sync engine architecture tradeoffs',
      workspace: dir,
      workspaceKind: 'conversation',
      providers: [stubProvider.id],
    });
    const postHdr = { 'content-type': 'application/json', 'x-g0d-request': '1' };

    // Pre-seed human autonomy, a margin steer, and a binding executive decision
    await fetch(`${root}/api/tasks/${task.id}/conclave/autonomy`, {
      method: 'POST',
      headers: postHdr,
      body: JSON.stringify({ level: 'sovereign' }),
    });
    await fetch(`${root}/api/tasks/${task.id}/conclave/margin-note`, {
      method: 'POST',
      headers: postHdr,
      body: JSON.stringify({ sectionId: 'sec-sync', workerId: 'explore', text: 'Keep zero runtime dependencies.' }),
    });
    await fetch(`${root}/api/tasks/${task.id}/conclave/decide`, {
      method: 'POST',
      headers: postHdr,
      body: JSON.stringify({ decisionId: 'dec-prior', choice: 'Prefer SQLite WAL simplicity', targetWorkerId: 'orchestrator' }),
    });

    const result = await runConclaveSession({
      runtime: app.runtime,
      taskId: task.id,
      mission: 'Compare CRDTs vs SQLite WAL sync engine architecture tradeoffs',
      agents: ['explore', 'analyst'],
      mode: 'debate',
      recordUserMessage: true,
    });
    assert.ok(result.text.includes('Executive Decision Memo'));

    // Verify human directives actually reached Round 2 AND Lead Synthesizer
    assert.ok(seenRound2Prompts.length >= 2, `Expected >=2 Round 2 prompts, got ${seenRound2Prompts.length}`);
    assert.ok(seenRound2Prompts.every(p => p.includes('HUMAN EDITOR DIRECTIVES') && p.includes('Keep zero runtime dependencies.') && p.includes('Prefer SQLite WAL simplicity')));
    assert.ok(seenSynthPrompt.includes('HUMAN EDITOR DIRECTIVES') && seenSynthPrompt.includes('Keep zero runtime dependencies.'));

    // Verify GET /api/tasks/:id/conclave exposes parsed <decision_fork> in chamber.decisions & stripped XML in livingArtifact
    const state = await fetch(`${root}/api/tasks/${task.id}/conclave`).then(r => r.json());
    assert.equal(state.chamber.autonomy, 'sovereign');
    const forkCard = state.chamber.decisions.find(d => d.title === 'Offline conflict policy');
    assert.ok(forkCard, 'Expected parsed <decision_fork> to appear in chamber.decisions');
    assert.equal(forkCard.options.length, 2);
    assert.equal(state.chamber.livingArtifact.some(s => s.content.includes('<decision_fork')), false, 'Raw <decision_fork> XML must be stripped from Living Document');

    // Verify in real headless Chromium that the parsed fork renders in Your Calls inside Chamber
    await pool.open(sid, { url: `${root}/`, viewport: { width: 1440, height: 880 }, waitMs: 1100 }, { privacy: { localOnly: false } });
    await pool.evaluate(sid, { expression: `document.querySelectorAll('dialog[open]').forEach(d => d.close()); window.openTaskFromLoops?.(${JSON.stringify(task.id)}); true;` });
    await new Promise(r => setTimeout(r, 350));
    await pool.evaluate(sid, { expression: `document.getElementById('conclave-toggle-btn')?.click(); true;` });
    await new Promise(r => setTimeout(r, 300));
    await pool.evaluate(sid, { expression: `document.getElementById('conclave-tab-chamber')?.click(); true;` });
    await new Promise(r => setTimeout(r, 350));

    const uiCheck = JSON.parse((await pool.evaluate(sid, {
      expression: `(() => ({
        queueText: document.querySelector('#conclave-view-chamber .chamber-queue-col')?.textContent || '',
        artifactText: document.querySelector('#conclave-view-chamber .chamber-artifact-col')?.textContent || '',
        sovereignActive: document.querySelector('#conclave-view-chamber [data-chamber-autonomy="sovereign"]')?.classList.contains('active'),
      }))()`,
    })).result);
    assert.ok(uiCheck.queueText.includes('Offline conflict policy'), `Expected parsed fork in Your Calls UI, got: ${uiCheck.queueText}`);
    assert.equal(uiCheck.artifactText.includes('<decision_fork'), false, 'Raw XML must not leak into Living Document UI');
    assert.equal(uiCheck.sovereignActive, true, 'Persisted sovereign autonomy must reflect in UI');
  } finally {
    await pool.closeAll();
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Conclave 4.0 Auto-Cast: domain heuristic, POST /api/conclave/cast, and bespoke persona prompt injection', async () => {
  // 1. Domain-aware heuristic casting produces bespoke personas with zero emoji sigils
  const synthCast = buildHeuristicCast('Build a WebAudio FM synth and WebGL2 shader instrument', 'critique', 3);
  assert.equal(synthCast.domain, 'audio_creative');
  assert.equal(synthCast.personas.length, 3);
  assert.ok(synthCast.personas.some(p => /DSP/i.test(p.name)));
  assert.ok(synthCast.personas.every(p => p.stance && p.veto && !/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(p.sigil)));

  const secCast = buildHeuristicCast('Red-team audit of auth attack paths and blast radius', 'debate', 3);
  assert.equal(secCast.domain, 'security_redteam');
  assert.ok(secCast.personas.some(p => /Attack-Path|Defense/i.test(p.name)));

  // 2. HTTP POST /api/conclave/cast + custom persona injection into Round 1 specialist prompts
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'g0d-autocast-'));
  const seenPrompts = [];
  const stub = {
    id: 'stub:cast-model',
    label: 'Stub Cast Model',
    model: 'stub-cast',
    kind: 'scripted',
    tier: 'frontier',
    available: true,
    capabilities: { tools: true, nativeTools: true },
    async turn({ task }) {
      seenPrompts.push(String(task?.objective || ''));
      return { type: 'message', finish: 'done', text: 'Bespoke specialist contribution.\n<signal kind="verified">Checked audio buffer bounds</signal>' };
    },
    async draft() {
      return { type: 'message', finish: 'done', text: '## Final Deliverable\nSynthesized bespoke council result.' };
    },
  };
  const app = await createApp({
    dataDir: dir,
    auth: false,
    providers: new Map([[stub.id, stub]]),
    cliDiscovery: { probes: [] },
  });
  try {
    const root = await app.listen(0);
    const castRes = await fetch(`${root}/api/conclave/cast`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-g0d-request': '1' },
      body: JSON.stringify({ mission: 'Build a WebAudio polyphonic synthesizer with WebGL2 visuals', mode: 'parallel', count: 3 }),
    }).then(r => r.json());
    assert.equal(castRes.ok, true);
    assert.equal(castRes.personas.length, 3);
    assert.equal(castRes.domain, 'audio_creative');

    const created = await fetch(`${root}/api/tasks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-g0d-request': '1' },
      body: JSON.stringify({ title: 'Auto-Cast E2E', objective: 'Seed', providerIds: [stub.id], run: false }),
    }).then(r => r.json());

    await runConclaveSession({
      runtime: app.runtime,
      taskId: created.task.id,
      mission: 'Build a WebAudio polyphonic synthesizer with WebGL2 visuals',
      personas: castRes.personas.slice(0, 2),
      mode: 'parallel',
      recordUserMessage: true,
    });

    assert.ok(seenPrompts.length >= 2, `Expected >=2 specialist prompts, got ${seenPrompts.length}`);
    assert.ok(seenPrompts.some(p => p.includes('Bespoke Persona Cast: Audio DSP & Timing Architect') && p.includes('Sworn Veto Trigger')), 'Expected bespoke persona stance and veto trigger injected into prompt');
  } finally {
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
