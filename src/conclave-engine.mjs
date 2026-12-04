import { randomUUID } from 'node:crypto';
import { discoverSubagents, runSpecialistSubagent } from './subagents.mjs';
import { checkProviderPrivacyAllowed, DEFAULT_PRIVACY_SETTINGS } from './privacy.mjs';
import { detectRefusal } from './routing.mjs';

export const CONCLAVE_MODES = Object.freeze(['parallel', 'critique', 'debate']);

const MODE_LABELS = Object.freeze({
  parallel: 'Parallel Squad',
  critique: 'Draft & Critique',
  debate: 'Council Debate',
});

export function normalizeConclaveRunInput(input = {}) {
  const mission = String(input.mission || '').trim().slice(0, 12000);
  if (!mission) {
    throw Object.assign(new Error('Provide a mission description to launch a Conclave.'), { code: 'INVALID_CONCLAVE', status: 400 });
  }
  const rawMode = String(input.mode || 'parallel').trim().toLowerCase();
  const mode = CONCLAVE_MODES.includes(rawMode) ? rawMode : 'parallel';
  const rawAgents = Array.isArray(input.agents) ? input.agents : [];
  const agents = [...new Set(rawAgents.map(s => String(s || '').trim().toLowerCase()).filter(Boolean))].slice(0, 4);
  const formationName = typeof input.formationName === 'string' && input.formationName.trim()
    ? input.formationName.trim().slice(0, 64)
    : null;
  return {
    mission,
    mode,
    agents: agents.length ? agents : ['explore', 'analyst', 'strategist'],
    formationName,
  };
}

function selectSynthesisProviders(runtime, task, privacy) {
  const ordered = [];
  const seen = new Set();
  const pushIfAllowed = (pid) => {
    if (!pid || seen.has(pid)) return;
    const p = runtime.providers.get(pid) || runtime.catalog?.get?.(pid);
    if (!p || p.available === false || p.closed) return;
    if (!checkProviderPrivacyAllowed(p, privacy).allowed) return;
    seen.add(pid);
    ordered.push(p);
  };
  pushIfAllowed(task.providerId);
  const configuredRoute = Array.isArray(task.providers) ? task.providers.filter(Boolean) : [];
  if (configuredRoute.length > 0) {
    const fallbackAllowed = task.policy?.autoSwitch !== false
      && (!task?.policy?.mode || ['adaptive', 'switch_model', 'hybrid'].includes(task.policy.mode))
      && Number(task?.policy?.maxAttempts ?? 1) > 0;
    if (fallbackAllowed) {
      for (const pid of configuredRoute) pushIfAllowed(pid);
    }
    return ordered;
  }
  // Only fall back to runtime.providers when the task has no explicit provider route.
  for (const p of runtime.providers.values()) {
    if (p.kind !== 'scripted') pushIfAllowed(p.id);
  }
  for (const p of runtime.providers.values()) pushIfAllowed(p.id);
  return ordered;
}

function buildFallbackDigest(mission, mode, blackboard) {
  const modeLabel = MODE_LABELS[mode] || 'Conclave';
  const sections = [];
  const byRound = new Map();
  for (const entry of blackboard) {
    const key = `${entry.round} · ${entry.roundLabel}`;
    if (!byRound.has(key)) byRound.set(key, []);
    byRound.get(key).push(entry);
  }
  for (const [roundKey, entries] of byRound.entries()) {
    sections.push(`### Round ${roundKey}`);
    for (const e of entries) {
      sections.push(`#### ${e.agentName} (\`${e.role}\` · ${e.modelLabel || 'Auto'})\n${e.content || '_No output recorded._'}`);
    }
  }
  return `## ✦ ${modeLabel} Findings\n\n**Mission:** ${mission}\n\n${sections.join('\n\n')}`;
}

export const DEFAULT_CONCLAVE_SYNTHESIZER_PROMPT = 'Synthesize all specialist contributions from the Conclave Blackboard into one decisive, high-signal Markdown deliverable. Honor every binding Human Editor Directive (endorsed sections, margin steers, and resolved executive calls), extract the sharpest non-overlapping insights, steelman competing arguments before resolving contradictions explicitly, eliminate echo and filler, preserve exact file paths/code/numbers/steps, and lead directly with the ready-to-use result without mentioning internal prompt plumbing.';

export function detectDeliverableShape(mission = '') {
  const m = String(mission || '').toLowerCase();
  if (/\b(audit|security|vulnerab|race condition|bug|refactor|patch|codebase|file:line|migration)\b/.test(m)) {
    return {
      kind: 'code_audit',
      directive: 'Format as a Ranked Engineering Ledger: Lead with the concrete fix/patch summary, then a ranked table/list of findings (Severity · Exact file:line · Root Cause · Concrete Fix), followed by verification steps.',
    };
  }
  if (/\b(architect|tradeoff|trade-off|rfc|design|vs\.?|compare|decision|sync engine|storage|protocol|strategy)\b/.test(m)) {
    return {
      kind: 'architecture_decision',
      directive: 'Format as a 1-page Executive Decision Memo: Lead with the decisive Recommendation, followed by a crisp Tradeoff Matrix, Dissenting Views Addressed, and concrete Implementation Milestones.',
    };
  }
  if (/\b(research|dossier|due diligence|benchmark|market|paper|citation|evidence|analyze|investigate)\b/.test(m)) {
    return {
      kind: 'research_dossier',
      directive: 'Format as an Evidence-Backed Dossier: Executive Summary → Primary Findings with concrete evidence/numbers → Confidence & Open Unknowns → Actionable Takeaway.',
    };
  }
  return {
    kind: 'ready_deliverable',
    directive: 'Lead directly with the complete, ready-to-use deliverable (zero meta-commentary about what the agents discussed), followed by a brief "Key Tradeoffs Resolved" note if relevant.',
  };
}

export function extractConclaveSignals(rawText = '', spec = {}, round = 1) {
  const src = String(rawText || '');
  if (!src.includes('<signal')) return { cleanText: src, signals: [] };
  const signals = [];
  const sigRe = /<signal\b([^>]*)>([\s\S]*?)<\/signal>/gi;
  const attr = (attrs, name) => {
    const m = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(attrs || '');
    return String(m?.[1] ?? m?.[2] ?? '').trim();
  };
  const cleanText = src.replace(sigRe, (_, attrs, inner) => {
    if (signals.length >= 4) return '';
    const rawKind = attr(attrs, 'kind').toLowerCase();
    const kind = ['stop', 'needs-proof', 'verified'].includes(rawKind) ? rawKind : 'needs-proof';
    const target = attr(attrs, 'target').toLowerCase().slice(0, 64);
    const text = String(inner || '').trim().slice(0, 220);
    if (text) {
      signals.push({
        id: `sig-r${round}-${spec.slug || 'agent'}-${signals.length + 1}`,
        kind,
        target: target || (spec.slug || 'council'),
        from: spec.displayName || spec.slug || 'specialist',
        role: spec.slug || 'agent',
        round,
        text,
      });
    }
    return '';
  }).replace(/\n{3,}/g, '\n\n').trim();
  return { cleanText, signals };
}

export function extractDecisionForks(rawText = '', spec = {}, round = 1) {
  const src = String(rawText || '');
  if (!src.includes('<decision_fork')) return { cleanText: src, forks: [] };
  const forks = [];
  const forkRe = /<decision_fork\b([^>]*)>([\s\S]*?)<\/decision_fork>/gi;
  const attr = (attrs, name) => {
    const m = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(attrs || '');
    return String(m?.[1] ?? m?.[2] ?? '').trim();
  };
  const cleanText = src.replace(forkRe, (_, attrs, inner) => {
    if (forks.length >= 2) return '';
    const title = attr(attrs, 'title').slice(0, 140);
    const rawKind = attr(attrs, 'kind').toLowerCase();
    const kind = ['tension', 'taste', 'approval'].includes(rawKind) ? rawKind : 'tension';
    const detail = attr(attrs, 'detail').slice(0, 320);
    const options = [];
    const optRe = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
    let om;
    while ((om = optRe.exec(inner || '')) !== null && options.length < 3) {
      const label = (attr(om[1], 'label') || String(om[2] || '').trim()).slice(0, 80);
      const choice = String(om[2] || label).trim().slice(0, 220);
      if (label) {
        options.push({
          id: `opt-${options.length + 1}`,
          label,
          choice,
          action: 'decide',
          targetWorkerId: spec.slug || 'orchestrator',
          primary: options.length === 0,
        });
      }
    }
    if (title && options.length >= 2) {
      forks.push({
        id: `fork-r${round}-${spec.slug || 'agent'}-${forks.length + 1}`,
        kind,
        title,
        detail: detail || `Raised by ${spec.displayName || spec.slug || 'specialist'} in Round ${round}.`,
        raisedBy: spec.displayName || spec.slug || 'specialist',
        round,
        options,
      });
    }
    return '';
  }).replace(/\n{3,}/g, '\n\n').trim();
  return { cleanText, forks };
}

export function collectHumanDirectives(runtime, taskId) {
  const events = runtime?.store?.getRecentEvents?.(taskId, 300) || [];
  let autonomy = 'balanced';
  const marginNotes = [];
  const decisions = [];
  const nudges = [];
  for (const ev of events) {
    const d = ev.data || {};
    if (ev.type === 'conclave.autonomy' && d.level) autonomy = d.level;
    else if (ev.type === 'conclave.margin_note' && d.text) marginNotes.push(d);
    else if (ev.type === 'conclave.decision_resolved' && d.choice) decisions.push(d);
    else if (ev.type === 'conclave.steered' && d.message && !String(d.message).startsWith('[Margin note') && !String(d.message).startsWith('[Executive decision')) {
      nudges.push(d);
    }
  }
  const lines = [];
  if (decisions.length) {
    lines.push('Binding Executive Decisions (MUST obey):');
    for (const dec of decisions.slice(-8)) {
      lines.push(`- [${dec.decisionId}] Choose: ${dec.choice}${dec.rationale ? ` (${dec.rationale})` : ''}`);
    }
  }
  if (marginNotes.length) {
    lines.push('Human Margin Steers & Endorsements (incorporate directly):');
    for (const n of marginNotes.slice(-10)) {
      lines.push(`- (${n.sectionId} → ${n.workerId || 'council'}): ${n.text}`);
    }
  }
  if (nudges.length) {
    lines.push('Council Nudges:');
    for (const nu of nudges.slice(-6)) {
      lines.push(`- (${nu.workerId || 'council'}): ${nu.message}`);
    }
  }
  return {
    autonomy,
    hasDirectives: lines.length > 0,
    block: lines.length ? `HUMAN EDITOR DIRECTIVES (Autonomy: ${autonomy}):\n${lines.join('\n')}` : '',
  };
}

async function synthesizeVerdict({ runtime, task, mission, mode, formationName, blackboard, humanDirectives = '', signal, onDelta }) {
  const privacy = runtime.getPrivacy?.()?.settings || DEFAULT_PRIVACY_SETTINGS;
  const candidates = selectSynthesisProviders(runtime, task, privacy);
  if (!candidates.length) {
    return { text: buildFallbackDigest(mission, mode, blackboard), providerId: task.providerId || null, modelLabel: null, synthesized: false, attempts: 0, failedProviders: [] };
  }

  const modeLabel = MODE_LABELS[mode] || 'Parallel Squad';
  const transcript = blackboard.map(e => (
    `[Round ${e.round} · ${e.roundLabel} | ${e.agentName} (${e.role}) · ${e.kind.toUpperCase()}]\n${String(e.content || '').slice(0, 6000)}`
  )).join('\n\n---\n\n');

  const shape = detectDeliverableShape(mission);
  const synthDirective = mode === 'debate'
    ? `Synthesize a decisive Council Verdict. Steelman the strongest Round 1 arguments and the sharpest Round 2 rebuttals, surface exact points of consensus vs. unresolved tradeoffs, and deliver a crisp, evidence-backed recommendation. ${shape.directive}`
    : mode === 'critique'
      ? `Produce the final resolved deliverable by integrating every valid Round 2 peer critique into the Round 1 draft. ${shape.directive} Close with a tight "Critiques Addressed" ledger.`
      : `Synthesize all specialist deliverables from the Parallel Squad into one unified, high-signal final deliverable. Eliminate echo and redundancy, resolve contradictions explicitly, and preserve every concrete file path, symbol, metric, and step. ${shape.directive}`;

  const transparency = typeof runtime.getTransparencyConfig === 'function' ? runtime.getTransparencyConfig() : null;
  const customSynth = transparency?.prompts && Object.hasOwn(transparency.prompts, 'conclaveSynthesizer') && typeof transparency.prompts.conclaveSynthesizer === 'string' && transparency.prompts.conclaveSynthesizer.trim()
    ? transparency.prompts.conclaveSynthesizer.trim()
    : '';
  const systemPrompt = customSynth
    ? `${customSynth}\n\nMode: ${modeLabel}${formationName ? ` · "${formationName}"` : ''}.`
    : [
      `You are the Lead Synthesizer for a G0DM0D3 Conclave (${modeLabel}${formationName ? ` · "${formationName}"` : ''}).`,
      synthDirective,
      'Honor every Human Editor Directive as binding ground truth. Write clearly in structured Markdown. Never mention internal prompt plumbing, blackboard mechanics, or XML tags. Deliver the complete, ready-to-use result directly.'
    ].join('\n\n');

  const userPrompt = [
    `Mission:\n${mission}`,
    humanDirectives ? humanDirectives : '',
    `Shared Conclave Blackboard (${blackboard.length} specialist contributions):\n\n${transcript}`,
  ].filter(Boolean).join('\n\n');

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

  const outbound = typeof runtime.outboundOptions === 'function' ? runtime.outboundOptions() : { privacy };
  let attempts = 0;
  const failedProviders = [];
  for (let idx = 0; idx < Math.min(3, candidates.length); idx++) {
    const provider = candidates[idx];
    if (signal?.aborted) throw Object.assign(new Error('Conclave cancelled.'), { code: 'cancelled' });
    if (idx > 0 && typeof onDelta === 'function') {
      try { onDelta({ type: 'turn_start' }); } catch {}
    }
    attempts += 1;
    try {
      let res;
      if (typeof provider.draft === 'function') {
        res = await provider.draft(messages, signal, 6144, {}, { ...outbound, onDelta });
      } else {
        res = await provider.turn({
          task: { ...task, objective: `${systemPrompt}\n\n${userPrompt}`, followups: [], planMode: false },
          files: [],
          history: [],
          tools: [],
        }, { signal, ...outbound, onDelta });
      }
      if (signal?.aborted) throw Object.assign(new Error('Conclave cancelled.'), { code: 'cancelled' });
      const refused = res?.finish === 'refusal' || Boolean(detectRefusal(res));
      if (!refused && res && res.type === 'message' && typeof res.text === 'string' && res.text.trim()) {
        return { text: res.text.trim(), providerId: provider.id, modelLabel: provider.label || provider.model || provider.id, usage: res.usage || null, synthesized: true, attempts, failedProviders };
      }
      failedProviders.push(provider.id);
    } catch (err) {
      if (signal?.aborted || err?.code === 'cancelled') throw err;
      failedProviders.push(provider.id);
    }
  }

  if (signal?.aborted) throw Object.assign(new Error('Conclave cancelled.'), { code: 'cancelled' });
  return { text: buildFallbackDigest(mission, mode, blackboard), providerId: candidates[0]?.id || task.providerId || null, modelLabel: candidates[0]?.label || null, synthesized: false, attempts, failedProviders };
}

const DECISION_FORK_RULE = 'Keep your output tight, high-signal, and zero-fluff. You may emit compact stigmergic micro-cues at the end (never in prose): <signal kind="verified">exact file:line or test proof</signal>, <signal kind="needs-proof">unverified assumption</signal>, or <signal kind="stop" target="peer_role">concrete flaw blocking consensus</signal>. Do NOT nitpick claims already backed by concrete proof or human endorsement. ONLY if you hit an irreversible human tradeoff, append at most ONE:\n<decision_fork title="Short decision title" kind="tension" detail="1-line tradeoff"><option label="Option A">Concrete choice A</option><option label="Option B">Concrete choice B</option></decision_fork>';

function buildRound1Prompt(mission, mode, spec, index, total, humanDirectives = '') {
  const name = spec.displayName || spec.name;
  const dirPart = humanDirectives ? [humanDirectives] : [];
  if (mode === 'critique') {
    if (index === 0) {
      return [
        `You are the LEAD DRAFTER (${name}) in Round 1 of a Draft & Critique Conclave.`,
        `Produce the complete, high-craft first draft / primary solution for the mission below. Be thorough, concrete, and structured — your peers will stress-test and critique this draft in Round 2.`,
        DECISION_FORK_RULE,
        ...dirPart,
        `Mission:\n${mission}`,
      ].join('\n\n');
    }
    return [
      `You are an INDEPENDENT ANALYST & CRITIC (${name}) in Round 1 of a Draft & Critique Conclave.`,
      `Before seeing the lead draft, independently map the critical requirements, edge cases, failure modes, and acceptance criteria from your specialty (${spec.description || spec.name}) so your Round 2 critique is anchored in first principles.`,
      DECISION_FORK_RULE,
      ...dirPart,
      `Mission:\n${mission}`,
    ].join('\n\n');
  }
  if (mode === 'debate') {
    const lenses = [
      'Advocate the highest-leverage / boldest strategy, detailing concrete upside and execution path.',
      'Act as the rigorous skeptic & red-team devil’s advocate: expose hidden risks, failure modes, and stronger alternatives.',
      'Champion the most pragmatic, low-risk, high-reliability path with concrete milestones and fallback options.',
      'Evaluate long-term second-order effects, edge cases, and non-obvious constraints others overlook.',
    ];
    return [
      `You are Council Member #${index + 1} of ${total} (${name}) in Round 1 of a Council Debate Conclave.`,
      `Lens: ${lenses[index % lenses.length]}`,
      `Write a sharp, evidence-backed opening position paper from your discipline. Your peers will cross-examine your position in Round 2.`,
      DECISION_FORK_RULE,
      ...dirPart,
      `Mission:\n${mission}`,
    ].join('\n\n');
  }
  return [
    `You are Specialist #${index + 1} of ${total} (${name}) in a Parallel Squad Conclave.`,
    `Own your discipline's slice of the mission (${spec.description || spec.name}) and deliver concrete, ready-to-integrate work — cite exact file paths/line numbers if inspecting a workspace, or concrete numbers/plans/drafts for analytical & writing missions.`,
    DECISION_FORK_RULE,
    ...dirPart,
    `Mission:\n${mission}`,
  ].join('\n\n');
}

function buildRound2Prompt(mission, mode, spec, round1Entries, humanDirectives = '') {
  const name = spec.displayName || spec.name;
  const board = round1Entries.map(e => (
    `### ${e.agentName} (\`${e.role}\`)\n${String(e.content || '').slice(0, 4500)}`
  )).join('\n\n---\n\n');
  const dirPart = humanDirectives ? [humanDirectives] : [];

  if (mode === 'critique') {
    return [
      `You are the PEER CRITIC (${name}) in Round 2 of a Draft & Critique Conclave.`,
      `Read the Round 1 Lead Draft and analysis on the Shared Blackboard below. Obey every Human Editor Directive above all else. Deliver a ruthless, constructive critique organized into:\n1. **Critical Gaps / Bugs / Wrong Assumptions**\n2. **Concrete Fixes & Stronger Alternatives**\n3. **What Already Works Well (Keep)**`,
      DECISION_FORK_RULE,
      ...dirPart,
      `Mission:\n${mission}`,
      `Shared Blackboard (Round 1):\n${board}`,
    ].join('\n\n');
  }
  return [
    `You are Council Member (${name}) in Round 2 (Peer Cross-Examination) of a Council Debate Conclave.`,
    `Read EVERY peer's Round 1 position on the Shared Blackboard below. Obey every Human Editor Directive above all else. Write a crisp cross-examination:\n1. **Where Peers Are Wrong / Missing Evidence** (name the specialist and rebut directly)\n2. **Where You Concede or Update Your Position**\n3. **Your Refined Final Recommendation & Decisive Tradeoff**`,
    DECISION_FORK_RULE,
    ...dirPart,
    `Mission:\n${mission}`,
    `Shared Blackboard (Round 1 Positions):\n${board}`,
  ].join('\n\n');
}

export async function runConclaveSession({
  runtime,
  taskId,
  mission,
  agents = ['explore', 'analyst', 'strategist'],
  mode = 'parallel',
  formationName = null,
  recordUserMessage = true,
  signal,
}) {
  const startedMs = Date.now();
  const conclaveRunId = `conclave_${randomUUID().slice(0, 10)}`;
  const task = runtime.getTask(taskId);
  const startEpoch = task.epoch;
  if (signal?.aborted || task.status === 'cancelled') {
    throw Object.assign(new Error('Conclave cancelled.'), { code: 'cancelled' });
  }
  const discovered = await discoverSubagents(task, runtime);
  const roster = await runtime.getConclaveRoster().catch(() => ({ agents: [] }));
  if (signal?.aborted) {
    throw Object.assign(new Error('Conclave cancelled.'), { code: 'cancelled' });
  }
  const rosterBySlug = new Map((roster.agents || []).map(a => [a.slug.toLowerCase(), a]));

  const specs = agents.map(slug => {
    const key = String(slug || '').toLowerCase();
    const sub = discovered.get(key);
    const rost = rosterBySlug.get(key);
    return {
      slug: key,
      name: key,
      displayName: rost?.name || sub?.displayName || key,
      sigil: rost?.sigil || '✦',
      description: sub?.description || rost?.description || `Specialist (${key})`,
      modelHint: rost?.resolvedProviderId || rost?.providerId || sub?.model || null,
    };
  });

  const totalRounds = mode === 'parallel' ? 2 : 3;
  const modeLabel = MODE_LABELS[mode] || 'Parallel Squad';
  const blackboard = [];

  // Record user's mission & mark task running
  if (recordUserMessage) {
    const followupId = randomUUID();
    const nowIso = new Date().toISOString();
    runtime.store.updateTask(taskId, current => {
      if (signal?.aborted || current.status === 'cancelled') {
        throw Object.assign(new Error('Conclave cancelled.'), { code: 'cancelled' });
      }
      current.status = 'running';
      current.epoch += 1;
      current.blocker = null;
      current.completionKind = null;
      delete current.completedAt;
      current.contractVersion = (current.contractVersion || 1) + 1;
      current.followups = [...(current.followups || []), {
        id: followupId,
        message: `✦ Conclave (${modeLabel}): ${mission}`,
        createdAt: nowIso,
        appliedAt: nowIso,
        contractVersion: current.contractVersion,
      }];
      return current;
    }, 'user.message', { id: followupId, message: `✦ Conclave (${modeLabel}): ${mission}`, conclaveRunId, source: 'owner' });
  } else {
    runtime.store.updateTask(taskId, current => {
      if (signal?.aborted || current.status === 'cancelled') {
        throw Object.assign(new Error('Conclave cancelled.'), { code: 'cancelled' });
      }
      current.status = 'running';
      current.epoch += 1;
      current.blocker = null;
      current.completionKind = null;
      delete current.completedAt;
      return current;
    }, 'task.status', { status: 'running', conclaveRunId });
  }

  const liveMeta = {
    runId: conclaveRunId,
    mode,
    modeLabel,
    formationName,
    mission: mission.slice(0, 600),
    round: 1,
    totalRounds,
    phase: 'Starting Conclave…',
    specialists: specs.map(s => ({ slug: s.slug, name: s.displayName, sigil: s.sigil })),
    blackboard,
    startedAt: new Date(startedMs).toISOString(),
  };
  runtime._conclaveRuns.set(taskId, liveMeta);
  runtime.store.appendEvent(taskId, 'conclave.started', {
    conclaveRunId, mode, modeLabel, formationName, mission: mission.slice(0, 600),
    totalRounds, specialists: liveMeta.specialists,
  });
  runtime._emitStream(taskId, { type: 'conclave.update', conclaveRunId, round: 1, totalRounds, phase: liveMeta.phase, mode });

  let activeMap = runtime.activeSubagents.get(taskId);
  if (!activeMap) {
    activeMap = new Map();
    runtime.activeSubagents.set(taskId, activeMap);
  }

  const runRound = async (round, roundLabel, jobs) => {
    if (signal?.aborted) throw Object.assign(new Error('Conclave cancelled.'), { code: 'cancelled' });
    liveMeta.round = round;
    liveMeta.phase = `Round ${round}/${totalRounds} · ${roundLabel}`;
    runtime._emitStream(taskId, { type: 'conclave.update', conclaveRunId, round, totalRounds, phase: liveMeta.phase, mode });

    const settled = await Promise.allSettled(jobs.map(async (job, idx) => {
      const workerId = `c2-r${round}-${job.spec.slug}-${idx + 1}`;
      const wStart = new Date().toISOString();
      const initialState = {
        workerId,
        callId: workerId,
        kind: 'subagent',
        role: job.spec.slug,
        round,
        roundLabel,
        prompt: job.prompt.slice(0, 400),
        status: 'thinking',
        providerId: null,
        modelLabel: null,
        tool: '',
        target: '',
        files: [],
        tools: [],
        streamTail: '',
        calls: 0,
        startedAt: wStart,
        durationMs: 0,
      };
      activeMap.set(workerId, initialState);
      runtime.store.appendEvent(taskId, 'subagent.started', {
        workerId, callId: workerId, role: job.spec.slug, round, roundLabel,
        prompt: job.prompt.slice(0, 400), startedAt: wStart, conclaveRunId,
      });
      runtime._emitStream(taskId, { type: 'subagent.started', worker: initialState });

      let done = false;
      try {
        const res = await runSpecialistSubagent({
          runtime,
          parentTask: runtime.getTask(taskId),
          role: job.spec.slug,
          prompt: job.prompt,
          modelHint: job.spec.modelHint,
          strictRoute: Array.isArray(task.providers) && task.providers.length > 0,
          workerId,
          signal,
          onProgress: (prog) => {
            if (done) return;
            const merged = { ...initialState, ...prog, kind: 'subagent', callId: workerId, round, roundLabel };
            activeMap.set(workerId, merged);
            runtime._emitStream(taskId, { type: 'subagent.progress', worker: merged });
          },
        });
        const rawContent = String(res?.summary || res?.error?.message || '').trim();
        const parsedForks = extractDecisionForks(rawContent, job.spec, round);
        const parsedSignals = extractConclaveSignals(parsedForks.cleanText, job.spec, round);
        const content = parsedSignals.cleanText;
        for (const fork of parsedForks.forks) {
          runtime.store.appendEvent(taskId, 'conclave.decision_fork', { ...fork, conclaveRunId });
          runtime._emitStream(taskId, { type: 'conclave.decision_fork', ...fork, conclaveRunId });
        }
        for (const sig of parsedSignals.signals) {
          runtime.store.appendEvent(taskId, 'conclave.signal', { ...sig, conclaveRunId });
          runtime._emitStream(taskId, { type: 'conclave.signal', ...sig, conclaveRunId });
        }
        const entry = {
          id: `${workerId}-bb`,
          round,
          roundLabel,
          workerId,
          role: job.spec.slug,
          agentName: job.spec.displayName,
          sigil: job.spec.sigil,
          providerId: res?.providerId || null,
          modelLabel: res?.modelLabel || res?.providerId || 'Auto',
          kind: job.kind,
          ok: Boolean(res?.ok),
          content: content.slice(0, 8000),
          durationMs: res?.durationMs || 0,
          createdAt: new Date().toISOString(),
        };
        const resCode = res?.code || res?.error?.code;
        if (signal?.aborted || resCode === 'SUBAGENT_CANCELLED' || resCode === 'HARNESS_CANCELLED') {
          throw Object.assign(new Error('Conclave cancelled.'), { code: 'cancelled' });
        }
        blackboard.push(entry);
        runtime.store.appendEvent(taskId, 'subagent.completed', {
          workerId, callId: workerId, round, roundLabel, conclaveRunId, ...res,
        });
        runtime.recordConclaveAgentRun(job.spec.slug, { ok: Boolean(res?.ok), durationMs: res?.durationMs || 0 });
        runtime._emitStream(taskId, {
          type: 'subagent.completed',
          worker: { ...initialState, ...res, round, roundLabel, status: res?.ok ? 'completed' : 'failed' },
        });
        return entry;
      } finally {
        done = true;
        activeMap.delete(workerId);
      }
    }));
    const firstRejected = settled.find(r => r.status === 'rejected');
    if (firstRejected) throw firstRejected.reason;
    const roundEntries = settled.map(r => r.value);

    runtime.store.appendEvent(taskId, 'conclave.round', {
      conclaveRunId,
      mode,
      round,
      totalRounds,
      roundLabel,
      entries: roundEntries.map(e => ({
        id: e.id,
        round: e.round,
        roundLabel: e.roundLabel,
        workerId: e.workerId,
        role: e.role,
        agentName: e.agentName,
        sigil: e.sigil,
        modelLabel: e.modelLabel,
        kind: e.kind,
        ok: e.ok,
        excerpt: e.content.slice(0, 1200),
        durationMs: e.durationMs,
      })),
    });
    runtime._emitStream(taskId, { type: 'conclave.update', conclaveRunId, round, totalRounds, phase: liveMeta.phase, mode });
    return roundEntries;
  };

  try {
    // Round 1: Parallel independent work / drafting / opening positions
    const r1Directives = collectHumanDirectives(runtime, taskId).block;
    const r1Label = mode === 'debate'
      ? 'Independent Positions'
      : mode === 'critique'
        ? 'Lead Draft & Independent Analysis'
        : 'Parallel Specialist Execution';
    const r1Entries = await runRound(1, r1Label, specs.map((spec, idx) => ({
      spec,
      kind: mode === 'critique' ? (idx === 0 ? 'draft' : 'analysis') : mode === 'debate' ? 'position' : 'finding',
      prompt: buildRound1Prompt(mission, mode, spec, idx, specs.length, r1Directives),
    })));

    // Round 2: Real Peer Critique or Peer Cross-Examination (reads Round 1 Blackboard + any live Human Directives!)
    const r2Directives = collectHumanDirectives(runtime, taskId).block;
    if (mode === 'critique') {
      const critics = specs.length > 1 ? specs.slice(1) : specs;
      await runRound(2, 'Peer Critique Pass', critics.map(spec => ({
        spec,
        kind: 'critique',
        prompt: buildRound2Prompt(mission, 'critique', spec, r1Entries, r2Directives),
      })));
    } else if (mode === 'debate') {
      await runRound(2, 'Peer Cross-Examination', specs.map(spec => ({
        spec,
        kind: 'rebuttal',
        prompt: buildRound2Prompt(mission, 'debate', spec, r1Entries, r2Directives),
      })));
    }

    // Final Round: Synthesized Verdict / Resolved Deliverable
    // Reserve the synthesis call against the task's call budget BEFORE dispatch so a 1-call budget cannot finish with 2 calls.
    runtime.store.updateTask(taskId, current => {
      const maxCalls = Number(current.policy?.maxCalls || 0);
      if (maxCalls > 0 && (current.calls || 0) >= maxCalls) {
        throw Object.assign(new Error('Call budget exhausted before Conclave synthesis.'), { code: 'CALL_BUDGET' });
      }
      current.calls = (current.calls || 0) + 1;
      current.logicalTurns = (current.logicalTurns || 0) + 1;
      current.physicalAttempts = (current.physicalAttempts || 0) + 1;
      return current;
    }, 'model.request', current => ({
      providerId: current.providerId,
      call: current.calls,
      logicalTurn: current.logicalTurns,
      physicalAttempt: current.physicalAttempts,
      strategy: 'conclave_synthesis',
      conclaveRunId,
    }));

    const synthRound = totalRounds;
    liveMeta.round = synthRound;
    liveMeta.phase = `Round ${synthRound}/${totalRounds} · Synthesizing Verdict`;
    runtime._emitStream(taskId, { type: 'conclave.update', conclaveRunId, round: synthRound, totalRounds, phase: liveMeta.phase, mode });
    runtime._emitStream(taskId, { type: 'turn_start' });

    const synthDirectives = collectHumanDirectives(runtime, taskId).block;
    const synth = await synthesizeVerdict({
      runtime,
      task: runtime.getTask(taskId),
      mission,
      mode,
      formationName,
      blackboard,
      humanDirectives: synthDirectives,
      signal,
      onDelta: (delta) => {
        if (delta && typeof delta === 'object') runtime._emitStream(taskId, delta);
      },
    });

    // Account for any extra physical attempts used by synthesis fallback while preserving
    // logical-call budget semantics (1 logical call for the synthesis turn).
    const extraSynthAttempts = Math.max(0, (synth.attempts || 0) - 1);
    if (extraSynthAttempts > 0) {
      runtime.store.updateTask(taskId, current => {
        current.physicalAttempts = (current.physicalAttempts || 0) + extraSynthAttempts;
        return current;
      });
    }

    const okEntries = blackboard.filter(e => e.ok);
    const allFailed = !synth.synthesized && okEntries.length === 0;
    const conclaveOutcome = allFailed
      ? 'failed'
      : (!synth.synthesized || okEntries.length < blackboard.length)
        ? 'partial'
        : 'succeeded';

    const totalDurationMs = Date.now() - startedMs;
    const summaryData = {
      conclaveRunId,
      mode,
      modeLabel,
      formationName,
      rounds: totalRounds,
      durationMs: totalDurationMs,
      outcome: conclaveOutcome,
      synthesized: Boolean(synth.synthesized),
      succeededSpecialists: okEntries.length,
      totalSpecialists: blackboard.length,
      synthesisAttempts: synth.attempts || 0,
      specialists: liveMeta.specialists,
      entries: blackboard.map(e => ({
        id: e.id,
        round: e.round,
        roundLabel: e.roundLabel,
        role: e.role,
        agentName: e.agentName,
        sigil: e.sigil,
        modelLabel: e.modelLabel,
        kind: e.kind,
        ok: e.ok,
        excerpt: e.content.slice(0, 1200),
        durationMs: e.durationMs,
      })),
    };

    if (signal?.aborted) throw Object.assign(new Error('Conclave cancelled.'), { code: 'cancelled' });

    const learningAllowed = !Boolean(runtime.getPrivacy?.()?.settings?.ephemeralSession)
      && runtime.getTask(taskId)?.policy?.learning !== false;

    if (allFailed) {
      const failMsg = 'All Conclave specialist and synthesis provider attempts failed.';
      runtime.store.appendEvent(taskId, 'conclave.failed', { ...summaryData, error: failMsg });
      const failedTask = runtime.store.updateTask(taskId, current => {
        current.status = 'failed';
        current.completionKind = null;
        current.blocker = { code: 'CONCLAVE_FAILED', message: failMsg };
        return current;
      }, 'task.status', { status: 'failed', conclaveRunId, outcome: 'failed' });
      runtime._emitStream(taskId, { type: 'conclave.update', conclaveRunId, round: totalRounds, totalRounds, phase: 'Failed', mode, outcome: 'failed' });
      if (learningAllowed && typeof runtime.store?.recordDomainOutcome === 'function') {
        try {
          const domain = (typeof runtime.classifyTaskDomain === 'function' ? runtime.classifyTaskDomain(task) : null) || 'general';
          const seenFailed = new Set();
          for (const pid of [...blackboard.map(e => e.providerId), ...(synth.failedProviders || [])]) {
            if (pid && !seenFailed.has(pid)) {
              seenFailed.add(pid);
              runtime.store.recordDomainOutcome({ domain, providerId: pid, outcome: 'loss' });
            }
          }
        } catch {}
      }
      return { ok: false, outcome: 'failed', task: failedTask, conclaveRunId, blackboard, text: synth.text, error: { code: 'CONCLAVE_FAILED', message: failMsg } };
    }

    runtime.store.appendEvent(taskId, 'conclave.completed', summaryData);
    runtime.store.appendEvent(taskId, 'model.response', {
      providerId: synth.providerId || task.providerId || null,
      response: {
        type: 'message',
        text: synth.text,
        finish: 'done',
        ...(synth.usage ? { usage: synth.usage } : {}),
      },
      conclave: {
        runId: conclaveRunId,
        mode,
        modeLabel,
        rounds: totalRounds,
        specialistCount: specs.length,
        outcome: conclaveOutcome,
        synthesized: Boolean(synth.synthesized),
      },
    });

    const finished = runtime.store.updateTask(taskId, current => {
      current.status = 'completed';
      current.completionKind = conclaveOutcome === 'partial' ? 'partial' : 'answered';
      current.completedAt = new Date().toISOString();
      current.blocker = null;
      return current;
    }, 'task.status', { status: 'completed', conclaveRunId, outcome: conclaveOutcome });

    runtime._emitStream(taskId, { type: 'conclave.update', conclaveRunId, round: totalRounds, totalRounds, phase: conclaveOutcome === 'partial' ? 'Partial' : 'Completed', mode, outcome: conclaveOutcome });
    // Record Conclave model outcomes into domainElo ONLY when learning is enabled
    // and never award a win to a synthesis provider that did not actually synthesize.
    try {
      if (learningAllowed && typeof runtime.store?.recordDomainOutcome === 'function') {
        const domain = (typeof runtime.classifyTaskDomain === 'function' ? runtime.classifyTaskDomain(task) : null) || 'general';
        const seenProviders = new Set();
        for (const e of blackboard) {
          if (e.providerId && !seenProviders.has(e.providerId)) {
            seenProviders.add(e.providerId);
            runtime.store.recordDomainOutcome({ domain, providerId: e.providerId, outcome: e.ok ? 'win' : 'loss' });
          }
        }
        for (const fp of (synth.failedProviders || [])) {
          if (fp && !seenProviders.has(fp)) {
            seenProviders.add(fp);
            runtime.store.recordDomainOutcome({ domain, providerId: fp, outcome: 'loss' });
          }
        }
        if (synth.synthesized && synth.providerId && !seenProviders.has(synth.providerId)) {
          runtime.store.recordDomainOutcome({ domain, providerId: synth.providerId, outcome: 'win' });
        }
      }
    } catch {}
    if (learningAllowed) {
      try { runtime.autoLearnFromTask?.(taskId); } catch {}
    }
    return { ok: true, outcome: conclaveOutcome, task: finished, conclaveRunId, blackboard, text: synth.text };
  } catch (err) {
    const aborted = signal?.aborted || err?.code === 'cancelled';
    const budgetExhausted = err?.code === 'CALL_BUDGET' || err?.code === 'CREW_BUDGET';
    const nextStatus = aborted ? 'paused' : budgetExhausted ? 'paused_budget' : 'failed';
    runtime.store.updateTask(taskId, current => {
      if (current.status !== 'cancelled') {
        current.status = nextStatus;
        current.blocker = aborted ? null : { code: err?.code || 'CONCLAVE_FAILED', message: err?.message || 'Conclave run failed.' };
      }
      return current;
    }, 'task.status', { status: nextStatus, conclaveRunId, ...(aborted ? {} : { error: err?.message }) });
    throw err;
  } finally {
    if (activeMap.size === 0) runtime.activeSubagents.delete(taskId);
    runtime._conclaveRuns.delete(taskId);
    runtime._liveTurn.delete(taskId);
    try { runtime._promotePendingProviders?.(taskId); } catch {}
  }
}
