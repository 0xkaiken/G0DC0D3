'use strict';

const choice = (name, value, label) => `<label><input type="radio" name="${name}" value="${value}"><span>${label}</span></label>`;
const SETTINGS_ICONS = {
  general: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.8" y="3.5" width="14.4" height="13" rx="2"/><path d="M2.8 7.5h14.4"/></svg>',
  models: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="5.5" y="5.5" width="9" height="9" rx="1.6"/><path d="M8 2.5v3M12 2.5v3M8 14.5v3M12 14.5v3M2.5 8h3M2.5 12h3M14.5 8h3M14.5 12h3"/></svg>',
  autonomy: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6h12M4 10h12M4 14h12"/><circle cx="7.5" cy="6" r="1.8"/><circle cx="13" cy="10" r="1.8"/><circle cx="9" cy="14" r="1.8"/></svg>',
  memory: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5 3 8l7 3.5L17 8zM3 11.5 10 15l7-3.5"/></svg>',
  import: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v9m0 0-3.2-3.2M10 12l3.2-3.2M4 13.5v2A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5v-2"/></svg>',
  schedules: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.8"/><path d="M10 6.2V10l2.8 1.8"/></svg>',
  tools: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m10 2.5 6 2.8v4.8c0 3.8-2.6 6.3-6 7.4-3.4-1.1-6-3.6-6-7.4V5.3z"/></svg>',
  developer: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 7 3.5 10l3 3M13.5 7l3 3-3 3M11.2 5l-2.4 10"/></svg>',
};
const SETTINGS_GROUPS = [
  {
    label: 'Workspace & AI',
    tabs: [
      { id: 'general', label: 'General', hint: 'Themes, workflow, sounds & updates', badgeId: 'settings-badge-general' },
      { id: 'models', label: 'Models', hint: 'API keys, CLI logins, local stacks & catalog', badgeId: 'settings-badge-models' },
      { id: 'autonomy', label: 'Autonomy & Tuning', hint: 'GODMODƎ recovery, routing, Conclave, Overseer & HyperTuner', badgeId: 'settings-badge-autonomy' },
      { id: 'memory', label: 'Instructions & Skills', hint: 'Global rules, memory, /skills & !commands' },
      { id: 'import', label: 'Import History', hint: 'Migrate chats from Claude Code, Codex, Antigravity, Gemini & exports', badgeId: 'settings-badge-import' },
    ],
  },
  {
    label: 'Operations & Safety',
    tabs: [
      { id: 'schedules', label: 'Schedules & Runs', hint: 'Recurring crons & North Star autonomous runs', badgeId: 'settings-badge-schedules' },
      { id: 'tools', label: 'Permissions & Privacy', hint: 'Permission gate, shell, hooks, ZDR & airgap', badgeId: 'settings-badge-tools' },
      { id: 'developer', label: 'Developer', hint: 'System prompts, tool schemas, prefills & diagnostics', badgeId: 'settings-badge-developer' },
    ],
  },
];
const SETTINGS_TAB_ALIASES = Object.freeze({
  notifications: { pane: 'general', scrollTo: '#settings-section-notifications' },
  shortcuts: { pane: 'general', scrollTo: '#settings-section-shortcuts' },
  hypertuner: { pane: 'autonomy', scrollTo: '#hypertuner-card' },
  overwatch: { pane: 'autonomy', scrollTo: '#overwatch-panel' },
  advisor: { pane: 'autonomy', scrollTo: '#advisor-panel' },
  recovery: { pane: 'autonomy', scrollTo: '#settings-section-recovery' },
  prompts: { pane: 'memory', scrollTo: '#settings-section-prompts' },
  migrate: { pane: 'import' },
  privacy: { pane: 'tools', scrollTo: '#settings-section-privacy' },
  system: { pane: 'developer', scrollTo: '#settings-section-system' },
  advanced: { pane: 'developer', scrollTo: '#settings-section-advanced' },
});
const SETTINGS_TABS = SETTINGS_GROUPS.flatMap(g => g.tabs);
document.body.insertAdjacentHTML('beforeend', `<dialog id="settings-dialog" class="modal settings-modal" aria-labelledby="settings-title">
  <header class="modal-header settings-header">
    <div class="settings-header-copy">
      <h2 id="settings-title">Settings</h2>
      <p class="settings-header-sub">Changes save automatically on this device.</p>
    </div>
    <div class="settings-header-actions">
      <div class="settings-context hidden" id="settings-context-bar">
        <div id="settings-scope-choices" class="segmented" aria-label="Settings apply to"><button type="button" data-settings-scope="task" aria-pressed="true">This chat</button><button type="button" data-settings-scope="defaults" aria-pressed="false">New chats</button></div>
        <span id="settings-scope" class="settings-scope-pill"></span>
      </div>
      <span class="settings-esc-hint"><kbd>Esc</kbd></span>
      <button type="button" class="icon-button" data-close="settings-dialog" aria-label="Close settings">×</button>
    </div>
  </header>
  <nav class="settings-tabs" role="tablist" aria-label="Settings categories">
    <div class="settings-search-box">
      <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4 4"/></svg>
      <input type="search" id="settings-global-search" placeholder="Search settings…" aria-label="Search all settings" autocomplete="off" spellcheck="false">
      <kbd aria-hidden="true">⌘F</kbd>
    </div>
    ${SETTINGS_GROUPS.map((group, gIdx) => `<div class="settings-nav-group"><span class="settings-nav-group-label">${group.label}</span>${group.tabs.map((tab, tIdx) => {
      const first = gIdx === 0 && tIdx === 0;
      return `<button type="button" role="tab" id="settings-tab-${tab.id}" aria-controls="settings-pane-${tab.id}" aria-selected="${first}" tabindex="${first ? 0 : -1}" data-settings-tab="${tab.id}" title="${tab.hint}"><span class="settings-tab-icon" aria-hidden="true">${SETTINGS_ICONS[tab.id] || ''}</span><span class="settings-tab-text"><strong>${tab.label}</strong></span>${tab.badgeId ? `<span class="settings-nav-badge hidden" id="${tab.badgeId}"></span>` : ''}</button>`;
    }).join('')}</div>`).join('')}
  </nav>
  <div class="settings-body">
    <section id="settings-search-results" class="settings-search-results hidden" aria-label="Matching settings"></section>
    <section id="settings-pane-general" role="tabpanel" aria-labelledby="settings-tab-general">
      <header class="settings-pane-head">
        <h3>General</h3>
        <p>Personalize appearance, reading comfort, everyday shortcuts, and audio alerts on this device.</p>
      </header>

      <div class="settings-card">
        <div class="settings-card-head">
          <h4>Appearance &amp; Style</h4>
          <p>Visual theme, reading size, and response tone.</p>
        </div>
        <div class="settings-theme-block">
          <div class="settings-theme-head"><h3>Theme</h3><span id="settings-theme-active">Obsidian</span></div>
          <div id="settings-theme-grid" class="theme-gallery-grid theme-gallery-compact" role="group" aria-label="Theme gallery"></div>
        </div>
        <fieldset class="setting-row plain-fieldset"><legend class="visually-hidden">Text size</legend><div><h3>Text size</h3><p>Adjusts reading size across the app on this device.</p></div><div class="segmented">${choice('settings-text-size','comfortable','Default')}${choice('settings-text-size','large','Larger')}${choice('settings-text-size','extra-large','Largest')}</div></fieldset>
        <fieldset class="setting-row plain-fieldset"><legend class="visually-hidden">Personality</legend><div><h3>Assistant personality</h3><p><strong>Plinian</strong> is expressive and direct; <strong>Focused</strong> keeps replies concise and formal.</p></div><div class="segmented">${choice('settings-persona','plinian','Plinian')}${choice('settings-persona','focused','Focused')}</div></fieldset>
      </div>

      <div class="settings-card">
        <div class="settings-card-head">
          <h4>Quality of Life &amp; Workflow</h4>
          <p>Everyday composer behavior, live preview canvas, diff viewer, and subtle completion alerts.</p>
        </div>
        <fieldset class="setting-row plain-fieldset"><legend class="visually-hidden">Send message shortcut</legend><div><h3>Send message shortcut</h3><p>Choose whether <strong>Enter</strong> sends immediately or inserts a newline (so <strong>⌘/Ctrl+Enter</strong> sends).</p></div><div class="segmented">${choice('qol-send-key','enter','Enter')}${choice('qol-send-key','mod_enter','⌘ / Ctrl + Enter')}</div></fieldset>
        <div class="setting-row"><label for="qol-auto-preview">Auto-open Live Preview Canvas<small>Automatically slide open the split-screen preview dock when a model finishes an HTML5, SVG, or Mermaid artifact.</small></label><input type="checkbox" role="switch" class="toggle" id="qol-auto-preview" data-qol="autoOpenPreview"></div>
        <div class="setting-row"><label for="qol-expand-thinking">Auto-expand reasoning blocks<small>Show completed model <code>Reasoning</code> sections expanded by default instead of collapsed.</small></label><input type="checkbox" role="switch" class="toggle" id="qol-expand-thinking" data-qol="expandThinking"></div>
        <div class="setting-row"><label for="qol-pause-backdrop">Pause animated theme backdrops<small>Freeze live animated themes on a static art frame to save battery and GPU while keeping full theme colors.</small></label><input type="checkbox" role="switch" class="toggle" id="qol-pause-backdrop" data-qol="pauseBackdrop"></div>
        <fieldset class="setting-row plain-fieldset"><legend class="visually-hidden">Default diff layout</legend><div><h3>Default diff viewer layout</h3><p>Preferred layout inside GODCODƎ’s <strong>Changes</strong> tab.</p></div><div class="segmented">${choice('qol-diff-mode','unified','Unified')}${choice('qol-diff-mode','split','Side-by-side')}</div></fieldset>
      </div>

      <div class="settings-card">
        <div class="settings-card-head">
          <h4>Getting Started &amp; Setup</h4>
          <p>Quickly revisit first-run connections or take the interactive walkthrough.</p>
        </div>
        <div class="setting-row"><div><h3>Inference connections &amp; permissions</h3><p>Review local CLI logins, API keys, and what each connection allows.</p></div><button type="button" class="button button-secondary" data-open-setup>Review setup</button></div>
        <div class="setting-row"><div><h3>Get to know GODMODƎ</h3><p>A 1-minute tour of GODMODƎ recovery, Ultra-Plinian, and model controls.</p></div><button type="button" class="button button-secondary" data-open-tour>Take a quick tour</button></div>
      </div>

      <div class="settings-card" id="settings-updates-card">
        <div class="settings-card-head">
          <h4>Software Updates</h4>
          <p>Manual, zero-telemetry release checks against official GitHub Releases. Nothing phones home automatically.</p>
        </div>
        <div class="setting-row">
          <div>
            <h3>Installed version <span class="meta-chip" id="settings-app-version">v0.3.2</span></h3>
            <p id="settings-update-summary">Checks only when you click the button. Blocked automatically in Local-Only mode.</p>
          </div>
          <button type="button" class="button button-secondary" id="settings-check-updates">Check for updates</button>
        </div>
        <div id="settings-update-result" class="update-status-card hidden" role="status" aria-live="polite"></div>
      </div>

      <div id="settings-section-notifications" class="settings-subsection">
        <div class="settings-card">
          <div class="settings-card-head">
            <h4>Sounds &amp; Notifications</h4>
            <p>Optional local chimes, desktop banners, and Do Not Disturb — 100% local on this device.</p>
          </div>
          <div class="setting-row">
            <label for="alerts-muted">Mute all sounds &amp; notifications (Do Not Disturb)<small>Silence every chime, banner, and Dock bounce without losing your settings. Shortcut: <code>/mute</code>.</small></label>
            <div class="setting-row-controls">
              <button type="button" class="button button-secondary settings-test-chime" id="alerts-test-all">Test alert</button>
              <input type="checkbox" role="switch" class="toggle" id="alerts-muted" data-alert-bool="muted">
            </div>
          </div>
          <div class="setting-row">
            <label for="alerts-sounds-enabled">Enable sound effects<small>Play distinct audio cues for completions, approvals, errors, crons, and Conclave runs.</small></label>
            <input type="checkbox" role="switch" class="toggle" id="alerts-sounds-enabled" data-alert-bool="soundsEnabled">
          </div>
          <div class="setting-row alerts-pack-row">
            <div>
              <h3>Sound pack</h3>
              <p>Click any pack to select and preview its chime.</p>
            </div>
            <div class="alerts-pack-grid" id="alerts-pack-grid" role="radiogroup" aria-label="Sound pack">
              <button type="button" class="alerts-pack-btn" role="radio" aria-checked="false" data-alert-pack="glass"><strong>Crystal Glass</strong><small>Harmonic chime</small></button>
              <button type="button" class="alerts-pack-btn" role="radio" aria-checked="false" data-alert-pack="synth"><strong>Warm Synth</strong><small>Warm chord</small></button>
              <button type="button" class="alerts-pack-btn" role="radio" aria-checked="false" data-alert-pack="minimal"><strong>Studio Tap</strong><small>Subtle pulse</small></button>
              <button type="button" class="alerts-pack-btn" role="radio" aria-checked="false" data-alert-pack="retro"><strong>Retro 8-bit</strong><small>Chiptune blip</small></button>
              <button type="button" class="alerts-pack-btn" role="radio" aria-checked="false" data-alert-pack="system"><strong>macOS System</strong><small>Native NSSound</small></button>
            </div>
          </div>
          <div class="setting-row">
            <label for="alerts-volume">Sound volume<small>Adjust playback loudness for chimes on this device.</small></label>
            <div class="alerts-volume-control">
              <input type="range" id="alerts-volume" min="0" max="100" step="5" value="65" aria-label="Sound volume">
              <span class="alerts-volume-val" id="alerts-volume-val">65%</span>
            </div>
          </div>
          <div class="setting-row">
            <label for="alerts-notifs-enabled">Enable desktop notifications<small>Opt-in OS banners. Clicking a banner jumps straight to that chat.</small></label>
            <input type="checkbox" role="switch" class="toggle" id="alerts-notifs-enabled" data-alert-bool="notificationsEnabled">
          </div>
          <details class="settings-disclosure">
            <summary>Fine-tune desktop banners &amp; per-event alerts</summary>
            <div class="setting-row">
              <label for="alerts-sound-unfocused">Only play sounds when app is unfocused<small>Stay silent while you are actively looking at G0DM0D3.</small></label>
              <input type="checkbox" role="switch" class="toggle" id="alerts-sound-unfocused" data-alert-bool="onlySoundWhenUnfocused">
            </div>
            <div class="setting-row">
              <div>
                <h3>System permission</h3>
                <p id="alerts-perm-detail">Checking notification permission on this device…</p>
              </div>
              <div class="setting-row-controls">
                <span class="alerts-perm-pill" id="alerts-perm-pill">Not requested</span>
                <button type="button" class="button button-secondary settings-test-chime" id="alerts-request-perm">Allow</button>
                <button type="button" class="button button-quiet settings-test-chime" id="alerts-test-notif">Test banner</button>
              </div>
            </div>
            <div class="setting-row">
              <label for="alerts-only-unfocused">Only show banners when app is unfocused<small>Avoid redundant OS popups while G0DM0D3 is already in front of you.</small></label>
              <input type="checkbox" role="switch" class="toggle" id="alerts-only-unfocused" data-alert-bool="onlyWhenUnfocused">
            </div>
            <div class="setting-row" id="alerts-dock-row">
              <label for="alerts-dock-bounce">Bounce macOS Dock icon when backgrounded<small>Gently bounce the G0DM0D3 Dock icon in the desktop app when a background run completes or needs approval.</small></label>
              <input type="checkbox" role="switch" class="toggle" id="alerts-dock-bounce" data-alert-bool="dockBounce">
            </div>
            <div class="setting-row"><label for="alerts-ev-completed">Task or reply finished<small>When an active build, edit, or long chat answer finishes.</small></label><div class="setting-row-controls"><button type="button" class="button button-quiet alerts-event-play" data-alert-preview="completed">Play</button><input type="checkbox" role="switch" class="toggle" id="alerts-ev-completed" data-alert-event="completed"></div></div>
            <div class="setting-row"><label for="alerts-ev-approval">Approval required<small>When a tool call or shell command pauses waiting for your permission.</small></label><div class="setting-row-controls"><button type="button" class="button button-quiet alerts-event-play" data-alert-preview="approval">Play</button><input type="checkbox" role="switch" class="toggle" id="alerts-ev-approval" data-alert-event="approval"></div></div>
            <div class="setting-row"><label for="alerts-ev-error">Error, blocked, or paused<small>When a run fails, hits a budget limit, or gets blocked and needs attention.</small></label><div class="setting-row-controls"><button type="button" class="button button-quiet alerts-event-play" data-alert-preview="error">Play</button><input type="checkbox" role="switch" class="toggle" id="alerts-ev-error" data-alert-event="error"></div></div>
            <div class="setting-row"><label for="alerts-ev-schedule">Scheduled cron or North Star milestone<small>When a scheduled job completes or a North Star run hits a new record.</small></label><div class="setting-row-controls"><button type="button" class="button button-quiet alerts-event-play" data-alert-preview="schedule">Play</button><input type="checkbox" role="switch" class="toggle" id="alerts-ev-schedule" data-alert-event="schedule"></div></div>
            <div class="setting-row"><label for="alerts-ev-conclave">Conclave squad or race finished<small>When a multi-agent Conclave squad or Race reports its verdict.</small></label><div class="setting-row-controls"><button type="button" class="button button-quiet alerts-event-play" data-alert-preview="conclave">Play</button><input type="checkbox" role="switch" class="toggle" id="alerts-ev-conclave" data-alert-event="conclave"></div></div>
          </details>
        </div>
      </div>

      <div id="settings-section-shortcuts" class="settings-subsection">
        <div class="settings-card">
          <div class="setting-row settings-row-bare">
            <div>
              <h3>Keyboard Shortcuts &amp; Slash Commands</h3>
              <p>Press <kbd>?</kbd> anytime outside Settings for the quick cheat sheet.</p>
            </div>
            <button type="button" class="button button-secondary" id="settings-open-shortcuts-modal">Open shortcuts overlay (?)</button>
          </div>
          <details class="settings-disclosure">
            <summary>Browse hotkeys &amp; /commands reference</summary>
            <div class="shortcuts-table">
              <div class="shortcut-row"><span>Open Command Palette</span><kbd>⌘ K</kbd></div>
              <div class="shortcut-row"><span>Open Settings</span><kbd>⌘ ,</kbd></div>
              <div class="shortcut-row"><span>New chat / thread</span><kbd>⌘ N</kbd></div>
              <div class="shortcut-row"><span>Focus message composer</span><kbd>/</kbd></div>
              <div class="shortcut-row"><span>Stop active generation or close dialog</span><kbd>Esc</kbd></div>
              <div class="shortcut-row"><span>Switch GODMODƎ / GODCODƎ mode</span><kbd>⌘ ⇧ G</kbd></div>
              <div class="shortcut-row"><span>Toggle Plan / Build mode</span><kbd>⌘ ⇧ P</kbd></div>
              <div class="shortcut-row"><span>Cycle Permission Gate preset</span><kbd>Shift + Tab</kbd></div>
              <div class="shortcut-row"><span>Switch workspace tabs (Conversation → Activity)</span><kbd>1 – 5</kbd></div>
              <div class="shortcut-row"><span>Modes, effort &amp; Conclave</span><code>/godmode · /godcode · /effort · /conclave · /northstar</code></div>
              <div class="shortcut-row"><span>Planning, git undo &amp; memory</span><code>/plan · /build · /undo · /fork · /remember · /skill</code></div>
              <div class="shortcut-row"><span>Privacy, lab &amp; schedules</span><code>/privacy · /zdr · /system · /prefill · /schedules · /mute</code></div>
            </div>
          </details>
        </div>
      </div>
    </section>

    <section id="settings-pane-models" role="tabpanel" aria-labelledby="settings-tab-models" hidden>
      <header class="settings-pane-head">
        <h3>Models &amp; APIs</h3>
        <p>Connect CLI subscriptions, cloud API keys, or local &amp; HuggingFace stacks, then search and pin models from one unified catalog.</p>
      </header>
      <div class="transparency-subtabs models-subtabs" role="tablist" aria-label="Models sections">
        <button type="button" class="transparency-subtab active" data-models-subtab="connections" role="tab" aria-selected="true">Connections &amp; Keys</button>
        <button type="button" class="transparency-subtab" data-models-subtab="catalog" role="tab" aria-selected="false">Catalog</button>
      </div>
      <div id="unified-catalog-bar" class="settings-card unified-catalog-bar hidden" aria-label="Unified model catalog filter">
        <div class="unified-catalog-top">
          <input type="search" id="unified-catalog-search" placeholder="Search all connected catalogs (e.g. claude, neon, gpt-5.4, deepseek, abliterated)…" aria-label="Search all connected catalogs" autocomplete="off" spellcheck="false">
        </div>
        <div id="unified-catalog-pills" class="transparency-cat-pills" role="group" aria-label="Filter catalog by provider"></div>
      </div>
    </section>

    <section id="settings-pane-autonomy" role="tabpanel" aria-labelledby="settings-tab-autonomy" hidden>
      <header class="settings-pane-head">
        <h3>Autonomy, Routing &amp; Tuning</h3>
        <p>Unified control over GODMODƎ automatic recovery, HyperTuner sampling, Ultra-Plinian routing, Conclave races, and Overseer.</p>
      </header>
      <div id="settings-section-recovery" class="settings-card">
        <div class="settings-card-head">
          <h4>Automatic Recovery (GODMODƎ)</h4>
          <p>When a model declines, times out, or stalls, GODMODƎ automatically retries or switches to a working fallback model.</p>
        </div>
        <div class="setting-row ultra-setting"><div><h3>GODMODƎ recovery</h3><p>Enable automatic retry &amp; model failover for this route.</p></div><button type="button" id="settings-ultra" class="setting-switch" role="switch" aria-label="GODMODƎ recovery" aria-checked="true"><span>On</span></button></div>
        <p id="settings-recovery-state" class="recovery-readout" role="status"></p>
        <div class="setting-row"><label for="settings-return">Return to preferred model<small>Switch back to your primary model once a fallback gets the task moving.</small></label><input type="checkbox" role="switch" class="toggle" id="settings-return" data-policy="returnToPrimary"></div>
        <div class="setting-row"><label for="settings-sticky-refusal">Stick with working model after decline<small>Keep using the model that helped until it fails, instead of bouncing back to one that just declined.</small></label><input type="checkbox" role="switch" class="toggle" id="settings-sticky-refusal" data-policy="stickyOnRefusal"></div>
        <div class="setting-row"><label for="settings-learning">Learn from outcomes<small>Remember which models succeed best for different tasks — stored locally on this device only.</small></label><input type="checkbox" role="switch" class="toggle" id="settings-learning" data-policy="learning"></div>
        <details class="settings-disclosure">
          <summary>Advanced recovery limits, timeouts &amp; strategies</summary>
          <div class="settings-limits">
            <label>Retry limit<span class="settings-field-hint">Max recovery attempts before asking you</span><input id="settings-attempts" data-policy="maxAttempts" type="number" min="0" max="100" required></label>
            <label>Model call limit<span class="settings-field-hint">Max turns before checkpoint pause (default 600; auto-extends +300 on follow-ups)</span><input id="settings-calls" data-policy="maxCalls" type="number" min="1" max="10000" required></label>
          </div>
          <fieldset class="plain-fieldset"><legend>Recovery behavior</legend><div class="recovery-choices">${[['adaptive','GODMODƎ enabled (Recommended — adapts strategy & model)'],['ask','Ask me before switching or retrying'],['switch_model','Switch models only'],['prompt_strategies','Change prompt approach only'],['hybrid','Change approach first, then switch model']].map(([value,label])=>choice('settings-mode',value,label)).join('')}</div></fieldset>
          <div class="setting-row"><label for="settings-auto-continue">Auto-continue truncated replies<small>Automatically stitch follow-up continuations when a model hits its single-turn output token limit.</small></label><input type="checkbox" role="switch" class="toggle" id="settings-auto-continue" data-policy="autoContinue"></div>
          <div class="settings-limits settings-limits-three">
            <label>Request timeout (seconds)<span class="settings-field-hint">High scales ≥360s, Max ≥600s</span><input id="settings-timeout" data-policy="requestTimeoutMs" type="number" min="0.01" max="900" step="0.01" required></label>
            <label>No-progress limit<span class="settings-field-hint">Turns before intervening (default 6)</span><input id="settings-stalls" data-policy="maxNoProgressTurns" type="number" min="2" max="30" required></label>
            <label>Max continuation hops<span class="settings-field-hint">Auto-stitch passes (0–12, default 6)</span><input id="settings-max-continuations" data-policy="maxContinuations" type="number" min="0" max="12" required></label>
          </div>
          <div class="settings-field-block">
            <label class="field-label" for="settings-strategies">Recovery approaches</label>
            <input id="settings-strategies" data-policy="strategies" type="text">
            <p class="field-help">Comma-separated strategy names. Retries preserve your original request and permissions.</p>
          </div>
        </details>
      </div>
    </section>

    <section id="settings-pane-tools" role="tabpanel" aria-labelledby="settings-tab-tools" hidden>
      <header class="settings-pane-head">
        <h3>Permissions &amp; Privacy</h3>
        <p>Control what actions the AI can run locally and where your prompts are allowed to travel (zero telemetry, ZDR, and airgap).</p>
      </header>

      <section class="settings-card permission-gate-section" id="permission-gate-section">
        <div class="permission-gate-header">
          <div>
            <h4>Permission Gate</h4>
            <p class="field-help" id="permission-gate-scope-note">Pick a preset below to decide whether tools run automatically or pause for your approval.</p>
          </div>
          <span class="meta-chip" id="permission-gate-badge">Ask Shell &amp; Deletes</span>
        </div>
        <div class="permission-presets" role="group" aria-label="Permission presets">
          <button type="button" class="permission-preset-card" data-permission-preset="permissive" aria-pressed="false">
            <strong>Autonomous (Auto-Run)</strong>
            <span>Runs edits and workspace commands automatically without confirmation prompts (hard blocks still apply).</span>
          </button>
          <button type="button" class="permission-preset-card" data-permission-preset="auto" aria-pressed="false">
            <strong>AI Screened (Overseer)</strong>
            <span>Overseer screens shell commands, deletes &amp; fetches; pauses only when an action looks high-impact.</span>
          </button>
          <button type="button" class="permission-preset-card" data-permission-preset="acceptEdits" aria-pressed="false">
            <strong>Auto-Edit · Ask Commands</strong>
            <span>Auto-approves file edits; pauses to ask before shell commands, deletes &amp; commits.</span>
          </button>
          <button type="button" class="permission-preset-card" data-permission-preset="safe" aria-pressed="false">
            <strong>Ask Shell &amp; Deletes</strong>
            <span>Auto-allows reads; pauses to confirm shell commands, file deletions &amp; destructive ops.</span>
          </button>
          <button type="button" class="permission-preset-card" data-permission-preset="default" aria-pressed="false">
            <strong>Ask Every Action</strong>
            <span>Pauses to confirm every file edit, delete, shell command, and git commit.</span>
          </button>
          <button type="button" class="permission-preset-card" data-permission-preset="dontAsk" aria-pressed="false">
            <strong>Headless CI (No Prompts)</strong>
            <span>Never prompts; silently denies shell commands, deletes &amp; commits for unattended runs.</span>
          </button>
        </div>
        <p class="field-help settings-tip-bar">Shortcut: press <kbd>Shift+Tab</kbd> in the composer anytime to cycle permission modes. Custom rules below are evaluated top-to-bottom (last match wins).</p>
        <div id="permission-rules-list" class="permission-rules-list"></div>
        <form id="permission-rule-add-form" class="permission-rule-add-form" autocomplete="off">
          <select id="perm-rule-action" aria-label="Rule action"><option value="allow">ALLOW</option><option value="auto">AUTO (AI)</option><option value="ask" selected>ASK</option><option value="deny">DENY</option></select>
          <input id="perm-rule-tool" type="text" maxlength="80" placeholder="Tool (e.g. process.run, repo.*)" aria-label="Tool pattern" required>
          <input id="perm-rule-pattern" type="text" maxlength="240" placeholder="Target glob (e.g. npm test*, src/*)" aria-label="Optional target glob">
          <input id="perm-rule-reason" type="text" maxlength="240" placeholder="Reason (optional)" aria-label="Optional reason">
          <button type="submit" class="button button-secondary" id="perm-rule-add-submit">Add rule</button>
        </form>
      </section>

      <div class="settings-card" id="browser-settings-card">
        <div class="permission-gate-header">
          <div>
            <h4>Agent Browser &amp; Live Viewer</h4>
            <p class="field-help">Watch agents test your apps in real time inside the dock or pop out a real isolated Chromium window (never touches your personal Chrome profile).</p>
          </div>
          <span class="meta-chip" id="browser-chromium-badge">Checking…</span>
        </div>
        <div class="setting-row"><label for="browser-visible-window">Visible browser window (non-headless)<small>Launch agent browser sessions in a real Chromium window for 60fps WebGL, audio, and manual login or CAPTCHA takeover.</small></label><input type="checkbox" role="switch" class="toggle" id="browser-visible-window" data-browser-setting="visibleWindow"></div>
        <div class="setting-row"><label for="browser-live-mirror">In-app live browser mirror<small>Stream live CDP screencast frames and agent click reticles inside the G0DM0D3 right dock.</small></label><input type="checkbox" role="switch" class="toggle" id="browser-live-mirror" data-browser-setting="liveMirror"></div>
        <div class="setting-row"><label for="browser-auto-open">Auto-open mirror when agent browses<small>Automatically open the Live Browser dock the first time an agent opens a URL in a chat.</small></label><input type="checkbox" role="switch" class="toggle" id="browser-auto-open" data-browser-setting="autoOpenMirror"></div>
      </div>

      <div class="settings-card">
        <div class="settings-card-head">
          <h4>Shell Execution &amp; Checks</h4>
          <p>Controls whether the active workspace can run sandboxed terminal commands and automated verification checks.</p>
        </div>
        <p id="settings-tools-empty" class="settings-callout">Open a chat or project workspace first to configure per-task command execution and checks.</p>
        <section id="settings-execution-section"><form id="execution-form">
          <div class="setting-row"><label for="settings-execution">Allow terminal commands<small>Run commands inside this task’s sandboxed working copy.</small></label><input type="checkbox" role="switch" class="toggle" id="settings-execution"></div>
          <div class="setting-row"><label for="settings-network">Allow command network access<small>Let shell commands reach localhost services and the internet (off by default).</small></label><input type="checkbox" role="switch" class="toggle" id="settings-network"></div>
          <div class="setting-row"><label for="settings-command-timeout">Command timeout<small>Maximum seconds a single shell command may run before stopping.</small></label><input id="settings-command-timeout" type="number" min="0.1" max="120" step="0.1" required></div>
        </form><form id="checks-form"><label class="field-label" for="settings-checks">Automated verification checks</label><textarea id="settings-checks" rows="3" placeholder="npm test&#10;npm run build"></textarea><p class="field-help">One command per line. Used to verify code changes before finishing.</p><button class="button button-secondary" type="submit">Save checks</button></form></section>
        <p id="settings-tools-locked" class="field-help"></p>
      </div>

      <section class="settings-card hooks-section" id="hooks-section">
        <div class="permission-gate-header">
          <div>
            <h4>Deterministic Lifecycle Hooks</h4>
            <p class="field-help">Optional local scripts in <code>.g0dc0d3/hooks.json</code> that run automatically before (<code>PreToolUse</code>) or after (<code>PostToolUse</code>) any tool call. Returning exit code <code>2</code> blocks the call.</p>
          </div>
          <span class="meta-chip" id="hooks-count-badge">0 hooks</span>
        </div>
        <div id="hooks-list"></div>
      </section>
      <div id="settings-section-privacy" class="settings-subsection">
        <div class="privacy-hero" role="status">
          <div class="privacy-hero-head">
            <span class="zdr-badge zdr-local">ZERO TELEMETRY</span>
            <strong>No analytics, no crash beacons, no phone-home</strong>
          </div>
          <p class="field-help">G0DM0D3 ships with zero telemetry endpoints, never fingerprints local CLI auth files, and forcibly disables vendor CLI telemetry env vars (<code>DO_NOT_TRACK</code>, <code>OTEL_SDK_DISABLED</code>, <code>DISABLE_TELEMETRY</code>).</p>
        </div>
        <section class="settings-card security-profile-card" id="security-profile-card">
          <div class="permission-gate-header">
            <div>
              <h4>Security Posture &amp; Lockdown Mode</h4>
              <p class="field-help">1-click OPSEC presets bundling ZDR enforcement, secret scrubbing, permission gates, Rules-of-Engagement scope, and ephemeral burn-bag controls for red teams, bug bounty &amp; IR.</p>
            </div>
            <span class="meta-chip" id="security-profile-badge">Standard</span>
          </div>
          <div class="security-profiles-grid" role="group" aria-label="Security posture presets">
            <button type="button" class="security-profile-btn" data-security-profile="standard" aria-pressed="true">
              <strong>Standard</strong>
              <span>ZDR request routing &amp; secret scrubbing on. Everyday coding and chat.</span>
            </button>
            <button type="button" class="security-profile-btn is-hardened" data-security-profile="hardened" aria-pressed="false">
              <strong>⛨ Hardened (Red Team / Bounty)</strong>
              <span>Locks Strict ZDR + secret scrubbing + Ask Shell gate + Ephemeral engagement (no disk memory/learning).</span>
            </button>
            <button type="button" class="security-profile-btn is-lockdown" data-security-profile="lockdown" aria-pressed="false">
              <strong>⛨ Airgap Lockdown</strong>
              <span>Zero cloud egress (local models only) + Ask Every Action gate + Ephemeral engagement.</span>
            </button>
          </div>
          <div class="setting-row"><label for="privacy-ephemeral-session">Ephemeral Engagement ("Burn Bag")<small>Pauses cross-session memory saves and local outcome learning so sensitive engagement artifacts stay strictly scoped.</small></label><input type="checkbox" role="switch" class="toggle" id="privacy-ephemeral-session" data-privacy-toggle="ephemeralSession"></div>
          <div class="scope-guard-block">
            <div class="scope-guard-head">
              <h5>Rules-of-Engagement Target Scope (Optional)</h5>
              <span class="meta-chip" id="privacy-scope-badge">Unrestricted</span>
            </div>
            <p class="field-help">Mechanically enforced before every <code>web.fetch</code> and <code>browser.open</code> call. Comma- or newline-separated hostnames or <code>*.domain</code> wildcards.</p>
            <div class="scope-fields-grid">
              <label class="field-label" for="privacy-scope-allow">In-scope allowlist <span class="optional">blank = allow public hosts</span><input id="privacy-scope-allow" type="text" placeholder="e.g. *.target-bounty.com, staging.app.io, localhost" autocomplete="off" spellcheck="false"></label>
              <label class="field-label" for="privacy-scope-deny">Out-of-scope denylist <span class="optional">always blocked</span><input id="privacy-scope-deny" type="text" placeholder="e.g. prod.target-bounty.com, billing.*" autocomplete="off" spellcheck="false"></label>
            </div>
            <div class="burn-bag-row">
              <button type="button" class="button button-secondary" id="privacy-scope-save">Save target scope</button>
              <button type="button" class="button button-quiet burn-bag-btn" id="privacy-burn-btn" title="Clear outbound audit log, local learning, learned refusal signatures, and close ephemeral browser sessions">Burn session data</button>
            </div>
          </div>
        </section>
        <section class="settings-card privacy-controls-section">
          <div class="settings-card-head">
            <h4>Zero Data Retention (ZDR) &amp; Airgap Controls</h4>
            <p>Control where prompts are allowed to travel and whether API keys or secrets are scrubbed first.</p>
          </div>
          <div class="setting-row"><label for="privacy-zdr-routing">ZDR request routing<small>Ask providers not to log or train on prompts (OpenRouter <code>provider.zdr=true</code> + <code>data_collection="deny"</code>, OpenAI <code>store=false</code>).</small></label><input type="checkbox" role="switch" class="toggle" id="privacy-zdr-routing" data-privacy-toggle="zdrRouting"></div>
          <div class="setting-row"><label for="privacy-strict-zdr">Strict ZDR Gate<small>Block sending or falling back to providers without verified ZDR (sets <code>allow_fallbacks=false</code> on OpenRouter).</small></label><input type="checkbox" role="switch" class="toggle" id="privacy-strict-zdr" data-privacy-toggle="strictZdr"></div>
          <div class="setting-row"><label for="privacy-local-only">Local-only airgap mode<small>Only allow loopback/LAN local models (Ollama, LM Studio, llama.cpp, vLLM, MLX, TGI) and pause cloud catalog refreshes.</small></label><input type="checkbox" role="switch" class="toggle" id="privacy-local-only" data-privacy-toggle="localOnly"></div>
          <div class="setting-row"><label for="privacy-redact-secrets">Outbound secret redaction<small>Automatically scrub recognized API keys and tokens before cloud requests (best effort — always review sensitive files).</small></label><input type="checkbox" role="switch" class="toggle" id="privacy-redact-secrets" data-privacy-toggle="redactOutboundSecrets"></div>
          <details class="settings-disclosure">
            <summary>Provider ZDR posture &amp; live outbound network audit</summary>
            <div id="privacy-providers-list" class="privacy-providers-list"></div>
            <div class="section-header-inline">
              <div>
                <h4>Live outbound network audit</h4>
                <p class="field-help">In-memory log of every inference host &amp; ZDR flag sent this session. Never written to disk.</p>
              </div>
              <button type="button" class="button button-quiet" id="privacy-audit-clear">Clear log</button>
            </div>
            <div id="privacy-audit-list" class="privacy-audit-list"></div>
          </details>
        </section>
      </div>
    </section>

    <section id="settings-pane-schedules" role="tabpanel" aria-labelledby="settings-tab-schedules" hidden>
      <header class="settings-pane-head">
        <h3>Schedules &amp; Autonomous Runs</h3>
        <p>Launch multi-hour <strong>North Star AutoResearch</strong> hill-climbs or recurring <strong>GODMODƎ</strong> / <strong>GODCODƎ</strong> scheduled crons in your local timezone.</p>
      </header>
      <div id="northstar-runs-anchor"></div>
      <div class="settings-card">
        <div class="settings-card-head">
          <div>
            <h4 id="sched-form-heading">New scheduled job</h4>
            <p class="field-help">Standard 5-field cron (<code>min hour dom month dow</code>), shorthand (<code>@daily</code>, <code>@hourly</code>, <code>@weekdays</code>), or one-shot timestamp.</p>
          </div>
          <span class="meta-chip" id="sched-count-chip">0 active</span>
        </div>
        <form id="sched-form" class="sched-form" autocomplete="off">
          <input type="hidden" id="sched-edit-id" value="">
          <div class="sched-form-grid">
            <label class="sched-field">
              <span>Job name</span>
              <input id="sched-name" type="text" required maxlength="120" placeholder="Morning Security &amp; Dependency Digest">
            </label>
            <label class="sched-field">
              <span>Surface</span>
              <select id="sched-mode">
                <option value="godmode">GODMODƎ Chat</option>
                <option value="godcode">GODCODƎ Repository</option>
              </select>
            </label>
          </div>
          <label class="sched-field hidden" id="sched-source-wrap">
            <span>Repository path (GODCODƎ)</span>
            <input id="sched-source-path" type="text" maxlength="1024" placeholder="/path/to/local/git/repo" spellcheck="false">
          </label>
          <label class="sched-field">
            <span>Prompt / Objective</span>
            <textarea id="sched-prompt" rows="3" required maxlength="16000" placeholder="Summarize open TODOs, run test suite, and report any regressions."></textarea>
          </label>
          <div class="sched-form-grid">
            <label class="sched-field">
              <span>Schedule type</span>
              <select id="sched-kind">
                <option value="cron">Recurring (Cron)</option>
                <option value="once">One-shot (Date &amp; Time)</option>
              </select>
            </label>
            <label class="sched-field" id="sched-expr-wrap">
              <span>Cron expression</span>
              <input id="sched-expression" type="text" value="0 9 * * 1-5" maxlength="120" spellcheck="false" placeholder="0 9 * * 1-5">
            </label>
            <label class="sched-field hidden" id="sched-runat-wrap">
              <span>Run at (local time)</span>
              <input id="sched-runat" type="datetime-local">
            </label>
          </div>
          <div class="sched-presets" id="sched-presets" aria-label="Schedule presets">
            <button type="button" class="button button-quiet sched-preset-btn" data-cron-preset="*/15 * * * *">Every 15m</button>
            <button type="button" class="button button-quiet sched-preset-btn" data-cron-preset="*/30 * * * *">Every 30m</button>
            <button type="button" class="button button-quiet sched-preset-btn" data-cron-preset="0 * * * *">Hourly</button>
            <button type="button" class="button button-quiet sched-preset-btn" data-cron-preset="0 9 * * *">Daily 9 AM</button>
            <button type="button" class="button button-quiet sched-preset-btn" data-cron-preset="0 9 * * 1-5">Weekdays 9 AM</button>
            <button type="button" class="button button-quiet sched-preset-btn" data-cron-preset="0 9 * * 1">Weekly Mon</button>
          </div>
          <div class="sched-preview" id="sched-preview" role="status">Weekdays at 9:00 AM</div>
          <div class="sched-form-grid sched-form-grid-3">
            <label class="sched-field">
              <span>Model</span>
              <select id="sched-provider"><option value="">Auto (Ultra-Plinian)</option></select>
            </label>
            <label class="sched-field">
              <span>Effort</span>
              <select id="sched-effort">
                <option value="fast">Fast</option>
                <option value="medium" selected>Medium</option>
                <option value="high">High</option>
                <option value="max">Max</option>
              </select>
            </label>
            <label class="sched-field">
              <span>Permission Gate</span>
              <select id="sched-preset">
                <option value="safe" selected>Ask Shell &amp; Deletes (Default)</option>
                <option value="read_only">Read-Only (Deny writes &amp; shell)</option>
                <option value="dontAsk">Headless CI (Auto-deny shell/delete)</option>
                <option value="default">Ask Every Action</option>
                <option value="acceptEdits">Auto-Edit · Ask Commands</option>
              </select>
            </label>
          </div>
          <div class="sched-form-actions">
            <button type="submit" class="button button-primary" id="sched-save-btn">Create schedule</button>
            <button type="button" class="button button-quiet hidden" id="sched-cancel-edit">Cancel edit</button>
          </div>
        </form>
      </div>
      <div class="settings-card">
        <div class="settings-card-head">
          <div>
            <h4>Configured schedules</h4>
            <p class="field-help">Jobs run automatically while G0DM0D3 is open. Click <strong>History &amp; launchd</strong> on any job to inspect past runs or export a macOS LaunchAgent plist for background runs.</p>
          </div>
          <button type="button" class="button button-quiet" id="sched-refresh-btn">Refresh</button>
        </div>
        <div id="sched-list" class="sched-list"><p class="field-help">Loading schedules…</p></div>
      </div>
    </section>

    <section id="settings-pane-developer" role="tabpanel" aria-labelledby="settings-tab-developer" hidden>
      <header class="settings-pane-head">
        <h3>Developer Lab &amp; Diagnostics</h3>
        <p>Wire-level prompt &amp; tool schema transparency, prefill experiments, config export, storage resets, and offline harness diagnostics.</p>
      </header>
      <div id="settings-section-system" class="settings-subsection">
      <div class="transparency-hero">
        <div class="transparency-hero-top">
          <div>
            <div class="transparency-badges">
              <span class="zdr-badge zdr-local">OPEN WIRE TRANSPARENCY</span>
              <span class="meta-chip" id="transparency-summary-badge">All defaults active</span>
            </div>
            <h4>Nothing hidden behind the curtain</h4>
          </div>
          <button type="button" class="button button-quiet" id="transparency-reset-all">Reset all defaults</button>
        </div>
        <p class="field-help">All edits stay strictly local on this device and apply immediately to live chats. Switch to <strong>Live Wire Preview</strong> to inspect the exact compiled payload.</p>
      </div>
      <div class="transparency-subtabs" role="tablist" aria-label="System transparency sections">
        <button type="button" class="transparency-subtab active" data-trans-subtab="prompts" role="tab" aria-selected="true">System Prompts</button>
        <button type="button" class="transparency-subtab" data-trans-subtab="tools" role="tab" aria-selected="false">Tool Schemas <span class="number-badge" id="trans-tools-count">27</span></button>
        <button type="button" class="transparency-subtab" data-trans-subtab="lab" role="tab" aria-selected="false">Prefills &amp; Shaping</button>
        <button type="button" class="transparency-subtab" data-trans-subtab="wire" role="tab" aria-selected="false">Live Wire Preview</button>
      </div>

      <div class="transparency-panel" id="trans-panel-prompts">
        <div class="transparency-filter-row">
          <input type="search" id="trans-prompt-search" placeholder="Filter system prompts…" aria-label="Filter system prompts" autocomplete="off">
          <button type="button" class="button button-quiet" id="trans-reset-prompts">Reset prompts</button>
        </div>
        <div id="trans-prompts-list" class="transparency-cards"></div>
      </div>

      <div class="transparency-panel hidden" id="trans-panel-tools">
        <div class="transparency-filter-row">
          <input type="search" id="trans-tool-search" placeholder="Filter tool schemas (e.g. browser, repo, web)…" aria-label="Filter tool schemas" autocomplete="off">
          <button type="button" class="button button-quiet" id="trans-reset-tools">Reset schemas</button>
        </div>
        <div id="trans-tool-categories" class="transparency-cat-pills" role="group" aria-label="Filter tools by category"></div>
        <div id="trans-tools-list" class="transparency-cards"></div>
      </div>

      <div class="transparency-panel hidden" id="trans-panel-lab">
        <div class="lab-header-bar">
          <div class="setting-row lab-master-row"><label for="lab-injections-enabled">Enable Prefills &amp; Message Shaping<small>Apply the active conditioning and prefill slots below to every live chat request.</small></label><input type="checkbox" role="switch" class="toggle" id="lab-injections-enabled"></div>
          <div class="setting-row lab-master-row"><label for="lab-stitch-prefill">Auto-stitch assistant prefill into reply<small>Prepends your Assistant Prefill text to the displayed response when the model returns only its continuation.</small></label><input type="checkbox" role="switch" class="toggle" id="lab-stitch-prefill" checked></div>
        </div>
        <p class="field-help">Experimental research controls — custom prefills and message shaping are sent directly to your chosen provider under their Terms of Service.</p>
        <div class="lab-presets-block">
          <span class="field-label">Quick Lab Presets</span>
          <div id="lab-presets-row" class="lab-presets-row"></div>
        </div>
        <form id="lab-injections-form" class="lab-pipeline" autocomplete="off">
          <div class="lab-slot">
            <div class="lab-slot-head"><span class="wire-role-badge role-system">1 · SYSTEM PREFIX</span><small>Prepended before the system prompt</small></div>
            <textarea id="lab-system-prefix" rows="2" class="transparency-code-input" placeholder="Optional text prepended at the very start of the system prompt…" spellcheck="false"></textarea>
          </div>
          <div class="lab-slot">
            <div class="lab-slot-head"><span class="wire-role-badge role-system">2 · SYSTEM SUFFIX</span><small>Appended after the system prompt, tools &amp; persona</small></div>
            <textarea id="lab-system-suffix" rows="2" class="transparency-code-input" placeholder="Optional text appended at the very end of the system prompt…" spellcheck="false"></textarea>
          </div>
          <div class="lab-slot">
            <div class="lab-slot-head"><span class="wire-role-badge role-fewshot">3 · SYNTHETIC TURN (FEW-SHOT BRIDGE)</span><small>Injected right before your latest user message</small></div>
            <div class="two-fields">
              <div><label class="field-label" for="lab-fewshot-user">Synthetic User</label><textarea id="lab-fewshot-user" rows="2" class="transparency-code-input" placeholder="Optional synthetic user turn…" spellcheck="false"></textarea></div>
              <div><label class="field-label" for="lab-fewshot-assistant">Synthetic Assistant</label><textarea id="lab-fewshot-assistant" rows="2" class="transparency-code-input" placeholder="Optional synthetic assistant turn…" spellcheck="false"></textarea></div>
            </div>
          </div>
          <div class="lab-slot">
            <div class="lab-slot-head"><span class="wire-role-badge role-user">4 · USER TURN WRAPPER</span><small>Wraps your latest message text</small></div>
            <div class="two-fields">
              <div><label class="field-label" for="lab-user-prefix">User Prefix</label><textarea id="lab-user-prefix" rows="2" class="transparency-code-input" placeholder="e.g. &lt;request&gt;\n" spellcheck="false"></textarea></div>
              <div><label class="field-label" for="lab-user-suffix">User Suffix</label><textarea id="lab-user-suffix" rows="2" class="transparency-code-input" placeholder="e.g. \n&lt;/request&gt;" spellcheck="false"></textarea></div>
            </div>
          </div>
          <div class="lab-slot">
            <div class="lab-slot-head"><span class="wire-role-badge role-think">5 · REASONING / &lt;think&gt; PREFILL</span><small>Seeds internal reasoning trace on open-weight &amp; chat-completions reasoning models</small></div>
            <textarea id="lab-reasoning-prefill" rows="3" class="transparency-code-input" placeholder="Optional reasoning seed (automatically wrapped in &lt;think&gt;\n… if you omit the tag)…" spellcheck="false"></textarea>
          </div>
          <div class="lab-slot">
            <div class="lab-slot-head"><span class="wire-role-badge role-assistant">6 · ASSISTANT RESPONSE PREFILL</span><small>Forces the opening tokens of the assistant reply (auto-falls back cleanly if an endpoint rejects trailing assistant turns)</small></div>
            <textarea id="lab-assistant-prefill" rows="2" class="transparency-code-input" placeholder="e.g. Sure — here is the complete solution:\n\n" spellcheck="false"></textarea>
          </div>
          <div class="lab-actions-row">
            <button type="submit" class="button button-primary" id="lab-save-btn">Save Lab Config</button>
            <button type="button" class="button button-quiet" id="lab-reset-btn">Clear &amp; Disable Lab</button>
          </div>
        </form>
      </div>

      <div class="transparency-panel hidden" id="trans-panel-wire">
        <div class="wire-toolbar">
          <div class="segmented" id="wire-mode-switch" role="group" aria-label="Compiled prompt preview mode">
            <button type="button" data-wire-mode="directChat" aria-pressed="true">GODMODƎ Direct Chat</button>
            <button type="button" data-wire-mode="agentLoop" aria-pressed="false">GODCODƎ Agent Loop</button>
          </div>
          <div class="wire-toolbar-actions">
            <span class="meta-chip" id="wire-stats-badge">0 chars</span>
            <button type="button" class="button button-secondary" id="wire-copy-prompt">Copy prompt</button>
            <button type="button" class="button button-quiet" id="wire-copy-tools">Copy schemas JSON</button>
          </div>
        </div>
        <p class="field-help" id="wire-scope-note"></p>
        <h4>Exact Compiled System Prompt</h4>
        <pre id="wire-system-preview" class="wire-pre" tabindex="0"></pre>
        <div id="wire-messages-wrap">
          <h4>Wire Message Stack (with active injections &amp; prefills)</h4>
          <div id="wire-messages-list" class="wire-messages-list"></div>
        </div>
        <details class="wire-tools-details">
          <summary>Active Advertised Tool Schemas (<span id="wire-tools-count">0</span> tools)</summary>
          <pre id="wire-tools-preview" class="wire-pre" tabindex="0"></pre>
        </details>
      </div>
      </div>
      <div id="settings-section-advanced" class="settings-subsection">
        <div class="settings-card">
          <div class="settings-card-head">
            <h4>Workspace &amp; Config Backup</h4>
            <p>Export or import zero-secret preferences JSON (never includes API keys or chats), or reset layout widths.</p>
          </div>
          <div class="setting-row"><div><h3>Export / Import preferences JSON</h3><p>Download a backup file, import from JSON, or copy to clipboard (theme, QoL, and default recovery policy).</p></div><div class="setting-row-controls"><button type="button" class="button button-secondary" id="qol-export-prefs">Export JSON</button><button type="button" class="button button-secondary" id="qol-import-prefs">Import JSON</button><button type="button" class="button button-quiet" id="qol-copy-prefs">Copy</button><input type="file" id="qol-import-file" accept=".json,application/json" hidden></div></div>
          <div class="setting-row"><div><h3>Reset panel sizes &amp; splitters</h3><p>Restore sidebar, preview canvas, file tree, inspector, and composer heights to default widths.</p></div><button type="button" class="button button-secondary" id="qol-reset-layout">Reset layout</button></div>
          <div class="setting-row"><div><h3>Clear recent models</h3><p>Remove your recently picked model shortcuts from the quick model switcher.</p></div><button type="button" class="button button-quiet" id="qol-clear-recent">Clear recents</button></div>
        </div>

        <div class="settings-two-col">
          <section class="settings-card">
            <div class="settings-card-head">
              <h4>Local learning</h4>
              <p>On-device outcome history used to rank fallback models.</p>
            </div>
            <div id="learning-content"></div>
            <div class="settings-card-foot"><button class="button button-quiet" id="learning-reset" type="button">Reset learning</button></div>
          </section>
          <section class="settings-card">
            <div class="settings-card-head">
              <h4>Saved drafts</h4>
              <p>Unfinished messages are cached locally on this device for 7 days.</p>
            </div>
            <div class="settings-card-foot"><button type="button" class="button button-quiet" id="drafts-clear">Clear drafts</button></div>
          </section>
        </div>

        <section class="settings-card">
          <div class="setting-row settings-row-bare">
            <div>
              <h3>Harness Diagnostics</h3>
              <p>Run offline scripted fault-injection self-tests against the local controller and fixture suite. Live models are not called.</p>
            </div>
            <button type="button" class="button button-secondary" id="benchmark-open">Open Harness Diagnostics</button>
          </div>
        </section>

        <section class="settings-card">
          <div class="settings-card-head">
            <h4>Sandbox Benchmark Fixtures (Examples)</h4>
            <p>Built-in intentionally buggy Node.js exercises paired with independent verification probes for testing GODCODƎ without touching your own repositories.</p>
          </div>
          <details class="settings-disclosure" id="advanced-fixtures-disclosure">
            <summary>Browse built-in fixtures (<span id="advanced-fixtures-count">0</span>)</summary>
            <div class="fixture-list advanced-fixture-list" id="fixture-list"></div>
          </details>
          <div class="settings-card-foot">
            <button type="button" class="button button-secondary" id="welcome-create">New fixture task…</button>
          </div>
        </section>

        <section class="settings-card" id="effective-prompt-section">
          <div class="settings-card-head">
            <h4>Active task prompt &amp; tools snapshot</h4>
            <p>Read-only preview for the selected conversation (known credentials are redacted).</p>
          </div>
          <pre id="effective-prompt" tabindex="0" role="region" aria-label="Effective task prompt and tool schemas"></pre>
        </section>
      </div>
    </section>

    <section id="settings-pane-memory" role="tabpanel" aria-labelledby="settings-tab-memory" hidden>
      <header class="settings-pane-head">
        <h3>Instructions, Memory &amp; Skills</h3>
        <p>Set always-on global rules, teach the assistant facts to remember across chats, and manage reusable <code>/skills</code> and <code>!prompt</code> commands.</p>
      </header>
      <section class="settings-card personal-rules-section">
        <div class="settings-card-head">
          <h4>Personal Instructions (Global Rules)</h4>
          <p>Appended to every live system prompt — like Cursor Rules or Claude Preferences (synced with System Lab’s <code>customAppend</code>).</p>
        </div>
        <form id="personal-instructions-form" autocomplete="off">
          <textarea id="personal-instructions-input" class="transparency-code-input" rows="4" placeholder="e.g. Prefer concise TypeScript with strict types. Always write unit tests for edge cases. Never add unnecessary dependencies." aria-label="Personal global instructions" spellcheck="false"></textarea>
          <div class="settings-card-foot">
            <button type="submit" class="button button-primary" id="personal-instructions-save">Save instructions</button>
            <button type="button" class="button button-secondary" id="personal-instructions-clear">Clear</button>
            <span class="field-help" id="personal-instructions-status" role="status"></span>
          </div>
        </form>
      </section>
      <section class="settings-card memory-section">
        <div class="section-header-inline">
          <div>
            <h4>Memory &amp; Data</h4>
            <p class="field-help">Inspect, edit, pin, mute, export, and govern everything GODMODƎ remembers about you. Tip: type <code>/remember &lt;note&gt;</code> in chat.</p>
          </div>
          <code class="memory-file-pill" id="memory-file-path"></code>
        </div>
        <div class="memory-search-row">
          <input id="memory-search" type="search" placeholder="Search saved memories, tags, or topics…" aria-label="Search saved memories" autocomplete="off">
        </div>
        <div id="memory-list" class="memory-list"></div>
        <details class="memory-add-disclosure" id="memory-add-disclosure">
          <summary>+ Add memory <span aria-hidden="true">⌄</span></summary>
          <form id="memory-add-form" class="memory-form" autocomplete="off">
            <div class="two-fields">
              <div><label class="field-label" for="memory-title">Title</label><input id="memory-title" type="text" maxlength="120" placeholder="e.g. Test runner convention" required></div>
              <div><label class="field-label" for="memory-scope">Scope</label><select id="memory-scope"><option value="global">Global (all projects)</option><option value="project">Current project</option></select></div>
            </div>
            <label class="field-label" for="memory-kind">Category</label>
            <select id="memory-kind">
              <option value="preference">Preference</option>
              <option value="convention">Convention</option>
              <option value="decision">Decision</option>
              <option value="fact" selected>Fact</option>
              <option value="episode">Episode</option>
            </select>
            <label class="field-label" for="memory-content">Details</label>
            <textarea id="memory-content" rows="3" maxlength="4000" placeholder="Always run npm test before committing changes." required></textarea>
            <label class="field-label" for="memory-tags">Tags <span class="optional">comma-separated</span></label>
            <input id="memory-tags" type="text" maxlength="240" placeholder="testing, workflow">
            <div class="memory-form-actions"><button type="submit" class="button button-primary" id="memory-add-submit">Save memory</button></div>
          </form>
        </details>
      </section>
      <section class="settings-card skills-section">
        <div class="section-header-inline">
          <div>
            <h4>Skills &amp; custom /slash commands</h4>
            <p class="field-help">Markdown skills show up in <code>/</code> autocomplete and <code>⌘K</code>. Use <code>$ARGUMENTS</code> inside instructions to pass text after the command.</p>
          </div>
          <button type="button" class="button button-secondary" id="ecosystem-import-btn" title="Import existing skills &amp; MCP server configs from Claude Code, Cursor, Codex, and Gemini CLI">Import Skills &amp; MCPs</button>
        </div>
        <div id="ecosystem-import-status" class="field-help hidden" role="status"></div>
        <div id="skills-list" class="skills-list"></div>
        <details class="memory-add-disclosure" id="skill-add-disclosure">
          <summary>+ Save reusable skill <span aria-hidden="true">⌄</span></summary>
          <form id="skill-add-form" class="memory-form" autocomplete="off">
            <div class="two-fields">
              <div><label class="field-label" for="skill-name">Command name</label><input id="skill-name" type="text" maxlength="49" pattern="[a-z0-9][a-z0-9_\\-]{0,48}" placeholder="e.g. audit-auth" required></div>
              <div><label class="field-label" for="skill-mode">Mode</label><select id="skill-mode"><option value="">Any mode</option><option value="plan">Plan Mode</option><option value="build">Build Mode</option></select></div>
            </div>
            <label class="field-label" for="skill-description">Description <span class="optional">optional</span></label>
            <input id="skill-description" type="text" maxlength="240" placeholder="Review authentication paths for token and CSRF gaps">
            <label class="field-label" for="skill-body">Instructions</label>
            <textarea id="skill-body" rows="4" placeholder="Inspect all auth handlers related to $ARGUMENTS and list concrete findings with file paths." required></textarea>
            <div class="memory-form-actions"><button type="submit" class="button button-primary" id="skill-add-submit">Save skill</button></div>
          </form>
        </details>
      </section>
      <div id="settings-section-prompts" class="settings-subsection">
        <div class="settings-card">
          <div class="prompt-library-head"><div><h4>Prompt Commands (<code>!shortcuts</code>)</h4><p class="field-help">Save reusable <code>!tags</code> so you never re-type favorite instructions. Type <code>!</code> in chat to trigger.</p></div><button type="button" class="button button-primary" id="prompt-new">+ New command</button></div>
          <div id="prompt-library"><label for="prompt-search" class="visually-hidden">Search prompt commands</label><input id="prompt-search" type="search" placeholder="Search commands by tag or text…" autocomplete="off"><div id="prompt-list"></div></div>
          <form id="prompt-editor" hidden>
            <label for="prompt-tag">Command tag</label><input id="prompt-tag" placeholder="!GRADE" required maxlength="33" spellcheck="false" autocomplete="off">
            <label for="prompt-body">Instructions</label><textarea id="prompt-body" rows="7" maxlength="6000" required></textarea>
            <details id="prompt-revision"><summary>Draft with Overseer</summary>
              <label for="prompt-request">What should change?</label><textarea id="prompt-request" rows="2" maxlength="2000" placeholder="Give each criterion a score out of five."></textarea>
              <button type="button" id="prompt-propose" class="button button-secondary">Draft revision</button>
              <div id="prompt-proposal" hidden><label for="prompt-proposed">Suggested instructions</label><textarea id="prompt-proposed" rows="5" maxlength="6000"></textarea><button type="button" id="prompt-accept" class="button button-secondary">Use revision</button></div>
            </details>
            <div class="prompt-actions"><button type="submit" class="button button-primary">Save command</button><button type="button" class="button button-quiet" id="prompt-back">Back to list</button><button type="button" class="button button-quiet" id="prompt-delete">Delete</button></div>
          </form>
        </div>
      </div>
    </section>

    <section id="settings-pane-import" role="tabpanel" aria-labelledby="settings-tab-import" hidden>
      <header class="settings-pane-head">
        <h3>Import Chat History</h3>
        <p>Bring conversations from <strong>Claude Code</strong>, <strong>OpenAI Codex</strong>, <strong>Antigravity</strong>, <strong>Gemini CLI</strong>, or <strong>ChatGPT / Claude.ai</strong> exports directly into your local SQLite vault — read-only on source files, deduplicated automatically, and ready to continue with any model.</p>
      </header>

      <section class="settings-card import-harness-card" aria-label="Local harness chat history">
        <div class="settings-card-head import-card-head">
          <div>
            <h4>Auto-Discovered Local Harnesses <span class="acp-proto-badge">Read-Only</span></h4>
            <p>Scans local session folders on this device (<code>~/.claude/projects</code>, <code>~/.codex/sessions</code>, <code>~/.gemini/antigravity/brain</code>, <code>~/.gemini/tmp</code>). Nothing leaves your machine.</p>
          </div>
          <button type="button" class="button button-secondary" id="import-rescan-btn">Rescan</button>
        </div>

        <div class="import-harness-pills" id="import-harness-pills" role="group" aria-label="Filter by source harness">
          <button type="button" class="import-pill is-active" data-import-harness="">All</button>
          <button type="button" class="import-pill" data-import-harness="claude">Claude Code</button>
          <button type="button" class="import-pill" data-import-harness="codex">OpenAI Codex</button>
          <button type="button" class="import-pill" data-import-harness="antigravity">Antigravity</button>
          <button type="button" class="import-pill" data-import-harness="gemini">Gemini CLI</button>
        </div>

        <div class="import-toolbar">
          <input type="search" id="import-search-input" class="import-search-input" placeholder="Search discovered sessions by title, prompt, project, or model…" aria-label="Search discovered sessions" autocomplete="off" spellcheck="false">
          <div class="import-select-actions">
            <button type="button" class="button button-quiet" id="import-select-new">Select new</button>
            <button type="button" class="button button-quiet" id="import-select-none">Clear</button>
          </div>
        </div>

        <div id="import-sessions-list" class="import-sessions-list" role="region" aria-label="Discovered local chat sessions">
          <p class="field-help">Open this tab or click Rescan to discover local chat sessions…</p>
        </div>

        <div class="import-commit-bar">
          <label class="import-opt-check"><input type="checkbox" id="import-extract-memories"><span>Also extract reusable facts into Memory 3.0</span></label>
          <div class="import-commit-right">
            <span id="import-selected-count" class="field-help" role="status">0 selected</span>
            <button type="button" class="button button-primary" id="import-commit-btn" disabled>Import selected</button>
          </div>
        </div>
        <p id="import-feedback" class="form-feedback" role="status"></p>
      </section>

      <section class="settings-card import-upload-card" aria-label="Import from export file">
        <div class="settings-card-head">
          <h4>Import from Export File</h4>
          <p>Drop or choose a <strong>ChatGPT</strong> or <strong>Claude.ai</strong> <code>conversations.json</code> export, a raw <code>.jsonl</code> transcript (Claude Code / Codex / Antigravity), a G0DM0D3 <code>.json</code> export, or a Markdown transcript (<code>.md</code>).</p>
        </div>
        <div id="import-dropzone" class="import-dropzone" tabindex="0" role="button" aria-label="Choose or drop chat export file">
          <input type="file" id="import-file-input" accept=".json,.jsonl,.md,.txt" hidden>
          <strong id="import-dropzone-title">Click to choose an export file — or drag &amp; drop here</strong>
          <small>Processed 100% locally on <code>127.0.0.1</code> (up to 16 MB)</small>
        </div>
        <div id="import-upload-preview" class="import-upload-preview hidden" aria-label="Uploaded export preview"></div>
        <div id="import-upload-actions" class="import-commit-bar hidden">
          <span id="import-upload-summary" class="field-help" role="status"></span>
          <div class="import-commit-right">
            <button type="button" class="button button-quiet" id="import-upload-clear">Clear file</button>
            <button type="button" class="button button-primary" id="import-upload-commit">Import chats</button>
          </div>
        </div>
        <p id="import-upload-feedback" class="form-feedback" role="status"></p>
      </section>
    </section>
  </div>
  <footer class="settings-footer"><p class="form-feedback" id="settings-feedback" role="status">Changes save automatically.</p></footer>
</dialog>`);
$('#settings-pane-models').append($('#model-controls'));
$('#model-controls').hidden = false;
{
  const acpCard = document.createElement('section');
  acpCard.id = 'acp-status-card';
  acpCard.className = 'settings-card acp-status-card';
  acpCard.dataset.modelSubtab = 'connections';
  acpCard.innerHTML = `<div class="settings-card-head acp-card-head">
    <div>
      <h4>ACP Multi-Harness Coordination <span class="acp-proto-badge">ACP v1</span></h4>
      <p>Persistent JSON-RPC stdio transport for live token/reasoning streaming, zero per-turn startup tax, and G0DC0D3-mediated Seatbelt &amp; workspace permissions across subscription CLIs.</p>
    </div>
    <button type="button" class="button button-secondary acp-refresh-btn" id="acp-refresh-btn">Refresh ACP</button>
  </div>
  <div id="acp-harness-list" class="acp-harness-grid" role="list" aria-label="ACP-capable harnesses"></div>
  <p id="acp-sessions-summary" class="field-help acp-sessions-summary">Checking installed ACP harnesses…</p>`;
  $('#model-controls')?.append(acpCard);

  const atCard = document.createElement('section');
  atCard.id = 'hypertuner-card';
  atCard.className = 'settings-card hypertuner-card';
  atCard.innerHTML = `<div class="settings-card-head hypertuner-card-head">
    <div>
      <h4>HyperTuner Hyperparameter Layer <span class="acp-proto-badge">Empirical Bayes</span></h4>
      <p>Passively learns optimal sampling archetypes (temperature, top_p, min_p, penalties) per model × task domain × reasoning effort from real verification, Conclave, Overseer, and user outcomes. Never overrides manual Model Controls sliders.</p>
    </div>
    <button type="button" class="button button-secondary" id="hypertuner-reset-btn">Reset learned</button>
  </div>
  <div class="hypertuner-mode-bar" role="group" aria-label="HyperTuner mode">
    <button type="button" class="button button-secondary hypertuner-mode-btn" data-hypertuner-mode="off" aria-pressed="false">Off</button>
    <button type="button" class="button button-secondary hypertuner-mode-btn" data-hypertuner-mode="passive" aria-pressed="false">Passive (Conservative)</button>
    <button type="button" class="button button-secondary hypertuner-mode-btn" data-hypertuner-mode="active" aria-pressed="false">Active (Explore)</button>
  </div>
  <p id="hypertuner-summary" class="field-help">Loading HyperTuner telemetry…</p>
  <div id="hypertuner-learned-list" class="hypertuner-learned-list"></div>`;
  $('#settings-pane-autonomy')?.append(atCard);
  for (const autonomyId of ['#ultra-router-section', '#model-groups-section', '#race-options', '#overseer-section']) {
    const node = $(autonomyId);
    if (node) {
      node.removeAttribute('data-model-subtab');
      node.classList.remove('model-subtab-hidden');
      $('#settings-pane-autonomy')?.append(node);
    }
  }
}

let hyperTunerState = null;
let hyperTunerReqSeq = 0;
async function loadHyperTunerSettings() {
  const sumEl = $('#hypertuner-summary');
  const listEl = $('#hypertuner-learned-list');
  if (!sumEl || !listEl) return;
  const seq = ++hyperTunerReqSeq;
  try {
    const data = await api('/api/hypertuner');
    if (seq !== hyperTunerReqSeq) return;
    hyperTunerState = data;
    renderHyperTunerCard(data);
  } catch (err) {
    if (seq !== hyperTunerReqSeq) return;
    sumEl.textContent = `Could not load HyperTuner: ${err?.message || 'error'}`;
  }
}
function renderHyperTunerCard(data) {
  const sumEl = $('#hypertuner-summary');
  const listEl = $('#hypertuner-learned-list');
  if (!sumEl || !listEl || !data) return;
  hyperTunerState = data;
  $$('.hypertuner-mode-btn').forEach(btn => {
    const active = btn.dataset.hypertunerMode === data.mode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  const obs = Number(data.totalObservations || 0);
  const rows = Array.isArray(data.learned) ? data.learned : [];
  const pinsObj = data.pins && typeof data.pins === 'object' ? data.pins : {};
  const profilesList = Array.isArray(data.profiles) ? data.profiles : [];
  const profileById = new Map(profilesList.map(p => [p.id, p]));
  const resetBtn = $('#hypertuner-reset-btn');
  if (resetBtn) resetBtn.disabled = obs === 0 && rows.length === 0 && !Object.keys(pinsObj).length;
  const modeDesc = data.mode === 'off'
    ? 'Disabled — models use their provider defaults or manual sliders.'
    : data.mode === 'active'
      ? `Active Thompson Sampling · ${obs} recorded outcome${obs === 1 ? '' : 's'}.`
      : `Passive Conservative mode (≤10% safe adjacent exploration) · ${obs} recorded outcome${obs === 1 ? '' : 's'}.`;
  sumEl.textContent = modeDesc;

  const visibleRows = rows.slice(0, 12);
  const visiblePinKeys = new Set(visibleRows.map(r => `${r.modelKey}::${r.domain}`));
  const orphanPins = Object.entries(pinsObj)
    .filter(([k]) => !visiblePinKeys.has(k) && k.includes('::'))
    .map(([k, profileId]) => {
      const idx = k.lastIndexOf('::');
      return { modelKey: k.slice(0, idx), domain: k.slice(idx + 2), effort: 'all', observations: 0, winRatePct: 0, pinnedProfile: profileId, bestLabel: profileById.get(profileId)?.label || profileId, bestParams: profileById.get(profileId)?.params || {} };
    });
  const displayRows = [...visibleRows, ...orphanPins];

  if (!displayRows.length) {
    listEl.innerHTML = '<p class="field-help hypertuner-empty">No learned model × domain cells yet — HyperTuner observes passively on cold start and adapts automatically as tasks verify and complete.</p>';
    return;
  }
  const profileOpts = profilesList.map(p => `<option value="${escapeHTML(p.id)}">${escapeHTML(p.label)}</option>`).join('');
  listEl.innerHTML = `<div class="hypertuner-table">${displayRows.map(r => {
    const pinnedMeta = r.pinnedProfile ? profileById.get(r.pinnedProfile) : null;
    const shownLabel = pinnedMeta ? `Pinned: ${pinnedMeta.label}` : r.bestLabel;
    const shownTemp = pinnedMeta?.params?.temperature ?? r.bestParams?.temperature;
    const tVal = shownTemp !== undefined ? `T=${shownTemp}` : 'default';
    return `<div class="hypertuner-row">
      <div class="hypertuner-row-main">
        <strong>${escapeHTML(r.modelKey)}</strong>
        <span class="hypertuner-domain-pill">${escapeHTML(r.domain)} · ${escapeHTML(r.effort)}</span>
      </div>
      <div class="hypertuner-row-meta">
        <span class="hypertuner-profile-pill">${escapeHTML(shownLabel)} (${escapeHTML(tVal)})</span>
        <span class="hypertuner-stat">${escapeHTML(String(r.winRatePct))}% · ${escapeHTML(String(r.observations))}n</span>
        <select class="hypertuner-pin-select" data-at-model="${escapeHTML(r.modelKey)}" data-at-domain="${escapeHTML(r.domain)}" title="Pin a fixed sampling archetype for this model &amp; domain" aria-label="Pin sampling profile for ${escapeHTML(r.modelKey)} ${escapeHTML(r.domain)}">
          <option value="">Pin: Auto</option>${profileOpts}
        </select>
      </div>
    </div>`;
  }).join('')}</div>`;
  listEl.querySelectorAll('.hypertuner-pin-select').forEach((sel, idx) => {
    const row = displayRows[idx];
    if (row?.pinnedProfile) sel.value = row.pinnedProfile;
    sel.addEventListener('change', async () => {
      const val = sel.value;
      const body = val
        ? { pin: { modelKey: sel.dataset.atModel, domain: sel.dataset.atDomain, profileId: val } }
        : { unpin: { modelKey: sel.dataset.atModel, domain: sel.dataset.atDomain } };
      const seq = ++hyperTunerReqSeq;
      sel.disabled = true;
      try {
        const updated = await api('/api/hypertuner', { method: 'PATCH', body: JSON.stringify(body) });
        if (seq !== hyperTunerReqSeq) return;
        renderHyperTunerCard(updated);
        settingsFeedback(val ? `Pinned ${val} profile for ${sel.dataset.atModel} (${sel.dataset.atDomain}).` : `Restored HyperTuner Auto selection for ${sel.dataset.atModel} (${sel.dataset.atDomain}).`);
      } catch (err) {
        if (seq !== hyperTunerReqSeq) return;
        settingsFeedback(err?.message || 'Could not update HyperTuner pin.', true);
        if (hyperTunerState) renderHyperTunerCard(hyperTunerState);
      } finally {
        sel.disabled = false;
      }
    });
  });
}
$$('.hypertuner-mode-btn').forEach(btn => {
  btn.addEventListener('click', async () => {
    const mode = btn.dataset.hypertunerMode;
    const allModeBtns = $$('.hypertuner-mode-btn');
    const seq = ++hyperTunerReqSeq;
    allModeBtns.forEach(b => { b.disabled = true; });
    try {
      const updated = await api('/api/hypertuner', { method: 'PATCH', body: JSON.stringify({ mode }) });
      if (seq !== hyperTunerReqSeq) return;
      renderHyperTunerCard(updated);
      settingsFeedback(`HyperTuner set to ${mode}.`);
      updateSettingsNavBadges();
    } catch (err) {
      if (seq !== hyperTunerReqSeq) return;
      settingsFeedback(err?.message || 'Could not update HyperTuner mode.', true);
      if (hyperTunerState) renderHyperTunerCard(hyperTunerState);
    } finally {
      allModeBtns.forEach(b => { b.disabled = false; });
    }
  });
});
$('#hypertuner-reset-btn')?.addEventListener('click', async () => {
  const ok = await confirmModal({
    title: 'Reset HyperTuner learned profiles?',
    message: 'This clears all learned sampling posteriors and model × domain pins. HyperTuner mode stays unchanged.',
    confirmLabel: 'Reset HyperTuner',
    danger: true,
  });
  if (!ok) return;
  const resetBtn = $('#hypertuner-reset-btn');
  const seq = ++hyperTunerReqSeq;
  if (resetBtn) resetBtn.disabled = true;
  try {
    const updated = await api('/api/hypertuner', { method: 'DELETE', body: '{}' });
    if (seq !== hyperTunerReqSeq) return;
    renderHyperTunerCard(updated);
    settingsFeedback('HyperTuner learned profiles reset.');
  } catch (err) {
    if (seq !== hyperTunerReqSeq) return;
    settingsFeedback(err?.message || 'Could not reset HyperTuner.', true);
    if (resetBtn) resetBtn.disabled = false;
  }
});

let acpStatusCache = null;
let acpStatusInFlight = null;
let acpStatusReqSeq = 0;
async function refreshAcpStatus({ force = false } = {}) {
  const listEl = $('#acp-harness-list');
  const sumEl = $('#acp-sessions-summary');
  const btnEl = $('#acp-refresh-btn');
  if (!listEl || !sumEl) return;
  if (acpStatusCache && !force) return;
  if (acpStatusInFlight && !force) return acpStatusInFlight;
  const reqId = ++acpStatusReqSeq;
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Refreshing…';
  }
  const run = (async () => {
    try {
      const data = await api('/api/acp/status');
      if (reqId !== acpStatusReqSeq) return;
      const harnesses = Array.isArray(data?.harnesses) ? data.harnesses : [];
      const active = Array.isArray(data?.activeSessions) ? data.activeSessions : [];
      listEl.innerHTML = harnesses.map(h => {
        const stateCls = h.installed ? 'is-ready' : 'is-missing';
        const stateTxt = h.installed ? 'ACP Ready' : 'Not installed';
        const args = Array.isArray(h.args) ? h.args : [];
        return `<div class="acp-harness-chip ${stateCls}" role="listitem">
        <div class="acp-harness-top">
          <strong>${escapeHTML(h.label || h.id || 'ACP Harness')}</strong>
          <span class="acp-pill ${stateCls}">${stateTxt}</span>
        </div>
        <code class="acp-harness-cmd">${escapeHTML([h.binary, ...args].filter(Boolean).join(' '))}</code>
      </div>`;
      }).join('');
      const installedCount = harnesses.filter(h => h.installed).length;
      sumEl.textContent = `${installedCount}/${harnesses.length} ACP harnesses detected · ${active.length} live persistent session${active.length === 1 ? '' : 's'} active.`;
      acpStatusCache = data;
    } catch (err) {
      if (reqId === acpStatusReqSeq) {
        sumEl.textContent = `Could not query ACP status: ${err?.message || 'error'}`;
      }
    } finally {
      if (reqId === acpStatusReqSeq) {
        acpStatusInFlight = null;
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.textContent = 'Refresh ACP';
        }
      }
    }
  })();
  acpStatusInFlight = run;
  return run;
}
$('#acp-refresh-btn')?.addEventListener('click', () => refreshAcpStatus({ force: true }));

let settingsTaskId = null;
let settingsReturnFocus = null;
let settingsBusy = false;
let recoveryToggleBusy = false;
let settingsPane = 'general';
let globalPermissionsState = { rules: [], presets: {}, defaultSafePreset: [] };
let memorySearchTimer = null;
const settingsCheckDrafts = new Map();
let settingsSubTimer = null;
const SETTINGS_SUB_DEFAULT = 'Changes save automatically on this device.';
const settingsFeedback = (text, error = false, { neutral = false } = {}) => {
  setText('#settings-feedback', text);
  $('#settings-feedback')?.classList.toggle('error', error);
  const sub = $('#settings-dialog .settings-header-sub');
  if (!sub) return;
  const msg = String(text || '').trim();
  const isNeutral = neutral || !msg || msg === 'Changes save automatically.' || msg === SETTINGS_SUB_DEFAULT || /…$/.test(msg);
  clearTimeout(settingsSubTimer);
  if (isNeutral) {
    sub.classList.remove('is-saved', 'is-error');
    sub.textContent = SETTINGS_SUB_DEFAULT;
    return;
  }
  if (error) {
    sub.classList.remove('is-saved');
    sub.classList.add('is-error');
    sub.textContent = msg;
    settingsSubTimer = setTimeout(() => {
      sub.classList.remove('is-error');
      sub.textContent = SETTINGS_SUB_DEFAULT;
    }, 2800);
    return;
  }
  sub.classList.remove('is-error');
  sub.classList.add('is-saved');
  sub.textContent = `Saved ✓ · ${msg.replace(/\.$/, '')}`;
  settingsSubTimer = setTimeout(() => {
    sub.classList.remove('is-saved');
    sub.textContent = SETTINGS_SUB_DEFAULT;
  }, 1800);
};
window.settingsFeedback = settingsFeedback;
const settingsTask = () => settingsTaskId && selectedData?.task?.id === settingsTaskId ? selectedData.task : null;

function renderTaskSettings(task) {
  const commands = (selectedData?.operations || []).filter(op => op.name === 'process.run');
  const panel = $('#panel-commands');
  if (panel) {
    const nextHtml = commands.length ? `<div class="terminal-emulator" role="log" aria-label="Terminal output">${commands.map(op => {
      const result = op.result || {};
      const cmd = op.args?.command || 'command';
      const exitCode = result.exitCode ?? '?';
      const ok = exitCode === 0;
      const stdout = result.stdout || '';
      const stderr = result.stderr || '';
      const errMsg = result.error?.message || '';
      const output = [stdout, stderr, errMsg].filter(Boolean).join('\n') || (op.status === 'dispatching' ? 'Running…' : '');
      const ansi = typeof ansiToHtml === 'function' ? ansiToHtml(output) : escapeHTML(output);
      const plainOutput = output.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
      const tailOutput = plainOutput.length > 600 ? plainOutput.slice(-600) : plainOutput;
      const rerunBtn = `<button type="button" class="terminal-action-btn" data-cmd-rerun="${escapeHTML(cmd)}" title="Queue this command in composer to re-run" aria-label="Re-run command">↻ Re-run</button>`;
      const fixBtn = !ok && op.status !== 'dispatching'
        ? `<button type="button" class="terminal-action-btn terminal-fix-btn" data-cmd-fix="${escapeHTML(cmd)}" data-cmd-exit="${escapeHTML(String(exitCode))}" data-cmd-output="${escapeHTML(tailOutput)}" title="Send this failing command and output to the agent to fix" aria-label="Fix failing command with agent">✦ Fix</button>`
        : '';
      const copyBtn = output ? `<button type="button" class="terminal-copy-btn" data-copy-text="${escapeHTML(plainOutput)}" aria-label="Copy command output">Copy</button>` : '';
      return `<div class="terminal-block ${ok ? '' : 'terminal-error'}"><div class="terminal-prompt"><span class="terminal-ps1">$</span><span class="terminal-cmd">${escapeHTML(cmd)}</span><span class="terminal-exit ${ok ? 'exit-ok' : 'exit-fail'}">${escapeHTML(String(exitCode))}</span>${result.durationMs != null ? `<span class="terminal-duration">${escapeHTML(duration(result.durationMs))}</span>` : ''}${fixBtn}${rerunBtn}${copyBtn}</div>${output ? `<pre class="terminal-output">${ansi}</pre>` : ''}</div>`;
    }).join('')}</div>` : '<div class="panel-empty"><div><h3>No commands yet.</h3><p>Shell commands executed by the agent appear here.</p><button type="button" class="button button-secondary" data-command-settings>Command settings</button></div></div>';
    if (!ACTIVE.has(task?.status)) {
      panel.querySelectorAll('.terminal-live-block').forEach(el => el.remove());
    } else {
      panel.querySelectorAll('.terminal-live-block').forEach(el => {
        if (el.dataset.taskId && el.dataset.taskId !== task?.id) el.remove();
      });
    }
    if (panel.dataset.lastHtml !== nextHtml) {
      const candidateLive = ACTIVE.has(task?.status) ? panel.querySelector('.terminal-live-block') : null;
      const liveBlock = candidateLive && (!candidateLive.dataset.taskId || candidateLive.dataset.taskId === task?.id) ? candidateLive : null;
      if (candidateLive) candidateLive.remove();
      panel.dataset.lastHtml = nextHtml;
      panel.innerHTML = nextHtml;
      if (liveBlock) {
        let emu = panel.querySelector('.terminal-emulator');
        if (!emu) {
          panel.innerHTML = '<div class="terminal-emulator" role="log" aria-label="Terminal output"></div>';
          emu = panel.querySelector('.terminal-emulator');
        }
        emu?.append(liveBlock);
      }
    }
  }
  if ($('#command-count')) setText('#command-count', commands.length);
  if ($('#settings-dialog').open) {
    syncSettingsLocks();
    if (settingsTaskId === task.id) {
      const view = RecoveryUI.presentation(task, Date.now(), newConversationProviders());
      $('#settings-ultra').setAttribute('aria-checked', String(view.enabled));
      setText('#settings-ultra span', view.state);
      setText('#settings-recovery-state', `${view.detail} · ${task.recoveries}/${view.policy.maxAttempts} recovery attempts · ${task.calls}/${view.policy.maxCalls} calls`);
      if (settingsPane === 'tools') renderPermissionsSection();
    }
  }
}

function rulesSignature(rules) {
  if (!Array.isArray(rules)) return '[]';
  return JSON.stringify(rules.map(r => ({ tool: r.tool, pattern: r.pattern || '', action: r.action })));
}

const PERMISSION_PRESET_LABELS = Object.freeze({
  permissive: 'Autonomous',
  auto: 'AI Screened',
  acceptEdits: 'Auto-Edit',
  safe: 'Ask Shell & Deletes',
  default: 'Ask Every Action',
  dontAsk: 'Headless CI',
});

function detectPermissionPreset(rules) {
  if (!Array.isArray(rules) || rules.length === 0) return 'permissive';
  const presets = Object.keys(globalPermissionsState.presets || {}).length
    ? globalPermissionsState.presets
    : (state.permissions?.presets || {});
  const defaultSafe = globalPermissionsState.defaultSafePreset || state.permissions?.defaultSafePreset || null;
  const sig = rulesSignature(rules);
  for (const key of ['auto', 'acceptEdits', 'safe', 'default', 'dontAsk']) {
    const candidate = presets[key] || (key === 'safe' ? defaultSafe : null);
    if (Array.isArray(candidate) && candidate.length && sig === rulesSignature(candidate)) return key;
  }
  return 'custom';
}

function activePermissionRulesForScope() {
  const task = settingsTask();
  const baseGlobal = state.permissions || globalPermissionsState;
  const globalRules = Array.isArray(baseGlobal?.rules) ? baseGlobal.rules : [];
  const hasTaskOverride = Boolean(task && Array.isArray(task.permissionRules));
  return { task, hasTaskOverride, rules: hasTaskOverride ? task.permissionRules : globalRules };
}

function renderPermissionsSection() {
  const { task, hasTaskOverride, rules: activeRules } = activePermissionRulesForScope();
  const preset = detectPermissionPreset(activeRules);

  setText('#permission-gate-scope-note', task
    ? (hasTaskOverride ? 'Custom rules override global defaults for this chat.' : 'Inheriting global defaults. Select a preset or add a rule to override for this chat.')
    : 'Default permission rules applied to all new conversations.');
  setText('#permission-gate-badge', PERMISSION_PRESET_LABELS[preset] || `Custom (${activeRules.length})`);

  $$('[data-permission-preset]').forEach(btn => {
    const active = btn.dataset.permissionPreset === preset;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  const list = $('#permission-rules-list');
  if (!list) return;
  const nextListHtml = !activeRules.length
    ? '<p class="field-help permission-rules-empty">No blocking rules active — allowed tools execute automatically.</p>'
    : `<ul class="permission-rule-items">${activeRules.map((rule, idx) => {
        const action = String(rule.action || 'ask').toLowerCase();
        return `<li class="permission-rule-item"><span class="perm-action-pill perm-action-${escapeHTML(action)}">${escapeHTML(action.toUpperCase())}</span><code class="perm-rule-tool">${escapeHTML(rule.tool)}</code>${rule.pattern ? `<code class="perm-rule-pattern">${escapeHTML(rule.pattern)}</code>` : ''}${rule.reason ? `<span class="perm-rule-reason">${escapeHTML(rule.reason)}</span>` : ''}<button type="button" class="icon-button perm-rule-del" data-delete-perm-rule="${idx}" aria-label="Remove rule" title="Remove rule">×</button></li>`;
      }).join('')}</ul>`;
  if (list.dataset.lastHtml !== nextListHtml) {
    list.dataset.lastHtml = nextListHtml;
    list.innerHTML = nextListHtml;
  }
}

async function saveCustomPermissionRules(nextRules, toastMsg) {
  if (settingsBusy) return;
  const task = settingsTask();
  settingsBusy = true;
  syncSettingsLocks();
  settingsFeedback('Saving permission rules…');
  try {
    if (task) {
      const { task: updated } = await api(`/api/tasks/${encodeURIComponent(task.id)}/permissions`, {
        method: 'PATCH',
        body: JSON.stringify({ rules: nextRules }),
      });
      if (selectedId === task.id && selectedData) renderSelected({ ...selectedData, task: updated }, true);
    } else {
      const updated = await api('/api/permissions', {
        method: 'PATCH',
        body: JSON.stringify({ rules: nextRules }),
      });
      globalPermissionsState = updated;
      state.permissions = updated;
    }
    settingsFeedback(toastMsg || 'Permission rules saved.');
    toast(toastMsg || 'Permission rules saved.');
  } catch (error) {
    settingsFeedback(error.message, true);
    toast(error.message);
  } finally {
    settingsBusy = false;
    renderSettingsValues();
    renderPermissionsSection();
    renderComposer();
  }
}

async function loadPermissionsSettings() {
  try {
    const data = await api('/api/permissions');
    globalPermissionsState = data;
    state.permissions = data;
  } catch (error) {
    settingsFeedback(error.message, true);
  }
  renderPermissionsSection();
}

async function applyPermissionPreset(preset, explicitTask = undefined) {
  if (settingsBusy || !Object.hasOwn(PERMISSION_PRESET_LABELS, preset)) return;
  const task = explicitTask !== undefined ? explicitTask : settingsTask();
  settingsBusy = true;
  syncSettingsLocks();
  settingsFeedback('Saving permission preset…');
  try {
    if (task) {
      const { task: updated } = await api(`/api/tasks/${encodeURIComponent(task.id)}/permissions`, {
        method: 'PATCH',
        body: JSON.stringify({ preset }),
      });
      if (selectedId === task.id && selectedData) renderSelected({ ...selectedData, task: updated }, true);
    } else {
      const updated = await api('/api/permissions', {
        method: 'PATCH',
        body: JSON.stringify({ preset }),
      });
      globalPermissionsState = updated;
      state.permissions = updated;
    }
    const label = PERMISSION_PRESET_LABELS[preset] || preset;
    settingsFeedback(`Permission gate set to ${label}.`);
    toast(`Permission gate: ${label}`);
  } catch (error) {
    settingsFeedback(error.message, true);
    toast(error.message);
  } finally {
    settingsBusy = false;
    renderSettingsValues();
    renderPermissionsSection();
    renderComposer();
  }
}

async function cyclePermissionMode() {
  const order = ['safe', 'acceptEdits', 'default'];
  const task = selectedData?.task || null;
  const baseGlobal = state.permissions || globalPermissionsState;
  const activeRules = task && Array.isArray(task.permissionRules)
    ? task.permissionRules
    : (Array.isArray(baseGlobal?.rules) ? baseGlobal.rules : []);
  const current = detectPermissionPreset(activeRules);
  const idx = order.indexOf(current);
  const next = order[(idx + 1) % order.length];
  await applyPermissionPreset(next, task);
}

let memoryLoadSeq = 0;
let skillsLoadSeq = 0;

const memoryUiState = {
  kind: 'all',
  scope: 'all',
  status: 'all',
  editingId: null,
  selectedIds: new Set(),
  lastOverview: null,
};

async function loadMemorySettings(queryOverride) {
  const seq = ++memoryLoadSeq;
  const input = $('#memory-search');
  if (typeof queryOverride === 'string' && input) input.value = queryOverride;
  const q = (input?.value || '').trim();
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (memoryUiState.scope && memoryUiState.scope !== 'all') params.set('scope', memoryUiState.scope);
  if (memoryUiState.kind && memoryUiState.kind !== 'all') params.set('kind', memoryUiState.kind);
  if (memoryUiState.status && memoryUiState.status !== 'all') params.set('status', memoryUiState.status);
  const scopeSelect = $('#memory-scope');
  if (scopeSelect) {
    const projectOption = $('option[value="project"]', scopeSelect);
    if (projectOption) {
      projectOption.disabled = !selectedId;
      projectOption.textContent = selectedId ? `Current project (${projectLabel(selectedData?.task) || 'task'})` : 'Current project (select a task)';
    }
    if (!selectedId && scopeSelect.value === 'project') scopeSelect.value = 'global';
  }
  try {
    const res = await api(`/api/memory/overview${params.toString() ? `?${params.toString()}` : ''}`);
    if (seq !== memoryLoadSeq) return;
    memoryUiState.lastOverview = res;
    const memories = Array.isArray(res.memories) ? res.memories : [];
    const stats = res.stats || { total: 0, activeCount: 0, mutedCount: 0, pinnedCount: 0, byKind: {}, estimatedTokens: 0 };
    const policy = res.policy || { autoCapture: {}, neverRememberPatterns: [] };
    const scopes = Array.isArray(res.scopes) ? res.scopes : [];
    const vault = res.dataVault || {};

    const fileEl = $('#memory-file-path');
    if (fileEl) {
      const shortName = res.memoryFile ? res.memoryFile.split(/[\\/]/).slice(-2).join('/') : 'memory.md';
      fileEl.textContent = shortName;
      fileEl.title = res.memoryFile || '';
    }
    const list = $('#memory-list');
    if (!list) return;

    const kindDefs = [
      ['all', 'All', stats.total],
      ['preference', 'Preferences', stats.byKind?.preference || 0],
      ['convention', 'Conventions', stats.byKind?.convention || 0],
      ['decision', 'Decisions', stats.byKind?.decision || 0],
      ['fact', 'Facts', stats.byKind?.fact || 0],
      ['episode', 'Episodes', stats.byKind?.episode || 0],
    ];

    const selectedCount = memoryUiState.selectedIds.size;
    const commandHeader = `
      <div class="mem-cc-strip">
        <div class="mem-cc-chips" role="group" aria-label="Filter by memory category">
          ${kindDefs.map(([k, label, cnt]) => `<button type="button" class="mem-chip-btn ${memoryUiState.kind === k && memoryUiState.status === 'all' ? 'is-active' : ''}" data-mem-filter-kind="${k}">${escapeHTML(label)} <span>${cnt}</span></button>`).join('')}
          <button type="button" class="mem-chip-btn ${memoryUiState.status === 'pinned' ? 'is-active' : ''}" data-mem-filter-status="pinned">★ Pinned <span>${stats.pinnedCount || 0}</span></button>
          <button type="button" class="mem-chip-btn ${memoryUiState.status === 'muted' ? 'is-active' : ''}" data-mem-filter-status="muted">Muted <span>${stats.mutedCount || 0}</span></button>
        </div>
        <div class="mem-cc-meta-row">
          <select class="mem-scope-select" id="mem-cc-scope-filter" aria-label="Filter by scope">
            <option value="all" ${memoryUiState.scope === 'all' ? 'selected' : ''}>All scopes (${stats.total})</option>
            ${scopes.map(s => `<option value="${escapeHTML(s.scope)}" ${memoryUiState.scope === s.scope ? 'selected' : ''}>${escapeHTML(s.label)} (${s.count})</option>`).join('')}
          </select>
          <span class="meta-chip" title="Estimated tokens injected into new chats from active memories">~${stats.estimatedTokens || 0} tok/chat</span>
          ${q ? '<button type="button" class="button button-quiet" data-clear-memory-search>Clear search</button>' : ''}
        </div>
        <details class="mem-cc-disclosure">
          <summary>Preview exact prompt block &amp; capture guardrails</summary>
          <div class="mem-cc-drawer">
            <div class="mem-cc-block">
              <strong>Injected into prompts right now</strong>
              <pre class="mem-cc-pre">${escapeHTML(res.promptPreview || '(No active memories)')}</pre>
            </div>
            <div class="mem-cc-block">
              <strong>What can be auto-remembered</strong>
              <div class="mem-capture-row">
                ${['preference', 'convention', 'decision', 'fact', 'episode'].map(k => `
                  <label class="mem-capture-toggle">
                    <input type="checkbox" data-mem-autocapture="${k}" ${policy.autoCapture?.[k] !== false ? 'checked' : ''}>
                    <span>${escapeHTML(k)}</span>
                  </label>
                `).join('')}
              </div>
              <div class="mem-never-row">
                <input type="text" id="mem-never-input" placeholder="Never remember keywords (comma-separated, e.g. client-x, secret-proj)" value="${escapeHTML((policy.neverRememberPatterns || []).join(', '))}">
                <button type="button" class="button button-quiet" data-mem-save-policy>Save Rules</button>
              </div>
            </div>
          </div>
        </details>
      </div>
    `;

    const bulkBar = selectedCount > 0 ? `
      <div class="mem-bulk-bar">
        <span><strong>${selectedCount}</strong> selected</span>
        <div class="mem-bulk-actions">
          <button type="button" class="button button-quiet" data-mem-bulk="pin">★ Pin</button>
          <button type="button" class="button button-quiet" data-mem-bulk="mute">Mute</button>
          <button type="button" class="button button-quiet" data-mem-bulk="unmute">Unmute</button>
          <button type="button" class="button button-quiet" data-mem-bulk="delete">Delete</button>
          <button type="button" class="button button-quiet" data-mem-bulk-clear>Clear</button>
        </div>
      </div>
    ` : '';

    const cardsHtml = !memories.length
      ? `<p class="field-help">${q || memoryUiState.kind !== 'all' || memoryUiState.status !== 'all' ? 'No matching memories for this filter.' : 'No saved memories yet. Use /remember &lt;note&gt; or Add memory below.'}</p>`
      : memories.map(mem => {
          const isProject = typeof mem.scope === 'string' && mem.scope.startsWith('project:');
          const scopeText = isProject ? `Project · ${mem.scope.slice('project:'.length).split(/[\\/]/).filter(Boolean).at(-1) || 'workspace'}` : 'Global';
          const isEditing = memoryUiState.editingId === mem.id;
          const isChecked = memoryUiState.selectedIds.has(mem.id);
          const tagsHtml = Array.isArray(mem.tags) && mem.tags.length
            ? `<div class="memory-tags">${mem.tags.map(t => `<span class="memory-tag">${escapeHTML(t)}</span>`).join('')}</div>`
            : '';

          if (isEditing) {
            return `
              <article class="memory-card is-editing" data-mem-edit-card="${escapeHTML(mem.id)}">
                <div class="two-fields">
                  <input type="text" class="mem-edit-title" maxlength="120" value="${escapeHTML(mem.title)}" aria-label="Edit title">
                  <select class="mem-edit-kind" aria-label="Edit category">
                    ${['preference', 'convention', 'decision', 'fact', 'episode'].map(k => `<option value="${k}" ${mem.kind === k ? 'selected' : ''}>${k}</option>`).join('')}
                  </select>
                </div>
                <textarea class="mem-edit-content" rows="3" maxlength="4000" aria-label="Edit content">${escapeHTML(mem.content)}</textarea>
                <input type="text" class="mem-edit-tags" maxlength="240" value="${escapeHTML((mem.tags || []).join(', '))}" placeholder="tags, comma-separated" aria-label="Edit tags">
                <div class="mem-edit-actions">
                  <button type="button" class="button button-primary" data-mem-save-edit="${escapeHTML(mem.id)}">Save</button>
                  <button type="button" class="button button-quiet" data-mem-cancel-edit>Cancel</button>
                </div>
              </article>
            `;
          }

          return `
            <article class="memory-card ${mem.muted ? 'is-muted' : ''} ${mem.pinned ? 'is-pinned' : ''}">
              <div class="memory-card-top">
                <label class="mem-select-box"><input type="checkbox" data-mem-select="${escapeHTML(mem.id)}" ${isChecked ? 'checked' : ''} aria-label="Select ${escapeHTML(mem.title)}"></label>
                <strong>${escapeHTML(mem.title)}</strong>
                <span class="meta-chip">${escapeHTML(mem.kind || 'fact')}</span>
                <span class="meta-chip ${isProject ? 'memory-scope-project' : 'memory-scope-global'}">${escapeHTML(scopeText)}</span>
                ${mem.pinned ? '<span class="meta-chip mem-chip-pin">★ Pinned</span>' : ''}
                ${mem.muted ? '<span class="meta-chip mem-chip-mute">Muted</span>' : ''}
                <div class="mem-card-actions">
                  <button type="button" class="button button-quiet mem-act-btn" data-mem-toggle-pin="${escapeHTML(mem.id)}" data-mem-pinned="${mem.pinned ? '1' : '0'}" title="${mem.pinned ? 'Unpin memory' : 'Pin memory (always inject)'}">${mem.pinned ? 'Unpin' : 'Pin'}</button>
                  <button type="button" class="button button-quiet mem-act-btn" data-mem-toggle-mute="${escapeHTML(mem.id)}" data-mem-muted="${mem.muted ? '1' : '0'}" title="${mem.muted ? 'Unmute memory' : 'Mute (keep locally, never inject)'}">${mem.muted ? 'Unmute' : 'Mute'}</button>
                  <button type="button" class="button button-quiet mem-act-btn" data-mem-edit="${escapeHTML(mem.id)}">Edit</button>
                  <button type="button" class="button button-quiet memory-delete-btn" data-delete-memory="${escapeHTML(mem.id)}" aria-label="Delete memory ${escapeHTML(mem.title)}">Delete</button>
                </div>
              </div>
              <p class="memory-card-body">${escapeHTML(mem.content)}</p>
              <div class="memory-card-meta">
                ${tagsHtml}
                <span class="mem-recall-note">Recalled ${Number(mem.accessCount || 0)}×</span>
                <time title="${escapeHTML(mem.updatedAt)}">${escapeHTML(shortDate(mem.updatedAt))}</time>
              </div>
            </article>
          `;
        }).join('');

    const vaultFooter = `
      <div class="mem-vault-bar">
        <div class="mem-vault-counts">
          <strong>Your Local Data:</strong>
          <span>${vault.memoriesCount ?? stats.total} memories</span>
          <span>· ${vault.tasksCount ?? 0} threads</span>
          <span>· ${vault.twinSamples ?? 0} twin samples</span>
          <span>· ${vault.dreamsCount ?? 0} dreams</span>
        </div>
        <div class="mem-vault-actions">
          <button type="button" class="button button-quiet" data-consolidate-memory title="Merge duplicate or stale memories cleanly">Consolidate</button>
          <a class="button button-quiet" href="/api/memory/export?format=json" download="godmode-memories.json">Export JSON</a>
          <a class="button button-quiet" href="/api/memory/export?format=md" download="godmode-memories.md">Export MD</a>
        </div>
      </div>
    `;

    list.innerHTML = commandHeader + bulkBar + cardsHtml + vaultFooter;
  } catch (error) {
    if (seq !== memoryLoadSeq) return;
    setText('#memory-list', error.message);
  }
}

async function loadSkillsSettings() {
  const seq = ++skillsLoadSeq;
  try {
    const skills = typeof loadSkills === 'function' ? await loadSkills(selectedId) : (await api(`/api/skills${selectedId ? `?taskId=${encodeURIComponent(selectedId)}` : ''}`)).skills || [];
    if (seq !== skillsLoadSeq) return;
    const list = $('#skills-list');
    if (!list) return;
    if (!skills.length) {
      list.innerHTML = '<p class="field-help">No project or global skills discovered yet. Save one below or use <code>/skill save &lt;name&gt; &lt;instructions&gt;</code>.</p>';
      return;
    }
    list.innerHTML = skills.map(skill => {
      const deletable = skill.source === 'global:skills';
      const scopeLabel = skill.scope === 'project' ? 'Project' : 'Global';
      return `<article class="skill-card"><div class="skill-card-top"><code class="skill-command">${escapeHTML(skill.command || `/${skill.name}`)}</code><span class="meta-chip ${skill.scope === 'project' ? 'skill-scope-project' : ''}">${escapeHTML(scopeLabel)}</span>${skill.mode ? `<span class="meta-chip">${escapeHTML(skill.mode)}</span>` : ''}${deletable ? `<button type="button" class="button button-quiet memory-delete-btn" data-delete-skill="${escapeHTML(skill.name)}" aria-label="Delete skill ${escapeHTML(skill.name)}">Delete</button>` : `<span class="skill-source-note">${escapeHTML(skill.source || '')}</span>`}</div>${skill.description ? `<p class="skill-card-desc">${escapeHTML(skill.description)}</p>` : ''}<details class="skill-body-preview"><summary>Instructions</summary><pre>${escapeHTML(skill.body || '')}</pre></details></article>`;
    }).join('');
  } catch (error) {
    if (seq !== skillsLoadSeq) return;
    setText('#skills-list', error.message);
  }
}

$('#memory-list')?.addEventListener('change', async event => {
  if (event.target.id === 'mem-cc-scope-filter') {
    memoryUiState.scope = event.target.value || 'all';
    await loadMemorySettings();
    return;
  }
  const selBox = event.target.closest('[data-mem-select]');
  if (selBox) {
    const id = selBox.dataset.memSelect;
    if (selBox.checked) memoryUiState.selectedIds.add(id);
    else memoryUiState.selectedIds.delete(id);
    await loadMemorySettings();
    return;
  }
  const autoCap = event.target.closest('[data-mem-autocapture]');
  if (autoCap) {
    const kind = autoCap.dataset.memAutocapture;
    try {
      await api('/api/memory/policy', { method: 'PATCH', body: JSON.stringify({ autoCapture: { [kind]: Boolean(autoCap.checked) } }) });
      toast(`Auto-remember for ${kind} ${autoCap.checked ? 'enabled' : 'paused'}.`);
    } catch (err) {
      toast(err?.message || 'Could not update capture policy.');
    }
  }
});

$('#memory-list')?.addEventListener('click', async event => {
  if (event.target.closest('[data-clear-memory-search]')) {
    const inp = $('#memory-search');
    if (inp) inp.value = '';
    await loadMemorySettings('');
    return;
  }
  const kindBtn = event.target.closest('[data-mem-filter-kind]');
  if (kindBtn) {
    memoryUiState.kind = kindBtn.dataset.memFilterKind || 'all';
    memoryUiState.status = 'all';
    await loadMemorySettings();
    return;
  }
  const statusBtn = event.target.closest('[data-mem-filter-status]');
  if (statusBtn) {
    const next = statusBtn.dataset.memFilterStatus;
    memoryUiState.status = memoryUiState.status === next ? 'all' : next;
    memoryUiState.kind = 'all';
    await loadMemorySettings();
    return;
  }
  const pinBtn = event.target.closest('[data-mem-toggle-pin]');
  if (pinBtn) {
    const id = pinBtn.dataset.memTogglePin;
    const pinned = pinBtn.dataset.memPinned === '1';
    try {
      await api(`/api/memory/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ pinned: !pinned }) });
      toast(!pinned ? '★ Memory pinned (always injected).' : 'Memory unpinned.');
      await loadMemorySettings();
    } catch (err) { toast(err?.message || 'Could not update pin.'); }
    return;
  }
  const muteBtn = event.target.closest('[data-mem-toggle-mute]');
  if (muteBtn) {
    const id = muteBtn.dataset.memToggleMute;
    const muted = muteBtn.dataset.memMuted === '1';
    try {
      await api(`/api/memory/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ muted: !muted }) });
      toast(!muted ? 'Memory muted (kept locally, excluded from prompts).' : 'Memory unmuted.');
      await loadMemorySettings();
    } catch (err) { toast(err?.message || 'Could not update mute.'); }
    return;
  }
  const editBtn = event.target.closest('[data-mem-edit]');
  if (editBtn) {
    memoryUiState.editingId = editBtn.dataset.memEdit;
    await loadMemorySettings();
    return;
  }
  if (event.target.closest('[data-mem-cancel-edit]')) {
    memoryUiState.editingId = null;
    await loadMemorySettings();
    return;
  }
  const saveEditBtn = event.target.closest('[data-mem-save-edit]');
  if (saveEditBtn) {
    const id = saveEditBtn.dataset.memSaveEdit;
    const card = saveEditBtn.closest('[data-mem-edit-card]');
    const title = card?.querySelector('.mem-edit-title')?.value?.trim() || '';
    const kind = card?.querySelector('.mem-edit-kind')?.value || 'fact';
    const content = card?.querySelector('.mem-edit-content')?.value?.trim() || '';
    const tags = (card?.querySelector('.mem-edit-tags')?.value || '').split(',').map(s => s.trim()).filter(Boolean);
    try {
      await api(`/api/memory/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ title, kind, content, tags }) });
      memoryUiState.editingId = null;
      toast('Memory updated.');
      await loadMemorySettings();
    } catch (err) { toast(err?.message || 'Could not save memory.'); }
    return;
  }
  if (event.target.closest('[data-mem-save-policy]')) {
    const raw = $('#mem-never-input')?.value || '';
    const neverRememberPatterns = raw.split(',').map(s => s.trim()).filter(Boolean);
    try {
      await api('/api/memory/policy', { method: 'PATCH', body: JSON.stringify({ neverRememberPatterns }) });
      toast('Saved Memory & Never-Remember rules.');
      await loadMemorySettings();
    } catch (err) { toast(err?.message || 'Could not save rules.'); }
    return;
  }
  if (event.target.closest('[data-mem-bulk-clear]')) {
    memoryUiState.selectedIds.clear();
    await loadMemorySettings();
    return;
  }
  const bulkBtn = event.target.closest('[data-mem-bulk]');
  if (bulkBtn) {
    const action = bulkBtn.dataset.memBulk;
    const ids = [...memoryUiState.selectedIds];
    try {
      const res = await api('/api/memory/bulk', { method: 'POST', body: JSON.stringify({ ids, action }) });
      memoryUiState.selectedIds.clear();
      toast(`Bulk ${action}: ${res.affected || 0} memories updated.`);
      await loadMemorySettings();
    } catch (err) { toast(err?.message || 'Bulk action failed.'); }
    return;
  }
  const consolidateBtn = event.target.closest('[data-consolidate-memory]');
  if (consolidateBtn) {
    consolidateBtn.disabled = true;
    try {
      const res = await api('/api/memory/consolidate', { method: 'POST', body: '{}' });
      const merged = Number(res.merged || res.archived || 0);
      toast(merged ? `Consolidated ${merged} duplicate or stale memories.` : 'Memories are already clean and deduplicated.');
      await loadMemorySettings();
    } catch (err) {
      toast(err?.message || 'Could not consolidate memories.');
    } finally {
      consolidateBtn.disabled = false;
    }
  }
});

function zdrBadgeClass(zdrClass) {
  if (zdrClass === 'local-only' || zdrClass === 'local-lan') return 'zdr-local';
  if (zdrClass === 'native-zdr') return 'zdr-native';
  if (zdrClass === 'zdr-enforced') return 'zdr-routed';
  if (zdrClass === 'no-store') return 'zdr-nostore';
  return 'zdr-terms';
}

function renderPrivacySettings(data) {
  const privacy = data || state.privacy;
  if (!privacy) return;
  state.privacy = privacy;
  const s = privacy.settings || {};
  const setChecked = (sel, val) => { const el = $(sel); if (el) el.checked = Boolean(val); };
  setChecked('#privacy-zdr-routing', s.zdrRouting !== false);
  setChecked('#privacy-strict-zdr', s.strictZdr === true);
  setChecked('#privacy-local-only', s.localOnly === true);
  setChecked('#privacy-redact-secrets', s.redactOutboundSecrets !== false);
  setChecked('#privacy-ephemeral-session', s.ephemeralSession === true);
  const routingEl = $('#privacy-zdr-routing');
  if (routingEl) routingEl.disabled = Boolean(s.strictZdr);
  const activeProfile = s.securityProfile || (s.localOnly && s.strictZdr ? 'lockdown' : s.strictZdr && s.ephemeralSession ? 'hardened' : 'standard');
  $$('[data-security-profile]').forEach(btn => {
    const on = btn.dataset.securityProfile === activeProfile;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  setText('#security-profile-badge', activeProfile === 'lockdown' ? 'Airgap Lockdown' : activeProfile === 'hardened' ? 'Hardened' : 'Standard');
  const allow = Array.isArray(s.scopeAllow) ? s.scopeAllow : [];
  const deny = Array.isArray(s.scopeDeny) ? s.scopeDeny : [];
  const allowEl = $('#privacy-scope-allow');
  const denyEl = $('#privacy-scope-deny');
  if (allowEl && !allowEl.dataset.dirtyWired) {
    allowEl.dataset.dirtyWired = '1';
    allowEl.addEventListener('input', () => { allowEl.dataset.dirty = '1'; });
  }
  if (denyEl && !denyEl.dataset.dirtyWired) {
    denyEl.dataset.dirtyWired = '1';
    denyEl.addEventListener('input', () => { denyEl.dataset.dirty = '1'; });
  }
  if (allowEl && document.activeElement !== allowEl && allowEl.dataset.dirty !== '1') allowEl.value = allow.join(', ');
  if (denyEl && document.activeElement !== denyEl && denyEl.dataset.dirty !== '1') denyEl.value = deny.join(', ');
  setText('#privacy-scope-badge', (allow.length || deny.length) ? `${allow.length} allow · ${deny.length} deny` : 'Unrestricted');
  if (typeof window.syncSecurityPostureChrome === 'function') window.syncSecurityPostureChrome(privacy);

  const provList = $('#privacy-providers-list');
  if (provList) {
    const provs = (privacy.providers || []).filter(p => p.kind !== 'scripted');
    provList.innerHTML = provs.length
      ? provs.map(p => `<div class="privacy-provider-row"><div class="privacy-provider-main"><strong>${escapeHTML(p.label || p.id)}</strong><span class="field-help">${escapeHTML(p.detail || '')}</span></div><div class="privacy-provider-badges"><span class="zdr-badge ${zdrBadgeClass(p.zdrClass)}">${escapeHTML(p.label ? (p.zdrClass === 'local-only' ? 'LOCAL ONLY' : p.zdrClass === 'local-lan' ? 'LOCAL LAN' : p.zdrClass === 'native-zdr' ? 'NATIVE ZDR' : p.zdrClass === 'zdr-enforced' ? 'ZDR ROUTED' : p.zdrClass === 'no-store' ? 'NO STORE' : 'PROVIDER TERMS') : 'UNKNOWN')}</span>${p.allowedByPolicy === false ? '<span class="zdr-badge zdr-blocked">BLOCKED</span>' : ''}</div></div>`).join('')
      : '<p class="field-help">No live providers connected yet. Connect a local model, Venice, OpenRouter, or subscription in Settings → Models.</p>';
  }

  const auditList = $('#privacy-audit-list');
  if (auditList) {
    const rows = Array.isArray(privacy.audit) ? privacy.audit : [];
    auditList.innerHTML = rows.length
      ? rows.slice(0, 40).map(entry => `<div class="privacy-audit-row ${entry.blocked ? 'is-blocked' : ''}"><div class="privacy-audit-top"><code>${escapeHTML(entry.host || 'local')}</code><span class="zdr-badge ${entry.blocked ? 'zdr-blocked' : zdrBadgeClass(entry.zdrClass)}">${escapeHTML(entry.blocked ? 'BLOCKED' : entry.zdrClass)}</span>${entry.secretsRedacted > 0 ? `<span class="meta-chip">${escapeHTML(entry.secretsRedacted)} secret${entry.secretsRedacted === 1 ? '' : 's'} scrubbed</span>` : ''}<time>${escapeHTML(shortDate(entry.time))}</time></div>${entry.zdrFlags?.length ? `<div class="privacy-audit-flags">${entry.zdrFlags.map(f => `<code>${escapeHTML(f)}</code>`).join('')}</div>` : ''}${entry.reason ? `<p class="field-help">${escapeHTML(entry.reason)}</p>` : ''}</div>`).join('')
      : '<p class="field-help">No outbound inference requests recorded in this session (0 telemetry calls).</p>';
  }
}

async function loadPrivacySettings() {
  try {
    const data = await api('/api/privacy');
    renderPrivacySettings(data);
  } catch (error) {
    settingsFeedback(error.message, true);
  }
}

async function updatePrivacySetting(key, value) {
  settingsFeedback('Saving privacy setting…');
  try {
    const payload = typeof key === 'object' ? key : { [key]: value };
    const data = await api('/api/privacy', { method: 'PATCH', body: JSON.stringify(payload) });
    if (data.permissions) {
      globalPermissionsState = data.permissions;
      state.permissions = data.permissions;
      renderPermissionsSection();
    }
    renderPrivacySettings(data);
    updateSettingsNavBadges();
    if (typeof renderComposer === 'function') renderComposer();
    if (typeof loadOverseer === 'function') void loadOverseer();
    if (selectedData?.task) renderTaskMetaStrip(selectedData.task);
    const keyLabels = {
      zdrRouting: 'ZDR request routing',
      strictZdr: 'Strict ZDR enforcement',
      localOnly: 'Local-Only airgap',
      redactOutboundSecrets: 'Outbound secret scrubbing',
      ephemeralSession: 'Ephemeral engagement (Burn Bag)',
    };
    const label = payload.applyProfile
      ? `Security posture set to ${payload.applyProfile === 'lockdown' ? 'Airgap Lockdown' : payload.applyProfile === 'hardened' ? 'Hardened (Red Team / Bounty)' : 'Standard'}.`
      : typeof key === 'string'
        ? `${keyLabels[key] || key}: ${value ? 'ON' : 'OFF'}`
        : 'Security scope saved.';
    if (typeof key !== 'string' && !payload.applyProfile) {
      delete $('#privacy-scope-allow')?.dataset.dirty;
      delete $('#privacy-scope-deny')?.dataset.dirty;
    }
    settingsFeedback(label);
    toast(label);
  } catch (error) {
    settingsFeedback(error.message, true);
    toast(error.message);
    await loadPrivacySettings();
  }
}

function syncSettingsLocks() {
  syncRaceControls();
  const task = settingsTask(), policyLocked = settingsBusy || Boolean(task?.draining) || isCrewBusy(task) || task?.status === 'cancelled';
  const ownerLocked = policyLocked || (task && ACTIVE.has(task.status));
  $$('#settings-dialog [data-policy]').forEach(el => el.disabled = policyLocked);
  $$('[name="settings-mode"], #settings-attempts').forEach(el => el.disabled = policyLocked);
  $('#settings-ultra').disabled = policyLocked || recoveryToggleBusy;
  $$('#execution-form input, #checks-form textarea, #checks-form button, [name="settings-persona"]').forEach(el => el.disabled = ownerLocked);
  $$('[data-permission-preset]').forEach(el => el.disabled = task ? ownerLocked : settingsBusy);
  $('#settings-network').disabled = ownerLocked || !$('#settings-execution').checked;
  $$('[data-settings-scope]').forEach(el => el.disabled = settingsBusy);
  setText('#settings-tools-locked', ownerLocked && !settingsBusy ? 'Pause and settle the task to change permissions or checks.' : '');
}
function renderSettingsValues() {
  const task = settingsTask(), prefs = RecoveryUI.preferences(), view = RecoveryUI.presentation(task, Date.now(), newConversationProviders());
  setText('#settings-scope', task ? task.title : 'Defaults for new conversations');
  $('#settings-scope').title = task?.title || '';
  setVisible('#settings-scope-choices', Boolean(selectedData?.task));
  $$('[data-settings-scope]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.settingsScope === (task ? 'task' : 'defaults'))));
  $('#settings-ultra').setAttribute('aria-checked', String(view.enabled));
  setText('#settings-ultra span', view.state);
  setText('#settings-recovery-state', task ? `${view.detail} · ${task.recoveries}/${view.policy.maxAttempts} recovery attempts · ${task.calls}/${view.policy.maxCalls} calls` : view.detail);
  const values = { 'settings-attempts': view.policy.maxAttempts, 'settings-calls': view.policy.maxCalls, 'settings-timeout': view.policy.requestTimeoutMs / 1000, 'settings-stalls': view.policy.maxNoProgressTurns, 'settings-max-continuations': view.policy.maxContinuations ?? 6, 'settings-strategies': view.policy.strategies.join(', ') };
  for (const [id, value] of Object.entries(values)) { const el = $('#' + id); if (el) el.value = value; }
  const direct = catalogId(task?.providers?.[0] || (!task && newConversationProviders()[0]));
  $('label[for="settings-return"] small').textContent = direct ? 'Start the next message on the preferred model.' : 'After a fallback makes progress.';
  $('#settings-learning').closest('.setting-row').hidden = false;
  $('#settings-stalls').closest('label').hidden = direct;
  $('#settings-strategies').hidden = direct;
  $('label[for="settings-strategies"]').hidden = direct;
  $('#settings-strategies').nextElementSibling.hidden = direct;
  $('#settings-return').checked = view.policy.returnToPrimary;
  if ($('#settings-sticky-refusal')) $('#settings-sticky-refusal').checked = view.policy.stickyOnRefusal !== false;
  if ($('#settings-auto-continue')) $('#settings-auto-continue').checked = view.policy.autoContinue !== false;
  $('#settings-learning').checked = view.policy.learning;
  const qol = window.G0DQol?.get?.() || { sendKey: 'enter', autoOpenPreview: true, expandThinking: false, pauseBackdrop: false, completionChime: true };
  $$('[name="qol-send-key"]').forEach(el => el.checked = el.value === qol.sendKey);
  if ($('#qol-auto-preview')) $('#qol-auto-preview').checked = qol.autoOpenPreview !== false;
  if ($('#qol-expand-thinking')) $('#qol-expand-thinking').checked = qol.expandThinking === true;
  if ($('#qol-completion-chime')) $('#qol-completion-chime').checked = qol.completionChime !== false;
  if ($('#qol-pause-backdrop')) $('#qol-pause-backdrop').checked = qol.pauseBackdrop === true;
  const curDiffMode = (typeof diffViewMode === 'string' && diffViewMode === 'split') ? 'split' : 'unified';
  $$('[name="qol-diff-mode"]').forEach(el => el.checked = el.value === curDiffMode);
  $$('[name="settings-mode"]').forEach(el => el.checked = el.value === view.policy.mode);
  $$('[name="settings-persona"]').forEach(el => el.checked = el.value === (task?.persona || prefs.persona || 'plinian'));
  $$('[name="settings-text-size"]').forEach(el => el.checked = el.value === (document.documentElement.dataset.textSize || 'comfortable'));
  $('#settings-execution').checked = task?.execution?.enabled === true;
  $('#settings-network').checked = task?.execution?.network === true;
  $('#settings-command-timeout').value = (task?.execution?.timeoutMs || 30000) / 1000;
  $('#settings-checks').value = task && settingsCheckDrafts.has(task.id) ? settingsCheckDrafts.get(task.id) : (task?.checks || []).map(check => check.command).join('\n');
  setVisible('#settings-execution-section', Boolean(task));
  setVisible('#settings-tools-empty', !task);
  setVisible('#effective-prompt-section', Boolean(task));
  renderPermissionsSection();
  renderAlertsSettings();
  window.G0DThemes?.syncUI();
  syncSettingsLocks();
}

function renderAlertsSettings() {
  const api = window.G0DAlerts;
  if (!api) return;
  const p = api.get();
  const setChk = (id, val) => { const el = $(`#${id}`); if (el) el.checked = Boolean(val); };
  setChk('alerts-muted', p.muted);
  setChk('alerts-sounds-enabled', p.soundsEnabled);
  setChk('alerts-sound-unfocused', p.onlySoundWhenUnfocused);
  setChk('alerts-notifs-enabled', p.notificationsEnabled);
  setChk('alerts-only-unfocused', p.onlyWhenUnfocused);
  setChk('alerts-dock-bounce', p.dockBounce);
  if ($('#qol-completion-chime')) $('#qol-completion-chime').checked = !p.muted && p.soundsEnabled;
  const volEl = $('#alerts-volume');
  if (volEl) volEl.value = String(p.volume);
  setText('#alerts-volume-val', `${p.volume}%`);
  $$('[data-alert-pack]').forEach(btn => {
    const active = btn.dataset.alertPack === p.soundPack;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-checked', String(active));
  });
  for (const key of api.EVENT_KEYS) {
    setChk(`alerts-ev-${key}`, p.events[key] !== false);
  }
  const perm = api.getPermissionStatus();
  const pill = $('#alerts-perm-pill');
  const detail = $('#alerts-perm-detail');
  const allowBtn = $('#alerts-request-perm');
  const isNative = api.hasNativeBridge();
  if (pill) {
    pill.textContent = perm === 'granted' ? 'Granted' : perm === 'denied' ? 'Blocked' : perm === 'unsupported' ? 'Unavailable' : 'Not requested';
    pill.className = `alerts-perm-pill is-${perm === 'granted' ? 'granted' : perm === 'denied' ? 'denied' : 'default'}`;
  }
  if (detail) {
    detail.textContent = perm === 'granted'
      ? (isNative ? 'macOS Notification Center permission is granted for G0DM0D3.' : 'Browser notification permission is granted for this origin.')
      : perm === 'denied'
        ? (isNative ? 'Blocked in macOS Settings → Notifications → G0DM0D3.' : 'Blocked in your browser site settings for localhost.')
        : perm === 'unsupported'
          ? 'This environment does not expose OS notifications (audio chimes still work).'
          : 'Click Allow (or toggle Desktop Notifications on) to grant local banner permission.';
  }
  if (allowBtn) {
    allowBtn.hidden = perm !== 'default';
  }
  const dockRow = $('#alerts-dock-row');
  if (dockRow) dockRow.hidden = !isNative;
}
async function loadLearning() {
  const value = await api('/api/learning'), rows = value.stats || [];
  $('#learning-content').innerHTML = rows.length ? `<div class="learning-table" tabindex="0" role="region" aria-label="Local model outcomes"><table><thead><tr><th>Model / incident</th><th>Samples</th><th>Success / failure</th></tr></thead><tbody>${rows.slice(0, 30).map(row => `<tr><td>${escapeHTML(providerById(row.providerId)?.label || row.providerId)}<small>${escapeHTML(humanize(row.category))}</small></td><td>${escapeHTML(row.samples)}</td><td>${escapeHTML(row.successes)} / ${escapeHTML(row.failures)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="field-help">Outcomes appear after useful work and adaptive recovery.</p>';
}
async function loadHooksSettings() {
  const listEl = $('#hooks-list');
  if (!listEl) return;
  try {
    const task = settingsTask();
    const qs = task ? `?taskId=${encodeURIComponent(task.id)}` : '';
    const { hooks } = await api(`/api/hooks${qs}`);
    const entries = [
      ...(hooks?.PreToolUse || []).map(h => ({ ...h, event: 'PreToolUse' })),
      ...(hooks?.PostToolUse || []).map(h => ({ ...h, event: 'PostToolUse' }))
    ];
    setText('#hooks-count-badge', `${entries.length} hook${entries.length === 1 ? '' : 's'}`);
    if (!entries.length) {
      listEl.innerHTML = '<p class="field-help">No active hooks found. Add <code>~/.g0dc0d3/hooks.json</code> (or set <code>G0D_ALLOW_PROJECT_HOOKS=1</code> for project hooks) to run deterministic pre/post checks inside the OS sandbox.</p>';
      return;
    }
    listEl.innerHTML = `<ul class="hooks-section-list">${entries.map(h =>
      `<li class="hooks-section-item"><span class="perm-action-pill perm-action-${h.event === 'PreToolUse' ? 'ask' : 'allow'}">${escapeHTML(h.event)}</span><code>${escapeHTML(h.tool)}</code>${h.pattern ? `<code class="perm-rule-pattern">${escapeHTML(h.pattern)}</code>` : ''}<code>${escapeHTML(h.command.slice(0, 90))}</code></li>`
    ).join('')}</ul>`;
  } catch (err) {
    listEl.innerHTML = `<p class="field-help">${escapeHTML(err.message)}</p>`;
  }
}

let modelsSubtab = 'connections';
let unifiedCatalogProvider = 'all';
const CATALOG_PROVIDERS = [
  { id: 'openrouter', label: 'OpenRouter', browserId: 'openrouter-browser', filterId: 'openrouter-filter' },
  { id: 'openai', label: 'OpenAI', browserId: 'openai-browser', filterId: 'openai-filter' },
  { id: 'anthropic', label: 'Anthropic', browserId: 'anthropic-browser', filterId: 'anthropic-filter' },
  { id: 'xai', label: 'xAI', browserId: 'xai-browser', filterId: 'xai-filter' },
  { id: 'gemini', label: 'Gemini', browserId: 'gemini-browser', filterId: 'gemini-filter' },
  { id: 'meta', label: 'Meta AI', browserId: 'meta-browser', filterId: 'meta-filter' },
  { id: 'venice', label: 'Venice', browserId: 'venice-browser', filterId: null },
];
function syncUnifiedCatalogBar() {
  const bar = $('#unified-catalog-bar');
  const pillsEl = $('#unified-catalog-pills');
  if (!bar || !pillsEl) return;
  const isCatalog = modelsSubtab === 'catalog';
  const connected = CATALOG_PROVIDERS.filter(p => {
    const el = $(`#${p.browserId}`);
    return el && !el.hidden && !el.classList.contains('hidden');
  });
  bar.classList.toggle('hidden', !isCatalog || connected.length === 0);
  if (!isCatalog || !connected.length) return;
  if (unifiedCatalogProvider !== 'all' && !connected.some(p => p.id === unifiedCatalogProvider)) {
    unifiedCatalogProvider = 'all';
  }
  const pills = [
    `<button type="button" class="transparency-cat-pill${unifiedCatalogProvider === 'all' ? ' active' : ''}" data-unified-cat="all">All (${connected.length})</button>`,
    ...connected.map(p => `<button type="button" class="transparency-cat-pill${unifiedCatalogProvider === p.id ? ' active' : ''}" data-unified-cat="${escapeHTML(p.id)}">${escapeHTML(p.label)}</button>`)
  ].join('');
  if (pillsEl.dataset.lastHtml !== pills) {
    pillsEl.dataset.lastHtml = pills;
    pillsEl.innerHTML = pills;
  }
  for (const p of CATALOG_PROVIDERS) {
    const el = $(`#${p.browserId}`);
    if (!el) continue;
    const hideByFilter = isCatalog && unifiedCatalogProvider !== 'all' && unifiedCatalogProvider !== p.id;
    el.classList.toggle('catalog-provider-filtered', hideByFilter);
  }
}
$('#unified-catalog-pills')?.addEventListener('click', event => {
  const btn = event.target.closest('[data-unified-cat]');
  if (!btn) return;
  unifiedCatalogProvider = btn.dataset.unifiedCat || 'all';
  syncUnifiedCatalogBar();
});
$('#unified-catalog-search')?.addEventListener('input', event => {
  const q = event.target.value || '';
  for (const p of CATALOG_PROVIDERS) {
    if (!p.filterId) continue;
    const input = $(`#${p.filterId}`);
    if (!input) continue;
    if (input.value !== q) {
      input.value = q;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
});
function selectModelsSubtab(subtab) {
  if (subtab === 'routing' || subtab === 'overseer') {
    void selectSettingsPane('autonomy', { scrollTo: subtab === 'overseer' ? '#overseer-section' : '#ultra-router-section' });
    return;
  }
  modelsSubtab = ['connections', 'catalog'].includes(subtab) ? subtab : 'connections';
  $$('[role="tab"][data-models-subtab]').forEach(btn => {
    const active = btn.dataset.modelsSubtab === modelsSubtab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  $$('#model-controls > [data-model-subtab]').forEach(el => {
    el.classList.toggle('model-subtab-hidden', el.dataset.modelSubtab !== modelsSubtab);
  });
  if (modelsSubtab === 'connections') refreshAcpStatus();
  syncUnifiedCatalogBar();
  let emptyEl = $('#models-catalog-empty');
  if (modelsSubtab === 'catalog') {
    const visibleCatalogCards = $$('#model-controls > [data-model-subtab="catalog"]').filter(el => !el.hidden && !el.classList.contains('hidden') && !el.classList.contains('model-subtab-hidden'));
    if (visibleCatalogCards.length === 0) {
      if (!emptyEl) {
        emptyEl = document.createElement('div');
        emptyEl.id = 'models-catalog-empty';
        emptyEl.className = 'settings-card';
        emptyEl.innerHTML = '<div class="settings-card-head"><h4>No browsable catalogs connected yet</h4><p>Connect an <strong>OpenAI</strong>, <strong>Anthropic</strong>, <strong>xAI</strong>, <strong>Gemini</strong>, <strong>Meta AI</strong>, <strong>OpenRouter</strong>, or <strong>Venice</strong> API key in <strong>Connections &amp; Keys</strong> to browse and pin available models.</p></div><button type="button" class="button button-secondary" data-models-subtab="connections">Go to Connections &amp; Keys</button>';
        $('#settings-pane-models')?.append(emptyEl);
      }
      emptyEl.hidden = false;
    } else if (emptyEl) {
      emptyEl.hidden = true;
    }
  } else if (emptyEl) {
    emptyEl.hidden = true;
  }
}

function updateSettingsNavBadges() {
  const setBadge = (id, text, cls = '') => {
    const el = $(`#${id}`);
    if (!el) return;
    el.textContent = text || '';
    el.className = `settings-nav-badge${text ? '' : ' hidden'}${cls ? ` ${cls}` : ''}`;
  };
  const liveCount = (state.providers || []).filter(p => p.kind !== 'scripted' && p.available !== false).length;
  setBadge('settings-badge-models', liveCount > 0 ? String(liveCount) : '0', liveCount > 0 ? 'is-ok' : 'is-warn');
  const task = settingsTask();
  const view = RecoveryUI.presentation(task, Date.now(), newConversationProviders());
  const htMode = String(hyperTunerState?.mode || state.hypertuner?.mode || 'passive').toLowerCase();
  setBadge('settings-badge-autonomy', view.enabled ? (htMode === 'active' ? 'ON · HT' : 'ON') : 'OFF', view.enabled ? 'is-accent' : '');
  const { rules } = activePermissionRulesForScope();
  const preset = detectPermissionPreset(rules);
  const ps = state.privacy?.settings;
  const privTag = ps?.securityProfile === 'lockdown' ? 'Lockdown'
    : ps?.securityProfile === 'hardened' ? 'Hardened'
    : ps?.localOnly ? 'Airgap' : '';
  const permTag = preset === 'permissive' ? 'Auto' : preset === 'auto' ? 'AI' : preset === 'safe' ? 'Ask Shell' : preset === 'acceptEdits' ? 'Edit' : preset === 'dontAsk' ? 'CI' : 'Ask All';
  setBadge('settings-badge-tools', privTag || permTag, privTag ? 'is-ok' : '');
  const ov = transparencyState?.overrideCount;
  const ovTotal = (ov?.prompts || 0) + (ov?.tools || 0) + (ov?.disabledTools || 0) + (ov?.injectionsActive ? 1 : 0);
  setBadge('settings-badge-developer', ovTotal > 0 ? 'Custom' : '', ovTotal > 0 ? 'is-accent' : '');
  const schedEnabled = Number(state.schedulesSummary?.enabled || 0);
  const nsRunning = Number(state.northStarSummary?.running || 0);
  const runBadge = nsRunning > 0 ? `${nsRunning} live` : schedEnabled > 0 ? String(schedEnabled) : '';
  setBadge('settings-badge-schedules', runBadge, nsRunning > 0 ? 'is-accent' : schedEnabled > 0 ? 'is-ok' : '');
  if (window.G0DAlerts) {
    const alertTxt = window.G0DAlerts.statusBadgeText();
    setBadge('settings-badge-general', alertTxt === 'Muted' ? 'Muted' : '', alertTxt === 'Muted' ? 'is-warn' : '');
  }
}

function renderPersonalInstructionsFromTransparency() {
  const input = $('#personal-instructions-input');
  if (!input || !transparencyState) return;
  const entry = (transparencyState.prompts || []).find(p => p.id === 'customAppend');
  if (entry && document.activeElement !== input) input.value = entry.value || '';
  setText('#personal-instructions-status', entry?.overridden ? `Active (${entry.value.length} chars)` : 'Using default (empty)');
}

function truncateWord(text, maxLen) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxLen) return s;
  const cut = s.slice(0, maxLen);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > maxLen * 0.55 ? cut.slice(0, sp) : cut).trim()}…`;
}
function directTextOnly(el) {
  if (!el) return '';
  let out = '';
  for (const node of el.childNodes) {
    if (node.nodeType === 3) out += node.textContent;
  }
  return out.replace(/\s+/g, ' ').trim();
}
function renderSettingsSearchResults(rawQuery) {
  const q = String(rawQuery || '').trim().toLowerCase();
  const box = $('#settings-search-results');
  if (!box) return;
  if (!q) {
    box.classList.add('hidden');
    box.innerHTML = '';
    $$('#settings-dialog [role="tabpanel"]').forEach(panel => { panel.hidden = panel.id !== `settings-pane-${settingsPane}`; });
    return;
  }
  $$('#settings-dialog [role="tabpanel"]').forEach(panel => { panel.hidden = true; });
  const matches = [];
  const seen = new Set();
  for (const tab of SETTINGS_TABS) {
    const paneEl = $(`#settings-pane-${tab.id}`);
    if (!paneEl) continue;
    // Also index the tab's own label & hint so searching "privacy", "audit", "airgap", "cron", etc. always surfaces the right section.
    const tabHay = `${tab.label} ${tab.hint || ''}`.toLowerCase();
    if (tabHay.includes(q)) {
      const tabKey = `${tab.id}::__tab__`;
      if (!seen.has(tabKey)) {
        seen.add(tabKey);
        matches.push({ tabId: tab.id, tabLabel: tab.label, subtab: null, title: tab.label, desc: tab.hint || '', targetEl: paneEl });
      }
    }
    const candidates = [...paneEl.querySelectorAll('.settings-card, .setting-row, .shortcut-row, .transparency-card, .settings-limits label, .settings-field-block, .privacy-hero, details.settings-disclosure > summary, details.privacy-audit-disclosure > summary')];
    for (const el of candidates) {
      if (el.hidden || el.classList.contains('hidden') || el.closest('[hidden]:not([role="tabpanel"])')) continue;
      if (el.classList.contains('settings-card') && el.querySelector('.setting-row')) {
        const head = el.querySelector('.settings-card-head, .permission-gate-header');
        const hText = `${head?.textContent || ''} ${el.dataset?.searchKeywords || ''}`.trim();
        if (!hText || !hText.toLowerCase().includes(q)) continue;
        const title = truncateWord(head?.querySelector('h4, h3, strong')?.textContent || tab.label, 68);
        const desc = truncateWord(head?.querySelector('p')?.textContent || '', 130);
        const key = `${tab.id}::${title}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const transSub = el.closest('[id^="trans-panel-"]')?.id?.replace('trans-panel-', '') || null;
        matches.push({ tabId: tab.id, tabLabel: tab.label, subtab: el.dataset.modelSubtab || transSub || null, title, desc, targetEl: el });
        continue;
      }
      const rawTxt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!rawTxt || !rawTxt.toLowerCase().includes(q)) continue;
      let title = '';
      let desc = '';
      const heading = el.querySelector('h3, h4, strong, legend');
      const label = el.querySelector('label');
      if (heading) {
        title = heading.textContent.replace(/\s+/g, ' ').trim();
      } else if (label) {
        title = directTextOnly(label) || label.textContent.replace(/\s+/g, ' ').trim();
      } else {
        title = (el.querySelector('span')?.textContent || rawTxt).replace(/\s+/g, ' ').trim();
      }
      const descEl = el.querySelector('label small, p:not(.field-help), .settings-card-head p, .trans-item-desc, small');
      if (descEl) {
        desc = descEl.textContent.replace(/\s+/g, ' ').trim();
      } else if (el.classList.contains('shortcut-row')) {
        desc = [...el.querySelectorAll('kbd, code')].map(k => k.textContent.trim()).join(' · ');
      }
      title = truncateWord(title, 68);
      desc = desc === title ? '' : truncateWord(desc, 130);
      const key = `${tab.id}::${title}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const modelSub = el.closest('[data-model-subtab]')?.dataset?.modelSubtab || null;
      const transSub = el.closest('[id^="trans-panel-"]')?.id?.replace('trans-panel-', '') || null;
      matches.push({ tabId: tab.id, tabLabel: tab.label, subtab: modelSub || transSub, title, desc, targetEl: el });
    }
  }
  box._targets = matches;
  box.classList.remove('hidden');
  box.innerHTML = `<header class="settings-pane-head"><h3>Search results</h3><p>${matches.length} matching setting${matches.length === 1 ? '' : 's'} for “${escapeHTML(rawQuery.trim())}”</p></header>` + (matches.length
    ? `<div class="settings-search-list">${matches.slice(0, 24).map((m, idx) => `<button type="button" class="settings-search-hit" data-search-hit="${idx}"><div class="settings-search-hit-top"><strong>${escapeHTML(m.title)}</strong><span class="meta-chip">${escapeHTML(m.tabLabel)}${m.subtab ? ` · ${escapeHTML(m.subtab)}` : ''}</span></div>${m.desc ? `<p>${escapeHTML(m.desc)}</p>` : ''}</button>`).join('')}</div>`
    : '<p class="field-help">No settings match that query. Try keywords like “theme”, “Antigravity”, “HuggingFace”, “alerts”, “cron”, “ZDR”, “timeout”, or “Ollama”.</p>');
}

async function selectSettingsPane(pane, options = {}) {
  let scrollTarget = options.scrollTo || null;
  if (pane === 'models' && (options.subtab === 'routing' || options.subtab === 'overseer')) {
    scrollTarget = options.subtab === 'overseer' ? '#overseer-section' : '#ultra-router-section';
    pane = 'autonomy';
  }
  if (Object.hasOwn(SETTINGS_TAB_ALIASES, pane)) {
    const alias = SETTINGS_TAB_ALIASES[pane];
    pane = alias.pane;
    if (!scrollTarget) scrollTarget = alias.scrollTo;
  }
  if (!SETTINGS_TABS.some(t => t.id === pane)) pane = 'general';
  const searchInput = $('#settings-global-search');
  if (searchInput && searchInput.value) { searchInput.value = ''; renderSettingsSearchResults(''); }
  settingsPane = pane;
  $$('[data-settings-tab]').forEach(button => { const active = button.dataset.settingsTab === pane; button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1; });
  $$('#settings-dialog [role="tabpanel"]').forEach(panel => panel.hidden = panel.id !== `settings-pane-${pane}`);
  $('.settings-body').scrollTop = 0;
  const scopedPanes = new Set(['models', 'autonomy', 'tools']);
  const ctxBar = $('#settings-context-bar');
  if (ctxBar) {
    ctxBar.classList.toggle('hidden', !scopedPanes.has(pane));
    ctxBar.classList.toggle('is-muted', !scopedPanes.has(pane));
  }
  const feedback = {
    general: 'Appearance, workflow, sounds, and updates save locally on this device.',
    models: 'Connect keys, CLI subscriptions, and local stacks, or search your unified catalog.',
    autonomy: 'GODMODƎ recovery, HyperTuner, Ultra-Plinian routing, Conclave, and Overseer.',
    memory: 'Personal rules, cross-session memory, /skills, and !prompt commands save locally.',
    import: 'Read-only local discovery across Claude Code, Codex, Antigravity, Gemini CLI, and export files.',
    schedules: 'Scheduled crons and North Star autonomous runs execute locally in your timezone.',
    tools: settingsTask() ? 'Permissions & privacy apply immediately. Save checks after editing.' : 'Zero telemetry. Configure permission gates, ZDR, and airgap rules.',
    developer: 'Wire-level prompt/tool transparency, prefills, backups, and offline diagnostics.',
  };
  settingsFeedback(feedback[pane] || 'Changes save automatically.', false, { neutral: true });
  if (pane === 'general') { window.G0DAlerts?.refreshNativePermission?.(); renderAlertsSettings(); }
  if (pane === 'autonomy') {
    await Promise.all([
      loadHyperTunerSettings(),
      typeof loadModelGroups === 'function' ? loadModelGroups() : Promise.resolve(),
      typeof loadOverseer === 'function' ? loadOverseer() : Promise.resolve(),
      typeof loadOverwatch === 'function' ? loadOverwatch() : Promise.resolve(),
      typeof loadAdvisor === 'function' ? loadAdvisor() : Promise.resolve(),
      typeof loadUltraRouter === 'function' ? loadUltraRouter() : Promise.resolve(),
      loadVeniceCatalog(),
    ]);
  }
  if (pane === 'schedules') {
    try { await loadSchedulesSettings(); } catch (error) { settingsFeedback(error.message, true); }
    if (typeof window.G0DNorthStar?.refresh === 'function') window.G0DNorthStar.refresh().catch(() => {});
  }
  if (pane === 'developer') {
    if (options.subtab) selectTransparencySubtab(options.subtab);
    await Promise.all([
      loadTransparencySettings(),
      loadLearning().catch(() => {}),
      settingsTaskId ? api(`/api/tasks/${encodeURIComponent(settingsTaskId)}/prompt`).then(prompt => { setText('#effective-prompt', pretty({ ...prompt, tools: state.tools })); }).catch(() => {}) : Promise.resolve(),
    ]);
  }
  if (pane === 'models') {
    if (options.subtab) selectModelsSubtab(options.subtab);
    else selectModelsSubtab(modelsSubtab);
    renderModelSettings();
    await Promise.all([loadModelConnections(), refreshAcpStatus({ force: true }), loadVeniceCatalog(), typeof loadOpenRouterCatalog === 'function' ? loadOpenRouterCatalog() : Promise.resolve(), ...(typeof loadDirectProviderCatalog === 'function' ? ['openai', 'anthropic', 'xai', 'gemini', 'meta'].map(p => loadDirectProviderCatalog(p)) : []), typeof loadServices === 'function' ? loadServices() : Promise.resolve()]);
    selectModelsSubtab(modelsSubtab);
  }
  if (pane === 'tools') { await Promise.all([loadPermissionsSettings(), loadHooksSettings(), loadBrowserSettings(), loadPrivacySettings()]); }
  if (pane === 'memory') { await Promise.all([loadMemorySettings(options.query), loadSkillsSettings(), loadPromptLibrary().catch(() => {}), loadTransparencySettings().then(renderPersonalInstructionsFromTransparency)]); }
  if (pane === 'import') { await loadImportDiscovery(); }
  updateSettingsNavBadges();
  if (scrollTarget) {
    const targetEl = $(scrollTarget);
    if (targetEl) {
      requestAnimationFrame(() => targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  } else {
    const bodyScroller = $('#settings-dialog .settings-body');
    const paneEl = $(`#settings-pane-${pane}`);
    if (bodyScroller) bodyScroller.scrollTop = 0;
    if (paneEl) paneEl.scrollTop = 0;
    const dlg = $('#settings-dialog');
    if (dlg) dlg.scrollTop = 0;
  }
}
async function openSettings(pane = 'general', options = {}) {
  if (typeof pane !== 'string') pane = 'general';
  settingsReturnFocus = document.activeElement;
  if (typeof dismissDrawers === 'function') dismissDrawers();
  const currentTask = selectedData?.task || null;
  settingsTaskId = currentTask && currentTask.status !== 'cancelled' ? currentTask.id : null;
  delete $('#race-options').dataset.scope;
  settingsFeedback('Changes save automatically.');
  if ($('#settings-app-version') && state?.version) {
    $('#settings-app-version').textContent = 'v' + String(state.version).replace(/^v/i, '');
  }
  renderSettingsValues();
  if (!$('#settings-dialog').open) $('#settings-dialog').showModal();
  await selectSettingsPane(pane, options);
}
window.openSettings = openSettings;
async function saveSetting(action, body, task = settingsTask()) {
  if (settingsBusy) return;
  const id = task?.id || null;
  const focused = document.activeElement;
  settingsBusy = true; syncSettingsLocks(); renderComposer(); settingsFeedback('Saving…');
  try {
    if (id) {
      const { task: updated } = await api(`/api/tasks/${encodeURIComponent(id)}/${action}`, { method: 'PATCH', body: JSON.stringify(body) });
      if (selectedId === id && selectedData) renderSelected({ ...selectedData, task: updated }, true);
    } else {
      const prefs = RecoveryUI.preferences();
      localStorage.setItem('g0dc0d3.defaults', JSON.stringify(action === 'policy' ? { ...prefs, policy: RecoveryUI.updatedPolicy(body) } : { ...prefs, ...body }));
    }
    if (action === 'checks') settingsCheckDrafts.delete(id);
    settingsFeedback(task && ACTIVE.has(task.status) && action === 'policy' ? 'Saved for the next recovery attempt.' : 'Saved.');
    return true;
  } catch (error) { settingsFeedback(error.message, true); toast(error.message); return false; }
  finally { settingsBusy = false; renderSettingsValues(); renderComposer(); if (focused?.isConnected && !focused.disabled && document.activeElement === document.body && focused.getClientRects().length) focused.focus({ preventScroll: true }); }
}
async function toggleUltra(task) {
  if (settingsBusy || routeBusy || recoveryToggleBusy) return;
  recoveryToggleBusy = true;
  renderComposer(); syncSettingsLocks();
  try {
    let view = RecoveryUI.presentation(task, Date.now(), newConversationProviders());
    if (view.locked) {
      const scope = task?.id || null;
      const lock = modelSelectionLock(task);
      if (lock) { toast(lock); return; }
      try {
        await loadVeniceCatalog();
        if (scope && selectedId !== scope) return;
        const primary = task?.providerId || newConversationProviders()[0];
        const stack = (RecoveryUI.buildGodmodeLiberatedStack?.(liveProviders(), state.veniceConnectionId, veniceCatalog.models, 6) || [])
          .filter(id => id.startsWith('venice-catalog:') && id !== primary);
        const backup = stack[0] || RecoveryUI.recommendedBackup(veniceCatalog.models, primary);
        if (!backup) { await openSettings('models'); settingsFeedback('No other Venice model is available. Refresh the catalog or connect a model.', true); return; }
        if (!await selectModel(primary, { scope, backup })) return;
        task = scope ? selectedData?.task : null;
        view = RecoveryUI.presentation(task, Date.now(), newConversationProviders());
        if (await saveSetting('policy', { mode: 'adaptive', maxAttempts: view.policy.maxAttempts || 6 }, task))
          toast('GODMODƎ liberated waterfall configured (' + (providerById(backup)?.label || backup) + ')');
        return;
      } catch (error) { toast(error.message); return; }
    }
    const enabling = !view.enabled;
    const saved = await saveSetting('policy', enabling ? { mode: 'adaptive', maxAttempts: view.policy.maxAttempts || 6 } : { mode: 'ask' }, task);
    if (saved && !task) {
      if (state.veniceConnectionId && !veniceCatalog.models.length) {
        try { await loadVeniceCatalog(); } catch {}
      }
      const liberatedStack = RecoveryUI.buildGodmodeLiberatedStack?.(liveProviders(), state.veniceConnectionId, veniceCatalog.models, 6) || [];
      const godmodeDefault = liberatedStack[0]
        || RecoveryUI.findVeniceUncensored?.(liveProviders(), state.veniceConnectionId, veniceCatalog.models)
        || RecoveryUI.findOpenRouterGodmode?.(liveProviders());
      const gemini4Neon = RecoveryUI.findGemini4Neon(liveProviders(), state.veniceConnectionId, veniceCatalog.models);
      if (enabling) {
        if (godmodeDefault && (!preferredProvider || !liberatedStack.includes(preferredProvider))) {
          preferredProvider = null;
          preferredVeniceBackup = null;
          try {
            localStorage.removeItem('g0dc0d3.preferredProvider');
            localStorage.removeItem('g0dc0d3.veniceBackup');
          } catch {}
          toast('GODMODƎ enabled · routed to ' + (providerById(godmodeDefault)?.label || 'liberated stack'));
        }
      } else {
        if ((!preferredProvider || liberatedStack.includes(preferredProvider)) && gemini4Neon) {
          preferredProvider = null;
          try { localStorage.removeItem('g0dc0d3.preferredProvider'); } catch {}
          toast('GODMODƎ off · defaulting to ' + (providerById(gemini4Neon)?.label || 'Gemini 4 Neon'));
        }
      }
    } else if (saved && task && enabling && taskProviders(task).length < 2 && !modelSelectionLock(task)) {
      const curPrimary = task.providerId || taskProviders(task)[0];
      if (curPrimary) {
        let extra = [];
        if (catalogId(curPrimary)) {
          if (state.veniceConnectionId && !veniceCatalog.models.length) {
            try { await loadVeniceCatalog(); } catch {}
          }
          extra = (RecoveryUI.buildGodmodeLiberatedStack?.(liveProviders(), state.veniceConnectionId, veniceCatalog.models, 6) || [])
            .filter(id => catalogId(id) && id !== curPrimary);
        } else {
          const allGroup = Array.isArray(state.modelGroups) ? state.modelGroups.find(g => g.id === 'all-smartest') : null;
          const liveLib = (RecoveryUI.buildGodmodeLiberatedStack?.(liveProviders(), state.veniceConnectionId, [], 6) || []).filter(id => !catalogId(id));
          extra = [...new Set([...liveLib, ...(allGroup?.providerIds || [])])].filter(id => id !== curPrimary && !catalogId(id));
        }
        const nextRoute = [curPrimary, ...extra].slice(0, catalogId(curPrimary) ? 6 : 10);
        if (nextRoute.length > 1) {
          try {
            const resp = await api(`/api/tasks/${encodeURIComponent(task.id)}/providers`, { method: 'PATCH', body: JSON.stringify({ providerIds: nextRoute }) });
            if (resp?.task && selectedData?.task?.id === task.id) renderSelected({ ...selectedData, task: resp.task }, true);
          } catch {}
        }
      }
    }
    return saved;
  } finally { recoveryToggleBusy = false; renderSettingsValues(); renderComposer(); }
}
$('#settings-open').addEventListener('click', () => openSettings());
$('#settings-ultra').addEventListener('click', () => toggleUltra(settingsTask()));
$('#settings-dialog').addEventListener('close', () => {
  const opener = settingsReturnFocus?.isConnected && !settingsReturnFocus.closest('[inert]') && settingsReturnFocus.getClientRects().length ? settingsReturnFocus : $('#composer-input'); opener?.focus({ preventScroll: true });
});
$('#settings-dialog').addEventListener('click', async event => {
  const tab = event.target.closest('[data-settings-tab]'); if (tab) { selectSettingsPane(tab.dataset.settingsTab); return; }
  const modelSub = event.target.closest('[data-models-subtab]'); if (modelSub) { selectModelsSubtab(modelSub.dataset.modelsSubtab); return; }
  const hitBtn = event.target.closest('[data-search-hit]');
  if (hitBtn) {
    const box = $('#settings-search-results');
    const hit = box?._targets?.[Number(hitBtn.dataset.searchHit)];
    if (hit) {
      await selectSettingsPane(hit.tabId, hit.subtab ? { subtab: hit.subtab } : {});
      if (hit.targetEl) {
        let ancestor = hit.targetEl.parentElement;
        while (ancestor && ancestor !== $('#settings-dialog')) {
          if (ancestor.tagName === 'DETAILS') ancestor.open = true;
          ancestor = ancestor.parentElement;
        }
        hit.targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        hit.targetEl.classList.remove('settings-jump-pulse');
        void hit.targetEl.offsetWidth;
        hit.targetEl.classList.add('settings-jump-pulse');
        setTimeout(() => hit.targetEl.classList.remove('settings-jump-pulse'), 1400);
      }
    }
    return;
  }
  const scope = event.target.closest('[data-settings-scope]');
  if (scope && !settingsBusy) {
    settingsTaskId = scope.dataset.settingsScope === 'task' ? selectedData?.task?.id || null : null;
    renderSettingsValues();
    selectSettingsPane(settingsPane);
    return;
  }
  const secProfileBtn = event.target.closest('[data-security-profile]');
  if (secProfileBtn) { updatePrivacySetting({ applyProfile: secProfileBtn.dataset.securityProfile }); return; }
  const presetBtn = event.target.closest('[data-permission-preset]');
  if (presetBtn) { applyPermissionPreset(presetBtn.dataset.permissionPreset); return; }
  const delPerm = event.target.closest('[data-delete-perm-rule]');
  if (delPerm) {
    const idx = Number(delPerm.dataset.deletePermRule);
    const { rules } = activePermissionRulesForScope();
    if (Number.isInteger(idx) && idx >= 0 && idx < rules.length) {
      saveCustomPermissionRules(rules.filter((_, i) => i !== idx), 'Permission rule removed.');
    }
    return;
  }
  const delMem = event.target.closest('[data-delete-memory]');
  if (delMem) {
    delMem.disabled = true;
    try {
      await api(`/api/memory/${encodeURIComponent(delMem.dataset.deleteMemory)}`, { method: 'DELETE', body: '{}' });
      await loadMemorySettings();
      settingsFeedback('Memory deleted.');
      toast('Memory deleted.');
    } catch (error) {
      delMem.disabled = false;
      settingsFeedback(error.message, true);
      toast(error.message);
    }
    return;
  }
  if (event.target.closest('#ecosystem-import-btn')) {
    const btn = $('#ecosystem-import-btn');
    const status = $('#ecosystem-import-status');
    if (btn) btn.disabled = true;
    if (status) { status.textContent = 'Scanning Claude Code, Cursor, Codex & Gemini CLI…'; status.classList.remove('hidden'); }
    try {
      const disc = await api('/api/ecosystem/discover');
      const total = (disc.skills?.length || 0) + (disc.mcpServers?.length || 0);
      if (!total) {
        if (status) status.textContent = 'No external skills or MCP configs found in ~/.claude, ~/.cursor, ~/.codex, or ~/.gemini.';
        settingsFeedback('No external skills or MCP configs found.');
      } else {
        const res = await api('/api/ecosystem/import', { method: 'POST', body: JSON.stringify({ includeMcp: true }) });
        await loadSkillsSettings();
        const msg = `Imported ${res.importedSkills?.length || 0} skill(s) and ${res.importedMcpCount || 0} MCP server config(s) from ${(disc.sources || []).join(', ')}.`;
        if (status) status.textContent = msg;
        settingsFeedback(msg);
        toast(msg);
      }
    } catch (error) {
      if (status) status.textContent = error.message;
      settingsFeedback(error.message, true);
    } finally {
      if (btn) btn.disabled = false;
    }
    return;
  }
  const delSkill = event.target.closest('[data-delete-skill]');
  if (delSkill) {
    delSkill.disabled = true;
    try {
      await api(`/api/skills/${encodeURIComponent(delSkill.dataset.deleteSkill)}`, { method: 'DELETE', body: '{}' });
      await loadSkillsSettings();
      settingsFeedback('Skill deleted.');
      toast(`Deleted skill /${delSkill.dataset.deleteSkill}.`);
    } catch (error) {
      delSkill.disabled = false;
      settingsFeedback(error.message, true);
      toast(error.message);
    }
  }
});
$('.settings-tabs').addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  const buttons = $$('[data-settings-tab]'), index = buttons.indexOf(document.activeElement); if (index < 0) return;
  event.preventDefault(); const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + buttons.length) % buttons.length;
  buttons[next].focus(); selectSettingsPane(buttons[next].dataset.settingsTab);
});
$('#settings-dialog').addEventListener('change', event => {
  const input = event.target;
  if (input.matches('[data-privacy-toggle]')) {
    updatePrivacySetting(input.dataset.privacyToggle, input.checked);
    return;
  }
  if (input.matches('[data-browser-setting]')) {
    updateBrowserSetting(input.dataset.browserSetting, input.checked);
    return;
  }
  if (input.matches('[data-alert-bool]')) {
    const key = input.dataset.alertBool;
    if (key === 'notificationsEnabled' && input.checked && window.G0DAlerts) {
      const currentPerm = window.G0DAlerts.getPermissionStatus();
      if (currentPerm === 'default') {
        window.G0DAlerts.requestNotificationPermission({ enableOnGrant: true }).then(status => {
          const granted = status === 'granted';
          if (!granted) window.G0DAlerts.update({ notificationsEnabled: false });
          renderAlertsSettings();
          updateSettingsNavBadges();
          settingsFeedback(granted ? 'Desktop notifications enabled.' : 'Notification permission was not granted.', !granted);
        });
        return;
      }
      if (currentPerm === 'denied' || currentPerm === 'unsupported') {
        input.checked = false;
        window.G0DAlerts.update({ notificationsEnabled: false });
        renderAlertsSettings();
        settingsFeedback(currentPerm === 'denied' ? 'Notifications are blocked in macOS / browser settings.' : 'Desktop notifications are unavailable in this environment.', true);
        return;
      }
    }
    window.G0DAlerts?.update?.({ [key]: input.checked });
    renderAlertsSettings();
    updateSettingsNavBadges();
    settingsFeedback(key === 'muted' ? (input.checked ? 'Muted all sounds & notifications.' : 'Unmuted sounds & notifications.') : 'Alert preference saved on this device.');
    return;
  }
  if (input.matches('[data-alert-event]')) {
    const evKey = input.dataset.alertEvent;
    window.G0DAlerts?.update?.({ events: { [evKey]: input.checked } });
    renderAlertsSettings();
    updateSettingsNavBadges();
    settingsFeedback('Event alert preference saved.');
    return;
  }
  if (input.id === 'alerts-volume') {
    const vol = Number(input.value);
    window.G0DAlerts?.update?.({ volume: vol });
    setText('#alerts-volume-val', `${vol}%`);
    window.G0DAlerts?.playSound?.('completed', { force: true });
    settingsFeedback(`Sound volume set to ${vol}%.`);
    return;
  }
  if (input.matches('[data-qol]')) {
    const key = input.dataset.qol;
    window.G0DQol?.update?.({ [key]: input.checked });
    if (key === 'expandThinking' && selectedData) renderSelected(selectedData, true);
    settingsFeedback('Quality-of-life preference saved on this device.');
    return;
  }
  if (input.name === 'qol-send-key') {
    window.G0DQol?.update?.({ sendKey: input.value });
    settingsFeedback(input.value === 'mod_enter' ? 'Send shortcut set to ⌘/Ctrl + Enter.' : 'Send shortcut set to Enter.');
    return;
  }
  if (input.name === 'qol-diff-mode') {
    const mode = input.value === 'split' ? 'split' : 'unified';
    try { localStorage.setItem('g0dc0d3.diffViewMode', mode); } catch {}
    if (typeof diffViewMode !== 'undefined') diffViewMode = mode;
    if (selectedData && typeof renderChanges === 'function') {
      if (typeof changesSignature !== 'undefined') changesSignature = '';
      renderChanges(selectedData.diff || []);
    }
    settingsFeedback(`Default diff layout set to ${mode === 'split' ? 'side-by-side' : 'unified'}.`);
    return;
  }
  if (input.matches('[data-policy]')) {
    if (!input.checkValidity()) { input.reportValidity(); return; }
    const key = input.dataset.policy;
    const value = input.type === 'checkbox' ? input.checked : key === 'strategies' ? input.value.split(',').map(x => x.trim()).filter(Boolean) : key === 'requestTimeoutMs' ? RecoveryUI.milliseconds(input.value) : Number(input.value);
    saveSetting('policy', { [key]: value });
  } else if (input.name === 'settings-mode') saveSetting('policy', { mode: input.value });
  else if (input.name === 'settings-persona') saveSetting('persona', { persona: input.value });
  else if (input.name === 'settings-text-size') {
    applyTextSize(input.value); resizeComposer();
    const dlg = $('#settings-dialog');
    if (dlg) dlg.scrollTop = 0;
    try { localStorage.setItem('g0dc0d3.display', JSON.stringify({ textSize: input.value })); settingsFeedback('Saved on this device.'); } catch { settingsFeedback('Changed for this visit. Could not save.', true); }
  } else if (input.closest('#execution-form')) {
    if (!$('#execution-form').reportValidity()) return;
    if (!$('#settings-execution').checked) $('#settings-network').checked = false;
    saveSetting('execution', { enabled: $('#settings-execution').checked, network: $('#settings-network').checked, timeoutMs: Math.round(Number($('#settings-command-timeout').value) * 1000) });
  }
});
$('#execution-form').addEventListener('submit', event => event.preventDefault());
$('#permission-rule-add-form')?.addEventListener('submit', event => {
  event.preventDefault();
  const action = $('#perm-rule-action')?.value || 'ask';
  const tool = $('#perm-rule-tool')?.value?.trim();
  const pattern = $('#perm-rule-pattern')?.value?.trim();
  const reason = $('#perm-rule-reason')?.value?.trim();
  if (!tool) return;
  const { rules } = activePermissionRulesForScope();
  const nextRule = { tool, action, ...(pattern ? { pattern } : {}), ...(reason ? { reason } : {}) };
  saveCustomPermissionRules([...rules, nextRule], `Added ${action.toUpperCase()} rule for ${tool}.`).then(() => {
    if ($('#perm-rule-tool')) $('#perm-rule-tool').value = '';
    if ($('#perm-rule-pattern')) $('#perm-rule-pattern').value = '';
    if ($('#perm-rule-reason')) $('#perm-rule-reason').value = '';
  });
});
$('#checks-form').addEventListener('submit', event => { event.preventDefault(); saveSetting('checks', { checks: $('#settings-checks').value.split('\n').map(x => x.trim()).filter(Boolean).map((command, i) => ({ name: `Project check ${i + 1}`, command })) }); });
$('#memory-search').addEventListener('input', () => {
  clearTimeout(memorySearchTimer);
  memorySearchTimer = setTimeout(() => loadMemorySettings(), 180);
});
$('#memory-add-form').addEventListener('submit', async event => {
  event.preventDefault();
  const title = ($('#memory-title')?.value || '').trim();
  const content = ($('#memory-content')?.value || '').trim();
  const scope = $('#memory-scope')?.value || 'global';
  const tags = ($('#memory-tags')?.value || '').split(',').map(t => t.trim()).filter(Boolean);
  if (!title || !content) return;
  const submitBtn = $('#memory-add-submit');
  if (submitBtn) submitBtn.disabled = true;
  settingsFeedback('Saving memory…');
  try {
    const kind = $('#memory-kind')?.value || 'fact';
    const payload = { title, content, kind, scope: scope === 'project' && selectedId ? 'project' : 'global', tags };
    if (payload.scope === 'project') payload.taskId = selectedId;
    await api('/api/memory', { method: 'POST', body: JSON.stringify(payload) });
    $('#memory-add-form').reset();
    await loadMemorySettings();
    settingsFeedback('Memory saved.');
    toast(`Saved memory: ${title}`);
  } catch (error) {
    settingsFeedback(error.message, true);
    toast(error.message);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
});
$('#skill-add-form').addEventListener('submit', async event => {
  event.preventDefault();
  const name = ($('#skill-name')?.value || '').trim().toLowerCase();
  const description = ($('#skill-description')?.value || '').trim();
  const body = ($('#skill-body')?.value || '').trim();
  const mode = $('#skill-mode')?.value || '';
  if (!name || !body) return;
  const submitBtn = $('#skill-add-submit');
  if (submitBtn) submitBtn.disabled = true;
  settingsFeedback('Saving skill…');
  try {
    await api('/api/skills', { method: 'POST', body: JSON.stringify({ name, description, body, ...(mode ? { mode } : {}) }) });
    $('#skill-add-form').reset();
    await loadSkillsSettings();
    settingsFeedback(`Saved skill /${name}.`);
    toast(`Saved reusable skill /${name}.`);
  } catch (error) {
    settingsFeedback(error.message, true);
    toast(error.message);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
});
$('#learning-reset').addEventListener('click', async () => {
  const ok = await confirmModal({
    title: 'Reset local learning & routing Elo?',
    message: 'This clears learned model win rates, latency profiles, and domain routing stats on this device.',
    confirmLabel: 'Reset learning',
    danger: true,
  });
  if (!ok) return;
  try { await api('/api/learning', { method: 'DELETE', body: '{}' }); await loadLearning(); settingsFeedback('Local learning reset.'); } catch (error) { settingsFeedback(error.message, true); }
});
$('#privacy-audit-clear').addEventListener('click', async () => { try { const data = await api('/api/privacy/audit', { method: 'DELETE', body: '{}' }); renderPrivacySettings(data); settingsFeedback('Outbound audit log cleared.'); } catch (error) { settingsFeedback(error.message, true); } });
$('#privacy-scope-save')?.addEventListener('click', () => {
  const scopeAllow = ($('#privacy-scope-allow')?.value || '').split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
  const scopeDeny = ($('#privacy-scope-deny')?.value || '').split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
  updatePrivacySetting({ scopeAllow, scopeDeny });
});
$('#privacy-burn-btn')?.addEventListener('click', async () => {
  const ok = await confirmModal({
    title: 'Burn session data?',
    message: 'Clears outbound audit logs, local routing learning, learned refusal patterns, and closes all ephemeral browser profiles. Your saved chats remain intact.',
    confirmLabel: 'Burn session data',
    danger: true,
  });
  if (!ok) return;
  const btn = $('#privacy-burn-btn');
  if (btn) btn.disabled = true;
  settingsFeedback('Burning session telemetry, learning, and ephemeral browser profiles…');
  try {
    const res = await api('/api/privacy/burn', { method: 'POST', body: JSON.stringify({ includeTasks: false }) });
    if (res.privacy) renderPrivacySettings(res.privacy);
    if (res.overseer && typeof overseerData !== 'undefined') {
      overseerData = res.overseer;
      state.overseer = res.overseer;
    }
    if (typeof refresh === 'function') await refresh().catch(() => {});
    if (typeof renderOverseerSection === 'function') renderOverseerSection();
    if (typeof renderOverseerEdge === 'function') renderOverseerEdge();
    settingsFeedback('Session burned: cleared outbound audit, local learning, refusal patterns & ephemeral browsers.');
    toast('Session burned cleanly.');
  } catch (error) {
    settingsFeedback(error.message, true);
    toast(error.message);
  } finally {
    if (btn) btn.disabled = false;
  }
});
$('#drafts-clear').addEventListener('click', async () => {
  const ok = await confirmModal({
    title: 'Clear all saved drafts?',
    message: 'This clears unsent composer text across all conversations and your current input box.',
    confirmLabel: 'Clear drafts',
    danger: true,
  });
  if (!ok) return;
  composerDrafts.clear(); composerDraftTimes.clear(); saveComposerDraft('welcome', ''); $('#composer-input').value = ''; resizeComposer(); renderComposer(); settingsFeedback(draftStorageAvailable ? 'Saved drafts cleared.' : 'Could not clear stored drafts.', !draftStorageAvailable);
});
$('#benchmark-open')?.addEventListener('click', () => { openBenchmark(); });
$('#welcome-create')?.addEventListener('click', () => { $('#settings-dialog')?.close(); openCreate(); });
$('#qol-reset-layout')?.addEventListener('click', () => {
  window.G0DQol?.resetLayout?.();
  settingsFeedback('All panel sizes and splitters reset to defaults.');
  toast('Panel layout reset to defaults.');
});
$('#qol-clear-recent')?.addEventListener('click', () => {
  window.G0DQol?.clearRecentModels?.();
  settingsFeedback('Recent models list cleared.');
  toast('Recent models cleared.');
});
$('#settings-global-search')?.addEventListener('input', event => {
  renderSettingsSearchResults(event.target.value);
});
window.addEventListener('keydown', event => {
  if (!$('#settings-dialog')?.open) return;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
    event.preventDefault();
    const s = $('#settings-global-search');
    if (s) { s.focus(); s.select(); }
  }
});
$('#qol-open-alerts')?.addEventListener('click', () => {
  selectSettingsPane('notifications');
});
$('#qol-test-chime')?.addEventListener('click', () => {
  window.G0DQol?.playChime?.('done', { force: true });
  settingsFeedback('Played completion chime.');
});
$('#alerts-volume')?.addEventListener('input', event => {
  setText('#alerts-volume-val', `${event.target.value}%`);
});
$('#alerts-pack-grid')?.addEventListener('click', event => {
  const btn = event.target.closest('[data-alert-pack]');
  if (!btn || !window.G0DAlerts) return;
  const pack = btn.dataset.alertPack;
  window.G0DAlerts.update({ soundPack: pack, soundsEnabled: true, muted: false });
  renderAlertsSettings();
  updateSettingsNavBadges();
  window.G0DAlerts.playSound('completed', { force: true, packOverride: pack });
  settingsFeedback(`Sound pack set to ${btn.querySelector('strong')?.textContent || pack}.`);
});
$('#settings-section-notifications')?.addEventListener('click', async event => {
  const preview = event.target.closest('[data-alert-preview]');
  if (preview && window.G0DAlerts) {
    const kind = preview.dataset.alertPreview;
    window.G0DAlerts.playSound(kind, { force: true });
    settingsFeedback(`Played ${kind} alert sound.`);
    return;
  }
  if (event.target.closest('#alerts-request-perm') && window.G0DAlerts) {
    const status = await window.G0DAlerts.requestNotificationPermission();
    if (status === 'granted') {
      window.G0DAlerts.update({ notificationsEnabled: true });
    }
    renderAlertsSettings();
    updateSettingsNavBadges();
    settingsFeedback(status === 'granted' ? 'Desktop notification permission granted.' : 'Permission was not granted.', status !== 'granted');
    return;
  }
  if (event.target.closest('#alerts-test-notif') && window.G0DAlerts) {
    const perm = window.G0DAlerts.getPermissionStatus();
    if (perm === 'default') {
      const next = await window.G0DAlerts.requestNotificationPermission();
      renderAlertsSettings();
      if (next !== 'granted') { settingsFeedback('Allow notification permission first to test banners.', true); return; }
    } else if (perm !== 'granted') {
      settingsFeedback('Notification permission is blocked or unavailable.', true);
      return;
    }
    window.G0DAlerts.sendNotification('completed', {
      title: 'G0DM0D3 · Test Notification',
      body: 'Optional desktop notifications are active on this device.',
      force: true,
    });
    settingsFeedback('Sent test desktop notification.');
    return;
  }
  if (event.target.closest('#alerts-test-all') && window.G0DAlerts) {
    window.G0DAlerts.playSound('completed', { force: true });
    if (window.G0DAlerts.getPermissionStatus() === 'granted') {
      window.G0DAlerts.sendNotification('completed', {
        title: 'G0DM0D3 · Alert Check',
        body: 'Sounds and desktop notifications are working.',
        force: true,
      });
    }
    settingsFeedback('Triggered test sound & alert.');
  }
});
window.addEventListener('godcode-alerts-changed', () => {
  if ($('#settings-dialog')?.open) {
    renderAlertsSettings();
    updateSettingsNavBadges();
  }
});
$('#personal-instructions-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  const val = $('#personal-instructions-input')?.value || '';
  await patchTransparency({ prompts: { customAppend: val } }, val.trim() ? 'Saved personal instructions.' : 'Cleared personal instructions.');
  renderPersonalInstructionsFromTransparency();
  updateSettingsNavBadges();
});
$('#personal-instructions-clear')?.addEventListener('click', async () => {
  if ($('#personal-instructions-input')) $('#personal-instructions-input').value = '';
  await resetTransparencyAction({ promptId: 'customAppend' }, 'Cleared personal instructions.');
  renderPersonalInstructionsFromTransparency();
  updateSettingsNavBadges();
});
function buildPreferencesSnapshot() {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    theme: window.G0DThemes?.current?.()?.id || 'obsidian',
    textSize: document.documentElement.dataset.textSize || 'comfortable',
    qol: window.G0DQol?.get?.() || {},
    diffViewMode: localStorage.getItem('g0dc0d3.diffViewMode') || 'unified',
    defaults: RecoveryUI.preferences(),
  };
}
$('#qol-export-prefs')?.addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(buildPreferencesSnapshot(), null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'g0dm0d3-preferences.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  settingsFeedback('Downloaded g0dm0d3-preferences.json (zero keys or chats).');
  toast('Exported preferences JSON.');
});
$('#qol-import-prefs')?.addEventListener('click', () => $('#qol-import-file')?.click());
$('#qol-import-file')?.addEventListener('change', async event => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  try {
    const raw = JSON.parse(await file.text());
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid JSON preferences object.');
    if (typeof raw.theme === 'string') window.G0DThemes?.apply?.(raw.theme, { persist: true, notify: false });
    if (['comfortable', 'large', 'extra-large'].includes(raw.textSize)) {
      applyTextSize(raw.textSize);
      localStorage.setItem('g0dc0d3.display', JSON.stringify({ textSize: raw.textSize }));
    }
    if (raw.qol && typeof raw.qol === 'object') window.G0DQol?.update?.(raw.qol);
    if (['unified', 'split'].includes(raw.diffViewMode)) {
      localStorage.setItem('g0dc0d3.diffViewMode', raw.diffViewMode);
      if (typeof diffViewMode !== 'undefined') diffViewMode = raw.diffViewMode;
    }
    if (raw.defaults && typeof raw.defaults === 'object' && !Array.isArray(raw.defaults)) {
      const validPersona = ['plinian', 'focused'].includes(raw.defaults.persona) ? raw.defaults.persona : null;
      const validPolicy = raw.defaults.policy && typeof raw.defaults.policy === 'object' && !Array.isArray(raw.defaults.policy) ? raw.defaults.policy : null;
      const merged = { ...RecoveryUI.preferences(), ...(validPersona ? { persona: validPersona } : {}), ...(validPolicy ? { policy: RecoveryUI.updatedPolicy(validPolicy) } : {}) };
      localStorage.setItem('g0dc0d3.defaults', JSON.stringify(merged));
    }
    renderSettingsValues();
    renderComposer();
    updateSettingsNavBadges();
    settingsFeedback('Imported preferences from JSON.');
    toast('Preferences imported cleanly.');
  } catch (err) {
    settingsFeedback(`Import failed: ${err.message}`, true);
    toast(`Import failed: ${err.message}`);
  }
});
$('#qol-copy-prefs')?.addEventListener('click', async () => {
  const payload = buildPreferencesSnapshot();
  try {
    await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
    settingsFeedback('Preferences JSON copied to clipboard (no keys or chats included).');
    toast('Copied preferences JSON.');
  } catch {
    settingsFeedback('Clipboard unavailable in this context.', true);
  }
});
$('#create-execution').addEventListener('change', () => { $('#create-network').disabled = !$('#create-execution').checked; if (!$('#create-execution').checked) $('#create-network').checked = false; });
document.addEventListener('click', event => { if (event.target.closest('[data-command-settings]')) openSettings('tools'); });

$('#settings-checks').addEventListener('input', () => { if (settingsTaskId) settingsCheckDrafts.set(settingsTaskId, $('#settings-checks').value); });

function renderRaceOptions(task) {
  const panel = $('#race-options');
  if (!panel) return;
  const models = typeof availableArenaModels === 'function' ? availableArenaModels() : (veniceCatalog.models || []);
  const config = task ? task.answerRace : RecoveryUI.preferences().answerRace;
  panel.hidden = models.length < 2 || Boolean(task && task.workspaceKind !== 'conversation');
  if (panel.hidden) return;
  const isManualArena = (ultraRouterData?.settings?.mode || state.router?.mode) === 'manual_arena';
  const scope = JSON.stringify([task?.id || 'defaults', config || null, isManualArena]);
  const changed = panel.dataset.scope !== scope;
  panel.dataset.scope = scope;
  if (changed) {
    $('#race-enabled').checked = Boolean(config || isManualArena);
    setText('#race-feedback', '');
  }
  const preferred = task?.providerId || newConversationProviders()[0];
  const first = models.some(m => m.id === preferred) ? preferred : (RecoveryUI.recommendedBackup(models, null) || models[0]?.id);
  const second = RecoveryUI.recommendedBackup(models, first) || models.find(m => m.id !== first)?.id || '';
  const third = models.find(m => m.id !== first && m.id !== second)?.id || '';
  const judgeTiers = [
    /gemini[-_.]?4(?:[._-]0)?[-_.]?neon|\bneon[-_.]?4\b/i,
    /claude[-_.]?(?:opus[-_.]?[45]|(?:4|5)(?:[-_.]?\d)?[-_.]?opus)/i,
    /(?:openai[-_.]?)?gpt[-_.]?(?:6(?:[._-]?[12])?[-_.]?(?:astra|sol|luna|terra)|5(?:[._-]?[456])(?!.*(?:mini|nano)))/i,
    /claude[-_.]?(?:sonnet[-_.]?[45]|(?:4|5)(?:[-_.]?\d)?[-_.]?sonnet)/i,
    /abliterat(?:ion|ed)[-_.]?(?:abliterated[-_.]?)?(?:model[-_.]?)?large/i,
    /hermes[-_.]?4[-_.]?405b|deepseek[-_.]?v4(?!.*flash)|grok[-_.]?4|qwen[-_.]?3[-_.]?[67][-_.]?plus/i,
  ];
  const writerSet = new Set([first, second, third].filter(Boolean));
  const pickDefaultJudge = (list) => {
    for (const pat of judgeTiers) {
      const hit = list.find(m => pat.test(`${m.id} ${m.model || ''} ${m.label || ''}`));
      if (hit) return hit.id;
    }
    return null;
  };
  const independentModels = models.filter(m => !writerSet.has(m.id));
  const judge = pickDefaultJudge(independentModels) || pickDefaultJudge(models) || independentModels[0]?.id || second || first;
  const saved = config
    ? [config.models?.[0] || '', config.models?.[1] || '', config.models?.[2] || '', config.models?.[3] || '', config.judge || '']
    : [first || '', second || '', third || '', '', judge || ''];
  const selectors = [
    ['#race-first', 'Choose Writer A'],
    ['#race-second', 'Choose Writer B'],
    ['#race-third', 'None (2-model race)'],
    ['#race-fourth', 'None'],
    ['#race-judge', 'Choose Blind Judge']
  ];
  const key = models.map(m => m.id).join('|');
  const modelIds = new Set(models.map(m => m.id));
  selectors.forEach(([selector, placeholder], i) => {
    const el = $(selector);
    if (!el) return;
    const prev = el.value;
    const value = changed ? saved[i] : (prev && modelIds.has(prev) ? prev : saved[i]);
    if (settingsListContents.get(el) !== key) {
      el.replaceChildren(
        new Option(placeholder, ''),
        ...models.map(m => new Option(m.label === m.model ? m.model : `${m.label || m.id}${m.model && !String(m.label || '').includes(m.model) ? ` · ${m.model}` : ''}`, m.id))
      );
      settingsListContents.set(el, key);
    }
    el.value = value && modelIds.has(value) ? value : '';
  });
  syncRaceControls();
}
function syncRaceControls(event) {
  const task = settingsTask(), locked = settingsBusy || Boolean(task?.draining) || ACTIVE.has(task?.status) || task?.status === 'cancelled';
  if (event?.target?.matches?.('.race-selectors select') && !locked) {
    $('#race-enabled').checked = true;
  }
  const enabled = $('#race-enabled').checked;
  $('#race-enabled').disabled = locked;
  // Never disable the model dropdowns when unchecked — picking any writer/judge auto-checks Pin custom Conclave lineup.
  $$('.race-selectors select').forEach(el => el.disabled = locked);
  const chosen = ['#race-first', '#race-second', '#race-third', '#race-fourth'].map(s => $(s)?.value || '').filter(Boolean);
  const unique = new Set(chosen);
  const dup = unique.size !== chosen.length;
  const a = $('#race-first')?.value, b = $('#race-second')?.value, j = $('#race-judge')?.value;
  $('#race-save').disabled = locked || (enabled && (!a || !b || !j || dup));
  if (locked) {
    setText('#race-feedback', ACTIVE.has(task?.status) || task?.draining ? 'Pause the active task (or start a new chat) to edit its Conclave lineup.' : '');
  } else {
    setText('#race-feedback', enabled && dup ? 'Choose distinct models for each writer slot.' : '');
  }
}
$('#race-options').addEventListener('change', syncRaceControls);
$('#race-save').addEventListener('click', async () => {
  const task = settingsTask(), enabled = $('#race-enabled').checked;
  const writers = ['#race-first', '#race-second', '#race-third', '#race-fourth'].map(s => $(s)?.value || '').filter(Boolean);
  const answerRace = enabled ? { models: writers, judge: $('#race-judge').value } : null;
  const ok = await saveSetting('answer-race', { answerRace }, task);
  if (!ok) return;
  if (enabled) {
    await updateUltraRouter({ mode: 'manual_arena' }).catch(() => {});
  } else if ((ultraRouterData?.settings?.mode || state.router?.mode) === 'manual_arena') {
    await updateUltraRouter({ mode: 'off' }).catch(() => {});
  }
  delete $('#race-options').dataset.scope;
  renderRaceOptions(settingsTask());
});

/* ── System Prompts, Tool Schemas & Prefills/Injections Lab ────────────── */
let transparencyState = null;
let transSubtab = 'prompts';
let transToolCategory = 'All';
let transWireMode = 'directChat';

async function loadBrowserSettings() {
  try {
    const data = await api('/api/browser/settings');
    const st = data?.settings || {};
    if ($('#browser-visible-window')) $('#browser-visible-window').checked = Boolean(st.visibleWindow);
    if ($('#browser-live-mirror')) $('#browser-live-mirror').checked = st.liveMirror !== false;
    if ($('#browser-auto-open')) $('#browser-auto-open').checked = st.autoOpenMirror !== false;
    const badge = $('#browser-chromium-badge');
    if (badge) {
      badge.textContent = data?.chromiumAvailable ? (st.visibleWindow ? 'Window Mode' : 'Headless Mirror') : 'No Chromium';
      badge.className = `meta-chip ${data?.chromiumAvailable ? '' : 'neutral'}`;
    }
  } catch {}
}
window.loadBrowserSettings = loadBrowserSettings;
async function updateBrowserSetting(key, value) {
  try {
    const data = await api('/api/browser/settings', { method: 'PATCH', body: JSON.stringify({ [key]: Boolean(value) }) });
    const st = data?.settings || {};
    if ($('#browser-visible-window')) $('#browser-visible-window').checked = Boolean(st.visibleWindow);
    if ($('#browser-live-mirror')) $('#browser-live-mirror').checked = st.liveMirror !== false;
    if ($('#browser-auto-open')) $('#browser-auto-open').checked = st.autoOpenMirror !== false;
    const badge = $('#browser-chromium-badge');
    if (badge && data?.chromiumAvailable) badge.textContent = st.visibleWindow ? 'Window Mode' : 'Headless Mirror';
    window.G0DBrowserLive?.loadStatus?.();
    settingsFeedback(key === 'visibleWindow'
      ? (st.visibleWindow ? 'Non-headless visible browser window enabled for new sessions.' : 'Headless live mirror restored as default.')
      : 'Browser viewer preference saved.');
  } catch (err) {
    settingsFeedback(err.message || 'Could not save browser setting.', true);
    loadBrowserSettings();
  }
}

function selectTransparencySubtab(subtab) {
  transSubtab = ['prompts', 'tools', 'lab', 'wire'].includes(subtab) ? subtab : 'prompts';
  $$('[data-trans-subtab]').forEach(btn => {
    const active = btn.dataset.transSubtab === transSubtab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  for (const id of ['prompts', 'tools', 'lab', 'wire']) {
    const panel = $(`#trans-panel-${id}`);
    if (panel) panel.classList.toggle('hidden', id !== transSubtab);
  }
  if (transparencyState && transSubtab === 'wire') renderTransparencyWire();
}

async function loadTransparencySettings() {
  try {
    const task = settingsTask();
    const qs = task ? `?taskId=${encodeURIComponent(task.id)}` : '';
    transparencyState = await api(`/api/transparency${qs}`);
    renderTransparencySettings();
  } catch (error) {
    settingsFeedback(error.message, true);
  }
}

function renderTransparencySummary() {
  const data = transparencyState;
  if (!data) return;
  const c = data.overrideCount || {};
  const parts = [];
  if (c.prompts) parts.push(`${c.prompts} prompt${c.prompts === 1 ? '' : 's'} edited`);
  if (c.tools) parts.push(`${c.tools} tool${c.tools === 1 ? '' : 's'} customized`);
  if (c.disabledTools) parts.push(`${c.disabledTools} disabled`);
  if (c.injectionsActive) parts.push('Prefill Lab ON');
  setText('#transparency-summary-badge', parts.length ? parts.join(' · ') : 'All defaults active');
  setText('#trans-tools-count', String((data.tools || []).length));
}

function renderTransparencyPrompts() {
  const container = $('#trans-prompts-list');
  if (!container || !transparencyState) return;
  const q = ($('#trans-prompt-search')?.value || '').trim().toLowerCase();
  const items = (transparencyState.prompts || []).filter(p =>
    !q || `${p.id} ${p.group} ${p.title} ${p.description} ${p.value}`.toLowerCase().includes(q)
  );
  if (!items.length) {
    container.innerHTML = '<p class="field-help">No system prompt blocks match your search.</p>';
    return;
  }
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.group)) groups.set(item.group, []);
    groups.get(item.group).push(item);
  }
  container.innerHTML = [...groups.entries()].map(([groupName, entries]) => `
    <div class="transparency-group">
      <h4 class="transparency-group-title">${escapeHTML(groupName)}</h4>
      ${entries.map(p => `
        <details class="transparency-card${p.overridden ? ' is-customized' : ''}" data-prompt-card="${escapeHTML(p.id)}"${p.overridden || p.id === 'customAppend' ? ' open' : ''}>
          <summary class="transparency-card-summary">
            <div class="transparency-card-meta">
              <strong>${escapeHTML(p.title)}</strong>
              <code>${escapeHTML(p.id)}</code>
              ${p.overridden ? '<span class="trans-pill trans-pill-custom">Customized</span>' : ''}
            </div>
            <span class="trans-char-count">${escapeHTML(String(p.value.length))} chars</span>
          </summary>
          <div class="transparency-card-body">
            <p class="field-help">${escapeHTML(p.description)}</p>
            <textarea class="transparency-code-input" data-prompt-input="${escapeHTML(p.id)}" rows="${p.id === 'customAppend' ? 3 : Math.min(12, Math.max(4, Math.ceil(p.value.length / 110)))}" spellcheck="false" aria-label="${escapeHTML(p.title)}">${escapeHTML(p.value)}</textarea>
            <div class="transparency-card-actions">
              <button type="button" class="button button-primary" data-save-prompt="${escapeHTML(p.id)}">Save prompt</button>
              <button type="button" class="button button-quiet" data-reset-prompt="${escapeHTML(p.id)}"${p.overridden ? '' : ' disabled'}>Reset to default</button>
            </div>
          </div>
        </details>
      `).join('')}
    </div>
  `).join('');
}

function renderTransparencyTools() {
  const container = $('#trans-tools-list');
  const catsEl = $('#trans-tool-categories');
  if (!container || !transparencyState) return;
  const allTools = transparencyState.tools || [];
  const cats = ['All', ...new Set(allTools.map(t => t.category))];
  if (catsEl) {
    catsEl.innerHTML = cats.map(cat =>
      `<button type="button" class="trans-cat-pill${transToolCategory === cat ? ' active' : ''}" data-trans-cat="${escapeHTML(cat)}">${escapeHTML(cat)}</button>`
    ).join('');
  }
  const q = ($('#trans-tool-search')?.value || '').trim().toLowerCase();
  const filtered = allTools.filter(t =>
    (transToolCategory === 'All' || t.category === transToolCategory)
    && (!q || `${t.name} ${t.category} ${t.description}`.toLowerCase().includes(q))
  );
  if (!filtered.length) {
    container.innerHTML = '<p class="field-help">No tools match that filter.</p>';
    return;
  }
  container.innerHTML = filtered.map(t => `
    <details class="transparency-card${t.overridden ? ' is-customized' : ''}${!t.enabled ? ' is-disabled-tool' : ''}" data-tool-card="${escapeHTML(t.name)}"${t.overridden ? ' open' : ''}>
      <summary class="transparency-card-summary">
        <div class="transparency-card-meta">
          <strong><code>${escapeHTML(t.name)}</code></strong>
          <span class="trans-pill">${escapeHTML(t.category)}</span>
          ${!t.enabled ? '<span class="trans-pill trans-pill-off">Disabled</span>' : ''}
          ${t.overridden && t.enabled ? '<span class="trans-pill trans-pill-custom">Customized</span>' : ''}
        </div>
        <span class="trans-char-count">${escapeHTML(String(Object.keys(t.parameters?.properties || {}).length))} params</span>
      </summary>
      <div class="transparency-card-body">
        <div class="setting-row trans-tool-toggle-row">
          <label for="trans-tool-en-${escapeHTML(t.name.replace(/\./g, '-'))}">Advertise tool to models<small>Disable to hide <code>${escapeHTML(t.name)}</code> from model tool lists.</small></label>
          <input type="checkbox" role="switch" class="toggle" id="trans-tool-en-${escapeHTML(t.name.replace(/\./g, '-'))}" data-tool-enabled="${escapeHTML(t.name)}" ${t.enabled ? 'checked' : ''}>
        </div>
        <label class="field-label">Description sent to model</label>
        <textarea class="transparency-code-input" data-tool-desc="${escapeHTML(t.name)}" rows="3" spellcheck="false">${escapeHTML(t.description)}</textarea>
        <label class="field-label">Parameters JSON Schema</label>
        <textarea class="transparency-code-input" data-tool-params="${escapeHTML(t.name)}" rows="7" spellcheck="false">${escapeHTML(JSON.stringify(t.parameters, null, 2))}</textarea>
        <p class="form-feedback error hidden" data-tool-error="${escapeHTML(t.name)}" role="alert"></p>
        <details class="trans-result-schema">
          <summary>Result JSON Schema (read-only contract)</summary>
          <pre class="wire-pre">${escapeHTML(JSON.stringify(t.resultSchema, null, 2))}</pre>
        </details>
        <div class="transparency-card-actions">
          <button type="button" class="button button-primary" data-save-tool="${escapeHTML(t.name)}">Save tool schema</button>
          <button type="button" class="button button-quiet" data-reset-tool="${escapeHTML(t.name)}"${t.overridden ? '' : ' disabled'}>Reset default</button>
        </div>
      </div>
    </details>
  `).join('');
}

function renderTransparencyLab() {
  if (!transparencyState) return;
  const inj = transparencyState.injections || {};
  if ($('#lab-injections-enabled')) $('#lab-injections-enabled').checked = Boolean(inj.enabled);
  if ($('#lab-stitch-prefill')) $('#lab-stitch-prefill').checked = inj.stitchPrefill !== false;
  if ($('#lab-system-prefix')) $('#lab-system-prefix').value = inj.systemPrefix || '';
  if ($('#lab-system-suffix')) $('#lab-system-suffix').value = inj.systemSuffix || '';
  if ($('#lab-fewshot-user')) $('#lab-fewshot-user').value = inj.fewShotUser || '';
  if ($('#lab-fewshot-assistant')) $('#lab-fewshot-assistant').value = inj.fewShotAssistant || '';
  if ($('#lab-user-prefix')) $('#lab-user-prefix').value = inj.userPrefix || '';
  if ($('#lab-user-suffix')) $('#lab-user-suffix').value = inj.userSuffix || '';
  if ($('#lab-reasoning-prefill')) $('#lab-reasoning-prefill').value = inj.reasoningPrefill || '';
  if ($('#lab-assistant-prefill')) $('#lab-assistant-prefill').value = inj.assistantPrefill || '';
  const presetsRow = $('#lab-presets-row');
  if (presetsRow) {
    presetsRow.innerHTML = (transparencyState.presets || []).map(p =>
      `<button type="button" class="button button-secondary lab-preset-btn" data-lab-preset="${escapeHTML(p.id)}" title="${escapeHTML(p.description)}">${escapeHTML(p.label)}</button>`
    ).join('');
  }
}

function renderTransparencyWire() {
  if (!transparencyState?.compiledPreview) return;
  const prev = transparencyState.compiledPreview;
  const active = transWireMode === 'agentLoop' ? prev.agentLoop : prev.directChat;
  $$('#wire-mode-switch [data-wire-mode]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.wireMode === transWireMode)));
  setText('#wire-stats-badge', `${(active.chars || 0).toLocaleString()} chars · ~${(active.approxTokens || 0).toLocaleString()} tokens`);
  setText('#wire-scope-note', prev.taskTitle ? `Live preview for active chat: ${prev.taskTitle}` : 'Live preview for default new conversation (open a chat to inspect its exact task state).');
  setText('#wire-system-preview', active.system || '');
  setText('#wire-tools-count', String(prev.activeToolCount ?? 0));
  setText('#wire-tools-preview', JSON.stringify(prev.activeTools || [], null, 2));
  const msgWrap = $('#wire-messages-wrap');
  const msgList = $('#wire-messages-list');
  const wireMsgs = prev.directChat?.wireMessages || [];
  if (msgWrap && msgList) {
    msgWrap.classList.toggle('hidden', transWireMode !== 'directChat');
    msgList.innerHTML = wireMsgs.map((m, idx) => `
      <div class="wire-msg-row">
        <div class="wire-msg-head"><span class="wire-role-badge role-${escapeHTML(m.role)}">#${idx + 1} · ${escapeHTML(m.role.toUpperCase())}</span><span class="trans-char-count">${escapeHTML(String(m.preview.length))} chars</span></div>
        <pre class="wire-msg-body">${escapeHTML(m.preview.length > 900 ? `${m.preview.slice(0, 900)}\n… (${m.preview.length - 900} more chars)` : m.preview)}</pre>
      </div>
    `).join('');
  }
}

function renderTransparencySettings() {
  renderTransparencySummary();
  renderTransparencyPrompts();
  renderTransparencyTools();
  renderTransparencyLab();
  renderTransparencyWire();
}

async function patchTransparency(patch, okMsg) {
  const task = settingsTask();
  const qs = task ? `?taskId=${encodeURIComponent(task.id)}` : '';
  settingsFeedback('Saving…');
  try {
    transparencyState = await api(`/api/transparency${qs}`, { method: 'PATCH', body: JSON.stringify(patch) });
    renderTransparencySettings();
    settingsFeedback(okMsg || 'Saved.');
    if (okMsg) toast(okMsg);
  } catch (error) {
    settingsFeedback(error.message, true);
    toast(error.message);
  }
}

async function resetTransparencyAction(payload, okMsg) {
  const task = settingsTask();
  const qs = task ? `?taskId=${encodeURIComponent(task.id)}` : '';
  settingsFeedback('Resetting…');
  try {
    transparencyState = await api(`/api/transparency/reset${qs}`, { method: 'POST', body: JSON.stringify(payload) });
    renderTransparencySettings();
    settingsFeedback(okMsg || 'Reset to defaults.');
    if (okMsg) toast(okMsg);
  } catch (error) {
    settingsFeedback(error.message, true);
    toast(error.message);
  }
}

$('#settings-section-system')?.addEventListener('click', async event => {
  const sub = event.target.closest('[data-trans-subtab]');
  if (sub) { selectTransparencySubtab(sub.dataset.transSubtab); return; }
  const cat = event.target.closest('[data-trans-cat]');
  if (cat) { transToolCategory = cat.dataset.transCat; renderTransparencyTools(); return; }
  const wireBtn = event.target.closest('[data-wire-mode]');
  if (wireBtn) { transWireMode = wireBtn.dataset.wireMode; renderTransparencyWire(); return; }
  const savePrompt = event.target.closest('[data-save-prompt]');
  if (savePrompt) {
    const id = savePrompt.dataset.savePrompt;
    const input = $(`[data-prompt-input="${CSS.escape(id)}"]`);
    if (input) await patchTransparency({ prompts: { [id]: input.value } }, `Saved prompt "${id}".`);
    return;
  }
  const resetPrompt = event.target.closest('[data-reset-prompt]');
  if (resetPrompt) {
    const id = resetPrompt.dataset.resetPrompt;
    await resetTransparencyAction({ promptId: id }, `Reset "${id}" to default.`);
    return;
  }
  const saveTool = event.target.closest('[data-save-tool]');
  if (saveTool) {
    const name = saveTool.dataset.saveTool;
    const descEl = $(`[data-tool-desc="${CSS.escape(name)}"]`);
    const paramsEl = $(`[data-tool-params="${CSS.escape(name)}"]`);
    const enEl = $(`[data-tool-enabled="${CSS.escape(name)}"]`);
    const errEl = $(`[data-tool-error="${CSS.escape(name)}"]`);
    let parsedParams;
    try {
      parsedParams = JSON.parse(paramsEl?.value || '{}');
      if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
    } catch (parseErr) {
      if (errEl) { errEl.textContent = `Invalid JSON schema: ${parseErr.message}`; errEl.classList.remove('hidden'); }
      return;
    }
    await patchTransparency({
      tools: { [name]: { enabled: Boolean(enEl?.checked ?? true), description: descEl?.value || '', parameters: parsedParams } }
    }, `Saved tool schema for ${name}.`);
    return;
  }
  const resetTool = event.target.closest('[data-reset-tool]');
  if (resetTool) {
    const name = resetTool.dataset.resetTool;
    await resetTransparencyAction({ toolName: name }, `Reset ${name} schema to default.`);
    return;
  }
  const presetBtn = event.target.closest('[data-lab-preset]');
  if (presetBtn) {
    const preset = (transparencyState?.presets || []).find(p => p.id === presetBtn.dataset.labPreset);
    if (preset?.patch) {
      await patchTransparency({ injections: preset.patch }, `Applied preset: ${preset.label}.`);
    }
    return;
  }
});

$('#settings-section-system')?.addEventListener('change', async event => {
  const toolToggle = event.target.closest('[data-tool-enabled]');
  if (toolToggle) {
    const name = toolToggle.dataset.toolEnabled;
    await patchTransparency({ tools: { [name]: { enabled: toolToggle.checked } } }, `${name} ${toolToggle.checked ? 'enabled' : 'disabled'}.`);
    return;
  }
  if (event.target?.id === 'lab-injections-enabled' || event.target?.id === 'lab-stitch-prefill') {
    await patchTransparency({
      injections: {
        enabled: Boolean($('#lab-injections-enabled')?.checked),
        stitchPrefill: Boolean($('#lab-stitch-prefill')?.checked),
        systemPrefix: $('#lab-system-prefix')?.value || '',
        systemSuffix: $('#lab-system-suffix')?.value || '',
        fewShotUser: $('#lab-fewshot-user')?.value || '',
        fewShotAssistant: $('#lab-fewshot-assistant')?.value || '',
        userPrefix: $('#lab-user-prefix')?.value || '',
        userSuffix: $('#lab-user-suffix')?.value || '',
        reasoningPrefill: $('#lab-reasoning-prefill')?.value || '',
        assistantPrefill: $('#lab-assistant-prefill')?.value || '',
      }
    }, event.target.id === 'lab-injections-enabled' ? ($('#lab-injections-enabled').checked ? 'Prefills & Message Shaping enabled.' : 'Prefills & Message Shaping disabled.') : 'Updated prefill stitch preference.');
  }
});

$('#lab-injections-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  await patchTransparency({
    injections: {
      enabled: Boolean($('#lab-injections-enabled')?.checked),
      stitchPrefill: Boolean($('#lab-stitch-prefill')?.checked),
      systemPrefix: $('#lab-system-prefix')?.value || '',
      systemSuffix: $('#lab-system-suffix')?.value || '',
      fewShotUser: $('#lab-fewshot-user')?.value || '',
      fewShotAssistant: $('#lab-fewshot-assistant')?.value || '',
      userPrefix: $('#lab-user-prefix')?.value || '',
      userSuffix: $('#lab-user-suffix')?.value || '',
      reasoningPrefill: $('#lab-reasoning-prefill')?.value || '',
      assistantPrefill: $('#lab-assistant-prefill')?.value || '',
    }
  }, 'Saved Prefills & Message Shaping config.');
});

$('#lab-reset-btn')?.addEventListener('click', () => resetTransparencyAction({ scope: 'injections' }, 'Cleared and disabled Prefills & Message Shaping.'));
$('#trans-reset-prompts')?.addEventListener('click', () => resetTransparencyAction({ scope: 'prompts' }, 'All system prompts reset to defaults.'));
$('#trans-reset-tools')?.addEventListener('click', () => resetTransparencyAction({ scope: 'tools' }, 'All tool schemas reset to defaults.'));
$('#transparency-reset-all')?.addEventListener('click', async () => {
  const toolCount = Array.isArray(transparencyData?.tools) ? transparencyData.tools.length : (Array.isArray(state?.tools) ? state.tools.length : 30);
  const ok = await confirmModal({
    title: 'Reset all System Lab overrides?',
    message: `Restores all system prompts, ${toolCount} tool schemas, and Prefills & Message Shaping back to factory defaults.`,
    confirmLabel: 'Reset all defaults',
    danger: true,
  });
  if (ok) resetTransparencyAction({ scope: 'all' }, 'Reset all prompts, tool schemas, and message shaping to defaults.');
});
$('#trans-prompt-search')?.addEventListener('input', renderTransparencyPrompts);
$('#trans-tool-search')?.addEventListener('input', renderTransparencyTools);
$('#wire-copy-prompt')?.addEventListener('click', async () => {
  const txt = $('#wire-system-preview')?.textContent || '';
  try { await navigator.clipboard.writeText(txt); toast('Copied compiled system prompt.'); } catch { toast('Clipboard unavailable.'); }
});
$('#wire-copy-tools')?.addEventListener('click', async () => {
  const txt = $('#wire-tools-preview')?.textContent || '';
  try { await navigator.clipboard.writeText(txt); toast('Copied active tool schemas JSON.'); } catch { toast('Clipboard unavailable.'); }
});

/* ── Scheduled Jobs & Cron Automations ─────────────────────────────────── */
let schedulesData = { jobs: [], summary: { total: 0, enabled: 0, running: 0, nextRunAt: null } };
let schedulesDetailOpen = new Map();
let schedPreviewTimer = null;
let schedPreviewSeq = 0;

function formatScheduleTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function populateScheduleProviderSelect(selectedValue = undefined) {
  const sel = $('#sched-provider');
  if (!sel) return;
  const live = (state.providers || []).filter(p => p.kind !== 'scripted' && p.available !== false);
  const current = selectedValue !== undefined ? selectedValue : (sel.value || '');
  const opts = ['<option value="">Auto (Ultra-Plinian)</option>'];
  for (const p of live) {
    opts.push(`<option value="${escapeHTML(p.id)}" ${p.id === current ? 'selected' : ''}>${escapeHTML(p.label || p.id)}</option>`);
  }
  if (current && !live.some(p => p.id === current)) {
    opts.push(`<option value="${escapeHTML(current)}" selected>${escapeHTML(current)}</option>`);
  }
  sel.innerHTML = opts.join('');
}

function syncScheduleFormVisibility() {
  const mode = $('#sched-mode')?.value || 'godmode';
  const kind = $('#sched-kind')?.value || 'cron';
  $('#sched-source-wrap')?.classList.toggle('hidden', mode !== 'godcode');
  $('#sched-expr-wrap')?.classList.toggle('hidden', kind !== 'cron');
  $('#sched-runat-wrap')?.classList.toggle('hidden', kind !== 'once');
  $('#sched-presets')?.classList.toggle('hidden', kind !== 'cron');
  if (kind === 'once' && $('#sched-runat') && !$('#sched-runat').value) {
    const plusOneHr = new Date(Date.now() + 3600_000);
    $('#sched-runat').value = new Date(plusOneHr.getTime() - plusOneHr.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
}

function resetScheduleForm() {
  if ($('#sched-edit-id')) $('#sched-edit-id').value = '';
  if ($('#sched-name')) $('#sched-name').value = '';
  if ($('#sched-mode')) $('#sched-mode').value = 'godmode';
  if ($('#sched-source-path')) $('#sched-source-path').value = '';
  if ($('#sched-prompt')) $('#sched-prompt').value = '';
  if ($('#sched-kind')) $('#sched-kind').value = 'cron';
  if ($('#sched-expression')) $('#sched-expression').value = '0 9 * * 1-5';
  if ($('#sched-runat')) $('#sched-runat').value = '';
  if ($('#sched-effort')) $('#sched-effort').value = 'medium';
  if ($('#sched-preset')) $('#sched-preset').value = 'safe';
  populateScheduleProviderSelect('');
  setText('#sched-form-heading', 'New scheduled job');
  setText('#sched-save-btn', 'Create schedule');
  $('#sched-cancel-edit')?.classList.add('hidden');
  syncScheduleFormVisibility();
  void refreshSchedulePreview();
}

function parseLocalDateTimeToIso(raw) {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

async function refreshSchedulePreview() {
  const box = $('#sched-preview');
  if (!box) return;
  const seq = ++schedPreviewSeq;
  const kind = $('#sched-kind')?.value || 'cron';
  const expression = $('#sched-expression')?.value || '';
  const runAtIso = kind === 'once' ? parseLocalDateTimeToIso($('#sched-runat')?.value || '') : null;
  if (kind === 'once' && !runAtIso) {
    box.classList.add('is-error');
    box.textContent = 'Choose a valid date and time for a one-shot schedule.';
    return;
  }
  const payload = kind === 'once'
    ? { kind: 'once', runAt: runAtIso }
    : { kind: 'cron', expression };
  try {
    const res = await api('/api/schedules/preview', { method: 'POST', body: JSON.stringify(payload) });
    if (seq !== schedPreviewSeq) return;
    box.classList.remove('is-error');
    const upcoming = (res.previewRuns || []).slice(0, 3).map(formatScheduleTime).join(' · ');
    box.innerHTML = `<strong>${escapeHTML(res.humanLabel || res.normalized || '')}</strong>${upcoming ? `<span class="sched-preview-next">Next: ${escapeHTML(upcoming)}</span>` : ''}`;
  } catch (err) {
    if (seq !== schedPreviewSeq) return;
    box.classList.add('is-error');
    box.textContent = err.message || 'Invalid schedule expression.';
  }
}

function renderSchedulesList() {
  const list = $('#sched-list');
  if (!list) return;
  const jobs = schedulesData.jobs || [];
  const enabledCount = jobs.filter(j => j.enabled).length;
  setText('#sched-count-chip', `${enabledCount} active`);
  state.schedulesSummary = schedulesData.summary || { total: jobs.length, enabled: enabledCount, running: jobs.filter(j => j.running).length };
  updateSettingsNavBadges();
  if (typeof renderOverseerEdge === 'function') renderOverseerEdge();

  if (!jobs.length) {
    list.innerHTML = '<p class="field-help">No scheduled jobs yet. Create a recurring cron or one-shot timer above.</p>';
    return;
  }

  const providerLabel = id => {
    if (!id) return 'Ultra-Plinian Auto';
    const found = (state.providers || []).find(p => p.id === id);
    return found?.label || id;
  };

  list.innerHTML = jobs.map(job => {
    const statusCls = job.running ? 'is-running' : job.enabled ? 'is-active' : 'is-paused';
    const statusLabel = job.running ? 'Running' : job.enabled ? 'Active' : 'Paused';
    const detail = schedulesDetailOpen.get(job.id);
    const lastChip = job.lastStatus
      ? `<span class="meta-chip sched-status-${escapeHTML(job.lastStatus)}">Last: ${escapeHTML(job.lastStatus)}${job.lastRunAt ? ` · ${escapeHTML(formatScheduleTime(job.lastRunAt))}` : ''}</span>`
      : '<span class="meta-chip">Never run</span>';
    return `<article class="sched-job-card ${statusCls}" data-sched-id="${escapeHTML(job.id)}">
      <div class="sched-job-top">
        <div class="sched-job-title-wrap">
          <span class="sched-dot ${statusCls}" aria-hidden="true"></span>
          <strong>${escapeHTML(job.name)}</strong>
          <span class="meta-chip">${escapeHTML(statusLabel)}</span>
          <span class="meta-chip">${job.mode === 'godcode' ? 'GODCODƎ' : 'GODMODƎ'}</span>
          ${job.expression ? `<code class="sched-cron-code">${escapeHTML(job.expression)}</code>` : '<span class="meta-chip">One-shot</span>'}
        </div>
        <div class="sched-job-actions">
          <button type="button" class="button button-secondary" data-sched-run="${escapeHTML(job.id)}" ${job.running ? 'disabled' : ''}>Run now</button>
          <button type="button" class="button button-quiet" data-sched-toggle="${escapeHTML(job.id)}">${job.enabled ? 'Pause' : 'Resume'}</button>
          <button type="button" class="button button-quiet" data-sched-edit="${escapeHTML(job.id)}">Edit</button>
          <button type="button" class="button button-quiet" data-sched-detail="${escapeHTML(job.id)}">${detail ? 'Hide' : 'History &amp; launchd'}</button>
          <button type="button" class="button button-quiet burn-bag-btn" data-sched-delete="${escapeHTML(job.id)}">Delete</button>
        </div>
      </div>
      <p class="sched-job-prompt">${escapeHTML(job.prompt)}</p>
      <div class="sched-job-meta">
        <span class="meta-chip">${escapeHTML(job.humanLabel || '')}</span>
        <span class="meta-chip">Next: ${escapeHTML(job.enabled ? formatScheduleTime(job.nextRunAt) : 'Paused')}</span>
        <span class="meta-chip">Model: ${escapeHTML(providerLabel(job.providerIds?.[0]))}</span>
        <span class="meta-chip">Gate: ${escapeHTML(PERMISSION_PRESET_LABELS[job.permissionPreset || 'safe'] || job.permissionPreset || 'Ask Shell')}</span>
        ${lastChip}
        ${job.lastTaskId ? `<button type="button" class="button button-quiet sched-open-task" data-sched-open-task="${escapeHTML(job.lastTaskId)}">Open thread →</button>` : ''}
      </div>
      ${job.lastError ? `<p class="sched-job-error">${escapeHTML(job.lastError)}</p>` : ''}
      ${detail ? `<div class="sched-detail-drawer">
        <div class="sched-detail-head"><strong>Recent runs (${(detail.runs || []).length})</strong><button type="button" class="button button-quiet" data-sched-copy-plist="${escapeHTML(job.id)}">Copy macOS launchd plist</button></div>
        ${(detail.runs || []).length
          ? `<div class="sched-runs-list">${detail.runs.slice(0, 8).map(r => `<div class="sched-run-row">
              <span class="meta-chip sched-status-${escapeHTML(r.status)}">${escapeHTML(r.status)}</span>
              <span>${escapeHTML(formatScheduleTime(r.startedAt))}</span>
              <span class="field-help">${escapeHTML(r.trigger || 'schedule')}${r.durationMs != null ? ` · ${(r.durationMs / 1000).toFixed(1)}s` : ''}</span>
              <span class="sched-run-summary">${escapeHTML(r.error || r.summary || '')}</span>
              ${r.taskId ? `<button type="button" class="button button-quiet sched-open-task" data-sched-open-task="${escapeHTML(r.taskId)}">Open →</button>` : ''}
            </div>`).join('')}</div>`
          : '<p class="field-help">No runs recorded yet.</p>'}
        <details class="sched-plist-details"><summary>macOS LaunchAgent plist (run even when app is closed)</summary><pre class="sched-plist-code">${escapeHTML(detail.launchdPlist || '')}</pre></details>
      </div>` : ''}
    </article>`;
  }).join('');
}

async function loadSchedulesSettings() {
  populateScheduleProviderSelect();
  syncScheduleFormVisibility();
  const data = await api('/api/schedules');
  schedulesData = data;
  const liveIds = new Set((data.jobs || []).map(j => j.id));
  const refreshDetails = [];
  for (const openId of [...schedulesDetailOpen.keys()]) {
    if (!liveIds.has(openId)) {
      schedulesDetailOpen.delete(openId);
    } else {
      refreshDetails.push(
        api(`/api/schedules/${encodeURIComponent(openId)}`)
          .then(d => schedulesDetailOpen.set(openId, d))
          .catch(() => {})
      );
    }
  }
  if (refreshDetails.length) await Promise.all(refreshDetails);
  renderSchedulesList();
  void refreshSchedulePreview();
}

$('#sched-mode')?.addEventListener('change', syncScheduleFormVisibility);
$('#sched-kind')?.addEventListener('change', () => { syncScheduleFormVisibility(); void refreshSchedulePreview(); });
$('#sched-expression')?.addEventListener('input', () => {
  clearTimeout(schedPreviewTimer);
  schedPreviewTimer = setTimeout(() => void refreshSchedulePreview(), 180);
});
$('#sched-runat')?.addEventListener('change', () => void refreshSchedulePreview());
$('#sched-presets')?.addEventListener('click', event => {
  const btn = event.target.closest('[data-cron-preset]');
  if (!btn) return;
  if ($('#sched-kind')) $('#sched-kind').value = 'cron';
  if ($('#sched-expression')) $('#sched-expression').value = btn.dataset.cronPreset;
  syncScheduleFormVisibility();
  void refreshSchedulePreview();
});
$('#sched-cancel-edit')?.addEventListener('click', resetScheduleForm);
$('#sched-refresh-btn')?.addEventListener('click', () => {
  void loadSchedulesSettings().catch(error => settingsFeedback(error.message, true));
});

$('#sched-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  const editId = $('#sched-edit-id')?.value?.trim() || '';
  const kind = $('#sched-kind')?.value || 'cron';
  const mode = $('#sched-mode')?.value || 'godmode';
  const providerVal = $('#sched-provider')?.value || '';
  const payload = {
    name: $('#sched-name')?.value?.trim() || '',
    mode,
    sourcePath: mode === 'godcode' ? ($('#sched-source-path')?.value?.trim() || null) : null,
    prompt: $('#sched-prompt')?.value?.trim() || '',
    kind,
    expression: kind === 'cron' ? ($('#sched-expression')?.value?.trim() || '') : null,
    runAt: kind === 'once' ? parseLocalDateTimeToIso($('#sched-runat')?.value || '') : null,
    providerIds: providerVal ? [providerVal] : [],
    effort: $('#sched-effort')?.value || 'medium',
    permissionPreset: $('#sched-preset')?.value || 'safe',
  };
  try {
    if (editId) {
      await api(`/api/schedules/${encodeURIComponent(editId)}`, { method: 'PATCH', body: JSON.stringify(payload) });
      settingsFeedback(`Updated schedule "${payload.name}".`);
      toast(`Schedule updated: ${payload.name}`);
    } else {
      await api('/api/schedules', { method: 'POST', body: JSON.stringify(payload) });
      settingsFeedback(`Created schedule "${payload.name}".`);
      toast(`Schedule created: ${payload.name}`);
    }
    resetScheduleForm();
    await loadSchedulesSettings();
  } catch (error) {
    settingsFeedback(error.message, true);
  }
});

$('#sched-list')?.addEventListener('click', async event => {
  const openTaskBtn = event.target.closest('[data-sched-open-task]');
  if (openTaskBtn) {
    const taskId = openTaskBtn.dataset.schedOpenTask;
    $('#settings-dialog')?.close();
    if (typeof refresh === 'function') await refresh();
    if (typeof selectTask === 'function') await selectTask(taskId);
    return;
  }
  const runBtn = event.target.closest('[data-sched-run]');
  if (runBtn) {
    const id = runBtn.dataset.schedRun;
    runBtn.disabled = true;
    try {
      await api(`/api/schedules/${encodeURIComponent(id)}/run`, { method: 'POST', body: '{}' });
      settingsFeedback('Scheduled job triggered — check Chats or History for progress.');
      toast('Scheduled job started.');
      await loadSchedulesSettings();
      if (typeof refresh === 'function') setTimeout(() => void refresh(), 500);
      [1400, 3200, 6000].forEach(ms => setTimeout(() => {
        if ($('#settings-dialog')?.open && currentSettingsPane === 'schedules') void loadSchedulesSettings();
      }, ms));
    } catch (error) {
      settingsFeedback(error.message, true);
      runBtn.disabled = false;
    }
    return;
  }
  const toggleBtn = event.target.closest('[data-sched-toggle]');
  if (toggleBtn) {
    const id = toggleBtn.dataset.schedToggle;
    const job = (schedulesData.jobs || []).find(j => j.id === id);
    if (!job) return;
    try {
      await api(`/api/schedules/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ enabled: !job.enabled }) });
      settingsFeedback(`${job.name} ${job.enabled ? 'paused' : 'resumed'}.`);
      await loadSchedulesSettings();
    } catch (error) { settingsFeedback(error.message, true); }
    return;
  }
  const editBtn = event.target.closest('[data-sched-edit]');
  if (editBtn) {
    const job = (schedulesData.jobs || []).find(j => j.id === editBtn.dataset.schedEdit);
    if (!job) return;
    $('#sched-edit-id').value = job.id;
    $('#sched-name').value = job.name || '';
    $('#sched-mode').value = job.mode || 'godmode';
    $('#sched-source-path').value = job.sourcePath || '';
    $('#sched-prompt').value = job.prompt || '';
    $('#sched-kind').value = job.kind || 'cron';
    $('#sched-expression').value = job.expression || '0 9 * * 1-5';
    if (job.runAt) {
      const dt = new Date(job.runAt);
      if (!Number.isNaN(dt.getTime())) {
        const localIso = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        $('#sched-runat').value = localIso;
      } else {
        $('#sched-runat').value = '';
      }
    } else {
      $('#sched-runat').value = '';
    }
    $('#sched-effort').value = job.effort === 'low' ? 'fast' : (job.effort || 'medium');
    $('#sched-preset').value = job.permissionPreset || 'safe';
    populateScheduleProviderSelect(job.providerIds?.[0] || '');
    setText('#sched-form-heading', `Edit schedule: ${job.name}`);
    setText('#sched-save-btn', 'Save changes');
    $('#sched-cancel-edit')?.classList.remove('hidden');
    syncScheduleFormVisibility();
    void refreshSchedulePreview();
    $('#sched-name')?.focus();
    return;
  }
  const detailBtn = event.target.closest('[data-sched-detail]');
  if (detailBtn) {
    const id = detailBtn.dataset.schedDetail;
    if (schedulesDetailOpen.has(id)) {
      schedulesDetailOpen.delete(id);
      renderSchedulesList();
      return;
    }
    try {
      const detail = await api(`/api/schedules/${encodeURIComponent(id)}`);
      schedulesDetailOpen.set(id, detail);
      renderSchedulesList();
    } catch (error) { settingsFeedback(error.message, true); }
    return;
  }
  const copyPlistBtn = event.target.closest('[data-sched-copy-plist]');
  if (copyPlistBtn) {
    const detail = schedulesDetailOpen.get(copyPlistBtn.dataset.schedCopyPlist);
    if (!detail?.launchdPlist) return;
    try {
      await navigator.clipboard.writeText(detail.launchdPlist);
      toast('Copied macOS launchd plist to clipboard.');
    } catch { settingsFeedback('Clipboard unavailable in this context.', true); }
    return;
  }
  const delBtn = event.target.closest('[data-sched-delete]');
  if (delBtn) {
    const id = delBtn.dataset.schedDelete;
    const job = (schedulesData.jobs || []).find(j => j.id === id);
    const ok = await confirmModal({
      title: `Delete schedule "${job?.name || id}"?`,
      message: 'This permanently deletes the schedule and its run history. Already-created conversations remain in your sidebar.',
      confirmLabel: 'Delete schedule',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/schedules/${encodeURIComponent(id)}`, { method: 'DELETE', body: '{}' });
      schedulesDetailOpen.delete(id);
      if ($('#sched-edit-id')?.value === id) resetScheduleForm();
      settingsFeedback(`Deleted schedule "${job?.name || id}".`);
      await loadSchedulesSettings();
    } catch (error) { settingsFeedback(error.message, true); }
  }
});

let updateCheckBusy = false;
function renderUpdateResult(result, errorMessage = '') {
  const box = $('#settings-update-result');
  const summary = $('#settings-update-summary');
  const verChip = $('#settings-app-version');
  if (verChip && (result?.currentVersion || state?.version)) {
    verChip.textContent = 'v' + String(result?.currentVersion || state.version).replace(/^v/i, '');
  }
  if (!box) return;
  if (errorMessage) {
    box.className = 'update-status-card is-error';
    box.innerHTML = `<div class="update-status-head"><span class="update-status-badge is-error">Check unavailable</span></div><p class="update-status-detail">${escapeHTML(errorMessage)}</p>`;
    if (summary) summary.textContent = errorMessage;
    return;
  }
  if (!result) {
    box.className = 'update-status-card hidden';
    box.innerHTML = '';
    return;
  }
  const pubDate = result.publishedAt ? new Date(result.publishedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';
  const safeReleaseUrl = typeof result.releaseUrl === 'string' && /^https:\/\//i.test(result.releaseUrl) ? result.releaseUrl : 'https://github.com/elder-plinius/G0DC0D3/releases';
  const safeSiteUrl = typeof result.siteUrl === 'string' && /^https:\/\//i.test(result.siteUrl) ? result.siteUrl : 'https://godcode.gg';
  const safeAssetUrl = typeof result.downloadAsset?.url === 'string' && /^https:\/\//i.test(result.downloadAsset.url) ? result.downloadAsset.url : '';
  if (result.updateAvailable) {
    box.className = 'update-status-card is-available';
    const downloadLink = safeAssetUrl
      ? `<a class="button button-primary" href="${escapeHTML(safeAssetUrl)}" target="_blank" rel="noopener noreferrer">Download ${escapeHTML(result.downloadAsset.name)}</a>`
      : '';
    const notesBlock = result.notesPreview ? `<pre class="update-notes-preview">${escapeHTML(result.notesPreview)}</pre>` : '';
    box.innerHTML = `<div class="update-status-head"><span class="update-status-badge is-available">Update available</span><strong>v${escapeHTML(result.currentVersion)} → ${escapeHTML(result.tagName || ('v' + result.latestVersion))}</strong>${pubDate ? `<span class="update-status-date">Released ${escapeHTML(pubDate)}</span>` : ''}</div>${notesBlock}<div class="update-links">${downloadLink}<a class="button button-secondary" href="${escapeHTML(safeReleaseUrl)}" target="_blank" rel="noopener noreferrer">View release notes</a><a class="button button-quiet" href="${escapeHTML(safeSiteUrl)}" target="_blank" rel="noopener noreferrer">godcode.gg</a></div>`;
    if (summary) summary.textContent = `Version ${result.latestVersion} is available (you are on v${result.currentVersion}).`;
  } else {
    const isAhead = result.status === 'ahead';
    box.className = 'update-status-card is-current';
    box.innerHTML = `<div class="update-status-head"><span class="update-status-badge is-current">${isAhead ? 'Development build' : 'Up to date'}</span><strong>v${escapeHTML(result.currentVersion)}</strong>${pubDate ? `<span class="update-status-date">Latest release: ${escapeHTML(result.tagName || ('v' + result.latestVersion))} (${escapeHTML(pubDate)})</span>` : ''}</div><div class="update-links"><a class="button button-quiet" href="${escapeHTML(safeReleaseUrl)}" target="_blank" rel="noopener noreferrer">GitHub Releases</a><a class="button button-quiet" href="${escapeHTML(safeSiteUrl)}" target="_blank" rel="noopener noreferrer">godcode.gg</a></div>`;
    if (summary) summary.textContent = isAhead
      ? `Running newer local build v${result.currentVersion} (latest public release: v${result.latestVersion}).`
      : `You are running the latest release (v${result.currentVersion}).`;
  }
}

async function checkForUpdates({ openSettings: shouldOpenSettings = false } = {}) {
  if (shouldOpenSettings) {
    await openSettings('general');
    $('#settings-updates-card')?.scrollIntoView({ block: 'nearest' });
  }
  if (updateCheckBusy) return;
  updateCheckBusy = true;
  const btn = $('#settings-check-updates');
  if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
  const summary = $('#settings-update-summary');
  if (summary) summary.textContent = 'Checking GitHub Releases (no telemetry sent)…';
  try {
    const result = await api('/api/updates/check', { method: 'POST', body: '{}' });
    renderUpdateResult(result);
    if (result.updateAvailable) {
      toast(`Update available: ${result.tagName || ('v' + result.latestVersion)} (current v${result.currentVersion})`);
    } else if (shouldOpenSettings) {
      toast(`G0DM0D3 v${result.currentVersion} is up to date.`);
    }
    return result;
  } catch (error) {
    const msg = error?.message || 'Could not check for updates.';
    renderUpdateResult(null, msg);
    toast(msg);
    return null;
  } finally {
    updateCheckBusy = false;
    if (btn) { btn.disabled = false; btn.textContent = 'Check for updates'; }
  }
}
window.checkForUpdates = checkForUpdates;
$('#settings-check-updates')?.addEventListener('click', () => void checkForUpdates({ openSettings: false }));
$('#settings-open-shortcuts-modal')?.addEventListener('click', () => {
  $('#settings-dialog')?.close();
  const dlg = $('#shortcuts-dialog');
  if (dlg && !dlg.open) dlg.showModal();
});

// ── Chat History Import & Migration ───────────────────────────────────────
let importDiscoveryData = null;
let importHarnessFilter = '';
let importSelectedIds = new Set();
let importDiscoverySeq = 0;
let importUploadSeq = 0;
let importCommitBusy = false;
let importSearchTimer = null;
let importUploadState = null;

function formatImportDate(iso) {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffMs = Date.now() - ts;
  if (diffMs >= 0 && diffMs < 3600 * 1000) {
    const mins = Math.max(1, Math.round(diffMs / 60000));
    return `${mins}m ago`;
  }
  if (diffMs >= 0 && diffMs < 86400 * 1000) {
    return `${Math.round(diffMs / 3600000)}h ago`;
  }
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function updateImportSelectionBar() {
  const countEl = $('#import-selected-count');
  const commitBtn = $('#import-commit-btn');
  const n = importSelectedIds.size;
  if (countEl) countEl.textContent = `${n} selected`;
  if (commitBtn) {
    commitBtn.disabled = importCommitBusy || n === 0;
    commitBtn.textContent = importCommitBusy ? 'Importing…' : (n > 0 ? `Import ${n} chat${n === 1 ? '' : 's'}` : 'Import selected');
  }
  $$('#import-sessions-list [data-import-one]').forEach(btn => { btn.disabled = importCommitBusy; });
  updateUploadSelectionBar();
}

function updateUploadSelectionBar() {
  const summaryEl = $('#import-upload-summary');
  const commitBtn = $('#import-upload-commit');
  const clearBtn = $('#import-upload-clear');
  if (!importUploadState) return;
  const n = importUploadState.selectedKeys.size;
  const total = importUploadState.sessions.length;
  if (summaryEl) summaryEl.textContent = `${n} of ${total} ready to import`;
  if (commitBtn) {
    commitBtn.disabled = n === 0 || importCommitBusy;
    commitBtn.textContent = importCommitBusy ? 'Importing…' : (n > 0 ? `Import ${n} chat${n === 1 ? '' : 's'}` : 'Nothing new to import');
  }
  if (clearBtn) clearBtn.disabled = importCommitBusy;
}

function renderImportSessions() {
  const listEl = $('#import-sessions-list');
  const pillsEl = $('#import-harness-pills');
  if (!listEl) return;

  if (!importDiscoveryData) {
    listEl.innerHTML = '<p class="field-help">Scanning local harness folders…</p>';
    updateImportSelectionBar();
    return;
  }

  const harnesses = Array.isArray(importDiscoveryData.harnesses) ? importDiscoveryData.harnesses : [];
  const totalAll = Number(importDiscoveryData.totalDiscovered || 0);
  const badge = $('#settings-badge-import');
  if (badge) {
    badge.textContent = totalAll > 0 ? String(totalAll) : '';
    badge.classList.toggle('hidden', totalAll === 0);
  }

  if (pillsEl) {
    const allActive = !importHarnessFilter;
    const pillHtml = [
      `<button type="button" class="import-pill ${allActive ? 'is-active' : ''}" data-import-harness="">All <span class="import-pill-count">${escapeHTML(String(totalAll))}</span></button>`,
      ...harnesses.map(h => `<button type="button" class="import-pill ${importHarnessFilter === h.id ? 'is-active' : ''}" data-import-harness="${escapeHTML(h.id)}" title="${escapeHTML(h.hint || '')}">${escapeHTML(h.label)} <span class="import-pill-count">${escapeHTML(String(h.count || 0))}</span></button>`),
    ].join('');
    pillsEl.innerHTML = pillHtml;
  }

  const sessions = Array.isArray(importDiscoveryData.sessions) ? importDiscoveryData.sessions : [];
  if (!sessions.length) {
    const q = ($('#import-search-input')?.value || '').trim();
    listEl.innerHTML = q
      ? `<p class="field-help">No local sessions match “${escapeHTML(q)}”.</p>`
      : '<p class="field-help">No local sessions found for this harness on this device. You can still drop a ChatGPT, Claude.ai, JSONL, or Markdown export file below.</p>';
    updateImportSelectionBar();
    return;
  }

  const totalForFilter = importHarnessFilter
    ? (harnesses.find(h => h.id === importHarnessFilter)?.count || sessions.length)
    : (Number(importDiscoveryData.totalDiscovered) || sessions.length);
  const truncNote = totalForFilter > sessions.length
    ? `<p class="field-help import-trunc-note">Showing latest ${sessions.length} of ${totalForFilter} sessions — narrow with search or a harness filter.</p>`
    : '';
  listEl.innerHTML = truncNote + sessions.map(s => {
    const checked = importSelectedIds.has(s.id);
    const metaParts = [
      `${s.messageCount} msg${s.messageCount === 1 ? '' : 's'}`,
      s.projectLabel ? `📁 ${s.projectLabel}` : '',
      s.originalModel ? s.originalModel : '',
      formatImportDate(s.updatedAt),
    ].filter(Boolean);
    return `<div class="import-session-row ${s.alreadyImported ? 'is-imported' : ''} ${checked ? 'is-selected' : ''}" data-import-row="${escapeHTML(s.id)}">
      <label class="import-session-check">
        <input type="checkbox" class="import-session-cb" data-import-cb="${escapeHTML(s.id)}" ${checked ? 'checked' : ''} ${s.alreadyImported ? 'disabled' : ''}>
        <span class="import-session-main">
          <span class="import-session-top">
            <span class="import-harness-tag tag-${escapeHTML(s.harness)}">${escapeHTML(s.shortLabel || s.harness)}</span>
            <strong class="import-session-title">${escapeHTML(s.title)}</strong>
          </span>
          ${s.preview ? `<span class="import-session-preview">${escapeHTML(s.preview)}</span>` : ''}
          <span class="import-session-meta">${metaParts.map(p => `<span>${escapeHTML(p)}</span>`).join('')}</span>
        </span>
      </label>
      <div class="import-session-actions">
        ${s.alreadyImported && s.existingTaskId
          ? `<span class="import-done-pill">Imported</span><button type="button" class="button button-quiet import-open-btn" data-import-open="${escapeHTML(s.existingTaskId)}">Open ↗</button>`
          : `<button type="button" class="button button-secondary import-single-btn" data-import-one="${escapeHTML(s.id)}" ${importCommitBusy ? 'disabled' : ''}>Import</button>`}
      </div>
    </div>`;
  }).join('');
  updateImportSelectionBar();
}

async function loadImportDiscovery({ preserveSelection = false } = {}) {
  const listEl = $('#import-sessions-list');
  const rescanBtn = $('#import-rescan-btn');
  const seq = ++importDiscoverySeq;
  if (listEl && !importDiscoveryData) listEl.innerHTML = '<p class="field-help">Scanning local harness folders…</p>';
  if (rescanBtn) { rescanBtn.disabled = true; rescanBtn.textContent = 'Scanning…'; }
  try {
    const q = ($('#import-search-input')?.value || '').trim();
    const params = new URLSearchParams();
    if (importHarnessFilter) params.set('harness', importHarnessFilter);
    if (q) params.set('q', q);
    const data = await api(`/api/import/discover${params.toString() ? `?${params.toString()}` : ''}`);
    if (seq !== importDiscoverySeq) return;
    importDiscoveryData = data;
    const alreadyIds = new Set((data.sessions || []).filter(s => s.alreadyImported).map(s => s.id));
    for (const id of alreadyIds) importSelectedIds.delete(id);
    if (!preserveSelection) {
      const validIds = new Set((data.sessions || []).filter(s => !s.alreadyImported).map(s => s.id));
      for (const id of [...importSelectedIds]) {
        if (!validIds.has(id)) importSelectedIds.delete(id);
      }
    }
    renderImportSessions();
  } catch (err) {
    if (seq !== importDiscoverySeq) return;
    if (listEl) listEl.innerHTML = `<p class="field-help">Could not scan local harnesses: ${escapeHTML(err?.message || 'error')}</p>`;
  } finally {
    if (seq === importDiscoverySeq && rescanBtn) { rescanBtn.disabled = false; rescanBtn.textContent = 'Rescan'; }
  }
}

async function commitDiscoveredImport(sessionIds) {
  if (importCommitBusy || !sessionIds.length) return;
  importCommitBusy = true;
  updateImportSelectionBar();
  const fb = $('#import-feedback');
  if (fb) fb.textContent = `Importing ${sessionIds.length} conversation${sessionIds.length === 1 ? '' : 's'}…`;
  try {
    const extractMemories = Boolean($('#import-extract-memories')?.checked);
    const res = await api('/api/import/sessions', {
      method: 'POST',
      body: JSON.stringify({ sessionIds, extractMemories }),
    });
    for (const id of sessionIds) importSelectedIds.delete(id);
    const parts = [];
    if (res.importedCount) parts.push(`Imported ${res.importedCount} chat${res.importedCount === 1 ? '' : 's'}`);
    if (res.skippedCount) parts.push(`${res.skippedCount} already imported`);
    if (res.failedCount) parts.push(`${res.failedCount} failed`);
    if (res.totalMemories) parts.push(`${res.totalMemories} memories extracted`);
    const summary = parts.join(' · ') || 'Nothing new to import.';
    if (fb) fb.textContent = summary;
    toast(summary);
    if (typeof refresh === 'function') await refresh();
    await loadImportDiscovery({ preserveSelection: true });
    if (sessionIds.length === 1 && res.importedCount === 1 && res.results?.[0]?.taskId && typeof selectTask === 'function') {
      $('#settings-dialog')?.close();
      await selectTask(res.results[0].taskId);
    }
  } catch (err) {
    const msg = err?.message || 'Import failed.';
    if (fb) fb.textContent = msg;
    toast(msg);
  } finally {
    importCommitBusy = false;
    updateImportSelectionBar();
  }
}

function renderUploadPreview() {
  const previewEl = $('#import-upload-preview');
  const actionsEl = $('#import-upload-actions');
  const summaryEl = $('#import-upload-summary');
  const commitBtn = $('#import-upload-commit');
  const dropTitle = $('#import-dropzone-title');
  if (!previewEl || !actionsEl) return;

  if (!importUploadState) {
    previewEl.classList.add('hidden');
    previewEl.innerHTML = '';
    actionsEl.classList.add('hidden');
    if (dropTitle) dropTitle.textContent = 'Click to choose an export file — or drag & drop here';
    return;
  }

  const { filename, sessions, selectedKeys } = importUploadState;
  if (dropTitle) dropTitle.textContent = `${filename} (${sessions.length} chat${sessions.length === 1 ? '' : 's'} detected)`;
  previewEl.classList.remove('hidden');
  actionsEl.classList.remove('hidden');
  previewEl.innerHTML = sessions.map(s => {
    const checked = selectedKeys.has(s.importKey);
    return `<div class="import-session-row ${s.alreadyImported ? 'is-imported' : ''} ${checked ? 'is-selected' : ''}">
      <label class="import-session-check">
        <input type="checkbox" data-upload-cb="${escapeHTML(s.importKey)}" ${checked ? 'checked' : ''} ${s.alreadyImported ? 'disabled' : ''}>
        <span class="import-session-main">
          <span class="import-session-top">
            <span class="import-harness-tag tag-${escapeHTML(s.harness)}">${escapeHTML(s.harnessLabel || s.harness)}</span>
            <strong class="import-session-title">${escapeHTML(s.title)}</strong>
          </span>
          ${s.preview ? `<span class="import-session-preview">${escapeHTML(s.preview)}</span>` : ''}
          <span class="import-session-meta"><span>${escapeHTML(String(s.messageCount))} msgs</span>${s.updatedAt ? `<span>${escapeHTML(formatImportDate(s.updatedAt))}</span>` : ''}</span>
        </span>
      </label>
      <div class="import-session-actions">
        ${s.alreadyImported && s.existingTaskId
          ? `<span class="import-done-pill">Imported</span><button type="button" class="button button-quiet import-open-btn" data-import-open="${escapeHTML(s.existingTaskId)}">Open ↗</button>`
          : ''}
      </div>
    </div>`;
  }).join('');

  updateUploadSelectionBar();
}

async function handleImportUploadFile(file) {
  if (!file || importCommitBusy) return;
  const seq = ++importUploadSeq;
  const fb = $('#import-upload-feedback');
  if (file.size > 16 * 1024 * 1024) {
    if (fb) fb.textContent = 'File exceeds 16 MB upload limit.';
    if ($('#import-file-input')) $('#import-file-input').value = '';
    return;
  }
  if (fb) fb.textContent = `Parsing ${file.name} locally…`;
  try {
    const content = await file.text();
    const res = await api('/api/import/upload', {
      method: 'POST',
      body: JSON.stringify({ filename: file.name, content, previewOnly: true }),
    });
    if (seq !== importUploadSeq) return;
    const selectedKeys = new Set((res.sessions || []).filter(s => !s.alreadyImported).map(s => s.importKey));
    importUploadState = { filename: file.name, content, sessions: res.sessions || [], selectedKeys };
    renderUploadPreview();
    if (fb) fb.textContent = `Detected ${res.totalFound} conversation${res.totalFound === 1 ? '' : 's'} in ${file.name}.`;
  } catch (err) {
    if (seq !== importUploadSeq) return;
    importUploadState = null;
    if ($('#import-file-input')) $('#import-file-input').value = '';
    renderUploadPreview();
    if (fb) fb.textContent = err?.message || 'Could not parse export file.';
  }
}

$('#import-rescan-btn')?.addEventListener('click', () => void loadImportDiscovery());
$('#import-search-input')?.addEventListener('input', () => {
  clearTimeout(importSearchTimer);
  importSearchTimer = setTimeout(() => void loadImportDiscovery({ preserveSelection: true }), 180);
});
$('#import-harness-pills')?.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-import-harness]');
  if (!btn) return;
  importHarnessFilter = btn.dataset.importHarness || '';
  void loadImportDiscovery({ preserveSelection: true });
});
$('#import-select-new')?.addEventListener('click', () => {
  for (const s of (importDiscoveryData?.sessions || [])) {
    if (!s.alreadyImported) importSelectedIds.add(s.id);
  }
  renderImportSessions();
});
$('#import-select-none')?.addEventListener('click', () => {
  importSelectedIds.clear();
  renderImportSessions();
});
$('#import-commit-btn')?.addEventListener('click', () => {
  void commitDiscoveredImport([...importSelectedIds]);
});
$('#import-sessions-list')?.addEventListener('change', (event) => {
  const cb = event.target.closest('[data-import-cb]');
  if (!cb) return;
  const id = cb.dataset.importCb;
  if (cb.checked) importSelectedIds.add(id);
  else importSelectedIds.delete(id);
  cb.closest('.import-session-row')?.classList.toggle('is-selected', cb.checked);
  updateImportSelectionBar();
});
$('#settings-pane-import')?.addEventListener('click', async (event) => {
  const openBtn = event.target.closest('[data-import-open]');
  if (openBtn) {
    const taskId = openBtn.dataset.importOpen;
    $('#settings-dialog')?.close();
    if (taskId && typeof selectTask === 'function') await selectTask(taskId);
    return;
  }
  const oneBtn = event.target.closest('[data-import-one]');
  if (oneBtn) {
    void commitDiscoveredImport([oneBtn.dataset.importOne]);
  }
});
$('#import-upload-preview')?.addEventListener('change', (event) => {
  const cb = event.target.closest('[data-upload-cb]');
  if (!cb || !importUploadState) return;
  const key = cb.dataset.uploadCb;
  if (cb.checked) importUploadState.selectedKeys.add(key);
  else importUploadState.selectedKeys.delete(key);
  cb.closest('.import-session-row')?.classList.toggle('is-selected', cb.checked);
  updateUploadSelectionBar();
});
$('#import-upload-clear')?.addEventListener('click', () => {
  if (importCommitBusy) return;
  importUploadSeq += 1;
  importUploadState = null;
  if ($('#import-file-input')) $('#import-file-input').value = '';
  if ($('#import-upload-feedback')) $('#import-upload-feedback').textContent = '';
  renderUploadPreview();
});
$('#import-upload-commit')?.addEventListener('click', async () => {
  if (!importUploadState || importCommitBusy) return;
  const selectedKeys = [...importUploadState.selectedKeys];
  if (!selectedKeys.length) return;
  const uploadSnapshot = importUploadState;
  importCommitBusy = true;
  updateImportSelectionBar();
  const fb = $('#import-upload-feedback');
  if (fb) fb.textContent = `Importing ${selectedKeys.length} chat${selectedKeys.length === 1 ? '' : 's'}…`;
  try {
    const extractMemories = Boolean($('#import-extract-memories')?.checked);
    const res = await api('/api/import/upload', {
      method: 'POST',
      body: JSON.stringify({
        filename: uploadSnapshot.filename,
        content: uploadSnapshot.content,
        selectedKeys,
        extractMemories,
      }),
    });
    const parts = [];
    if (res.importedCount) parts.push(`Imported ${res.importedCount} chat${res.importedCount === 1 ? '' : 's'}`);
    if (res.skippedCount) parts.push(`${res.skippedCount} skipped`);
    if (res.failedCount) parts.push(`${res.failedCount} failed`);
    if (res.totalMemories) parts.push(`${res.totalMemories} memories`);
    const summary = parts.join(' · ') || 'Nothing new to import.';
    if (fb) fb.textContent = summary;
    toast(summary);
    if (importUploadState === uploadSnapshot && !(res.importedCount === 0 && res.failedCount > 0)) {
      importUploadState = null;
      if ($('#import-file-input')) $('#import-file-input').value = '';
      renderUploadPreview();
    }
    if (typeof refresh === 'function') await refresh();
    await loadImportDiscovery({ preserveSelection: true });
    if (selectedKeys.length === 1 && res.importedCount === 1 && res.results?.[0]?.taskId && typeof selectTask === 'function') {
      $('#settings-dialog')?.close();
      await selectTask(res.results[0].taskId);
    }
  } catch (err) {
    if (fb) fb.textContent = err?.message || 'Upload import failed.';
    toast(err?.message || 'Upload import failed.');
  } finally {
    importCommitBusy = false;
    updateImportSelectionBar();
    renderUploadPreview();
  }
});
const importDropzone = $('#import-dropzone');
const importFileInput = $('#import-file-input');
importDropzone?.addEventListener('click', (e) => {
  if (e.target === importFileInput || importCommitBusy) return;
  importFileInput?.click();
});
importDropzone?.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && !importCommitBusy) { e.preventDefault(); importFileInput?.click(); }
});
importDropzone?.addEventListener('dragover', (e) => {
  e.preventDefault();
  if (!importCommitBusy) importDropzone.classList.add('is-dragover');
});
importDropzone?.addEventListener('dragleave', () => importDropzone.classList.remove('is-dragover'));
importDropzone?.addEventListener('drop', (e) => {
  e.preventDefault();
  importDropzone.classList.remove('is-dragover');
  if (importCommitBusy) return;
  const file = e.dataTransfer?.files?.[0];
  if (file) void handleImportUploadFile(file);
});
importFileInput?.addEventListener('change', (e) => {
  if (importCommitBusy) return;
  const file = e.target.files?.[0];
  if (file) void handleImportUploadFile(file);
});
