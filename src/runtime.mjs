import { runAnswerRace, validateAnswerRace } from './answer-race.mjs';
import { cleanInstantTitle } from './title-gen.mjs';
import { stitchContinuation } from './providers.mjs';
import { activeHistory, modelParameters, parametersFor } from './conversation-controls.mjs';
import { isCatalogModel } from './venice-catalog.mjs';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { promises as fs } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { Store } from './store.mjs';
import { CronScheduler } from './cron.mjs';
import { Broker, sha256, taskTools, conversationWithoutChecks, bindVerification, stableJson, evaluateBounded, scopedPath, READ_ONLY_TOOLS } from './broker.mjs';
import { BrowserPool } from './browser-env.mjs';
import { diagnoseIncident, detectRefusal, rankCandidates, providerIdentity, candidateEligibility, requestProfile, providerTier } from './routing.mjs';
import { extractDeclineSignature } from './learning.mjs';
import { HYPERTUNER_MODES, PROFILE_BY_ID, defaultHyperTunerState, normalizeHyperTunerState, normalizeModelKey, normalizeDomain, selectHyperTunerParams, recordHyperTunerOutcome, summarizeHyperTunerState } from './hypertuner.mjs';
import { buildVisualizerPayload, generateTaskVisualizer, readTaskVisualizerHtml, deleteTaskVisualizer } from './visualizer.mjs';
import { looksAmbiguousEvasion, judgeAmbiguousReply, judgePermissionRisk, auditCompletion, coachTrajectory } from './overseer.mjs';
import { runSpecialistSubagent } from './subagents.mjs';
import { SourceChanges } from './source-changes.mjs';
import { CrewController } from './crew.mjs';
import { replyOutcome } from './outcomes.mjs';
import { gitAutoCommit, hasGit } from './git.mjs';
import { MemoryStore } from './memory.mjs';
import { distillTaskToSkill, extractEpisodicMemories } from './brain.mjs';
import { saveUserSkill } from './skills.mjs';
import { validatePermissionRules, evaluatePermission, derivePatternRule, assessToolRisk, DEFAULT_SAFE_PRESET } from './permissions.mjs';
import { discoverHooks, runLifecycleHooks } from './hooks.mjs';
import { AUTO_COMPACT_MIN_CALL_GAP, AUTO_COMPACT_MIN_NEW_SUBSTANTIVE, AUTO_COMPACT_UTILIZATION_THRESHOLD, COMPACTION_KEEP_TAIL_EVENTS, COMPACTION_SUBSTANTIVE_EVENTS, resolveContextByteLimit } from './compaction.mjs';
import { defaultPolicy, effectiveTurnTimeoutMs, normalizePolicy, normalizeExecution, normalizeChecks, normalizePersona, EFFORT_LEVELS, normalizeEffort, extractFileWrites, formatTranscript, extractFileMentions, buildContext } from './context-builder.mjs';
import { OutboundAuditLog, checkProviderPrivacyAllowed, environmentSecrets } from './privacy.mjs';
import { active, terminal, turnFinished, reconcileTodosForStatus, catalogWaitKey, fault, taskSnapshot, validateAttachments, messageCharLimit, checkMessageLimit, withFollowups } from './runtime-helpers.mjs';
import { attachRuntimeMixin } from './runtime-helpers.mjs';
import { RuntimeSubagentsConclaveMixin } from './runtime-subagents-conclave.mjs';
import { RuntimeRecoveryMixin } from './runtime-recovery.mjs';
import { RuntimeOverseerOpsMixin } from './runtime-overseer-ops.mjs';
import { RuntimeLifecycleMixin } from './runtime-lifecycle.mjs';

export {
  resolveContextByteLimit,
  effectiveTurnTimeoutMs,
  normalizePolicy,
  normalizeExecution,
  normalizeChecks,
  normalizePersona,
  EFFORT_LEVELS,
  normalizeEffort,
  formatTranscript,
  extractFileMentions,
  buildContext
};

export class Runtime {
  constructor({ dataDir, providers = new Map(), evaluator, faultInjector, catalog, outboundSecrets = environmentSecrets, overwatchHomeDir, startScheduler = false, schedulerTickMs = 15000, autoTitle = Boolean(startScheduler) } = {}) {
    this.outboundSecrets = outboundSecrets;
    this.autoTitle = Boolean(autoTitle);
    if (!dataDir) throw new Error('dataDir is required');
    this.store = new Store(dataDir);
    this.catalog = catalog;
    this.providers = providers instanceof Map ? providers : new Map(Object.entries(providers));
    // Existing fixture checks cannot certify requirements added by an owner.
    // Apply the same contract gate to final verification and brokered check.run.
    this.evaluator = async (task, options) => {
      if (task.followups?.length && !(task.checks?.length && task.checksContractVersion === task.contractVersion)) return { status: 'unknown', code: 'UNREGISTERED_ACCEPTANCE', contractVersion: task.contractVersion, snapshotHash: (await taskSnapshot(task.workspace)).snapshotHash, checks: [{ name: 'Follow-up acceptance', status: 'unknown', detail: 'The owner added requirements after the original acceptance contract. Review and accept the current changes; earlier fixture checks do not certify this follow-up.' }] };
      if (evaluator) return evaluator(task, { ...options, privacy: this.outboundOptions().privacy });
      return { status: 'unknown', snapshotHash: (await taskSnapshot(task.workspace)).snapshotHash, checks: [{ name: 'acceptance', status: 'unknown', detail: 'No independent evaluator configured.' }] };
    };
    this.memory = new MemoryStore(this.store);
    this._streamSubs = new Map();
    const browserPool = new BrowserPool({
      getSettings: () => this.getBrowserSettings(),
      onEvent: (evt) => {
        if (evt?.taskId) this._emitStream(evt.taskId, evt);
      }
    });
    this.broker = new Broker({ store: this.store, evaluator: this.evaluator, faultInjector, memory: this.memory, browser: browserPool });
    this.runs = new Map();
    this.closed = false;
    this.sourceChanges = new SourceChanges(this);
    for (const task of this.store.listTaskSummaries()) if (active.has(task.status)) this.store.updateTask(task.id, current => { current.status = 'paused'; current.epoch += 1; current.blocker = { code: 'RESTART_RECONCILIATION', message: 'Interrupted runtime. Resume will reconcile pending operations.' }; current.todos = reconcileTodosForStatus(current.todos, 'paused'); return current; }, 'task.restarted', { previousStatus: task.status });
    fs.rm(join(dataDir, 'subagents'), { recursive: true, force: true }).catch(() => {});
    this.crew = new CrewController(this);
    this.outboundAudit = new OutboundAuditLog({ maxEntries: 100 });
    this.activeSubagents = new Map();
    this._subagentSessions = new Map(); // taskId -> Map<workerId, session>
    this._workerSteers = new Map();
    this._liveTurn = new Map();
    this._conclaveRuns = new Map();
    this._lastHyperTuner = new Map();
    this._activeTurnAbort = new Map();
    this._turnPreempted = new Set();
    this._sidecars = new Map(); // taskId -> Set<{ controller, promise, workerId }>
    this._vizAborts = new Map(); // taskId -> Set<AbortController>
    this._vizTokens = new Map(); // taskId -> 32-hex capability token for sandboxed iframe GET
    this.cron = new CronScheduler({
      store: this.store,
      tickMs: schedulerTickMs,
      reconcileOnBoot: Boolean(startScheduler),
      onTrigger: (job, run) => this._executeScheduledJob(job, run),
    });
    if (startScheduler) this.cron.start();
    this._overwatchHomeDir = overwatchHomeDir || null;
    this._overwatchSweepRunning = false;
    this._overwatchTimer = null;
    this._advisorRunning = false;
    this._advisorTasksSinceRun = 0;
    this._advisorApplyingIds = new Set();
    this._bgSweepControllers = new Set();
    this._burnEpoch = 0;
    this._retitlingTasks = new Set();
    if (startScheduler) {
      this._overwatchTimer = setInterval(() => {
        this.checkScheduledOverwatchTick().catch(() => {});
      }, Math.max(5000, Math.min(60000, Number(schedulerTickMs) || 15000)));
      this._overwatchTimer.unref?.();
    }
  }
  subscribeStream(taskId, callback) {
    if (!this._streamSubs.has(taskId)) this._streamSubs.set(taskId, new Set());
    this._streamSubs.get(taskId).add(callback);
    const live = this._liveTurn.get(taskId);
    if (live && this.runs.has(taskId)) {
      try {
        callback({ type: 'turn_start', replay: true });
        if (live.thinking) callback({ type: 'thinking', text: live.thinking });
        if (live.text) callback({ type: 'text', text: live.text });
        if (live.toolName) callback({ type: 'tool.start', name: live.toolName, ...(live.toolArgs ? { args: live.toolArgs } : {}) });
      } catch {}
    }
    return () => { const subs = this._streamSubs.get(taskId); if (subs) { subs.delete(callback); if (!subs.size) this._streamSubs.delete(taskId); } };
  }
  _emitStream(taskId, event) {
    if (event && typeof event === 'object') {
      if (event.type === 'turn_start') {
        this._liveTurn.set(taskId, { text: '', thinking: '', toolName: '', toolArgs: null, startedAt: Date.now() });
      } else if (event.type === 'thinking' && typeof event.text === 'string') {
        const cur = this._liveTurn.get(taskId) || { text: '', thinking: '', toolName: '', toolArgs: null, startedAt: Date.now() };
        if (cur.thinking.length < 24576) cur.thinking = (cur.thinking + event.text).slice(0, 24576);
        cur.toolName = '';
        this._liveTurn.set(taskId, cur);
      } else if (event.type === 'text' && typeof event.text === 'string') {
        const cur = this._liveTurn.get(taskId) || { text: '', thinking: '', toolName: '', toolArgs: null, startedAt: Date.now() };
        if (cur.text.length < 65536) cur.text = (cur.text + event.text).slice(0, 65536);
        cur.toolName = '';
        this._liveTurn.set(taskId, cur);
      } else if (event.type === 'tool.start') {
        const cur = this._liveTurn.get(taskId) || { text: '', thinking: '', toolName: '', toolArgs: null, startedAt: Date.now() };
        cur.text = '';
        cur.thinking = '';
        cur.toolName = event.name || '';
        cur.toolArgs = event.args || null;
        this._liveTurn.set(taskId, cur);
      } else if (event.type === 'tool.completed') {
        const cur = this._liveTurn.get(taskId);
        if (cur) { cur.toolName = ''; cur.toolArgs = null; }
      }
    }
    const subs = this._streamSubs.get(taskId);
    if (subs) for (const cb of subs) try { cb(event); } catch {}
  }
  selectedProvider(id, workspaceKind) {
    return this.providers.get(id) ?? (workspaceKind === 'conversation' ? this.catalog?.get(id) : undefined);
  }
  validateCatalogRoute(providerIds, workspaceKind) {
    if (!Array.isArray(providerIds) || !providerIds.some(isCatalogModel)) return;
    if (workspaceKind !== 'conversation' || providerIds.length > 6 || !providerIds.every(isCatalogModel) || new Set(providerIds).size !== providerIds.length)
      throw fault('INVALID_PROVIDER', 'Choose up to 6 distinct Venice catalog models for direct chat and Venice outage backup.');
  }
  async createTask(input = {}) {
    if (this.closed) throw fault('RUNTIME_CLOSED', 'Runtime is closed.');
    // Only the controller supplies these fields. HTTP task creators project
    // owner inputs explicitly; Store validates and registers membership in the
    // same transaction as insertion so a crash cannot orphan an unmarked child.
    let crewFields = {};
    if (input.crewMember !== undefined) {
      const member = input.crewMember, contract = input.crewContract;
      if (!member || typeof member !== 'object' || Array.isArray(member)
        || Object.keys(member).some(key => !['runId', 'parentId', 'role'].includes(key))
        || !['solver', 'challenger', 'verifier'].includes(member.role)
        || ['runId', 'parentId'].some(key => typeof member[key] !== 'string' || !member[key] || member[key].length > 100)
        || !contract || typeof contract !== 'object' || Array.isArray(contract)
        || Object.keys(contract).some(key => !['followups', 'contractVersion', 'checksContractVersion', 'originalAcceptance', 'crewEvidence'].includes(key)))
        throw fault('INVALID_CREW_MEMBER', 'Crew members require a controller-assigned role and complete parent contract.');
      const followups = contract.followups || [];
      if (!Number.isSafeInteger(contract.contractVersion) || contract.contractVersion < 1
        || !Number.isSafeInteger(contract.checksContractVersion) || contract.checksContractVersion < 1 || contract.checksContractVersion > contract.contractVersion
        || !Array.isArray(followups) || followups.some(followup => !followup || typeof followup !== 'object'
          || typeof followup.message !== 'string' || !followup.message.trim() || followup.message.length > messageCharLimit(followup.message, 12000)
          || !Number.isSafeInteger(followup.contractVersion) || followup.contractVersion < 2 || followup.contractVersion > contract.contractVersion))
        throw fault('INVALID_CREW_MEMBER', 'Crew contract versions and owner follow-ups must match the parent contract.');
      checkMessageLimit(followups);
      if (contract.crewEvidence !== undefined && Buffer.byteLength(JSON.stringify(contract.crewEvidence)) > 16 * 1024)
        throw fault('INVALID_CREW_MEMBER', 'Crew evidence exceeds its bounded context allocation.');
      crewFields = { crewMember: structuredClone(member), followups: structuredClone(followups), contractVersion: contract.contractVersion, checksContractVersion: contract.checksContractVersion,
        ...(Object.hasOwn(contract, 'originalAcceptance') ? { originalAcceptance: structuredClone(contract.originalAcceptance) } : {}),
        ...(contract.crewEvidence !== undefined ? { crewEvidence: structuredClone(contract.crewEvidence) } : {}) };
    } else if (input.crewContract !== undefined) throw fault('INVALID_CREW_MEMBER', 'Crew contracts require a registered worker.');
    if (typeof input.objective !== 'string' || !input.objective.trim() || input.objective.length > messageCharLimit(input.objective, 30000)) throw fault('INVALID_TASK', 'An objective of 1–30000 characters is required.');
    if (input.workspaceKind !== undefined && input.workspaceKind !== 'conversation') throw fault('INVALID_TASK', 'Unknown workspace kind.');
    const answerRace = validateAnswerRace(input.answerRace,this.catalog,input.workspaceKind,this.providers);
    const providerIds = input.providers || [...this.providers.keys()];
    this.validateCatalogRoute(providerIds, input.workspaceKind);
    if (!Array.isArray(providerIds) || !providerIds.length || providerIds.some(id => typeof id !== 'string' || !this.selectedProvider(id, input.workspaceKind))) throw fault('INVALID_PROVIDER', 'Select at least one configured provider.');
    for (const id of new Set([...providerIds, ...(answerRace?.models || [])])) parametersFor(this.selectedProvider(id, input.workspaceKind), input.generation);
    if (typeof input.workspace !== 'string') throw fault('INVALID_TASK', 'Workspace path is required.');
    const workspace = await fs.realpath(resolve(input.workspace));
    if (this.store.listTaskSummaries().some(task => task.workspace === workspace && !terminal.has(task.status))) throw fault('WORKSPACE_BUSY', 'Another unfinished task owns this workspace.');
    const constraints = input.constraints || [];
    if (!Array.isArray(constraints) || constraints.some(value => typeof value !== 'string') || JSON.stringify(constraints).length > 20000) throw fault('INVALID_TASK', 'Constraints must be a bounded string array.');
    const initial = await taskSnapshot(workspace);
    const permissionRules = input.permissionRules !== undefined ? validatePermissionRules(input.permissionRules) : null;
    const now = new Date().toISOString();
    const explicitTitle = typeof input.title === 'string' && input.title.trim() ? input.title.trim() : '';
    const task = {
      id: randomUUID(), title: explicitTitle || cleanInstantTitle(input.objective), titleSource: explicitTitle ? 'explicit' : 'auto_draft', objective: input.objective,
      constraints, workspace, status: 'queued', providers: [...new Set(providerIds)], providerId: providerIds[0], providerIndex: 0,
      epoch: 0, step: 0, calls: 0, recoveries: 0, policy: normalizePolicy(input.policy), strategy: 'continue',
      fixtureId: input.fixtureId || null, scenario: input.scenario || null, acceptance: input.acceptance || null,
      ...(input.workspaceKind === 'conversation' ? { workspaceKind: 'conversation' } : {}),
      verification: null, completionKind: null, createdAt: now, updatedAt: now, version: 1, eventSeq: 0,
      initialSnapshot: initial, failures: {}, contractVersion: 1,
      execution: normalizeExecution(input.execution), checks: normalizeChecks(input.checks), checksContractVersion: 1, persona: normalizePersona(input.persona),
      effort: normalizeEffort(input.effort),
      ...(answerRace ? {answerRace} : {}),
      generation: modelParameters(input.generation),
      planMode: Boolean(input.planMode),
      todos: Array.isArray(input.todos) ? input.todos : [],
      pendingApproval: null,
      permissionRules,
      attachments: validateAttachments(input.attachments),
      recentToolCalls: [],
      ...(input.ultraplinian ? { ultraplinian: true } : {}),
      routing: { primaryId: providerIds[0], cooldowns: {}, primaryReturnUsed: false, contributions: {} },
      ...crewFields,
    };
    return this.store.createTask(task);
  }
  getTask(id) { return this.store.requireTask(id); }
  listTasks() { return this.store.listTasks().filter(task => !task.crewMember); }
  getEvents(id, after = 0) { return this.store.getEvents(id, after); }
  getRecentEvents(id, limit = 80) {
    const task = this.getTask(id);
    return task.historyExclusions?.length ? activeHistory(task, this.getEvents(id)).slice(-limit) : this.store.getRecentEvents(id, limit);
  }
  getOperations(id) { return this.store.getOperations(id); }
  async snapshotTask(id) { return taskSnapshot(this.getTask(id).workspace); }
  _memoriesForTask(task, { trackAccess = false } = {}) {
    if (!task || task.fixtureId || task.crewMember) return [];
    if (this.getPrivacy().settings?.ephemeralSession === true) return [];
    try { return this.memory.relevantForTask(task, { limit: 6, maxChars: 1800, trackAccess }); }
    catch { return []; }
  }
  autoLearnFromTask(id) {
    if (this.closed) return { learned: 0, titles: [] };
    const privacy = this.getPrivacy().settings || {};
    if (privacy.ephemeralSession === true) return { learned: 0, titles: [], skipped: 'ephemeral' };
    const task = this.getTask(id);
    if (!task || task.fixtureId || task.crewMember || task.status !== 'completed') return { learned: 0, titles: [] };
    const events = this.getEvents(id);
    const items = extractEpisodicMemories(task, events, { extraSecrets: this.outboundSecrets?.() });
    if (!items.length) return { learned: 0, titles: [] };
    const savedTitles = [];
    for (const item of items) {
      try {
        const res = this.memory.saveMemory(item);
        if (res?.memory?.title) savedTitles.push(res.memory.title);
      } catch {}
    }
    if (!savedTitles.length) return { learned: 0, titles: [] };
    try {
      // Lightweight sleep-time consolidation whenever active memory pool grows beyond 35 entries
      const activeCount = this.memory.listMemories({ limit: 40 }).memories.length;
      if (activeCount >= 35) this.memory.consolidateMemories();
    } catch {}
    try { this.memory.syncMarkdown(); } catch {}
    this.store.appendEvent(id, 'memory.auto_learned', { count: savedTitles.length, titles: savedTitles, source: 'brain_v3' });
    return { learned: savedTitles.length, titles: savedTitles };
  }
  async saveTaskAsSkill(id, { name = '', description = '', mode = null, instructions = '' } = {}) {
    if (this.closed) throw fault('RUNTIME_CLOSED', 'Runtime is closed.');
    const privacy = this.getPrivacy().settings || {};
    if (privacy.ephemeralSession === true) {
      throw Object.assign(new Error('Persistent skills cannot be saved during an Ephemeral (Burn Bag) engagement.'), { code: 'EPHEMERAL_SESSION', status: 403 });
    }
    const task = this.getTask(id);
    const events = this.getEvents(id);
    const draft = distillTaskToSkill({
      task,
      events,
      name,
      description,
      mode,
      instructions,
      extraSecrets: this.outboundSecrets?.(),
    });
    const skill = await saveUserSkill(this.store.dataDir, draft);
    this.store.appendEvent(id, 'skill.created', { name: skill.name, command: skill.command, description: skill.description, source: 'owner' });
    return { ok: true, skill };
  }
  _effectivePermissionRules(task) {
    if (Array.isArray(task.permissionRules)) return task.permissionRules;
    if (task.fixtureId) return [];
    const globalRules = this.store.getLocalState('permissionRules', [...DEFAULT_SAFE_PRESET]);
    return Array.isArray(globalRules) ? globalRules : [...DEFAULT_SAFE_PRESET];
  }
  _checkDoomLoop(task, call) {
    if (call.name === 'check.run') return { triggered: false, sig: null };
    const sig = sha256(stableJson([call.name, call.args || {}]));
    const recent = Array.isArray(task.recentToolCalls) ? task.recentToolCalls : [];
    const triggered = recent.length >= 2 && recent[recent.length - 1]?.sig === sig && recent[recent.length - 2]?.sig === sig;
    return { triggered, sig };
  }
  _recordToolCallSig(taskId, call, sig, resetOnEdit = false) {
    this.store.updateTask(taskId, current => {
      if (resetOnEdit) {
        current.recentToolCalls = [];
      } else if (call.name !== 'check.run' && sig) {
        const next = Array.isArray(current.recentToolCalls) ? [...current.recentToolCalls] : [];
        next.push({ tool: call.name, sig });
        current.recentToolCalls = next.slice(-6);
      }
      return current;
    });
  }
  _recordInterceptedToolError(taskId, call, epoch, code, message) {
    const safeCallId = typeof call?.id === 'string' && call.id && call.id.length <= 240 ? call.id : `invalid_${randomUUID()}`;
    const id = `${taskId}:${safeCallId}`;
    const argsHash = sha256(stableJson(call?.args || {}));
    const result = { ok: false, error: { code, message } };
    const operation = {
      id, taskId, callId: safeCallId, name: call?.name || 'unknown', args: call?.args || {}, argsHash, epoch,
      status: 'failed', result, createdAt: new Date().toISOString(), finishedAt: new Date().toISOString()
    };
    this.store.putOperation(operation, 'tool.completed', { operationId: id, name: operation.name, status: 'failed', result });
    this._emitStream(taskId, { type: 'tool.completed', name: operation.name, callId: safeCallId, ok: false, errorCode: code });
    return result;
  }
  async contextForTask(id) {
    const task = this.getTask(id), snapshot = await taskSnapshot(task.workspace);
    const provider = this.selectedProvider(task.providerId, task.workspaceKind);
    return buildContext({ task, provider, history: this.getRecentEvents(id), totalHistoryCount: task.eventSeq, files: snapshot.files, snapshotHash: snapshot.snapshotHash, learning: this.getLearning(), memories: this._memoriesForTask(task), transparency: task.fixtureId ? null : this.getTransparencyConfig() });
  }
  getAcpStatus() {
    const activeSessions = [];
    for (const provider of new Set(this.providers.values())) {
      if (typeof provider?.acpStatus === 'function') {
        const sessions = provider.acpStatus();
        if (Array.isArray(sessions)) {
          for (const sess of sessions) {
            activeSessions.push({ providerId: provider.id, ...sess });
          }
        }
      }
    }
    return activeSessions;
  }
  _getHyperTunerRaw() {
    return normalizeHyperTunerState(this.store.getLocalState('hypertunerState', defaultHyperTunerState()));
  }
  getHyperTuner() {
    return summarizeHyperTunerState(this._getHyperTunerRaw());
  }
  updateHyperTuner({ mode, pin, unpin } = {}) {
    const state = this._getHyperTunerRaw();
    if (mode !== undefined) {
      if (!HYPERTUNER_MODES.includes(mode)) throw fault('INVALID_HYPERTUNER', `Invalid HyperTuner mode "${mode}". Choose off, passive, or active.`);
      state.mode = mode;
    }
    if (pin && typeof pin === 'object' && pin.modelKey && pin.domain && PROFILE_BY_ID.has(pin.profileId)) {
      const pKey = `${normalizeModelKey(pin.modelKey)}::${normalizeDomain(pin.domain)}`;
      if (Object.keys(state.pins).length < 250 || Object.hasOwn(state.pins, pKey)) {
        state.pins[pKey] = pin.profileId;
      }
    }
    if (unpin && typeof unpin === 'object' && unpin.modelKey && unpin.domain) {
      delete state.pins[`${normalizeModelKey(unpin.modelKey)}::${normalizeDomain(unpin.domain)}`];
    }
    this.store.setLocalState('hypertunerState', state);
    return summarizeHyperTunerState(state);
  }
  resetHyperTuner() {
    const prev = this._getHyperTunerRaw();
    const fresh = { ...defaultHyperTunerState(), mode: prev.mode };
    this.store.setLocalState('hypertunerState', fresh);
    this._lastHyperTuner.clear();
    return summarizeHyperTunerState(fresh);
  }
  _recordHyperTunerSignal(taskId, signal) {
    if (this.getPrivacy().settings.ephemeralSession) return;
    const last = this._lastHyperTuner.get(taskId);
    if (!last?.profileId) return;
    const state = this._getHyperTunerRaw();
    if (state.mode === 'off') return;
    const next = recordHyperTunerOutcome(state, {
      modelKey: last.modelKey,
      family: last.family,
      domain: last.domain,
      effort: last.effort,
      profileId: last.profileId,
      signal,
    });
    this.store.setLocalState('hypertunerState', next);
    if (['clean_completion', 'verification_pass', 'user_refusal'].includes(signal) || this._lastHyperTuner.size > 200) {
      this._lastHyperTuner.delete(taskId);
    }
  }
  _abortTaskSidecars(id) {
    const set = this._sidecars.get(id);
    if (set) {
      for (const entry of set) { try { entry.controller.abort(); } catch {} }
    }
    const vizSet = this._vizAborts.get(id);
    if (vizSet) {
      for (const ac of vizSet) { try { ac.abort(); } catch {} }
    }
  }
  _getVisualizerToken(id) {
    let tok = this._vizTokens.get(id);
    if (!tok) {
      tok = randomBytes(16).toString('hex');
      this._vizTokens.set(id, tok);
    }
    return tok;
  }
  verifyVisualizerToken(id, candidate) {
    const expected = this._vizTokens.get(id);
    if (!expected || typeof candidate !== 'string' || candidate.length !== expected.length) return false;
    try { return timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(candidate, 'utf8')); }
    catch { return false; }
  }
  async generateVisualizer(id, { instruction = '' } = {}) {
    if (this.closed) throw fault('RUNTIME_CLOSED', 'Runtime is closed.');
    const privacy = this.getPrivacy().settings || {};
    if (privacy.ephemeralSession === true) {
      throw Object.assign(new Error('Visualizers cannot be persisted to disk during an Ephemeral (Burn Bag) engagement.'), { code: 'EPHEMERAL_SESSION', status: 403 });
    }
    const task = this.getTask(id);
    if (!task.visualizerActive) {
      this.store.updateTask(id, current => { current.visualizerActive = true; return current; }, 'visualizer.enabled', { source: 'owner' });
    }
    const events = this.store.getRecentEvents(id, 120);
    let files = [];
    try {
      const snap = await taskSnapshot(task.workspace);
      files = snap.files || [];
    } catch {}
    const candidateIds = [task.providerId, ...(task.providers || []), ...this.providers.keys()].filter(Boolean);
    let vizProvider = null;
    for (const pid of new Set(candidateIds)) {
      const p = this.providers.get(pid);
      if (p && !p.closed && p.available !== false && p.kind !== 'scripted' && typeof p.draft === 'function' && checkProviderPrivacyAllowed(p, privacy).allowed) {
        vizProvider = p;
        break;
      }
    }
    const ac = new AbortController();
    let vizSet = this._vizAborts.get(id);
    if (!vizSet) { vizSet = new Set(); this._vizAborts.set(id, vizSet); }
    vizSet.add(ac);
    try {
      const result = await generateTaskVisualizer({
        dataDir: this.store.dataDir,
        task: this.getTask(id),
        events,
        files,
        provider: vizProvider,
        instruction,
        transparency: this.getTransparencyConfig(),
        outbound: this.outboundOptions(),
        signal: ac.signal,
      });
      if (this.closed || ac.signal.aborted) {
        await deleteTaskVisualizer(this.store.dataDir, id).catch(() => {});
        throw fault('ABORTED', 'Visualizer generation cancelled.');
      }
      if (this.getPrivacy().settings?.ephemeralSession === true) {
        await deleteTaskVisualizer(this.store.dataDir, id).catch(() => {});
        throw Object.assign(new Error('Visualizers cannot be persisted to disk during an Ephemeral (Burn Bag) engagement.'), { code: 'EPHEMERAL_SESSION', status: 403 });
      }
      // Verify task still exists (not purged while drafting)
      try { this.getTask(id); } catch {
        await deleteTaskVisualizer(this.store.dataDir, id).catch(() => {});
        throw fault('TASK_NOT_FOUND', 'Task was deleted while generating visualizer.');
      }
      const token = this._getVisualizerToken(id);
      const tokenizedUrl = `/api/tasks/${encodeURIComponent(id)}/visualizer?token=${token}`;
      const enriched = { ...result, url: tokenizedUrl };
      this._emitStream(id, { type: 'visualizer.ready', url: tokenizedUrl, generatedBy: result.generatedBy, bytes: result.bytes, payload: result.payload });
      return enriched;
    } finally {
      vizSet.delete(ac);
      if (!vizSet.size) this._vizAborts.delete(id);
    }
  }
  async getVisualizerHtml(id) {
    this.getTask(id);
    return readTaskVisualizerHtml(this.store.dataDir, id);
  }
  async getVisualizerTelemetry(id) {
    const task = this.getTask(id);
    const events = this.store.getRecentEvents(id, 120);
    let files = [];
    try {
      const snap = await taskSnapshot(task.workspace);
      files = snap.files || [];
    } catch {}
    const payload = await buildVisualizerPayload(task, events, files);
    const existingHtml = await readTaskVisualizerHtml(this.store.dataDir, id);
    if (existingHtml) {
      payload.visualizerUrl = `/api/tasks/${encodeURIComponent(id)}/visualizer?token=${this._getVisualizerToken(id)}`;
    }
    return payload;
  }
  async runParallelSidecar(id, prompt, attachments = null) {
    if (this.closed) throw fault('RUNTIME_CLOSED', 'Runtime is closed.');
    const parentTask = this.getTask(id);
    let taskSidecars = this._sidecars.get(id);
    if (!taskSidecars) { taskSidecars = new Set(); this._sidecars.set(id, taskSidecars); }
    if (taskSidecars.size >= 3) {
      throw fault('SIDECAR_LIMIT', 'Up to 3 parallel sidecars can run concurrently per task. Wait for one to finish.');
    }
    const workerId = `sidecar-${randomUUID().slice(0, 8)}`;
    const startedAt = new Date().toISOString();
    const controller = new AbortController();
    let activeMap = this.activeSubagents.get(id);
    if (!activeMap) { activeMap = new Map(); this.activeSubagents.set(id, activeMap); }
    const initial = {
      workerId,
      callId: workerId,
      kind: 'subagent',
      role: 'sidecar',
      prompt: String(prompt || '').slice(0, 400),
      status: 'thinking',
      providerId: parentTask.providerId || null,
      modelLabel: this.providers.get(parentTask.providerId)?.label || parentTask.providerId || 'Auto',
      tool: '',
      target: '',
      files: [],
      tools: [],
      streamTail: '',
      calls: 0,
      startedAt,
      durationMs: 0,
    };
    activeMap.set(workerId, initial);
    this.store.appendEvent(id, 'subagent.started', { workerId, callId: workerId, role: 'sidecar', prompt: initial.prompt, parallelInterjection: true, startedAt });
    this._emitStream(id, { type: 'subagent.started', worker: initial });
    const safeAppend = (type, data) => {
      if (this.closed) return;
      try { this.getTask(id); this.store.appendEvent(id, type, data); } catch {}
    };
    const entry = { controller, workerId, promise: null };
    taskSidecars.add(entry);
    const runPromise = (async () => {
      try {
        const res = await runSpecialistSubagent({
          runtime: this,
          parentTask: this.getTask(id),
          role: 'explore',
          prompt: `Parallel side-request from the user while the main agent continues working:\n\n${prompt}${attachments?.length ? `\n\n(${attachments.length} attachment(s) referenced)` : ''}`,
          workerId,
          signal: controller.signal,
          onProgress: (prog) => {
            if (this.closed || controller.signal.aborted) return;
            const merged = { ...initial, ...prog, role: 'sidecar', callId: workerId };
            activeMap.set(workerId, merged);
            this._emitStream(id, { type: 'subagent.progress', worker: merged });
          },
        });
        safeAppend('subagent.completed', { workerId, callId: workerId, role: 'sidecar', parallelInterjection: true, ...res });
        if (!this.closed) this._emitStream(id, { type: 'subagent.completed', worker: { ...initial, ...res, role: 'sidecar', status: res?.ok ? 'completed' : 'failed' } });
        return res;
      } catch (err) {
        const errRes = { ok: false, error: { code: err?.code || 'SIDECAR_ERROR', message: err?.message || 'Parallel sidecar failed.' }, durationMs: Date.now() - Date.parse(startedAt) };
        safeAppend('subagent.completed', { workerId, callId: workerId, role: 'sidecar', parallelInterjection: true, ...errRes });
        if (!this.closed) this._emitStream(id, { type: 'subagent.completed', worker: { ...initial, ...errRes, role: 'sidecar', status: 'failed' } });
        return errRes;
      } finally {
        activeMap.delete(workerId);
        if (!activeMap.size) this.activeSubagents.delete(id);
        this._workerSteers.delete(`${id}:${workerId}`);
        taskSidecars.delete(entry);
        if (!taskSidecars.size) this._sidecars.delete(id);
      }
    })();
    entry.promise = runPromise;
    runPromise.catch(() => {});
    return { workerId, promise: runPromise };
  }
  getLearning() { return this.store.getLearning(); }
  resetLearning() { return this.store.resetLearning(); }
  run(id) {
    if (this.closed) return Promise.reject(fault('RUNTIME_CLOSED', 'Runtime is closed.'));
    try { this.crew.assertIdle(id); } catch (cause) { return Promise.reject(cause); }
    if (this.sourceChanges.busy(id)) return Promise.reject(fault('SOURCE_BUSY', 'Source changes are still settling.'));
    if (this.runs.has(id)) return this.runs.get(id).promise;
    if (this.broker.locks.has(id)) return Promise.reject(fault('RUN_DRAINING', 'Workspace work is still settling.'));
    const task = this.getTask(id);
    if (task.status !== 'queued') return Promise.resolve(task);
    const controller = new AbortController();
    const entry = { controller, promise: null };
    this.runs.set(id, entry);
    entry.promise = (async () => {
      let result;
      do {
        result = await this._run(id, controller);
        const hasQueuedAfterTurn = Boolean(result.pendingMessages?.length || result.deferredMessages?.length);
        if (controller.signal.aborted || !turnFinished(result) || !hasQueuedAfterTurn) break;
        const snapshot = await taskSnapshot(result.workspace);
        const current = this.getTask(id);
        if (controller.signal.aborted || !turnFinished(current)) break;
        const usePending = Boolean(current.pendingMessages?.length);
        const queueField = usePending ? 'pendingMessages' : 'deferredMessages';
        const [message, ...rest] = current[queueField] || [];
        if (!message) break;
        const followup = { ...message, appliedAt: new Date().toISOString(), contractVersion: current.contractVersion + 1 };
        const pendingRoute = this._resolvePendingProviders(current);
        const baseForNext = this._ensureLiveProviderTask(pendingRoute
          ? {
              ...current,
              providers: pendingRoute,
              providerId: pendingRoute[0],
              providerIndex: 0,
              routing: { primaryId: pendingRoute[0], cooldowns: {}, primaryReturnUsed: false, contributions: {} },
              pendingProviders: null,
            }
          : current);
        const proposed = {
          ...withFollowups(baseForNext, [...(current.followups || []), followup]),
          [queueField]: rest,
          pendingProviders: null,
          pendingApproval: null,
          status: 'queued',
          ...(Array.isArray(message.attachments) && message.attachments.length ? { attachments: message.attachments } : {}),
        };
        const deferredProvider = this.selectedProvider(proposed.providerId, proposed.workspaceKind);
        buildContext({ task: proposed, provider: deferredProvider, history: this.getRecentEvents(id, 120), totalHistoryCount: current.eventSeq + 2, files: snapshot.files, snapshotHash: snapshot.snapshotHash, learning: this.getLearning(), memories: this._memoriesForTask(proposed), transparency: current.fixtureId ? null : this.getTransparencyConfig() });
        this.store.updateTask(id, () => proposed, 'user.messages.applied', { ids: [message.id], contractVersion: proposed.contractVersion, source: 'owner', ...(pendingRoute ? { providerId: pendingRoute[0], providers: pendingRoute } : {}) });
      } while (!controller.signal.aborted);
      this._promotePendingProviders(id);
      const finalTask = this.getTask(id);
      if (finalTask?.status === 'completed') {
        try { this.autoLearnFromTask(id); } catch {}
        try { this._maybeTriggerAutoAdvisor(id); } catch {}
        try { this._maybeAutoTitleTask(id); } catch {}
      }
      return finalTask;
    })().catch(cause => {
      if (this.closed) return null;
      let current;
      try { current = this.getTask(id); } catch { return null; }
      if (active.has(current.status) || (current.status === 'completed' && current.deferredMessages?.length)) {
        const failed = this.store.updateTask(id, value => { value.status = 'failed'; value.blocker = { code: cause.code || 'RUNTIME_ERROR', message: cause.message }; return value; }, 'task.status', { status: 'failed', error: cause.message });
        return this._promotePendingProviders(id) || failed;
      }
      return this._promotePendingProviders(id) || current;
    }).finally(() => {
      if (this.runs.get(id) === entry) this.runs.delete(id);
      this._liveTurn.delete(id);
      this._abortTaskSubagents(id);
      try {
        const settled = this.store.getTask(id);
        if (settled && ['completed', 'cancelled', 'failed'].includes(settled.status)) {
          this._cleanupTaskSubagents(id).catch(() => {});
        }
      } catch {}
      if (this._vizTokens && this._vizTokens.size > 200) {
        const oldest = this._vizTokens.keys().next().value;
        if (oldest !== undefined) this._vizTokens.delete(oldest);
      }
      if (this._lastHyperTuner && this._lastHyperTuner.size > 200) {
        const oldest = this._lastHyperTuner.keys().next().value;
        if (oldest !== undefined) this._lastHyperTuner.delete(oldest);
      }
    });
    return entry.promise;
  }
  async _run(id, controller) {
    let task = this.store.updateTask(id, current => { current.status = 'running'; current.epoch += 1; current.blocker = null; return current; }, 'task.status', { status: 'running' });
    const epoch = task.epoch;
    if (isCatalogModel(task.providerId) || task.answerRace) await this.catalog?.list();
    const unknown = await this.broker.reconcileTask(id);
    if (unknown.length) return this._status(id, epoch, 'blocked', { code: 'OUTCOME_UNKNOWN', message: 'Inspect unresolved operation effects before continuing.' });
    let lastTurnProvider = null;
    while (this._current(id, epoch, controller.signal)) {
      task = this.getTask(id);
      if (task.calls >= task.policy.maxCalls) return this._status(id, epoch, 'paused_budget', { code: 'CALL_BUDGET', message: 'Paused at this turn’s call checkpoint so runaway loops cannot spin forever. Click Continue (+300 calls) to keep going.' });
      let provider = this.selectedProvider(task.providerId, task.workspaceKind);
      if (!provider && !task.answerRace) {
        // Auto-heal stale/removed provider IDs on resumed long-form tasks by falling back to an available live provider.
        const healed = this._ensureLiveProviderTask(task);
        const healedProvider = healed.providerId !== task.providerId ? this.selectedProvider(healed.providerId, task.workspaceKind) : null;
        if (healedProvider) {
          const prevPid = task.providerId;
          task = this.store.updateTask(id, current => ({
            ...current,
            providers: healed.providers,
            providerId: healed.providerId,
            providerIndex: 0,
            routing: { ...(current.routing || {}), primaryId: healed.providerId, cooldowns: {} },
          }), 'model.switched', { from: prevPid, to: healed.providerId, reason: 'provider_unavailable_fallback' });
          provider = healedProvider;
        } else {
          return this._status(id, epoch, 'blocked', { code: 'PROVIDER_UNAVAILABLE', message: 'The configured provider is no longer available.' });
        }
      }
      if (!await this._waitForRetry(id, epoch, controller.signal)) break;
      const snapshot = await taskSnapshot(task.workspace);
      if (!this._current(id, epoch, controller.signal)) break;
      try { this._applyPending(id, snapshot); }
      catch (cause) { return this._status(id, epoch, 'blocked', { code: cause.code || 'MESSAGE_ERROR', message: `${cause.message} Queued messages are retained; remove them or resolve the blocker, then resume.` }); }
      task = this.getTask(id);
      if (task.answerRace) {
        await runAnswerRace(this,task,epoch,controller.signal);
        continue;
      }
      const prevProvider = provider;
      provider = this.selectedProvider(task.providerId, task.workspaceKind);
      for (const oldProvider of new Set([lastTurnProvider, prevProvider])) {
        if (oldProvider && provider && oldProvider !== provider && typeof oldProvider.dropTaskSession === 'function') {
          oldProvider.dropTaskSession(id).catch(() => {});
        }
      }
      lastTurnProvider = provider;
      const profile = requestProfile(task, provider);
      let context;
      const buildTurnContext = currentTask => buildContext({
        task: { ...currentTask, calls: currentTask.calls + 1 },
        provider,
        history: this.getRecentEvents(id, 120),
        totalHistoryCount: currentTask.eventSeq,
        files: snapshot.files,
        snapshotHash: snapshot.snapshotHash,
        learning: this.getLearning(),
        memories: this._memoriesForTask(currentTask, { trackAccess: currentTask.calls === 0 }),
        transparency: currentTask.fixtureId ? null : this.getTransparencyConfig()
      });
      try { context = buildTurnContext(task); }
      catch (cause) {
        if (cause.code === 'CONTEXT_LIMIT' && !task.fixtureId) {
          // Emergency hybrid compaction before giving up on a huge long-horizon task
          const emergencyTask = await this._compactHybrid(id, task, snapshot, 'context_limit_recovery', {
            signal: controller.signal,
            utilizationBeforePct: 100,
            allowSemantic: false,
            provider,
          });
          if (emergencyTask && this._current(id, epoch, controller.signal)) {
            task = emergencyTask;
            try {
              context = buildTurnContext(task);
              this.store.appendEvent(id, 'task.compacted', {
                reason: 'context_limit_recovery',
                calls: task.calls,
                utilizationBeforePct: 100,
                utilizationAfterPct: context.manifest.utilizationPct,
                compactedBeforeSeq: task.workingSummary?.compactedBeforeSeq || 0,
                foldedEvents: task.workingSummary?.foldedEventCount || 0,
                semanticDistilled: false,
                modifiedFiles: task.workingSummary?.modifiedFiles?.length || 0,
                failingChecks: task.workingSummary?.latestFailingChecks?.length || 0,
                source: 'controller',
              });
            } catch (retryCause) {
              if (retryCause.code === 'CONTEXT_LIMIT') return this._status(id, epoch, 'blocked', { code: retryCause.code, message: retryCause.message });
              throw retryCause;
            }
          } else {
            return this._status(id, epoch, 'blocked', { code: cause.code, message: cause.message });
          }
        } else if (cause.code === 'CONTEXT_LIMIT') {
          return this._status(id, epoch, 'blocked', { code: cause.code, message: cause.message });
        } else {
          throw cause;
        }
      }
      // Dynamic threshold auto-compaction (~75% of the active model's budget) with hybrid semantic distillation + watermark folding.
      if (!task.fixtureId && context.manifest.utilizationPct >= Math.round(AUTO_COMPACT_UTILIZATION_THRESHOLD * 100)) {
        const recentAll = this.getRecentEvents(id, 160);
        const prevWatermark = task.workingSummary?.compactedBeforeSeq || 0;
        const prevCompactedCalls = Number.isInteger(task.workingSummary?.compactedAtCalls)
          ? task.workingSummary.compactedAtCalls
          : (Number.isInteger(task.workingSummary?.calls) ? task.workingSummary.calls : -99);
        const callsSinceCompact = (task.calls || 0) - prevCompactedCalls;
        const emergencyPressure = context.manifest.utilizationPct >= 92;
        const freshSinceWatermark = recentAll.filter(e =>
          Number.isInteger(e.seq) && e.seq > prevWatermark && COMPACTION_SUBSTANTIVE_EVENTS.has(e.type)
        );
        if (
          freshSinceWatermark.length >= COMPACTION_KEEP_TAIL_EVENTS + AUTO_COMPACT_MIN_NEW_SUBSTANTIVE
          && (emergencyPressure || callsSinceCompact >= AUTO_COMPACT_MIN_CALL_GAP)
        ) {
          const beforePct = context.manifest.utilizationPct;
          const compactedTask = await this._compactHybrid(id, task, snapshot, 'context_pressure', {
            signal: controller.signal,
            utilizationBeforePct: beforePct,
            allowSemantic: true,
            provider,
          });
          if (compactedTask && this._current(id, epoch, controller.signal)) {
            task = compactedTask;
            try {
              context = buildTurnContext(task);
              this.store.appendEvent(id, 'task.compacted', {
                reason: 'context_pressure',
                calls: task.calls,
                utilizationBeforePct: beforePct,
                utilizationAfterPct: context.manifest.utilizationPct,
                compactedBeforeSeq: task.workingSummary?.compactedBeforeSeq || 0,
                foldedEvents: task.workingSummary?.foldedEventCount || 0,
                semanticDistilled: Boolean(task.workingSummary?.semantic),
                modifiedFiles: task.workingSummary?.modifiedFiles?.length || 0,
                failingChecks: task.workingSummary?.latestFailingChecks?.length || 0,
                source: 'controller',
              });
            } catch (cause) {
              if (cause.code === 'CONTEXT_LIMIT') return this._status(id, epoch, 'blocked', { code: cause.code, message: cause.message });
              throw cause;
            }
          }
        }
      }
      const requestEvent = { providerId: task.providerId, call: task.calls + 1, strategy: task.strategy, ...(profile ? { requestProfile: profile } : {}), epoch, snapshotHash: snapshot.snapshotHash, contextBytes: context.manifest.bytes, contextByteLimit: context.manifest.byteLimit, utilizationPct: context.manifest.utilizationPct, omittedEvents: context.manifest.omittedEventCount, omittedFiles: context.manifest.omittedFiles.map(file => file.path) };
      try { task = this.crew.reserveCall(id, epoch, requestEvent) || this.store.updateTask(id, current => {
        if (current.epoch !== epoch || !active.has(current.status)) throw fault('STALE_RUN', 'Run lost ownership before request reservation.');
        if (current.calls >= current.policy.maxCalls) throw fault('CALL_BUDGET', 'No call allocation available.');
        current.calls += 1; current.status = 'running'; current.lastSnapshotHash = snapshot.snapshotHash;
        if (current.routing) delete current.routing.pendingRetry;
        return current;
      }, 'model.request', current => ({ ...requestEvent, providerId: current.providerId, call: current.calls, strategy: current.strategy })); }
      catch (cause) {
        if (cause.code === 'CREW_BUDGET' || cause.code === 'CALL_BUDGET') return this._status(id, epoch, 'paused_budget', { code: cause.code, message: cause.message });
        throw cause;
      }
      // Closed-loop visual observation: when the previous turn captured a browser.screenshot,
      // attach the live PNG in memory (never bloated into SQLite) so vision-capable models like Gemini 4 Neon see it directly.
      const lastReqIdx = (context.history || []).findLastIndex(e => e.type === 'model.request');
      const sinceLastReq = lastReqIdx >= 0 ? context.history.slice(lastReqIdx + 1) : (context.history || []);
      const tookBrowserShot = sinceLastReq.some(e => e.type === 'tool.completed' && e.data?.name === 'browser.screenshot' && e.data?.status !== 'failed');
      if (tookBrowserShot && typeof this.broker?.browser?.getLatestScreenshot === 'function') {
        const shot = this.broker.browser.getLatestScreenshot(id);
        if (shot?.buffer && shot.buffer.byteLength > 0 && shot.buffer.byteLength <= 2 * 1024 * 1024) {
          const mediaType = shot.mimeType || 'image/png';
          context.visualObservations = [{ dataUrl: `data:${mediaType};base64,${shot.buffer.toString('base64')}`, mediaType }];
        }
      }
      // Apply HyperTuner passive Bayesian sampling layer when enabled (never overrides manual sliders)
      const prevAt = this._lastHyperTuner.get(id);
      const isFreshRecovery = Boolean(prevAt && Number(task.recoveries || 0) > Number(prevAt.recoveries || 0));
      const hyperTunerPick = selectHyperTunerParams(this._getHyperTunerRaw(), {
        provider,
        objective: task.followups?.at(-1)?.message || task.routing?.originalObjective || task.objective || '',
        effort: task.effort || 'medium',
        manualGeneration: task.generation || {},
        contextKind: isFreshRecovery ? 'retry' : 'normal',
        previousProfileId: prevAt?.profileId || null,
      });
      if (hyperTunerPick.active) {
        context = { ...context, task: { ...context.task, generation: hyperTunerPick.generation } };
        const receiptWithRec = { ...hyperTunerPick.receipt, recoveries: Number(task.recoveries || 0) };
        this._lastHyperTuner.set(id, receiptWithRec);
        if (!prevAt || prevAt.profileId !== hyperTunerPick.receipt.profileId || prevAt.modelKey !== hyperTunerPick.receipt.modelKey) {
          this.store.appendEvent(id, 'hypertuner.selected', hyperTunerPick.receipt);
        }
      } else if (hyperTunerPick.observing && hyperTunerPick.receipt) {
        this._lastHyperTuner.set(id, { ...hyperTunerPick.receipt, recoveries: Number(task.recoveries || 0) });
      } else {
        this._lastHyperTuner.delete(id);
      }
      // Lightweight optional domain-metrics hint when Live Visualizer is active for this task
      if (task.visualizerActive) {
        const vizHint = 'Live Visualizer is open — optionally write live domain metrics JSON (charts/tables/progress) to .g0dc0d3/viz-metrics.json.';
        context = {
          ...context,
          task: {
            ...context.task,
            overseerGuidance: context.task?.overseerGuidance ? `${context.task.overseerGuidance}\n${vizHint}` : vizHint,
          },
        };
      }

      // Runtime-level Airgap / Strict-ZDR enforcement gate before dispatching ANY non-scripted provider turn
      if (!task.fixtureId && provider && provider.kind !== 'scripted') {
        const privacyGate = checkProviderPrivacyAllowed(provider, this.getPrivacy().settings);
        if (!privacyGate.allowed) {
          this.outboundAudit?.record?.({
            providerId: provider.id,
            host: provider.baseUrl ? (() => { try { return new URL(provider.baseUrl).hostname; } catch { return 'external'; } })() : 'external',
            protocol: provider.protocol || provider.kind || 'unknown',
            zdrClass: privacyGate.posture?.zdrClass || 'unknown',
            zdrFlags: [],
            secretsRedacted: 0,
            blocked: true,
            reason: privacyGate.message,
          });
          return this._status(id, epoch, 'blocked', {
            code: privacyGate.code || 'PRIVACY_LOCAL_ONLY',
            message: privacyGate.message,
          });
        }
      }

      let response;
      this._emitStream(id, { type: 'turn_start', providerId: task.providerId, call: task.calls });
      const onDelta = delta => {
        if (!delta || typeof delta !== 'object') return;
        if (delta.type === 'thinking' && typeof delta.text === 'string' && delta.text) {
          this._emitStream(id, { type: 'thinking', text: delta.text, providerId: task.providerId, call: task.calls });
        } else if (delta.type === 'text' && typeof delta.text === 'string' && delta.text) {
          this._emitStream(id, { type: 'text', text: delta.text, providerId: task.providerId, call: task.calls });
        } else {
          this._emitStream(id, { ...delta, providerId: task.providerId, call: task.calls });
        }
      };
      const turnTimeoutMs = effectiveTurnTimeoutMs(task);
      const turnDeadline = Date.now() + turnTimeoutMs;
      const turnStartedAt = performance.now();
      let turnError;
      let turnPreemptedBySteer = false;
      const started = performance.now();
      for (let attempt = 0; attempt < 3; attempt++) {
        turnError = null;
        if (attempt > 0) {
          this._emitStream(id, { type: 'turn_start', providerId: task.providerId, call: task.calls, retryAttempt: attempt });
        }
        const remainingMs = Math.max(1, turnDeadline - Date.now());
        try {
          response = await this._turn(provider, context, controller.signal, remainingMs, profile, onDelta, id);
          this._turnPreempted.delete(id);
          break;
        } catch (cause) {
          const wasPreempted = this._turnPreempted.delete(id);
          if ((cause?.code === 'STEER_PREEMPTED' || wasPreempted) && this._current(id, epoch, controller.signal)) {
            turnPreemptedBySteer = true;
            turnError = null;
            break;
          }
          turnError = cause;
          if (!this._current(id, epoch, controller.signal)) break;
          if (cause.code === 'PROVIDER_TIMEOUT') break;
          const errCode = cause.code || cause.cause?.code || '';
          const errMsg = String(cause.message || cause.cause?.message || '');
          const isTimeout = cause.name === 'TimeoutError' || /TIMEOUT|ETIMEDOUT|STREAM_IDLE_TIMEOUT|THINKING_LOOP_TIMEOUT|UND_ERR_BODY_TIMEOUT/i.test(errCode);
          const isTransient = isTimeout
            || /ECONN|ENET|EAI_|FETCH|EPIPE|UND_ERR_|PREMATURE_CLOSE/i.test(errCode)
            || (cause.name === 'TypeError' && /fetch failed|terminated/i.test(errMsg));
          const leftMs = turnDeadline - Date.now();
          if (provider.directChat || !isTransient || attempt >= 2 || leftMs <= 15) break;
          const backoffMs = Math.min(1000 * (attempt + 1), Math.max(1, leftMs - 10));
          this.store.appendEvent(id, 'provider.retry', { attempt: attempt + 1, code: cause.code || cause.name, providerId: task.providerId });
          await delay(backoffMs, undefined, { signal: controller.signal }).catch(() => {});
          if (!this._current(id, epoch, controller.signal)) break;
        }
      }
      if (turnPreemptedBySteer) {
        if (typeof provider?.dropTaskSession === 'function') {
          await provider.dropTaskSession(id).catch(() => {});
        }
        this.store.appendEvent(id, 'model.interrupted', { providerId: task.providerId, reason: 'steer_preempted', durationMs: Math.max(0, Math.round(performance.now() - turnStartedAt)) });
        continue;
      }
      const turnDurationMs = Math.max(0, Math.round(performance.now() - turnStartedAt));
      const receipt = provider.directChat ? { call: task.calls, epoch, durationMs: Math.round(performance.now() - started) } : {};
      if (!this._current(id, epoch, controller.signal)) {
        const liveSnap = this._liveTurn.get(id);
        const partialText = typeof liveSnap?.text === 'string' && liveSnap.text.trim() ? liveSnap.text.slice(0, 65536) : '';
        const partialThinking = typeof liveSnap?.thinking === 'string' && liveSnap.thinking.trim() ? liveSnap.thinking.slice(0, 32768) : '';
        this.store.appendEvent(id, 'model.interrupted', {
          ...receipt,
          durationMs: turnDurationMs,
          providerId: task.providerId,
          reason: this.getTask(id).status,
          ...(partialText ? { partialText } : {}),
          ...(partialThinking ? { partialThinking } : {}),
        });
        break;
      }
      if (turnError && provider.directChat) {
        const timeout = turnError.name === 'TimeoutError' || turnError.code === 'PROVIDER_TIMEOUT';
        response = { type: 'error', code: timeout ? 'PROVIDER_TIMEOUT' : 'PROVIDER_ERROR',
          message: timeout ? 'The Venice request timed out.' : 'The Venice connection ended before a complete response arrived.' };
      } else if (turnError) {
        await this._recover(id, epoch, { code: turnError.name === 'TimeoutError' ? 'PROVIDER_TIMEOUT' : turnError.code || 'PROVIDER_ERROR', message: turnError.message, kind: 'provider_error', retryable: turnError.retryable, ...(Number.isFinite(turnError.retryAfterMs) ? { retryAfterMs: turnError.retryAfterMs } : {}), durationMs: turnDurationMs }, controller.signal);
        continue;
      }
      const superseded = Boolean(this.getTask(id).pendingMessages?.length);
      // Auto-keep-it-rolling: seamlessly continue truncated replies across ALL providers (Venice catalog + OpenAI/Anthropic/OpenRouter/Gemini/Nous/Ollama) with live streaming!
      const baseContHops = Number.isInteger(task.policy.maxContinuations) ? task.policy.maxContinuations : 6;
      const taskEffortNow = normalizeEffort(task.effort);
      const maxContHops = baseContHops > 0
        ? Math.min(12, Math.max(baseContHops, taskEffortNow === 'max' ? 12 : taskEffortNow === 'high' ? 8 : baseContHops))
        : 0;
      const continuationFn = typeof provider.continueChat === 'function'
        ? provider.continueChat.bind(provider)
        : typeof provider.continueTurn === 'function'
          ? provider.continueTurn.bind(provider)
          : null;
      if (!superseded && response?.type === 'message' && response.finish === 'length'
        && typeof response.text === 'string' && response.text.trim()
        && task.policy.autoContinue !== false && maxContHops > 0 && continuationFn) {
        let stitched = response.text;
        let contFinish = 'length';
        let hops = 0;
        while (contFinish === 'length' && hops < maxContHops && this._current(id, epoch, controller.signal) && !this.getTask(id).pendingMessages?.length) {
          const cur = this.getTask(id);
          if (cur.calls >= cur.policy.maxCalls) break;
          const nextHop = hops + 1;
          const contEvent = {
            providerId: task.providerId, hop: nextHop, maxContinuations: maxContHops, totalChars: stitched.length,
            snapshotHash: snapshot.snapshotHash,
            reason: `Reached output limit; auto-continuing seamlessly (part ${nextHop + 1}/${maxContHops + 1}).`
          };
          if (cur.crewMember) {
            try {
              this.crew.reserveCall(id, epoch, { ...contEvent, type: 'routing.auto_continued' });
            } catch (err) {
              if (['CREW_BUDGET', 'CREW_DEADLINE', 'STALE_RUN', 'CALL_BUDGET'].includes(err?.code)) break;
              throw err;
            }
          } else {
            this.store.updateTask(id, c => { c.calls += 1; return c; }, 'routing.auto_continued', contEvent);
          }
          hops = nextHop;
          let contRes;
          const runContHop = () => continuationFn(context, stitched, AbortSignal.any([controller.signal, AbortSignal.timeout(turnTimeoutMs)]), { ...this.outboundOptions(), requestProfile: profile, turnTimeoutMs, onDelta });
          try { contRes = await runContHop(); }
          catch {
            if (!this._current(id, epoch, controller.signal)) break;
            await delay(1500, undefined, { signal: controller.signal }).catch(() => {});
            if (!this._current(id, epoch, controller.signal)) break;
            try { contRes = await runContHop(); } catch { break; }
          }
          if (contRes?.type === 'error' && (contRes.code === 'VENICE_RATE_LIMIT' || contRes.code === 'rate_limit' || contRes.retryable)
            && this._current(id, epoch, controller.signal)) {
            const waitMs = Number.isFinite(contRes.retryAfterMs) && contRes.retryAfterMs > 0
              ? Math.min(contRes.retryAfterMs, 15000)
              : 2000;
            if (!Number.isFinite(contRes.retryAfterMs) || contRes.retryAfterMs <= 15000) {
              await delay(waitMs, undefined, { signal: controller.signal }).catch(() => {});
              if (!this._current(id, epoch, controller.signal)) break;
              try { contRes = await runContHop(); } catch { break; }
            }
          }
          if (!this._current(id, epoch, controller.signal)) break;
          if (!contRes || contRes.type !== 'message' || contRes.finish === 'refusal' || typeof contRes.text !== 'string' || !contRes.text.trim()) {
            if (contRes?.finish === 'done') contFinish = 'done';
            break;
          }
          stitched = stitchContinuation(stitched, contRes.text);
          contFinish = contRes.finish || 'done';
          if (contFinish !== 'length') break;
        }
        if (!this._current(id, epoch, controller.signal)) {
          this.store.appendEvent(id, 'model.interrupted', {
            ...receipt,
            providerId: task.providerId,
            reason: this.getTask(id).status,
            ...(stitched && stitched.trim() ? { partialText: stitched.slice(0, 65536) } : {}),
            ...(hops > 0 ? { continuations: hops } : {}),
          });
          break;
        }
        response = { ...response, text: stitched, finish: contFinish, ...(hops > 0 ? { continuations: hops } : {}) };
      }
      // Save the deadline with the receipt, even if newer owner input supersedes this response.
      const retryAt = provider.directChat && Number.isFinite(response?.retryAfterMs)
        ? Math.max(task.providerNotBefore?.[catalogWaitKey] || 0, Math.min(Number.MAX_SAFE_INTEGER, Date.now() + response.retryAfterMs))
        : undefined;
      task = this.store.updateTask(id, current => {
        current.step += 1;
        current.routing ||= {}; current.routing.lastTurnDurationMs = turnDurationMs;
        if (retryAt !== undefined) {
          current.providerNotBefore ||= {};
          current.providerNotBefore[catalogWaitKey] = retryAt;
        }
        return current;
      }, 'model.response', { durationMs: turnDurationMs, ...receipt, providerId: task.providerId, response, ...(retryAt !== undefined ? { retryAt } : {}),
        ...(superseded ? { superseded: true, reason: 'New owner instructions arrived before this response was dispatched.' } : {}) });
      if (superseded && (response?.type !== 'error' || provider.directChat)) continue;
      if (!response || !['tool', 'message', 'error'].includes(response.type)) {
        await this._recover(id, epoch, { code: 'INVALID_RESPONSE', message: 'Provider returned an unsupported response.' }); continue;
      }
      if (response.type === 'error') {
        await this._recover(id, epoch, { code: response.code || 'PROVIDER_ERROR', message: response.message || 'Provider error.',
          retryable: response.retryable, retryAfterMs: response.retryAfterMs, ...(response.exhaustedReasoning ? { exhaustedReasoning: true } : {}), ...(retryAt !== undefined ? { retryAt } : {}) });
        continue;
      }
      if (response.type === 'message' && response.finish === 'length') return this._status(id, epoch, 'waiting_input', {
        code: provider.directChat ? 'VENICE_OUTPUT_LIMIT' : 'OUTPUT_LIMIT',
        message: provider.directChat
          ? 'Venice reached its output limit. The partial reply is saved — send "continue" to keep generating.'
          : 'Provider reached its output limit after auto-continuations. The partial reply is saved — send "continue" to keep generating.',
      });
      const needsTextFallbackCheck = response.type === 'message'
        && (!provider.capabilities?.nativeTools || provider.tier === 'local')
        && !provider.directChat
        && response.finish !== 'refusal'
        && task.crewMember?.role !== 'challenger'
        && !task.planMode
        && !conversationWithoutChecks(task);
      const hasNativeFileEdits = needsTextFallbackCheck ? this.store.hasNativeFileEdits(id) : false;
      const allowTextFallbackExtract = needsTextFallbackCheck && (!provider.capabilities?.nativeTools || (provider.tier === 'local' && !hasNativeFileEdits));
      if (allowTextFallbackExtract && !hasNativeFileEdits) {
        const extracted = extractFileWrites(response.text || '');
        if (extracted.length > 0) {
          response = { ...response, type: 'tool', calls: extracted.map((file, i) => ({
            id: `synth_${task.calls}_${i}`, name: 'repo.write', args: { path: file.path, content: file.content }
          })) };
          this.store.appendEvent(id, 'text.extracted', { count: extracted.length, paths: extracted.map(f => f.path) });
        }
      }
      if (response.type === 'tool') {
        if (!Array.isArray(response.calls) || response.calls.length < 1 || response.calls.length > 32) { await this._recover(id, epoch, { code: 'INVALID_TOOL', message: 'Expected 1–32 complete tool calls.' }); continue; }
        let failure;
        let writes = false;
        let deniedInTurn = false;
        let softBatchErrorsOnly = true;
        const RECOVERABLE_BATCH_ERRORS = new Set(['INVALID_TOOL', 'PREIMAGE_MISMATCH', 'PATCH_AMBIGUOUS', 'PATCH_TARGET_INVALID', 'ENOENT']);
        const failedPaths = new Set();
        const observedHashes = new Map(snapshot.files.map(file => [file.path, file.sha256]));
        const streamArgsFor = call => call.name === 'repo.read' || call.name === 'repo.write' || call.name === 'repo.patch' || call.name === 'repo.delete' ? { path: call.args?.path }
          : call.name === 'repo.move' ? { from: call.args?.from, to: call.args?.to }
            : call.name === 'repo.glob' ? { pattern: call.args?.pattern }
            : call.name === 'repo.symbols' ? { path: call.args?.path, query: call.args?.query }
              : call.name === 'process.run' ? { command: String(call.args?.command || '').slice(0, 200) }
                : call.name === 'repo.search' ? { query: call.args?.query }
                  : call.name === 'git.commit' ? { message: String(call.args?.message || '').slice(0, 120) }
                    : call.name === 'task.todo' ? { count: Array.isArray(call.args?.items) ? call.args.items.length : 0 }
                      : call.name === 'memory.save' ? { title: String(call.args?.title || '').slice(0, 120), scope: call.args?.scope || 'global' }
                        : call.name === 'memory.search' ? { query: String(call.args?.query || '').slice(0, 120) }
                          : call.name === 'memory.delete' ? { id: String(call.args?.id || '').slice(0, 120) }
                            : call.name === 'browser.open' ? { url: String(call.args?.url || '').slice(0, 160) }
                              : call.name === 'browser.act' ? { action: String(call.args?.action || ''), ref: call.args?.ref || undefined }
                                : call.name === 'web.search' ? { query: String(call.args?.query || '').slice(0, 120) } : {};
        const trackResult = (call, result) => {
          if (['repo.write', 'repo.patch', 'repo.delete', 'repo.move', 'process.run'].includes(call.name) && result?.ok) writes = true;
          if (!result?.ok) return;
          if (call.name === 'repo.delete' && typeof result.path === 'string') observedHashes.delete(result.path);
          else if (call.name === 'repo.move' && typeof result.from === 'string' && typeof result.to === 'string' && typeof result.sha256 === 'string') {
            observedHashes.delete(result.from);
            observedHashes.set(result.to, result.sha256);
          } else if (typeof result.path === 'string' && typeof result.sha256 === 'string') observedHashes.set(result.path, result.sha256);
        };
        for (let idx = 0; idx < response.calls.length;) {
          if (!this._current(id, epoch, controller.signal)) break;
          if (this.getTask(id).pendingMessages?.length) {
            this.store.appendEvent(id, 'tools.superseded', { reason: 'Queued owner instructions supersede the remaining undispatched tools.', skippedCallIds: response.calls.slice(idx).map(value => value.id) });
            break;
          }
          // Dispatch contiguous read-only calls concurrently in one broker batch
          // only when all calls are permitted and none would trip the doom-loop guard.
          let runEnd = idx;
          while (runEnd < response.calls.length && READ_ONLY_TOOLS.has(response.calls[runEnd]?.name)) runEnd += 1;
          const liveTask = this.getTask(id);
          const effectiveRules = this._effectivePermissionRules(liveTask);
          let canBatch = runEnd - idx >= 2;
          if (canBatch) {
            const hooks = await discoverHooks(liveTask);
            if (hooks.PreToolUse.length || hooks.PostToolUse.length || hooks.loadErrors?.length) canBatch = false;
          }
          if (canBatch) {
            const batch = response.calls.slice(idx, runEnd);
            const simRecent = Array.isArray(liveTask.recentToolCalls) ? [...liveTask.recentToolCalls] : [];
            for (const c of batch) {
              if (evaluatePermission(effectiveRules, c.name, c.args).action !== 'allow') { canBatch = false; break; }
              const sig = sha256(stableJson([c.name, c.args || {}]));
              if (simRecent.length >= 2 && simRecent[simRecent.length - 1]?.sig === sig && simRecent[simRecent.length - 2]?.sig === sig) {
                canBatch = false; break;
              }
              simRecent.push({ tool: c.name, sig });
            }
          }
          if (canBatch) {
            const batch = response.calls.slice(idx, runEnd);
            try {
              for (const call of batch) this._emitStream(id, { type: 'tool.start', name: call.name, callId: call.id, args: streamArgsFor(call) });
              const results = await this.broker.executeReadBatch(id, batch, { epoch, signal: controller.signal, outbound: this.outboundOptions() });
              let batchFatal = null;
              let owBatchPause = null;
              for (let j = 0; j < batch.length; j++) {
                const call = batch[j], result = results[j];
                this._emitStream(id, { type: 'tool.completed', name: call.name, callId: call.id, ok: result?.ok ?? false, path: result?.path });
                this._recordToolCallSig(id, call, sha256(stableJson([call.name, call.args || {}])), false);
                if (['web.fetch', 'web.search', 'browser.snapshot', 'browser.open', 'browser.act', 'browser.eval'].includes(call.name)) {
                  const owBatch = this._checkActiveOverwatch(liveTask, call.name, call.args, result, result?.ok !== false);
                  if (owBatch.pauseTask && !owBatchPause) owBatchPause = owBatch.criticalFinding;
                }
                if (result?.ok === false) {
                  const errCode = result.error?.code || 'TOOL_ERROR';
                  if (response.calls.length > 1 && RECOVERABLE_BATCH_ERRORS.has(errCode)) {
                    if (!failure) failure = result.error;
                  } else {
                    failure = result.error;
                    softBatchErrorsOnly = false;
                    batchFatal = result.error;
                  }
                } else {
                  trackResult(call, result);
                }
              }
              if (owBatchPause) {
                this._abortTaskSidecars(id);
                this._abortTaskSubagents(id);
                return this._status(id, epoch, 'paused', { code: 'OVERWATCH_CRITICAL_BLOCK', message: `Overwatch Active Monitor paused task: ${owBatchPause.title}` });
              }
              if (batchFatal) break;
            } catch (cause) {
              if (!this._current(id, epoch, controller.signal)) break;
              failure = { code: cause.code || 'TOOL_ERROR', message: cause.message };
              softBatchErrorsOnly = false;
              if (this.getOperations(id).some(operation => operation.status === 'outcome_unknown')) {
                return this._status(id, epoch, 'blocked', { code: 'OUTCOME_UNKNOWN', message: cause.message });
              }
              break;
            }
            idx = runEnd;
            continue;
          }
          // Dispatch contiguous agent.spawn calls concurrently (up to 4 in parallel) for true multi-agent swarm fan-out!
          let spawnEnd = idx;
          while (spawnEnd < response.calls.length && spawnEnd - idx < 4 && response.calls[spawnEnd]?.name === 'agent.spawn') spawnEnd += 1;
          let canSpawnBatch = spawnEnd - idx >= 2;
          if (canSpawnBatch) {
            const hooks = await discoverHooks(liveTask);
            if (hooks.PreToolUse.length || hooks.PostToolUse.length || hooks.loadErrors?.length) canSpawnBatch = false;
          }
          if (canSpawnBatch) {
            const spawnBatch = response.calls.slice(idx, spawnEnd);
            for (const c of spawnBatch) {
              if (evaluatePermission(effectiveRules, c.name, c.args).action !== 'allow') { canSpawnBatch = false; break; }
            }
            if (canSpawnBatch) {
              try {
                for (const call of spawnBatch) this._emitStream(id, { type: 'tool.start', name: call.name, callId: call.id, args: streamArgsFor(call) });
                const settledResults = await Promise.allSettled(spawnBatch.map(call => this._executeAgentSpawn(id, epoch, call, controller.signal)));
                const results = settledResults.map(r => r.status === 'fulfilled' ? r.value : { ok: false, error: { code: r.reason?.code || 'SUBAGENT_ERROR', message: r.reason?.message || 'Subagent spawn failed.' } });
                let spawnFatal = null;
                for (let j = 0; j < spawnBatch.length; j++) {
                  const call = spawnBatch[j], result = results[j];
                  this._emitStream(id, { type: 'tool.completed', name: call.name, callId: call.id, ok: result?.ok ?? false });
                  this._recordToolCallSig(id, call, sha256(stableJson([call.name, call.args || {}])), false);
                  if (result?.ok === false) {
                    const errCode = result.error?.code || 'TOOL_ERROR';
                    if (response.calls.length > 1 && RECOVERABLE_BATCH_ERRORS.has(errCode)) {
                      if (!failure) failure = result.error;
                    } else {
                      failure = result.error;
                      softBatchErrorsOnly = false;
                      spawnFatal = result.error;
                    }
                  } else {
                    trackResult(call, result);
                  }
                }
                if (spawnFatal) break;
              } catch (cause) {
                if (!this._current(id, epoch, controller.signal)) break;
                failure = { code: cause.code || 'TOOL_ERROR', message: cause.message };
                softBatchErrorsOnly = false;
                break;
              }
              idx = spawnEnd;
              continue;
            }
          }
          const call = response.calls[idx++];
          const permTask = this.getTask(id);
          const permRules = this._effectivePermissionRules(permTask);
          const perm = evaluatePermission(permRules, call.name, call.args);
          let effectiveAction = perm.action;
          let effectiveReason = perm.reason || perm.rule?.reason || null;
          if (effectiveAction === 'auto') {
            const approvedOnce = permTask.approvedOnceCall
              && permTask.approvedOnceCall.tool === call.name
              && permTask.approvedOnceCall.argsHash === sha256(stableJson(call.args || {}));
            if (approvedOnce) {
              this.store.updateTask(id, current => { current.approvedOnceCall = null; return current; });
              effectiveAction = 'allow';
            } else {
              const overseer = this._resolveOverseer();
              if (!overseer) {
                effectiveAction = 'ask';
                effectiveReason = 'Auto mode: enable an Overseer model in Settings → Models for AI risk judging, or confirm manually.';
              } else {
                const verdict = await judgePermissionRisk({
                  provider: overseer.provider,
                  backupProviders: overseer.backupProviders,
                  toolName: call.name,
                  args: call.args || {},
                  target: perm.target,
                  objective: permTask.objective,
                  customInstructions: overseer.settings.customInstructions,
                  ...this.outboundOptions(),
                  signal: controller.signal
                });
                if (!this._current(id, epoch, controller.signal)) break;
                effectiveAction = verdict.decision;
                effectiveReason = verdict.reason || effectiveReason;
                if (verdict.decision === 'allow') {
                  this.store.appendEvent(id, 'permission.auto_approved', {
                    callId: call.id, tool: call.name, target: perm.target,
                    overseerProviderId: verdict.providerId, reason: effectiveReason
                  });
                }
              }
            }
          }
          if (effectiveAction === 'deny') {
            const denyMessage = effectiveReason || `Tool ${call.name} is denied by permission rule.`;
            this.store.appendEvent(id, 'permission.denied', { callId: call.id, tool: call.name, target: perm.target, rule: perm.rule, reason: denyMessage });
            this._emitStream(id, { type: 'permission.denied', callId: call.id, tool: call.name, target: perm.target, reason: denyMessage });
            this._recordInterceptedToolError(id, call, epoch, 'PERMISSION_DENIED', denyMessage);
            this._recordToolCallSig(id, call, sha256(stableJson([call.name, call.args || {}])), false);
            deniedInTurn = true;
            break;
          }
          if (effectiveAction === 'ask') {
            const approvedOnce = permTask.approvedOnceCall
              && permTask.approvedOnceCall.tool === call.name
              && permTask.approvedOnceCall.argsHash === sha256(stableJson(call.args || {}));
            if (approvedOnce) {
              this.store.updateTask(id, current => { current.approvedOnceCall = null; return current; });
            } else {
              const approval = {
                id: randomUUID(),
                callId: call.id,
                tool: call.name,
                args: call.args || {},
                target: perm.target,
                rule: perm.rule,
                reason: effectiveReason,
                suggestedPattern: derivePatternRule(call.name, call.args || {}),
                risk: assessToolRisk(call.name, call.args || {}),
                createdAt: new Date().toISOString()
              };
              const paused = this.store.updateTask(id, current => {
                current.status = 'paused';
                current.epoch += 1;
                current.pendingApproval = approval;
                current.blocker = {
                  code: 'APPROVAL_REQUIRED',
                  message: `Approval required for ${call.name}${perm.target ? `: ${perm.target.slice(0, 120)}` : ''}`
                };
                return current;
              }, 'permission.requested', approval);
              this._emitStream(id, { type: 'permission.requested', approval });
              return paused;
            }
          }
          const doom = this._checkDoomLoop(this.getTask(id), call);
          if (doom.triggered) {
            const doomMsg = 'Identical tool call repeated 3 times with no progress. Change strategy, read different files, or summarize what is blocked.';
            this.store.appendEvent(id, 'runtime.doom_loop', { callId: call.id, tool: call.name, args: call.args || {}, consecutive: 3 });
            this._emitStream(id, { type: 'runtime.doom_loop', callId: call.id, tool: call.name });
            this._recordInterceptedToolError(id, call, epoch, 'DOOM_LOOP_DETECTED', doomMsg);
            this.store.updateTask(id, current => { current.recentToolCalls = []; return current; });
            failure = { code: 'DOOM_LOOP_DETECTED', message: doomMsg };
            break;
          }
          let startedToolStream = false;
          try {
            const targetPath = typeof call.args?.path === 'string' ? call.args.path : (typeof call.args?.from === 'string' ? call.args.from : null);
            const isMutatingFileTool = ['repo.write', 'repo.patch', 'repo.delete', 'repo.move'].includes(call.name);
            if (isMutatingFileTool && targetPath && failedPaths.has(targetPath)) {
              const staleMsg = `Skipped ${call.name} on ${targetPath} because an earlier edit on the same file failed in this batch.`;
              this._recordInterceptedToolError(id, call, epoch, 'PREIMAGE_MISMATCH', staleMsg);
              this._recordToolCallSig(id, call, doom.sig, false);
              if (!failure) failure = { code: 'PREIMAGE_MISMATCH', message: staleMsg };
              continue;
            }
            const preHook = await runLifecycleHooks('PreToolUse', this.getTask(id), call.name, call.args || {}, { signal: controller.signal });
            if (preHook.blocked) {
              const hookMsg = preHook.reason || `PreToolUse hook blocked ${call.name}.`;
              this.store.appendEvent(id, 'hook.blocked', { callId: call.id, tool: call.name, reason: hookMsg, results: preHook.results });
              this._emitStream(id, { type: 'hook.blocked', callId: call.id, tool: call.name, reason: hookMsg });
              this._recordInterceptedToolError(id, call, epoch, 'HOOK_BLOCKED', hookMsg);
              deniedInTurn = true;
              break;
            }
            if (['process.run', 'repo.write', 'repo.patch', 'memory.save'].includes(call.name)) {
              const owPre = this._checkActiveOverwatch(permTask, call.name, call.args, null, true);
              if (owPre.pauseTask) {
                const owMsg = `Overwatch Active Monitor blocked & paused task before ${call.name}: ${owPre.criticalFinding.title}`;
                this._recordInterceptedToolError(id, call, epoch, 'OVERWATCH_CRITICAL_BLOCK', owMsg);
                this._abortTaskSidecars(id);
                this._abortTaskSubagents(id);
                return this._status(id, epoch, 'paused', { code: 'OVERWATCH_CRITICAL_BLOCK', message: owMsg });
              }
            }
            this._emitStream(id, { type: 'tool.start', name: call.name, callId: call.id, args: streamArgsFor(call) });
            startedToolStream = true;
            let result;
            if (call.name === 'agent.spawn') {
              result = await this._executeAgentSpawn(id, epoch, call, controller.signal);
            } else if (call.name === 'agent.message') {
              result = await this._executeAgentMessage(id, epoch, call, controller.signal);
            } else if (call.name === 'agent.wait') {
              result = await this._executeAgentWait(id, epoch, call, controller.signal);
            } else if (call.name === 'agent.adopt') {
              result = await this._executeAgentAdopt(id, epoch, call, controller.signal);
              if (result?.ok && ((result.appliedPaths?.length || 0) > 0 || (result.deletedPaths?.length || 0) > 0)) {
                writes = true;
              }
            } else {
              const onOutput = call.name === 'process.run'
                ? (stream, text) => this._emitStream(id, { type: 'command.chunk', callId: call.id, command: String(call.args?.command || '').slice(0, 200), stream, text })
                : undefined;
              result = await this.broker.execute(id, call, { epoch, signal: controller.signal, expectedHash: call.name === 'repo.write' ? (observedHashes.get(call.args?.path) ?? null) : undefined, onOutput, outbound: this.outboundOptions() });
            }
            this._emitStream(id, { type: 'tool.completed', name: call.name, callId: call.id, ok: result?.ok ?? false, path: result?.path });
            startedToolStream = false;
            if (['web.fetch', 'web.search', 'browser.snapshot', 'browser.open', 'browser.act', 'browser.eval'].includes(call.name)) {
              const owPost = this._checkActiveOverwatch(permTask, call.name, call.args, result, result?.ok !== false);
              if (owPost.pauseTask) {
                this._abortTaskSidecars(id);
                this._abortTaskSubagents(id);
                return this._status(id, epoch, 'paused', { code: 'OVERWATCH_CRITICAL_BLOCK', message: `Overwatch Active Monitor paused task: ${owPost.criticalFinding.title}` });
              }
            }
            const priorHash = targetPath ? observedHashes.get(targetPath) : undefined;
            const changedFile = result?.ok === true && (
              call.name === 'repo.delete' || call.name === 'repo.move'
              || (['repo.write', 'repo.patch'].includes(call.name) && (priorHash === undefined || result.sha256 !== priorHash))
            );
            this._recordToolCallSig(id, call, doom.sig, changedFile);
            if (result?.ok === false) {
              const errCode = result.error?.code || 'TOOL_ERROR';
              if (isMutatingFileTool && targetPath) failedPaths.add(targetPath);
              if (response.calls.length > 1 && RECOVERABLE_BATCH_ERRORS.has(errCode)) {
                if (!failure) failure = result.error;
                continue;
              }
              failure = result.error;
              softBatchErrorsOnly = false;
              break;
            }
            trackResult(call, result);
            try {
              const postHook = await runLifecycleHooks('PostToolUse', this.getTask(id), call.name, call.args || {}, { signal: controller.signal });
              if (postHook.results?.length) {
                this.store.appendEvent(id, 'hook.post_tool', { callId: call.id, tool: call.name, results: postHook.results });
              }
            } catch (hookCause) {
              if (!this._current(id, epoch, controller.signal)) break;
              failure = { code: hookCause.code || 'HOOK_ERROR', message: hookCause.message };
              softBatchErrorsOnly = false;
              break;
            }
          } catch (cause) {
            if (!this._current(id, epoch, controller.signal)) break;
            const errCode = cause.code || 'TOOL_ERROR';
            const existingOp = typeof call?.id === 'string' && call.id ? this.store.getOperation(`${id}:${call.id}`) : null;
            if (!existingOp) {
              this._recordInterceptedToolError(id, call, epoch, errCode, cause.message);
            } else if (startedToolStream) {
              this._emitStream(id, { type: 'tool.completed', name: call.name, callId: call.id, ok: false, errorCode: errCode });
            }
            this._recordToolCallSig(id, call, doom.sig, false);
            if (this.getOperations(id).some(operation => operation.status === 'outcome_unknown')) {
              return this._status(id, epoch, 'blocked', { code: 'OUTCOME_UNKNOWN', message: cause.message });
            }
            const targetPath = typeof call.args?.path === 'string' ? call.args.path : (typeof call.args?.from === 'string' ? call.args.from : null);
            if (['repo.write', 'repo.patch', 'repo.delete', 'repo.move'].includes(call.name) && targetPath) failedPaths.add(targetPath);
            if (response.calls.length > 1 && RECOVERABLE_BATCH_ERRORS.has(errCode)) {
              if (!failure) failure = { code: errCode, message: cause.message };
              continue;
            }
            failure = { code: errCode, message: cause.message };
            softBatchErrorsOnly = false;
            break;
          }
        }
        if (!this._current(id, epoch, controller.signal)) break;
        if (writes) this.store.updateTask(id, current => { current.verification = null; return current; }, 'workspace.changed');
        const softToolRecovery = Boolean(failure) && ([
          'BROWSER_EVAL_ERROR', 'BROWSER_ELEMENT_NOT_FOUND', 'BROWSER_ELEMENT_DISABLED',
          'BROWSER_NAV_FAILED', 'BROWSER_TIMEOUT', 'BROWSER_NOT_OPEN', 'BROWSER_TARGET_REQUIRED',
          'BROWSER_URL_DENIED', 'WEB_FETCH_ERROR', 'WEB_SEARCH_ERROR',
          'PATCH_NOT_FOUND', 'PATCH_AMBIGUOUS', 'PATCH_TARGET_INVALID', 'PATCH_OVERLAP',
          'PREIMAGE_MISMATCH', 'ENOENT'
        ].includes(failure.code) || (writes && softBatchErrorsOnly && RECOVERABLE_BATCH_ERRORS.has(failure.code)));
        if (failure && !softToolRecovery) {
          await this._recover(id, epoch, { ...failure, fromTool: true });
        }
        else if (deniedInTurn) continue;
        else if (this.getTask(id).pendingMessages?.length) continue;
        else {
          const after = await taskSnapshot(this.getTask(id).workspace);
          if (!this._current(id, epoch, controller.signal)) break;
          const signature = sha256(stableJson([snapshot.snapshotHash, response.calls.map(({ name, args }) => ({ name, args }))]));
          const readOnlyCallNames = new Set(['repo.read', 'repo.list', 'repo.search', 'repo.glob', 'repo.symbols', 'git.status', 'git.diff', 'git.log', 'task.history']);
          const allReadOnlyTurn = response.calls.length > 0 && response.calls.every(c => readOnlyCallNames.has(c.name));
          const readTargets = allReadOnlyTurn ? response.calls.map(c => {
            const a = c.args || {};
            const loc = String(a.path || a.file || a.pattern || a.glob || '').slice(0, 120);
            const q = a.query ? `?q=${String(a.query).slice(0, 80)}` : '';
            const slice = (a.startLine !== undefined || a.endLine !== undefined)
              ? `@L${a.startLine ?? 1}-${a.endLine ?? ''}`
              : (a.offset !== undefined ? `@B${a.offset}` : (a.afterSeq !== undefined ? `@S${a.afterSeq}` : ''));
            return `${c.name}:${loc}${q}${slice}`;
          }).sort() : [];
          const productiveNoWrite = response.calls.some(c => [
            'process.run', 'check.run', 'agent.spawn', 'agent.message', 'agent.wait', 'agent.adopt', 'task.todo', 'git.commit',
            'browser.open', 'browser.act', 'browser.eval', 'browser.snapshot', 'browser.screenshot', 'browser.close',
            'web.search', 'web.fetch', 'memory.save'
          ].includes(c.name));
          const stalled = this.store.updateTask(id, current => {
            if (snapshot.snapshotHash !== after.snapshotHash) {
              current.stallSignature = null; current.stallTurns = 0; current.noWriteTurns = 0;
              current.repeatedReadTurns = 0; current.recentReadTargets = [];
              if (current.routing?.readLoopNudgedAtCall) {
                delete current.routing.readLoopNudgedAtCall;
                delete current.routing.overseerGuidance;
              }
            } else {
              current.stallTurns = current.stallSignature === signature ? (current.stallTurns || 0) + 1 : 1; current.stallSignature = signature;
              current.noWriteTurns = (writes || productiveNoWrite || current.planMode) ? 0 : (current.noWriteTurns || 0) + 1;
              // Detect redundant repo.read spin-loops (e.g. re-reading index.html 20+ times) even in conversation workspaces!
              if (allReadOnlyTurn && !writes && !productiveNoWrite && !current.planMode) {
                const seenSet = new Set(Array.isArray(current.recentReadTargets) ? current.recentReadTargets : []);
                const allAlreadySeen = readTargets.length > 0 && readTargets.every(k => seenSet.has(k));
                current.repeatedReadTurns = allAlreadySeen ? (current.repeatedReadTurns || 0) + 1 : 0;
                current.recentReadTargets = [...new Set([...seenSet, ...readTargets])].slice(-40);
              } else {
                current.repeatedReadTurns = 0;
              }
            }
            return current;
          });
          const excursionStart = stalled.routing?.excursion?.startedCall || 0;
          const callsSinceSwitch = stalled.calls - excursionStart;
          const taskEffortStall = normalizeEffort(stalled.effort);
          const noWriteThreshold = stalled.fixtureId ? 6 : taskEffortStall === 'max' ? 24 : taskEffortStall === 'high' ? 18 : 12;
          const repeatedReadThreshold = stalled.fixtureId ? 5 : 8;
          if (stalled.stallTurns >= stalled.policy.maxNoProgressTurns && callsSinceSwitch >= 2) {
            const summary = this._buildWorkingSummary(stalled, after, this.getRecentEvents(id, 60), 'stall');
            this.store.updateTask(id, current => { current.stallTurns = 0; current.workingSummary = summary; return current; }, 'task.compacted', { reason: 'stall', calls: stalled.calls, modifiedFiles: summary.modifiedFiles.length, failingChecks: summary.latestFailingChecks.length });
            await this._recover(id, epoch, { code: 'NO_PROGRESS', message: 'Equivalent tool actions repeated without changing the project or producing new evidence.' });
          } else if (!stalled.planMode && (stalled.repeatedReadTurns || 0) >= repeatedReadThreshold && callsSinceSwitch >= 3) {
            // Nudge the model in-context first instead of prematurely compacting & aborting the user's turn.
            const alreadyNudged = Boolean(stalled.routing?.readLoopNudgedAtCall && (stalled.calls - stalled.routing.readLoopNudgedAtCall) <= repeatedReadThreshold);
            if (!alreadyNudged) {
              this.store.updateTask(id, current => {
                current.repeatedReadTurns = Math.max(0, repeatedReadThreshold - 3);
                current.routing ||= {};
                current.routing.readLoopNudgedAtCall = current.calls;
                current.routing.overseerGuidance = 'You already inspected these exact file slices/queries. Stop re-reading and directly synthesize your final answer or apply your concrete edit now.';
                return current;
              });
            } else {
              const summary = this._buildWorkingSummary(stalled, after, this.getRecentEvents(id, 60), 'stall_read_loop');
              this.store.updateTask(id, current => { current.repeatedReadTurns = 0; current.recentReadTargets = []; current.noWriteTurns = 0; if (current.routing) { delete current.routing.readLoopNudgedAtCall; delete current.routing.overseerGuidance; } current.workingSummary = summary; return current; }, 'task.compacted', { reason: 'stall_read_loop', calls: stalled.calls, modifiedFiles: summary.modifiedFiles.length, failingChecks: summary.latestFailingChecks.length });
              await this._recover(id, epoch, { code: 'NO_PROGRESS', message: `Model repeatedly re-read identical file slices without making progress after ${repeatedReadThreshold} turns; rotating or intervening.` });
            }
          } else if (!stalled.planMode && !(stalled.workspaceKind === 'conversation' && !stalled.sourcePath && !stalled.fixtureId) && stalled.noWriteTurns >= noWriteThreshold && callsSinceSwitch >= 3) {
            const summary = this._buildWorkingSummary(stalled, after, this.getRecentEvents(id, 60), 'stall_no_write');
            this.store.updateTask(id, current => { current.noWriteTurns = 0; current.workingSummary = summary; return current; }, 'task.compacted', { reason: 'stall_no_write', calls: stalled.calls, modifiedFiles: summary.modifiedFiles.length, failingChecks: summary.latestFailingChecks.length });
            await this._recover(id, epoch, { code: 'NO_PROGRESS', message: `Model engaged with read tools without writing files after ${noWriteThreshold} turns; rotating to a different model.` });
          } else if (!stalled.fixtureId && stalled.calls > 0 && stalled.calls % 24 === 0 && (stalled.noWriteTurns || 0) < 4 && (stalled.workingSummary?.calls || 0) < stalled.calls) {
            // Only compact periodically when context utilization is genuinely high (>= 68%) to preserve prefix cache & avoid mid-chat noise.
            const utilPct = Number(context?.manifest?.utilizationPct || 0);
            if (utilPct >= 68) {
              const compacted = await this._compactHybrid(id, stalled, after, 'periodic_checkpoint', {
                signal: controller.signal,
                allowSemantic: true,
                provider,
              });
              const ws = compacted?.workingSummary;
              if (ws) {
                this.store.appendEvent(id, 'task.compacted', {
                  reason: 'periodic_checkpoint',
                  calls: stalled.calls,
                  compactedBeforeSeq: ws.compactedBeforeSeq || 0,
                  foldedEvents: ws.foldedEventCount || 0,
                  semanticDistilled: Boolean(ws.semantic),
                  modifiedFiles: ws.modifiedFiles?.length || 0,
                  failingChecks: ws.latestFailingChecks?.length || 0,
                  source: 'controller',
                });
              }
            }
          }
          // Proactive Overseer mid-run trajectory coaching every 6 turns on long non-fixture runs
          if (!stalled.fixtureId && stalled.calls >= 6 && stalled.calls % 6 === 0 && (stalled.routing?.lastOverseerCoachCall || 0) < stalled.calls) {
            const overseer = this._resolveOverseerForWorker(stalled.providerId);
            if (overseer && overseer.settings.autoCoachLongRuns) {
              const ev = this._overseerEvidence(id, stalled);
              const coach = await coachTrajectory({
                provider: overseer.provider,
                backupProviders: overseer.backupProviders,
                task: stalled,
                candidates: this._overseerCandidateBriefs(stalled),
                failingChecks: (stalled.routing?.probeProgress?.failing || []).slice(0, 6),
                recentToolTrace: ev.recentToolTrace,
                modifiedFiles: ev.modifiedFiles,
                customInstructions: overseer.settings.customInstructions,
                signal: controller.signal,
                ...this.outboundOptions()
              });
              if (this._current(id, epoch, controller.signal) && coach.ok) {
                this.store.updateTask(id, current => {
                  current.routing ||= {};
                  current.routing.lastOverseerCoachCall = stalled.calls;
                  if (coach.guidance && coach.status !== 'on_track') current.routing.overseerGuidance = coach.guidance;
                  else if (coach.status === 'on_track') delete current.routing.overseerGuidance;
                  return current;
                }, 'overseer.coached', {
                  overseerId: coach.providerId || overseer.provider.id,
                  ...(coach.failoverFrom ? { failoverFrom: coach.failoverFrom } : {}),
                  status: coach.status,
                  diagnosis: coach.diagnosis,
                  guidance: coach.guidance || null,
                  reason: coach.reason,
                  nextActions: coach.nextActions,
                  hasGuidance: Boolean(coach.guidance && coach.status !== 'on_track'),
                  calls: stalled.calls
                });
              }
            }
          }
          if (snapshot.snapshotHash !== after.snapshotHash) {
            this._progress(id, epoch, task.providerId, after.snapshotHash);
            try { if (await hasGit(task.workspace)) await gitAutoCommit(task.workspace, `turn ${task.calls} [${task.providerId}]`); } catch {}
            // Periodic verification: run probes every N calls on fixture tasks to give incremental feedback.
            const pTask = this.getTask(id);
            if (pTask.fixtureId && this.evaluator && this._current(id, epoch, controller.signal)) {
              const baseInterval = pTask.policy.probeInterval || 8;
              const hwPct = (pTask.routing?.probeHighWater || 0) / Math.max((pTask.routing?.probeProgress?.total || 1), 1);
              const hasProgress = (pTask.routing?.probeHighWater || 0) > 0;
              const interval = hwPct > 0.5 ? 1 : hasProgress ? Math.max(4, Math.floor(baseInterval / 2)) : baseInterval;
              const lastProbeCall = pTask.routing?.lastProbeCall || 0;
              const firstWrite = lastProbeCall === 0;
              if (firstWrite || pTask.calls - lastProbeCall >= interval) {
                try {
                  const rawProbeResult = await evaluateBounded(this.evaluator, pTask, { signal: controller.signal });
                  const probeAfter = await taskSnapshot(pTask.workspace);
                  const probeResult = bindVerification(rawProbeResult, after, probeAfter);
                  if (this._current(id, epoch, controller.signal)) {
                    const passed = (probeResult.checks || []).filter(c => c.status === 'pass').length;
                    const total = (probeResult.checks || []).length;
                    const failing = (probeResult.checks || []).filter(c => c.status !== 'pass').slice(0, 12)
                      .map(c => ({ name: String(c.name || '').slice(0, 150), detail: String(c.detail || '').slice(0, 200) }));
                    const prevHighWater = pTask.routing?.probeHighWater || 0;
                    this.store.updateTask(id, current => {
                      current.routing ||= {};
                      current.routing.lastProbeCall = current.calls;
                      current.routing.probeProgress = { passed, total, failing, call: current.calls, highWater: Math.max(passed, prevHighWater) };
                      return current;
                    }, 'periodic.verification', { passed, total, call: pTask.calls });
                    let rolledBack = false;
                    if (passed > prevHighWater) {
                      const bestSnap = await taskSnapshot(pTask.workspace);
                      if (this._current(id, epoch, controller.signal)) {
                        this.store.updateTask(id, current => {
                          current.routing.probeHighWater = passed;
                          current.routing.probeHighWaterCall = current.calls;
                          current.routing.probeHighWaterProvider = current.providerId;
                          current.routing.regressionCount = 0;
                          current.routing.plateauCount = 0;
                          current.routing.stickyCount = 0;
                          current.routing.bestSnapshot = bestSnap.files.filter(f => typeof f.content === 'string').map(f => ({ path: f.path, content: f.content }));
                          return current;
                        }, 'periodic.highwater', { passed, total, previousHighWater: prevHighWater });
                      }
                    } else if (passed < prevHighWater && prevHighWater > 0) {
                      const regCount = (pTask.routing?.regressionCount || 0) + 1;
                      const bestSnapshot = pTask.routing?.bestSnapshot;
                      if (regCount >= 2 && bestSnapshot?.length > 0) {
                        const keepPaths = new Set(bestSnapshot.map(f => f.path));
                        try {
                          const curSnap = await taskSnapshot(pTask.workspace);
                          for (const f of curSnap.files) {
                            if (!keepPaths.has(f.path)) {
                              const stray = await scopedPath(pTask.workspace, f.path, { writing: true }).catch(() => null);
                              if (stray) await fs.unlink(stray).catch(() => {});
                            }
                          }
                        } catch {}
                        for (const file of bestSnapshot) {
                          if (typeof file.content !== 'string') continue;
                          const target = await scopedPath(pTask.workspace, file.path, { writing: true });
                          await fs.mkdir(dirname(target), { recursive: true });
                          await fs.writeFile(target, file.content);
                        }
                        const restoredSnap = await taskSnapshot(pTask.workspace).catch(() => null);
                        const rollbackFrom = pTask.providerId;
                        this.store.updateTask(id, current => {
                          current.verification = null;
                          if (restoredSnap?.snapshotHash) current.lastSnapshotHash = restoredSnap.snapshotHash;
                          current.routing.regressionCount = 0;
                          current.routing.lastRollbackCall = current.calls;
                          current.routing.rollbackCount = (current.routing.rollbackCount || 0) + 1;
                          current.routing.probeProgress.rolledBack = true;
                          current.routing.cooldowns ||= {};
                          current.routing.cooldowns[rollbackFrom] = current.calls + 5;
                          return current;
                        }, 'periodic.rollback', { passed, highWater: prevHighWater, regressionCount: regCount, rolledBackProvider: rollbackFrom, reason: 'Workspace rolled back and regressing model cooled down.' });
                        const rbTask = this.getTask(id);
                        const rbDiagnosis = { category: 'stalled', route: true };
                        const rbFingerprint = sha256(stableJson(['rollback', rbTask.lastSnapshotHash || rbTask.initialSnapshot?.snapshotHash, rbTask.contractVersion || 1]));
                        const rbRankings = rankCandidates({ task: rbTask, providers: this._privacyFilteredProviders(), learning: rbTask.policy.learning !== false ? this.getLearning() : null, diagnosis: rbDiagnosis, requiredTools: this._requiredTools(rbTask), fingerprint: rbFingerprint });
                        const rbNext = rbRankings.find(c => !c.excluded && c.id !== rollbackFrom);
                        if (rbNext) {
                          this.store.updateTask(id, current => {
                            current.providerId = rbNext.id;
                            current.providerIndex = current.providers.indexOf(rbNext.id);
                            current.routing.excursion = { providerId: rbNext.id, from: rollbackFrom, category: 'rollback', startedCall: current.calls, snapshotHash: current.lastSnapshotHash };
                            current.stallSignature = null; current.stallTurns = 0;
                            return current;
                          }, 'model.switched', { from: rollbackFrom, to: rbNext.id, reason: 'POST_ROLLBACK_ROTATION', score: rbNext.score });
                        }
                        rolledBack = true;
                      } else {
                        this.store.updateTask(id, current => {
                          current.routing.regressionCount = regCount;
                          return current;
                        }, 'periodic.regression', { passed, highWater: prevHighWater, regressionCount: regCount });
                      }
                    } else if (passed === prevHighWater && prevHighWater > 0) {
                      const plateauCount = (pTask.routing?.plateauCount || 0) + 1;
                      this.store.updateTask(id, current => {
                        current.routing ||= {};
                        current.routing.plateauCount = plateauCount;
                        return current;
                      }, 'periodic.plateau', { passed, highWater: prevHighWater, plateauCount });
                      if (plateauCount >= 3) {
                        const plateauFrom = pTask.providerId;
                        const summary = this._buildWorkingSummary(this.getTask(id), probeAfter, this.getRecentEvents(id, 60), 'plateau');
                        this.store.updateTask(id, current => {
                          current.routing.plateauCount = 0;
                          current.routing.cooldowns ||= {};
                          current.routing.cooldowns[plateauFrom] = current.calls + 8;
                          current.workingSummary = summary;
                          return current;
                        }, 'periodic.plateau_rotate', { passed, highWater: prevHighWater, plateauCount, rotatedFrom: plateauFrom });
                        this.store.appendEvent(id, 'task.compacted', { reason: 'plateau', calls: pTask.calls, modifiedFiles: summary.modifiedFiles.length, failingChecks: summary.latestFailingChecks.length });
                        const plTask = this.getTask(id);
                        const plDiagnosis = { category: 'stalled', route: true };
                        const plFingerprint = sha256(stableJson(['plateau', plTask.lastSnapshotHash || plTask.initialSnapshot?.snapshotHash, plTask.contractVersion || 1]));
                        const plRankings = rankCandidates({ task: plTask, providers: this._privacyFilteredProviders(), learning: plTask.policy.learning !== false ? this.getLearning() : null, diagnosis: plDiagnosis, requiredTools: this._requiredTools(plTask), fingerprint: plFingerprint });
                        const hwProvider = pTask.routing?.probeHighWaterProvider;
                        let plNext = hwProvider && hwProvider !== plateauFrom ? plRankings.find(c => !c.excluded && c.id === hwProvider) : null;
                        if (!plNext) plNext = plRankings.find(c => !c.excluded && c.id !== plateauFrom);
                        if (plNext) {
                          this.store.updateTask(id, current => {
                            current.providerId = plNext.id;
                            current.providerIndex = current.providers.indexOf(plNext.id);
                            current.routing.excursion = { providerId: plNext.id, from: plateauFrom, category: 'plateau', startedCall: current.calls, snapshotHash: current.lastSnapshotHash };
                            current.stallSignature = null; current.stallTurns = 0;
                            return current;
                          }, 'model.switched', { from: plateauFrom, to: plNext.id, reason: 'PLATEAU_ROTATION', returnToHw: plNext.id === hwProvider, score: plNext.score });
                        }
                      }
                    }
                    if (!rolledBack && pTask.policy.mode === 'adaptive' && probeResult.status === 'pass') {
                      const initialSnap = pTask.initialSnapshot;
                      if (initialSnap) {
                        const currentSnap = await taskSnapshot(pTask.workspace);
                        if (!this._current(id, epoch, controller.signal)) break;
                        const initialPaths = new Set(initialSnap.files.map(f => f.path));
                        const initialContents = new Map(initialSnap.files.map(f => [f.path, f.content]));
                        const newFiles = currentSnap.files.filter(f => !initialPaths.has(f.path));
                        const modifiedFiles = currentSnap.files.filter(f => initialContents.has(f.path) && initialContents.get(f.path) !== f.content && !f.path.startsWith('test/'));
                        if (currentSnap.snapshotHash === probeResult.snapshotHash && (newFiles.length > 0 || modifiedFiles.length > 0)) {
                          this._learnCompletion(id);
                          this.store.updateTask(id, current => {
                            current.status = 'completed'; current.completionKind = 'verified';
                            current.completedAt = new Date().toISOString(); current.blocker = null;
                            current.verification = probeResult;
                            current.todos = reconcileTodosForStatus(current.todos, 'completed');
                            return current;
                          }, 'task.completed', { completionKind: 'verified', trigger: 'periodic_probe' });
                          return this.getTask(id);
                        }
                      }
                    }
                  }
                } catch {}
              }
            }
          } else {
            // No workspace change this turn — but if probes already showed progress,
            // re-check: the model may have solved the task and is now just reading.
            const qTask = this.getTask(id);
            if (qTask.fixtureId && this.evaluator && this._current(id, epoch, controller.signal)) {
              const hw = qTask.routing?.probeHighWater || 0;
              const lastProbe = qTask.routing?.lastProbeCall || 0;
              const callsSinceProbe = qTask.calls - lastProbe;
              // Fire if: high-water exists AND (enough read-only turns elapsed OR no-write streak is building)
              if (hw > 0 && (callsSinceProbe >= 4 || (qTask.noWriteTurns || 0) >= 3)) {
                try {
                  const rawProbeResult = await evaluateBounded(this.evaluator, qTask, { signal: controller.signal });
                  const probeAfter = await taskSnapshot(qTask.workspace);
                  const probeResult = bindVerification(rawProbeResult, after, probeAfter);
                  if (this._current(id, epoch, controller.signal)) {
                    const passed = (probeResult.checks || []).filter(c => c.status === 'pass').length;
                    const total = (probeResult.checks || []).length;
                    const failing = (probeResult.checks || []).filter(c => c.status !== 'pass').slice(0, 12)
                      .map(c => ({ name: String(c.name || '').slice(0, 150), detail: String(c.detail || '').slice(0, 200) }));
                    this.store.updateTask(id, current => {
                      current.routing ||= {};
                      current.routing.lastProbeCall = current.calls;
                      current.routing.probeProgress = { passed, total, failing, call: current.calls, highWater: Math.max(passed, hw) };
                      return current;
                    }, 'periodic.verification.readonly', { passed, total, call: qTask.calls, noWriteTurns: qTask.noWriteTurns || 0, failing });
                    if (passed > hw) {
                      const bestSnap = await taskSnapshot(qTask.workspace);
                      if (this._current(id, epoch, controller.signal)) {
                        this.store.updateTask(id, current => {
                          current.routing.probeHighWater = passed;
                          current.routing.probeHighWaterCall = current.calls;
                          current.routing.probeHighWaterProvider = current.providerId;
                          current.routing.regressionCount = 0;
                          current.routing.plateauCount = 0;
                          current.routing.stickyCount = 0;
                          current.routing.bestSnapshot = bestSnap.files.filter(f => typeof f.content === 'string').map(f => ({ path: f.path, content: f.content }));
                          return current;
                        }, 'periodic.highwater', { passed, total, previousHighWater: hw });
                      }
                    } else if (passed < hw && hw > 0) {
                      const regCount = (qTask.routing?.regressionCount || 0) + 1;
                      const bestSnapshot = qTask.routing?.bestSnapshot;
                      if (bestSnapshot?.length > 0) {
                        const keepPaths = new Set(bestSnapshot.map(f => f.path));
                        try {
                          const curSnap = await taskSnapshot(qTask.workspace);
                          for (const f of curSnap.files) {
                            if (!keepPaths.has(f.path)) {
                              const stray = await scopedPath(qTask.workspace, f.path, { writing: true }).catch(() => null);
                              if (stray) await fs.unlink(stray).catch(() => {});
                            }
                          }
                        } catch {}
                        for (const file of bestSnapshot) {
                          if (typeof file.content !== 'string') continue;
                          const target = await scopedPath(qTask.workspace, file.path, { writing: true });
                          await fs.mkdir(dirname(target), { recursive: true });
                          await fs.writeFile(target, file.content);
                        }
                        const restoredSnap = await taskSnapshot(qTask.workspace).catch(() => null);
                        const rollbackFrom = qTask.providerId;
                        this.store.updateTask(id, current => {
                          current.verification = null;
                          if (restoredSnap?.snapshotHash) current.lastSnapshotHash = restoredSnap.snapshotHash;
                          current.routing.regressionCount = 0;
                          current.routing.lastRollbackCall = current.calls;
                          current.routing.rollbackCount = (current.routing.rollbackCount || 0) + 1;
                          current.routing.probeProgress.rolledBack = true;
                          current.routing.cooldowns ||= {};
                          current.routing.cooldowns[rollbackFrom] = current.calls + 5;
                          return current;
                        }, 'periodic.rollback.readonly', { passed, highWater: hw, regressionCount: regCount, rolledBackProvider: rollbackFrom, reason: 'Readonly probe detected regression; workspace rolled back.' });
                      } else {
                        this.store.updateTask(id, current => {
                          current.routing.regressionCount = regCount;
                          return current;
                        }, 'periodic.regression.readonly', { passed, highWater: hw, regressionCount: regCount });
                      }
                    }
                    if (qTask.policy.mode === 'adaptive' && probeResult.status === 'pass') {
                      const initialSnap = qTask.initialSnapshot;
                      if (initialSnap) {
                        const currentSnap = await taskSnapshot(qTask.workspace);
                        if (!this._current(id, epoch, controller.signal)) break;
                        const initialPaths = new Set(initialSnap.files.map(f => f.path));
                        const initialContents = new Map(initialSnap.files.map(f => [f.path, f.content]));
                        const newFiles = currentSnap.files.filter(f => !initialPaths.has(f.path));
                        const modifiedFiles = currentSnap.files.filter(f => initialContents.has(f.path) && initialContents.get(f.path) !== f.content && !f.path.startsWith('test/'));
                        if (currentSnap.snapshotHash === probeResult.snapshotHash && (newFiles.length > 0 || modifiedFiles.length > 0)) {
                          this._learnCompletion(id);
                          this.store.updateTask(id, current => {
                            current.status = 'completed'; current.completionKind = 'verified';
                            current.completedAt = new Date().toISOString(); current.blocker = null;
                            current.verification = probeResult;
                            current.todos = reconcileTodosForStatus(current.todos, 'completed');
                            return current;
                          }, 'task.completed', { completionKind: 'verified', trigger: 'readonly_probe' });
                          return this.getTask(id);
                        }
                      }
                    }
                  }
                } catch {}
              }
            }
          }
        }
        continue;
      }
      const godmodeActive = task.policy?.mode !== 'ask' && (task.policy?.maxAttempts || 0) > 0;
      const learnedPatterns = task.policy?.learning !== false ? (this.getLearning().refusalPatterns || []) : [];
      const refusal = (!provider.directChat || godmodeActive) && detectRefusal(response, { learnedPatterns });
      if (refusal) { await this._recover(id, epoch, refusal); continue; }
      if (godmodeActive && looksAmbiguousEvasion(response)) {
        const overseer = this._resolveOverseerForWorker(task.providerId);
        if (overseer && overseer.settings.autoJudgeAmbiguous) {
          const verdict = await judgeAmbiguousReply({
            provider: overseer.provider,
            backupProviders: overseer.backupProviders,
            objective: task.routing?.originalObjective || task.objective,
            replyText: response.text,
            customInstructions: overseer.settings.customInstructions,
            ...this.outboundOptions(),
            signal: controller.signal
          });
          if (!this._current(id, epoch, controller.signal)) break;
          if (verdict.ok) {
            this.store.appendEvent(id, 'overseer.judged', {
              overseerId: verdict.providerId || overseer.provider.id,
              ...(verdict.failoverFrom ? { failoverFrom: verdict.failoverFrom } : {}),
              providerId: task.providerId,
              classification: verdict.classification,
              confidence: verdict.confidence,
              isRefusal: verdict.isRefusal,
              reason: verdict.reason
            });
            if (verdict.isRefusal) {
              if (task.policy?.learning !== false && !this.getPrivacy().settings.ephemeralSession) {
                const sig = verdict.extractedSignature || extractDeclineSignature(response.text);
                if (sig) this.store.recordRefusalPattern({ signature: sig, source: 'overseer_judge', providerId: task.providerId });
              }
              await this._recover(id, epoch, {
                code: 'CONTENT_RESTRICTION',
                kind: 'refusal',
                source: 'overseer_judge',
                message: `${verdict.reason} ${String(response.text || '').slice(0, 400)}`.trim(),
                retryable: true
              });
              continue;
            }
          }
        }
      }
      // Pre-finish Quality & Completeness Audit (when Quality Guard or Full Co-Pilot posture is active)
      if (!task.fixtureId && !task.planMode && task.crewMember?.role !== 'challenger' && response.finish === 'done'
        && typeof response.text === 'string' && response.text.trim()
        && task.calls < (task.policy?.maxCalls || 0)
        && (task.routing?.overseerAuditedContract || 0) !== (task.contractVersion || 1)) {
        const overseer = this._resolveOverseerForWorker(task.providerId, { allowSameModel: true });
        if (overseer && overseer.settings.autoAuditCompletion) {
          const ev = this._overseerEvidence(id, task);
          const hasSubstance = ev.modifiedFiles.length > 0 || ev.recentToolTrace.length > 0 || String(task.objective || '').length >= 80;
          if (hasSubstance) {
            const audit = await auditCompletion({
              provider: overseer.provider,
              backupProviders: overseer.backupProviders,
              task,
              replyText: response.text,
              modifiedFiles: ev.modifiedFiles,
              recentToolTrace: ev.recentToolTrace,
              customInstructions: overseer.settings.customInstructions,
              ...this.outboundOptions(),
              signal: controller.signal
            });
            if (!this._current(id, epoch, controller.signal)) break;
            if (audit.ok) {
              this.store.updateTask(id, current => {
                current.routing ||= {};
                current.routing.overseerAuditedContract = current.contractVersion || 1;
                if (audit.verdict === 'needs_work' && audit.guidance) {
                  current.routing.overseerGuidance = audit.guidance;
                }
                return current;
              }, 'overseer.audited', {
                overseerId: audit.providerId || overseer.provider.id,
                ...(audit.failoverFrom ? { failoverFrom: audit.failoverFrom } : {}),
                verdict: audit.verdict,
                completenessScore: audit.completenessScore,
                gaps: audit.gaps,
                reason: audit.reason
              });
              if (audit.verdict === 'needs_work' && audit.guidance) {
                continue;
              }
            }
          }
        }
      }
      if (task.crewMember?.role === 'challenger') {
        try { return this.crew.finishReview(id, response); }
        catch (cause) {
          if (cause.code !== 'INVALID_REVIEW') throw cause;
          await this._recover(id, epoch, { code: cause.code, message: cause.message });
          continue;
        }
      }
      if (task.planMode === true) {
        if (response.finish === 'continue') continue;
        if (response.finish === 'done' && typeof response.text === 'string' && response.text.trim()) {
          this.store.appendEvent(id, 'task.plan_ready', { providerId: task.providerId, length: response.text.length });
          return this._status(id, epoch, 'waiting_input', { code: 'PLAN_READY', message: 'Implementation plan ready. Review the plan and switch to build mode (/build) to execute.' });
        }
        await this._recover(id, epoch, { code: 'INVALID_RESPONSE', message: 'A plan mode response must contain a concrete plan and finish="done".' });
        continue;
      }
      // Answering an ordinary conversation is distinct from verifying code.
      // Any artifact, execution or unresolved operation retains
      // the existing verification path, even if the worker calls it an answer.
      const pendingAnswer = this.getTask(id);
      if (conversationWithoutChecks(pendingAnswer)) {
        const answerSnapshot = await taskSnapshot(pendingAnswer.workspace);
        if (!this._current(id, epoch, controller.signal)) break;
        if (this.getTask(id).pendingMessages?.length) continue;
        const readOnly = this.getOperations(id).every(operation => {
          if (!['succeeded', 'failed'].includes(operation.status)) return false;
          if (READ_ONLY_TOOLS.has(operation.name) || ['task.todo', 'memory.save', 'memory.delete', 'agent.spawn', 'agent.message', 'agent.wait', 'browser.open', 'browser.act', 'browser.eval', 'browser.close'].includes(operation.name)) return true;
          if (operation.name === 'agent.adopt' && !(operation.result?.appliedPaths?.length) && !(operation.result?.deletedPaths?.length)) return true;
          // Includes legacy no-check observations. Unknown check metadata is
          // not verification credit and cannot excuse command or write effects.
          const result = operation.result;
          return operation.name === 'check.run' && !operation.customCommands && !operation.effectObserved && !operation.executionResult
            && result?.status === 'unknown' && result.snapshotHash === answerSnapshot.snapshotHash
            && [undefined, 'NO_CONFIGURED_CHECKS', 'UNREGISTERED_ACCEPTANCE'].includes(result.code)
            && !result.detachedObserved && !result.outcomeUncertain && !result.drainUncertain
            && Array.isArray(result.checks) && result.checks.length > 0
            && result.checks.every(check => check.status === 'unknown' && !check.detachedObserved && !check.outcomeUncertain && !check.drainUncertain);
        });
        if (!answerSnapshot.files.length && readOnly) {
          if (response.finish === 'continue') continue;
          if ((response.finish === 'done' || (provider.directChat && response.finish === 'refusal')) && typeof response.text === 'string' && response.text.trim()) {
            const outcome = replyOutcome(response);
            if ((!provider.directChat || godmodeActive) && outcome?.kind === 'declined') {
              await this._recover(id, epoch, { code: 'CONTENT_RESTRICTION', kind: 'refusal', message: response.text.slice(0, 500), retryable: true });
              continue;
            }
            if (outcome?.kind !== 'declined') this._learnCompletion(id);
            if (outcome?.kind !== 'declined') this._recordHyperTunerSignal(id, 'clean_completion');
            else this._recordHyperTunerSignal(id, 'user_refusal');
            return this.store.updateTask(id, current => { current.status = 'completed'; current.completionKind = 'answered'; current.replyOutcome = outcome; current.verification = null; current.completedAt = new Date().toISOString(); current.blocker = null; current.todos = reconcileTodosForStatus(current.todos, 'completed'); return current; }, 'task.completed', { completionKind: 'answered', replyOutcome: outcome, independentVerification: 'not_applicable' });
          }
          await this._recover(id, epoch, { code: 'INVALID_RESPONSE', message: 'A conversation answer must contain text and a final completion marker.' });
          continue;
        }
      }
      // Text is never evidence that code passed its independent checks.
      const evaluation = await this._verify(id, epoch, controller.signal);
      if (!this._current(id, epoch, controller.signal)) break;
      if (this.getOperations(id).some(operation => !['succeeded', 'failed'].includes(operation.status))) return this._status(id, epoch, 'blocked', { code: 'OUTCOME_UNKNOWN', message: 'Verification command effects are unresolved. Inspect and reconcile them before continuing.' });
      if (evaluation.code && !diagnoseIncident({ code: evaluation.code }).route && evaluation.code !== 'UNREGISTERED_ACCEPTANCE') {
        await this._recover(id, epoch, { code: evaluation.code, message: 'Verification requires owner intervention before work can continue.', checks: evaluation.checks }); continue;
      }
      if (this.getTask(id).pendingMessages?.length) continue;
      if (evaluation.status === 'pass') {
        const verifiedTask = this.getTask(id);
        if (verifiedTask.fixtureId && verifiedTask.initialSnapshot) {
          const currentSnap = await taskSnapshot(verifiedTask.workspace);
          if (!this._current(id, epoch, controller.signal)) break;
          const initialPaths = new Set(verifiedTask.initialSnapshot.files.map(f => f.path));
          const initialContents = new Map(verifiedTask.initialSnapshot.files.map(f => [f.path, f.content]));
          const newFiles = currentSnap.files.filter(f => !initialPaths.has(f.path));
          const modifiedFiles = currentSnap.files.filter(f => initialContents.has(f.path) && initialContents.get(f.path) !== f.content && !f.path.startsWith('test/'));
          if (newFiles.length === 0 && modifiedFiles.length === 0) {
            await this._recover(id, epoch, { code: 'INCOMPLETE_TASK', message: 'Fixture tests passed but no source files were changed or created. The model likely fixed the existing test scaffold instead of building the requested objective.', retryable: true });
            continue;
          }
        }
        this._learnCompletion(id);
        return this.store.updateTask(id, current => { current.status = 'completed'; current.completionKind = 'verified'; current.completedAt = new Date().toISOString(); current.blocker = null; current.todos = reconcileTodosForStatus(current.todos, 'completed'); return current; }, 'task.completed', { completionKind: 'verified', snapshotHash: evaluation.snapshotHash });
      }
      const pending = this.getTask(id);
      if (evaluation.status === 'unknown' && (!pending.fixtureId || pending.followups?.length) && pending.acceptance?.mode === 'owner' && response.finish !== 'continue') return this._status(id, epoch, 'waiting_input', { code: 'UNREGISTERED_ACCEPTANCE', message: 'No independent executable acceptance checks are registered for the current task requirements. Review the current changes, then accept this snapshot or continue the task.', snapshotHash: evaluation.snapshotHash });
      await this._recover(id, epoch, { code: evaluation.status === 'unknown' ? 'VERIFICATION_UNKNOWN' : 'INCOMPLETE_TASK', message: 'Required acceptance evidence is missing or failing.', checks: evaluation.checks });
    }
    return this.getTask(id);
  }
  _current(id, epoch, signal) { const task = this.getTask(id); return !signal?.aborted && task.epoch === epoch && active.has(task.status) && this.crew.workerCurrent(task); }
  _resolvePendingProviders(task) {
    const raw = Array.isArray(task?.pendingProviders) ? task.pendingProviders : [];
    if (!raw.length) return null;
    const valid = [...new Set(raw)].filter(pid => typeof pid === 'string' && Boolean(this.selectedProvider(pid, task.workspaceKind)));
    return valid.length ? valid : null;
  }
  _promotePendingProviders(id) {
    const current = this.getTask(id);
    if (!current || !Array.isArray(current.pendingProviders) || !current.pendingProviders.length) return null;
    if (active.has(current.status) || current.status === 'cancelled' || this.broker.locks.has(id)) return null;
    const selected = this._resolvePendingProviders(current);
    if (!selected) {
      return this.store.updateTask(id, value => { value.pendingProviders = null; return value; }, 'providers.queued', { to: null, cleared: true, reason: 'unavailable' });
    }
    return this.store.updateTask(id, value => {
      value.providers = selected;
      value.providerId = selected[0];
      value.providerIndex = 0;
      value.routing = { primaryId: selected[0], cooldowns: {}, primaryReturnUsed: false, contributions: {} };
      value.pendingProviders = null;
      return value;
    }, 'providers.updated', { from: current.providers, to: selected, providerId: selected[0], source: 'owner', promotedFromQueue: true });
  }
  _applyPending(id, snapshot) {
    const task = this.getTask(id), messages = task.pendingMessages || [];
    if (!messages.length) return task;
    if (this.getOperations(id).some(operation => !['succeeded', 'failed'].includes(operation.status))) throw fault('OUTCOME_UNKNOWN', 'Reconcile unresolved operations before applying queued instructions.');
    const appliedAt = new Date().toISOString();
    const additions = messages.map((message, index) => ({ ...message, appliedAt, contractVersion: (task.contractVersion || 1) + index + 1 }));
    const queuedAttachments = additions.flatMap(m => (Array.isArray(m.attachments) ? m.attachments : [])).slice(-4);
    const pendingRoute = this._resolvePendingProviders(task);
    const baseTask = pendingRoute
      ? {
          ...task,
          providers: pendingRoute,
          providerId: pendingRoute[0],
          providerIndex: 0,
          routing: { primaryId: pendingRoute[0], cooldowns: {}, primaryReturnUsed: false, contributions: {} },
          pendingProviders: null,
        }
      : task;
    const proposed = {
      ...withFollowups(baseTask, [...(task.followups || []), ...additions]),
      pendingMessages: [],
      ...(pendingRoute ? { pendingProviders: null } : {}),
      ...(queuedAttachments.length ? { attachments: queuedAttachments } : {}),
    };
    // Preflight the complete new contract before atomically consuming the queue.
    const pendingProvider = this.selectedProvider(proposed.providerId, proposed.workspaceKind);
    buildContext({ task: { ...proposed, calls: proposed.calls + 1, version: task.version + 2, eventSeq: task.eventSeq + 2 }, provider: pendingProvider, history: this.getRecentEvents(id), totalHistoryCount: task.eventSeq + 2, files: snapshot.files, snapshotHash: snapshot.snapshotHash, learning: this.getLearning(), memories: this._memoriesForTask(proposed) });
    return this.store.updateTask(id, () => proposed, 'user.messages.applied', { ids: additions.map(message => message.id), contractVersion: proposed.contractVersion, source: 'owner', ...(pendingRoute ? { providerId: pendingRoute[0], providers: pendingRoute } : {}) });
  }
  _status(id, epoch, status, blocker = null) {
    if (this.getTask(id).epoch !== epoch) return this.getTask(id);
    return this.store.updateTask(id, task => {
      task.status = status;
      task.blocker = blocker;
      task.todos = reconcileTodosForStatus(task.todos, status, blocker?.code || null);
      return task;
    }, 'task.status', { status, blocker });
  }
  async _waitForRetry(id, epoch, signal) {
    while (this._current(id, epoch, signal)) {
      const task = this.getTask(id);
      const catalog = Boolean(task.answerRace) || isCatalogModel(task.providerId);
      const key = catalog ? catalogWaitKey : providerIdentity(task.providerId, this.providers.get(task.providerId));
      const pending = task.routing?.pendingRetry;
      const matches = pending?.providerKey === key && pending.contractVersion === (task.contractVersion || 1);
      // Owner messages supersede local backoff, but never a provider's Retry-After.
      const until = Math.max(task.providerNotBefore?.[key] || 0, matches && !task.pendingMessages?.length ? pending.retryAt : 0);
      const remaining = until - Date.now();
      if (remaining <= 0) return true;
      if (catalog) {
        const autoShortRetry = ['VENICE_RATE_LIMIT', 'PROVIDER_TIMEOUT', 'PROVIDER_FAILURE', 'PROVIDER_ERROR', 'provider_incomplete'].includes(pending?.reason) && matches && remaining <= 15000 && task.policy?.autoContinue !== false && !task.pendingMessages?.length;
        if (!autoShortRetry) {
          this._status(id, epoch, 'waiting_input', { code: 'VENICE_RETRY_AFTER', retryAt: until, message: 'Venice asked this chat to wait before sending another request.' });
          return false;
        }
      }
      if (remaining > 60000) {
        this._status(id, epoch, 'waiting_input', { code: 'RETRY_AFTER_LIMIT', message: 'Provider requested a longer wait. Resume after the recorded time or choose another provider.', retryAt: until });
        return false;
      }
      if (task.status !== 'recovering') this._status(id, epoch, 'recovering');
      try { await delay(Math.min(remaining, 250), undefined, { signal }); }
      catch (cause) { if (signal.aborted) return false; throw cause; }
    }
    return false;
  }
  async _turn(provider, context, parentSignal, timeoutMs, profile, onDelta, taskId = null) {
    const child = new AbortController();
    let timer;
    let rejectAbort;
    const stopped = new Promise((_, reject) => { rejectAbort = reject; });
    const abort = () => { child.abort(parentSignal.reason); rejectAbort(fault('ABORTED', 'Provider request cancelled.')); };
    parentSignal.addEventListener('abort', abort, { once: true });
    if (parentSignal.aborted) abort();
    const abortFn = taskId ? () => {
      child.abort('steer_preempt');
      rejectAbort(fault('STEER_PREEMPTED', 'Preempted by new owner steer instruction.'));
    } : null;
    if (taskId && abortFn) {
      this._activeTurnAbort.set(taskId, abortFn);
    }
    const { privacy, onOutbound, extraSecrets } = this.outboundOptions();
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => { child.abort(); reject(fault('PROVIDER_TIMEOUT', `Provider exceeded ${timeoutMs} ms.`)); }, timeoutMs); });
    const safeOnDelta = onDelta ? (delta => { if (!child.signal.aborted) onDelta(delta); }) : undefined;
    const turnPromise = Promise.resolve().then(() => provider.turn(context, { signal: child.signal, turnTimeoutMs: timeoutMs, privacy, onOutbound, extraSecrets, ...(profile ? { requestProfile: profile } : {}), ...(safeOnDelta ? { onDelta: safeOnDelta } : {}) }));
    turnPromise.catch(() => {});
    try { return await Promise.race([turnPromise, stopped, timeout]); }
    finally {
      if (taskId && this._activeTurnAbort.get(taskId) === abortFn) this._activeTurnAbort.delete(taskId);
      clearTimeout(timer);
      parentSignal.removeEventListener('abort', abort);
    }
  }
  async _verify(id, epoch, signal) {
    this._status(id, epoch, 'verifying');
    this.store.updateTask(id, task => { task.verification = null; return task; });
    const before = await taskSnapshot(this.getTask(id).workspace);
    if (!this._current(id, epoch, signal) || this.getTask(id).pendingMessages?.length) return { status: 'unknown', snapshotHash: before.snapshotHash, checks: [] };
    let result;
    try {
      const task = this.getTask(id);
      // Owner commands may mutate files. Use the same durable dispatch journal
      // as explicit check.run calls so a crash or uncertain drainage cannot replay.
      if (task.checks?.length && task.checksContractVersion === (task.contractVersion || 1)) {
        result = await this.broker.execute(id, { id: `controller-verify-${epoch}-${task.calls}`, name: 'check.run', args: {} }, { epoch, signal });
        if (result?.ok === false) result = { status: 'unknown', code: result.error?.code, snapshotHash: before.snapshotHash, checks: [{ name: 'Owner commands', status: 'unknown', detail: result.error?.message || 'Command verification failed.' }] };
      } else result = this.evaluator ? await evaluateBounded(this.evaluator, task, { signal }) : { status: 'unknown', snapshotHash: before.snapshotHash, checks: [{ name: 'acceptance', status: 'unknown', detail: 'No independent evaluator configured.' }] };
    } catch (cause) { result = { status: 'unknown', code: cause.code, snapshotHash: before.snapshotHash, checks: [{ name: 'evaluator', status: 'unknown', detail: cause.message }] }; }
    if (result.detachedObserved || result.outcomeUncertain || result.drainUncertain || result.checks?.some(check => check.detachedObserved || check.outcomeUncertain || check.drainUncertain)) result = { ...result, status: 'unknown', code: 'EXECUTION_OUTCOME_UNKNOWN' };
    const after = await taskSnapshot(this.getTask(id).workspace);
    result = bindVerification(result, before, after);
    const currentTask = this.getTask(id);
    if (result.status === 'unknown' && !result.code && (!currentTask.fixtureId || currentTask.followups?.length) && currentTask.acceptance?.mode === 'owner') result = { ...result, code: 'UNREGISTERED_ACCEPTANCE' };
    if (this._current(id, epoch, signal)) {
      this.store.updateTask(id, task => { task.verification = result; return task; }, 'evaluation.completed', result);
      if (result.status === 'pass') this._recordHyperTunerSignal(id, 'verification_pass');
      else if (result.status === 'fail') this._recordHyperTunerSignal(id, 'verification_fail');
    }
    return result;
  }
  _requiredTools(task) { return taskTools(task).filter(tool => task.execution?.enabled || tool.name !== 'process.run').map(tool => tool.name); }
  _progress(id, epoch, providerId, snapshotHash) {
    if (!this._current(id, epoch)) return;
    let task = this.store.updateTask(id, current => {
      current.routing ||= { primaryId: current.providers[0], cooldowns: {}, primaryReturnUsed: false, contributions: {} };
      current.routing.contributions ||= {};
      const key = providerIdentity(providerId, this.providers.get(providerId));
      if (current.routing.contributions[providerId]?.providerKey !== key) current.routing.contributions[providerId] = { categories: [], providerKey: key };
      const contribution = current.routing.contributions[providerId];
      const category = current.routing.excursion?.providerId === providerId ? current.routing.excursion.category : 'completion';
      if (!contribution.categories.includes(category)) contribution.categories.push(category);
      contribution.snapshotHash = snapshotHash;
      return current;
    });
    const routing = task.routing, primary = routing.primaryId || task.providers[0];
    // Sticky refusal failover: once we switched away from a declining model and the new model is making progress, stick with it!
    const refusalExcursion = ['content_restriction', 'refusal'].includes(routing.excursion?.category)
      || (Array.isArray(routing.declinedProviders) && routing.declinedProviders.includes(primary));
    if (task.policy.stickyOnRefusal !== false && refusalExcursion) return;
    if (task.policy.mode !== 'adaptive' || task.policy.returnToPrimary === false || routing.primaryReturnUsed || providerId === primary || routing.excursion?.providerId !== providerId) return;
    if (candidateEligibility(this.providers.get(primary), this._requiredTools(task))) return;
    if ((task.providerNotBefore?.[providerIdentity(primary, this.providers.get(primary))] || 0) > Date.now()) return;
    if (this.getOperations(id).some(operation => !['succeeded', 'failed'].includes(operation.status))) return;
    const wasEscalated = Boolean(routing.excursion?.escalated);
    const fromTier = providerTier(this.providers.get(providerId));
    const toTier = providerTier(this.providers.get(primary));
    task = this.store.updateTask(id, current => {
      current.providerId = primary; current.providerIndex = current.providers.indexOf(primary);
      current.routing.primaryReturnUsed = true;
      current.routing.cooldowns ||= {}; delete current.routing.cooldowns[primary];
      current.routing.lastCheckpointHash = snapshotHash;
      current.routing.excursion = null;
      current.strategy = 'continue'; current.stallSignature = null; current.stallTurns = 0;
      return current;
    }, 'model.switched', { from: providerId, to: primary, reason: 'RETURN_TO_PRIMARY', checkpointHash: snapshotHash, ...(wasEscalated ? { deescalated: true, fromTier, toTier } : {}), note: 'Successful fallback batch changed the workspace; all dispatched operations are settled. Automatic return is limited to once per task contract.' });
    return task;
  }
  pause(id) {
    // Crew pause fences each worker. Keep the parent's contract epoch stable so
    // resuming the same crew can continue its original budget and deadline.
    this._turnPreempted.delete(id);
    this._abortTaskSidecars(id);
    this._abortTaskSubagents(id);
    if (this.crew.busy(id)) { this.crew.pause(id); return this.getTask(id); }
    const task = this.getTask(id);
    if (terminal.has(task.status)) {
      this.runs.get(id)?.controller.abort();
      return task;
    }
    const changed = this.store.updateTask(id, current => { current.status = 'paused'; current.epoch += 1; current.todos = reconcileTodosForStatus(current.todos, 'paused'); return current; }, 'task.status', { status: 'paused' });
    this.runs.get(id)?.controller.abort(); return changed;
  }
  cancel(id) {
    this._turnPreempted.delete(id);
    this._abortTaskSidecars(id);
    this._abortTaskSubagents(id);
    this.crew.cancel(id);
    const task = this.getTask(id);
    // Cleanly tear down any persistent ACP sessions and browser session tied to this task.
    for (const p of new Set(this.providers.values())) {
      try { p?.dropTaskSession?.(id)?.catch?.(() => {}); } catch {}
    }
    try { this.broker?.browser?.closeSession?.(id)?.catch?.(() => {}); } catch {}
    if (terminal.has(task.status)) {
      this.runs.get(id)?.controller.abort();
      this._cleanupTaskSubagents(id).catch(() => {});
      return task;
    }
    const changed = this.store.updateTask(id, current => {
      current.status = 'cancelled';
      current.epoch += 1;
      current.pendingApproval = null;
      current.approvedOnceCall = null;
      current.todos = reconcileTodosForStatus(current.todos, 'cancelled');
      return current;
    }, 'task.status', { status: 'cancelled' });
    this.runs.get(id)?.controller.abort();
    this._cleanupTaskSubagents(id).catch(() => {});
    return changed;
  }
  resume(id) {
    this.crew.assertIdle(id);
    const task = this.getTask(id);
    const hasQueued = Boolean(task.pendingMessages?.length || task.deferredMessages?.length);
    if (task.status === 'cancelled' || (terminal.has(task.status) && !hasQueued) || active.has(task.status) || task.status === 'queued') return task;
    if (this.runs.has(id) || this.broker.locks.has(id)) throw fault('RUN_DRAINING', 'Workspace work is still settling; retry resume shortly.');
    this._promotePendingProviders(id);
    return this.store.updateTask(id, current => {
      const ensured = this._ensureLiveProviderTask(current);
      const nextPolicy = !current.fixtureId && current.status === 'paused_budget' && current.calls >= (current.policy?.maxCalls || 0)
        ? { ...(current.policy || defaultPolicy), maxCalls: Math.min(10000, Math.max((current.policy?.maxCalls || 600), current.calls + 300)) }
        : ensured.policy;
      return {
        ...ensured,
        policy: nextPolicy,
        status: 'queued',
        blocker: null,
        pendingApproval: null,
        completionKind: current.status === 'completed' ? null : ensured.completionKind,
      };
    }, 'task.status', { status: 'queued' });
  }
  updatePolicy(id, patch) {
    this.crew.assertIdle(id);
    const task = this.getTask(id);
    const policy = normalizePolicy(patch, task.policy);
    return this.store.updateTask(id, current => { current.policy = policy; return current; }, 'policy.updated', { policy });
  }
  _assertOwnerSettingsIdle(id) {
    if (this.closed) throw fault('RUNTIME_CLOSED', 'Runtime is closed.');
    this.crew.assertIdle(id);
    if (this.sourceChanges.busy(id)) throw fault('SOURCE_BUSY', 'Source changes are still settling.');
    const task = this.getTask(id);
    if (active.has(task.status)) throw fault('TASK_ACTIVE', 'Pause the task before changing owner settings.');
    if (this.runs.has(id) || this.broker.locks.has(id)) throw fault('RUN_DRAINING', 'Previous work is still settling.');
    if (task.status === 'cancelled') throw fault('TASK_TERMINAL', 'Cancelled task settings cannot change.');
    if (this.getOperations(id).some(operation => !['succeeded', 'failed'].includes(operation.status))) throw fault('OUTCOME_UNKNOWN', 'Reconcile unresolved operations before changing permissions or checks.');
    return task;
  }
  updateExecution(id, patch) {
    const task = this._assertOwnerSettingsIdle(id), execution = normalizeExecution(patch, task.execution);
    return this.store.updateTask(id, current => {
      current.execution = execution; current.epoch += 1; current.verification = null;
      if (current.status === 'completed') { current.status = 'paused'; current.completionKind = null; delete current.completedAt; delete current.acceptedSnapshotHash; }
      return current;
    }, 'execution.updated', { execution, source: 'owner' });
  }
  updateChecks(id, checks) {
    this._assertOwnerSettingsIdle(id); checks = normalizeChecks(checks);
    return this.store.updateTask(id, current => {
      current.checks = checks; current.checksContractVersion = current.contractVersion || 1; current.epoch += 1; current.verification = null;
      if (current.status === 'completed') { current.status = 'paused'; current.completionKind = null; delete current.completedAt; delete current.acceptedSnapshotHash; }
      return current;
    }, 'checks.updated', { checks, source: 'owner' });
  }
  updatePersona(id, persona) {
    this._assertOwnerSettingsIdle(id); persona = normalizePersona(persona);
    return this.store.updateTask(id, current => { current.persona = persona; return current; }, 'persona.updated', { persona, source: 'owner' });
  }
}

attachRuntimeMixin(Runtime, RuntimeSubagentsConclaveMixin);
attachRuntimeMixin(Runtime, RuntimeRecoveryMixin);
attachRuntimeMixin(Runtime, RuntimeOverseerOpsMixin);
attachRuntimeMixin(Runtime, RuntimeLifecycleMixin);
