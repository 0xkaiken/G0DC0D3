# GODMODƎ / G0DC0D3 — Architecture & Engineering Playbook (for Coding Agents)

> **Zero external npm runtime dependencies · Zero telemetry · Strict CSP (`style-src 'self'`, zero inline `style=`) · Node.js ≥22.13 (`node:sqlite`) · Native macOS WKWebView + Swift.**

## 1. Repository Map (Modularized v0.3.6)

### Backend (`src/` — Native ESM `.mjs`)
- **Core Runtime & Turn Engine:**
  - `src/runtime.mjs` — `Runtime` core constructor, SSE stream pub/sub, `createTask`, `_run()` turn loop, pause/cancel/resume/policy/checks.
  - `src/runtime-helpers.mjs` — Pure status constants (`active`, `terminal`), attachment/message validators, followup rollups, `copyWorkspaceSafely`, `attachRuntimeMixin`.
  - `src/runtime-subagents-conclave.mjs` — `agent.spawn`/`message`/`wait`/`adopt`, parallel sidecars, worker steering, Conclave orchestration.
  - `src/runtime-recovery.mjs` — `_learnCompletion` + `_recover` multi-strategy failover & retry state machine.
  - `src/runtime-overseer-ops.mjs` — Model groups/prefs, Browser/Privacy/Permissions/Transparency/Metacognition, Overseer/Overwatch/Advisor, `burnSession`, `purgeTask`, `resolveApproval`, `reportRefusal`.
  - `src/runtime-lifecycle.mjs` — `autoTitleTask`, `forkTask`, hybrid context compaction, `rewindTask`, `submitMessage`, `addMessage`, Cron Scheduler CRUD & execution.
- **Providers, Context & Tooling:**
  - `src/providers.mjs` — `HttpProvider` (`anthropic`, `openai-responses`, `openai-chat`) & CLI bridges. Always use `provider.draft(messages, signal, maxOutputTokens, params, outboundOpts)` for single-shot non-tool JSON prompts.
  - `src/context-builder.mjs` + `src/prompts.mjs` + `src/native-replay.mjs` — Byte-budgeted context assembly, KV-cache-stable 2-block system prompt, protocol-native tool replay, atomic `(model.response + tool.completed/failed/reconciled)` trimming.
  - `src/broker.mjs` + `src/tool-schema.mjs` + `src/permissions.mjs` + `src/runner.mjs` — Sandboxed tool execution (Seatbelt/bwrap), JSON Schema contracts, 5 permission presets + semantic `HARD_DENY_SHELL_RULES`.
  - `src/store.mjs` — SQLite WAL (`PRAGMA synchronous=NORMAL`, 100% cached `_stmt()` runtime queries, `task_snapshots` split table, `listTaskSummaries()`).
- **Autonomy & Model Metadata:**
  - `src/autopilot.mjs` — Conversation Autopilot (O(1) idle tick via `_activeIds`, O(1) `summary()`, real `provider.draft()`, boot auto-pause `init()`, `agent_tool` `stopCommand` defense).
  - `src/overseer-twin.mjs` — Local prompting persona profile (feeds Conversation Autopilot + Shadow suggestions; filters synthetic `[Autopilot` turns).
  - `src/dream.mjs` + `src/northstar.mjs` — Overnight Dreams & Git-atomic North Star AutoResearch (sandboxed evals, `realpathSync` root guard, secret/symlink/budget snapshot filter).
  - `data/model-benchmarks.json` + `src/model-catalog.mjs` — Single source of truth for model families, brand regexes (`brands`), and benchmarks.
  - `src/server.mjs` + `src/routes/*.mjs` — Local HTTP/SSE server, `STATIC_FILES` whitelist, modular route handlers.

### Frontend (`public/` — Zero-Bundler Strict-CSP Modules)
- **JavaScript (loaded in deterministic `<script defer>` order via `public/index.html`):**
  - `public/model-icons.js` — Monochrome `currentColor` SVG brand icons dynamically compiled from `window.__G0D_MODEL_BRANDS`.
  - `public/app.js` — Core state, API client, Home Dashboard, Composer, Slash Commands, Conclave quick-launch, OpenRouter list.
  - `public/services-hub.js` — Connected Services Hub, Direct Catalogs, API/CLI toggles, Overseer/Overwatch/Advisor/Router panels, Sidebar `renderTasks()`, Event Descriptions.
  - `public/timeline.js` — Activity ledger, Conversation Messages, Unified Calm Spine (`conversationWork` + `renderTimeline`), Diff/Files/Checks/Inspector.
  - `public/workspace-docks.js` — Panel Splitters, Live Artifact/Game Canvas Dock, Command Palette (`⌘K`), `renderSelected`, SSE Streaming, `refresh()`, Save-as-Skill, Benchmark, About.
  - `public/workspace-events.js` — Task row menus, Drag-and-Drop/Attachments, Project Popover, Local/HF Stack, DOM Event Bindings, `initializeSession` definition.
  - `public/model-picker.js` — `/commands` & `@file` Autocomplete, Unified Model Picker, `G0DVisualizer` live sidecar dock, `window.G0DApp` bridge & boot `initializeSession()`.
  - `public/autopilot-ui.js` — Right-click Autopilot dialog, live countdown banner, 15s 304-proof ticker, Twin profile sync.
  - `public/dictation.js` — Voice Dictation 2.0 (pause-reset accumulation, `Intl.Segmenter` CJK support, non-greedy number guard, P0-4/P0-5 Backspace & chat-switch isolation, `⌘⇧M` / `Esc`).
  - `public/loops.js`, `public/settings.js`, `public/conclave.js`, `public/northstar.js`, `public/browser-live.js`, `public/themes.js`, `public/message-format.js`.
- **Stylesheets (0 duplicate top-level selectors across workspace sheets):**
  - `public/styles.css` — Design tokens & primitives.
  - `public/workspace.css` — Core layout, sidebar, header, composer, diff/files/code, light theme.
  - `public/panels-settings.css` — Settings Studio, Connected Services Hub, Router, Transparency, Schedules, North Star.
  - `public/conclave-docks.css` — Conclave Constellation/Arena/Roster & Live Split-Screen Docks.
  - `public/polish-spine.css` — Unified Calm Spine, GODMODƎ Switch, Mermaid, Plan Card, Responsive & Daily-Driver Polish.
  - `public/features.css` — Brand Icons, Voice Dictation 2.0 bar, Conversation Autopilot UI.
  - `public/themes.css` — All 11 dark & light themes.

### Native macOS (`native/`)
- `native/main.swift` — WKWebView desktop host, Keychain storage, native bridge (`dictation`, Airgap `onDeviceOnly`).
- `native/Dictation.swift` — Serial `audioQueue`, `AudioBufferList`-safe `copyBuffer()`, 150ms debounced `AVAudioEngineConfigurationChange` AirPods recovery, `finishingTaskGen` 48s overlap preservation.

---

## 2. Hard Engineering Invariants

1. **Zero Inline Styles (Strict CSP):** Never emit `style="..."` in HTML or JS strings; use classes in `public/*.css`.
2. **Every Static Asset Must Be Registered:** New files in `public/` MUST be added to both `STATIC_FILES` in `src/server.mjs` and `<script>` / `<link>` in `public/index.html`.
3. **Never Call `store.listTasks()` in Polls/Summaries:** Use `store.listTaskSummaries()` (never joins `task_snapshots`).
4. **Never Call `this.db.prepare()` at Runtime in `src/store.mjs`:** Always use `this._stmt(sql)`.
5. **Permission Calls Exact Signature:** `evaluatePermission(rules, toolName, args)` → require `perm?.action === 'allow'`.
6. **KV-Cache Stability:** Keep volatile counts & memories out of `system` when `context.nativePrefixStable === true`; deliver them via `buildVolatileStateTail()` (native replay) and `taskContextData().persistentMemories` (Turn 1 / non-tool).
7. **Complete Burn Bag Wipes:** Any new persisted store (SQLite table, FTS index, file, or in-memory Map) MUST be wiped in `burnSession()` (`src/runtime-overseer-ops.mjs`).
8. **Zero Telemetry & Zero External URLs:** All fonts, icons, and syntax highlighters are local-only; obey `privacy.localOnly` Airgap mode everywhere.

---

## 3. Mandatory Verification Gates (Run Sequentially — Never Concurrently)

1. `npm test` — Full unit, security, replay, and real loopback wire integration suite.
2. `npm run smoke:deep` — 20-layer Playwright Chromium E2E gauntlet (11-theme WCAG, 3 viewports, Layer 14b Autopilot/Brands/Voice, Layer 15 zero CSP/console/network errors).
3. `npm run desktop:build` — Native Swift compilation & signed `dist/G0DM0D3.app` bundle.
