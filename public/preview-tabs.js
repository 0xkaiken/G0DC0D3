/* A bounded, chat-scoped list of build previews. Inactive previews do not run. */
'use strict';
window.G0DPreviewTabs = (() => {
  let tabs = [];
  let scope = null;
  let activeKey = null;
  const reset = () => { tabs = []; scope = null; activeKey = null; };
  function remember(options, session) {
    const nextScope = selectedId || null;
    if (scope !== nextScope) reset();
    scope = nextScope;
    const key = options.artifactKey || `${options.taskId || 'snippet'}:${session.entry}`;
    // Refreshes of the same workspace entry replace its tab rather than adding
    // one for every new content hash emitted by the agent.
    const index = tabs.findIndex(tab => tab.key === key || (options.taskId && tab.options.taskId === options.taskId && tab.entry === session.entry));
    const tab = { key, entry: session.entry, title: options.title || session.entry || 'Preview', options: { ...options, auto: false } };
    if (index >= 0) tabs[index] = tab;
    else tabs.push(tab);
    if (tabs.length > 8) tabs.shift();
    activeKey = key;
  }
  async function activate(key) {
    const tab = tabs.find(item => item.key === key);
    if (!tab || scope !== (selectedId || null) || key === activeKey) return;
    await openLivePreview(tab.options);
    document.querySelector('.preview-tab[aria-selected="true"]')?.focus({ preventScroll: true });
  }
  async function remove(key) {
    const index = tabs.findIndex(tab => tab.key === key);
    if (index < 0) return;
    tabs.splice(index, 1);
    if (key !== activeKey) { mount(document.querySelector('#artifact-dock')); return; }
    if (!tabs.length) { closeArtifactDock(); return; }
    activeKey = null;
    await activate(tabs[Math.min(index, tabs.length - 1)].key);
  }
  function mount(dock) {
    if (!dock) return;
    dock.querySelector('.preview-tabs')?.remove();
    const strip = document.createElement('div');
    strip.className = 'preview-tabs';
    strip.setAttribute('role', 'tablist');
    strip.setAttribute('aria-label', 'Build previews');
    strip.innerHTML = tabs.map((tab, i) => `<span class="preview-tab-item"><button type="button" class="preview-tab" id="preview-tab-${i}" role="tab" aria-selected="${tab.key === activeKey}" aria-controls="preview-tab-panel" tabindex="${tab.key === activeKey ? 0 : -1}" data-preview-tab="${escapeHTML(tab.key)}" title="${escapeHTML(tab.title)} · Switching reloads the preview">${escapeHTML(tab.title)}</button><button type="button" class="preview-tab-close" data-preview-tab-close="${escapeHTML(tab.key)}" aria-label="Close preview ${escapeHTML(tab.title)}">×</button></span>`).join('');
    dock.querySelector('.artifact-toolbar')?.after(strip);
    const panel = dock.querySelector('.artifact-stage');
    panel?.setAttribute('id', 'preview-tab-panel');
    panel?.setAttribute('role', 'tabpanel');
    panel?.setAttribute('aria-labelledby', `preview-tab-${tabs.findIndex(tab => tab.key === activeKey)}`);
    strip.onclick = event => {
      const close = event.target.closest('[data-preview-tab-close]');
      const tab = event.target.closest('[data-preview-tab]');
      if (close) void remove(close.dataset.previewTabClose);
      else if (tab) void activate(tab.dataset.previewTab);
    };
    strip.onkeydown = event => {
      const tab = event.target.closest('[role="tab"]');
      if (!tab) return;
      const index = tabs.findIndex(item => item.key === tab.dataset.previewTab);
      let next = index;
      if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      else if (event.key === 'Delete') { event.preventDefault(); void remove(tabs[index].key); return; }
      else return;
      event.preventDefault();
      void activate(tabs[next].key);
    };
    strip.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  return Object.freeze({ remember, mount, reset });
})();
