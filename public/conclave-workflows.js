(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let host = null;
  let preset = null;
  let presets = [];
  let savedSetups = {};
  let providers = [];
  let assignments = {};
  let positions = {};
  let guided = true;
  let loadError = '';
  let loading = false;
  let generation = 0;
  let resizeObserver = null;

  function selectPreset(id) {
    if (preset) savedSetups[preset.id] = { assignments, positions };
    preset = presets.find(p => p.id === id) || presets[0];
    if (!preset) return;
    const saved = savedSetups[preset.id];
    assignments = saved?.assignments || {};
    positions = saved?.positions || Object.fromEntries(preset.slots.map(s => [s.id, s.position]));
  }

  function setMode(value) {
    guided = value;
    host?.closest('.conclave-standby-bar')?.classList.toggle('clp-guided', guided);
    render();
  }

  function drawEdges() {
    const graph = host?.querySelector('.cwf-graph');
    const svg = graph?.querySelector('svg');
    if (!svg || !preset) return;
    const box = graph.getBoundingClientRect();
    if (!box.width || !box.height) return;
    svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    svg.querySelectorAll(':scope > path').forEach(p => p.remove());
    for (const [from, to] of preset.edges) {
      const a = graph.querySelector(`[data-workflow-slot="${from}"]`).getBoundingClientRect();
      const b = graph.querySelector(`[data-workflow-slot="${to}"]`).getBoundingClientRect();
      const ax = a.x + a.width / 2 - box.x, ay = a.y + a.height / 2 - box.y;
      const bx = b.x + b.width / 2 - box.x, by = b.y + b.height / 2 - box.y;
      const dx = bx - ax, dy = by - ay;
      const trim = r => Math.min((r.width / 2 + 6) / (Math.abs(dx) || .001), (r.height / 2 + 6) / (Math.abs(dy) || .001));
      const start = trim(a), end = trim(b);
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      const paired = preset.edges.some(([a, b]) => a === to && b === from);
      const length = Math.hypot(dx, dy) || 1;
      const curve = paired ? `Q ${(ax + bx) / 2 - dy / length * 28} ${(ay + by) / 2 + dx / length * 28}` : 'L';
      line.setAttribute('d', `M ${ax + dx * start} ${ay + dy * start} ${curve} ${bx - dx * end} ${by - dy * end}`);
      line.setAttribute('marker-end', 'url(#cwf-arrow)');
      svg.append(line);
    }
  }

  function renderGraph() {
    const graph = host?.querySelector('.cwf-graph');
    if (!graph || !preset) return;
    graph.innerHTML = `<svg class="cwf-edges" aria-hidden="true"><defs><marker id="cwf-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0 L7 3.5 L0 7 Z"/></marker></defs></svg>` + Array.from({ length: 9 }, (_, position) => {
      const slot = preset.slots.find(s => positions[s.id] === position);
      if (!slot) return `<div class="cwf-cell cwf-empty" data-workflow-position="${position}" aria-hidden="true"></div>`;
      const chosen = assignments[slot.id] || '';
      const missing = chosen && !providers.some(p => p.id === chosen);
      return `<div class="cwf-cell cwf-slot-${preset.slots.indexOf(slot)}" data-workflow-position="${position}"><article class="cwf-card" data-workflow-slot="${esc(slot.id)}">
        <div class="cwf-card-top"><span class="cwf-stage">${esc(slot.stageLabel)}</span><button type="button" class="cwf-handle" data-workflow-move="${esc(slot.id)}" aria-label="Move ${esc(slot.name)} card; use arrow keys" title="Drag to move; arrow keys also work">⠿</button></div>
        <strong>${esc(slot.sigil)} ${esc(slot.name)}</strong><p>${esc(slot.description)}</p>
        <label class="cwf-model-label">Model<select data-workflow-model="${esc(slot.id)}" aria-label="Model for ${esc(slot.name)}"><option value="">Auto · chat route</option>${missing ? `<option value="${esc(chosen)}" selected>Unavailable · choose another</option>` : ''}${providers.map(p => `<option value="${esc(p.id)}" ${p.id === chosen ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select></label>
      </article></div>`;
    }).join('');
    requestAnimationFrame(drawEdges);
  }

  function render() {
    if (!host) return;
    host.innerHTML = `<div class="cwf-tabs" role="group" aria-label="Conclave setup"><button type="button" data-workflow-mode="guided" aria-pressed="${guided}">Guided workflow</button><button type="button" data-workflow-mode="custom" aria-pressed="${!guided}">Custom team</button></div>`;
    if (!guided) return;
    if (!preset || loadError) {
      host.innerHTML += `<p class="cwf-status" role="status">${esc(loadError || 'Loading workflow…')}</p>${loadError ? '<button type="button" class="button button-quiet" data-workflow-refresh>Retry</button>' : ''}`;
      return;
    }
    host.innerHTML += `<div class="cwf-presets" role="group" aria-label="Workflow preset">${presets.map(p => `<button type="button" data-workflow-preset="${esc(p.id)}" aria-pressed="${p.id === preset.id}"><strong>${esc(p.name)}</strong><span>${esc(p.cost)}</span></button>`).join('')}</div>
      <div class="cwf-heading"><div><h4>${esc(preset.name)}</h4><p>${esc(preset.description)}</p><p>${esc(preset.useCase)}</p></div><button type="button" class="button button-quiet" data-workflow-reset>Reset layout</button></div>
      <div class="cwf-capabilities" aria-label="Workflow capabilities">${Object.entries({ inspect: ['Inspect files', 'No file inspection'], web: ['Browse web', 'No web browsing'], edit: ['Edit files', 'No file edits'], execute: ['Run checks', 'No test execution'] }).map(([key, labels]) => `<span class="cwf-badge ${preset.capabilities?.[key] ? 'cwf-enabled' : ''}">${labels[preset.capabilities?.[key] ? 0 : 1]}</span>`).join('')}</div>
      <p class="cwf-order">${esc(preset.order)}</p>
      <div class="cwf-graph" aria-label="Fixed workflow with movable role cards"></div>
      <p class="cwf-layout-hint">Drag handles or use arrow keys to arrange cards. Stage order stays fixed.</p>
      <p class="cwf-boundary">${esc(preset.boundary)} Chat permissions and budget still apply. Explicit model choices stay pinned; Auto uses the chat route.${preset.policy.maxRevisions ? ' The same writer returns for one revision.' : ''} Local model roles run one at a time.</p>
      <div class="cwf-footer"><span class="cwf-status" role="status">${providers.length ? `${providers.length} connected model${providers.length === 1 ? '' : 's'} available` : 'Connect a model in Settings → Models to launch.'}</span><button type="button" class="button button-quiet" data-workflow-refresh>Refresh models</button></div>`;
    renderGraph();
  }

  async function refresh() {
    const seq = ++generation;
    loading = true;
    loadError = '';
    try {
      const res = await fetch('/api/conclave/workflows');
      const json = await res.json();
      if (seq !== generation) return;
      if (!res.ok || !json.workflows?.length) throw new Error('Could not load workflows. Retry when connected.');
      presets = json.workflows;
      selectPreset(preset?.id);
      providers = Array.isArray(json.providers) ? json.providers : [];
    } catch (err) {
      if (seq !== generation) return;
      loadError = err.message || 'Could not load workflows.';
    } finally {
      if (seq === generation) { loading = false; render(); }
    }
  }

  function move(id, target) {
    if (!preset || !Number.isInteger(target) || target < 0 || target > 8 || !(id in positions)) return;
    const other = preset.slots.find(s => positions[s.id] === target);
    if (other) positions[other.id] = positions[id];
    positions[id] = target;
    renderGraph();
    host.querySelector(`[data-workflow-move="${id}"]`)?.focus();
  }

  function mount(element) {
    if (!element || element === host) return;
    resizeObserver?.disconnect();
    host = element;
    resizeObserver = new ResizeObserver(drawEdges);
    resizeObserver.observe(host);
    host.addEventListener('click', e => {
      const mode = e.target.closest('[data-workflow-mode]');
      if (mode) setMode(mode.dataset.workflowMode === 'guided');
      const choice = e.target.closest('[data-workflow-preset]');
      if (choice) { selectPreset(choice.dataset.workflowPreset); render(); host.querySelector(`[data-workflow-preset="${preset.id}"]`)?.focus(); }
      if (e.target.closest('[data-workflow-refresh]')) void refresh();
      if (e.target.closest('[data-workflow-reset]') && preset) {
        positions = Object.fromEntries(preset.slots.map(s => [s.id, s.position]));
        renderGraph();
      }
    });
    host.addEventListener('change', e => {
      const select = e.target.closest('[data-workflow-model]');
      if (select) assignments[select.dataset.workflowModel] = select.value;
    });
    host.addEventListener('keydown', e => {
      const handle = e.target.closest('[data-workflow-move]');
      if (!handle) return;
      const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[e.key];
      if (!delta) return;
      e.preventDefault();
      const id = handle.dataset.workflowMove;
      move(id, positions[id] + delta);
    });
    host.addEventListener('pointerdown', e => {
      const handle = e.target.closest('[data-workflow-move]');
      if (!handle || e.button !== 0) return;
      handle.setPointerCapture(e.pointerId);
      handle.classList.add('cwf-dragging');
      const finish = event => {
        handle.classList.remove('cwf-dragging');
        handle.removeEventListener('pointerup', finish);
        handle.removeEventListener('pointercancel', finish);
        if (event.type === 'pointercancel') return;
        const cell = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-workflow-position]');
        if (cell && host.contains(cell)) move(handle.dataset.workflowMove, Number(cell.dataset.workflowPosition));
      };
      handle.addEventListener('pointerup', finish);
      handle.addEventListener('pointercancel', finish);
    });
    setMode(true);
    void refresh();
  }

  window.G0DConclaveWorkflows = {
    mount,
    getInput() {
      if (!guided) return null;
      if (loading || !preset || loadError) throw new Error(loadError || 'Wait for the workflow to load.');
      if (!providers.length) throw new Error('Connect a model in Settings → Models first.');
      if (Object.values(assignments).some(id => id && !providers.some(p => p.id === id))) throw new Error('A selected model is unavailable. Choose another model or Auto.');
      return { workflowId: preset.id, workflowAssignments: { ...assignments } };
    },
    reset() {
      generation += 1;
      assignments = {};
      positions = {};
      savedSetups = {};
      presets = [];
      providers = [];
      preset = null;
      if (host) { setMode(true); void refresh(); }
    },
  };
})();
