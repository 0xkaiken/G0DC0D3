/* GodCode operator console. Dependency-free, same-origin, observed data only. */
'use strict';

const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
// Conversation Autopilot UI lives in public/autopilot-ui.js (window.G0DAutopilot).
function formatAutopilotRemaining(expiresAt) { return window.G0DAutopilot?.formatRemaining?.(expiresAt) || '<1m'; }
function renderAutopilotBanner(task) { return window.G0DAutopilot?.renderBanner?.(task); }
function openAutopilotDialog(taskId, overrides) { return window.G0DAutopilot?.open?.(taskId, overrides); }
function stopAutopilotForTask(taskId) { return window.G0DAutopilot?.stop?.(taskId); }
const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const pretty = (value) => typeof value === 'string' ? value : JSON.stringify(value, null, 2) ?? '';
const ACTIVE = new Set(['running', 'recovering', 'verifying']);
const RESUMABLE = new Set(['paused', 'paused_budget', 'waiting_input', 'blocked', 'failed']);
const TERMINAL = new Set(['completed', 'cancelled']);
const state = { tasks: [], providers: [], fixtures: [], capabilities: [], limitations: [], benchmark: null, skills: [], permissions: null };
let selectedId = null;
let selectedData = null;
let currentTab = 'timeline';
let hasConnected = false;
let refreshing = false;
let refreshQueued = false;
let selectionVersion = 0;
let actionBusy = false;
let createBusy = false;
let createSource = 'fixture';
let importPreview = null;
let importPreviewBusy = false;
let importPreviewVersion = 0;
let autoPreviewTimer = null;
const RECENT_PROJECTS_KEY = 'g0dc0d3.recentProjects';
const PENDING_PROJECT_KEY = 'g0dc0d3.pendingProject';
let pendingProjectPreview = null;
let pendingProjectPreviewSeq = 0;
let pendingProject = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(PENDING_PROJECT_KEY) || 'null');
    if (raw && typeof raw.path === 'string' && raw.path.trim()) {
      const cleaned = raw.path.trim().replace(/[\\/]+$/, '') || raw.path.trim();
      const name = cleaned.split(/[\\/]/).filter(Boolean).pop() || cleaned;
      return { path: cleaned, name, mode: raw.mode === 'worktree' ? 'worktree' : 'copy' };
    }
  } catch {}
  return null;
})();
let routeTaskId = null;
let routeDirty = false;
let streamSource = null;
let streamTaskId = null;
let streamText = '';
let streamThinking = '';
let streamThinkingExpanded = false;
let streamThinkingSegments = 0;
let streamThinkingActive = false;
let streamToolName = '';
let streamTurnStartedAt = 0;
let streamTextStartedAt = 0;
let godmodeSurgeTimer = null;
let liveElapsedTimer = null;
const tabScrollPositions = new Map();
let overseerDirectivesDraft = null;
let routeBusy = false;
let detailSignature = '';
let listSignature = '';
let fixtureSignature = '';
let benchmarkSignature = '';
let toastTimer;
let refreshTimer;
let welcomeRequested = false;
let composerScope = null;
let createProjectObjective = '';
let createComposerOrigin = null;
let createProviderSelections = new Map();
let createPreferredSelections = new Map();
const composerDrafts = new Map();
const composerDraftTimes = new Map();
let draftStorageAvailable = true;
let draftPlanMode = false;
let planModeBusy = false;
const EFFORT_META = Object.freeze({
  fast: { label: 'Fast', icon: '○', desc: 'Instant replies · OAI reasoning low · Gemini thinking low' },
  medium: { label: 'Medium', icon: '◔', desc: 'Balanced speed & planning · OAI medium · Gemini medium (default)' },
  high: { label: 'High', icon: '◕', desc: 'Deep reasoning & checklists · OAI high · Gemini high' },
  max: { label: 'Max', icon: '●', desc: 'Exhaustive reasoning · OAI xhigh · Gemini high + full verification' },
});
let draftEffort = (() => {
  try {
    const saved = String(localStorage.getItem('g0dc0d3.effort') || '').toLowerCase();
    return Object.hasOwn(EFFORT_META, saved) ? saved : 'medium';
  } catch { return 'medium'; }
})();
const APP_MODE_STARTERS = Object.freeze({
  godmode: [
    { icon: '◎', title: 'Browse & research', prompt: 'Open Hacker News in the browser and summarize the top 5 AI stories right now' },
    { icon: '✦', title: 'Build live canvas', prompt: 'Build an interactive neon cyberpunk audio visualizer in a single HTML file' },
    { icon: '∞', title: 'Deep dive', prompt: 'Break down the most surprising recent breakthroughs in open-weight LLMs and inference speed' },
  ],
  godcode: [
    { icon: '⌨', title: 'Build a CLI tool', prompt: 'Write a Python CLI tool that converts CSV files to SQLite databases with tests' },
    { icon: '{ }', title: 'Create a REST API', prompt: 'Create a REST API with Express.js that manages a todo list with CRUD operations and unit tests' },
    { icon: '⎇', title: 'Debug & test repo', prompt: 'Inspect this repository, run the test suite, identify any failing checks or edge cases, and propose a minimal fix' },
  ],
});
let qolPrefs = (() => {
  const defaults = { sendKey: 'enter', autoOpenPreview: true, expandThinking: false, pauseBackdrop: false, completionChime: true };
  try {
    const raw = JSON.parse(localStorage.getItem('g0dc0d3.qol.v1') || '{}');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return {
        sendKey: raw.sendKey === 'mod_enter' ? 'mod_enter' : 'enter',
        autoOpenPreview: raw.autoOpenPreview !== false,
        expandThinking: raw.expandThinking === true,
        pauseBackdrop: raw.pauseBackdrop === true,
        completionChime: raw.completionChime !== false,
      };
    }
  } catch {}
  return defaults;
})();
function updateQolPrefs(patch = {}) {
  qolPrefs = {
    ...qolPrefs,
    ...(patch.sendKey !== undefined ? { sendKey: patch.sendKey === 'mod_enter' ? 'mod_enter' : 'enter' } : {}),
    ...(patch.autoOpenPreview !== undefined ? { autoOpenPreview: Boolean(patch.autoOpenPreview) } : {}),
    ...(patch.expandThinking !== undefined ? { expandThinking: Boolean(patch.expandThinking) } : {}),
    ...(patch.pauseBackdrop !== undefined ? { pauseBackdrop: Boolean(patch.pauseBackdrop) } : {}),
    ...(patch.completionChime !== undefined ? { completionChime: Boolean(patch.completionChime) } : {}),
  };
  try { localStorage.setItem('g0dc0d3.qol.v1', JSON.stringify(qolPrefs)); } catch {}
  if (patch.completionChime !== undefined && window.G0DAlerts) {
    window.G0DAlerts.update({ soundsEnabled: Boolean(patch.completionChime), ...(patch.completionChime ? { muted: false } : {}) });
  }
  syncComposerShortcutHints();
  window.G0DThemes?.setMotionPaused?.(qolPrefs.pauseBackdrop);
  return qolPrefs;
}
function playCompletionChime(kind = 'done', { force = false } = {}) {
  if (window.G0DAlerts) {
    return window.G0DAlerts.playSound(kind, { force });
  }
  if (!force && qolPrefs.completionChime === false) return false;
  return false;
}
function syncComposerShortcutHints() {
  const input = $('#composer-input');
  const keys = $('#composer-keys');
  const mod = qolPrefs.sendKey === 'mod_enter';
  const msg = mod ? 'Press / to focus. ⌘/Ctrl + Enter to send. Enter for a new line.' : 'Press / to focus. Enter to send. Shift + Enter for a new line.';
  if (input) input.title = msg;
  if (keys) keys.textContent = mod ? '⌘/Ctrl + Enter to send. Enter for a new line.' : 'Enter to send. Shift + Enter for a new line.';
}
function resetPanelLayout() {
  for (const key of ['g0dc0d3.sidebarWidth', 'g0dc0d3.sidebarSplitWidth', 'g0dc0d3.artifactWidth', 'g0dc0d3.inspectorWidth', 'g0dc0d3.fileTreeWidth', 'g0dc0d3.composerHeight', 'g0dc0d3.consoleHeight']) {
    try { localStorage.removeItem(key); } catch {}
  }
  const root = document.documentElement;
  for (const prop of ['--sidebar-width', '--sidebar-split-width', '--artifact-width', '--inspector-width', '--file-tree-width', '--console-height', '--artifact-console-height', '--composer-height']) {
    root.style.removeProperty(prop);
  }
  applyComposerHeight(null);
}
function clearRecentModels() {
  recentModels = [];
  try { localStorage.removeItem('g0dc0d3.recentModels'); } catch {}
}
window.G0DQol = {
  get: () => ({ ...qolPrefs, ...(window.G0DAlerts ? { completionChime: !window.G0DAlerts.get().muted && window.G0DAlerts.get().soundsEnabled } : {}) }),
  update: updateQolPrefs,
  resetLayout: resetPanelLayout,
  clearRecentModels,
  playChime: playCompletionChime,
};
window.addEventListener('godcode-alerts-changed', ev => {
  const detail = ev?.detail;
  if (detail && typeof detail === 'object') {
    qolPrefs.completionChime = !detail.muted && Boolean(detail.soundsEnabled);
  }
});

let appMode = (() => {
  try {
    const saved = String(localStorage.getItem('g0dc0d3.appMode') || '').toLowerCase();
    return saved === 'godcode' ? 'godcode' : 'godmode';
  } catch { return 'godmode'; }
})();

function renderStarterSuggestions() {
  const box = $('#composer-suggestions');
  if (!box || box.hidden || box.classList.contains('hidden')) return;
  const items = APP_MODE_STARTERS[appMode] || APP_MODE_STARTERS.godmode;
  box.innerHTML = items.map(item =>
    `<button type="button" data-starter-prompt="${escapeHTML(item.prompt)}"><span class="starter-icon" aria-hidden="true">${escapeHTML(item.icon)}</span><span class="starter-copy"><strong>${escapeHTML(item.title)}</strong></span><span class="starter-arrow" aria-hidden="true">↗</span></button>`
  ).join('');
}

function isCodingWorkspaceTask(task) {
  if (!task) return false;
  return task.workspaceKind !== 'conversation' || Boolean(task.sourcePath) || Boolean(task.fixtureId) || Boolean(task.codeWorkspace);
}

function syncWorkspaceContext(taskOverride = undefined) {
  const activeTask = taskOverride !== undefined
    ? taskOverride
    : (selectedData?.task?.id === selectedId ? selectedData.task : null);
  const hasWorkspace = Boolean(activeTask ? isCodingWorkspaceTask(activeTask) : pendingProject?.path);
  const next = hasWorkspace ? 'godcode' : 'godmode';
  appMode = next;
  document.body.dataset.appMode = next;
  document.body.dataset.hasWorkspace = String(hasWorkspace);
  const brandWordmark = $('#sidebar-brand-wordmark');
  if (brandWordmark) {
    brandWordmark.textContent = 'GODMODƎ';
    brandWordmark.setAttribute('aria-label', 'GodMode');
  }
  $('#sidebar-brand')?.setAttribute('aria-label', 'GODMODƎ home');
  setText('#sidebar-list-label', 'Chats');
  setText('#new-thread-label', 'New chat');
  const headline = $('#welcome-headline');
  if (headline) {
    const customHeadline = (homeDashState?.customHeadline || '').trim();
    if (customHeadline) {
      headline.textContent = customHeadline;
      headline.classList.remove('hidden');
    } else {
      headline.textContent = '';
      headline.classList.add('hidden');
    }
  }
  renderHomeDashboard();
  setVisible('#welcome-godcode-sub', false);
  renderStarterSuggestions();
  syncAdaptiveCompactUI();
  if (!hasWorkspace) {
    draftPlanMode = false;
    window.closeChatCode?.();
  }
  if (!selectedId) {
    setText('#workspace-context', hasWorkspace && pendingProject?.name ? pendingProject.name : 'GODMODƎ');
    setText('#workspace-subcontext', hasWorkspace ? 'Project workspace' : 'New chat');
  }
  renderComposer();
}

function applyAppMode(mode, { notify = false, switchView = false } = {}) {
  if (mode === 'godcode') {
    if (!selectedId && !pendingProject?.path) {
      toggleProjectPopover();
      if (notify) toast('Attach a folder or repository to unlock coding tools.');
      return;
    }
    syncWorkspaceContext();
    if (notify) toast('Coding tools active for this workspace.');
    return;
  }
  if (switchView && selectedData?.task && isCodingWorkspaceTask(selectedData.task)) {
    newConversation();
  } else if (pendingProject?.path) {
    setPendingProject(null, 'copy', { notify: false });
  } else {
    syncWorkspaceContext();
  }
  if (notify) toast('GODMODƎ — sovereign local workspace.');
}
let effortBusy = false;
let stripActionBusy = false;
let checkpointsCacheKey = '';
let checkpointsRequestSeq = 0;
let checkpointsData = [];
let checkpointRestoreBusy = false;
let approvalBusy = false;
let commitBusy = false;
let commitFormOpen = false;
let skillsFetchVersion = 0;
const planBannerDismissedVersion = new Map();
const copyCodeTimers = new WeakMap();
let composerAutocompleteState = { visible: false, accept: null, shouldDeferEnter: () => false };
try {
  const records = JSON.parse(localStorage.getItem('g0dc0d3.drafts.v1') || '[]');
  if (Array.isArray(records)) for (const record of records.slice(-20)) {
    if (record && typeof record.key === 'string' && record.key.length < 100
      && typeof record.text === 'string' && record.text.length <= 30000
      && Number.isFinite(record.savedAt) && Date.now() - record.savedAt < 7 * 86400000) {
      composerDrafts.set(record.key, record.text);
      composerDraftTimes.set(record.key, record.savedAt);
    }
  }
} catch { draftStorageAvailable = false; }
function saveComposerDraft(key, text) {
  const now = Date.now(), previousText = composerDrafts.get(key), previousTime = composerDraftTimes.get(key);
  composerDrafts.delete(key);
  composerDraftTimes.delete(key);
  if (text) {
    composerDrafts.set(key, text);
    composerDraftTimes.set(key, text === previousText && Number.isFinite(previousTime) ? previousTime : now);
  }
  for (const draftKey of composerDrafts.keys()) {
    if (now - composerDraftTimes.get(draftKey) >= 7 * 86400000) {
      composerDrafts.delete(draftKey);
      composerDraftTimes.delete(draftKey);
    }
  }
  while (composerDrafts.size > 20) {
    const oldest = composerDrafts.keys().next().value;
    composerDrafts.delete(oldest);
    composerDraftTimes.delete(oldest);
  }
  try {
    if (composerDrafts.size) localStorage.setItem('g0dc0d3.drafts.v1', JSON.stringify([...composerDrafts].map(([key, text]) => ({ key, text, savedAt: composerDraftTimes.get(key) }))));
    else localStorage.removeItem('g0dc0d3.drafts.v1');
    draftStorageAvailable = true;
  } catch { draftStorageAvailable = false; }
}
const composerProviderDrafts = new Map();
const composerErrors = new Map();
const messageBusyTasks = new Set();
const messageSubmissions = new Map();
let sourceReview = null;
let sourceActionBusy = false;
let crewReview = null;
const crewRequests = new Set();
const projectLabels = new Map();
const fileSelections = new Map();
const fileQueries = new Map();
const filePages = new Map();
let fileSignature = '';
let filePanelTaskId = null;
const changeSelections = new Map();
let changesSignature = "";
let commandItems = [];
let commandIndex = 0;
let commandReturnFocus = null;
let preferredProvider = null, preferredVeniceBackup = null;
try { preferredVeniceBackup = JSON.parse(localStorage.getItem('g0dc0d3.veniceBackup')); } catch {}
let connectionBusy = false;
try { preferredProvider = localStorage.getItem('g0dc0d3.preferredProvider'); } catch {}
const narrowLayout = window.matchMedia('(max-width: 900px)');
const TEXT_SIZES = new Set(['comfortable', 'large', 'extra-large']);

function applyTextSize(value) {
  document.documentElement.dataset.textSize = TEXT_SIZES.has(value) ? value : 'comfortable';
}
try { applyTextSize(JSON.parse(localStorage.getItem('g0dc0d3.display') || '{}')?.textSize); }
catch { applyTextSize('comfortable'); }

try {
  const remembered = localStorage.getItem('g0dc0d3.selectedTask');
  welcomeRequested = remembered === 'welcome';
  selectedId = welcomeRequested ? null : remembered;
} catch { /* Optional UI preference only. */ }

function humanize(value) { return String(value ?? 'unknown').replace(/[_.-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function toolPhaseLabel(name, args) {
  if (name === 'repo.read') return `Reading ${args?.path ? args.path.split('/').pop() : 'file'}…`;
  if (name === 'repo.write') return `Writing ${args?.path ? args.path.split('/').pop() : 'file'}…`;
  if (name === 'repo.patch') return `Patching ${args?.path ? args.path.split('/').pop() : 'file'}…`;
  if (name === 'repo.search') return `Searching${args?.query ? ' for ' + args.query.slice(0, 30) : ''}…`;
  if (name === 'repo.list') return 'Listing files…';
  if (name === 'process.run') return `Running ${args?.command ? args.command.split(/\s/)[0].slice(0, 20) : 'command'}…`;
  if (name === 'check.run') return 'Running checks…';
  if (name === 'git.diff') return 'Checking diff…';
  if (name === 'git.log') return 'Reading git log…';
  if (name === 'git.commit') return 'Committing…';
  if (name === 'task.history') return 'Searching history…';
  if (name === 'web.search') return `Searching web${args?.query ? `: ${String(args.query).slice(0, 28)}` : ''}…`;
  if (name === 'web.fetch') return 'Reading web page…';
  if (name === 'browser.open') return `Opening browser${args?.url ? `: ${String(args.url).replace(/^https?:\/\//i, '').slice(0, 32)}` : ''}…`;
  if (name === 'browser.snapshot') return 'Inspecting browser page…';
  if (name === 'browser.act') return `Browser ${args?.action || 'action'}${args?.ref ? ` (${args.ref})` : ''}…`;
  if (name === 'browser.screenshot') return 'Capturing browser view…';
  if (name === 'browser.eval') return 'Evaluating page JS…';
  if (name === 'browser.close') return 'Closing browser…';
  return `Running ${name}…`;
}
function kindLabel(kind) { return kind === 'scripted' ? 'Scripted' : kind === 'codex' ? 'Live · Codex' : kind === 'claude' ? 'Live · Claude Code' : kind === 'antigravity-cli' ? 'Live · Google Antigravity' : kind === 'gemini-cli' ? 'Live · Gemini CLI' : kind === 'copilot-cli' ? 'Live · GitHub Copilot' : kind === 'http' ? 'Live · HTTP' : humanize(kind); }
function taskStatusLabel(task) { return task.outcome?.label || (task.completionKind === 'imported' ? 'Imported' : task.completionKind === 'answered' ? 'Replied' : task.status === 'recovering' ? 'Recovering' : humanize(task.status)); }
function statusBadge(status) { return `<span class="status-badge ${escapeHTML(status)}"><span class="status-dot ${escapeHTML(status)}"></span>${escapeHTML(status === 'recovering' ? 'Recovering' : humanize(status))}</span>`; }
function timeLabel(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
function shortDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return '';
  return date.toDateString() === new Date().toDateString() ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
function duration(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return value < 1000 ? `${Math.round(value)} ms` : value < 60000 ? `${(value / 1000).toFixed(1)} s` : `${Math.floor(value / 60000)}m ${Math.round(value % 60000 / 1000)}s`;
}
const settingsListContents = new WeakMap();
let veniceCatalog = { connected: false, models: [], warning: '' };
let veniceCatalogConnection = null;
let openrouterCatalog = { connected: false, models: [], registered: [], warning: '' };
let openrouterCatalogConnection = null;
let openrouterFilter = '';
let openrouterBusyModel = null;
let openrouterRefreshBusy = false;
const DIRECT_CATALOG_KEYS = ['openai', 'anthropic', 'xai', 'gemini', 'meta'];
const directCatalogs = {
  openai: { connected: false, models: [], registered: [], warning: '' },
  anthropic: { connected: false, models: [], registered: [], warning: '' },
  xai: { connected: false, models: [], registered: [], warning: '' },
  gemini: { connected: false, models: [], registered: [], warning: '' },
  meta: { connected: false, models: [], registered: [], warning: '' },
};
const directCatalogFilters = { openai: '', anthropic: '', xai: '', gemini: '', meta: '' };
const directCatalogRefreshBusy = { openai: false, anthropic: false, xai: false, gemini: false, meta: false };
let directCatalogBusyModel = null;
const catalogId = id => typeof id === 'string' && id.startsWith('venice-catalog:');
function providerById(id) {
  return state.providers.find(provider => provider.id === id)
    || (catalogId(id) && (veniceCatalog.models.find(model => model.id === id) || {id, label:id.slice('venice-catalog:'.length)}))
    || openrouterCatalog.models.find(model => model.id === id)
    || DIRECT_CATALOG_KEYS.map(k => directCatalogs[k].models.find(model => model.id === id)).find(Boolean);
}
function modelBrandSvg(input, size = 14, className = '') {
  if (!window.G0DModelIcons) return '';
  if (state.modelBrands && window.__G0D_MODEL_BRANDS !== state.modelBrands) {
    window.__G0D_MODEL_BRANDS = state.modelBrands;
  }
  const resolved = typeof input === 'string' ? (providerById(input) || input) : input;
  return window.G0DModelIcons.svg(resolved, { size, className });
}
function liveProviders() { return state.providers.filter(provider => provider.kind !== 'scripted' && provider.available !== false); }
function newConversationProviders() {
  const live = liveProviders();
  const pol = RecoveryUI.policy(null);
  const godmodeOn = pol.mode !== 'ask' && (pol.maxAttempts || 0) > 0;
  const allGroup = Array.isArray(state.modelGroups) ? state.modelGroups.find(g => g.id === 'all-smartest') : null;
  const godmodeDefault = godmodeOn
    ? (RecoveryUI.findVeniceUncensored?.(live, state.veniceConnectionId, veniceCatalog.models) || RecoveryUI.findOpenRouterGodmode?.(live))
    : null;
  const gemini4Neon = !godmodeOn ? RecoveryUI.findGemini4Neon(live, state.veniceConnectionId, veniceCatalog.models) : null;
  const defaultChoice = preferredProvider || godmodeDefault || gemini4Neon || (allGroup?.providerIds?.length ? allGroup.providerIds[0] : null);
  const base = RecoveryUI.initialChatRoute(live, defaultChoice, state.veniceConnectionId, preferredVeniceBackup, veniceCatalog.models, { godmodeWaterfall: godmodeOn });
  if (!base.length || base[0]?.startsWith('venice-catalog:')) return base;
  if (!godmodeOn) return base;
  const liveLiberated = (RecoveryUI.buildGodmodeLiberatedStack?.(live, state.veniceConnectionId, [], 6) || []).filter(id => !catalogId(id));
  try {
    const groupId = localStorage.getItem('g0dc0d3.waterfallGroup');
    if (groupId && Array.isArray(state.modelGroups)) {
      const group = state.modelGroups.find(g => g.id === groupId);
      if (group?.providerIds?.length && group.providerIds.includes(base[0])) {
        return [...new Set([base[0], ...group.providerIds, ...liveLiberated])].slice(0, 10);
      }
    }
  } catch {}
  if (allGroup?.providerIds?.length) {
    const liveGodmode = godmodeDefault && !catalogId(godmodeDefault) ? [godmodeDefault] : [];
    return [...new Set([...base, ...liveLiberated, ...allGroup.providerIds, ...liveGodmode])].slice(0, 10);
  }
  return liveLiberated.length ? [...new Set([...base, ...liveLiberated])].slice(0, 10) : base;
}
function taskProviders(task) { return task.providers ?? task.providerIds ?? (task.providerId ? [task.providerId] : []); }
function projectLabel(task) {
  if (task?.sourcePath) return task.sourcePath.split(/[\\/]/).filter(Boolean).at(-1) || task.sourcePath;
  if (task?.fixtureId) return state.fixtures.find((fixture) => fixture.id === task.fixtureId)?.title || humanize(task.fixtureId);
  return task?.id ? projectLabels.get(task.id) || '' : '';
}
function setText(selector, value) { const element = $(selector); if (element) element.textContent = value ?? ''; }
function setVisible(selector, visible) { const element = $(selector); if (element) element.classList.toggle('hidden', !visible); }
function errorIn(selector, error) {
  const target = $(selector);
  let msg = error?.message ?? String(error ?? 'An unexpected error occurred.');
  msg = msg.replace(/ENOENT[^']*'[^']+\/workspaces\/[^']+'/g, 'Workspace directory not found');
  msg = msg.replace(/\/[^\s'"]+\/\.g0dc0d3\/workspaces\/[a-f0-9-]+/g, 'workspace');
  target.textContent = msg;
  target.classList.remove('hidden');
}
let toastHideTimer = null;
function toast(message) {
  const el = $('#toast');
  if (!el) return;
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  el.textContent = message;
  el.classList.remove('hidden');
  try { if (typeof el.showPopover === 'function' && !el.matches(':popover-open')) el.showPopover(); } catch {}
  toastTimer = setTimeout(() => {
    el.classList.add('hidden');
    toastHideTimer = setTimeout(() => {
      try { if (el.classList.contains('hidden') && typeof el.hidePopover === 'function' && el.matches(':popover-open')) el.hidePopover(); } catch {}
    }, 240);
  }, 4000);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', 'X-G0D-Request': '1', ...(options.headers ?? {}) },
    cache: 'no-store',
  });
  const type = response.headers.get('content-type') ?? '';
  const data = type.includes('json') ? await response.json() : { error: await response.text() };
  if (!response.ok) {
    const detail = typeof data.error === 'string' ? data.error : data.error?.message ?? data.message ?? `Request failed (${response.status}).`;
    throw Object.assign(new Error(detail), { code: data.code ?? data.error?.code, status: response.status });
  }
  return data;
}

function renderConnection(connected) {
  const element = $('#connection');
  element.className = `connection ${connected ? 'online' : 'offline'}`;
  element.innerHTML = `<span class="connection-dot"></span><span>${connected ? 'Runtime online' : 'Disconnected'}</span>`;
  renderComposer();
}

function captureComposerDraft() {
  if (composerScope !== null && $('#composer-input')) saveComposerDraft(composerScope, $('#composer-input').value);
}

let manualComposerHeight = null;
function applyComposerHeight(px) {
  if (px === null || !Number.isFinite(px)) {
    manualComposerHeight = null;
    document.body.classList.remove('composer-manual-height');
    document.documentElement.style.removeProperty('--composer-height');
    try { localStorage.removeItem('g0dc0d3.composerHeight'); } catch {}
    resizeComposer();
    syncAdaptiveCompactUI();
    return;
  }
  const clamped = Math.round(Math.max(44, Math.min(420, px)));
  manualComposerHeight = clamped;
  document.documentElement.style.setProperty('--composer-height', `${clamped}px`);
  document.body.classList.add('composer-manual-height');
  try { localStorage.setItem('g0dc0d3.composerHeight', String(clamped)); } catch {}
  syncAdaptiveCompactUI();
}

function setComposerOptionsOpen(open) {
  const shell = $('#composer-shell');
  const btn = $('#composer-options-toggle');
  if (!shell || !btn) return;
  const next = Boolean(open && shell.classList.contains('composer-compact'));
  shell.classList.toggle('composer-options-open', next);
  btn.setAttribute('aria-expanded', String(next));
  btn.setAttribute('aria-label', next ? 'Hide composer options' : 'Show composer options');
}

function syncAdaptiveCompactUI() {
  const shell = $('#composer-shell');
  if (shell) {
    const w = Math.round(shell.getBoundingClientRect().width);
    const wasCompact = shell.classList.contains('composer-compact');
    const enterThreshold = appMode === 'godcode' ? 720 : (selectedId ? 635 : 535);
    const exitThreshold = enterThreshold + 24;
    const manuallySquished = manualComposerHeight !== null && manualComposerHeight <= 72;
    const isCompact = manuallySquished || (w > 0 && (wasCompact ? w < exitThreshold : w < enterThreshold));
    if (isCompact !== wasCompact) {
      shell.classList.toggle('composer-compact', isCompact);
      if (wasCompact && !isCompact) setComposerOptionsOpen(false);
    }
  }
  const ws = $('#task-workspace');
  if (ws) {
    const wsW = Math.round(ws.getBoundingClientRect().width);
    const wasWsCompact = ws.classList.contains('workspace-compact');
    const nextWsCompact = wsW > 0 && (wasWsCompact ? wsW < 564 : wsW < 540);
    if (nextWsCompact !== wasWsCompact) ws.classList.toggle('workspace-compact', nextWsCompact);
  }
}

function resizeComposer() {
  const input = $('#composer-input');
  if (!input) return;
  if (manualComposerHeight !== null) {
    input.style.height = `${manualComposerHeight}px`;
    return;
  }
  input.style.height = 'auto';
  input.style.height = `${Math.min(180, Math.max(48, input.scrollHeight))}px`;
}

let autoFollowPinned = true;
function updateLatestButton() {
  const scroller = $('#task-content');
  if (!scroller) return;
  const distFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
  if (currentTab === 'timeline') {
    if (distFromBottom <= 28) autoFollowPinned = true;
    else if (distFromBottom > 95) autoFollowPinned = false;
  }
  setVisible('#jump-latest', Boolean(selectedId) && currentTab === 'timeline' && distFromBottom > 95);
}

function extractDraftFileMentions(text, files) {
  if (!text || !text.includes('@') || !Array.isArray(files) || !files.length) return [];
  const pathSet = new Set(files.map(f => f?.path).filter(Boolean));
  const found = [];
  const seen = new Set();
  for (const match of text.matchAll(/(?:^|[\s([{"'`])@([A-Za-z0-9._/@-]+)/g)) {
    const candidate = match[1].replace(/[.,:;!?)\]}'"]+$/, '').replace(/^\.\//, '');
    if (candidate && pathSet.has(candidate) && !seen.has(candidate)) {
      seen.add(candidate);
      found.push(candidate);
    }
  }
  return found;
}

function renderComposerMentions() {
  const row = $('#composer-mentions');
  const input = $('#composer-input');
  if (!row || !input) return;
  const files = selectedData?.task?.id === selectedId ? (selectedData.files || []) : [];
  const mentions = extractDraftFileMentions(input.value, files);
  if (!mentions.length) {
    if (row.innerHTML) row.innerHTML = '';
    setVisible('#composer-mentions', false);
    return;
  }
  const html = mentions.map(filePath => {
    const slash = filePath.lastIndexOf('/');
    const labelHtml = slash >= 0
      ? `<span class="mention-dir">${escapeHTML(filePath.slice(0, slash + 1))}</span><span class="mention-name">${escapeHTML(filePath.slice(slash + 1))}</span>`
      : `<span class="mention-name">${escapeHTML(filePath)}</span>`;
    return `<span class="composer-mention-pill" role="listitem" title="${escapeHTML(filePath)}"><span class="mention-at" aria-hidden="true">@</span><span class="mention-path">${labelHtml}</span><button type="button" class="mention-remove" data-remove-mention="${escapeHTML(filePath)}" aria-label="Remove @${escapeHTML(filePath)}" title="Remove @${escapeHTML(filePath)}">×</button></span>`;
  }).join('');
  if (row.innerHTML !== html) row.innerHTML = html;
  setVisible('#composer-mentions', true);
}

function removeDraftMention(filePath) {
  const input = $('#composer-input');
  if (!input || !filePath) return;
  const escaped = filePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[\\s([{"'\`])@(?:\\./)?${escaped}(?=$|[\\s.,:;!?)\\]}'"\`])`, 'g');
  const next = input.value.replace(re, '$1').replace(/ {2,}/g, ' ').replace(/^ +/gm, '');
  input.value = next;
  captureComposerDraft();
  resizeComposer();
  renderComposer();
  input.focus();
}

function renderComposer() {
  const input = $('#composer-input');
  if (!input) return;
  const key = selectedId || 'welcome';
  if (composerScope !== key) {
    captureComposerDraft();
    composerScope = key;
    input.value = composerDrafts.get(key) || '';
    resizeComposer();
  }
  const task = selectedData?.task?.id === selectedId ? selectedData.task : null;
  const loading = Boolean(selectedId && !task);
  const active = task && (ACTIVE.has(task.status) || task.draining);
  const cancelled = task?.status === 'cancelled';
  const busy = messageBusyTasks.has(key);
  const online = $('#connection')?.classList.contains('online');
  input.disabled = loading || cancelled;
  input.maxLength = selectedId ? 12000 : 30000;
  const remaining = input.maxLength - input.value.length;
  setText('#composer-count', `${input.value.length.toLocaleString()} / ${input.maxLength.toLocaleString()} characters`);
  setVisible('#composer-count', remaining <= input.maxLength * .2);
  const queueing = task && (ACTIVE.has(task.status) || task.pendingMessages?.length || task.deferredMessages?.length);
  if (typeof renderConversationControls === 'function') renderConversationControls(task);
  input.placeholder = !selectedId
    ? (pendingProject?.name ? `Work in ${pendingProject.name}…` : 'Ask anything…')
    : queueing ? 'Add instructions…'
    : task?.codeWorkspace ? 'Follow up, or type /build to propose an edit…' : 'Follow up…';
  const hasPayload = Boolean(input.value.trim() || composerAttachments.length || composerFileAttachments.length);
  const canStop = Boolean(task && ACTIVE.has(task.status) && !task.draining && !isCrewBusy(task) && !hasPayload && !busy && online);
  const sendBtn = $('#composer-send');
  if (sendBtn) {
    sendBtn.dataset.composerStop = canStop ? '1' : '';
    sendBtn.classList.toggle('is-stop-mode', canStop);
    sendBtn.disabled = canStop ? Boolean(actionBusy) : (!online || loading || task?.draining || task?.sourceBusy || sourceActionBusy || isCrewBusy(task) || cancelled || busy || (Boolean(selectedId) && actionBusy) || !hasPayload);
    const sendLabel = canStop ? 'Stop generation' : busy ? 'Sending message' : queueing ? ($('#composer-delivery')?.value === 'steer' ? 'Steer current turn' : $('#composer-delivery')?.value === 'parallel' ? 'Run parallel sidecar' : 'Queue next message') : 'Send message';
    sendBtn.setAttribute('aria-label', sendLabel);
    sendBtn.title = canStop ? 'Stop current turn (Esc)' : sendLabel;
    sendBtn.setAttribute('aria-busy', String(busy));
    const iconMode = canStop ? 'stop' : 'send';
    if (sendBtn.dataset.iconMode !== iconMode) {
      sendBtn.dataset.iconMode = iconMode;
      sendBtn.innerHTML = canStop
        ? '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="5" y="5" width="10" height="10" rx="2" fill="currentColor" stroke="none"/></svg>'
        : '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 15V4M5 9l5-5 5 5"/></svg>';
    }
  }
  $('#composer-project').disabled = loading || createBusy;
  $('#composer-model').disabled = loading || createBusy;
  document.body.classList.toggle('is-home-view', !selectedId);
  const label = projectLabel(task);
  const attachedPending = !task && pendingProject?.path ? pendingProject : null;
  setVisible('#composer-code-prefix', Boolean(task?.codeWorkspace));
  setText('#composer-project-label', task?.codeWorkspace ? task.codeWorkspace.repository : label || attachedPending?.name || 'Folder');
  $('#composer-project').classList.toggle('has-project', Boolean(task?.codeWorkspace || task?.sourcePath || attachedPending));
  const preferred = providerById(newConversationProviders()[0]);
  const race = task ? task.answerRace : RecoveryUI.preferences().answerRace;
  const pendingNextId = task && Array.isArray(task.pendingProviders) && task.pendingProviders.length ? task.pendingProviders[0] : null;
  const currentModelLabel = task ? providerById(task.providerId)?.label || task.providerId || preferred?.label || 'Auto' : preferred?.label || 'Connect model';
  const pendingNextLabel = pendingNextId ? (providerById(pendingNextId)?.label || pendingNextId) : '';
  const activeModelObj = race
    ? 'conclave'
    : pendingNextId
      ? (providerById(pendingNextId) || pendingNextId)
      : (task ? (providerById(task.providerId) || task.providerId || preferred) : preferred);
  const composerModelIconEl = $('#composer-model-icon');
  if (composerModelIconEl && window.G0DModelIcons) {
    const brandId = window.G0DModelIcons.resolveBrand(activeModelObj);
    if (composerModelIconEl.dataset.brandKey !== brandId) {
      composerModelIconEl.dataset.brandKey = brandId;
      composerModelIconEl.innerHTML = window.G0DModelIcons.svg(brandId, { size: 14 });
    }
  }
  setText('#composer-model-label', race ? `${race.models?.length || 2} Conclave writers` : pendingNextLabel ? `Next: ${pendingNextLabel}` : currentModelLabel);
  $('#composer-model').classList.toggle('is-queued-model', Boolean(pendingNextLabel && !race));
  $('#composer-project').title = attachedPending
    ? `Attached project (${attachedPending.mode === 'worktree' ? 'Git Worktree' : 'Isolated Copy'}): ${attachedPending.path} — click to switch or detach`
    : task?.workspaceKind === 'conversation'
      ? (task.codeWorkspace ? 'Open GodCode or switch repository' : 'Attach a repository to this chat')
      : task ? 'Project locations, recent repos, and worktrees' : 'Choose a recent project, browse a folder, or drop one here';
  setVisible('#composer-permissions', appMode === 'godcode' || Boolean(task?.codeWorkspace || task?.sourcePath));
  const permRulesNow = task && Array.isArray(task.permissionRules)
    ? task.permissionRules
    : (Array.isArray(state.permissions?.rules) ? state.permissions.rules : []);
  const permPresetNow = typeof detectPermissionPreset === 'function' ? detectPermissionPreset(permRulesNow) : (permRulesNow.length ? 'custom' : 'permissive');
  const shortPermLabel = { permissive: 'Autonomous', auto: 'AI Screened', acceptEdits: 'Auto-Edit', safe: 'Ask Shell', default: 'Ask All', dontAsk: 'Headless CI' }[permPresetNow] || `Custom (${permRulesNow.length})`;
  const cmdSuffix = task ? (task.execution?.enabled ? (task.execution.network ? ' · Cmd+Net' : ' · Cmd') : '') : '';
  setText('#composer-permissions-label', `${shortPermLabel}${cmdSuffix}`);
  $('#composer-permissions').title = `Permission Gate: ${shortPermLabel} (Shift+Tab to cycle, click to configure)`;
  $('#composer-model').title = race
    ? 'View the Conclave writers and judge'
    : pendingNextLabel
      ? `Queued for your next message: ${pendingNextLabel} (current response continues on ${currentModelLabel})`
      : task && ACTIVE.has(task.status)
        ? 'Select a model for your next message while this response finishes'
        : task ? 'Change model for this chat' : 'Choose or connect a model';
  setVisible('#composer-connect', !task && Boolean(composerErrors.get(key)) && !preferred);
  renderRecoveryControl(task, loading || !online);
  renderAutopilotBanner(task);
  renderPlanModeControl(task, loading || !online);
  renderEffortControl(task, loading || !online);
  const optToggle = $('#composer-options-toggle');
  if (optToggle) {
    const ultraOn = $('#composer-ultra')?.getAttribute('aria-checked') === 'true';
    const planOn = Boolean(task ? task.planMode : draftPlanMode);
    const activeFlags = [];
    if (ultraOn) activeFlags.push('GODMODƎ On');
    const routerMode = state.router?.mode || ultraRouterData?.settings?.mode || '';
    if (race || ['auto_route', 'auto_arena'].includes(routerMode)) activeFlags.push('Ultra-Plinian');
    if (planOn && appMode === 'godcode') activeFlags.push('Plan Mode');
    optToggle.classList.toggle('has-active-modes', activeFlags.length > 0);
    optToggle.title = activeFlags.length
      ? `Composer options (${activeFlags.join(' · ')})`
      : 'Show more composer options';
  }
  renderPlanReadyBanner(task, loading || !online);
  renderApprovalBanner(task, loading || !online);
  renderTodoStrip(task);
  renderComposerMentions();
  let hint = '';
  if (!online) hint = 'Connecting…';
  else if (loading) hint = 'Loading…';
  else if (cancelled) hint = 'Cancelled. Start a new task.';
  else if (task?.pendingApproval) hint = `Approval required for ${task.pendingApproval.tool || 'tool call'}.`;
  else if (task?.draining) hint = 'Stopping…';
  else if (task?.sourceBusy || sourceActionBusy) hint = 'Updating source files…';
  else if (isCrewBusy(task)) hint = selectedData?.crew?.status === 'ready' ? 'Review or dismiss the crew candidate to continue.' : selectedData?.crew?.status === 'paused' ? 'Resume or cancel the crew to continue.' : 'Crew working. Your draft stays saved.';
  else if (task?.status === 'recovering' && task.routing?.pendingRetry?.retryAt > Date.now()) hint = '';
  else if (active) {
    const recent = [...(selectedData?.events || [])].reverse().find(event => ['model.request','race.dispatched','tool.started','evaluation.started'].includes(event.type));
    const phase = task.answerRace ? (recent?.data?.stage === 'grade' ? 'Grading drafts' : 'Drafting in parallel') : task.status === 'verifying' ? 'Checking files' : recent?.type === 'tool.started' ? `Running ${recent.data?.name || 'a tool'}` : task.recoveries ? RecoveryUI.liberationMessage() : 'Waiting for model';
    const elapsed = recent ? Math.max(0, Date.now() - Date.parse(recent.time)) : 0;
    hint = `${phase}${Number.isFinite(elapsed) ? ` · ${duration(elapsed)}` : ''}`;
  }
  else if (task?.pendingMessages?.length || task?.deferredMessages?.length) hint = 'Resume to continue queued messages.';
  else if (busy) hint = 'Sending…';
  if (input.value) hint += `${hint ? ' · ' : ''}${draftStorageAvailable ? 'Draft saved' : 'Draft saved in this window only'}`;
  setText('#composer-hint', hint);
  const error = composerErrors.get(key);
  setText('#composer-error', error || '');
  setVisible('#composer-error', Boolean(error));
}

function renderRecoveryControl(task, loading = false) {
  const view = RecoveryUI.presentation(task, Date.now(), newConversationProviders());
  const racing = task ? task.answerRace : RecoveryUI.preferences().answerRace;
  const routerMode = state.router?.mode || ultraRouterData?.settings?.mode || 'off';
  const ultraRouting = routerMode === 'auto_route' || routerMode === 'auto_arena';
  const ultraOn = Boolean(racing) || ultraRouting;
  $('#main-content').classList.toggle('ultra-active', ultraOn);
  setVisible('#composer-race', !task || task.workspaceKind === 'conversation');
  $('#composer-race').classList.toggle('race-enabled', ultraOn);
  const arenaN = racing?.models?.length || state.router?.arenaSize || ultraRouterData?.settings?.arenaSize || 3;
  const raceLabel = routerMode === 'auto_route' && !racing
    ? 'Ultra-Plinian · Auto'
    : routerMode === 'auto_arena' && !racing
      ? `Ultra-Plinian · Conclave ${arenaN}×`
      : racing
        ? `Ultra-Plinian · Custom ${arenaN}×`
        : 'Ultra-Plinian';
  const raceLabelEl = $('#composer-race-label');
  if (raceLabelEl) raceLabelEl.textContent = raceLabel;
  else $('#composer-race').textContent = `${raceLabel} ⌄`;
  $('#composer-race').title = routerMode === 'auto_route' && !racing
    ? 'Ultra-Plinian Auto-Route · Click to switch mode'
    : ultraOn
      ? (view.enabled ? 'Ultra-Plinian + G0DM0D3 active · Click to configure' : 'Ultra-Plinian active · Click to configure')
      : 'Ultra-Plinian mode (Off) · Click to enable Auto-Route or Conclave';
  $('#composer-race').disabled = loading || Boolean(task?.draining) || ACTIVE.has(task?.status);

  setText('#composer-ultra-label', view.label === 'G0DM0D3' || view.label === 'GodMode' ? 'GODMODƎ' : view.label);
  $('#composer-ultra-label').classList.toggle('wordmark', view.label === 'G0DM0D3' || view.label === 'GodMode');
  setText('#composer-ultra-state', view.state);
  setText('#composer-recovery-status', routerMode === 'auto_route' && !racing
    ? (task?.blocker?.message || (view.enabled ? 'G0DM0D3 + Ultra-Plinian Auto-Router · routes to best model per task with adaptive recovery' : 'Ultra-Plinian Auto-Router · routes to best model per task'))
    : ultraOn
      ? (task?.blocker?.message || (view.enabled ? 'G0DM0D3 + Ultra-Plinian · parallel writers with adaptive recovery fallback' : 'Ultra-Plinian · two writers and a judge'))
      : view.detail);
  const recoveryStrip = document.querySelector('.recovery-strip');
  if (recoveryStrip) {
    const showStrip = Boolean(task && task.blocker?.message);
    recoveryStrip.classList.toggle('is-idle', !showStrip);
  }
  $('#composer-ultra').setAttribute('aria-checked', String(view.enabled));
  $('#composer-ultra').classList.toggle('enabled', view.enabled);
  const setupLock = view.locked ? (ACTIVE.has(task?.status) ? 'Wait for this response to finish or pause before changing the outage backup.' : modelSelectionLock(task)) : '';
  $('#composer-ultra').disabled = Boolean(setupLock) || loading || Boolean(task?.draining) || isCrewBusy(task) || task?.status === 'cancelled' || (typeof settingsBusy !== 'undefined' && settingsBusy) || (typeof recoveryToggleBusy !== 'undefined' && recoveryToggleBusy);
  $('#composer-ultra').title = setupLock || (ultraOn
    ? (view.enabled ? 'G0DM0D3 recovery is active alongside Ultra-Plinian (auto-recovers errors, declines & output limits).' : 'Turn on G0DM0D3 to auto-recover Ultra-Plinian errors, declines & output limits.')
    : view.detail);
  setText('#inspector-recovery-state', routerMode === 'auto_route' && !racing
    ? 'G0DM0D3 + Ultra-Plinian Auto-Router · per-domain benchmark + Elo routing with adaptive recovery fallback.'
    : ultraOn
      ? (view.enabled ? 'G0DM0D3 + Ultra-Plinian · two parallel writers, blind judge, and adaptive recovery.' : 'Ultra-Plinian · two parallel drafts and one grading call.')
      : `${view.label} · ${view.state}. ${view.detail}.`);
}

function renderPlanModeControl(task, loading = false) {
  const button = $('#composer-plan-mode');
  if (!button) return;
  const enabled = task ? Boolean(task.planMode) : draftPlanMode;
  const active = task && (ACTIVE.has(task.status) || task.draining);
  const completedNonChat = Boolean(task && task.status === 'completed' && task.workspaceKind !== 'conversation');
  const terminalLocked = Boolean(task && (task.status === 'cancelled' || completedNonChat));
  button.setAttribute('aria-checked', String(enabled));
  button.classList.toggle('enabled', enabled);
  button.disabled = loading || planModeBusy || Boolean(active) || isCrewBusy(task) || terminalLocked;
  setText('#composer-plan-label', enabled ? 'Plan' : 'Build');
  button.title = task?.status === 'cancelled'
    ? 'Cancelled tasks cannot change mode.'
    : completedNonChat
      ? 'Task is completed. Send a follow-up message to continue in Plan or Build mode.'
      : enabled
        ? 'Plan Mode active (read-only research & planning). Click or type /build to allow edits.'
        : 'Build Mode active. Click or type /plan for read-only planning.';
}

function activeEffort(task) {
  const raw = String(task?.effort || draftEffort || 'medium').toLowerCase();
  return Object.hasOwn(EFFORT_META, raw) ? raw : 'medium';
}

function renderEffortControl(task, loading = false) {
  const button = $('#composer-effort');
  if (!button) return;
  const level = activeEffort(task);
  const meta = EFFORT_META[level];
  const active = Boolean(task && (ACTIVE.has(task.status) || task.draining));
  button.dataset.effort = level;
  button.disabled = loading || effortBusy || task?.status === 'cancelled';
  setText('#composer-effort-icon', meta.icon);
  setText('#composer-effort-label', meta.label);
  button.title = `Thinking effort: ${meta.label} — ${meta.desc}${active ? ' · Changes apply to next turn' : ''} (/effort fast | medium | high | max)`;
}

async function setEffortLevel(task, level) {
  const normalized = String(level || '').toLowerCase();
  if (!Object.hasOwn(EFFORT_META, normalized)) {
    toast('Effort must be fast, medium, high, or max.');
    return false;
  }
  draftEffort = normalized;
  try { localStorage.setItem('g0dc0d3.effort', normalized); } catch {}
  if (!task) {
    renderComposer();
    toast(`Effort set to ${EFFORT_META[normalized].label}.`);
    return true;
  }
  if (effortBusy) return false;
  effortBusy = true;
  const runningNow = Boolean(ACTIVE.has(task.status) || task.draining);
  renderEffortControl(task, false);
  try {
    const res = await api(`/api/tasks/${encodeURIComponent(task.id)}/effort`, {
      method: 'PATCH',
      body: JSON.stringify({ effort: normalized }),
    });
    if (selectedData && res.task && selectedData.task?.id === task.id) {
      renderSelected({ ...selectedData, task: res.task }, true);
    }
    toast(runningNow
      ? `Effort set to ${EFFORT_META[normalized].label} — applies to next turn.`
      : `Effort set to ${EFFORT_META[normalized].label}.`);
    return true;
  } catch (error) {
    toast(error.message || 'Could not update thinking effort.');
    return false;
  } finally {
    effortBusy = false;
    renderEffortControl(selectedData?.task || null, false);
  }
}

function renderPlanReadyBanner(task, loading = false) {
  const banner = $('#plan-ready-banner');
  if (!banner) return;
  const planActuallyReady = Boolean(task && task.planMode === true && task.blocker?.code === 'PLAN_READY' && !ACTIVE.has(task.status) && !TERMINAL.has(task.status) && !task.draining && task.status !== 'queued');
  const dismissed = Boolean(task && planBannerDismissedVersion.get(task.id) === Number(task.version));
  const show = planActuallyReady && !dismissed;
  setVisible('#plan-ready-banner', show);
  if (!show) return;
  const approveBtn = $('#plan-approve-build');
  const refineBtn = $('#plan-keep-refining');
  const busy = loading || planModeBusy || actionBusy || isCrewBusy(task) || Boolean(task.sourceBusy || sourceActionBusy);
  if (approveBtn) {
    approveBtn.disabled = busy;
    approveBtn.textContent = planModeBusy ? 'Switching to Build…' : 'Approve & Build →';
  }
  if (refineBtn) refineBtn.disabled = busy;
}

async function approvePlanAndBuild(task) {
  if (!task || planModeBusy || actionBusy) return;
  const targetId = task.id;
  planModeBusy = true;
  renderPlanModeControl(task, false);
  renderPlanReadyBanner(task, false);
  try {
    const modeRes = await api(`/api/tasks/${encodeURIComponent(targetId)}/plan-mode`, { method: 'POST', body: JSON.stringify({ enabled: false }) });
    planBannerDismissedVersion.delete(targetId);
    if (selectedData && modeRes.task && selectedData.task?.id === targetId) {
      renderSelected({ ...selectedData, task: modeRes.task }, true);
    }
    const resumeRes = await api(`/api/tasks/${encodeURIComponent(targetId)}/resume`, { method: 'POST', body: '{}' });
    if (selectedData && resumeRes.task && selectedData.task?.id === targetId) {
      renderSelected({ ...selectedData, task: resumeRes.task }, true);
    }
    toast('Plan approved — switched to Build Mode and executing.');
    await refresh();
  } catch (error) {
    composerErrors.set(targetId, error.message);
    toast(error.message);
    renderComposer();
  } finally {
    planModeBusy = false;
    renderPlanModeControl(selectedData?.task || null, false);
    renderPlanReadyBanner(selectedData?.task || null, false);
  }
}

async function compactTaskAction(task) {
  if (!task || stripActionBusy) return false;
  stripActionBusy = true;
  renderTaskMetaStrip(task);
  try {
    const response = await api(`/api/tasks/${encodeURIComponent(task.id)}/compact`, { method: 'POST', body: '{}' });
    if (selectedData && response.task && selectedData.task?.id === task.id) renderSelected({ ...selectedData, task: response.task }, true);
    toast('Context compacted into a fresh-eyes working summary.');
    await refresh();
    return true;
  } catch (error) {
    composerErrors.set(task.id, error.message);
    toast(error.message);
    renderComposer();
    return false;
  } finally {
    stripActionBusy = false;
    if (selectedData?.task) renderTaskMetaStrip(selectedData.task);
  }
}

async function rewindTaskAction(task, steps = 1) {
  if (!task || stripActionBusy) return false;
  stripActionBusy = true;
  renderTaskMetaStrip(task);
  try {
    const response = await api(`/api/tasks/${encodeURIComponent(task.id)}/rewind`, { method: 'POST', body: JSON.stringify({ steps }) });
    checkpointsCacheKey = '';
    if (selectedData && response.task && selectedData.task?.id === task.id) renderSelected({ ...selectedData, task: response.task }, true);
    toast(`Rewound ${response.rewind?.steps || steps} checkpoint(s) to ${response.rewind?.toHash || 'previous commit'}.`);
    await refresh();
    return true;
  } catch (error) {
    composerErrors.set(task.id, error.message);
    toast(error.message);
    renderComposer();
    return false;
  } finally {
    stripActionBusy = false;
    if (selectedData?.task) renderTaskMetaStrip(selectedData.task);
  }
}

function renderApprovalBanner(task, loading = false) {
  const banner = $('#approval-banner');
  if (!banner) return;
  const approval = task?.pendingApproval || null;
  const show = Boolean(approval && !task.draining && !ACTIVE.has(task.status) && task.status !== 'cancelled');
  setVisible('#approval-banner', show);
  if (!show) return;
  setText('#approval-tool', approval.tool || 'tool');
  const riskEl = $('#approval-risk');
  if (riskEl) {
    const level = approval.risk?.level || '';
    const tags = Array.isArray(approval.risk?.tags) && approval.risk.tags.length ? ` · ${approval.risk.tags.join(', ')}` : '';
    riskEl.textContent = level ? `${level.toUpperCase()} RISK${tags}` : '';
    riskEl.className = `approval-risk ${level ? `risk-${level}` : 'hidden'}`;
  }
  const patBtn = $('#approval-always-pattern');
  if (patBtn) {
    const suggested = approval.suggestedPattern;
    patBtn.classList.toggle('hidden', !suggested?.label);
    if (suggested?.label) patBtn.textContent = `Allow "${suggested.label}"`;
  }
  const targetText = approval.target || (approval.args && Object.keys(approval.args).length ? JSON.stringify(approval.args).slice(0, 220) : '');
  setText('#approval-target', targetText);
  setVisible('#approval-target', Boolean(targetText));
  setText('#approval-reason', approval.reason || approval.rule?.reason || 'Confirm this tool call before execution.');
  const disabled = loading || approvalBusy || actionBusy || isCrewBusy(task);
  $$('[data-approval-decision]', banner).forEach(btn => { btn.disabled = disabled; });
}

async function resolveApprovalAction(task, decision) {
  if (!task || !task.pendingApproval || approvalBusy || actionBusy) return false;
  if (!['once', 'always', 'always_pattern', 'deny'].includes(decision)) return false;
  approvalBusy = true;
  renderApprovalBanner(task, false);
  try {
    const res = await api(`/api/tasks/${encodeURIComponent(task.id)}/approval`, {
      method: 'POST',
      body: JSON.stringify({ decision, resume: true }),
    });
    if (selectedData && res.task && selectedData.task?.id === task.id) {
      renderSelected({ ...selectedData, task: res.task }, true);
    }
    const labels = {
      once: 'Allowed once — resuming.',
      always: 'This exact call is allowed for this chat — resuming.',
      always_pattern: 'Allowed matching pattern for this chat — resuming.',
      deny: 'Tool call denied — resuming with feedback.',
    };
    toast(labels[decision] || 'Approval recorded.');
    await refresh();
    return true;
  } catch (error) {
    composerErrors.set(task.id, error.message);
    toast(error.message);
    renderComposer();
    return false;
  } finally {
    approvalBusy = false;
    renderApprovalBanner(selectedData?.task || null, false);
  }
}

const todoStripUiState = { userToggled: new Map(), programmatic: false };

function renderTodoStrip(task) {
  const strip = $('#todo-strip');
  if (!strip) return;
  const todos = Array.isArray(task?.todos) ? task.todos : [];
  if (!todos.length) {
    setVisible('#todo-strip', false);
    if ($('#todo-strip-list')) $('#todo-strip-list').innerHTML = '';
    return;
  }
  const isActive = ['running', 'recovering', 'verifying', 'queued'].includes(task?.status);
  const doneCount = todos.filter(item => item.status === 'done').length;
  const allDone = doneCount === todos.length;
  const activeItem = isActive ? todos.find(item => item.status === 'in_progress') : null;
  const title = allDone
    ? `✓ Plan complete: ${doneCount}/${todos.length} done`
    : !isActive
      ? (task?.blocker?.code === 'PLAN_READY' ? `Plan ready: ${todos.length} steps` : `Plan paused: ${doneCount}/${todos.length} done`)
      : `Plan progress: ${doneCount}/${todos.length} done`;
  setText('#todo-strip-title', title);
  setText('#todo-strip-active', activeItem ? activeItem.text : '');
  strip.classList.toggle('is-complete', allDone);
  const dismissBtn = $('#todo-strip-dismiss');
  if (dismissBtn) dismissBtn.classList.toggle('hidden', isActive);
  const phase = (isActive && !allDone) ? 'active' : 'settled';
  const toggleKey = `${task.id || 'none'}:${phase}`;
  strip.dataset.toggleKey = toggleKey;
  const desiredOpen = todoStripUiState.userToggled.has(toggleKey)
    ? todoStripUiState.userToggled.get(toggleKey)
    : (isActive && !allDone);
  if (strip.open !== desiredOpen) {
    todoStripUiState.programmatic = true;
    strip.open = desiredOpen;
    const sum = strip.querySelector('summary');
    if (sum) sum.setAttribute('aria-expanded', String(desiredOpen));
    todoStripUiState.programmatic = false;
  }
  const list = $('#todo-strip-list');
  if (list) {
    const html = todos.map(item => {
      const status = item.status === 'done' ? 'done' : (isActive && item.status === 'in_progress') ? 'in_progress' : 'pending';
      const glyph = status === 'done' ? '✓' : status === 'in_progress' ? '◉' : '○';
      return `<li class="todo-row todo-${status}"><span class="todo-glyph" aria-hidden="true">${glyph}</span><span class="todo-text">${escapeHTML(item.text || '')}</span></li>`;
    }).join('');
    if (list.innerHTML !== html) list.innerHTML = html;
  }
  setVisible('#todo-strip', true);
}

const HOME_DASH_KEY = 'g0dc0d3.homeWidgets.v1';
const HOME_DASH_PRESETS = [
  { id: 'clock', title: 'Clock', icon: '◷' },
  { id: 'fleet', title: 'Active Fleet', icon: '◈' },
  { id: 'overwatch', title: 'Overwatch', icon: '⛨' },
  { id: 'conclave', title: 'Conclave #1', icon: '✦' },
  { id: 'memory', title: 'Memory & Skills', icon: '⌘' },
  { id: 'threads', title: 'Threads', icon: '▤' },
  { id: 'focus', title: 'Focus Sprint', icon: '⏱' },
  { id: 'smoke', title: 'Quick !SMOKE', icon: '⚡' },
  { id: 'scratchpad', title: 'Scratchpad', icon: '✎' },
  { id: 'theme', title: 'Theme Studio', icon: '◐' },
  { id: 'schedules', title: 'Schedules', icon: '⟳' },
  { id: 'audit', title: 'Deep Audit', icon: '◎' }
];
const homeDashState = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem(HOME_DASH_KEY) || '{}');
    return {
      presets: Array.isArray(saved.presets) ? saved.presets : [],
      custom: Array.isArray(saved.custom) ? saved.custom : [],
      customHeadline: typeof saved.customHeadline === 'string' ? saved.customHeadline : '',
      scratchpad: typeof saved.scratchpad === 'string' ? saved.scratchpad : ''
    };
  } catch {
    return { presets: [], custom: [], customHeadline: '', scratchpad: '' };
  }
})();
const homeDashTimers = new Map();
let homeDashTick = null;

function saveHomeDashState() {
  try { localStorage.setItem(HOME_DASH_KEY, JSON.stringify(homeDashState)); } catch {}
}

function formatClock(timeZone) {
  try {
    const now = new Date();
    const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', ...(timeZone ? { timeZone } : {}) }).format(now);
    const date = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(timeZone ? { timeZone } : {}) }).format(now);
    return { time, date };
  } catch {
    return { time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), date: '' };
  }
}

function formatCountdown(targetIso) {
  const ts = Date.parse(targetIso || '');
  if (!Number.isFinite(ts)) return 'Invalid date';
  const diff = Math.max(0, ts - Date.now());
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  return diff === 0 ? 'Reached' : `${d}d ${h}h ${m}m`;
}

function renderHomeDashCardData(id) {
  if (id === 'clock') {
    const { time, date } = formatClock();
    return { id, title: 'Local Time', icon: '◷', value: time, sub: date };
  }
  if (id === 'fleet') {
    const avail = (state.providers || []).filter(p => p.available !== false);
    const primary = avail[0]?.label || 'No model connected';
    return { id, title: 'Active Fleet', icon: '◈', value: `${avail.length} connected`, sub: primary };
  }
  if (id === 'overwatch') {
    const airgap = Boolean(state.privacy?.localOnly);
    return { id, title: 'Overwatch', icon: '⛨', value: airgap ? 'Airgap ON' : 'Seatbelt Active', sub: airgap ? 'Local-only egress blocked' : 'OS sandbox & sweep ready' };
  }
  if (id === 'conclave') {
    const top = window.G0DConclave?.getTopLeader?.() || null;
    return { id, title: 'Conclave #1', icon: '✦', value: top?.label || 'Open Conclave', sub: top?.elo ? `${Math.round(top.elo)} ELO` : 'Multi-model arena ready' };
  }
  if (id === 'memory') {
    const skillsN = Array.isArray(state.skills) ? state.skills.length : 0;
    const memN = Number(state.memoryCount || 0);
    return { id, title: 'Memory & Skills', icon: '⌘', value: `${skillsN} skills`, sub: memN ? `${memN} memories saved` : 'Click to inspect library' };
  }
  if (id === 'threads') {
    const tasks = Array.isArray(state.tasks) ? state.tasks : [];
    const last = tasks[0];
    return { id, title: 'Threads', icon: '▤', value: `${tasks.length} chats`, sub: last ? `Resume: ${String(last.title || 'Untitled').slice(0, 28)}` : 'Start a fresh chat' };
  }
  if (id === 'focus') {
    const st = homeDashTimers.get('preset-focus') || { remaining: 25 * 60, running: false };
    const mm = String(Math.floor(st.remaining / 60)).padStart(2, '0');
    const ss = String(st.remaining % 60).padStart(2, '0');
    return { id, title: 'Focus Sprint', icon: '⏱', value: `${mm}:${ss}`, sub: st.running ? 'Running · click to pause' : 'Click to start · dbl-click reset' };
  }
  if (id === 'smoke') {
    return { id, title: 'Quick !SMOKE', icon: '⚡', value: 'Run Gauntlet', sub: '5-layer verification sweep' };
  }
  if (id === 'scratchpad') {
    const note = (homeDashState.scratchpad || '').trim();
    return { id, title: 'Scratchpad', icon: '✎', value: note || 'Pin a focus note…', sub: 'Click to edit quick note' };
  }
  if (id === 'theme') {
    const cur = window.G0DThemes?.current?.();
    return { id, title: 'Theme Studio', icon: '◐', value: cur?.name || 'Obsidian', sub: 'Click to cycle · right-click picker' };
  }
  if (id === 'schedules') {
    const badgeText = $('#schedules-edge-badge')?.textContent?.trim();
    const count = badgeText && /^\d+$/.test(badgeText) ? Number(badgeText) : 0;
    return { id, title: 'Schedules', icon: '⟳', value: count ? `${count} active` : 'Automations', sub: 'Cron & North Star runs' };
  }
  if (id === 'audit') {
    return { id, title: 'Deep Audit', icon: '◎', value: 'Symbol Sweep', sub: 'Read-only security & code audit' };
  }
  return null;
}

function renderHomeDashboard({ tickOnly = false } = {}) {
  const grid = $('#welcome-dash-grid');
  const presetsWrap = $('#welcome-dash-presets');
  const headlineInput = $('#welcome-dash-headline-input');
  if (!tickOnly) {
    if (headlineInput && document.activeElement !== headlineInput) headlineInput.value = homeDashState.customHeadline || '';
    if (presetsWrap) {
      const existingPills = presetsWrap.querySelectorAll('[data-dash-preset]');
      if (existingPills.length === HOME_DASH_PRESETS.length) {
        existingPills.forEach(pill => {
          const on = homeDashState.presets.includes(pill.dataset.dashPreset);
          pill.classList.toggle('active', on);
          pill.setAttribute('aria-pressed', String(on));
        });
      } else {
        presetsWrap.innerHTML = HOME_DASH_PRESETS.map(p => {
          const on = homeDashState.presets.includes(p.id);
          return `<button type="button" class="welcome-dash-preset-pill${on ? ' active' : ''}" data-dash-preset="${escapeHTML(p.id)}" aria-pressed="${on}"><span>${p.icon}</span><span>${escapeHTML(p.title)}</span></button>`;
        }).join('');
      }
    }
  }
  if (!grid) return;
  const cards = [];
  for (const pid of homeDashState.presets) {
    const card = renderHomeDashCardData(pid);
    if (card) cards.push({ ...card, isPreset: true });
  }
  for (const cw of homeDashState.custom) {
    if (!cw || cw.enabled === false) continue;
    let value = cw.value || '';
    let sub = cw.sub || '';
    if (cw.kind === 'world_clock') {
      const c = formatClock(cw.config?.timeZone);
      value = c.time;
      sub = `${cw.config?.timeZone || 'UTC'} · ${c.date}`;
    } else if (cw.kind === 'countdown') {
      value = formatCountdown(cw.config?.targetIso);
    } else if (cw.kind === 'pomodoro') {
      const st = homeDashTimers.get(cw.id) || { remaining: (cw.config?.minutes || 25) * 60, running: false };
      const mm = String(Math.floor(st.remaining / 60)).padStart(2, '0');
      const ss = String(st.remaining % 60).padStart(2, '0');
      value = `${mm}:${ss}`;
      sub = st.running ? 'Running · click to pause' : 'Click to start · dbl-click reset';
    } else if (cw.kind === 'counter') {
      const n = Number(cw.config?.count || 0);
      value = cw.config?.unit ? `${n} ${cw.config.unit}` : String(n);
    }
    cards.push({ id: cw.id, title: cw.title, icon: cw.icon || '✦', value, sub, kind: cw.kind, isPreset: false });
  }
  if (!cards.length) {
    grid.classList.add('hidden');
    grid.innerHTML = '';
    if (homeDashTick) { clearInterval(homeDashTick); homeDashTick = null; }
    return;
  }
  if (tickOnly && grid.children.length === cards.length) {
    for (const c of cards) {
      const el = grid.querySelector(`[data-dash-card="${CSS.escape(c.id)}"]`);
      if (!el) continue;
      const valEl = el.querySelector('.welcome-dash-card-val');
      const subEl = el.querySelector('.welcome-dash-card-sub');
      if (valEl && valEl.textContent !== c.value) valEl.textContent = c.value;
      if (subEl && subEl.textContent !== (c.sub || '')) subEl.textContent = c.sub || '';
    }
  } else {
    grid.innerHTML = cards.map(c => (
      `<div class="welcome-dash-card" role="button" tabindex="0" data-dash-card="${escapeHTML(c.id)}" data-dash-kind="${escapeHTML(c.kind || c.id)}">`
      + `<div class="welcome-dash-card-head"><span class="welcome-dash-card-icon" aria-hidden="true">${escapeHTML(c.icon)}</span><span>${escapeHTML(c.title)}</span></div>`
      + `<div class="welcome-dash-card-val">${escapeHTML(c.value)}</div>`
      + (c.sub ? `<div class="welcome-dash-card-sub">${escapeHTML(c.sub)}</div>` : '')
      + `<button type="button" class="welcome-dash-card-rm" data-dash-remove="${escapeHTML(c.id)}" data-dash-preset-rm="${c.isPreset ? '1' : '0'}" title="Remove widget" aria-label="Remove ${escapeHTML(c.title)}">×</button>`
      + `</div>`
    )).join('');
  }
  grid.classList.remove('hidden');

  const needsTick = homeDashState.presets.includes('clock') || homeDashState.presets.includes('focus') || homeDashState.custom.some(w => w.kind === 'world_clock' || w.kind === 'countdown' || w.kind === 'pomodoro');
  if (needsTick && !homeDashTick) {
    homeDashTick = setInterval(() => {
      if ($('#welcome')?.classList.contains('hidden')) return;
      for (const [wid, st] of homeDashTimers.entries()) {
        if (st.running && st.remaining > 0) {
          st.remaining -= 1;
          if (st.remaining === 0) { st.running = false; toast('Focus timer complete!'); }
        }
      }
      renderHomeDashboard({ tickOnly: true });
    }, 1000);
  } else if (!needsTick && homeDashTick) {
    clearInterval(homeDashTick);
    homeDashTick = null;
  }
}

function wireHomeDashboard() {
  const btn = $('#welcome-dash-customize-btn');
  const pop = $('#welcome-dash-popover');
  const grid = $('#welcome-dash-grid');
  const presetsWrap = $('#welcome-dash-presets');
  const clearBtn = $('#welcome-dash-clear');
  const headlineInput = $('#welcome-dash-headline-input');
  const genForm = $('#welcome-dash-gen-form');
  const genInput = $('#welcome-dash-gen-input');
  const genBtn = $('#welcome-dash-gen-btn');
  const genStatus = $('#welcome-dash-gen-status');
  if (!btn || !pop) return;

  btn.addEventListener('click', (event) => {
    event.stopPropagation();
    const next = pop.classList.contains('hidden');
    if (next) {
      window.closeAllPopovers?.('welcome-dash-popover');
      $('#theme-popover')?.classList.add('hidden');
    }
    pop.classList.toggle('hidden', !next);
    btn.setAttribute('aria-expanded', String(next));
    if (next) renderHomeDashboard();
  });
  pop.addEventListener('click', (event) => { event.stopPropagation(); });
  document.addEventListener('click', (event) => {
    if (!pop.classList.contains('hidden') && !pop.contains(event.target) && event.target !== btn) {
      pop.classList.add('hidden');
      btn.setAttribute('aria-expanded', 'false');
    }
  });
  presetsWrap?.addEventListener('click', (event) => {
    const pill = event.target.closest('[data-dash-preset]');
    if (!pill) return;
    const pid = pill.dataset.dashPreset;
    const idx = homeDashState.presets.indexOf(pid);
    if (idx >= 0) homeDashState.presets.splice(idx, 1);
    else homeDashState.presets.push(pid);
    saveHomeDashState();
    renderHomeDashboard();
  });
  clearBtn?.addEventListener('click', () => {
    homeDashState.presets = [];
    homeDashState.custom = [];
    homeDashState.customHeadline = '';
    homeDashTimers.clear();
    saveHomeDashState();
    syncWorkspaceContext();
    renderHomeDashboard();
  });
  headlineInput?.addEventListener('input', () => {
    homeDashState.customHeadline = headlineInput.value.slice(0, 80);
    saveHomeDashState();
    syncWorkspaceContext();
  });
  genForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const prompt = String(genInput?.value || '').trim();
    if (!prompt) return;
    if (genBtn) genBtn.disabled = true;
    if (genStatus) genStatus.textContent = 'Building widget…';
    try {
      const res = await api('/api/widgets/generate', { method: 'POST', body: JSON.stringify({ prompt }) });
      if (res?.widget) {
        homeDashState.custom.push(res.widget);
        saveHomeDashState();
        if (genInput) genInput.value = '';
        if (genStatus) genStatus.textContent = `Added "${res.widget.title}"`;
        renderHomeDashboard();
      }
    } catch (err) {
      if (genStatus) genStatus.textContent = err?.message || 'Could not build widget.';
    } finally {
      if (genBtn) genBtn.disabled = false;
    }
  });
  grid?.addEventListener('click', (event) => {
    const rm = event.target.closest('[data-dash-remove]');
    if (rm) {
      event.stopPropagation();
      const id = rm.dataset.dashRemove;
      if (rm.dataset.dashPresetRm === '1') {
        homeDashState.presets = homeDashState.presets.filter(p => p !== id);
        if (id === 'focus') homeDashTimers.delete('preset-focus');
      } else {
        homeDashState.custom = homeDashState.custom.filter(w => w.id !== id);
        homeDashTimers.delete(id);
      }
      saveHomeDashState();
      renderHomeDashboard();
      return;
    }
    const card = event.target.closest('[data-dash-card]');
    if (!card) return;
    const id = card.dataset.dashCard;
    if (id === 'fleet') return openSettings('models');
    if (id === 'overwatch') return openSettings('security');
    if (id === 'conclave') return $('#conclave-toggle-btn')?.click();
    if (id === 'memory') return openSettings('memory');
    if (id === 'threads' && state.tasks?.[0]?.id) return selectTask(state.tasks[0].id);
    if (id === 'focus') {
      const st = homeDashTimers.get('preset-focus') || { remaining: 25 * 60, running: false };
      if (st.remaining <= 0) st.remaining = 25 * 60;
      st.running = !st.running;
      homeDashTimers.set('preset-focus', st);
      renderHomeDashboard({ tickOnly: true });
      return;
    }
    if (id === 'smoke') {
      const inp = $('#composer-input');
      if (inp) {
        inp.value = 'Run a comprehensive 5-layer !SMOKE verification across tests, settings controls, theme micro-details, runtime interruption recovery, and static assets, then report a clean scoreboard.';
        inp.focus(); resizeComposer(); renderComposer();
      }
      return;
    }
    if (id === 'audit') {
      const inp = $('#composer-input');
      if (inp) {
        inp.value = 'Use repo.symbols and read-only tools to run a deep security, dead-code, and architecture audit of this workspace. Report concrete findings with file:line citations before editing anything.';
        inp.focus(); resizeComposer(); renderComposer();
      }
      return;
    }
    if (id === 'scratchpad') {
      const next = window.prompt('Pin a quick note to your home dashboard (leave empty to clear):', homeDashState.scratchpad || '');
      if (next !== null) {
        homeDashState.scratchpad = next.trim().slice(0, 120);
        saveHomeDashState();
        renderHomeDashboard();
      }
      return;
    }
    if (id === 'theme') {
      const list = window.G0DThemes?.list?.() || [];
      const cur = window.G0DThemes?.current?.();
      if (list.length) {
        const idx = Math.max(0, list.findIndex(t => t.id === cur?.id));
        const nextTheme = list[(idx + 1) % list.length];
        window.G0DThemes?.apply?.(nextTheme.id, { persist: true, notify: true });
        renderHomeDashboard();
      }
      return;
    }
    if (id === 'schedules') return openSettings('schedules');
    const cw = homeDashState.custom.find(w => w.id === id);
    if (!cw) return;
    if (cw.kind === 'pomodoro') {
      const st = homeDashTimers.get(cw.id) || { remaining: (cw.config?.minutes || 25) * 60, running: false };
      if (st.remaining <= 0) st.remaining = (cw.config?.minutes || 25) * 60;
      st.running = !st.running;
      homeDashTimers.set(cw.id, st);
      renderHomeDashboard();
    } else if (cw.kind === 'counter') {
      cw.config = cw.config || {};
      cw.config.count = Number(cw.config.count || 0) + 1;
      saveHomeDashState();
      renderHomeDashboard();
    } else if (cw.kind === 'prompt_shortcut' && cw.config?.prompt) {
      const inp = $('#composer-input');
      if (inp) { inp.value = cw.config.prompt; inp.focus(); resizeComposer(); renderComposer(); }
    }
  });
  grid?.addEventListener('dblclick', (event) => {
    const card = event.target.closest('[data-dash-card]');
    if (!card) return;
    if (card.dataset.dashCard === 'focus') {
      homeDashTimers.set('preset-focus', { remaining: 25 * 60, running: false });
      renderHomeDashboard({ tickOnly: true });
      return;
    }
    const cw = homeDashState.custom.find(w => w.id === card.dataset.dashCard);
    if (cw?.kind === 'pomodoro') {
      homeDashTimers.set(cw.id, { remaining: (cw.config?.minutes || 25) * 60, running: false });
      renderHomeDashboard({ tickOnly: true });
    }
  });
  grid?.addEventListener('contextmenu', (event) => {
    const card = event.target.closest('[data-dash-card]');
    if (!card) return;
    if (card.dataset.dashCard === 'theme') {
      event.preventDefault();
      window.G0DThemes?.togglePopover?.(true);
      return;
    }
    const cw = homeDashState.custom.find(w => w.id === card.dataset.dashCard);
    if (cw?.kind === 'counter') {
      event.preventDefault();
      cw.config = cw.config || {};
      cw.config.count = Math.max(0, Number(cw.config.count || 0) - 1);
      saveHomeDashState();
      renderHomeDashboard();
    }
  });
  grid?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const card = event.target.closest('[data-dash-card]');
    if (!card || event.target.closest('[data-dash-remove]')) return;
    event.preventDefault();
    card.click();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !pop.classList.contains('hidden')) {
      pop.classList.add('hidden');
      btn.setAttribute('aria-expanded', 'false');
    }
  });
  renderHomeDashboard();
}

async function loadSkills(taskId = selectedId) {
  const version = ++skillsFetchVersion;
  try {
    const query = taskId ? `?taskId=${encodeURIComponent(taskId)}` : '';
    const res = await api(`/api/skills${query}`);
    if (version !== skillsFetchVersion) return state.skills;
    state.skills = Array.isArray(res.skills) ? res.skills : [];
    return state.skills;
  } catch {
    return state.skills;
  }
}

async function forkTaskAction(task, options = {}) {
  if (!task || stripActionBusy || checkpointRestoreBusy) return null;
  stripActionBusy = true;
  renderTaskMetaStrip(task);
  renderCheckpoints(task);
  try {
    const payload = {};
    if (options.title) payload.title = options.title;
    if (options.fromHash) payload.fromHash = options.fromHash;
    if (Number.isInteger(options.upToSeq) && options.upToSeq > 0) payload.upToSeq = options.upToSeq;
    const res = await api(`/api/tasks/${encodeURIComponent(task.id)}/fork`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const forked = res.task;
    if (forked) {
      state.tasks.unshift(forked);
      await selectTask(forked.id);
      toast(options.fromHash
        ? `Forked from ${options.fromHash.slice(0, 7)}: ${forked.title || 'New branch'}`
        : `Forked conversation: ${forked.title || 'New branch'}`);
      await refresh();
      return forked;
    }
    return null;
  } catch (error) {
    composerErrors.set(task.id, error.message);
    toast(error.message);
    renderComposer();
    return null;
  } finally {
    stripActionBusy = false;
    if (selectedData?.task) {
      renderTaskMetaStrip(selectedData.task);
      renderCheckpoints(selectedData.task);
    }
  }
}

let confirmResolver = null;
function confirmModal({ title = 'Confirm', message = '', confirmLabel = 'Confirm', danger = false } = {}) {
  const dlg = $('#confirm-dialog');
  if (!dlg) return Promise.resolve(true);
  if (confirmResolver) confirmResolver(false);
  if (dlg.open) dlg.close();
  setText('#confirm-title', title);
  setText('#confirm-message', message);
  const accept = $('#confirm-accept');
  const cancel = $('#confirm-cancel');
  if (accept) {
    accept.textContent = confirmLabel;
    accept.classList.toggle('button-danger', Boolean(danger));
    accept.classList.toggle('button-primary', !danger);
  }
  return new Promise(resolve => {
    const finish = ok => {
      if (confirmResolver !== finish) return;
      confirmResolver = null;
      if (accept) accept.onclick = null;
      if (cancel) cancel.onclick = null;
      dlg.onclose = null;
      if (dlg.open) dlg.close();
      lastDialogCloseAt = Date.now();
      resolve(ok);
    };
    confirmResolver = finish;
    if (accept) accept.onclick = () => finish(true);
    if (cancel) cancel.onclick = () => finish(false);
    dlg.onclose = () => finish(false);
    dlg.showModal();
    (danger ? cancel : accept)?.focus();
  });
}

async function renameTaskAction(task, nextTitle) {
  if (!task) return null;
  const clean = String(nextTitle || '').replace(/[\r\n]+/g, ' ').trim();
  if (!clean) { toast('Title cannot be empty.'); return null; }
  if (clean === task.title) return task;
  try {
    const res = await api(`/api/tasks/${encodeURIComponent(task.id)}/title`, {
      method: 'PATCH',
      body: JSON.stringify({ title: clean.slice(0, 200) })
    });
    const updated = res.task;
    if (updated) {
      const idx = state.tasks.findIndex(t => t.id === updated.id);
      if (idx >= 0) state.tasks[idx] = { ...state.tasks[idx], title: updated.title, updatedAt: updated.updatedAt };
      if (selectedData?.task?.id === updated.id) {
        selectedData.task = updated;
        setText('#selected-title', updated.title);
        setText('#workspace-subcontext', updated.title);
        renderBranchLineage(updated);
      }
      renderTasks(true);
      toast('Conversation renamed.');
    }
    return updated;
  } catch (error) {
    toast(error.message || 'Could not rename conversation.');
    return null;
  }
}

const retitlingTasks = new Set();

async function retitleTaskAction(task) {
  if (!task || task.fixtureId || retitlingTasks.has(task.id)) return null;
  retitlingTasks.add(task.id);
  renderTasks(true);
  toast('Conjuring a sharper title…');
  try {
    const res = await api(`/api/tasks/${encodeURIComponent(task.id)}/retitle`, {
      method: 'POST',
      body: JSON.stringify({ force: true }),
    });
    const updated = res.task;
    if (!res.ok) {
      toast(res.reason === 'ephemeral' ? 'Auto-titling is paused in Ephemeral / Burn Bag mode.' : res.busy ? 'Already generating a title…' : 'Could not auto-title this conversation.');
      return null;
    }
    if (updated) {
      const idx = state.tasks.findIndex(t => t.id === updated.id);
      if (idx >= 0) state.tasks[idx] = { ...state.tasks[idx], title: updated.title, titleSource: updated.titleSource, updatedAt: updated.updatedAt };
      if (selectedData?.task?.id === updated.id) {
        selectedData.task = updated;
        if (!$('#selected-title .inline-rename-input')) setText('#selected-title', updated.title);
        setText('#workspace-subcontext', updated.title);
      }
      renderTasks(true);
      toast(`Retitled: “${updated.title}”`);
    }
    return updated;
  } catch (error) {
    toast(error.message || 'Could not auto-title conversation.');
    return null;
  } finally {
    retitlingTasks.delete(task.id);
    renderTasks(true);
  }
}

function startInlineRename(task, targetEl) {
  if (!task || !targetEl || targetEl.dataset.renaming === '1') return;
  const sidebarRow = targetEl.closest('.task-item-row');
  if (sidebarRow) {
    if (sidebarRow.dataset.renaming === '1') return;
    sidebarRow.dataset.renaming = '1';
    const original = task.title || 'Untitled task';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'inline-rename-input sidebar-rename-input';
    input.value = original;
    input.maxLength = 200;
    input.setAttribute('aria-label', 'Rename conversation');
    sidebarRow.classList.add('is-renaming');
    sidebarRow.appendChild(input);
    input.focus();
    input.select();
    let done = false;
    const finish = async commit => {
      if (done) return;
      done = true;
      const val = input.value.trim();
      input.remove();
      sidebarRow.classList.remove('is-renaming');
      delete sidebarRow.dataset.renaming;
      if (commit && val && val !== original) {
        await renameTaskAction(task, val);
      } else {
        setTimeout(() => renderTasks(true), 0);
      }
    };
    input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('click', e => e.stopPropagation());
    input.addEventListener('blur', () => finish(true));
    return;
  }
  targetEl.dataset.renaming = '1';
  const original = task.title || 'Untitled task';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'inline-rename-input';
  input.value = original;
  input.maxLength = 200;
  input.setAttribute('aria-label', 'Rename conversation');
  const prevText = targetEl.textContent;
  targetEl.textContent = '';
  targetEl.appendChild(input);
  input.focus();
  input.select();
  let done = false;
  const finish = async commit => {
    if (done) return;
    done = true;
    const val = input.value.trim();
    delete targetEl.dataset.renaming;
    targetEl.textContent = commit && val ? val : prevText;
    if (commit && val && val !== original) {
      const updated = await renameTaskAction(task, val);
      if (!updated && selectedId === task.id) targetEl.textContent = prevText;
    }
  };
  input.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('click', e => e.stopPropagation());
  input.addEventListener('blur', () => finish(true));
}

async function purgeTaskAction(task) {
  if (!task) return false;
  const ok = await confirmModal({
    title: 'Delete conversation?',
    message: `Delete "${task.title || 'this chat'}" and its saved history? Shared memories and external repositories are kept.`,
    confirmLabel: 'Delete',
    danger: true,
  });
  if (!ok) return false;
  try {
    const result = await api(`/api/tasks/${encodeURIComponent(task.id)}`, { method: 'DELETE', body: '{}' });
    state.tasks = state.tasks.filter(t => t.id !== task.id);
    if (selectedId === task.id) {
      selectedId = null;
      selectedData = null;
      closeArtifactDock({ recordDismiss: false });
      newConversation();
    }
    renderTasks(true);
    await refresh();
    toast(result.workspaceError || 'Conversation deleted.');
    return true;
  } catch (error) {
    toast(error.message);
    return false;
  }
}

async function copyTranscriptAction(task, triggerBtn = null) {
  if (!task) return false;
  if (triggerBtn) triggerBtn.disabled = true;
  try {
    const res = await api(`/api/tasks/${encodeURIComponent(task.id)}/transcript?format=json`);
    await navigator.clipboard.writeText(res.transcript || '');
    if (triggerBtn) {
      if (!triggerBtn.dataset.defaultLabel) triggerBtn.dataset.defaultLabel = triggerBtn.textContent.trim() || 'Copy transcript';
      triggerBtn.classList.add('copied');
      triggerBtn.textContent = 'Copied ✓';
      clearTimeout(copyCodeTimers.get(triggerBtn));
      copyCodeTimers.set(triggerBtn, setTimeout(() => {
        triggerBtn.classList.remove('copied');
        triggerBtn.textContent = triggerBtn.dataset.defaultLabel || 'Copy transcript';
      }, 1800));
    }
    toast('Markdown transcript copied.');
    return true;
  } catch (error) {
    toast(error?.message || 'Could not copy transcript.');
    return false;
  } finally {
    if (triggerBtn) triggerBtn.disabled = false;
  }
}

async function commitWorkspaceAction(task, message = '') {
  if (!task || commitBusy) return false;
  commitBusy = true;
  changesSignature = '';
  renderChanges(selectedData?.diff || []);
  try {
    const res = await api(`/api/tasks/${encodeURIComponent(task.id)}/commit`, {
      method: 'POST',
      body: JSON.stringify({ message: message.trim() || 'checkpoint' }),
    });
    if (Array.isArray(res.checkpoints)) checkpointsData = res.checkpoints;
    checkpointsCacheKey = '';
    commitFormOpen = false;
    renderCheckpoints(task);
    toast(res.committed
      ? `Committed checkpoint ${String(res.hash || '').slice(0, 7)}${res.summary ? ` · ${res.summary}` : ''}.`
      : 'Nothing new to commit.');
    await refresh();
    return true;
  } catch (error) {
    toast(error.message);
    return false;
  } finally {
    commitBusy = false;
    changesSignature = '';
    if (selectedData) renderChanges(selectedData.diff || []);
  }
}

function renderBranchLineage(task) {
  const section = $('#branches-section');
  const listEl = $('#branches-list');
  const countEl = $('#branches-count');
  if (!section || !listEl) return;
  if (!task?.id) {
    section.classList.add('hidden');
    listEl.innerHTML = '';
    return;
  }
  const byId = new Map();
  for (const t of (state.tasks || [])) {
    if (t?.id) byId.set(t.id, t);
  }
  byId.set(task.id, { ...(byId.get(task.id) || {}), ...task });

  let rootId = task.id;
  const seenUp = new Set([rootId]);
  while (byId.get(rootId)?.parentTaskId && byId.has(byId.get(rootId).parentTaskId)) {
    const parentId = byId.get(rootId).parentTaskId;
    if (seenUp.has(parentId)) break;
    seenUp.add(parentId);
    rootId = parentId;
  }

  const childrenOf = new Map();
  for (const t of byId.values()) {
    if (!t.parentTaskId || !byId.has(t.parentTaskId)) continue;
    if (!childrenOf.has(t.parentTaskId)) childrenOf.set(t.parentTaskId, []);
    childrenOf.get(t.parentTaskId).push(t);
  }
  for (const arr of childrenOf.values()) {
    arr.sort((a, b) => Date.parse(a.createdAt || 0) - Date.parse(b.createdAt || 0));
  }

  const rows = [];
  const visited = new Set();
  const walk = (id, depth) => {
    if (visited.has(id) || rows.length >= 24) return;
    visited.add(id);
    const node = byId.get(id);
    if (!node) return;
    rows.push({ node, depth: Math.min(4, depth) });
    for (const child of (childrenOf.get(id) || [])) walk(child.id, depth + 1);
  };
  const missingParentId = byId.get(rootId)?.parentTaskId && !byId.has(byId.get(rootId).parentTaskId)
    ? byId.get(rootId).parentTaskId
    : null;
  if (missingParentId) {
    const orphanSiblings = [...byId.values()]
      .filter(t => t.parentTaskId === missingParentId)
      .sort((a, b) => Date.parse(a.createdAt || 0) - Date.parse(b.createdAt || 0));
    for (const sib of orphanSiblings) walk(sib.id, 1);
  } else {
    walk(rootId, 0);
  }

  if (rows.length <= 1) {
    section.classList.add('hidden');
    listEl.innerHTML = '';
    return;
  }
  section.classList.remove('hidden');
  if (countEl) countEl.textContent = `${rows.length} branches`;
  const idle = !ACTIVE.has(task.status) && !task.draining && !isCrewBusy(task);
  const orphanHead = missingParentId
    ? '<li class="branch-tree-item branch-depth-0"><div class="branch-node branch-node-deleted"><span class="branch-marker" aria-hidden="true">◌</span><span class="branch-copy"><span class="branch-title">Deleted parent</span><span class="branch-meta">Surviving sibling branches</span></span></div></li>'
    : '';
  listEl.innerHTML = `<ol class="branch-tree" role="list">${orphanHead}${rows.map(({ node, depth }) => {
    const isCurrent = node.id === task.id;
    const provLabel = providerById(node.providerId)?.label || node.providerId || '';
    const marker = depth === 0 ? '●' : '↳';
    const title = String(node.title || node.objective || node.id).slice(0, 68);
    const statusText = node.status === 'recovering' ? 'Recovering' : humanize(node.status);
    return `<li class="branch-tree-item branch-depth-${depth}"><button type="button" class="branch-node${isCurrent ? ' is-current' : ''}" data-select-task="${escapeHTML(node.id)}"${isCurrent ? ' aria-current="page"' : ''}><span class="branch-marker" aria-hidden="true">${marker}</span><span class="branch-copy"><span class="branch-title">${escapeHTML(title)}</span><span class="branch-meta">${escapeHTML(statusText)}${provLabel ? ` · ${escapeHTML(provLabel)}` : ''}</span></span>${isCurrent ? '<span class="branch-current-pill">active</span>' : ''}</button></li>`;
  }).join('')}</ol>${idle ? '<div class="branch-tree-foot"><button type="button" class="button button-quiet" data-strip-action="fork">+ Fork current branch</button></div>' : ''}`;
}

function renderSovereigntySummary(task, events = []) {
  const el = $('#sovereignty-summary');
  if (!el) return;
  if (!task) { el.innerHTML = ''; return; }
  const priv = state.privacy || {};
  const privSettings = priv.settings || {};
  const privProviders = new Map((priv.providers || []).map(p => [p.id, p]));
  let localTurns = 0, zdrTurns = 0, cloudTurns = 0;
  for (const ev of events) {
    if (ev.type !== 'model.response' || ev.data?.superseded) continue;
    const pid = ev.data?.providerId || task.providerId || '';
    const pp = privProviders.get(pid);
    const prov = providerById(pid);
    const isLocal = pp?.local === true || pp?.tier === 'local' || prov?.kind === 'local' || /^(?:ollama|lmstudio|vllm|llamacpp|local)\b/i.test(String(pid));
    const isZdr = !isLocal && (pp?.zeroRetention === true || pp?.tier === 'zdr' || /venice|zdr/i.test(String(pp?.postureLabel || pid)));
    if (isLocal) localTurns++;
    else if (isZdr) zdrTurns++;
    else cloudTurns++;
  }
  const totalTurns = localTurns + zdrTurns + cloudTurns;
  const auditList = Array.isArray(priv.audit) ? priv.audit : [];
  const scrubbedCount = auditList.reduce((acc, entry) => acc + (Number(entry?.redactions || entry?.secretsRedacted || 0) || 0), 0);
  const blockedCount = auditList.filter(e => e?.blocked).length;

  let postureTitle = 'Zero Telemetry · Sovereign';
  let postureTone = 'is-sovereign';
  if (privSettings.localOnly) {
    postureTitle = 'Airgapped · Local-Only';
    postureTone = 'is-local';
  } else if (privSettings.ephemeralSession) {
    postureTitle = 'Ephemeral · Burn Bag';
    postureTone = 'is-ephemeral';
  } else if (totalTurns > 0 && localTurns === totalTurns) {
    postureTitle = '100% On-Device';
    postureTone = 'is-local';
  } else if (totalTurns > 0 && cloudTurns === 0) {
    postureTitle = 'Local + ZDR Sovereign';
    postureTone = 'is-local';
  } else if (localTurns > 0 && cloudTurns > 0) {
    postureTitle = 'Hybrid Local + Cloud';
    postureTone = 'is-hybrid';
  }

  const chips = [
    `<span class="sov-chip${localTurns > 0 ? ' is-lit' : ''}" title="Turns executed on local on-device models">Local <strong>${localTurns}</strong></span>`,
    ...(zdrTurns > 0 ? [`<span class="sov-chip is-lit" title="Turns on Zero-Data-Retention providers">ZDR <strong>${zdrTurns}</strong></span>`] : []),
    `<span class="sov-chip" title="Turns sent to standard cloud API providers">Cloud <strong>${cloudTurns}</strong></span>`,
    `<span class="sov-chip" title="Secrets redacted before outbound egress">Scrubbed <strong>${scrubbedCount}</strong></span>`,
    ...(blockedCount > 0 ? [`<span class="sov-chip is-lit" title="Cloud egress calls blocked by Airgap">Blocked <strong>${blockedCount}</strong></span>`] : []),
    '<span class="sov-chip is-lit" title="Product analytics & telemetry bytes sent">Telemetry <strong>0 B</strong></span>',
  ].join('');

  el.innerHTML = `<div class="sov-card ${postureTone}"><div class="sov-head"><span class="sov-badge"><span aria-hidden="true">◈</span> ${escapeHTML(postureTitle)}</span><button type="button" class="button button-quiet sov-privacy-btn" data-open-privacy-settings>Privacy →</button></div><div class="sov-chips">${chips}</div></div>`;
}

function renderCheckpoints(task) {
  const container = $('#checkpoints-list');
  if (!container) return;
  if (!task) { container.innerHTML = '<p class="small-copy muted">Select a task.</p>'; return; }
  if (!checkpointsData.length) {
    container.innerHTML = '<p class="small-copy muted">No git checkpoints yet.</p>';
    return;
  }
  const idle = !ACTIVE.has(task.status) && !task.draining && task.status !== 'cancelled' && !isCrewBusy(task) && !task.sourceBusy && !sourceActionBusy;
  const busy = checkpointRestoreBusy || stripActionBusy;
  container.innerHTML = `<ol class="checkpoint-list">${checkpointsData.map((cp, index) => {
    const current = index === 0;
    const forkBtn = idle
      ? `<button type="button" class="button button-quiet checkpoint-fork" data-fork-checkpoint="${escapeHTML(cp.hash)}" title="Fork a new task from this checkpoint" ${busy ? 'disabled' : ''}>Fork</button>`
      : '';
    const rightSide = current
      ? `<span class="checkpoint-actions"><span class="checkpoint-current">Current</span>${forkBtn}</span>`
      : idle
        ? `<span class="checkpoint-actions">${forkBtn}<button type="button" class="button button-quiet checkpoint-restore" data-restore-checkpoint="${escapeHTML(cp.hash)}" ${busy ? 'disabled' : ''}>Restore</button></span>`
        : '';
    return `<li class="checkpoint-item${current ? ' is-current' : ''}"><div class="checkpoint-top"><code class="checkpoint-hash" title="${escapeHTML(cp.hash)}">${escapeHTML(cp.shortHash)}</code><time class="checkpoint-date" title="${escapeHTML(cp.date)}">${escapeHTML(shortDate(cp.date))}</time>${rightSide}</div><div class="checkpoint-subject" title="${escapeHTML(cp.subject)}">${escapeHTML(cp.subject || 'checkpoint')}</div></li>`;
  }).join('')}</ol>`;
}

async function loadCheckpoints(task, force = false) {
  if (!task) { checkpointsRequestSeq += 1; checkpointsCacheKey = ''; checkpointsData = []; renderCheckpoints(null); return; }
  const cacheKey = `${task.id}:${task.version}:${task.epoch}:${task.calls}:${task.status}`;
  if (!force && cacheKey === checkpointsCacheKey) { renderCheckpoints(task); return; }
  checkpointsCacheKey = cacheKey;
  const targetId = task.id;
  const reqSeq = ++checkpointsRequestSeq;
  try {
    const res = await api(`/api/tasks/${encodeURIComponent(targetId)}/checkpoints`);
    if (selectedId !== targetId || reqSeq !== checkpointsRequestSeq) return;
    checkpointsData = Array.isArray(res.checkpoints) ? res.checkpoints : [];
    const currentTask = selectedData?.task || task;
    renderCheckpoints(currentTask);
    if (currentTask) renderTaskMetaStrip(currentTask);
  } catch {
    if (selectedId === targetId && reqSeq === checkpointsRequestSeq) {
      checkpointsData = [];
      const currentTask = selectedData?.task || task;
      renderCheckpoints(currentTask);
      if (currentTask) renderTaskMetaStrip(currentTask);
    }
  }
}

async function restoreCheckpointAction(task, hash) {
  if (!task || !hash || checkpointRestoreBusy || stripActionBusy) return false;
  checkpointRestoreBusy = true;
  renderCheckpoints(task);
  try {
    const response = await api(`/api/tasks/${encodeURIComponent(task.id)}/rewind`, { method: 'POST', body: JSON.stringify({ hash }) });
    checkpointsCacheKey = '';
    if (selectedData && response.task && selectedData.task?.id === task.id) renderSelected({ ...selectedData, task: response.task }, true);
    toast(`Restored checkpoint ${response.rewind?.toHash || hash.slice(0, 7)}.`);
    await refresh();
    return true;
  } catch (error) {
    composerErrors.set(task.id, error.message);
    toast(error.message);
    renderComposer();
    return false;
  } finally {
    checkpointRestoreBusy = false;
    if (selectedData?.task) renderCheckpoints(selectedData.task);
  }
}

function formatCompactTokens(n) {
  const num = Number(n) || 0;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(num >= 10_000_000 ? 1 : 2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(num >= 100_000 ? 0 : 1)}k`;
  return String(Math.round(num));
}

function formatEstimatedCostUsd(usd) {
  if (!Number.isFinite(usd) || usd <= 0) return '';
  if (usd < 0.001) return '<$0.001';
  if (usd < 0.01) return `~$${usd.toFixed(4)}`;
  if (usd < 1) return `~$${usd.toFixed(3)}`;
  return `~$${usd.toFixed(2)}`;
}

function pricingForProviderId(providerId) {
  if (!providerId) return null;
  const prov = providerById(providerId);
  const meta = prov?.meta || modelMetaById(providerId);
  if (meta?.billing === 'local' || meta?.billing === 'subscription' || prov?.tier === 'local' || prov?.kind === 'cli') return null;
  const p = prov?.pricing || meta?.pricing;
  if (p && Number.isFinite(p.inputPer1M) && Number.isFinite(p.outputPer1M) && (p.inputPer1M > 0 || p.outputPer1M > 0)) {
    return p;
  }
  if (prov?.model && Array.isArray(openrouterCatalog?.models)) {
    const m = openrouterCatalog.models.find(item => item.id === prov.model);
    if (m?.pricing && Number.isFinite(m.pricing.inputPer1M) && Number.isFinite(m.pricing.outputPer1M) && (m.pricing.inputPer1M > 0 || m.pricing.outputPer1M > 0)) {
      return m.pricing;
    }
  }
  return null;
}

function computeTaskUsageSummary(task, events) {
  const evList = Array.isArray(events) ? events : [];
  let totalIn = 0, totalOut = 0, totalCached = 0, totalReasoning = 0, estCostUsd = 0, pricedTurns = 0;
  for (const ev of evList) {
    if (ev.type !== 'model.response') continue;
    const usage = ev.data?.response?.usage || ev.data?.usage;
    if (!usage || typeof usage !== 'object') continue;
    const isAnthropicAdditive = usage.cache_read_input_tokens !== undefined || usage.cache_creation_input_tokens !== undefined;
    const rawIn = Number(usage.input_tokens ?? usage.prompt_tokens ?? usage.inputTokens ?? 0) || 0;
    const outTok = Number(usage.output_tokens ?? usage.completion_tokens ?? usage.outputTokens ?? 0) || 0;
    const cacheReadTok = Number(
      usage.cached_input_tokens
      ?? usage.input_tokens_details?.cached_tokens
      ?? usage.prompt_tokens_details?.cached_tokens
      ?? usage.cache_read_input_tokens
      ?? usage.cache_read_tokens
      ?? 0
    ) || 0;
    const cacheWriteTok = isAnthropicAdditive ? (Number(usage.cache_creation_input_tokens ?? 0) || 0) : 0;
    const effectiveIn = isAnthropicAdditive ? (rawIn + cacheReadTok + cacheWriteTok) : rawIn;
    const uncachedIn = isAnthropicAdditive ? rawIn : Math.max(0, rawIn - Math.min(rawIn, cacheReadTok));
    const clampedCached = isAnthropicAdditive ? cacheReadTok : Math.min(rawIn, cacheReadTok);
    const reasonTok = Number(
      usage.reasoning_tokens
      ?? usage.output_tokens_details?.reasoning_tokens
      ?? usage.completion_tokens_details?.reasoning_tokens
      ?? usage.thinking_tokens
      ?? usage.reasoningTokens
      ?? 0
    ) || 0;
    totalIn += effectiveIn;
    totalOut += outTok;
    totalCached += clampedCached;
    totalReasoning += reasonTok;
    const pid = ev.data?.providerId || task?.providerId;
    const pricing = pricingForProviderId(pid);
    if (pricing) {
      const cachedRate = Number.isFinite(pricing.cachedInputPer1M) ? pricing.cachedInputPer1M : (pricing.inputPer1M * 0.1);
      estCostUsd += (uncachedIn * pricing.inputPer1M + clampedCached * cachedRate + cacheWriteTok * pricing.inputPer1M * 1.25 + outTok * pricing.outputPer1M) / 1_000_000;
      pricedTurns += 1;
    }
  }
  const totalTokens = totalIn + totalOut;
  const cacheHitPct = totalIn > 0 && totalCached > 0 ? Math.round((totalCached / totalIn) * 100) : 0;
  const costLabel = pricedTurns > 0 ? formatEstimatedCostUsd(estCostUsd) : '';
  return { totalIn, totalOut, totalCached, totalReasoning, cacheHitPct, totalTokens, estCostUsd, costLabel };
}

function renderTaskMetaStrip(task) {
  const strip = $('#task-meta-strip');
  if (!strip) return;
  if (!task) { setVisible('#task-meta-strip', false); strip.innerHTML = ''; return; }
  const provider = providerById(task.providerId);
  const modelLabel = task.answerRace ? `${task.answerRace.models.length} Conclave writers` : provider?.label || task.providerId || (task.importedFrom?.harnessLabel ? `Imported · ${task.importedFrom.harnessLabel}` : providerById(newConversationProviders()[0])?.label || 'Auto');
  const tier = String(provider?.tier || 'standard').toLowerCase();
  const calls = Number(task.calls ?? 0);
  const maxCalls = Number(task.policy?.maxCalls ?? 0);
  const idle = !ACTIVE.has(task.status) && !task.draining && task.status !== 'cancelled' && !isCrewBusy(task) && !task.sourceBusy && !sourceActionBusy;
  const compactSvg = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12M10 3v4.5m0 0L7.8 5.3M10 7.5l2.2-2.2M10 17v-4.5m0 0-2.2 2.2M10 12.5l2.2 2.2"/></svg>';
  const undoSvg = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 6 3 10l4 4"/><path d="M4 10h8a4 4 0 1 1 0 8H9"/></svg>';
  const forkSvg = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="6" cy="5" r="2"/><circle cx="14" cy="5" r="2"/><circle cx="10" cy="15" r="2"/><path d="M6 7v2a3 3 0 0 0 3 3h2a3 3 0 0 0 3-3V7M10 12v1"/></svg>';
  const saveSkillSvg = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3.5h10v14l-5-3.2-5 3.2z"/><path d="M10 7v4M8 9h4"/></svg>';
  const canUndo = checkpointsData.length > 1;
  const undoTitle = canUndo ? 'Undo last git checkpoint (/undo)' : 'No earlier git checkpoint to undo yet.';
  const hasArtifact = Boolean(lastDetectedArtifact && lastDetectedArtifact.taskId === task.id);
  const isBrowserDock = hasArtifact && lastDetectedArtifact.source === 'agent-browser';
  const dockLabel = isBrowserDock ? 'Browser' : 'Preview';
  const canvasBtn = hasArtifact
    ? `<button type="button" class="strip-action-btn strip-canvas-btn${artifactDockState.open ? ' is-active' : ''}" data-toggle-artifact-dock title="${artifactDockState.open ? `Hide ${dockLabel.toLowerCase()} panel` : `Open ${dockLabel.toLowerCase()} panel`}" aria-pressed="${artifactDockState.open ? 'true' : 'false'}"><span class="strip-dot" aria-hidden="true"></span><span>${dockLabel}</span></button>`
    : '';
  const evList = Array.isArray(selectedData?.events) ? selectedData.events : [];
  const usageSummary = computeTaskUsageSummary(task, evList);
  const lastReq = [...evList].reverse().find(e => e.type === 'model.request' && Number.isFinite(e.data?.contextBytes));
  const estBytes = lastReq
    ? Number(lastReq.data.contextBytes)
    : (String(task.objective || '').length + (task.followups || []).reduce((s, f) => s + String(f?.message || '').length, 0) + evList.filter(e => e.type === 'model.response').reduce((s, e) => s + String(e.data?.response?.text || '').length, 0));
  const provMeta = modelMetaById(task.providerId);
  const ctxLimitBytes = Number(lastReq?.data?.contextByteLimit)
    || (provMeta?.contextWindow ? Math.min(768 * 1024, Math.max(128 * 1024, Math.round(provMeta.contextWindow * 0.75))) : 128 * 1024);
  const ctxPct = Number.isFinite(lastReq?.data?.utilizationPct)
    ? Math.min(100, Math.round(Number(lastReq.data.utilizationPct)))
    : Math.min(100, Math.round((estBytes / ctxLimitBytes) * 100));
  const turnCount = 1 + (task.followups?.length || 0);
  const showCtx = ctxPct >= 25 || Boolean(task.workingSummary);
  const ctxTone = ctxPct >= 85 ? 'ctx-high' : ctxPct >= 65 ? 'ctx-warn' : '';
  const showCompactBtn = task.workspaceKind !== 'conversation' || ctxPct >= 50 || turnCount >= 6;
  const priv = state.privacy?.settings || {};
  const provZdr = provider?.zdr?.zdrClass || (tier === 'local' ? 'local-only' : 'provider-policy');
  const showStrictPrivacy = Boolean(priv.localOnly || priv.strictZdr || provZdr === 'local-only');
  const privacyLabel = priv.localOnly ? 'Airgap · Local' : (provZdr === 'local-only' ? 'Local model' : 'Strict ZDR');
  const metaParts = [
    `<span class="strip-meta-item strip-model-name" title="Active model: ${escapeHTML(modelLabel)}">${modelBrandSvg(provider || task.providerId, 12)}<span>${escapeHTML(modelLabel)}</span></span>`,
  ];
  if (task.planMode) {
    metaParts.push('<span class="strip-meta-item strip-mode-tag" title="Read-only Plan Mode (⌘⇧P to toggle)">Plan</span>');
  }
  if (showStrictPrivacy) {
    metaParts.push(`<button type="button" class="strip-meta-link" data-open-privacy title="Privacy &amp; ZDR Shield">${escapeHTML(privacyLabel)}</button>`);
  }
  if (calls > 0) {
    const nearLimit = maxCalls > 0 && calls >= maxCalls * 0.8;
    metaParts.push(`<span class="strip-meta-item strip-calls${nearLimit ? ' is-warn' : ''}" title="Model calls used / call limit">${escapeHTML(calls)}/${escapeHTML(maxCalls || '—')} calls</span>`);
  }
  if (usageSummary.totalTokens > 0) {
    const cacheTag = usageSummary.cacheHitPct > 0 ? ` (${usageSummary.cacheHitPct}% cached)` : '';
    const tokLabel = `${formatCompactTokens(usageSummary.totalTokens)} tok${usageSummary.costLabel ? ` · ${usageSummary.costLabel}` : ''}`;
    const tokTitle = `Observed tokens: ${usageSummary.totalIn.toLocaleString()} in${cacheTag} + ${usageSummary.totalOut.toLocaleString()} out${usageSummary.totalReasoning > 0 ? ` (${usageSummary.totalReasoning.toLocaleString()} reasoning)` : ''} = ${usageSummary.totalTokens.toLocaleString()} total${usageSummary.costLabel ? ` · Estimated API spend ${usageSummary.costLabel}` : ''}`;
    metaParts.push(`<span class="strip-meta-item strip-usage" title="${escapeHTML(tokTitle)}">${escapeHTML(tokLabel)}</span>`);
  }
  if (showCtx) {
    metaParts.push(`<span class="strip-meta-item strip-ctx ${ctxTone}" title="Conversation context budget (~${Math.round(estBytes / 1024)} / ${Math.round(ctxLimitBytes / 1024)} KiB · ${turnCount} turns)">${ctxPct}% ctx</span>`);
  }
  const actionParts = [];
  if (canvasBtn) actionParts.push(canvasBtn);
  if (idle) {
    if (showCompactBtn) actionParts.push(`<button type="button" class="strip-action-btn" data-strip-action="compact" title="Compact context into fresh-eyes summary (/compact)" aria-label="Compact context" ${stripActionBusy ? 'disabled' : ''}>${compactSvg}<span>Compact</span></button>`);
    if (task.workspaceKind !== 'conversation') actionParts.push(`<button type="button" class="strip-action-btn" data-strip-action="undo" title="${undoTitle}" aria-label="Undo checkpoint" ${stripActionBusy || !canUndo ? 'disabled' : ''}>${undoSvg}<span>Undo</span></button>`);
    actionParts.push(`<button type="button" id="fork-task-btn" class="strip-action-btn" data-strip-action="fork" title="Fork into a new task branch (/fork)" aria-label="Fork task" ${stripActionBusy ? 'disabled' : ''}>${forkSvg}<span>Fork</span></button>`);
    actionParts.push(`<button type="button" class="strip-action-btn" data-autopilot-task="${escapeHTML(task.id)}" title="${task.autopilot?.active ? 'Configure active Conversation Autopilot' : 'Put this conversation on Autopilot (1h–12h · /autopilot)'}" aria-label="Conversation Autopilot"><span aria-hidden="true">∞</span><span>${task.autopilot?.active ? 'Autopilot On' : 'Autopilot'}</span></button>`);
    if (task.status === 'completed' || (task.calls || 0) > 0) {
      actionParts.push(`<button type="button" id="save-skill-btn" class="strip-action-btn" data-strip-action="save-skill" title="Distill this run into a reusable /slash skill (/save-skill)" aria-label="Save run as reusable skill" ${stripActionBusy ? 'disabled' : ''}>${saveSkillSvg}<span>Save Skill</span></button>`);
    }
  }
  const metaHtml = metaParts.map((part, i) => {
    if (i === 0) return part;
    const sepCls = part.includes('strip-calls') ? 'strip-sep strip-sep-calls' : 'strip-sep';
    return `<span class="${sepCls}" aria-hidden="true">·</span>${part}`;
  }).join('');
  strip.innerHTML =
    `<span class="strip-meta-group">${metaHtml}</span>`
    + (actionParts.length ? `<span class="strip-actions" role="group" aria-label="Quick actions">${actionParts.join('')}</span>` : '');
  setVisible('#task-meta-strip', true);
}

async function togglePlanMode(task, explicitEnabled) {
  const target = task || null;
  const next = typeof explicitEnabled === 'boolean' ? explicitEnabled : !(target ? Boolean(target.planMode) : draftPlanMode);
  if (!target) {
    draftPlanMode = next;
    renderComposer();
    toast(next ? 'New conversation will start in Plan Mode (read-only).' : 'Switched to Build Mode.');
    return true;
  }
  if (planModeBusy) return false;
  planModeBusy = true;
  renderPlanModeControl(target, false);
  renderPlanReadyBanner(target, false);
  try {
    const response = await api(`/api/tasks/${encodeURIComponent(target.id)}/plan-mode`, { method: 'POST', body: JSON.stringify({ enabled: next }) });
    if (!next) planBannerDismissedVersion.delete(target.id);
    if (selectedData && response.task && selectedData.task?.id === target.id) {
      renderSelected({ ...selectedData, task: response.task }, true);
    }
    toast(next ? 'Plan Mode enabled (read-only).' : 'Build Mode enabled.');
    await refresh();
    return true;
  } catch (error) {
    composerErrors.set(target.id, error.message);
    renderComposer();
    return false;
  } finally {
    planModeBusy = false;
    renderPlanModeControl(selectedData?.task || null, false);
    renderPlanReadyBanner(selectedData?.task || null, false);
  }
}

async function executeSlashCommand(raw) {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return { handled: false };
  const parts = trimmed.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const arg = parts.slice(1).join(' ').trim();
  const key = selectedId || 'welcome';
  const task = selectedData?.task?.id === selectedId ? selectedData.task : null;
  const clearInput = () => {
    if (composerDrafts.get(key) === raw) saveComposerDraft(key, '');
    if (composerScope === key) { $('#composer-input').value = ''; resizeComposer(); }
    composerErrors.delete(key);
    renderComposer();
  };
  if (cmd === '/plan') {
    clearInput();
    await togglePlanMode(task, true);
    return { handled: true };
  }
  if (cmd === '/effort') {
    clearInput();
    const want = arg.trim().toLowerCase();
    if (!want) { toggleEffortPopover(true); return { handled: true }; }
    await setEffortLevel(task, want === 'instant' || want === 'low' ? 'fast' : want === 'deep' ? 'high' : want);
    return { handled: true };
  }
  if (cmd === '/fast') {
    clearInput();
    await setEffortLevel(task, 'fast');
    return { handled: true };
  }
  if (cmd === '/godmode') {
    clearInput();
    applyAppMode('godmode', { persist: true, notify: true, switchView: true });
    return { handled: true };
  }
  if (cmd === '/godcode') {
    clearInput();
    applyAppMode('godcode', { persist: true, notify: true, switchView: false });
    return { handled: true };
  }
  if (cmd === '/system' || cmd === '/schemas') {
    clearInput();
    await openSettings('system', { subtab: cmd === '/schemas' ? 'tools' : 'prompts' });
    return { handled: true };
  }
  if (cmd === '/prefill' || cmd === '/inject') {
    clearInput();
    await openSettings('system', { subtab: 'lab' });
    return { handled: true };
  }
  if (cmd === '/build') {
    if (task?.workspaceKind === 'conversation') {
      if (task?.planMode) await togglePlanMode(task, false);
      if (arg || task?.codeWorkspace) return { handled: false };
      clearInput();
      return { handled: true };
    }
    clearInput();
    await togglePlanMode(task, false);
    return { handled: true };
  }
  if (cmd === '/compact') {
    if (!task) { composerErrors.set(key, 'Select a task before running /compact.'); renderComposer(); return { handled: true }; }
    clearInput();
    await compactTaskAction(task);
    return { handled: true };
  }
  if (cmd === '/diff') {
    if (!task) { composerErrors.set(key, 'Select a task to view its workspace diff.'); renderComposer(); return { handled: true }; }
    clearInput();
    chooseTab('changes');
    toast('Viewing workspace changes.');
    return { handled: true };
  }
  if (cmd === '/prompts') {
    clearInput();
    await openSettings('prompts');
    return { handled: true };
  }
  if (cmd === '/theme') {
    clearInput();
    if (!arg) { window.G0DThemes?.togglePopover?.(true); return { handled: true }; }
    const hit = window.G0DThemes?.matchByQuery?.(arg);
    if (hit) window.G0DThemes.apply(hit.id, { persist: true, notify: true });
    else toast(`Unknown theme "${arg}". Try: obsidian, minimal, alabaster, dragons, psychedelic, hacker, synthwave, vesuvian, ancient, celestial.`);
    return { handled: true };
  }
  if (cmd === '/rewind') {
    if (!task) { composerErrors.set(key, 'Select a conversation or task before running /rewind.'); renderComposer(); return { handled: true }; }
    if (task.workspaceKind === 'conversation') {
      clearInput();
      openLatestChatEdit();
      return { handled: true };
    }
    const steps = arg ? Number(arg) : 1;
    if (!Number.isInteger(steps) || steps < 1 || steps > 50) {
      composerErrors.set(key, 'Usage: /rewind [steps] where steps is an integer from 1 to 50.');
      renderComposer();
      return { handled: true };
    }
    clearInput();
    await rewindTaskAction(task, steps);
    return { handled: true };
  }
  if (cmd === '/undo') {
    if (!task) { composerErrors.set(key, 'Select a conversation or task before running /undo.'); renderComposer(); return { handled: true }; }
    if (task.workspaceKind === 'conversation') {
      clearInput();
      openLatestChatEdit();
      return { handled: true };
    }
    const steps = arg ? Number(arg) : 1;
    if (!Number.isInteger(steps) || steps < 1 || steps > 50) {
      composerErrors.set(key, 'Usage: /undo [steps] where steps is an integer from 1 to 50.');
      renderComposer();
      return { handled: true };
    }
    clearInput();
    await rewindTaskAction(task, steps);
    return { handled: true };
  }
  if (cmd === '/model' || cmd === '/models') {
    clearInput();
    openModels();
    return { handled: true };
  }
  if (cmd === '/review') {
    if (!task) { composerErrors.set(key, 'Select a task before running /review.'); renderComposer(); return { handled: true }; }
    const prompt = arg
      ? `Review the current workspace changes focusing on: ${arg}. Report concrete defects, edge cases, and missing tests with file paths.`
      : 'Review all current workspace changes against the objective, check for bugs, edge cases, and missing tests, and summarize concrete findings with file paths.';
    return { handled: false, overrideMessage: prompt };
  }
  if (cmd === '/test') {
    if (!task) { composerErrors.set(key, 'Select a task before running /test.'); renderComposer(); return { handled: true }; }
    const prompt = arg
      ? `Run targeted tests for: ${arg}, and report the exact observed command output and results.`
      : 'Run the relevant targeted tests and configured acceptance checks for the current changes, and report the exact observed results.';
    return { handled: false, overrideMessage: prompt };
  }
  if (cmd === '/rename') {
    if (!task) { composerErrors.set(key, 'Select a conversation before running /rename.'); renderComposer(); return { handled: true }; }
    clearInput();
    if (arg) await renameTaskAction(task, arg);
    else startInlineRename(task, $('#selected-title'));
    return { handled: true };
  }
  if (cmd === '/retitle') {
    if (!task) { composerErrors.set(key, 'Select a conversation before running /retitle.'); renderComposer(); return { handled: true }; }
    clearInput();
    await retitleTaskAction(task);
    return { handled: true };
  }
  if (cmd === '/fork') {
    if (!task) { composerErrors.set(key, 'Select a task before running /fork.'); renderComposer(); return { handled: true }; }
    clearInput();
    await forkTaskAction(task, arg ? { title: arg } : {});
    return { handled: true };
  }
  if (cmd === '/export') {
    if (!task) { composerErrors.set(key, 'Select a task before running /export.'); renderComposer(); return { handled: true }; }
    clearInput();
    await copyTranscriptAction(task);
    return { handled: true };
  }
  if (cmd === '/remember') {
    if (!arg) {
      composerErrors.set(key, 'Usage: /remember <note> (or /remember Title: details).');
      renderComposer();
      return { handled: true };
    }
    const colonIdx = arg.indexOf(':');
    let title, content;
    if (colonIdx > 0 && colonIdx <= 60 && arg.slice(colonIdx + 1).trim()) {
      title = arg.slice(0, colonIdx).trim();
      content = arg.slice(colonIdx + 1).trim();
    } else {
      title = arg.length > 60 ? `${arg.slice(0, 57).trim()}…` : arg;
      content = arg;
    }
    const scope = task?.sourcePath ? 'project' : 'global';
    clearInput();
    try {
      await api('/api/memory', {
        method: 'POST',
        body: JSON.stringify({ title, content, scope, ...(task ? { taskId: task.id } : {}) }),
      });
      toast(`Saved to ${scope} memory: ${title}`);
      if ($('#settings-dialog')?.open && typeof loadMemorySettings === 'function') await loadMemorySettings();
    } catch (error) {
      composerErrors.set(key, error.message);
      toast(error.message);
      renderComposer();
    }
    return { handled: true };
  }
  if (cmd === '/memory') {
    clearInput();
    try {
      const params = new URLSearchParams();
      if (arg) params.set('q', arg);
      if (task) params.set('taskId', task.id);
      const res = await api(`/api/memory${params.toString() ? `?${params.toString()}` : ''}`);
      const count = Array.isArray(res.memories) ? res.memories.length : 0;
      toast(arg ? `Found ${count} matching ${count === 1 ? 'memory' : 'memories'} for "${arg}".` : `${count} saved ${count === 1 ? 'memory' : 'memories'}.`);
    } catch (error) {
      toast(error.message);
    }
    openSettings('memory', { query: arg });
    return { handled: true };
  }
  if (cmd === '/skill' || cmd === '/skills') {
    if (!arg || arg === 'list') {
      clearInput();
      openSettings('memory');
      return { handled: true };
    }
    const saveMatch = arg.match(/^save\s+([a-zA-Z0-9_-]+)\s+([\s\S]+)$/);
    if (!saveMatch) {
      composerErrors.set(key, 'Usage: /skill save <name> <instructions>');
      renderComposer();
      return { handled: true };
    }
    const skillName = saveMatch[1].toLowerCase();
    const skillBody = saveMatch[2].trim();
    const skillDesc = skillBody.split('\n')[0].slice(0, 120);
    clearInput();
    try {
      await api('/api/skills', {
        method: 'POST',
        body: JSON.stringify({ name: skillName, description: skillDesc, body: skillBody }),
      });
      await loadSkills(selectedId);
      toast(`Saved reusable skill /${skillName}.`);
      if ($('#settings-dialog')?.open && typeof loadSkillsSettings === 'function') await loadSkillsSettings();
    } catch (error) {
      composerErrors.set(key, error.message);
      toast(error.message);
      renderComposer();
    }
    return { handled: true };
  }
  if (cmd === '/privacy' || cmd === '/zdr') {
    clearInput();
    openSettings('privacy');
    return { handled: true };
  }
  if (cmd === '/import' || cmd === '/migrate') {
    clearInput();
    openSettings('import');
    return { handled: true };
  }
  if (cmd === '/overwatch' || cmd === '/sweep') {
    clearInput();
    if (cmd === '/sweep' || /^sweep|now|run/i.test(arg)) {
      await runOverwatchSweepAction({ openSettingsAfter: true });
    } else {
      openSettings('overwatch');
    }
    return { handled: true };
  }
  if (cmd === '/advise' || cmd === '/advisor') {
    clearInput();
    if (/^now|run|analyze/i.test(arg)) {
      await runAdvisorAnalyzeAction({ openSettingsAfter: true });
    } else {
      openSettings('advisor');
    }
    return { handled: true };
  }
  if (cmd === '/schedules' || cmd === '/schedule' || cmd === '/cron' || cmd === '/crons') {
    clearInput();
    openSettings('schedules');
    return { handled: true };
  }
  if (cmd === '/northstar' || cmd === '/climb' || cmd === '/autoresearch') {
    clearInput();
    if (window.G0DNorthStar?.openLauncher) window.G0DNorthStar.openLauncher(arg);
    else openSettings('schedules');
    return { handled: true };
  }
  if (cmd === '/autopilot') {
    clearInput();
    if (!selectedId) {
      toast('Open or start a conversation first, then launch Autopilot (or right-click any conversation in the sidebar).');
      return { handled: true };
    }
    const hrsMatch = String(arg || '').trim().match(/^(\d+(?:\.\d+)?)\s*h(?:ours?)?$/i);
    const minMatch = String(arg || '').trim().match(/^(\d+)\s*m(?:in(?:utes?)?)?$/i);
    const presetMin = hrsMatch ? Math.round(Number(hrsMatch[1]) * 60) : minMatch ? Number(minMatch[1]) : null;
    openAutopilotDialog(selectedId, presetMin ? { durationMinutes: presetMin } : undefined);
    return { handled: true };
  }
  if (cmd === '/alerts' || cmd === '/notifications' || cmd === '/sounds') {
    clearInput();
    openSettings('notifications');
    return { handled: true };
  }
  if (cmd === '/mute') {
    clearInput();
    if (window.G0DAlerts) {
      const next = !window.G0DAlerts.get().muted;
      window.G0DAlerts.update({ muted: next });
      toast(next ? 'Sounds & notifications muted (Do Not Disturb).' : 'Sounds & notifications unmuted.');
    }
    return { handled: true };
  }
  if (cmd === '/help') {
    clearInput();
    toast('Commands: /plan, /build, /compact, /diff, /undo, /fork, /export, /remember, /memory, /skill, /model, /review, /test, /help');
    dismissDrawers();
    if (!$('#shortcuts-dialog')?.open) $('#shortcuts-dialog')?.showModal();
    return { handled: true };
  }
  if (cmd === '/ultra') {
    clearInput();
    await toggleUltra(task);
    return { handled: true };
  }
  if (cmd === '/settings') {
    clearInput();
    openSettings('general');
    return { handled: true };
  }
  if (cmd === '/fixtures') {
    clearInput();
    openCreate();
    return { handled: true };
  }
  if (cmd === '/forge') {
    const promptText = arg.trim();
    if (!promptText) {
      toast('Usage: /forge <your prompt> — synthesizes a task-specific Megaprompt into the composer.');
      return { handled: true };
    }
    toast('✦ Forging task-specific Megaprompt…');
    try {
      const forged = await api('/api/metacognition/forge', {
        method: 'POST',
        body: JSON.stringify({
          objective: promptText,
          providerId: task?.providerId || newConversationProviders()[0] || null,
          effort: task?.effort || draftEffort || 'medium',
          workspaceKind: task?.workspaceKind || (appMode === 'godcode' ? 'project' : 'conversation'),
        }),
      });
      const input = $('#composer-input');
      if (input && forged?.compiledBrief) {
        input.value = `${promptText}\n\n${forged.compiledBrief}`;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
      }
      toast(`✦ Forged ${forged?.domainLabel || 'task'} Megaprompt (${forged?.tier === 'forged' ? `${forged.durationMs}ms` : '0ms smart'}) — review & press Enter.`);
    } catch (error) {
      toast(error.message || 'Could not forge Megaprompt.');
    }
    return { handled: true };
  }
  if (cmd === '/visualize' || cmd === '/viz') {
    clearInput();
    const refinement = (arg || '').trim();
    window.G0DVisualizer?.open(selectedId, { autoGenerate: true, instruction: refinement });
    return { handled: true };
  }
  if (cmd === '/browser') {
    clearInput();
    const sub = (arg || '').trim().toLowerCase();
    if (sub === 'window' || sub === 'visible' || sub === 'popout') {
      window.G0DBrowserLive?.open();
      window.G0DBrowserLive?.setWindowMode(true, { persist: false });
    } else if (sub === 'headless' || sub === 'mirror') {
      window.G0DBrowserLive?.open();
      window.G0DBrowserLive?.setWindowMode(false, { persist: false });
    } else if (sub === 'close' || sub === 'stop') {
      window.G0DBrowserLive?.stopSession();
    } else {
      window.G0DBrowserLive?.toggle();
    }
    return { handled: true };
  }
  if (cmd === '/conclave' || cmd === '/swarm') {
    const sub = arg.trim();
    if (!sub) {
      clearInput();
      window.G0DConclave?.toggle();
      return { handled: true };
    }
    if (/^(demo|preview)$/i.test(sub)) { clearInput(); window.G0DConclave?.open({ demo: true }); return { handled: true }; }
    if (/^(cards|timeline|stage|roster)$/i.test(sub)) { clearInput(); window.G0DConclave?.open({ lens: sub.toLowerCase() }); return { handled: true }; }
    if (/^(builder|forge)$/i.test(sub)) { clearInput(); window.G0DConclave?.open({ lens: 'roster' }); window.G0DConclave?.openBuilder(null); return { handled: true }; }
    // Direct 1-command launch: `/conclave <any long-form mission>` auto-picks specialists and runs native multi-round Conclave 2.0!
    clearInput();
    window.G0DConclave?.open({ lens: 'stage' });
    const rec = window.G0DConclave?.recommendTeam ? window.G0DConclave.recommendTeam(sub) : { agents: ['explore', 'analyst', 'strategist'], mode: 'parallel' };
    if (typeof window.launchNativeConclave === 'function') {
      void window.launchNativeConclave({ mission: sub, agents: rec.agents, mode: rec.mode });
      return { handled: true };
    }
    const built = window.G0DConclave?.buildMissionPrompt ? window.G0DConclave.buildMissionPrompt(sub) : sub;
    return { handled: false, overrideMessage: built };
  }
  if (cmd === '/save-skill') {
    if (!task) { composerErrors.set(key, 'Select a task before running /save-skill.'); renderComposer(); return { handled: true }; }
    clearInput();
    await saveTaskAsSkillAction(task, arg.trim());
    return { handled: true };
  }
  if (cmd === '/northstar') {
    clearInput();
    if (window.G0DNorthStar?.openLauncher) {
      window.G0DNorthStar.openLauncher(arg.trim());
    } else if (typeof openSettings === 'function') {
      openSettings('schedules');
    }
    return { handled: true };
  }
  if (cmd === '/benchmark') {
    clearInput();
    openBenchmark();
    return { handled: true };
  }
  if (cmd === '/clear' || cmd === '/new') {
    clearInput();
    newConversation();
    return { handled: true };
  }
  const matchedSkill = (state.skills || []).find(s => (s.command || `/${s.name}`).toLowerCase() === cmd || `/${s.name}`.toLowerCase() === cmd);
  if (matchedSkill && matchedSkill.body) {
    let expanded = matchedSkill.body;
    if (expanded.includes('$ARGUMENTS')) {
      expanded = expanded.replaceAll('$ARGUMENTS', arg);
    } else if (arg) {
      expanded = `${expanded}\n\n${arg}`;
    }
    return { handled: false, overrideMessage: expanded.trim() };
  }
  if (/^\/[a-z][a-z0-9_-]*$/i.test(cmd) && !arg && trimmed.split(/\s+/).length === 1) {
    clearInput();
    composerErrors.set(key, `Unknown command "${cmd}". Type /help or press / to see available commands.`);
    toast(`Unknown command ${cmd} — type /help for commands.`);
    renderComposer();
    return { handled: true };
  }
  return { handled: false };
}

function closeAllRightDocks({ except = null } = {}) {
  if (except !== 'artifact') closeArtifactDock({ recordDismiss: false });
  if (except !== 'code') window.closeChatCode?.();
  if (except !== 'conclave' && window.G0DConclave?.isOpen?.()) window.G0DConclave.close();
  if (except !== 'browser' && window.G0DBrowserLive?.isOpen?.()) window.G0DBrowserLive.close();
  if (except !== 'visualizer' && window.G0DVisualizer?.isOpen?.()) window.G0DVisualizer.close();
  if (except !== 'inspector' && document.body.classList.contains('inspector-open')) {
    document.body.classList.remove('inspector-open');
    syncPanels();
  }
  if (except && window.innerWidth <= 1220 && !document.body.classList.contains('sidebar-collapsed')) {
    setSidebar(false);
  }
}
window.closeAllRightDocks = closeAllRightDocks;
window.launchNativeConclave = async function launchNativeConclave({ mission, agents, mode = 'parallel', formationName = null } = {}) {
  const cleanMission = String(mission || '').trim();
  if (!cleanMission) return false;
  if ($('#connection') && !$('#connection').classList.contains('online')) {
    toast('Server is offline — reconnect before launching a Conclave.');
    return false;
  }
  const avail = typeof newConversationProviders === 'function' ? newConversationProviders() : [];
  if (!selectedId && !avail.length) {
    toast('Connect at least one AI provider in Settings → Models before launching a Conclave.');
    return false;
  }
  const activeTask = selectedId && selectedData?.task?.id === selectedId ? selectedData.task : null;
  if (activeTask && (ACTIVE.has(activeTask.status) || activeTask.status === 'cancelled' || activeTask.draining || isCrewBusy(activeTask))) {
    toast('Current task is busy or unavailable — start a new chat or wait a moment.');
    return false;
  }
  try {
    const res = await api('/api/conclave/run', {
      method: 'POST',
      body: JSON.stringify({
        ...(selectedId ? { taskId: selectedId } : { providerIds: avail }),
        mission: cleanMission,
        agents: Array.isArray(agents) && agents.length ? agents : ['explore', 'analyst', 'strategist'],
        mode,
        ...(formationName ? { formationName } : {}),
      }),
    });
    if (res?.task?.id) {
      if (res.task.id !== selectedId) {
        state.tasks = [res.task, ...(state.tasks || []).filter(t => t.id !== res.task.id)];
        await selectTask(res.task.id);
      } else {
        await refresh();
      }
      window.G0DConclave?.open?.({ lens: 'stage' });
      window.G0DConclave?.syncTask?.(res.task);
    }
    return true;
  } catch (err) {
    toast(err?.message || 'Could not launch Conclave.');
    return false;
  }
};
window.launchBlindRace = async function launchBlindRace(mission) {
  const cleanMission = String(mission || '').trim();
  if (!cleanMission) return false;
  if ($('#connection') && !$('#connection').classList.contains('online')) {
    toast('Server is offline — reconnect before launching a Blind Race.');
    return false;
  }
  const avail = typeof newConversationProviders === 'function' ? newConversationProviders() : [];
  if (!avail.length) {
    toast('Connect at least one AI provider in Settings → Models before launching a Blind Race.');
    return false;
  }
  try {
    const routerRes = await api('/api/router', {
      method: 'PATCH',
      body: JSON.stringify({ mode: 'auto_arena' }),
    });
    if (routerRes?.settings) state.router = routerRes.settings;
    else state.router = { ...(state.router || {}), mode: 'auto_arena' };
    renderComposer();
    const preferences = RecoveryUI.preferences();
    const { task } = await api('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({
        objective: cleanMission,
        providerIds: avail,
        generation: generationDefaults(),
        persona: preferences.persona || 'plinian',
        effort: draftEffort,
        policy: RecoveryUI.policy(null),
        planMode: false,
      }),
    });
    if (task?.id) {
      state.tasks = [task, ...(state.tasks || []).filter(t => t.id !== task.id)];
      await selectTask(task.id);
      window.G0DConclave?.open?.({ lens: 'stage' });
      window.G0DConclave?.syncTask?.(task);
      await api(`/api/tasks/${encodeURIComponent(task.id)}/run`, { method: 'POST', body: '{}' });
      await refresh();
    }
    return true;
  } catch (err) {
    toast(err?.message || 'Could not launch Blind Conclave Race.');
    return false;
  }
};
window.submitConclaveMission = function submitConclaveMission(promptText) {
  const input = $('#composer-input');
  const form = $('#composer-form');
  const sendBtn = $('#composer-send');
  if (!input || !promptText) return false;
  if ($('#connection') && !$('#connection').classList.contains('online')) {
    toast('Server is offline — reconnect before launching a Conclave.');
    return false;
  }
  const key = selectedId || 'welcome';
  if (!selectedId) {
    const avail = typeof newConversationProviders === 'function' ? newConversationProviders() : [];
    if (!avail.length) {
      toast('Connect at least one AI provider in Settings → Models before launching a Conclave.');
      return false;
    }
  } else {
    const task = selectedData?.task;
    if (!task || task.id !== selectedId || task.status === 'cancelled' || task.draining || task.sourceBusy || sourceActionBusy || isCrewBusy(task) || messageBusyTasks.has(key) || actionBusy) {
      toast('Current task is busy or unavailable — start a new chat or wait a moment.');
      return false;
    }
  }
  const prevValue = input.value;
  input.value = String(promptText);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  if (sendBtn?.disabled) {
    input.value = prevValue;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    toast('Composer is currently unavailable to send — check your connected model or task state.');
    return false;
  }
  if (form?.requestSubmit) {
    form.requestSubmit();
    return true;
  }
  input.focus();
  return false;
};

function closeAllPopovers(exceptId = null) {
  if (exceptId !== 'theme-popover') {
    $('#theme-popover')?.classList.add('hidden');
    $('#theme-toggle')?.setAttribute('aria-expanded', 'false');
  }
  if (exceptId !== 'overseer-popover') {
    $('#overseer-popover')?.classList.add('hidden');
    $('#overseer-toggle')?.setAttribute('aria-expanded', 'false');
  }
  if (exceptId !== 'ultra-popover') {
    $('#ultra-popover')?.classList.add('hidden');
    $('#composer-race')?.setAttribute('aria-expanded', 'false');
  }
  if (exceptId !== 'effort-popover') {
    $('#effort-popover')?.classList.add('hidden');
    $('#composer-effort')?.setAttribute('aria-expanded', 'false');
  }
  if (exceptId !== 'project-popover') {
    $('#project-popover')?.classList.add('hidden');
    $('#composer-project')?.setAttribute('aria-expanded', 'false');
  }
  if (exceptId !== 'composer-options') {
    setComposerOptionsOpen(false);
  }
}
window.closeAllPopovers = closeAllPopovers;

function dismissDrawers() {
  let changed = false;
  if (document.body.classList.contains('sidebar-open')) {
    document.body.classList.remove('sidebar-open');
    changed = true;
  }
  if (narrowLayout.matches && document.body.classList.contains('inspector-open')) {
    document.body.classList.remove('inspector-open');
    changed = true;
  }
  closeAllPopovers();
  if (changed) syncPanels();
}

function syncPanels() {
  const previousFocus = document.activeElement;
  if (!narrowLayout.matches && document.body.classList.contains('sidebar-open')) {
    document.body.classList.remove('sidebar-open');
  }
  const sidebarOpen = narrowLayout.matches ? document.body.classList.contains('sidebar-open') : !document.body.classList.contains('sidebar-collapsed');
  const inspectorOpen = document.body.classList.contains('inspector-open');
  $('#sidebar-toggle')?.setAttribute('aria-expanded', String(sidebarOpen));
  $('#inspector-toggle')?.setAttribute('aria-expanded', String(inspectorOpen));
  const sidebar = $('#sidebar'), inspector = $('#inspector');
  if (sidebar) { sidebar.inert = !sidebarOpen; sidebar.setAttribute('aria-hidden', String(!sidebarOpen)); }
  if (inspector) { inspector.inert = !inspectorOpen; inspector.setAttribute('aria-hidden', String(!inspectorOpen)); }
  const modalDrawer = narrowLayout.matches && (sidebarOpen || inspectorOpen);
  $('.app-header').inert = modalDrawer;
  $('#main-content').inert = modalDrawer;
  for (const [panel, open] of [[sidebar, sidebarOpen], [inspector, inspectorOpen]]) {
    if (narrowLayout.matches && open) { panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); }
    else { panel.removeAttribute('role'); panel.removeAttribute('aria-modal'); }
  }
  $('#sidebar-backdrop').setAttribute('aria-label', inspectorOpen ? 'Close task details' : 'Close sidebar');
  setVisible('#sidebar-backdrop', modalDrawer);
  if (!$('dialog[open]')) {
    const drawer = modalDrawer ? (inspectorOpen ? inspector : sidebar) : null;
    if (drawer && !drawer.contains(previousFocus)) (inspectorOpen ? $('#inspector-close') : $('#new-thread'))?.focus();
    else if (!sidebarOpen && sidebar.contains(previousFocus)) $('#sidebar-toggle')?.focus();
    else if (!inspectorOpen && inspector.contains(previousFocus)) $('#inspector-toggle')?.focus();
  }
}

function setSidebar(open) {
  if (narrowLayout.matches) {
    document.body.classList.toggle('sidebar-open', open);
    if (open) document.body.classList.remove('inspector-open');
  } else document.body.classList.toggle('sidebar-collapsed', !open);
  syncPanels();
  if (narrowLayout.matches) (open ? $('#new-thread') : $('#sidebar-toggle'))?.focus();
}

function setInspector(open, focus = false) {
  if (open) {
    closeAllRightDocks({ except: 'inspector' });
  }
  document.body.classList.toggle('inspector-open', open);
  if (open && narrowLayout.matches) document.body.classList.remove('sidebar-open');
  syncPanels();
  if (focus || narrowLayout.matches) (open ? $('#inspector-close') : $('#inspector-toggle'))?.focus();
}

const dirtyTabs = { activity: false, changes: false, files: false };

function flushDirtyTab(name) {
  if (!selectedData?.task || !dirtyTabs[name]) return;
  dirtyTabs[name] = false;
  if (name === 'activity') renderActivity(selectedData.events || [], selectedData.eventCount ?? (selectedData.events || []).length);
  else if (name === 'changes') renderChanges(selectedData.diff || []);
  else if (name === 'files') renderFiles(selectedData.files || []);
}

function chooseTab(name) {
  if (!['timeline', 'changes', 'files', 'commands', 'activity'].includes(name)) return;
  const scroller = $('#task-content');
  const scopeKey = selectedId || 'welcome';
  const changed = currentTab !== name;
  if (changed && scroller) {
    tabScrollPositions.set(`${scopeKey}:${currentTab}`, scroller.scrollTop);
  }
  currentTab = name;
  document.body.dataset.workspaceTab = name;
  $$('.workspace-tab').forEach((element) => { const active = element.dataset.tab === name; element.classList.toggle('active', active); element.setAttribute('aria-selected', String(active)); element.tabIndex = active ? 0 : -1; });
  ['timeline', 'changes', 'files', 'commands', 'activity'].forEach((tab) => setVisible(`#panel-${tab}`, tab === name));
  flushDirtyTab(name);
  scroller?.setAttribute('aria-label', `${name === 'timeline' ? 'Conversation' : humanize(name)} content`);
  if (changed && scroller) {
    const saved = tabScrollPositions.get(`${scopeKey}:${name}`);
    scroller.scrollTop = typeof saved === 'number' ? saved : 0;
  }
  updateLatestButton();
}

function newConversation({ keepPendingProject = false } = {}) {
  window.G0DLoops?.close?.({ silent: true });
  window.closeChatCode?.();
  if (document.body.classList.contains('inspector-open')) setInspector(false);
  lastDetectedArtifact = null;
  closeArtifactDock({ recordDismiss: false });
  composerAutocompleteState.hide?.();
  if (!keepPendingProject && pendingProject) {
    pendingProject = null;
    pendingProjectPreview = null;
    pendingProjectPreviewSeq += 1;
    try { localStorage.removeItem(PENDING_PROJECT_KEY); } catch {}
  }
  if (selectedId) captureComposerDraft();
  saveComposerDraft('welcome', '');
  const composerEl = $('#composer-input');
  if (composerEl) { composerEl.value = ''; resizeComposer(); }
  if (typeof clearComposerAttachments === 'function') clearComposerAttachments();
  disconnectStream();
  welcomeRequested = true;
  selectedId = null;
  selectedData = null;
  selectionVersion += 1;
  detailSignature = '';
  routeDirty = false;
  commitFormOpen = false;
  splitPaneFile = null;
  diffCommentTarget = null;
  fileJumpTarget = null;
  try { localStorage.setItem('g0dc0d3.selectedTask', 'welcome'); } catch { /* Optional preference. */ }
  chooseTab('timeline');
  renderTasks(true);
  renderEmpty();
  window.G0DConclave?.syncTask(null);
  window.G0DBrowserLive?.syncTask?.(null);
  window.G0DVisualizer?.onTaskChanged?.(null);
  loadSkills(null);
  if (narrowLayout.matches) setSidebar(false);
  $('#composer-input')?.focus();
}

function composeOutgoingMessage(message) {
  if (!composerFileAttachments.length) return message;
  const maxTotal = 99500;
  const baseLen = message ? message.length + 2 : 0;
  let budget = Math.max(0, maxTotal - baseLen);
  const blocks = [];
  for (const f of composerFileAttachments) {
    const safeName = String(f.name || 'file').replace(/["<>]/g, '');
    const safeMeta = f.meta ? String(f.meta).replace(/["<>]/g, '') : '';
    const header = `<attached_file name="${safeName}"${safeMeta ? ` info="${safeMeta}"` : ''}>\n`;
    const footer = '\n</attached_file>';
    const sep = blocks.length ? 2 : 0;
    const overhead = sep + header.length + footer.length;
    if (budget <= overhead) break;
    const avail = budget - overhead;
    const truncTag = '\n[…truncated to fit message budget…]';
    let body;
    if (f.content.length <= avail) {
      body = f.content;
    } else if (avail > truncTag.length) {
      body = f.content.slice(0, avail - truncTag.length) + truncTag;
    } else {
      body = f.content.slice(0, avail);
    }
    blocks.push(`${header}${body}${footer}`);
    budget = Math.max(0, budget - overhead - body.length);
  }
  if (!blocks.length) return message;
  const joined = blocks.join('\n\n');
  return message ? `${message}\n\n${joined}` : joined;
}

async function submitMessage(event) {
  event.preventDefault();
  setComposerOptionsOpen(false);
  if ($('#composer-send')?.dataset.composerStop === '1' && !$('#composer-input').value.trim()) {
    await taskAction('pause');
    return;
  }
  captureComposerDraft();
  const key = selectedId || 'welcome', raw = $('#composer-input').value;
  if (messageBusyTasks.has(key)) return;
  let message = raw.trim();
  if ((!message && !composerFileAttachments.length && !composerAttachments.length) || $('#composer-send').disabled) return;
  // Lock synchronously before any async slash/expansion await so rapid double-clicks/double-Enter cannot spawn duplicate chats!
  messageBusyTasks.add(key);
  let handoffBusy = false;
  try {
    if (!message && (composerFileAttachments.length || composerAttachments.length)) message = 'Please analyze the attached file(s).';
    const editCommand = /^(?:please\s+)?(?:revise|edit|update|change)\s+(![A-Z][A-Z0-9_-]*\+?)(?:\s+to\s+|\s*:\s*|\s+)([\s\S]+)$/i.exec(message);
    const command = editCommand && promptLibrary.find(item=>item.tag===editCommand[1].toUpperCase());
    if (command) {
      saveComposerDraft(key,''); $('#composer-input').value=''; resizeComposer(); renderComposer();
      await openSettings('prompts');
      editPrompt(promptLibrary.find(item=>item.tag===command.tag) || command);
      $('#prompt-revision').open=true;
      $('#prompt-request').value=editCommand[2];
      $('#prompt-propose').click();
      return;
    }
    const slashResult = await executeSlashCommand(raw);
    if (slashResult.handled) return;
    if (slashResult.overrideMessage) message = slashResult.overrideMessage;
    try { message = expandPromptCommand(message,selectedId ? 12000 : 30000); }
    catch (error) { composerErrors.set(key,error.message); renderComposer(); return; }
    message = composeOutgoingMessage(message);
    if (!selectedId) { handoffBusy = true; await startConversation(raw,message); return; }
    const taskId = selectedId, version = selectionVersion;
    const task = selectedData?.task;
    if (task?.id !== taskId || task.draining || isCrewBusy(task) || task.status === 'cancelled') return;
    handoffBusy = true;
  } finally {
    if (!handoffBusy) messageBusyTasks.delete(key);
  }
  const taskId = selectedId, version = selectionVersion;
  const task = selectedData?.task;
  const nextAttachments = composerAttachments.length ? composerAttachments.slice(0, 4) : null;
  const deliveryMode = $('#composer-delivery')?.value || 'queue';
  const sameAttachments = (a, b) => {
    const la = a || [], lb = b || [];
    return la.length === lb.length && la.every((item, idx) => item.name === lb[idx].name && item.dataUrl === lb[idx].dataUrl);
  };
  let submission = messageSubmissions.get(key);
  if (!submission || submission.message !== message || submission.mode !== deliveryMode || !sameAttachments(submission.attachments, nextAttachments)) {
    submission = { message, messageId: crypto.randomUUID(), mode: deliveryMode, ...(nextAttachments ? { attachments: nextAttachments } : {}) };
    messageSubmissions.set(key, submission);
  }
  composerErrors.delete(key);
  // Optimistically clear composer input & draft immediately on submit so sent text never lingers or leaks
  saveComposerDraft(key, '');
  if (composerScope === key) {
    const inp = $('#composer-input');
    if (inp) { inp.value = ''; resizeComposer(); }
  }
  renderControls(task);
  renderComposer();
  try {
    const callsUsed = Number(task.calls || 0);
    const maxCallsNow = Number(task.policy?.maxCalls || 0);
    const needsTopUp = !ACTIVE.has(task.status) && maxCallsNow < 10000 && (
      callsUsed >= maxCallsNow
      || (maxCallsNow - callsUsed) < 300
    );
    if (needsTopUp) {
      const nextMaxCalls = Math.min(10000, Math.max(maxCallsNow, callsUsed + 300));
      await api(`/api/tasks/${encodeURIComponent(taskId)}/policy`, { method: 'PATCH', body: JSON.stringify({ maxCalls: nextMaxCalls }) });
    }
    const buildIntent = task.workspaceKind === 'conversation' && /^(?:\/build(?:\s|$)|let[’']?s build this\b(?:[.!?…\s]*$|[:,—]\s*))/i.test(message);
    const destination = buildIntent ? `/api/conversations/${encodeURIComponent(taskId)}/build-intent` : `/api/tasks/${encodeURIComponent(taskId)}/message`;
    const response = await api(destination, { method: 'POST', body: JSON.stringify(submission) });
    messageSubmissions.delete(key);
    if (response?.parallel) toast('Parallel sidecar started — running alongside main agent.');
    if (composerScope === key) clearComposerAttachments();
    if (selectedId === taskId && version === selectionVersion && response.task && selectedData) {
      chooseTab('timeline');
      renderSelected({ ...selectedData, task: response.task }, true, { scrollToBottom: true });
      if (buildIntent) window.openChatCode(response.task, true);
    }
    await refresh();
  } catch (error) {
    composerErrors.set(key, error.message);
    if (composerScope === key) {
      const inp = $('#composer-input');
      if (inp && !inp.value) { inp.value = raw; saveComposerDraft(key, raw); resizeComposer(); }
    }
  } finally {
    messageBusyTasks.delete(key);
    if (selectedData?.task?.id === taskId) renderControls(selectedData.task);
    renderComposer();
  }
}

async function startConversation(raw, message = raw.trim()) {
  const providerIds = newConversationProviders();
  if (!providerIds.length) {
    composerErrors.set('welcome', 'Connect a model to send your message.');
    renderComposer();
    return;
  }
  const version = selectionVersion;
  messageBusyTasks.add('welcome');
  composerErrors.delete('welcome');
  saveComposerDraft('welcome', '');
  if (composerScope === 'welcome') {
    const inp = $('#composer-input');
    if (inp) { inp.value = ''; resizeComposer(); }
  }
  renderComposer();
  let createdId;
  try {
    let preferences = {};
    try { preferences = JSON.parse(localStorage.getItem('g0dc0d3.defaults') || '{}'); } catch {}
    const attached = pendingProject?.path ? pendingProject : null;
    if (attached && attached.mode === 'copy') {
      let preview = pendingProjectPreview && pendingProjectPreview.sourceInput === attached.path && pendingProjectPreview.snapshotHash
        ? pendingProjectPreview
        : null;
      if (!preview) {
        const res = await api('/api/workspaces/preview', { method: 'POST', body: JSON.stringify({ sourcePath: attached.path }) });
        preview = { ...res, sourceInput: attached.path };
        pendingProjectPreview = preview;
      }
      const { task } = await api('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          sourcePath: preview.sourcePath,
          previewHash: preview.snapshotHash,
          objective: message,
          providerIds,
          persona: preferences.persona || 'plinian',
          effort: draftEffort,
          planMode: draftPlanMode,
          policy: RecoveryUI.policy(null),
          execution: { enabled: Boolean(state.executionAvailable), network: false, timeoutMs: 30000 },
          checks: [],
          ...(composerAttachments.length ? { attachments: composerAttachments.slice(0, 4) } : {}),
        }),
      });
      createdId = task.id;
      recordRecentProject(attached.path, 'copy');
      pendingProject = null;
      pendingProjectPreview = null;
      pendingProjectPreviewSeq += 1;
      try { localStorage.removeItem(PENDING_PROJECT_KEY); } catch {}
      if (composerScope === 'welcome') clearComposerAttachments();
      if (composerDrafts.get('welcome') === raw) saveComposerDraft('welcome', '');
      if (composerScope === 'welcome' && $('#composer-input').value === raw) { $('#composer-input').value = ''; resizeComposer(); }
      state.tasks.unshift(task);
      if (!selectedId && version === selectionVersion) await selectTask(task.id);
      toast(`Started in ${attached.name} (isolated copy).`);
      await refresh();
      return;
    }
    const { task } = await api('/api/conversations', { method: 'POST', body: JSON.stringify({ objective: message, providerIds, generation: generationDefaults(), answerRace:preferences.answerRace || null, ultraplinian: Boolean(preferences.answerRace), persona: preferences.persona || 'plinian', effort: draftEffort, policy: RecoveryUI.policy(null), planMode: Boolean(attached) ? draftPlanMode : false, ...(composerAttachments.length ? { attachments: composerAttachments.slice(0, 4) } : {}) }) });
    createdId = task.id;
    if (attached && attached.mode === 'worktree') {
      try {
        await api(`/api/conversations/${encodeURIComponent(task.id)}/repository`, { method: 'POST', body: JSON.stringify({ repository: attached.path }) });
        recordRecentProject(attached.path, 'worktree');
      } catch (wtErr) {
        toast(`Chat started — worktree note: ${wtErr.message}`);
      }
      pendingProject = null;
      pendingProjectPreview = null;
      pendingProjectPreviewSeq += 1;
      try { localStorage.removeItem(PENDING_PROJECT_KEY); } catch {}
    }
    if (composerScope === 'welcome') clearComposerAttachments();
    if (composerDrafts.get('welcome') === raw) saveComposerDraft('welcome', '');
    if (composerScope === 'welcome' && $('#composer-input').value === raw) { $('#composer-input').value = ''; resizeComposer(); }
    state.tasks.unshift(task);
    if (!selectedId && version === selectionVersion) await selectTask(task.id);
    const runRes = await api(`/api/tasks/${encodeURIComponent(task.id)}/run`, { method: 'POST', body: '{}' });
    if (runRes?.task && selectedId === task.id && selectedData?.task?.id === task.id) {
      selectedData = { ...selectedData, task: runRes.task };
      renderControls(runRes.task);
      renderComposer();
      manageStream(runRes.task);
    }
    await refresh();
  } catch (error) {
    composerErrors.set(createdId || 'welcome', error.message);
    if (!createdId && composerScope === 'welcome') {
      const inp = $('#composer-input');
      if (inp && !inp.value) { inp.value = raw; saveComposerDraft('welcome', raw); resizeComposer(); }
    }
  } finally {
    messageBusyTasks.delete('welcome');
    renderComposer();
  }
}

function openModels() {
  if (!selectedId && !liveProviders().length) {
    return openSettings('models', { subtab: 'connections' });
  }
  return openModelPicker(selectedId, $('#composer-model'));
}
async function loadVeniceCatalog(force = false) {
  try {
    veniceCatalog = await api('/api/providers/venice-models' + (force ? '?refresh=1' : ''));
  } catch (error) { veniceCatalog = {...veniceCatalog, warning:error.message}; }
  renderVeniceCatalog();
  if ($('#settings-dialog')?.open) renderModelSettings();
  renderComposer();
}
function renderVeniceCatalog() {
  const task = typeof settingsTask === 'function' ? settingsTask() : (settingsTaskId ? selectedData?.task : null);
  renderRaceOptions(task);
  const saved = task ? taskProviders(task) : newConversationProviders();
  const primary = task?.providerId || saved[0];
  const backup = $('#venice-backup');
  $('#venice-browser').hidden = !veniceCatalog.connected || (task && task.workspaceKind !== 'conversation');
  const backups = veniceCatalog.models.filter(m => m.id !== primary);
  const key = JSON.stringify(backups.map(m => [m.id,m.label]));
  if (settingsListContents.get(backup) !== key) {
    backup.replaceChildren(new Option('None',''), ...backups.map(m => new Option(m.label || m.model,m.id)));
    settingsListContents.set(backup,key);
  }
  backup.value = backups.some(m => m.id === saved[1]) ? saved[1] : '';
  backup.disabled = routeBusy || !catalogId(primary) || Boolean(modelSelectionLock(task));
  setText('#venice-count', [veniceCatalog.models.length + ' models available', veniceCatalog.warning].filter(Boolean).join(' · '));
}
async function loadOpenRouterCatalog(force = false) {
  if (force) {
    openrouterRefreshBusy = true;
    renderOpenRouterCatalog();
  }
  try {
    openrouterCatalog = await api('/api/providers/openrouter-models' + (force ? '?refresh=1' : ''));
  } catch (error) { openrouterCatalog = { ...openrouterCatalog, warning: error.message }; }
  finally {
    if (force) openrouterRefreshBusy = false;
  }
  renderOpenRouterCatalog();
  if ($('#model-picker')?.open) renderModelPicker();
  if ($('#settings-dialog')?.open) renderModelSettings();
}
function formatOpenRouterPrice(pricing) {
  if (!pricing || !Number.isFinite(pricing.inputPer1M) || !Number.isFinite(pricing.outputPer1M)) return '';
  if (pricing.inputPer1M === 0 && pricing.outputPer1M === 0) return 'Free';
  const fmt = v => v < 0.01 ? v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '') : v < 1 ? v.toFixed(2).replace(/0+$/, '').replace(/\.$/, '') : v.toFixed(2).replace(/\.00$/, '');
  return `$${fmt(pricing.inputPer1M)} / $${fmt(pricing.outputPer1M)}`;
}
function formatOpenRouterContext(ctx) {
  if (!Number.isFinite(ctx) || ctx <= 0) return '';
  return ctx >= 1000000 ? `${(ctx / 1000000).toFixed(ctx % 1000000 === 0 ? 0 : 1)}M` : `${Math.round(ctx / 1000)}k`;
}
function renderOpenRouterCatalog() {
  const section = $('#openrouter-browser');
  if (!section) return;
  section.hidden = !openrouterCatalog.connected;
  if (!openrouterCatalog.connected) return;
  const refreshBtn = $('#openrouter-refresh');
  if (refreshBtn) {
    refreshBtn.disabled = openrouterRefreshBusy;
    refreshBtn.textContent = openrouterRefreshBusy ? 'Refreshing…' : 'Refresh catalog';
  }
  const registeredSet = new Set(
    state.providers
      .filter(p => p.id?.startsWith('openrouter:') && p.available !== false)
      .map(p => p.model)
      .filter(Boolean)
  );
  const models = Array.isArray(openrouterCatalog.models) ? openrouterCatalog.models : [];
  const addedCount = registeredSet.size || (openrouterCatalog.registered?.length || 0);
  setText('#openrouter-count', [
    `${models.length} models available on OpenRouter`,
    `${addedCount} added`,
    openrouterCatalog.warning
  ].filter(Boolean).join(' · '));
  const query = openrouterFilter.trim().toLowerCase();
  const filtered = query
    ? models.filter(m => `${m.name || ''} ${m.model || ''} ${m.id || ''}`.toLowerCase().includes(query))
    : models.slice().sort((a, b) => {
        const aReg = registeredSet.has(a.model) ? 0 : 1;
        const bReg = registeredSet.has(b.model) ? 0 : 1;
        if (aReg !== bReg) return aReg - bReg;
        const aIq = Number(a.meta?.intelligence ?? 0);
        const bIq = Number(b.meta?.intelligence ?? 0);
        if (bIq !== aIq) return bIq - aIq;
        return (a.name || a.model).localeCompare(b.name || b.model);
      });
  const limit = 60;
  const visible = filtered.slice(0, limit);
  const listEl = $('#openrouter-list');
  if (!listEl) return;
  if (!visible.length) {
    listEl.innerHTML = `<p class="field-help">${query ? 'No matching OpenRouter models. You can still paste any slug in “Add any model ID” above.' : 'No OpenRouter models loaded yet. Click Refresh catalog.'}</p>`;
    return;
  }
  const rows = visible.map(m => {
    const isAdded = registeredSet.has(m.model);
    const busy = openrouterBusyModel === m.model;
    const price = formatOpenRouterPrice(m.pricing);
    const ctx = formatOpenRouterContext(m.contextWindow);
    const metaParts = [m.model, ctx ? `${ctx} ctx` : '', price].filter(Boolean).join(' · ');
    const actions = isAdded
      ? `<button type="button" class="button button-secondary openrouter-row-btn" data-or-use="${escapeHTML(m.id)}" ${busy || routeBusy ? 'disabled' : ''}>Use</button>${addedCount > 1 ? `<button type="button" class="button button-quiet openrouter-row-btn" data-or-remove="${escapeHTML(m.model)}" ${busy ? 'disabled' : ''}>Remove</button>` : ''}`
      : `<button type="button" class="button button-secondary openrouter-row-btn" data-or-add="${escapeHTML(m.model)}" ${busy ? 'disabled' : ''}>${busy ? 'Adding…' : '+ Add'}</button>`;
    return `<div class="openrouter-row ${isAdded ? 'is-added' : ''}"><div class="openrouter-row-info"><strong>${modelBrandSvg(m, 14)}<span>${escapeHTML(m.name || m.model)}</span></strong><small>${escapeHTML(metaParts)}</small></div><div class="openrouter-row-actions">${actions}</div></div>`;
  }).join('');
  const tail = filtered.length > limit ? `<p class="field-help openrouter-list-more">Showing ${limit} of ${filtered.length} matching models — type to narrow the list.</p>` : '';
  listEl.innerHTML = rows + tail;
}

