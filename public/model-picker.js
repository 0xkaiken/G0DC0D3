/* G0DC0D3 Autocomplete, Unified Model Picker, Live Visualizer & App Bootstrap (split from app.js) */
'use strict';


/* ── Tab completion / autocomplete (/commands & @file) ────── */
(function initTabComplete() {
  const popup = $('#autocomplete-popup');
  const input = $('#composer-input');
  if (!popup || !input) return;

  let acItems = [];
  let acIndex = -1;
  let acVisible = false;
  let acTokenRange = null;

  const SLASH_COMMANDS = [
    { cmd: '/godmode', hint: 'Switch to GODMODƎ sovereign local chat interface' },
    { cmd: '/godcode', hint: 'Switch to GODCODƎ autonomous coding & worktree workspace' },
    { cmd: '/system', hint: 'Inspect & edit all system prompts and tool schemas' },
    { cmd: '/prefill', hint: 'Open Prefills & Message Shaping (chat & reasoning prefills)' },
    { cmd: '/models', hint: 'Model connections' },
    { cmd: '/prompts', hint: 'Prompt library' },
    { cmd: '/rewind', hint: 'Edit or rewind this conversation' },
    { cmd: '/plan', hint: 'Switch to read-only Plan Mode' },
    { cmd: '/build', hint: 'Switch to Build Mode (allow edits)' },
    { cmd: '/effort', hint: 'Set thinking & planning effort (/effort fast | medium | high | max)' },
    { cmd: '/fast', hint: 'Switch to Fast / Instant mode (skip todo planning)' },
    { cmd: '/compact', hint: 'Compact context into fresh-eyes summary' },
    { cmd: '/diff', hint: 'View workspace changes' },
    { cmd: '/undo', hint: 'Rewind last git checkpoint (/undo [steps])' },
    { cmd: '/rename', hint: 'Rename the current conversation (/rename New Title)' },
    { cmd: '/fork', hint: 'Fork this conversation into a new task (/fork [title])' },
    { cmd: '/export', hint: 'Copy Markdown transcript to clipboard' },
    { cmd: '/import', hint: 'Migrate chat history from Claude Code, Codex, Antigravity, Gemini or exports' },
    { cmd: '/overwatch', hint: 'Configure Overseer Overwatch security sweeps (Off / Daily / Active)' },
    { cmd: '/sweep', hint: 'Run an immediate Overseer Overwatch security sweep' },
    { cmd: '/advise', hint: 'Overseer Advisor — review or generate prompt, /skill & framework upgrades' },
    { cmd: '/remember', hint: 'Save a note to persistent memory (/remember <note>)' },
    { cmd: '/memory', hint: 'Search or manage persistent memory (/memory [query])' },
    { cmd: '/skill', hint: 'Save reusable skill (/skill save <name> <instructions>)' },
    { cmd: '/save-skill', hint: 'Save current conversation as a reusable /skill' },
    { cmd: '/privacy', hint: 'Open Privacy & ZDR Shield (zero telemetry & egress controls)' },
    { cmd: '/loops', hint: 'Open Loops hub (Dreams, Schedules, North Star & Autopilot)' },
    { cmd: '/schedules', hint: 'Open Scheduled Jobs & Cron Automations (/cron)' },
    { cmd: '/northstar', hint: 'Launch a multi-hour North Star AutoResearch hill-climb (/climb)' },
    { cmd: '/autopilot', hint: 'Put this conversation on time-boxed or milestone Autopilot (1h–12h · Overseer Twin)' },
    { cmd: '/cron', hint: 'Manage recurring cron jobs & timers' },
    { cmd: '/alerts', hint: 'Configure optional sounds & desktop notifications' },
    { cmd: '/mute', hint: 'Toggle Do Not Disturb (mute / unmute sounds & alerts)' },
    { cmd: '/schemas', hint: 'Inspect & edit all JSON tool schemas' },
    { cmd: '/inject', hint: 'Open Prefills & Message Shaping lab' },
    { cmd: '/model', hint: 'Choose or switch model route' },
    { cmd: '/review', hint: 'Review current changes for bugs & tests' },
    { cmd: '/test', hint: 'Run targeted tests & checks' },
    { cmd: '/help', hint: 'Show available slash commands & shortcuts' },
    { cmd: '/ultra', hint: 'Toggle Ultra-Plinian mode' },
    { cmd: '/fixtures', hint: 'Browse test fixtures' },
    { cmd: '/theme', hint: 'Switch UI theme (/theme obsidian | minimal | nocturne | light | volcano | psychedelic | hacker | synthwave | ancient | celestial | mosaic)' },
    { cmd: '/settings', hint: 'Open settings' },
    { cmd: '/forge', hint: 'Forge a task-specific Megaprompt & rubric into the composer (/forge <prompt>)' },
    { cmd: '/visualize', hint: 'Open bespoke Live Sidecar Visualizer for what the agent is doing (/visualize [refinement])' },
    { cmd: '/browser', hint: 'Open Live Browser mirror (/browser window | headless | close)' },
    { cmd: '/conclave', hint: 'Open The Conclave or launch directly (/conclave <mission> | roster | demo | forge)' },
    { cmd: '/swarm', hint: 'Open The Conclave multi-agent swarm visualizer' },
    { cmd: '/benchmark', hint: 'Run offline harness diagnostics' },
    { cmd: '/clear', hint: 'Start a new conversation' },
  ];

  function formatFileBytes(bytes) {
    if (!Number.isFinite(bytes)) return '';
    return bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`;
  }

  function getCompletions(text, cursorPos) {
    acTokenRange = null;
    const beforeCursor = text.slice(0, cursorPos);
    const atMatch = beforeCursor.match(/(?:^|\s)(@([^\s]*))$/);
    if (atMatch) {
      const token = atMatch[1];
      const query = atMatch[2].toLowerCase();
      const files = Array.isArray(selectedData?.files) ? selectedData.files : [];
      if (files.length) {
        acTokenRange = { start: cursorPos - token.length, end: cursorPos };
        return files
          .filter(f => !query || f.path.toLowerCase().includes(query))
          .slice(0, 12)
          .map(f => ({ value: `@${f.path} `, label: f.path, hint: formatFileBytes(f.bytes), kind: '@' }));
      }
      return [];
    }
    const trimmed = text.trimStart();
    if (/^![A-Z0-9_+-]*$/i.test(trimmed)) return promptLibrary.filter(c=>c.tag.startsWith(trimmed.toUpperCase())).slice(0,12).map(c=>({value:c.tag+' ',label:c.tag,hint:c.prompt,kind:'!'}));
    if (trimmed.startsWith('/') && !trimmed.includes(' ')) {
      const query = trimmed.toLowerCase();
      const builtIns = SLASH_COMMANDS
        .filter(c => c.cmd.startsWith(query))
        .map(c => ({ value: c.cmd, label: c.cmd, hint: c.hint, kind: '/' }));
      const builtInSet = new Set(SLASH_COMMANDS.map(c => c.cmd));
      const dynamicSkills = (state.skills || [])
        .map(skill => {
          const cmd = (skill.command || `/${skill.name}`).toLowerCase();
          return {
            value: `${cmd} `,
            label: cmd,
            hint: `${skill.scope === 'project' ? 'project' : 'skill'}${skill.description ? ` · ${skill.description}` : ''}`,
            kind: 'skill',
            scope: skill.scope || 'global',
          };
        })
        .filter(s => !builtInSet.has(s.label) && (s.label.startsWith(query) || s.hint.toLowerCase().includes(query.slice(1))));
      return [...dynamicSkills, ...builtIns].slice(0, 30);
    }
    return [];
  }

  function renderPopup() {
    if (!acItems.length) { hidePopup(); return; }
    popup.innerHTML = acItems.map((item, i) => {
      const isFile = item.kind === '@';
      const isSkill = item.kind === 'skill';
      const kindPill = isFile
        ? '<span class="ac-kind ac-kind-file">FILE</span>'
        : isSkill
          ? `<span class="ac-kind ac-kind-skill">${item.scope === 'project' ? 'PROJ' : 'SKILL'}</span>`
          : '<span class="ac-kind ac-kind-cmd">CMD</span>';
      let labelHtml;
      if (isFile) {
        const slash = item.label.lastIndexOf('/');
        if (slash >= 0) {
          const dir = item.label.slice(0, slash + 1);
          const name = item.label.slice(slash + 1);
          labelHtml = `<span class="ac-dir">${escapeHTML(dir)}</span><span class="ac-name">${escapeHTML(name)}</span>`;
        } else {
          labelHtml = `<span class="ac-name">${escapeHTML(item.label)}</span>`;
        }
      } else {
        labelHtml = `<span class="ac-name">${escapeHTML(item.label)}</span>`;
      }
      return `<button type="button" class="autocomplete-item" role="option" data-ac-index="${i}" id="ac-option-${i}" tabindex="-1" aria-selected="${i === acIndex}">`
        + kindPill
        + `<span class="ac-label">${labelHtml}</span>`
        + `<span class="ac-hint">${escapeHTML(item.hint)}</span></button>`;
    }).join('');
    popup.classList.remove('hidden');
    popup.removeAttribute('aria-hidden');
    acVisible = true;
    composerAutocompleteState.visible = true;
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-activedescendant','ac-option-'+acIndex);
    popup.children[acIndex]?.scrollIntoView({block:'nearest'});
  }

  function hidePopup() {
    popup.classList.add('hidden');
    popup.setAttribute('aria-hidden', 'true');
    acVisible = false;
    composerAutocompleteState.visible = false;
    acIndex = -1;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
    acTokenRange = null;
  }

  let suppressNextInput = false;

  function acceptItem(index) {
    const item = acItems[index];
    if (!item) return;
    if (item.kind === '@' && acTokenRange) {
      const before = input.value.slice(0, acTokenRange.start);
      const after = input.value.slice(acTokenRange.end);
      input.value = before + item.value + after;
      const nextPos = before.length + item.value.length;
      hidePopup();
      suppressNextInput = true;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      try { input.setSelectionRange(nextPos, nextPos); } catch {}
      return;
    }
    input.value = item.value;
    hidePopup();
    suppressNextInput = true;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
    try { input.setSelectionRange(input.value.length, input.value.length); } catch {}
  }

  composerAutocompleteState.hide = hidePopup;
  composerAutocompleteState.accept = () => { if (acItems.length) acceptItem(acIndex >= 0 && acIndex < acItems.length ? acIndex : 0); };
  composerAutocompleteState.shouldDeferEnter = () => {
    if (!acVisible || !acItems.length) return false;
    const item = acItems[acIndex >= 0 && acIndex < acItems.length ? acIndex : 0];
    if (!item) return false;
    if (item.kind === '@') return true;
    if (item.kind === '/' || item.kind === 'skill') {
      // If user already typed the exact slash command, let Enter submit & execute it.
      return input.value.trim().toLowerCase() !== item.label.toLowerCase();
    }
    return false;
  };
  composerAutocompleteState.handleKeydown = (event) => {
    if (!acVisible || !acItems.length || event.isComposing || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false;
    const activeIdx = acIndex >= 0 && acIndex < acItems.length ? acIndex : 0;
    const activeItem = acItems[activeIdx];
    const isExactSlash = (activeItem?.kind === '/' || activeItem?.kind === 'skill')
      && input.value.trim().toLowerCase() === activeItem.label.toLowerCase();
    if (event.key === 'Tab' || (event.key === 'Enter' && ['!', '/', '@', 'skill'].includes(activeItem?.kind) && !isExactSlash)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      acceptItem(activeIdx);
      return true;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopImmediatePropagation();
      acIndex = (activeIdx + (event.key === 'ArrowDown' ? 1 : -1) + acItems.length) % acItems.length;
      renderPopup();
      return true;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      hidePopup();
      return true;
    }
    if (event.key === 'Enter') {
      hidePopup();
      return false;
    }
    return false;
  };

  function updateCompletions() {
    if (suppressNextInput) { suppressNextInput = false; return; }
    const text = input.value;
    if (!text.trim()) { hidePopup(); return; }
    const cursorPos = typeof input.selectionStart === 'number' ? input.selectionStart : text.length;
    acItems = getCompletions(text, cursorPos);
    acIndex = acItems.length ? 0 : -1;
    renderPopup();
  }

  input.addEventListener('input', updateCompletions);
  input.addEventListener('blur',()=>{ if (!popup.matches(':hover')) hidePopup(); });
  document.addEventListener('close',hidePopup,true);

  popup.addEventListener('mousedown', (event) => {
    if (event.target.closest('[data-ac-index]')) event.preventDefault();
  });
  popup.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-ac-index]');
    if (btn) acceptItem(Number(btn.dataset.acIndex));
  });

  document.addEventListener('click', (event) => {
    if (acVisible && !popup.contains(event.target) && event.target !== input) hidePopup();
  });
})();

/* One selection surface for the composer and Settings. */
let pickerScope = null;
let pickerReturnFocus = null;
let pickerModels = [];
let pickerIndex = 0;
let pickerLoading = false;
let pickerProviderFilter = 'all';
let recentModels = [];
try { const saved = JSON.parse(localStorage.getItem('g0dc0d3.recentModels') || '[]'); if (Array.isArray(saved)) recentModels = saved.filter(id => typeof id === 'string').slice(0, 5); } catch {}

function modelSelectionLock(task) {
  if (!task) return '';
  if (isCrewBusy(task)) return 'Finish or dismiss the crew to change models.';
  if (task.draining && !ACTIVE.has(task.status)) return 'Workspace work is still settling; try again in a moment.';
  if (task.status === 'cancelled') return 'Cancelled tasks cannot change models.';
  return '';
}

function modelEligibilityReason(p, task) {
  if (!p) return 'Unavailable';
  if (p.available === false) return 'Unavailable';
  const privEntry = typeof providerPrivacyEntry === 'function' ? providerPrivacyEntry(p.id) : null;
  if (privEntry && privEntry.allowed === false) return privEntry.reason || (state.privacy?.settings?.localOnly ? 'Airgap blocked' : 'Blocked by privacy policy');
  const isAirgapOn = Boolean(state.privacy?.settings?.localOnly);
  const isLocalModel = p.tier === 'local' || p.kind === 'local' || p.id?.startsWith('ollama:') || p.id?.startsWith('local:');
  if (isAirgapOn && !isLocalModel) return 'Airgap blocked';
  const isConversation = !task || task.workspaceKind === 'conversation';
  if (!isConversation && catalogId(p.id)) return 'Chats only';
  if (!isConversation && (p.capabilities?.tools === false || p.supportsFunctionCalling === false)) return 'No tool support';
  return '';
}

function pickerTask() { return pickerScope && selectedData?.task?.id === pickerScope ? selectedData.task : null; }
function selectableModels(task) {
  const configured = state.providers.filter(p => p.available !== false && (task?.fixtureId || p.kind !== 'scripted'));
  const configuredIds = new Set(configured.map(p => p.id));
  const catalog = !task || task.workspaceKind === 'conversation'
    ? veniceCatalog.models.filter(m => m && m.available !== false)
    : [];
  // The catalog and configured Venice connections can refer to the same model.
  const catalogModels = new Set(catalog.map(model => model.model));
  // Hide bare CLI subscription alias when per-model entries (e.g. codex-cli:gpt-5.4) are already present,
  // unless it is the active model for this task.
  const cliSubIdsWithChildren = new Set(
    configured
      .filter(p => ['codex', 'claude', 'antigravity-cli', 'gemini-cli', 'copilot-cli', 'grok-cli'].includes(p.kind) && p.id.includes(':'))
      .map(p => p.id.split(':')[0])
  );
  const base = [
    ...catalog,
    ...configured.filter(p => {
      if (catalogModels.has(p.model) && /venice/i.test(p.id)) return false;
      if (cliSubIdsWithChildren.has(p.id) && task?.providerId !== p.id) return false;
      return true;
    })
  ];
  if (!task?.fixtureId && openrouterCatalog.connected && Array.isArray(openrouterCatalog.models) && openrouterCatalog.models.length) {
    const existingIds = new Set(base.map(p => p.id));
    const existingOpenRouterModels = new Set(base.filter(p => p.id?.startsWith('openrouter:')).map(p => p.model).filter(Boolean));
    for (const m of openrouterCatalog.models) {
      if (existingIds.has(m.id) || existingOpenRouterModels.has(m.model)) continue;
      base.push({ ...m, kind: 'http', catalogAdd: true, catalogProvider: 'openrouter' });
    }
  }
  if (!task?.fixtureId) {
    for (const prov of DIRECT_CATALOG_KEYS) {
      const dcat = directCatalogs[prov];
      if (!dcat?.connected || !Array.isArray(dcat.models) || !dcat.models.length) continue;
      const existingIds = new Set(base.map(p => p.id));
      const existingModels = new Set(base.filter(p => p.id?.startsWith(`${prov}:`)).map(p => p.model).filter(Boolean));
      for (const m of dcat.models) {
        if (existingIds.has(m.id) || existingModels.has(m.model) || configuredIds.has(m.id)) continue;
        base.push({ ...m, kind: 'http', catalogAdd: true, catalogProvider: prov });
      }
    }
  }
  return base;
}

function positionModelPicker() {
  const dialog = $('#model-picker');
  if (!dialog.open) return;
  const anchor = pickerReturnFocus?.getBoundingClientRect();
  const inSettings = $('#settings-dialog').open;
  dialog.style.width = `${Math.min(480, window.innerWidth - 24)}px`;
  dialog.style.maxHeight = `${Math.min(560, window.innerHeight - 32)}px`;
  const left = inSettings || !anchor ? (window.innerWidth - dialog.offsetWidth) / 2 : anchor.left;
  const top = inSettings || !anchor ? (window.innerHeight - dialog.offsetHeight) / 2 : anchor.top - dialog.offsetHeight - 8;
  dialog.style.left = `${Math.max(12, Math.min(left, window.innerWidth - dialog.offsetWidth - 12))}px`;
  dialog.style.top = `${Math.max(16, Math.min(top, window.innerHeight - dialog.offsetHeight - 16))}px`;
}

function highlightPickerModel(index, scroll = false) {
  if (!pickerModels.length) { pickerIndex = 0; return; }
  pickerIndex = ((index % pickerModels.length) + pickerModels.length) % pickerModels.length;
  $$('#model-picker-results [role="option"]').forEach((row, i) => row.classList.toggle('highlighted', i === pickerIndex));
  const row = $$('#model-picker-results [role="option"]')[pickerIndex];
  if (row) $('#model-picker-search').setAttribute('aria-activedescendant', row.id);
  else $('#model-picker-search').removeAttribute('aria-activedescendant');
  if (scroll) row?.scrollIntoView({block:'nearest'});
}

const CLEAN_MODEL_VENDOR_PREFIX = /^(?:google|openai|anthropic|x-ai|xai|meta-llama|meta|deepseek|qwen|mistralai|mistral|nousresearch|moonshotai|z-ai|minimax|cohere|perplexity|nvidia|allenai|microsoft|alibaba|bytedance|stepfun|xiaomi|baidu)\//i;
const CLEAN_MODEL_PROVIDER_SUFFIX = /\s*·\s*(?:(?:Google|OpenAI|Anthropic|Meta|GitHub)\s+)?(?:Antigravity|OpenRouter|Venice|Codex|Claude Code|Claude|Gemini API|Gemini|OpenAI API|OpenAI|Anthropic API|Anthropic|xAI|Grok|Meta AI|Nous|Copilot|Ollama|LM Studio|Local|llama\.cpp|MLX|vLLM).*$/i;
const CLEAN_MODEL_EFFORT_SUFFIX = /-(xhigh|high|medium|low|minimal)$/i;
const CLEAN_MODEL_TOKEN_MAP = Object.freeze({
  gpt: 'GPT',
  o1: 'o1',
  o3: 'o3',
  o4: 'o4',
  r1: 'R1',
  v2: 'V2',
  v3: 'V3',
  v4: 'V4',
  glm: 'GLM',
  deepseek: 'DeepSeek',
  minimax: 'MiniMax',
  codestral: 'Codestral',
  devstral: 'Devstral',
  qwen: 'Qwen',
  qwen2: 'Qwen 2',
  qwen3: 'Qwen 3',
  llama: 'Llama',
  gemini: 'Gemini',
  claude: 'Claude',
  grok: 'Grok',
  hermes: 'Hermes',
  kimi: 'Kimi',
  mistral: 'Mistral',
  moe: 'MoE',
  it: 'IT',
  fp8: 'FP8',
  gguf: 'GGUF',
  xhigh: 'xHigh',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  minimal: 'Minimal',
});

function formatCleanModelName(input) {
  const rawLabel = typeof input === 'string'
    ? input
    : (input?.label || input?.model || input?.id || '');
  let s = String(rawLabel || '').trim();
  if (!s) return '';
  if (/·\s*CLI default$/i.test(s)) return s.replace(/\s*·\s*CLI default$/i, ' (Default)');
  s = s.replace(CLEAN_MODEL_PROVIDER_SUFFIX, '').trim();
  // Strip redundant provider prefix on raw IDs like "openrouter:google/gemini-4-neon" (never strip Ollama tags like "qwen3:32b")
  const knownIdPrefix = /^(?:openrouter|venice-catalog|venice|openai|anthropic|xai|gemini|meta|nous|ollama|local-engine|local|codex-cli|claude-code|antigravity-cli|antigravity|gemini-cli|copilot-cli|grok-cli):/i;
  if (knownIdPrefix.test(s) && !/\s/.test(s)) {
    s = s.replace(knownIdPrefix, '');
  }
  s = s.replace(CLEAN_MODEL_VENDOR_PREFIX, '').trim();
  // Normalize Ollama-style colon tags ("qwen3:32b" -> "qwen3-32b") while stripping ":latest"
  if (!/\s/.test(s) && s.includes(':')) {
    s = s.replace(/:latest$/i, '').replace(/:/g, '-');
  }
  // Already a clean human-formatted name (e.g. Venice "Gemini 4 Neon", "GPT-6.2 Astra Pro")
  if (/\s/.test(s) && /[A-Z]/.test(s) && !/^[a-z0-9._-]+\s+\(/.test(s)) {
    return s;
  }
  // Extract optional trailing effort suffix (-high, -xhigh, -medium, -low)
  let effortLabel = '';
  const effMatch = CLEAN_MODEL_EFFORT_SUFFIX.exec(s);
  if (effMatch) {
    effortLabel = CLEAN_MODEL_TOKEN_MAP[effMatch[1].toLowerCase()] || effMatch[1];
    s = s.slice(0, effMatch.index);
  }
  // Normalize hyphenated minor versions like "opus-5-5" or "gemini-2-5-pro" -> "5.5", "2.5"
  s = s.replace(/(?<=[a-z]-)(\d)-(\d)(?=$|-)/gi, '$1.$2');
  const tokens = s.split(/[-_]+/).filter(Boolean);
  if (!tokens.length) return rawLabel;
  const formatted = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const lower = t.toLowerCase();
    if (CLEAN_MODEL_TOKEN_MAP[lower]) {
      formatted.push(CLEAN_MODEL_TOKEN_MAP[lower]);
    } else if (/^qwen(\d+(?:\.\d+)?)$/i.test(t)) {
      formatted.push(`Qwen ${t.slice(4)}`);
    } else if (/^(\d+(?:\.\d+)?)(b|k|m)$/i.test(t)) {
      formatted.push(t.toUpperCase());
    } else if (/^a\d+b$/i.test(t)) {
      formatted.push(t.toUpperCase());
    } else if (/^\d/.test(t)) {
      formatted.push(t);
    } else {
      formatted.push(t.charAt(0).toUpperCase() + t.slice(1));
    }
  }
  let out = formatted.join(' ').replace(/\bGPT (\d)/g, 'GPT-$1');
  if (effortLabel) out = `${out} (${effortLabel})`;
  return out;
}
window.formatCleanModelName = formatCleanModelName;

function modelMetaById(id) {
  if (!id || !Array.isArray(state.modelGroups)) return null;
  const all = state.modelGroups.find(g => g.id === 'all-smartest');
  const fromAll = all?.models?.find(m => m.id === id);
  if (fromAll) return fromAll;
  for (const g of state.modelGroups) {
    const found = g.models?.find(m => m.id === id);
    if (found) return found;
  }
  return null;
}

function pickerBucketOf(p) {
  const id = String(p?.id || '');
  if (p?.kind === 'codex' || id === 'codex-cli' || id.startsWith('codex-cli:')) return 'codex-cli';
  if (p?.kind === 'claude' || id === 'claude-code' || id.startsWith('claude-code:')) return 'claude-code';
  if (p?.kind === 'antigravity-cli' || p?.kind === 'antigravity' || id === 'antigravity-cli' || id.startsWith('antigravity-cli:') || id.startsWith('antigravity:')) return 'antigravity-cli';
  if (p?.kind === 'grok-cli' || id === 'grok-cli' || id.startsWith('grok-cli:')) return 'grok-cli';
  if (p?.kind === 'gemini-cli' || id === 'gemini-cli' || id.startsWith('gemini-cli:')) return 'gemini-cli';
  if (p?.kind === 'copilot-cli' || id === 'copilot-cli' || id.startsWith('copilot-cli:')) return 'copilot-cli';
  if (p?.catalogProvider === 'openrouter' || id.startsWith('openrouter:')) return 'openrouter';
  if (catalogId(id) || id.startsWith('venice:') || /venice/i.test(id)) return 'venice';
  if (p?.catalogProvider === 'anthropic' || id.startsWith('anthropic:')) return 'anthropic';
  if (p?.catalogProvider === 'openai' || id.startsWith('openai:')) return 'openai';
  if (p?.catalogProvider === 'xai' || id.startsWith('xai:')) return 'xai';
  if (p?.catalogProvider === 'gemini' || id.startsWith('gemini:')) return 'gemini';
  if (p?.catalogProvider === 'meta' || id.startsWith('meta:')) return 'meta';
  if (id.startsWith('nous:')) return 'nous';
  if (p?.tier === 'local' || id.startsWith('local:')) return 'local';
  if (p?.kind === 'cli') return 'cli';
  return 'other';
}

const PICKER_BUCKET_BRANDS = {
  'codex-cli': 'openai',
  'claude-code': 'anthropic',
  'antigravity-cli': 'google',
  'grok-cli': 'xai',
  'gemini-cli': 'google',
  'copilot-cli': 'copilot',
  openrouter: 'openrouter',
  venice: 'venice',
  anthropic: 'anthropic',
  openai: 'openai',
  xai: 'xai',
  gemini: 'google',
  meta: 'meta',
  nous: 'nous',
  local: 'ollama',
};

const PICKER_BUCKET_LABELS = {
  all: 'All',
  'codex-cli': 'Codex',
  'claude-code': 'Claude Code',
  'antigravity-cli': 'Antigravity',
  'grok-cli': 'Grok CLI',
  'gemini-cli': 'Gemini CLI',
  'copilot-cli': 'Copilot',
  openrouter: 'OpenRouter',
  venice: 'Venice',
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  xai: 'Grok (xAI)',
  gemini: 'Gemini',
  meta: 'Meta / Muse',
  nous: 'Nous',
  local: 'Local',
  cli: 'CLI',
  other: 'Other',
};

function getOrderedChatModels({ includeCatalog = false } = {}) {
  const base = typeof selectableModels === 'function' ? selectableModels(null) : liveProviders();
  const models = includeCatalog ? [...base] : base.filter(m => m && !m.catalogAdd);
  const selected = typeof newConversationProviders === 'function' ? newConversationProviders()[0] : '';
  const prioMode = window.G0DModelPriority?.activeMode?.(null) || 'godmode';
  const rank = p => {
    const customRank = window.G0DModelPriority?.rankOf?.(prioMode, p.id) || 0;
    if (customRank < 0) return customRank;
    if (p.id === selected) return -3;
    if (Array.isArray(recentModels) && recentModels.includes(p.id)) return recentModels.indexOf(p.id) - 2;
    if (p.catalogAdd) return 20;
    return 10;
  };
  const metaOf = p => p?.meta || (typeof modelMetaById === 'function' ? modelMetaById(p?.id) : null);
  const iqOf = p => {
    const m = metaOf(p);
    return Number(m?.effectiveIntelligence ?? m?.intelligence ?? 0);
  };
  models.sort((a, b) => rank(a) - rank(b) || (iqOf(b) - iqOf(a)) || (a.label || a.id).localeCompare(b.label || b.id));
  return models;
}
window.getOrderedChatModels = getOrderedChatModels;

function renderModelPicker() {
  if (!$('#model-picker').open) return;
  const task = pickerTask();
  const isTaskActive = Boolean(task && ACTIVE.has(task.status));
  const pendingNext = task && Array.isArray(task.pendingProviders) && task.pendingProviders.length ? task.pendingProviders[0] : null;
  const selected = pendingNext || task?.providerId || newConversationProviders()[0];
  const previous = pickerModels[pickerIndex]?.id;
  const rawQuery = $('#model-picker-search').value.trim();
  const query = rawQuery.toLowerCase();
  const models = selectableModels(task);
  // Keep the actual active connection visible even when a catalog alias exists.
  if (selected && !models.some(p => p.id === selected)) {
    const active = providerById(selected);
    if (active && active.available !== false) models.unshift(active);
  }
  const bucketCounts = new Map();
  for (const m of models) {
    const b = pickerBucketOf(m);
    bucketCounts.set(b, (bucketCounts.get(b) || 0) + 1);
  }
  if (pickerProviderFilter !== 'all' && !bucketCounts.has(pickerProviderFilter)) {
    pickerProviderFilter = 'all';
  }
  const filterBar = $('#model-picker-filters');
  if (filterBar) {
    if (bucketCounts.size >= 2) {
      filterBar.classList.remove('hidden');
      const order = ['codex-cli', 'claude-code', 'antigravity-cli', 'grok-cli', 'gemini-cli', 'copilot-cli', 'openai', 'anthropic', 'xai', 'gemini', 'meta', 'openrouter', 'venice', 'nous', 'local', 'cli', 'other'].filter(b => bucketCounts.has(b));
      const chips = [
        `<button type="button" class="model-filter-chip${pickerProviderFilter === 'all' ? ' active' : ''}" data-picker-filter="all" aria-pressed="${pickerProviderFilter === 'all'}">All · ${models.length}</button>`,
        ...order.map(b => {
          const chipIcon = PICKER_BUCKET_BRANDS[b] ? modelBrandSvg(PICKER_BUCKET_BRANDS[b], 12) : '';
          return `<button type="button" class="model-filter-chip${pickerProviderFilter === b ? ' active' : ''}" data-picker-filter="${b}" aria-pressed="${pickerProviderFilter === b}">${chipIcon}<span>${escapeHTML(PICKER_BUCKET_LABELS[b] || b)} · ${bucketCounts.get(b)}</span></button>`;
        })
      ];
      filterBar.innerHTML = chips.join('');
    } else {
      filterBar.classList.add('hidden');
      filterBar.innerHTML = '';
    }
  }
  const prioMode = window.G0DModelPriority?.activeMode?.(task) || 'godmode';
  const rank = p => {
    const customRank = window.G0DModelPriority?.rankOf?.(prioMode, p.id) || 0;
    if (customRank < 0) return customRank;
    if (p.id === selected) return -3;
    if (recentModels.includes(p.id)) return recentModels.indexOf(p.id) - 2;
    if (p.catalogAdd) return query ? 12 : 20;
    return 10;
  };
  const metaOf = p => p?.meta || modelMetaById(p?.id);
  const iqOf = p => {
    const m = metaOf(p);
    return Number(m?.effectiveIntelligence ?? m?.intelligence ?? 0);
  };
  models.sort((a,b) => rank(a) - rank(b) || (iqOf(b) - iqOf(a)) || (a.label || a.id).localeCompare(b.label || b.id));
  const scoped = pickerProviderFilter === 'all' ? models : models.filter(p => pickerBucketOf(p) === pickerProviderFilter);
  const matched = scoped.filter(p => `${p.label || ''} ${p.name || ''} ${p.model || ''} ${p.id}`.toLowerCase().includes(query));
  // If OpenRouter is connected and the user typed a custom org/model slug not yet listed, offer 1-click add.
  if (!task?.fixtureId && openrouterCatalog.connected && /^[a-zA-Z0-9][a-zA-Z0-9._-]+\/[a-zA-Z0-9][a-zA-Z0-9:._/+~-]{0,120}$/.test(rawQuery)) {
    const exactExists = matched.some(p => p.model?.toLowerCase() === query && p.id?.startsWith('openrouter:'));
    if (!exactExists) {
      matched.push({
        id: 'openrouter:' + rawQuery.replaceAll('/', '-'),
        model: rawQuery,
        label: `${rawQuery} · OpenRouter`,
        kind: 'http',
        catalogAdd: true,
        catalogProvider: 'openrouter',
        customSlug: true
      });
    }
  }
  const totalMatches = matched.length;
  const maxVisible = 80;
  pickerModels = matched.slice(0, maxVisible);
  const lock = modelSelectionLock(task);
  setText('#model-picker-scope', `${task ? 'This chat' : 'New chats'} · ${prioMode === 'godmode' ? '✦ GODMODƎ' : '◈ Regular'}`);
  setText('#model-picker-count', pickerLoading ? 'Loading…' : `${totalMatches} ${totalMatches === 1 ? 'model' : 'models'}`);
  const race = task ? task.answerRace : RecoveryUI.preferences().answerRace;
  const completedCoding = Boolean(task && task.status === 'completed' && !(task.workspaceKind === 'conversation' && ['answered', 'imported'].includes(task.completionKind)));
  const activeNote = isTaskActive
    ? (pendingNext
        ? `Queued for your next message: ${providerById(pendingNext)?.label || pendingNext}. Current turn finishes on ${providerById(task.providerId)?.label || task.providerId}.`
        : 'Response in progress — pick a model for your next message.')
    : completedCoding
      ? (pendingNext
          ? `Queued for your next follow-up: ${providerById(pendingNext)?.label || pendingNext}.`
          : 'Pick a model to queue for your next follow-up.')
      : null;
  const noteText = lock || activeNote || (race ? 'Ultra-Plinian is on · fallback model when race is off.' : '');
  const noteEl = $('#model-picker-note');
  if (noteEl) {
    noteEl.textContent = noteText;
    noteEl.classList.toggle('hidden', !noteText);
  }
  const rowsHtml = pickerModels.map((p,i) => {
    const name = formatCleanModelName(p) || p.label || p.model || p.id;
    const isOr = p.id?.startsWith('openrouter:') || p.catalogProvider === 'openrouter';
    const isOpenAi = p.id?.startsWith('openai:') || p.catalogProvider === 'openai';
    const isAnthropic = p.id?.startsWith('anthropic:') || p.catalogProvider === 'anthropic';
    const isXai = p.id?.startsWith('xai:') || p.catalogProvider === 'xai';
    const isGemini = p.id?.startsWith('gemini:') || p.catalogProvider === 'gemini';
    const isMeta = p.id?.startsWith('meta:') || p.catalogProvider === 'meta';
    const connection = catalogId(p.id) || /venice/i.test(p.id)
      ? 'Venice'
      : isOr ? 'OpenRouter'
      : isOpenAi ? 'OpenAI API'
      : isAnthropic ? 'Anthropic API'
      : isXai ? 'xAI (Grok)'
      : isGemini ? 'Gemini API'
      : isMeta ? 'Meta AI'
      : kindLabel(p.kind || 'http');
    const meta = metaOf(p);
    const ineligibleReason = modelEligibilityReason(p, task);
    const airgapBlocked = ineligibleReason === 'Airgap blocked';
    const cleanZdr = meta?.zdr?.label && !/custom endpoint/i.test(meta.zdr.label) ? meta.zdr.label : '';
    const rawDetail = [
      connection,
      airgapBlocked ? 'Airgap blocked' : '',
      !airgapBlocked ? ineligibleReason : '',
      p.customSlug ? 'Add custom OpenRouter model' : '',
      meta?.tier ? `${meta.tier}·${meta.intelligence}` : '',
      meta?.priceLabel || formatOpenRouterPrice(p.pricing) || '',
      meta?.contextLabel || formatOpenRouterContext(p.contextWindow) || '',
      cleanZdr,
      isTaskActive && pendingNext && p.id === task.providerId ? 'Running now' : '',
      isTaskActive && pendingNext && p.id === pendingNext ? 'Queued next' : '',
      recentModels.includes(p.id) && p.id !== selected ? 'Recent' : ''
    ].filter(Boolean);
    const seenParts = new Set();
    const detail = rawDetail.filter(part => {
      const k = String(part).trim().toLowerCase();
      if (!k || seenParts.has(k)) return false;
      seenParts.add(k);
      return true;
    }).join(' · ');
    const badge = p.id === selected ? '✓' : p.catalogAdd ? '+' : '';
    const badgeTitle = p.catalogAdd ? `Click to add and select from ${humanize(p.catalogProvider || 'catalog')}` : '';
    const brandIcon = modelBrandSvg(meta?.brand ? { ...p, meta } : p, 14);
    const brandName = window.G0DModelIcons ? window.G0DModelIcons.label(meta?.brand ? { ...p, meta } : p) : '';
    const isPinned = Boolean(window.G0DModelPriority?.isPinned?.(prioMode, p.id)) || meta?.preference === 'pin';
    const canDrag = !query && !p.catalogAdd && !lock && !routeBusy && !ineligibleReason;
    const pinLabel = `${isPinned ? 'Unpin' : 'Pin'} ${name} (${prioMode === 'godmode' ? 'GODMODƎ' : 'Regular'} order)`;
    const pinBtn = !p.catalogAdd
      ? `<button type="button" class="model-picker-pin${isPinned ? ' is-pinned' : ''}" data-picker-pin="${escapeHTML(p.id)}" aria-label="${escapeHTML(pinLabel)}" aria-pressed="${isPinned}" title="${isPinned ? 'Pinned to top · click to unpin' : 'Pin to top of this list'}">★</button>`
      : '';
    return `<div class="model-picker-row${isPinned ? ' is-pinned' : ''}${ineligibleReason ? ' is-ineligible' : ''}" draggable="${canDrag ? 'true' : 'false'}" data-picker-row-id="${escapeHTML(p.id)}">${canDrag ? '<span class="model-picker-drag" aria-hidden="true" title="Drag to reorder priority">⋮⋮</span>' : ''}<button type="button" id="model-picker-option-${i}" class="model-picker-option ${p.catalogAdd ? 'is-catalog-add' : ''}${ineligibleReason ? ' is-ineligible' : ''}" role="option" aria-selected="${p.id === selected}" aria-disabled="${ineligibleReason ? 'true' : 'false'}" data-pick-model="${escapeHTML(p.id)}" ${lock || routeBusy || ineligibleReason ? 'disabled' : ''}><span class="model-picker-brand" aria-hidden="true" ${brandName ? `title="${escapeHTML(brandName)}"` : ''}>${brandIcon}</span><span class="model-picker-name"><strong>${escapeHTML(name)}</strong><small>${escapeHTML(detail)}</small></span><span class="model-picker-check ${p.catalogAdd ? 'is-add' : ''}" aria-hidden="true" ${badgeTitle ? `title="${escapeHTML(badgeTitle)}"` : ''}>${badge}</span></button>${pinBtn}</div>`;
  }).join('');
  const overflowNote = totalMatches > pickerModels.length
    ? `<p class="model-picker-empty model-picker-more">Showing top ${pickerModels.length} of ${totalMatches} models — type to filter…</p>`
    : '';
  const emptyPickerHtml = pickerLoading
    ? '<p class="model-picker-empty">Loading connected models…</p>'
    : query && pickerProviderFilter !== 'all'
      ? `<p class="model-picker-empty">No matches in this provider filter. <button type="button" class="text-button" data-picker-reset-filter>Search all providers</button></p>`
      : query
        ? '<p class="model-picker-empty">No matching models. Try another name.</p>'
        : '<p class="model-picker-empty">Connect a provider to choose a model.</p>';
  const resultsEl = $('#model-picker-results');
  const nextPickerHtml = pickerModels.length ? rowsHtml + overflowNote : emptyPickerHtml;
  if (resultsEl && resultsEl.dataset.lastHtml !== nextPickerHtml) {
    const prevScroll = resultsEl.scrollTop;
    resultsEl.dataset.lastHtml = nextPickerHtml;
    resultsEl.innerHTML = nextPickerHtml;
    resultsEl.scrollTop = prevScroll;
  }
  highlightPickerModel(Math.max(0, pickerModels.findIndex(p => p.id === previous)));
  requestAnimationFrame(() => {
    $('#model-picker-results [aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  });
  positionModelPicker();
}

async function openModelPicker(scope = selectedId, anchor = document.activeElement) {
  pickerScope = scope;
  pickerReturnFocus = anchor;
  pickerModels = [];
  pickerIndex = 0;
  $('#model-picker-search').value = '';
  setText('#model-picker-error', '');
  pickerLoading = true;
  const pickerDlg = $('#model-picker');
  if (pickerDlg && !pickerDlg.open) pickerDlg.showModal();
  $('#composer-model').setAttribute('aria-expanded', 'true');
  renderModelPicker();
  $('#model-picker-search').focus();
  const activeApis = new Set((state.connectedApiProviders || []).filter(c => c.enabled !== false).map(c => c.provider));
  await Promise.all([
    loadVeniceCatalog(),
    state.openrouterConnectionId && (openrouterCatalog.stale || openrouterCatalog.models.length <= 20) ? loadOpenRouterCatalog() : Promise.resolve(),
    ...DIRECT_CATALOG_KEYS.map(prov => activeApis.has(prov) && (!directCatalogs[prov].connected || directCatalogs[prov].stale) ? loadDirectProviderCatalog(prov) : Promise.resolve()),
    Array.isArray(state.modelGroups) && state.modelGroups.length ? Promise.resolve() : loadModelGroups()
  ]);
  pickerLoading = false;
  renderModelPicker();
}
$('#model-picker-results')?.addEventListener('click', event => {
  if (event.target.closest('[data-picker-reset-filter]')) {
    pickerProviderFilter = 'all';
    pickerIndex = 0;
    renderModelPicker();
    $('#model-picker-search')?.focus();
  }
});
$('#model-picker-filters')?.addEventListener('click', event => {
  const chip = event.target.closest('[data-picker-filter]');
  if (!chip) return;
  pickerProviderFilter = chip.dataset.pickerFilter || 'all';
  pickerIndex = 0;
  renderModelPicker();
  $('#model-picker-search')?.focus();
});

async function selectModel(id, {scope = pickerScope, backup} = {}) {
  if (!id || routeBusy) return false;
  const task = scope ? selectedData?.task : null;
  if (scope && task?.id !== scope) throw new Error('The selected chat changed. Open the model picker again.');
  const lock = modelSelectionLock(task);
  if (lock) throw new Error(lock);
  const pickedProvider = providerById(id) || veniceCatalog.models.find(m => m.id === id);
  const ineligible = pickedProvider ? modelEligibilityReason(pickedProvider, task) : '';
  if (ineligible) throw new Error(`${pickedProvider.label || id} is not eligible here (${ineligible}).`);
  const previous = task ? taskProviders(task) : newConversationProviders();
  const pol = task ? RecoveryUI.policy(task) : RecoveryUI.policy(null);
  const godmodeOn = pol.mode !== 'ask' && (pol.maxAttempts || 0) > 0;
  let fallbacks = backup === undefined
    ? previous.slice(1).filter(other => other !== id && catalogId(other) === catalogId(id))
    : backup
      ? (catalogId(id) && godmodeOn
          ? [...new Set([backup, ...previous.slice(1).filter(other => other !== id && other !== backup && catalogId(other))])].slice(0, 5)
          : [backup])
      : [];
  const customPrio = window.G0DModelPriority?.get?.(godmodeOn ? 'godmode' : 'regular') || { order: [], pinned: [] };
  const customStack = [...new Set([...customPrio.pinned, ...customPrio.order])].filter(other => other !== id);
  if (catalogId(id) && backup === undefined) {
    if (godmodeOn) {
      const stack = (RecoveryUI.buildGodmodeLiberatedStack?.(liveProviders(), state.veniceConnectionId, veniceCatalog.models, 6) || [])
        .filter(other => catalogId(other) && other !== id);
      const savedForPrimary = preferredVeniceBackup?.primary === id ? preferredVeniceBackup.id : undefined;
      if (savedForPrimary === null) fallbacks = [];
      else fallbacks = [...new Set([...(savedForPrimary ? [savedForPrimary] : []), ...customStack.filter(other => catalogId(other)), ...stack, ...fallbacks])].filter(other => other !== id && catalogId(other)).slice(0, 5);
    } else if (id !== previous[0]) {
      const savedForPrimary = preferredVeniceBackup?.primary === id ? preferredVeniceBackup.id : undefined;
      const automatic = savedForPrimary !== undefined ? savedForPrimary : RecoveryUI.recommendedBackup(veniceCatalog.models, id);
      fallbacks = automatic && automatic !== id ? [automatic] : [];
    }
  } else if (!catalogId(id) && backup === undefined) {
    if (godmodeOn) {
      const allGroup = Array.isArray(state.modelGroups) ? state.modelGroups.find(g => g.id === 'all-smartest') : null;
      const live = liveProviders();
      const liveSet = new Set(live.map(p => p.id));
      const isConvScope = !task || task.workspaceKind === 'conversation';
      const veniceAllowed = isConvScope && Boolean(state.veniceConnectionId) && !state.privacy?.settings?.localOnly;
      const liberatedStack = (RecoveryUI.buildGodmodeLiberatedStack?.(
        live,
        veniceAllowed ? state.veniceConnectionId : null,
        veniceAllowed ? veniceCatalog.models : [],
        6
      ) || []).filter(other => other !== id && (liveSet.has(other) || (veniceAllowed && catalogId(other))));
      const liberatedSet = new Set(liberatedStack);
      const customNonCat = customStack.filter(other => !catalogId(other) && liveSet.has(other));
      if (liberatedStack.length || customNonCat.length || allGroup?.providerIds?.length) {
        fallbacks = [...new Set([
          ...customNonCat,
          ...liberatedStack,
          ...fallbacks,
          ...(allGroup?.providerIds || []).filter(other => liveSet.has(other)),
        ])].filter(other => other !== id && (liveSet.has(other) || liberatedSet.has(other)));
      }
    }
  }
  const providerIds = [id, ...fallbacks.filter(other => other !== id)].slice(0, catalogId(id) ? 6 : 10);
  routeBusy = true;
  renderModelPicker();
  try {
    let queuedNext = false;
    let keptActive = false;
    if (task) {
      const wasQueuedState = ACTIVE.has(task.status) || (task.status === 'completed' && !(task.workspaceKind === 'conversation' && ['answered', 'imported'].includes(task.completionKind)));
      const response = await api(`/api/tasks/${encodeURIComponent(scope)}/providers`, {method:'PATCH', body:JSON.stringify({providerIds})});
      if (selectedId === scope && selectedData) { routeDirty = false; renderSelected({...selectedData,task:response.task},true); }
      queuedNext = Boolean(response.task?.pendingProviders?.length);
      keptActive = wasQueuedState && !queuedNext;
    } else {
      preferredProvider = id;
      preferredVeniceBackup = catalogId(id) ? {primary:id,id:providerIds[1] || null} : null;
      try {
        localStorage.setItem('g0dc0d3.preferredProvider', id);
        localStorage.setItem('g0dc0d3.veniceBackup', JSON.stringify(preferredVeniceBackup));
      } catch {}
    }
    recentModels = [id,...recentModels.filter(other => other !== id)].slice(0,5);
    try { localStorage.setItem('g0dc0d3.recentModels',JSON.stringify(recentModels)); } catch {}
    renderComposer();
    const pickedLabel = providerById(id)?.label || id;
    if (queuedNext) toast(`Queued ${pickedLabel} for your next message.`);
    else if (keptActive) toast(`Kept ${pickedLabel} for your next message.`);
    if ($('#settings-dialog').open) {
      renderModelSettings();
      const fbCount = Math.max(0, providerIds.length - 1);
      const msg = queuedNext
        ? `Queued ${pickedLabel} for your next message.`
        : fbCount > 0 ? `Selected ${pickedLabel} (+${fbCount} fallback${fbCount === 1 ? '' : 's'}).` : `Selected ${pickedLabel}.`;
      setModelFeedback(msg);
    }
    return true;
  } finally {
    routeBusy = false;
    if ($('#settings-dialog').open) renderModelSettings();
    renderModelPicker();
  }
}

async function choosePickerModel(id) {
  setText('#model-picker-error','');
  try {
    let targetId = id;
    const entry = pickerModels.find(p => p.id === id);
    if (entry?.catalogAdd && entry.model) {
      routeBusy = true;
      setText('#model-picker-note', `Adding ${entry.model}…`);
      renderModelPicker();
      try {
        const result = await api('/api/providers/models', {
          method: 'POST',
          body: JSON.stringify({ provider: entry.catalogProvider || 'openrouter', models: [entry.model] })
        });
        targetId = result.added?.[0] || id;
        if (Array.isArray(result.connectedApiProviders)) state.connectedApiProviders = result.connectedApiProviders;
        await refresh();
        if (entry.catalogProvider === 'openrouter') await loadOpenRouterCatalog();
        else if (Object.hasOwn(directCatalogs, entry.catalogProvider)) await loadDirectProviderCatalog(entry.catalogProvider);
      } finally {
        routeBusy = false;
      }
    }
    if (await selectModel(targetId)) {
      const fromSettings = $('#settings-dialog').open;
      if (!fromSettings) pickerReturnFocus = $('#composer-input');
      $('#model-picker').close();
    }
  } catch (error) { setText('#model-picker-error',error.message); positionModelPicker(); }
}

$('#model-picker-search').addEventListener('input', () => {pickerModels = []; renderModelPicker();});
$('#model-picker').addEventListener('keydown', event => {
  if (!['ArrowDown','ArrowUp','Enter'].includes(event.key) || !event.target.closest('#model-picker-search, #model-picker-results')) return;
  if (event.key === 'Enter') {
    // Buttons handle their own Enter key; the search field selects its active row.
    if (event.target.id !== 'model-picker-search') return;
    event.preventDefault();
    if (pickerModels[pickerIndex]) choosePickerModel(pickerModels[pickerIndex].id);
  } else if (event.altKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    event.preventDefault();
    const cur = pickerModels[pickerIndex];
    const targetIdx = pickerIndex + (event.key === 'ArrowDown' ? 1 : -1);
    const target = pickerModels[targetIdx];
    const task = pickerTask();
    const lock = modelSelectionLock(task);
    const query = ($('#model-picker-search')?.value || '').trim();
    if (cur && target && !cur.catalogAdd && !target.catalogAdd && !query && !lock && !routeBusy) {
      const mode = window.G0DModelPriority?.activeMode?.(task) || 'godmode';
      const ids = pickerModels.filter(m => !m.catalogAdd).map(m => m.id);
      window.G0DModelPriority?.move?.(mode, cur.id, target.id, ids);
      renderModelPicker();
      if (typeof renderModelGroups === 'function' && $('#settings-dialog')?.open) renderModelGroups();
    }
  } else {
    event.preventDefault();
    highlightPickerModel(pickerIndex + (event.key === 'ArrowDown' ? 1 : -1), true);
    $('#model-picker-search').focus();
  }
});
$('#model-picker-results').addEventListener('click', event => {
  const pinBtn = event.target.closest('[data-picker-pin]');
  if (pinBtn) {
    event.stopPropagation();
    const id = pinBtn.dataset.pickerPin;
    const mode = window.G0DModelPriority?.activeMode?.(pickerTask()) || 'godmode';
    const wasServerPinned = typeof modelMetaById === 'function' && modelMetaById(id)?.preference === 'pin';
    const wasLocalPinned = Boolean(window.G0DModelPriority?.isPinned?.(mode, id));
    let pinned;
    if (wasServerPinned && !wasLocalPinned) {
      if (typeof setModelPreference === 'function') setModelPreference(id, 'reset');
      pinned = false;
    } else {
      pinned = window.G0DModelPriority?.togglePin?.(mode, id);
      if (!pinned && wasServerPinned && typeof setModelPreference === 'function') setModelPreference(id, 'reset');
    }
    const label = providerById(id)?.label || id;
    toast(`${pinned ? 'Pinned' : 'Unpinned'} ${label} in ${mode === 'godmode' ? 'GODMODƎ' : 'Regular'} order.`);
    renderModelPicker();
    if (typeof renderModelGroups === 'function' && $('#settings-dialog')?.open) renderModelGroups();
    return;
  }
  const row = event.target.closest('[data-pick-model]');
  if (row) choosePickerModel(row.dataset.pickModel);
});
let pickerDragId = null;
$('#model-picker-results').addEventListener('dragstart', event => {
  const row = event.target.closest('.model-picker-row[draggable="true"]');
  if (!row) return;
  pickerDragId = row.dataset.pickerRowId || null;
  row.classList.add('is-dragging');
  if (event.dataTransfer && pickerDragId) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', pickerDragId);
  }
});
$('#model-picker-results').addEventListener('dragover', event => {
  if (!pickerDragId) return;
  const row = event.target.closest('.model-picker-row[draggable="true"]');
  if (!row || row.dataset.pickerRowId === pickerDragId) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  $$('#model-picker-results .model-picker-row.is-drag-over').forEach(el => { if (el !== row) el.classList.remove('is-drag-over'); });
  row.classList.add('is-drag-over');
});
$('#model-picker-results').addEventListener('dragleave', event => {
  const row = event.target.closest('.model-picker-row');
  if (row && !row.contains(event.relatedTarget)) row.classList.remove('is-drag-over');
});
$('#model-picker-results').addEventListener('dragend', () => {
  pickerDragId = null;
  $$('#model-picker-results .model-picker-row.is-dragging, #model-picker-results .model-picker-row.is-drag-over')
    .forEach(el => el.classList.remove('is-dragging', 'is-drag-over'));
});
$('#model-picker-results').addEventListener('drop', event => {
  if (!pickerDragId) return;
  const targetRow = event.target.closest('.model-picker-row[draggable="true"]');
  const fromId = pickerDragId;
  pickerDragId = null;
  $$('#model-picker-results .model-picker-row.is-dragging, #model-picker-results .model-picker-row.is-drag-over')
    .forEach(el => el.classList.remove('is-dragging', 'is-drag-over'));
  if (!targetRow) return;
  event.preventDefault();
  const toId = targetRow.dataset.pickerRowId;
  if (!toId || toId === fromId) return;
  const mode = window.G0DModelPriority?.activeMode?.(pickerTask()) || 'godmode';
  const visibleIds = pickerModels.filter(m => !m.catalogAdd).map(m => m.id);
  window.G0DModelPriority?.move?.(mode, fromId, toId, visibleIds);
  renderModelPicker();
  if (typeof renderModelGroups === 'function' && $('#settings-dialog')?.open) renderModelGroups();
});
$('#model-picker').addEventListener('close', () => {
  $('#composer-model').setAttribute('aria-expanded','false');
  pickerReturnFocus?.focus({preventScroll:true});
});
$('#model-picker').addEventListener('click', event => {
  if (event.target !== event.currentTarget) return;
  const rect = event.currentTarget.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) event.currentTarget.close();
});
$('#model-picker-manage').addEventListener('click', () => {$('#model-picker').close(); openSettings('models');});
$('#settings-pick-model').addEventListener('click', event => openModelPicker(settingsTaskId,event.currentTarget));
window.addEventListener('resize',positionModelPicker);

/* ── Live Sidecar Visualizer Dock (✦ Visualize) ─────────────────────────────── */
window.G0DVisualizer = (function initG0DVisualizer() {
  let isOpen = false;
  let isExpanded = false;
  let activeTaskId = null;
  let mountedTaskId = null;
  let generating = false;
  let genSeq = 0;
  let genAbort = null;
  let lastMountedUrl = '';
  let lastMountedAt = 0;
  let telemetryTimer = null;
  let pollInterval = null;
  let versionNonce = 0;

  const dockEl = () => $('#visualizer-dock');
  const btnEl = () => $('#visualizer-toggle-btn');

  function ensureShell() {
    const dock = dockEl();
    if (!dock || dock.dataset.vizInit) return dock;
    dock.dataset.vizInit = '1';
    dock.innerHTML = `
      <header class="viz-header">
        <div class="viz-title-wrap">
          <span class="viz-sigil" aria-hidden="true">◈</span>
          <div class="viz-title-copy">
            <h2 class="viz-title">LIVE VISUALIZER</h2>
            <p class="viz-subtitle" id="viz-subtitle">Isolated sidecar telemetry dashboard</p>
          </div>
        </div>
        <div class="viz-actions">
          <span class="viz-status-chip" id="viz-status-chip">Ready</span>
          <button type="button" class="button button-secondary viz-regen-btn" id="viz-regen-btn" title="Adapt and regenerate bespoke visualizer for the current task phase">↻ Adapt</button>
          <button type="button" class="icon-button" id="viz-expand-btn" title="Expand or restore visualizer" aria-label="Expand visualizer" aria-pressed="false">⤢</button>
          <button type="button" class="icon-button" id="viz-close-btn" title="Close visualizer" aria-label="Close visualizer">×</button>
        </div>
      </header>
      <div class="viz-live-strip" id="viz-live-strip" aria-live="polite">
        <span class="viz-metric-pill"><span class="viz-metric-label">State</span><strong id="viz-m-state">—</strong></span>
        <span class="viz-metric-pill"><span class="viz-metric-label">Ops</span><strong id="viz-m-ops">0</strong></span>
        <span class="viz-metric-pill"><span class="viz-metric-label">Files</span><strong id="viz-m-files">0</strong></span>
        <span class="viz-metric-pill viz-metric-last"><span class="viz-metric-label">Latest</span><strong id="viz-m-last">Idle</strong></span>
      </div>
      <div class="viz-stage" id="viz-stage">
        <div class="viz-empty" id="viz-empty">
          <p class="viz-empty-title">Live Agent Visualizer</p>
          <p class="viz-empty-copy">Generates an isolated, live-updating HTML/SVG dashboard tailored to what your agent is doing — without polluting the agent’s context.</p>
          <button type="button" class="button button-primary" id="viz-empty-start">◈ Generate Visualizer</button>
        </div>
        <iframe id="viz-iframe" class="viz-iframe hidden" title="Live agent visualizer" sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe>
      </div>
      <div class="viz-presets" id="viz-presets" role="group" aria-label="Quick visualizer layouts">
        <button type="button" class="viz-preset-chip" data-viz-preset="Show a clean vertical execution timeline with live status indicators and tool durations">Timeline</button>
        <button type="button" class="viz-preset-chip" data-viz-preset="Show touched files, edit frequency, and a dependency/module map">Files &amp; Map</button>
        <button type="button" class="viz-preset-chip" data-viz-preset="Show tool call latency breakdown, pass/fail bars, and throughput telemetry">Latency</button>
        <button type="button" class="viz-preset-chip" data-viz-preset="Show an interactive system architecture diagram reflecting the current task">Architecture</button>
      </div>
      <form class="viz-refine-bar" id="viz-refine-form">
        <input type="text" class="input viz-refine-input" id="viz-refine-input" placeholder="Refine visual (e.g. “show dependency graph + pass/fail bars”)" aria-label="Refine live visualizer">
        <button type="submit" class="button button-secondary" id="viz-refine-submit">Refine</button>
      </form>
    `;

    $('#viz-close-btn')?.addEventListener('click', () => close());
    $('#viz-expand-btn')?.addEventListener('click', () => {
      isExpanded = !isExpanded;
      dock.classList.toggle('is-expanded', isExpanded);
      const eb = $('#viz-expand-btn');
      if (eb) {
        eb.setAttribute('aria-pressed', String(isExpanded));
        eb.textContent = isExpanded ? '⤡' : '⤢';
        eb.title = isExpanded ? 'Restore visualizer panel' : 'Expand visualizer';
        eb.setAttribute('aria-label', isExpanded ? 'Restore visualizer panel' : 'Expand visualizer');
      }
    });
    $('#viz-regen-btn')?.addEventListener('click', () => {
      const tid = activeTaskId || selectedId;
      if (tid) generate(tid, '');
    });
    $('#viz-empty-start')?.addEventListener('click', () => {
      const tid = activeTaskId || selectedId;
      if (tid) generate(tid, '');
      else toast('Start or select a task first to visualize it.');
    });
    $('#viz-refine-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('#viz-refine-input');
      const instr = input?.value?.trim() || '';
      const tid = activeTaskId || selectedId;
      if (!tid) { toast('Select a task first.'); return; }
      generate(tid, instr, input);
    });
    $('#viz-presets')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-viz-preset]');
      if (!chip || generating) return;
      const tid = activeTaskId || selectedId;
      if (!tid) { toast('Select a task first.'); return; }
      generate(tid, chip.dataset.vizPreset || '');
    });
    $('#viz-iframe')?.addEventListener('load', () => {
      const iframe = $('#viz-iframe');
      if (iframe?.contentWindow) {
        const activeTheme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
        try { iframe.contentWindow.postMessage({ type: 'g0d:viz', theme: activeTheme }, '*'); } catch {}
      }
      pushTelemetryNow();
    });
    return dock;
  }

  function setStatus(label, busy = false, isError = false) {
    const chip = $('#viz-status-chip');
    if (chip) {
      chip.textContent = label;
      chip.classList.toggle('is-busy', busy);
      chip.classList.toggle('is-error', isError);
    }
    const regen = $('#viz-regen-btn');
    if (regen) regen.disabled = busy;
    const refBtn = $('#viz-refine-submit');
    if (refBtn) refBtn.disabled = busy;
    const refInput = $('#viz-refine-input');
    if (refInput) refInput.disabled = busy;
    $$('#viz-presets .viz-preset-chip').forEach(ch => { ch.disabled = busy; });
    const emptyBtn = $('#viz-empty-start');
    if (emptyBtn) {
      emptyBtn.disabled = busy;
      emptyBtn.textContent = busy ? 'Forging Visualizer…' : '◈ Generate Visualizer';
    }
  }

  function syncButton() {
    const btn = btnEl();
    if (!btn) return;
    btn.classList.toggle('is-open', isOpen);
    btn.setAttribute('aria-pressed', String(isOpen));
  }

  function resetStage() {
    mountedTaskId = null;
    lastMountedUrl = '';
    lastMountedAt = 0;
    const iframe = $('#viz-iframe');
    if (iframe) {
      iframe.classList.add('hidden');
      iframe.removeAttribute('srcdoc');
      iframe.src = 'about:blank';
    }
    $('#viz-empty')?.classList.remove('hidden');
    const sub = $('#viz-subtitle');
    if (sub) sub.textContent = 'Isolated sidecar telemetry dashboard';
  }

  function mountIframe(taskId, vizUrl = null) {
    const iframe = $('#viz-iframe');
    const empty = $('#viz-empty');
    if (!iframe) return;
    versionNonce += 1;
    const base = vizUrl || `/api/tasks/${encodeURIComponent(taskId)}/visualizer`;
    const sep = base.includes('?') ? '&' : '?';
    mountedTaskId = taskId;
    lastMountedUrl = base;
    lastMountedAt = Date.now();
    iframe.removeAttribute('srcdoc');
    iframe.src = `${base}${sep}v=${versionNonce}`;
    iframe.classList.remove('hidden');
    empty?.classList.add('hidden');
  }

  function renderTelemetryStrip(payload) {
    if (!payload || typeof payload !== 'object') return;
    const ops = Object.values(payload.toolCounts || {}).reduce((a, b) => a + Number(b || 0), 0);
    const filesCount = Array.isArray(payload.touchedFiles) ? payload.touchedFiles.length : (Array.isArray(payload.files) ? payload.files.length : 0);
    const recent = Array.isArray(payload.recentEvents) ? payload.recentEvents : [];
    const lastTool = [...recent].reverse().find(ev => ev?.tool);
    const stateText = payload.task?.status || 'active';
    const setEl = (sel, text) => { const el = $(sel); if (el && el.textContent !== text) el.textContent = text; };
    setEl('#viz-m-state', stateText);
    setEl('#viz-m-ops', String(ops));
    setEl('#viz-m-files', String(filesCount));
    setEl('#viz-m-last', lastTool ? `${lastTool.tool}${lastTool.durationMs != null ? ` (${lastTool.durationMs}ms)` : ''}` : (recent.at(-1)?.type || 'Idle'));
    const sub = $('#viz-subtitle');
    if (sub && payload?.task) {
      sub.textContent = `${stateText} · ${ops} ops${payload.metrics ? ' · live metrics' : ''}`;
    }
  }

  async function pushTelemetryNow() {
    if (!isOpen || !activeTaskId) return;
    const tid = activeTaskId;
    try {
      const payload = await api(`/api/tasks/${encodeURIComponent(tid)}/visualizer-telemetry`);
      if (!isOpen || activeTaskId !== tid) return;
      renderTelemetryStrip(payload);
      const iframeNow = $('#viz-iframe');
      if (mountedTaskId === tid && payload && typeof payload === 'object' && iframeNow && !iframeNow.classList.contains('hidden') && iframeNow.contentWindow) {
        const { visualizerUrl: _omitTokenUrl, ...safePayload } = payload;
        const activeTheme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
        iframeNow.contentWindow.postMessage({ ...safePayload, theme: activeTheme, type: 'g0d:viz' }, '*');
      }
    } catch {}
  }

  function scheduleTelemetryPush() {
    if (!isOpen || !activeTaskId) return;
    if (telemetryTimer) return;
    telemetryTimer = setTimeout(() => {
      telemetryTimer = null;
      pushTelemetryNow();
    }, 350);
  }

  async function generate(taskId, instruction = '', refineInputEl = null) {
    if (!taskId) return;
    activeTaskId = taskId;
    if (!isOpen) await open(taskId, { autoGenerate: false });
    if (mountedTaskId && mountedTaskId !== taskId) resetStage();
    genAbort?.abort();
    const ac = new AbortController();
    genAbort = ac;
    const seq = ++genSeq;
    generating = true;
    const savedInstr = instruction;
    if (refineInputEl && savedInstr) refineInputEl.value = '';
    setStatus(instruction ? 'Refining…' : 'Forging…', true, false);
    try {
      const res = await api(`/api/tasks/${encodeURIComponent(taskId)}/visualize`, {
        method: 'POST',
        body: JSON.stringify({ instruction }),
        signal: ac.signal,
      });
      if (seq !== genSeq || !isOpen || activeTaskId !== taskId) return;
      mountIframe(taskId, res?.url || null);
      setStatus(res?.generatedBy && res.generatedBy !== 'deterministic_fallback' ? 'Live · AI' : 'Live', false, false);
    } catch (err) {
      if (err?.name === 'AbortError' || seq !== genSeq) return;
      if (refineInputEl && savedInstr && !refineInputEl.value) refineInputEl.value = savedInstr;
      if (isOpen && activeTaskId === taskId) {
        setStatus('Error', false, true);
        toast(err.message || 'Could not generate visualizer.');
      }
    } finally {
      if (seq === genSeq) {
        generating = false;
        if (genAbort === ac) genAbort = null;
        const regen = $('#viz-regen-btn');
        if (regen) regen.disabled = false;
        const refBtn = $('#viz-refine-submit');
        if (refBtn) refBtn.disabled = false;
        const refInput = $('#viz-refine-input');
        if (refInput) refInput.disabled = false;
        $$('#viz-presets .viz-preset-chip').forEach(ch => { ch.disabled = false; });
        const emptyBtn = $('#viz-empty-start');
        if (emptyBtn) { emptyBtn.disabled = false; emptyBtn.textContent = '◈ Generate Visualizer'; }
      }
    }
  }

  async function open(taskId, { autoGenerate = true, instruction = '' } = {}) {
    const tid = taskId || selectedId;
    if (!tid) {
      toast('Start or select a task to visualize what the agent is doing.');
      return;
    }
    ensureShell();
    closeAllRightDocks({ except: 'visualizer' });

    if (mountedTaskId !== tid) {
      genAbort?.abort();
      genAbort = null;
      genSeq += 1;
      generating = false;
      resetStage();
      setStatus('Ready', false, false);
    }

    activeTaskId = tid;
    isOpen = true;
    dockEl()?.classList.remove('hidden');
    document.body.classList.add('visualizer-open');
    syncButton();

    if (pollInterval) clearInterval(pollInterval);
    pollInterval = setInterval(() => {
      if (isOpen && activeTaskId && selectedData?.task?.id === activeTaskId && ACTIVE.has(selectedData.task.status)) {
        pushTelemetryNow();
      }
    }, 3500);

    if (instruction) {
      await generate(tid, instruction);
      return;
    }

    // Check if a visualizer already exists for this task; if so mount via capability-tokenized URL
    try {
      const tel = await api(`/api/tasks/${encodeURIComponent(tid)}/visualizer-telemetry`);
      if (!isOpen || activeTaskId !== tid) return;
      renderTelemetryStrip(tel);
      if (tel?.visualizerUrl) {
        mountIframe(tid, tel.visualizerUrl);
        setStatus('Live', false, false);
        return;
      }
    } catch {}

    if (!isOpen || activeTaskId !== tid) return;
    if (autoGenerate) {
      await generate(tid, '');
    } else {
      resetStage();
      setStatus('Ready', false, false);
    }
  }

  function close() {
    genAbort?.abort();
    genAbort = null;
    genSeq += 1;
    generating = false;
    isOpen = false;
    isExpanded = false;
    activeTaskId = null;
    resetStage();
    const dock = dockEl();
    if (dock) {
      dock.classList.add('hidden');
      dock.classList.remove('is-expanded');
    }
    const eb = $('#viz-expand-btn');
    if (eb) {
      eb.setAttribute('aria-pressed', 'false');
      eb.textContent = '⤢';
      eb.title = 'Expand visualizer';
      eb.setAttribute('aria-label', 'Expand visualizer');
    }
    document.body.classList.remove('visualizer-open');
    if (pollInterval) { clearInterval(pollInterval); pollInterval = null; }
    if (telemetryTimer) { clearTimeout(telemetryTimer); telemetryTimer = null; }
    syncButton();
  }

  function toggle(taskId) {
    if (isOpen && (!taskId || taskId === activeTaskId)) close();
    else open(taskId || selectedId, { autoGenerate: true });
  }

  function onReadyEvent(taskId, delta) {
    if (isOpen && activeTaskId === taskId && !generating) {
      const nextUrl = delta?.url || `/api/tasks/${encodeURIComponent(taskId)}/visualizer`;
      if (mountedTaskId === taskId && lastMountedUrl === nextUrl && Date.now() - lastMountedAt < 2500) {
        scheduleTelemetryPush();
        return;
      }
      mountIframe(taskId, delta?.url || null);
      setStatus('Live', false, false);
    }
  }

  function onTaskChanged(taskId) {
    if (!isOpen) return;
    if (!taskId) { close(); return; }
    if (taskId !== activeTaskId) {
      open(taskId, { autoGenerate: false });
    }
  }

  $('#visualizer-toggle-btn')?.addEventListener('click', () => toggle(selectedId));
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-open-visualizer]');
    if (!trigger) return;
    event.preventDefault();
    open(selectedId, { autoGenerate: true });
  });
  window.addEventListener('pagehide', close);

  return { open, close, toggle, generate, scheduleTelemetryPush, onReadyEvent, onTaskChanged, isOpen: () => isOpen };
})();

window.addEventListener('godmode:theme-change', (event) => {
  if (window.G0DVisualizer?.isOpen?.()) window.G0DVisualizer.scheduleTelemetryPush?.();
  if (typeof window.renderMermaidToSvg !== 'function') return;
  const baseTheme = event?.detail?.base || document.documentElement?.dataset?.theme || 'dark';
  document.querySelectorAll('.mermaid-inline-block').forEach(blockEl => {
    const codeEl = blockEl.querySelector('pre code');
    const canvasEl = blockEl.querySelector('.mermaid-inline-canvas');
    if (!codeEl || !canvasEl) return;
    const svg = window.renderMermaidToSvg(codeEl.textContent, { theme: baseTheme });
    if (svg) canvasEl.innerHTML = svg;
  });
});

window.G0DApp = Object.freeze({
  getState: () => state,
  getSelectedId: () => selectedId,
  getSelectedData: () => selectedData,
  getPendingProject: () => pendingProject,
  getNewChatDefaults: newConversationDefaults,
  getNewChatProviders: newConversationProviders,
  // Opening a workspace without a selected chat is an explicit navigation
  // choice. A newly created background task must not select itself on refresh.
  preserveChatSelection: () => { if (!selectedId) welcomeRequested = true; },
  updateSelectedTask: (task) => {
    if (selectedData && task && selectedData.task?.id === task.id) {
      selectedData = { ...selectedData, task };
    }
  },
  renderTasks,
  syncEnginePresence,
  triggerGodmodeSurge,
  escapeHTML,
  toast,
  refresh,
  api,
});


if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initializeSession(), { once: true });
} else {
  initializeSession();
}
