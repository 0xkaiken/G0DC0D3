/* Request-anchored completion ledger and canonical journal-derived task status view. */

const DELIVERABLE_FILE_RE = /\b([A-Za-z0-9._/-]+\.(?:md|mjs|js|ts|tsx|jsx|py|rs|go|json|yaml|yml|toml|html|css|sh|sql))\b/g;
const RESEARCH_INTENT_RE = /\b(?:research|investigate|audit|analy[sz]e|explain|summari[sz]e|compare|inspect|trace|explore|review|find out|what is|how does|why does)\b/i;
const DELIVERABLE_INTENT_RE = /\b(?:write|create|build|implement|fix|edit|patch|refactor|generate|produce|deliver|add tests?|readme)\b/i;

function normalizePath(p) {
  return String(p || '').trim().replace(/^\.\//, '');
}

/** Extract explicit required deliverables from the owner's objective, constraints, and checks. */
export function buildInitialCompletionLedger(task) {
  const objective = String(task?.objective || '');
  const constraints = Array.isArray(task?.constraints) ? task.constraints.filter(c => typeof c === 'string') : [];
  const followups = Array.isArray(task?.followups) ? task.followups.map(f => String(f?.message || '')) : [];
  const combined = [objective, ...constraints, ...followups.slice(-3)].join('\n');

  const deliverables = [];
  const seen = new Set();
  const addDeliverable = (id, label, kind, target = null) => {
    const key = `${kind}:${id.toLowerCase()}`;
    if (seen.has(key) || deliverables.length >= 12) return;
    seen.add(key);
    deliverables.push({ id, label, kind, target });
  };

  // Explicit file deliverables mentioned in objective/constraints (e.g. README.md, verify.test.mjs)
  for (const m of combined.matchAll(DELIVERABLE_FILE_RE)) {
    const raw = normalizePath(m[1]);
    if (!raw || raw.startsWith('http') || raw.includes('..')) continue;
    // Only treat as a required deliverable when the prompt/constraint asks to write/create/produce/update it
    const idx = m.index || 0;
    const windowText = combined.slice(Math.max(0, idx - 60), Math.min(combined.length, idx + raw.length + 40));
    if (/\b(?:write|create|produce|deliver|include|add|update|fix|edit|patch|must\s+(?:have|include|produce|run)|readme)\b/i.test(windowText)) {
      addDeliverable(raw, `Deliver ${raw}`, 'file', raw);
    }
  }

  // Explicit README requirement
  if (/\breadme\b/i.test(combined) && !deliverables.some(d => /^readme/i.test(d.id))) {
    addDeliverable('README.md', 'Deliver README.md', 'file', 'README.md');
  }

  // Explicit executable test requirement
  if (/\b(?:executable tests?|unit tests?|run tests?|node --test|pytest|npm test)\b/i.test(combined)) {
    addDeliverable('executable-tests', 'Run and pass executable tests', 'test', null);
  }

  // Configured acceptance checks
  if (Array.isArray(task?.checks)) {
    for (const chk of task.checks.slice(0, 6)) {
      const name = String(chk?.name || chk?.command || 'check').slice(0, 80);
      addDeliverable(`check:${name}`, `Pass check: ${name}`, 'check', name);
    }
  }

  const hasDeliverableIntent = deliverables.length > 0 || DELIVERABLE_INTENT_RE.test(combined) || Boolean(task?.checks?.length);
  const isPureResearch = !hasDeliverableIntent && (RESEARCH_INTENT_RE.test(combined) || task?.workspaceKind === 'conversation' || Boolean(task?.planMode));

  return {
    taskKind: isPureResearch ? 'research' : 'deliverable',
    requiredDeliverables: deliverables,
    completedRequirements: [],
    evidence: [],
    nextUnresolvedStep: deliverables[0]?.label || (isPureResearch ? 'Gather evidence and synthesize answer' : null),
  };
}

/** Recompute the compact completion ledger from the task contract + durable journal + operations. */
export function computeCompletionLedger(task, events = [], operations = []) {
  const base = buildInitialCompletionLedger(task);
  const completedSet = new Set();
  const completedRequirements = [];
  const evidence = [];

  const markComplete = (id, label, evKind, ref, detail, at) => {
    if (!completedSet.has(id)) {
      completedSet.add(id);
      completedRequirements.push({ id, label, at: at || null });
    }
    if (evidence.length < 12) {
      evidence.push({ kind: evKind, ref, detail: String(detail || '').slice(0, 160), at: at || null });
    }
  };

  const writtenPaths = new Set();
  let passedTestRun = false;
  let passedCheckEval = false;
  let observationCount = 0;

  for (const op of operations || []) {
    if (op?.status !== 'succeeded') continue;
    const name = op.name || '';
    const at = op.completedAt || op.updatedAt || op.createdAt || null;
    if (['repo.write', 'repo.patch', 'repo.move'].includes(name)) {
      const p = normalizePath(op.result?.path || op.result?.to || op.args?.path || op.args?.to);
      if (p) {
        writtenPaths.add(p);
        for (const req of base.requiredDeliverables) {
          if (req.kind === 'file' && (p.toLowerCase() === req.target.toLowerCase() || p.toLowerCase().endsWith(`/${req.target.toLowerCase()}`))) {
            markComplete(req.id, req.label, 'file', p, `${name} succeeded`, at);
          }
        }
      }
    } else if (name === 'process.run' && op.result?.exitCode === 0) {
      const cmd = String(op.args?.command || '');
      if (/\b(?:test|pytest|vitest|jest|mocha|cargo\s+test|go\s+test|node\s+--test)\b/i.test(cmd)) {
        passedTestRun = true;
        const testReq = base.requiredDeliverables.find(d => d.kind === 'test');
        if (testReq) {
          markComplete(testReq.id, testReq.label, 'check', cmd.slice(0, 80), 'exitCode=0', at);
        }
      }
    } else if (name === 'check.run' && op.result?.status === 'pass') {
      passedCheckEval = true;
      for (const req of base.requiredDeliverables) {
        if (req.kind === 'check') {
          markComplete(req.id, req.label, 'check', req.target || 'check.run', 'passed', at);
        }
      }
    } else if (name !== 'task.todo') {
      observationCount += 1;
    }
  }

  // Also honor independent evaluation.completed pass events
  for (const ev of events || []) {
    if (ev?.type === 'evaluation.completed' && ev.data?.status === 'pass') {
      passedCheckEval = true;
      for (const req of base.requiredDeliverables) {
        if (req.kind === 'check') {
          markComplete(req.id, req.label, 'check', req.target || 'evaluation', 'independent check passed', ev.time);
        }
      }
    }
  }

  // Research tasks establish progress through gathered observations without needing file writes
  if (base.taskKind === 'research' && observationCount > 0) {
    markComplete('research-evidence', 'Gather supporting research evidence', 'observation', `${observationCount} observations`, 'Research observations recorded', task?.progressState?.lastProgressAt || task?.updatedAt || null);
  }

  // If no explicit file deliverables were parsed on a deliverable task, still record written files as evidence
  if (writtenPaths.size > 0 && evidence.length < 12) {
    for (const p of writtenPaths) {
      if (evidence.some(e => e.kind === 'file' && e.ref === p)) continue;
      evidence.push({ kind: 'file', ref: p, detail: 'Modified workspace file', at: task?.updatedAt || null });
      if (evidence.length >= 12) break;
    }
  }

  const nextUnresolved = base.requiredDeliverables.find(req => !completedSet.has(req.id));
  const nextUnresolvedStep = nextUnresolved
    ? nextUnresolved.label
    : (base.taskKind === 'research' && observationCount === 0 ? 'Gather evidence and answer the request' : null);

  return {
    taskKind: base.taskKind,
    requiredDeliverables: base.requiredDeliverables,
    completedRequirements,
    evidence,
    nextUnresolvedStep,
    writtenFileCount: writtenPaths.size,
    passedTestRun,
    passedCheckEval,
    observationCount,
  };
}

/**
 * Derive a canonical, journal-backed status view that always agrees with what the runtime is doing:
 * currentAction, lastMeaningfulProgress, recoveryReason, blocker, and completionLedger.
 */
export function deriveTaskStatusView(task, { events = [], operations = [], liveRun = false, draining = false } = {}) {
  const status = String(task?.status || 'queued');
  const unresolvedOps = (operations || []).filter(op => !['succeeded', 'failed'].includes(op.status));
  const recentEvents = Array.isArray(events) ? events : [];

  // 1. Recovery reason from journal (most recent recovery.started, model.switched, or stall coaching)
  let recoveryReason = null;
  for (let i = recentEvents.length - 1; i >= 0; i--) {
    const ev = recentEvents[i];
    if (ev?.type === 'recovery.started') {
      recoveryReason = ev.data?.incident?.message || ev.data?.diagnosis || 'Recovery initiated';
      break;
    }
    if (ev?.type === 'model.switched') {
      recoveryReason = ev.data?.reason || `Switched provider to ${ev.data?.to || task?.providerId || 'fallback'}`;
      break;
    }
    if (ev?.type === 'recovery.coached') {
      recoveryReason = ev.data?.reason || 'Issued bounded coaching for repeated observations';
      break;
    }
  }

  // 2. Last meaningful progress from progressState or durable journal
  const ps = task?.progressState;
  let lastMeaningfulProgress = ps?.lastProgressSummary
    ? {
        kind: ps.lastProgressKind || 'observation',
        summary: ps.lastProgressSummary,
        call: ps.lastProgressCall || 0,
        at: ps.lastProgressAt || null,
      }
    : null;
  if (!lastMeaningfulProgress) {
    for (let i = recentEvents.length - 1; i >= 0; i--) {
      const ev = recentEvents[i];
      if (ev?.type === 'evaluation.completed' && ev.data?.status === 'pass') {
        lastMeaningfulProgress = { kind: 'verification', summary: 'Verification checks passed', call: task?.calls || 0, at: ev.time || null };
        break;
      }
      if (ev?.type === 'workspace.changed') {
        lastMeaningfulProgress = { kind: 'artifact', summary: 'Workspace files updated', call: task?.calls || 0, at: ev.time || null };
        break;
      }
      if (ev?.type === 'tool.completed' && ev.data?.name && ev.data.name !== 'task.todo') {
        lastMeaningfulProgress = { kind: 'observation', summary: `Completed ${ev.data.name}`, call: task?.calls || 0, at: ev.time || null };
        break;
      }
      if (ev?.type === 'model.response' && ev.data?.response?.type === 'message') {
        lastMeaningfulProgress = { kind: 'response', summary: 'Published assistant response', call: task?.calls || 0, at: ev.time || null };
        break;
      }
    }
  }

  // 3. Current action (guaranteed to agree with live runtime state + journal)
  let currentAction = 'Idle';
  const activeOp = unresolvedOps.at(-1);
  if (task?.pendingApproval) {
    currentAction = `Waiting for owner approval: ${task.pendingApproval.tool || 'tool'}`;
  } else if (status === 'completed') {
    currentAction = 'Completed';
  } else if (status === 'cancelled') {
    currentAction = 'Cancelled';
  } else if (status === 'paused_budget') {
    currentAction = `Paused at call budget (${task?.calls || 0}/${task?.policy?.maxCalls || 0})`;
  } else if (status === 'blocked') {
    currentAction = task?.blocker?.message || 'Blocked';
  } else if (status === 'waiting_input') {
    currentAction = task?.blocker?.message || 'Waiting for owner input';
  } else if (status === 'paused') {
    currentAction = draining ? 'Pausing (settling active work)' : 'Paused';
  } else if (status === 'verifying') {
    currentAction = 'Running independent verification checks';
  } else if (status === 'recovering') {
    currentAction = recoveryReason ? `Recovering: ${String(recoveryReason).slice(0, 120)}` : 'Recovering from incident';
  } else if (activeOp) {
    currentAction = `Executing ${activeOp.name || 'tool'}`;
  } else if (status === 'running' || liveRun) {
    currentAction = task?.liveFocus
      ? task.liveFocus
      : `Reasoning with ${task?.providerId || 'model'} (call ${task?.calls || 0})`;
  } else if (status === 'queued') {
    currentAction = 'Queued to run';
  }

  const blocker = task?.blocker
    ? { code: task.blocker.code || 'BLOCKED', message: String(task.blocker.message || 'Task blocked').slice(0, 400) }
    : (unresolvedOps.length > 0 && !['running', 'recovering', 'verifying'].includes(status)
        ? { code: 'OUTCOME_UNKNOWN', message: `${unresolvedOps.length} unresolved operation(s) require reconciliation.` }
        : null);

  const completionLedger = task?.completionLedger || computeCompletionLedger(task, recentEvents, operations);

  return {
    phase: status,
    currentAction,
    lastMeaningfulProgress,
    recoveryReason,
    blocker,
    unresolvedOperations: unresolvedOps.length,
    completionLedger,
  };
}
