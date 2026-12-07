'use strict';

(function initG0DLoops() {
  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const req = (url, opts = {}) => {
    if (typeof window.api === 'function') return window.api(url, opts);
    return fetch(url, {
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
      ...opts,
    }).then(async (r) => {
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      return data;
    });
  };

  let isOpen = false;
  let activeTab = 'dreams'; // 'dreams' | 'schedules' | 'northstar' | 'twin'
  let overview = null;
  let hardwareInfo = null;
  let hardwareLoading = false;
  let pullingModel = '';
  let startingStack = '';
  let connectingModel = '';
  let loadingGgufPath = '';
  let dreamLaunchError = '';
  let setupHighlight = false;
  let customLocalUrlDraft = '';
  let hwAutoScanTimer = null;
  let pollTimer = null;

  // Dream composer state
  let selectedPresetId = 'improve_app';
  let localOnly = false;
  let selectedLocalProviderId = '';
  let selectedCloudProviderId = '';
  let dreamGodmode = true;
  let dreamUltraPlinian = false;
  let pace = 'quiet';
  let maxCycles = 12;
  let maxHoursDraft = '6';
  let maxBudgetDraft = '1';
  let goalDraft = '';
  let creatingDream = false;
  let expandedReportId = null;
  const busyActions = new Set();
  async function runLocked(key, fn) {
    if (busyActions.has(key)) return;
    busyActions.add(key);
    try {
      return await fn();
    } finally {
      busyActions.delete(key);
    }
  }

  // Twin state
  let twinSummaryDraft = null;
  let twinDirectivesDraft = null;
  let twinSuggestions = null;
  let twinBusy = false;

  function rootEl() {
    return document.getElementById('loops-view');
  }

  function syncSidebarNavState() {
    const btn = document.getElementById('loops-sidebar-btn');
    if (btn) btn.classList.toggle('is-active', isOpen);
  }

  function updateSidebarBadge(data) {
    const badge = document.getElementById('loops-edge-badge');
    const btn = document.getElementById('loops-sidebar-btn');
    if (!badge) return;
    const activeCount = Number(data?.activeCount || 0);
    const unreadReports = Number(data?.unreadReports || 0);
    const schedEnabled = Number(data?.schedulesSummary?.enabled || 0);
    if (activeCount > 0) {
      badge.textContent = String(activeCount);
      badge.className = 'loops-nav-badge is-running';
      if (btn) btn.title = `Loops · ${activeCount} running now`;
    } else if (unreadReports > 0) {
      badge.textContent = '☾';
      badge.className = 'loops-nav-badge is-report';
      if (btn) btn.title = `Loops · ${unreadReports} unread Morning Dream Report${unreadReports > 1 ? 's' : ''}`;
    } else if (schedEnabled > 0) {
      badge.textContent = String(schedEnabled);
      badge.className = 'loops-nav-badge';
      if (btn) btn.title = `Loops · ${schedEnabled} scheduled`;
    } else {
      badge.textContent = '';
      badge.className = 'loops-nav-badge hidden';
      if (btn) btn.title = 'Loops — Dreams, Schedules & Autopilot (/loops)';
    }
  }

  let lastHardwareSig = '';
  let hardwareSeq = 0;

  function isUserEditingLoops() {
    const view = rootEl();
    const active = document.activeElement;
    if (!view || !active || !view.contains(active)) return false;
    return active.tagName === 'TEXTAREA'
      || active.tagName === 'SELECT'
      || (active.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(active.type));
  }

  function syncHardwareAutoScan() {
    const needsAutoScan = isOpen && activeTab === 'dreams' && localOnly && !(hardwareInfo?.readyLocalProviders?.length > 0);
    if (needsAutoScan && !hwAutoScanTimer) {
      hwAutoScanTimer = setInterval(() => {
        if (!isOpen || activeTab !== 'dreams' || !localOnly || document.hidden) return;
        if (hardwareInfo?.readyLocalProviders?.length > 0) {
          clearInterval(hwAutoScanTimer);
          hwAutoScanTimer = null;
          return;
        }
        void loadHardware(true, '', true);
      }, 4000);
    } else if (!needsAutoScan && hwAutoScanTimer) {
      clearInterval(hwAutoScanTimer);
      hwAutoScanTimer = null;
    }
  }

  async function loadHardware(force = false, customUrl = '', silent = false) {
    if (silent && hardwareLoading) return;
    if (hardwareInfo && !force) { syncHardwareAutoScan(); return; }
    const seq = ++hardwareSeq;
    hardwareLoading = true;
    if (!silent) render();
    try {
      const urlInputFocused = document.activeElement?.id === 'loops-custom-local-url';
      const queryUrl = silent && urlInputFocused
        ? ''
        : String(customUrl || customLocalUrlDraft || '').trim();
      const params = new URLSearchParams();
      if (queryUrl) params.set('baseUrl', queryUrl);
      if (force && !silent) params.set('refresh', '1');
      const query = params.toString();
      const qs = query ? `?${query}` : '';
      const nextHw = await req(`/api/dreams/hardware${qs}`);
      if (seq !== hardwareSeq) return;
      hardwareInfo = nextHw;
      const readyList = hardwareInfo?.readyLocalProviders || [];
      if (!readyList.some(p => p.id === selectedLocalProviderId)) {
        const readyTop = hardwareInfo?.topPick?.providerId;
        const firstReady = readyList[0]?.id;
        selectedLocalProviderId = readyTop || firstReady || '';
      }
      syncHardwareAutoScan();
      const nextSig = JSON.stringify(hardwareInfo);
      if (silent && (nextSig === lastHardwareSig || isUserEditingLoops())) {
        return;
      }
      lastHardwareSig = nextSig;
      render();
    } catch (err) {
      if (seq !== hardwareSeq) return;
      if (!silent) {
        window.toast?.(err.message || 'Could not probe local hardware.');
        render();
      }
    } finally {
      if (seq === hardwareSeq) {
        hardwareLoading = false;
        if (!silent) render();
      }
    }
  }

  let lastOverviewSig = '';
  let refreshSeq = 0;
  async function refresh({ fromPoll = false } = {}) {
    const seq = ++refreshSeq;
    try {
      const nextOverview = await req('/api/loops/overview');
      if (seq !== refreshSeq) return;
      const nextSig = JSON.stringify(nextOverview);
      overview = nextOverview;
      updateSidebarBadge(overview);
      if (isOpen) {
        if (fromPoll && nextSig === lastOverviewSig) return;
        // Never wipe user typing or steal keyboard focus during background 5s poll
        const view = rootEl();
        const active = document.activeElement;
        const isTextInput = active && (active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || (active.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(active.type)));
        const userEditing = Boolean(fromPoll && view && isTextInput && view.contains(active));
        if (!userEditing) {
          lastOverviewSig = nextSig;
          render();
        }
      } else {
        lastOverviewSig = nextSig;
      }
    } catch {
      // Quietly retry on next poll
    }
  }

  function startPolling() {
    stopPolling();
    pollTimer = setInterval(() => {
      if (isOpen && !document.hidden) void refresh({ fromPoll: true });
    }, 5000);
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function open(tabOrOpts = '') {
    const rawTab = typeof tabOrOpts === 'object' && tabOrOpts !== null ? tabOrOpts.tab : tabOrOpts;
    const normalized = rawTab === 'autopilot' ? 'twin' : rawTab;
    if (normalized && ['dreams', 'schedules', 'northstar', 'twin'].includes(normalized)) {
      activeTab = normalized;
    }
    isOpen = true;
    document.body.classList.add('is-loops-view');
    document.body.classList.remove('is-home-view');
    const view = rootEl();
    if (view) view.classList.remove('hidden');
    document.getElementById('welcome')?.classList.add('hidden');
    document.getElementById('task-workspace')?.classList.add('hidden');
    document.getElementById('initial-loading')?.classList.add('hidden');
    syncSidebarNavState();
    render();
    void refresh();
    if (localOnly) void loadHardware();
    startPolling();
  }

  function close({ silent = false } = {}) {
    if (!isOpen) return;
    isOpen = false;
    document.body.classList.remove('is-loops-view');
    const view = rootEl();
    if (view) view.classList.add('hidden');
    syncSidebarNavState();
    stopPolling();
    if (hwAutoScanTimer) { clearInterval(hwAutoScanTimer); hwAutoScanTimer = null; }
    if (!silent) {
      if (typeof window.returnToWorkspaceFromLoops === 'function') {
        window.returnToWorkspaceFromLoops();
      } else {
        document.getElementById('welcome')?.classList.remove('hidden');
      }
    }
  }

  function formatLocalModelDisplay(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const hfMatch = s.match(/models--([^/]+)--([^/]+)(?:\/snapshots\/[^/]+)?$/);
    if (hfMatch) return `${hfMatch[1]}/${hfMatch[2]}`;
    if (s.startsWith('/') || /^[A-Za-z]:\\/.test(s)) {
      const parts = s.split(/[\\/]+/).filter(Boolean);
      return parts[parts.length - 1] || s;
    }
    return s;
  }

  function formatReadyProviderLabel(p) {
    const label = String(p?.label || '').trim();
    const model = formatLocalModelDisplay(p?.model || p?.id || '');
    if (!label) return model || p?.id || 'Local model';
    if (!model || label.toLowerCase().includes(model.toLowerCase())) return label;
    return `${label} (${model})`;
  }

  function renderLocalHardwareCard() {
    if (!localOnly) return '';
    if (hardwareLoading && !hardwareInfo) {
      return `
        <div class="loops-hw-card">
          <div class="loops-hw-head">
            <strong>Probing local GPU &amp; memory…</strong>
            <span class="loops-pill">Local Only · $0</span>
          </div>
        </div>
      `;
    }
    const hw = hardwareInfo?.hardware;
    const recs = hardwareInfo?.recommendations || [];
    const readyProviders = hardwareInfo?.readyLocalProviders || [];
    const stacks = hardwareInfo?.runningStacks || [];
    const installedStacks = hardwareInfo?.installedStacks || {};
    const discoveredModels = hardwareInfo?.discoveredModels || [];
    const topPick = hardwareInfo?.topPick || recs[0] || null;
    const hasRunningStack = stacks.length > 0;
    const hasReadyModel = readyProviders.length > 0;

    const lmStudioRunning = stacks.some(s => s.id === 'lmstudio');
    const ollamaRunning = stacks.some(s => s.id === 'ollama');
    const engine = hardwareInfo?.localEngine || null;
    const ggufModels = engine?.ggufModels || [];
    const directEngineLimitGb = engine?.limits?.maxModelSizeGb;
    const engineRepairHtml = engine?.managed && engine.enabled !== false ? `
      <div class="loops-direct-gpu">
        <div class="loops-setup-head">
          <div>
            <strong>${engine.externalOverride ? 'Externally configured llama-server' : 'Managed llama-server'}</strong>
            <p class="loops-hw-sub">${esc(engine.error || (engine.externalOverride ? 'The configured executable takes precedence. The managed installation is unchanged.' : 'Repair reinstalls the Homebrew formula and records a new executable fingerprint. A running model must be unloaded first.'))}</p>
          </div>
          <button type="button" class="button button-quiet loops-mini-btn" data-loops-action="open-models-settings">Connect another local provider</button>
          ${engine.canAutoInstallEngine ? `<button type="button" class="button button-secondary loops-mini-btn" data-loops-action="repair-local-engine" ${engine.running || engine.state === 'installing' || engine.state === 'starting' || loadingGgufPath || busyActions.has('repair-local-engine') ? 'disabled' : ''}>Repair Engine (Homebrew)</button>` : ''}
        </div>
      </div>
    ` : '';

    const renderDiscoveredPicker = (models, buttonVariant = 'button-secondary') => {
      if (!models.length) return '';
      const loadedModels = models.filter(m => m.loaded).slice(0, 3);
      const quickButtons = loadedModels.length > 0 ? `
        <div class="loops-step-actions">
          ${loadedModels.map(m => `
            <button type="button" class="button ${buttonVariant} loops-mini-btn" data-loops-connect-model="${esc(m.model)}" data-loops-connect-url="${esc(m.baseUrl)}" data-loops-connect-stack="${esc(m.stackId)}" data-loops-connect-name="${esc(m.stackName)}" title="${esc(m.model)}" ${connectingModel ? 'disabled' : ''}>
              ${connectingModel === m.model ? 'Connecting…' : `Connect ${esc(formatLocalModelDisplay(m.model))} · Loaded`}
            </button>
          `).join('')}
        </div>
      ` : '';
      const selectRow = `
        <div class="loops-custom-url-row">
          <select id="loops-discovered-select" class="loops-custom-url-input" aria-label="Discovered local server models">
            ${models.map((m, idx) => `<option value="${idx}">${esc(formatLocalModelDisplay(m.model))}${m.loaded ? ' · Loaded' : ''} (${esc(m.stackName)})</option>`).join('')}
          </select>
          <button type="button" class="button ${buttonVariant} loops-mini-btn" data-loops-action="connect-discovered-select" ${connectingModel ? 'disabled' : ''}>${connectingModel ? 'Connecting…' : 'Connect'}</button>
        </div>
      `;
      return `${quickButtons}${selectRow}`;
    };

    const customEndpointScannerHtml = `
      <div class="loops-custom-url-row">
        <input type="text" id="loops-custom-local-url" class="loops-custom-url-input" placeholder="Scan any local or LAN URL (e.g. 127.0.0.1:8080, :8081 MLX, :8000 vLLM)" value="${esc(customLocalUrlDraft)}" aria-label="Custom local or OpenAI-compatible server URL">
        <button type="button" class="button button-secondary loops-mini-btn" data-loops-action="scan-custom-url">Scan URL</button>
      </div>
    `;

    const directGpuSectionHtml = engine?.enabled === false ? `
      <div class="loops-drawer-section">
        <div class="loops-drawer-head">
          <div>
            <strong>Direct Local GPU (GGUF)</strong>
            <p class="loops-hw-sub">Disabled — built-in GGUF scanning and loading are off.</p>
          </div>
          <button type="button" class="button button-quiet loops-mini-btn" data-loops-action="toggle-local-engine">Enable</button>
        </div>
      </div>
    ` : (ggufModels.length > 0 || engine?.running) ? `
      <div class="loops-drawer-section">
        <div class="loops-drawer-head">
          <div>
            <strong>Direct Local GPU (GGUF)</strong>
            <p class="loops-hw-sub">${ggufModels.length} GGUF file${ggufModels.length === 1 ? '' : 's'} found · ${esc(directEngineLimitGb ?? 'bounded')} GB limit</p>
          </div>
          <div class="loops-step-actions">
            ${engine?.running ? '<button type="button" class="button button-quiet loops-mini-btn" data-loops-action="stop-local-engine">Unload GPU</button>' : ''}
            <button type="button" class="button button-quiet loops-mini-btn" data-loops-action="toggle-local-engine">Disable</button>
          </div>
        </div>
        <div class="loops-gguf-list">
          ${ggufModels.slice(0, 6).map(m => {
            const isLoaded = engine?.running && engine?.activeModel?.filePath === m.filePath;
            const isLoading = loadingGgufPath === m.filePath;
            return `
              <div class="loops-gguf-row ${isLoaded ? 'is-loaded' : ''}">
                <div class="loops-gguf-meta">
                  <strong>${esc(m.name)}</strong>
                  <span class="loops-hw-sub">${m.sizeGb == null ? 'Size unavailable' : `${esc(m.sizeGb)} GB`} · ${m.source === 'lmstudio' ? 'LM Studio folder' : 'G0DM0D3 folder'}</span>
                </div>
                ${isLoaded
                  ? '<span class="loops-pill is-ok">✓ Loaded</span>'
                  : m.unavailableReason
                    ? `<span class="loops-pill" title="${esc(m.unavailableReason)}">Incomplete shards</span>`
                    : m.withinResourceBudget === false
                      ? `<span class="loops-pill">Exceeds ${esc(directEngineLimitGb ?? 'local')} GB limit</span>`
                      : `<button type="button" class="button button-secondary loops-mini-btn" data-loops-load-gguf="${esc(m.filePath)}" ${loadingGgufPath ? 'disabled' : ''}>${isLoading ? 'Loading…' : 'Load on GPU'}</button>`}
              </div>
            `;
          }).join('')}
        </div>
      </div>
    ` : '';

    const recsGridHtml = `
      <div class="loops-rec-grid">
        ${recs.map((m) => `
          <div class="loops-rec-item ${m.topPick ? 'is-top-pick' : ''}">
            <div class="loops-rec-top">
              <strong class="loops-rec-name">${window.G0DModelIcons ? window.G0DModelIcons.svg(m.ollamaTag || m.id || m.label, { size: 14 }) : ''}<span>${esc(m.label)}</span></strong>
              <span class="loops-rec-size">${esc(m.sizeGb)} GB</span>
            </div>
            <div class="loops-rec-badges">
              ${m.topPick ? '<span class="loops-pill is-gold">★ Top Pick</span>' : ''}
              ${m.ready ? `<span class="loops-pill is-ok">Ready${m.installedStack ? ` · ${esc(m.installedStack)}` : ''}</span>` : ''}
            </div>
            <p class="loops-rec-why">${esc(m.why)}</p>
            <div class="loops-rec-foot">
              ${m.ready && m.providerId
                ? `<button type="button" class="button button-quiet loops-mini-btn" data-loops-select-provider="${esc(m.providerId)}">${selectedLocalProviderId === m.providerId ? '✓ Selected' : 'Use Model'}</button>`
                : m.canApprovePull
                  ? `<button type="button" class="button button-primary loops-mini-btn" data-loops-approve-pull="${esc(m.ollamaTag)}" ${pullingModel ? 'disabled' : ''}>${pullingModel === m.ollamaTag ? 'Pulling via Ollama…' : `Approve &amp; Load (${esc(m.sizeGb)} GB)`}</button>`
                  : `<div class="loops-rec-cmd-row"><code class="loops-rec-cmd">${esc(m.launchHint)}</code><button type="button" class="button button-quiet loops-mini-btn" data-loops-copy="ollama pull ${esc(m.ollamaTag)}">Copy</button></div>`
              }
            </div>
          </div>
        `).join('')}
      </div>
    `;

    const guidedSetupHtml = !hasReadyModel ? `
      <div class="loops-setup-guide ${setupHighlight ? 'is-highlighted' : ''}" id="loops-local-setup">
        <div class="loops-setup-head">
          <div>
            <strong>Connect a local model</strong>
            <p class="loops-hw-sub">Auto-detects Ollama, LM Studio, MLX, llama.cpp, vLLM, SGLang, Jan, or any OpenAI-compatible URL.</p>
          </div>
          <button type="button" class="button button-quiet loops-mini-btn" data-loops-action="switch-hybrid">Use Hybrid Cloud</button>
        </div>
        <ol class="loops-setup-steps">
          <li class="loops-setup-step ${hasRunningStack ? 'is-done' : 'is-active'}">
            <span class="loops-step-num" aria-hidden="true">${hasRunningStack ? '✓' : '1'}</span>
            <div class="loops-step-body">
              <div class="loops-step-title">
                <strong>${hasRunningStack ? `Local server detected (${stacks.map(s => esc(s.name)).join(', ')})` : 'Start any local server or scan a URL'}</strong>
              </div>
              ${!hasRunningStack ? `
                <p class="loops-step-desc">
                  Run <strong>MLX</strong>, <strong>llama.cpp</strong>, <strong>vLLM</strong>, <strong>Ollama</strong>, or <strong>LM Studio</strong> — or scan a custom URL below.
                </p>
                <div class="loops-step-actions">
                  ${installedStacks.lmStudioInstalled
                    ? `<button type="button" class="button button-primary loops-mini-btn" data-loops-start-stack="lmstudio" ${startingStack ? 'disabled' : ''}>${startingStack === 'lmstudio' ? 'Starting LM Studio…' : (installedStacks.lmsCliInstalled ? '▶ Start LM Studio Server' : 'Open LM Studio')}</button>`
                    : ''}
                  ${installedStacks.ollamaInstalled
                    ? `<button type="button" class="button ${installedStacks.lmStudioInstalled ? 'button-secondary' : 'button-primary'} loops-mini-btn" data-loops-start-stack="ollama" ${startingStack ? 'disabled' : ''}>${startingStack === 'ollama' ? 'Starting Ollama…' : '▶ Start Ollama'}</button>`
                    : ''}
                  <button type="button" class="button button-quiet loops-mini-btn" data-loops-action="refresh-hw">Rescan</button>
                  <button type="button" class="button button-quiet loops-mini-btn" data-loops-action="open-local-settings">Settings…</button>
                </div>
                ${customEndpointScannerHtml}
              ` : ''}
            </div>
          </li>
          <li class="loops-setup-step ${hasRunningStack ? 'is-active' : 'is-pending'}">
            <span class="loops-step-num" aria-hidden="true">2</span>
            <div class="loops-step-body">
              <div class="loops-step-title">
                <strong>${discoveredModels.length > 0 ? 'Pick a discovered model' : 'Load or point to a model'}</strong>
              </div>
              ${discoveredModels.length > 0 ? `
                <p class="loops-step-desc">Found ${discoveredModels.length} model${discoveredModels.length === 1 ? '' : 's'} on your local server${stacks.length > 1 ? 's' : ''}:</p>
                ${renderDiscoveredPicker(discoveredModels, 'button-primary')}
              ` : lmStudioRunning && !ollamaRunning ? `
                <p class="loops-step-desc">LM Studio’s server is running on port <code>1234</code>, but no model is loaded yet.</p>
                <div class="loops-step-actions">
                  <button type="button" class="button button-secondary loops-mini-btn" data-loops-action="refresh-hw">Check Loaded Models</button>
                  <button type="button" class="button button-quiet loops-mini-btn" data-loops-action="open-local-settings">Settings…</button>
                </div>
              ` : hasRunningStack && topPick?.canApprovePull ? `
                <p class="loops-step-desc">Pull a recommended model via Ollama:</p>
                <div class="loops-step-actions">
                  <button type="button" class="button button-primary loops-mini-btn" data-loops-approve-pull="${esc(topPick.ollamaTag)}" ${pullingModel ? 'disabled' : ''}>
                    ${pullingModel === topPick.ollamaTag ? `Pulling ${esc(topPick.label)}…` : `Approve &amp; Load ${esc(topPick.label)} (${esc(topPick.sizeGb)} GB)`}
                  </button>
                </div>
              ` : `
                <p class="loops-step-desc">Once any local server is running, its models appear here — or configure an endpoint in Settings.</p>
                <div class="loops-step-actions">
                  <button type="button" class="button button-quiet loops-mini-btn" data-loops-action="open-local-settings">Open Local Models in Settings</button>
                </div>
              `}
            </div>
          </li>
        </ol>
      </div>
    ` : '';

    const moreHintParts = [];
    if (discoveredModels.length > 0) moreHintParts.push(`${discoveredModels.length} on server`);
    if (ggufModels.length > 0) moreHintParts.push(`${ggufModels.length} GGUF`);
    moreHintParts.push('Custom URL');
    const moreSummaryHint = moreHintParts.join(' · ');

    return `
      <div class="loops-hw-card">
        <div class="loops-hw-head">
          <div>
            <strong>${esc(hw?.gpuName || 'Local Hardware')}</strong>
            <p class="loops-hw-sub">
              ${hw ? `${esc(hw.totalRamGb)} GB RAM · ~${esc(hw.usableMemoryGb)} GB budget${hw.freeDiskGb != null ? ` · ${esc(hw.freeDiskGb)} GB free` : ''}${hw.supportsCaffeinate ? ' · Anti-Sleep' : ''}` : 'Local compute only — $0 cloud spend.'}
            </p>
          </div>
          <div class="loops-hw-badges">
            ${hasReadyModel ? '<span class="loops-pill is-ok">✓ Local Ready</span>' : '<span class="loops-pill is-accent">$0 Local Only</span>'}
            <button type="button" class="button button-quiet loops-mini-btn" data-loops-action="refresh-hw">Rescan</button>
          </div>
        </div>

        ${engineRepairHtml}
        ${hasReadyModel ? `
          <label class="loops-field">
            <span>Active Local Model</span>
            <select id="loops-local-provider-select">
              ${readyProviders.map(p => `<option value="${esc(p.id)}" ${p.id === selectedLocalProviderId ? 'selected' : ''}>${esc(formatReadyProviderLabel(p))}</option>`).join('')}
            </select>
          </label>

          <details class="loops-more-models">
            <summary>
              <span>Add or switch local model</span>
              <span class="loops-hw-sub">${esc(moreSummaryHint)}</span>
            </summary>
            <div class="loops-more-body">
              ${discoveredModels.length > 0 ? `
                <div class="loops-drawer-section">
                  <div class="loops-drawer-head">
                    <div>
                      <strong>Running Local Server${stacks.length > 1 ? 's' : ''}</strong>
                      <p class="loops-hw-sub">${discoveredModels.length} additional model${discoveredModels.length === 1 ? '' : 's'} available on ${stacks.map(s => esc(s.name)).join(', ') || 'local endpoints'}</p>
                    </div>
                  </div>
                  ${renderDiscoveredPicker(discoveredModels, 'button-secondary')}
                </div>
              ` : ''}
              ${directGpuSectionHtml}
              <div class="loops-drawer-section">
                <div class="loops-drawer-head">
                  <div>
                    <strong>Scan Custom Endpoint</strong>
                    <p class="loops-hw-sub">Point to any local or LAN OpenAI-compatible server (MLX, llama.cpp, vLLM, SGLang, Ollama, LM Studio).</p>
                  </div>
                </div>
                ${customEndpointScannerHtml}
              </div>
              <details class="loops-rec-disclosure">
                <summary>Suggested models for your hardware</summary>
                ${recsGridHtml}
              </details>
            </div>
          </details>
        ` : `
          ${directGpuSectionHtml}
          ${guidedSetupHtml}
          ${recsGridHtml}
        `}
      </div>
    `;
  }

  function orderedCloudProviders() {
    if (typeof window.getOrderedChatModels === 'function') {
      return window.getOrderedChatModels({ includeCatalog: false });
    }
    const raw = typeof liveProviders === 'function' ? liveProviders() : (typeof state !== 'undefined' && Array.isArray(state?.providers) ? state.providers : []);
    return raw.filter(p => p && p.kind !== 'scripted' && p.available !== false);
  }

  function renderCloudModelRow() {
    if (localOnly) return '';
    const live = orderedCloudProviders();
    if (selectedCloudProviderId && !live.some(p => p.id === selectedCloudProviderId)) {
      selectedCloudProviderId = '';
    }
    const defaultTop = live[0];
    const autoLabel = defaultTop
      ? `Default (${defaultTop.label || defaultTop.id})`
      : 'Default model';
    return `
      <label class="loops-field">
        <span>Dreamer Model</span>
        <select id="loops-cloud-provider-select">
          <option value="" ${!selectedCloudProviderId ? 'selected' : ''}>${esc(autoLabel)}</option>
          ${live.map(p => `<option value="${esc(p.id)}" ${p.id === selectedCloudProviderId ? 'selected' : ''}>${esc(p.label || p.id)}</option>`).join('')}
        </select>
      </label>
    `;
  }

  function renderDreamsTab() {
    const presets = overview?.presets || [];
    const dreams = overview?.dreams || [];
    const activePreset = presets.find(p => p.id === selectedPresetId) || presets[0];

    return `
      <section class="loops-card loops-dream-launcher">
        <div class="loops-card-head">
          <div>
            <h3>☾ Start a Dream Loop</h3>
            <p>Low-overhead overnight hill-climbing with fresh short contexts per cycle and a Morning Dream Report.</p>
          </div>
          <label class="loops-toggle-pill ${localOnly ? 'is-on' : ''}">
            <input type="checkbox" id="loops-local-only" ${localOnly ? 'checked' : ''}>
            <span>Local Only ($0)</span>
          </label>
        </div>

        <div class="loops-preset-row" role="group" aria-label="Dream presets">
          ${presets.map(p => `
            <button type="button" class="loops-preset-btn ${p.id === selectedPresetId ? 'is-selected' : ''}" data-loops-preset="${esc(p.id)}" aria-pressed="${p.id === selectedPresetId ? 'true' : 'false'}" title="${esc(p.description || '')}">
              <span aria-hidden="true">${esc(p.icon)}</span>
              <span>${esc(p.label)}</span>
            </button>
          `).join('')}
        </div>
        ${activePreset?.description ? `<p class="loops-preset-desc">${esc(activePreset.description)}</p>` : ''}

        <label class="loops-field">
          <span>What should GODMODƎ chase while you sleep?</span>
          <textarea id="loops-dream-goal" rows="2" placeholder="${esc(activePreset?.defaultGoal || 'Describe the hill to climb, bug class to hunt, or research direction…')}">${esc(goalDraft)}</textarea>
        </label>

        ${renderLocalHardwareCard()}
        ${renderCloudModelRow()}

        ${dreamLaunchError ? `
          <div class="loops-error-banner" role="alert">
            <span>${esc(dreamLaunchError)}</span>
            <div class="loops-step-actions">
              ${localOnly
                ? '<button type="button" class="button button-secondary loops-mini-btn" data-loops-action="switch-hybrid">Use Hybrid Cloud</button>'
                : '<button type="button" class="button button-primary loops-mini-btn" data-loops-action="open-models-settings">Connect a Model</button><button type="button" class="button button-secondary loops-mini-btn" data-loops-action="enable-local-only">Set up Local Only ($0)</button>'}
              <button type="button" class="button button-quiet loops-mini-btn" data-loops-action="dismiss-dream-error">Dismiss</button>
            </div>
          </div>
        ` : ''}

        <div class="loops-controls-row">
          <div class="loops-control-group">
            <span class="loops-control-label">Pace</span>
            <div class="loops-seg" role="group" aria-label="Dream pace">
              <button type="button" class="loops-seg-btn ${pace === 'quiet' ? 'is-active' : ''}" data-loops-pace="quiet" aria-pressed="${pace === 'quiet' ? 'true' : 'false'}">Quiet</button>
              <button type="button" class="loops-seg-btn ${pace === 'full_send' ? 'is-active' : ''}" data-loops-pace="full_send" aria-pressed="${pace === 'full_send' ? 'true' : 'false'}">Full Send</button>
            </div>
          </div>
          <div class="loops-control-group">
            <span class="loops-control-label">Cycles</span>
            <div class="loops-seg" role="group" aria-label="Max cycles">
              ${[6, 12, 24].map(n => `<button type="button" class="loops-seg-btn ${maxCycles === n ? 'is-active' : ''}" data-loops-cycles="${n}" aria-pressed="${maxCycles === n ? 'true' : 'false'}">${n}</button>`).join('')}
            </div>
          </div>
          <label class="loops-inline-num">
            <span class="loops-control-label">Max hrs</span>
            <input type="number" id="loops-dream-hours" min="0.25" max="24" step="0.5" value="${esc(maxHoursDraft)}" aria-label="Max Dream hours">
          </label>
          ${!localOnly ? `<label class="loops-inline-num"><span class="loops-control-label">Max USD</span><input type="number" id="loops-dream-budget" min="0.1" max="50" step="0.5" value="${esc(maxBudgetDraft)}" aria-label="Max Dream budget in USD"></label>` : ''}
          <label class="loops-toggle-pill ${dreamGodmode ? 'is-on' : ''}" title="Adaptive recovery &amp; automatic model failover if a cycle hits rate limits, errors, or refusals">
            <input type="checkbox" id="loops-dream-godmode" ${dreamGodmode ? 'checked' : ''}>
            <span class="wordmark">GODMODƎ</span>
          </label>
          ${!localOnly ? `<label class="loops-toggle-pill ${dreamUltraPlinian ? 'is-on' : ''}" title="Ultra-Plinian per-cycle domain routing (stacks with GODMODƎ recovery)">
            <input type="checkbox" id="loops-dream-ultraplinian" ${dreamUltraPlinian ? 'checked' : ''}>
            <span>Ultra-Plinian</span>
          </label>` : ''}
          <button type="button" class="button button-primary loops-start-btn" id="loops-start-dream-btn" ${creatingDream ? 'disabled' : ''}>
            ${creatingDream ? 'Starting…' : '☾ Start Dreaming'}
          </button>
        </div>
      </section>

      <section class="loops-list-section">
        <div class="loops-section-head">
          <h4>Dreams (${dreams.length})</h4>
          ${overview?.dreamSummary?.caffeinateActive ? '<span class="loops-pill is-ok">◉ Anti-sleep active</span>' : ''}
        </div>
        ${dreams.length === 0 ? `
          <div class="loops-empty">No Dreams yet. Pick a preset above and click <strong>☾ Start Dreaming</strong> before bed.</div>
        ` : `
          <div class="loops-items">
            ${dreams.map(d => `
              <article class="loops-item ${d.status === 'running' ? 'is-running' : ''}">
                <div class="loops-item-head">
                  <div>
                    <div class="loops-item-title-row">
                      <strong>${esc(d.title)}</strong>
                      <span class="loops-pill is-status-${esc(d.status)}">${esc(d.status)}</span>
                      <span class="loops-pill">${d.localOnly ? '$0 Local' : 'Hybrid'}</span>
                      <span class="loops-pill">${d.pace === 'full_send' ? 'Full Send' : 'Quiet'}</span>
                      ${d.godmode === false ? '<span class="loops-pill">Single Model</span>' : ''}
                      ${d.ultraplinian ? '<span class="loops-pill is-accent">Ultra-Plinian</span>' : ''}
                      ${d.unreadReport ? '<span class="loops-pill is-gold">☾ Morning Report</span>' : ''}
                    </div>
                    <p class="loops-item-meta">Cycle ${esc(d.currentCycle)} / ${esc(d.maxCycles)} · Effort: ${esc(d.effort)}${d.pauseReason ? ` · ${esc(d.pauseReason)}` : ''}</p>
                  </div>
                  <div class="loops-item-actions">
                    ${d.status === 'running'
                      ? `<button type="button" class="button button-quiet loops-mini-btn" data-dream-pause="${esc(d.id)}">Pause</button>`
                      : (d.status !== 'completed'
                        ? `<button type="button" class="button button-quiet loops-mini-btn" data-dream-resume="${esc(d.id)}">Resume</button>`
                        : '')
                    }
                    ${d.morningReport ? `<button type="button" class="button button-quiet loops-mini-btn" data-dream-report="${esc(d.id)}">${expandedReportId === d.id ? 'Hide Report' : 'Morning Report'}</button>` : ''}
                    ${d.lastTaskId ? `<button type="button" class="button button-quiet loops-mini-btn" data-loops-open-task="${esc(d.lastTaskId)}">Open Thread</button>` : ''}
                    <button type="button" class="button button-quiet loops-mini-btn" data-dream-delete="${esc(d.id)}">Delete</button>
                  </div>
                </div>
                ${expandedReportId === d.id && d.morningReport ? `
                  <pre class="loops-report-pre">${esc(d.morningReport)}</pre>
                ` : ''}
              </article>
            `).join('')}
          </div>
        `}
      </section>
    `;
  }

  function renderSchedulesTab() {
    const jobs = overview?.schedules || [];
    return `
      <section class="loops-list-section">
        <div class="loops-section-head">
          <div>
            <h4>Recurring Schedules (${jobs.length})</h4>
            <p class="loops-hw-sub">Cron-scheduled tasks and background Overwatch sweeps.</p>
          </div>
          <button type="button" class="button button-primary loops-mini-btn" data-loops-action="open-schedules-settings">+ New / Manage Schedules</button>
        </div>
        ${jobs.length === 0 ? `
          <div class="loops-empty">No recurring schedules yet. Click <strong>+ New / Manage Schedules</strong> to create a cron job.</div>
        ` : `
          <div class="loops-items">
            ${jobs.map(j => `
              <article class="loops-item">
                <div class="loops-item-head">
                  <div>
                    <div class="loops-item-title-row">
                      <strong>${esc(j.name || j.id)}</strong>
                      <span class="loops-pill ${j.enabled ? 'is-ok' : ''}">${j.enabled ? 'Enabled' : 'Paused'}</span>
                      <span class="loops-pill">${esc(j.expression)}</span>
                    </div>
                    <p class="loops-item-meta">${esc(j.humanSchedule || j.expression)}${j.nextRunAt ? ` · Next: ${esc(new Date(j.nextRunAt).toLocaleString())}` : ''}</p>
                  </div>
                  <div class="loops-item-actions">
                    <button type="button" class="button button-quiet loops-mini-btn" data-sched-toggle="${esc(j.id)}" data-sched-enabled="${j.enabled ? '1' : '0'}">${j.enabled ? 'Pause' : 'Enable'}</button>
                    <button type="button" class="button button-quiet loops-mini-btn" data-sched-run="${esc(j.id)}">Run Now</button>
                  </div>
                </div>
              </article>
            `).join('')}
          </div>
        `}
      </section>
    `;
  }

  function renderNorthStarTab() {
    const runs = overview?.northstar || [];
    return `
      <section class="loops-list-section">
        <div class="loops-section-head">
          <div>
            <h4>★ North Star AutoResearch (${runs.length})</h4>
            <p class="loops-hw-sub">Git-atomic keep-or-revert metric hill climbs in isolated worktrees.</p>
          </div>
          <button type="button" class="button button-primary loops-mini-btn" data-loops-action="open-northstar-settings">Open North Star Studio</button>
        </div>
        ${runs.length === 0 ? `
          <div class="loops-empty">No North Star runs yet. Open North Star Studio to launch a metric-driven git hill climb.</div>
        ` : `
          <div class="loops-items">
            ${runs.map(r => `
              <article class="loops-item ${r.status === 'running' ? 'is-running' : ''}">
                <div class="loops-item-head">
                  <div>
                    <div class="loops-item-title-row">
                      <strong>${esc(r.name || r.id)}</strong>
                      <span class="loops-pill is-status-${esc(r.status)}">${esc(r.status)}</span>
                      ${r.bestMetric != null ? `<span class="loops-pill is-gold">Best: ${esc(r.bestMetric)}</span>` : ''}
                    </div>
                    <p class="loops-item-meta">Iteration ${esc(r.iterations || 0)} / ${esc(r.maxIterations || 0)} · ${esc(r.evalCommand || '')}</p>
                  </div>
                  <div class="loops-item-actions">
                    ${r.status === 'running'
                      ? `<button type="button" class="button button-quiet loops-mini-btn" data-ns-pause="${esc(r.id)}">Pause</button>`
                      : `<button type="button" class="button button-quiet loops-mini-btn" data-ns-resume="${esc(r.id)}">Resume</button>`
                    }
                  </div>
                </div>
              </article>
            `).join('')}
          </div>
        `}
      </section>
    `;
  }

  function renderTwinTab() {
    const twin = overview?.twin || { profile: {} };
    const profile = twin.profile || {};
    const directivesText = (profile.styleDirectives || []).join('\n');
    const autopilots = Array.isArray(overview?.autopilots) ? overview.autopilots : [];
    const activeApCount = autopilots.filter(a => a.autopilot?.active).length;

    const apCardHtml = `
      <section class="loops-card">
        <div class="loops-card-head">
          <div>
            <h3>∞ Conversation Autopilots</h3>
            <p>Right-click any conversation in the sidebar (or type <code>/autopilot</code> or ask your agent) to self-prompt for 1h–12h or until a milestone is met.</p>
          </div>
          <span class="loops-pill ${activeApCount > 0 ? 'is-ok' : ''}">${activeApCount} active</span>
        </div>
        ${!autopilots.length
          ? '<p class="loops-empty">No conversation autopilots configured yet. Right-click any chat in the sidebar → <strong>Autopilot…</strong> to start one.</p>'
          : `<div class="loops-autopilot-list">${autopilots.map(item => {
              const ap = item.autopilot || {};
              const remLabel = typeof window.G0DAutopilot?.formatRemaining === 'function'
                ? window.G0DAutopilot.formatRemaining(ap.expiresAt)
                : '<1m';
              return `<article class="loops-item ${ap.active ? 'is-running' : ''}">
                <div class="loops-item-head">
                  <div class="loops-item-title-row">
                    <strong>${esc(item.title)}</strong>
                    <span class="loops-pill ${ap.active ? 'is-ok' : ''}">${esc(ap.active ? `Running · ${remLabel} left` : ap.status || 'stopped')}</span>
                  </div>
                  <div class="loops-item-actions">
                    <button type="button" class="button button-quiet loops-mini-btn" data-loops-open-task="${esc(item.taskId)}">Open Chat ↗</button>
                    <button type="button" class="button button-quiet loops-mini-btn" data-loops-ap-config="${esc(item.taskId)}">Configure</button>
                    ${ap.active ? `<button type="button" class="button button-secondary loops-mini-btn" data-loops-ap-stop="${esc(item.taskId)}">Stop</button>` : ''}
                  </div>
                </div>
                <p class="loops-item-meta">${esc(ap.milestone || `Time-boxed ${ap.durationMinutes || 60}m continuous improvement loop`)}</p>
                <div class="loops-twin-stats">
                  <span class="loops-pill">Turns: ${esc(ap.turnsCompleted || 0)} / ${esc(ap.maxTurns || 40)}</span>
                  <span class="loops-pill">${ap.useTwin ? '◈ Overseer Twin' : 'Goal Prompter'}</span>
                  ${ap.stopReason ? `<span class="loops-pill">${esc(ap.stopReason)}</span>` : ''}
                </div>
              </article>`;
            }).join('')}</div>`
        }
      </section>
    `;

    return `
      ${apCardHtml}
      <section class="loops-card">
        <div class="loops-card-head">
          <div>
            <h3>◈ Overseer Twin (Prompting Persona)</h3>
            <p>100% local voice &amp; engineering-standards profile learned from your chat history. Powers <strong>Conversation Autopilot</strong> above whenever Twin prompting is enabled, and previews in-voice next prompts below.</p>
          </div>
          <span class="loops-pill ${window.G0DAutopilot?.hasReadyTwinProfile?.(twin) ? 'is-ok' : ''}">${window.G0DAutopilot?.hasReadyTwinProfile?.(twin) ? 'persona ready' : 'not synthesized'}</span>
        </div>

        <div class="loops-controls-row">
          <button type="button" class="button loops-outline-btn loops-mini-btn" data-loops-action="twin-synthesize" ${twinBusy ? 'disabled' : ''}>
            ${twinBusy ? 'Analyzing…' : '✦ Synthesize My Style'}
          </button>
          <span class="loops-pill">Samples: ${esc(profile.sampleCount || 0)}</span>
          <span class="loops-pill">Effort: ${esc(profile.preferredEffort || 'medium')}</span>
          ${(profile.favoriteCommands || []).map(c => `<span class="loops-pill">${esc(c)}</span>`).join('')}
        </div>

        <label class="loops-field">
          <span>Synthesized Persona Summary (editable)</span>
          <textarea id="loops-twin-summary" rows="2">${esc(twinSummaryDraft ?? profile.personaSummary ?? '')}</textarea>
        </label>

        <label class="loops-field">
          <span>Style Directives (one per line)</span>
          <textarea id="loops-twin-directives" rows="4">${esc(twinDirectivesDraft ?? directivesText)}</textarea>
        </label>

        <div class="loops-controls-row">
          <button type="button" class="button button-primary loops-mini-btn" data-loops-action="twin-save">Save Profile</button>
          <button type="button" class="button button-quiet loops-mini-btn" data-loops-action="twin-suggest">Preview Next-Prompt Suggestions</button>
        </div>

        ${twinSuggestions ? `
          <div class="loops-twin-suggestions">
            <strong>In-voice next prompts for "${esc(twinSuggestions.taskTitle)}":</strong>
            ${(twinSuggestions.suggestions || []).map((s, idx) => `
              <div class="loops-twin-sug-item">
                <div>
                  <span class="loops-pill">${esc(s.label)}</span>
                  <p>${esc(s.prompt)}</p>
                </div>
                <button type="button" class="button button-quiet loops-mini-btn" data-twin-copy="${idx}">Copy</button>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </section>
    `;
  }

  function render() {
    const view = rootEl();
    if (!view || !isOpen) return;

    const activeCount = Number(overview?.activeCount || 0);
    const dreamsCount = overview?.dreams?.length || 0;
    const schedCount = overview?.schedules?.length || 0;
    const nsCount = overview?.northstar?.length || 0;

    // Preserve active textarea draft, scrollTop, open disclosures, and focused control across re-renders
    const existingGoal = document.getElementById('loops-dream-goal');
    if (existingGoal) goalDraft = existingGoal.value;
    const prevViewScroll = view.scrollTop || 0;
    const prevBodyScroll = view.querySelector('.loops-body')?.scrollTop || 0;
    const prevReportScroll = view.querySelector('.loops-report-pre')?.scrollTop || 0;
    const prevMoreModelsOpen = Boolean(view.querySelector('.loops-more-models')?.open);
    const prevRecsOpen = Boolean(view.querySelector('.loops-rec-disclosure')?.open);
    let restoreFocusSelector = '';
    const activeEl = document.activeElement;
    if (activeEl && view.contains(activeEl)) {
      if (activeEl.id) restoreFocusSelector = `#${CSS.escape(activeEl.id)}`;
      else if (activeEl.dataset?.loopsTab) restoreFocusSelector = `[data-loops-tab="${CSS.escape(activeEl.dataset.loopsTab)}"]`;
      else if (activeEl.dataset?.loopsPreset) restoreFocusSelector = `[data-loops-preset="${CSS.escape(activeEl.dataset.loopsPreset)}"]`;
      else if (activeEl.dataset?.loopsPace) restoreFocusSelector = `[data-loops-pace="${CSS.escape(activeEl.dataset.loopsPace)}"]`;
      else if (activeEl.dataset?.loopsCycles) restoreFocusSelector = `[data-loops-cycles="${CSS.escape(activeEl.dataset.loopsCycles)}"]`;
      else if (activeEl.dataset?.dreamPause) restoreFocusSelector = `[data-dream-pause="${CSS.escape(activeEl.dataset.dreamPause)}"], [data-dream-resume="${CSS.escape(activeEl.dataset.dreamPause)}"]`;
      else if (activeEl.dataset?.dreamResume) restoreFocusSelector = `[data-dream-resume="${CSS.escape(activeEl.dataset.dreamResume)}"], [data-dream-pause="${CSS.escape(activeEl.dataset.dreamResume)}"]`;
      else if (activeEl.dataset?.dreamReport) restoreFocusSelector = `[data-dream-report="${CSS.escape(activeEl.dataset.dreamReport)}"]`;
      else if (activeEl.dataset?.schedToggle) restoreFocusSelector = `[data-sched-toggle="${CSS.escape(activeEl.dataset.schedToggle)}"]`;
      else if (activeEl.dataset?.schedRun) restoreFocusSelector = `[data-sched-run="${CSS.escape(activeEl.dataset.schedRun)}"]`;
      else if (activeEl.dataset?.nsPause) restoreFocusSelector = `[data-ns-pause="${CSS.escape(activeEl.dataset.nsPause)}"], [data-ns-resume="${CSS.escape(activeEl.dataset.nsPause)}"]`;
      else if (activeEl.dataset?.nsResume) restoreFocusSelector = `[data-ns-resume="${CSS.escape(activeEl.dataset.nsResume)}"], [data-ns-pause="${CSS.escape(activeEl.dataset.nsResume)}"]`;
    }

    view.innerHTML = `
      <div class="loops-shell">
        <header class="loops-header">
          <div>
            <h2>∞ Loops</h2>
            <p class="loops-sub">${activeCount > 0 ? `${activeCount} active right now` : 'Quiet — spin up an overnight Dream, schedule, or Autopilot loop.'}</p>
          </div>
          <div class="loops-header-actions">
            ${activeCount > 0 ? '<button type="button" class="button button-quiet loops-kill-btn" data-loops-action="pause-all">Pause All</button>' : ''}
            <button type="button" class="button button-quiet" data-loops-action="close-loops">← Back to Chat</button>
          </div>
        </header>

        <nav class="loops-tabs" role="tablist" aria-label="Loops sections">
          <button type="button" role="tab" id="loops-tab-dreams" aria-controls="loops-tabpanel" aria-selected="${activeTab === 'dreams'}" tabindex="${activeTab === 'dreams' ? '0' : '-1'}" class="loops-tab ${activeTab === 'dreams' ? 'is-active' : ''}" data-loops-tab="dreams">☾ Dreams <span class="loops-tab-count">${dreamsCount}</span></button>
          <button type="button" role="tab" id="loops-tab-schedules" aria-controls="loops-tabpanel" aria-selected="${activeTab === 'schedules'}" tabindex="${activeTab === 'schedules' ? '0' : '-1'}" class="loops-tab ${activeTab === 'schedules' ? 'is-active' : ''}" data-loops-tab="schedules">Schedules <span class="loops-tab-count">${schedCount}</span></button>
          <button type="button" role="tab" id="loops-tab-northstar" aria-controls="loops-tabpanel" aria-selected="${activeTab === 'northstar'}" tabindex="${activeTab === 'northstar' ? '0' : '-1'}" class="loops-tab ${activeTab === 'northstar' ? 'is-active' : ''}" data-loops-tab="northstar">★ North Star <span class="loops-tab-count">${nsCount}</span></button>
          <button type="button" role="tab" id="loops-tab-twin" aria-controls="loops-tabpanel" aria-selected="${activeTab === 'twin'}" tabindex="${activeTab === 'twin' ? '0' : '-1'}" class="loops-tab ${activeTab === 'twin' ? 'is-active' : ''}" data-loops-tab="twin">◈ Autopilot</button>
        </nav>

        <div class="loops-body" id="loops-tabpanel" role="tabpanel" aria-labelledby="loops-tab-${esc(activeTab)}">
          ${activeTab === 'dreams' ? renderDreamsTab() : ''}
          ${activeTab === 'schedules' ? renderSchedulesTab() : ''}
          ${activeTab === 'northstar' ? renderNorthStarTab() : ''}
          ${activeTab === 'twin' ? renderTwinTab() : ''}
        </div>
      </div>
    `;
    if (prevViewScroll > 0) view.scrollTop = prevViewScroll;
    const newBody = view.querySelector('.loops-body');
    if (newBody && prevBodyScroll > 0) newBody.scrollTop = prevBodyScroll;
    const newReport = view.querySelector('.loops-report-pre');
    if (newReport && prevReportScroll > 0) newReport.scrollTop = prevReportScroll;
    if (prevMoreModelsOpen) {
      const moreEl = view.querySelector('.loops-more-models');
      if (moreEl) moreEl.open = true;
    }
    if (prevRecsOpen) {
      const recEl = view.querySelector('.loops-rec-disclosure');
      if (recEl) recEl.open = true;
    }
    if (restoreFocusSelector) {
      view.querySelector(restoreFocusSelector)?.focus({ preventScroll: true });
    }
  }

  document.addEventListener('keydown', (event) => {
    const view = rootEl();
    if (!view || !isOpen || !view.contains(event.target)) return;
    const tab = event.target.closest?.('.loops-tab[role="tab"]');
    if (!tab) return;
    const tabs = [...view.querySelectorAll('.loops-tab[role="tab"]')];
    const idx = tabs.indexOf(tab);
    if (idx < 0) return;
    let nextIdx = -1;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx >= 0) {
      event.preventDefault();
      const nextTab = tabs[nextIdx];
      activeTab = nextTab.dataset.loopsTab || activeTab;
      render();
      view.querySelector(`[data-loops-tab="${CSS.escape(activeTab)}"]`)?.focus();
    }
  });

  document.addEventListener('change', (event) => {
    const view = rootEl();
    if (!view || !view.contains(event.target)) return;
    if (event.target.id === 'loops-local-only') {
      localOnly = Boolean(event.target.checked);
      dreamLaunchError = '';
      setupHighlight = false;
      render();
      if (localOnly) void loadHardware();
      else syncHardwareAutoScan();
    } else if (event.target.id === 'loops-local-provider-select') {
      selectedLocalProviderId = event.target.value;
      dreamLaunchError = '';
    } else if (event.target.id === 'loops-cloud-provider-select') {
      selectedCloudProviderId = event.target.value;
      dreamLaunchError = '';
    } else if (event.target.id === 'loops-dream-godmode') {
      dreamGodmode = Boolean(event.target.checked);
      render();
    } else if (event.target.id === 'loops-dream-ultraplinian') {
      dreamUltraPlinian = Boolean(event.target.checked);
      render();
    }
  });

  document.addEventListener('input', (event) => {
    if (event.target?.id === 'loops-dream-goal') {
      goalDraft = event.target.value;
    } else if (event.target?.id === 'loops-dream-hours') {
      maxHoursDraft = event.target.value;
    } else if (event.target?.id === 'loops-dream-budget') {
      maxBudgetDraft = event.target.value;
    } else if (event.target?.id === 'loops-custom-local-url') {
      customLocalUrlDraft = event.target.value;
    } else if (event.target?.id === 'loops-twin-summary') {
      twinSummaryDraft = event.target.value;
    } else if (event.target?.id === 'loops-twin-directives') {
      twinDirectivesDraft = event.target.value;
    }
  });

  document.addEventListener('click', async (event) => {
    const view = rootEl();
    if (!view || !view.contains(event.target)) return;

    const tabBtn = event.target.closest('[data-loops-tab]');
    if (tabBtn) {
      activeTab = tabBtn.dataset.loopsTab;
      syncHardwareAutoScan();
      render();
      return;
    }

    const presetBtn = event.target.closest('[data-loops-preset]');
    if (presetBtn) {
      selectedPresetId = presetBtn.dataset.loopsPreset;
      render();
      return;
    }

    const paceBtn = event.target.closest('[data-loops-pace]');
    if (paceBtn) {
      pace = paceBtn.dataset.loopsPace;
      render();
      return;
    }

    const cyclesBtn = event.target.closest('[data-loops-cycles]');
    if (cyclesBtn) {
      maxCycles = Number(cyclesBtn.dataset.loopsCycles) || 12;
      render();
      return;
    }

    const selProvBtn = event.target.closest('[data-loops-select-provider]');
    if (selProvBtn) {
      selectedLocalProviderId = selProvBtn.dataset.loopsSelectProvider;
      render();
      return;
    }

    const pullBtn = event.target.closest('[data-loops-approve-pull]');
    if (pullBtn) {
      if (pullingModel) return;
      const model = pullBtn.dataset.loopsApprovePull;
      pullingModel = model;
      render();
      try {
        const res = await req('/api/dreams/local/approve-load', {
          method: 'POST',
          body: JSON.stringify({ model, approved: true }),
        });
        if (res?.provider?.id) selectedLocalProviderId = res.provider.id;
        window.toast?.(`Loaded ${model} locally — ready for $0 overnight dreaming.`);
        await loadHardware(true);
      } catch (err) {
        window.toast?.(err.message || `Could not pull ${model}.`);
      } finally {
        pullingModel = '';
        render();
      }
      return;
    }

    const copyBtn = event.target.closest('[data-loops-copy]');
    if (copyBtn) {
      const cmd = copyBtn.dataset.loopsCopy || '';
      if (cmd && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(cmd).then(
          () => window.toast?.(`Copied: ${cmd}`),
          () => window.toast?.(cmd)
        );
      } else if (cmd) {
        window.toast?.(cmd);
      }
      return;
    }

    const startStackBtn = event.target.closest('[data-loops-start-stack]');
    if (startStackBtn) {
      if (startingStack) return;
      const stack = startStackBtn.dataset.loopsStartStack;
      startingStack = stack;
      dreamLaunchError = '';
      render();
      try {
        const res = await req('/api/dreams/local/start-stack', {
          method: 'POST',
          body: JSON.stringify({ stack }),
        });
        if (res?.recommendation) {
          hardwareInfo = res.recommendation;
          lastHardwareSig = JSON.stringify(hardwareInfo);
          const readyList = hardwareInfo?.readyLocalProviders || [];
          if (!readyList.some(p => p.id === selectedLocalProviderId)) {
            selectedLocalProviderId = readyList[0]?.id || '';
          }
          syncHardwareAutoScan();
        }
        if (stack === 'ollama') {
          window.toast?.(res?.reachable ? 'Ollama is running! Pick or connect a model below.' : 'Launched Ollama — click Rescan in a few seconds.');
        } else {
          window.toast?.('Opened LM Studio — enable its Local Server, then click Rescan.');
        }
      } catch (err) {
        dreamLaunchError = err.message || `Could not start ${stack}.`;
        window.toast?.(dreamLaunchError);
      } finally {
        startingStack = '';
        render();
      }
      return;
    }

    const connectDiscoveredModel = async ({ model, baseUrl, stackId, stackName }) => {
      if (connectingModel || !model) return;
      connectingModel = model;
      dreamLaunchError = '';
      render();
      try {
        const res = await req('/api/dreams/local/connect-model', {
          method: 'POST',
          body: JSON.stringify({ model, baseUrl, stackId, stackName }),
        });
        const newId = res?.registered?.[0] || res?.provider?.id || '';
        if (newId) selectedLocalProviderId = newId;
        setupHighlight = false;
        window.toast?.(`Connected ${model} — ready for $0 Local-Only Dreaming!`);
        await loadHardware(true, customLocalUrlDraft);
      } catch (err) {
        dreamLaunchError = err.message || `Could not connect ${model}.`;
        window.toast?.(dreamLaunchError);
      } finally {
        connectingModel = '';
        render();
      }
    };

    const normalizeCustomScanUrl = (raw) => {
      const s = String(raw || '').trim();
      if (!s) return '';
      if (/^:\d{2,5}(\/.*)?$/.test(s)) return `http://127.0.0.1${s}`;
      if (/^\d{2,5}$/.test(s)) return `http://127.0.0.1:${s}/v1`;
      if (!/^https?:\/\//i.test(s)) return `http://${s}`;
      return s;
    };

    const connectBtn = event.target.closest('[data-loops-connect-model]');
    if (connectBtn) {
      await connectDiscoveredModel({
        model: connectBtn.dataset.loopsConnectModel,
        baseUrl: connectBtn.dataset.loopsConnectUrl,
        stackId: connectBtn.dataset.loopsConnectStack,
        stackName: connectBtn.dataset.loopsConnectName,
      });
      return;
    }

    const loadGgufBtn = event.target.closest('[data-loops-load-gguf]');
    if (loadGgufBtn) {
      if (loadingGgufPath) return;
      const modelPath = loadGgufBtn.dataset.loopsLoadGguf;
      loadingGgufPath = modelPath;
      dreamLaunchError = '';
      render();
      try {
        window.toast?.('Loading GGUF model directly onto your local GPU…');
        const res = await req('/api/local-engine/start', {
          method: 'POST',
          body: JSON.stringify({ modelPath }),
        });
        if (res?.providerId) selectedLocalProviderId = res.providerId;
        setupHighlight = false;
        window.toast?.(`⚡ Loaded ${res?.engine?.activeModel?.name || 'model'} on local GPU — ready to Dream!`);
        await loadHardware(true);
      } catch (err) {
        dreamLaunchError = err.message || 'Could not load local GGUF model on GPU.';
        window.toast?.(dreamLaunchError);
      } finally {
        loadingGgufPath = '';
        render();
      }
      return;
    }

    const actionBtn = event.target.closest('[data-loops-action]');
    if (actionBtn) {
      const act = actionBtn.dataset.loopsAction;
      if (act === 'repair-local-engine') {
        await runLocked('repair-local-engine', async () => {
          render();
          try {
            await req('/api/local-engine/install', { method: 'POST', body: '{}' });
            dreamLaunchError = '';
            window.toast?.('Managed llama-server verified.');
            await loadHardware(true);
          } catch (err) {
            dreamLaunchError = err.message || 'Could not repair managed llama-server.';
            window.toast?.(dreamLaunchError);
            await loadHardware(true);
          }
        });
        render();
        return;
      }
      if (act === 'stop-local-engine') {
        await runLocked('stop-local-engine', async () => {
          try {
            await req('/api/local-engine/stop', { method: 'POST', body: '{}' });
            window.toast?.('Unloaded local GPU engine.');
            await loadHardware(true);
          } catch (err) {
            window.toast?.(err.message || 'Could not unload local GPU engine.');
          }
        });
        return;
      }
      if (act === 'switch-hybrid') {
        localOnly = false;
        dreamLaunchError = '';
        setupHighlight = false;
        syncHardwareAutoScan();
        render();
        return;
      }
      if (act === 'enable-local-only') {
        localOnly = true;
        dreamLaunchError = '';
        setupHighlight = true;
        render();
        void loadHardware(true);
        return;
      }
      if (act === 'dismiss-dream-error') {
        dreamLaunchError = '';
        render();
        return;
      }
      if (act === 'open-local-settings' || act === 'open-models-settings') {
        window.openSettings?.('models');
        return;
      }
      if (act === 'connect-discovered-select') {
        const sel = document.getElementById('loops-discovered-select');
        const idx = Number(sel?.value);
        const picked = Number.isInteger(idx) ? (hardwareInfo?.discoveredModels || [])[idx] : null;
        if (picked) {
          await connectDiscoveredModel(picked);
        }
        return;
      }
      if (act === 'scan-custom-url') {
        const input = document.getElementById('loops-custom-local-url');
        customLocalUrlDraft = normalizeCustomScanUrl(input?.value || customLocalUrlDraft);
        await loadHardware(true, customLocalUrlDraft);
        const found = hardwareInfo?.discoveredModels?.length || 0;
        const ready = hardwareInfo?.readyLocalProviders?.length || 0;
        window.toast?.(
          found > 0
            ? `Found ${found} model${found === 1 ? '' : 's'} — click Connect below!`
            : ready > 0
              ? 'Server scanned — your model is already in Active Local Model above.'
              : 'No reachable server at that URL yet. Make sure the local server is running.'
        );
        return;
      }
    }

    if (event.target.closest('#loops-start-dream-btn')) {
      if (creatingDream) return;
      const presets = overview?.presets || [];
      const activePreset = presets.find(p => p.id === selectedPresetId) || presets[0];
      const goal = (document.getElementById('loops-dream-goal')?.value || goalDraft || activePreset?.defaultGoal || '').trim();
      if (!goal) {
        window.toast?.('Enter a goal for your Dream loop.');
        return;
      }
      creatingDream = true;
      dreamLaunchError = '';
      render();
      try {
        if (localOnly) {
          if (!hardwareInfo) await loadHardware(true);
          const readyCount = hardwareInfo?.readyLocalProviders?.length || 0;
          if (readyCount === 0) {
            setupHighlight = true;
            dreamLaunchError = 'Finish setting up a local model above to run a $0 Local-Only Dream — or switch to Hybrid Cloud.';
            document.getElementById('loops-local-setup')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            window.toast?.('Follow the quick Local-Only setup steps above to connect a local model.');
            return;
          }
        }
        const maxHours = Math.max(0.25, Math.min(24, Number(document.getElementById('loops-dream-hours')?.value || maxHoursDraft) || 6));
        const maxBudgetUsd = localOnly ? 0 : Math.max(0.1, Math.min(50, Number(document.getElementById('loops-dream-budget')?.value || maxBudgetDraft) || 1.0));
        const effectiveCloudProviderId = selectedCloudProviderId || orderedCloudProviders()[0]?.id || '';
        await req('/api/dreams', {
          method: 'POST',
          body: JSON.stringify({
            presetId: selectedPresetId,
            goal,
            localOnly,
            providerId: localOnly ? selectedLocalProviderId : effectiveCloudProviderId,
            godmode: dreamGodmode,
            ultraplinian: !localOnly && dreamUltraPlinian,
            pace,
            maxCycles,
            maxHours,
            maxBudgetUsd,
            autoStart: true,
          }),
        });
        goalDraft = '';
        setupHighlight = false;
        window.toast?.(localOnly ? '☾ Local-Only Dream started ($0).' : '☾ Dream Loop started.');
        await refresh();
      } catch (err) {
        dreamLaunchError = err.message || 'Could not start Dream.';
        if (localOnly) {
          setupHighlight = true;
          void loadHardware(true);
        }
        window.toast?.(dreamLaunchError);
      } finally {
        creatingDream = false;
        render();
      }
      return;
    }

    const pauseDreamId = event.target.closest('[data-dream-pause]')?.dataset.dreamPause;
    if (pauseDreamId) {
      await runLocked(`dream:${pauseDreamId}`, async () => {
        await req(`/api/dreams/${encodeURIComponent(pauseDreamId)}/pause`, { method: 'POST', body: '{}' }).catch(e => window.toast?.(e.message));
        await refresh();
      });
      return;
    }

    const resumeDreamId = event.target.closest('[data-dream-resume]')?.dataset.dreamResume;
    if (resumeDreamId) {
      await runLocked(`dream:${resumeDreamId}`, async () => {
        await req(`/api/dreams/${encodeURIComponent(resumeDreamId)}/resume`, { method: 'POST', body: '{}' }).catch(e => window.toast?.(e.message));
        await refresh();
      });
      return;
    }

    const reportDreamId = event.target.closest('[data-dream-report]')?.dataset.dreamReport;
    if (reportDreamId) {
      expandedReportId = expandedReportId === reportDreamId ? null : reportDreamId;
      render();
      await runLocked(`report:${reportDreamId}`, async () => {
        await req(`/api/dreams/${encodeURIComponent(reportDreamId)}/read-report`, { method: 'POST', body: '{}' }).catch(() => {});
        await refresh();
      });
      return;
    }

    const delDreamId = event.target.closest('[data-dream-delete]')?.dataset.dreamDelete;
    if (delDreamId) {
      await runLocked(`dream:${delDreamId}`, async () => {
        const dreamList = Array.isArray(overview?.dreams) ? overview.dreams : (overview?.dreams?.items || []);
        const targetDream = dreamList.find(d => d.id === delDreamId);
        const ok = typeof window.confirmAction === 'function'
          ? await window.confirmAction({ title: 'Delete Dream?', message: `Permanently delete "${targetDream?.title || 'this Dream'}" and its Morning Report?`, confirmLabel: 'Delete', danger: true })
          : window.confirm(`Permanently delete "${targetDream?.title || 'this Dream'}" and its Morning Report?`);
        if (!ok) return;
        try {
          await req(`/api/dreams/${encodeURIComponent(delDreamId)}`, { method: 'DELETE', body: '{}' });
          if (expandedReportId === delDreamId) expandedReportId = null;
          window.toast?.('Dream deleted.');
          await refresh();
        } catch (e) {
          window.toast?.(e?.message || 'Could not delete Dream.');
        }
      });
      return;
    }

    const openTaskId = event.target.closest('[data-loops-open-task]')?.dataset.loopsOpenTask;
    if (openTaskId) {
      close({ silent: true });
      window.openTaskFromLoops?.(openTaskId);
      return;
    }

    const apConfigTaskId = event.target.closest('[data-loops-ap-config]')?.dataset.loopsApConfig;
    if (apConfigTaskId) {
      window.G0DAutopilot?.open?.(apConfigTaskId);
      return;
    }

    const apStopTaskId = event.target.closest('[data-loops-ap-stop]')?.dataset.loopsApStop;
    if (apStopTaskId) {
      await runLocked(`ap-stop:${apStopTaskId}`, async () => {
        if (typeof window.G0DAutopilot?.stop === 'function') {
          await window.G0DAutopilot.stop(apStopTaskId);
        } else {
          await req(`/api/tasks/${encodeURIComponent(apStopTaskId)}/autopilot`, { method: 'DELETE', body: '{}' }).catch(e => window.toast?.(e.message));
          window.toast?.('Conversation Autopilot stopped.');
          await refresh();
        }
      });
      return;
    }

    const schedToggleBtn = event.target.closest('[data-sched-toggle]');
    if (schedToggleBtn) {
      const id = schedToggleBtn.dataset.schedToggle;
      const enabled = schedToggleBtn.dataset.schedEnabled === '1';
      await runLocked(`sched:${id}`, async () => {
        await req(`/api/schedules/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ enabled: !enabled }) }).catch(e => window.toast?.(e.message));
        await refresh();
      });
      return;
    }

    const schedRunId = event.target.closest('[data-sched-run]')?.dataset.schedRun;
    if (schedRunId) {
      await runLocked(`sched-run:${schedRunId}`, async () => {
        try {
          await req(`/api/schedules/${encodeURIComponent(schedRunId)}/run`, { method: 'POST', body: '{}' });
          window.toast?.('Scheduled job triggered.');
          await refresh();
        } catch (e) {
          window.toast?.(e?.message || 'Could not trigger scheduled job.');
        }
      });
      return;
    }

    const nsPauseId = event.target.closest('[data-ns-pause]')?.dataset.nsPause;
    if (nsPauseId) {
      await runLocked(`ns:${nsPauseId}`, async () => {
        await req(`/api/northstar/${encodeURIComponent(nsPauseId)}/pause`, { method: 'POST', body: '{}' }).catch(e => window.toast?.(e.message));
        await refresh();
      });
      return;
    }

    const nsResumeId = event.target.closest('[data-ns-resume]')?.dataset.nsResume;
    if (nsResumeId) {
      await runLocked(`ns:${nsResumeId}`, async () => {
        await req(`/api/northstar/${encodeURIComponent(nsResumeId)}/resume`, { method: 'POST', body: '{}' }).catch(e => window.toast?.(e.message));
        await refresh();
      });
      return;
    }

    const twinCopyIdx = event.target.closest('[data-twin-copy]')?.dataset.twinCopy;
    if (twinCopyIdx !== undefined) {
      const text = twinSuggestions?.suggestions?.[Number(twinCopyIdx)]?.prompt || '';
      if (text && navigator.clipboard) {
        try {
          await navigator.clipboard.writeText(text);
          window.toast?.('Copied Twin prompt suggestion.');
        } catch {
          window.toast?.('Could not access clipboard.');
        }
      }
      return;
    }

    const action = event.target.closest('[data-loops-action]')?.dataset.loopsAction;
    if (action === 'close-loops') {
      close();
    } else if (action === 'pause-all') {
      await runLocked('pause-all', async () => {
        try {
          await req('/api/loops/pause-all', { method: 'POST', body: '{}' });
          window.toast?.('Paused all active Loops.');
          await refresh();
        } catch (e) {
          window.toast?.(e?.message || 'Could not pause active Loops.');
        }
      });
    } else if (action === 'refresh-hw') {
      await loadHardware(true, customLocalUrlDraft);
    } else if (action === 'toggle-local-engine') {
      await runLocked('toggle-local-engine', async () => {
        try {
          const enabled = hardwareInfo?.localEngine?.enabled === false;
          await req('/api/local-engine/settings', { method: 'PATCH', body: JSON.stringify({ enabled }) });
          window.toast?.(enabled ? 'Direct local model loading enabled.' : 'Direct local model loading disabled and model unloaded.');
          await loadHardware(true);
        } catch (err) {
          window.toast?.(err.message || 'Could not change direct local model loading.');
        }
      });
    } else if (action === 'open-schedules-settings') {
      window.openSettingsFromLoops?.('schedules');
    } else if (action === 'open-northstar-settings') {
      window.openSettingsFromLoops?.('schedules');
    } else if (action === 'twin-synthesize') {
      if (twinBusy) return;
      twinBusy = true;
      render();
      try {
        const res = await req('/api/twin/synthesize', { method: 'POST', body: '{}' });
        if (res?.twin) window.G0DAutopilot?.syncTwinState?.(res.twin);
        twinSummaryDraft = null; twinDirectivesDraft = null;
        window.toast?.('Synthesized your local prompting style.');
        await refresh();
      } catch (err) {
        window.toast?.(err.message || 'Could not synthesize style.');
      } finally {
        twinBusy = false;
        render();
      }
    } else if (action === 'twin-save') {
      await runLocked('twin-save', async () => {
        const summary = document.getElementById('loops-twin-summary')?.value || '';
        const directives = (document.getElementById('loops-twin-directives')?.value || '')
          .split(/\r?\n/)
          .map(s => s.trim())
          .filter(Boolean);
        try {
          const res = await req('/api/twin', {
            method: 'PATCH',
            body: JSON.stringify({
              profile: { personaSummary: summary, styleDirectives: directives },
            }),
          });
          if (res?.twin) window.G0DAutopilot?.syncTwinState?.(res.twin);
          twinSummaryDraft = null; twinDirectivesDraft = null;
          window.toast?.('Saved Overseer Twin profile.');
          await refresh();
        } catch (err) {
          window.toast?.(err?.message || 'Could not save Overseer Twin profile.');
        }
      });
    } else if (action === 'twin-suggest') {
      await runLocked('twin-suggest', async () => {
        try {
          twinSuggestions = await req('/api/twin/suggest', { method: 'POST', body: JSON.stringify({}) });
          render();
        } catch (err) {
          window.toast?.(err.message || 'Could not generate suggestions.');
        }
      });
    }
  });

  window.G0DLoops = {
    open,
    close,
    refresh,
    updateSidebarBadge,
    isOpen: () => isOpen,
  };
})();
