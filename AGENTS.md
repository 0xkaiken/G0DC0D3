# AGENTS.md — G0DC0D3 / GODMODƎ Architecture & Engineering Playbook

This repository is a zero-dependency Node.js (≥22.13) + macOS Swift (`WKWebView`) AI coding harness. Follow this guide to navigate cleanly, avoid regressing core invariants, and ship verified increments fast.

---

## 1. Repository Map (Where Everything Lives)

### Backend (`src/` — ESM `.mjs`, 0 npm runtime dependencies)
| Module | Owns |
|---|---|
| `src/server.mjs` | Local HTTP/SSE server, strict CSP/CSRF/Origin checks, `STATIC_FILES` manifest (add every new `public/*` file here!), `/api/state` ETag, task routes |
| `src/routes/*.mjs` | Domain HTTP routers (`conclave`, `northstar`, `schedules`, `loops`, `privacy-ops`, `providers`, `import`) |
| `src/runtime.mjs` | Task execution lifecycle, recovery/failover, streaming, subagents, Burn Bag. **FREEZE RULE: do not append new subsystems here — create a dedicated module under `src/` and wire a thin hook.** |
| `src/context-builder.mjs` | Turn context projection, byte budgeting, observation masking, atomic `(model.response + tool.completed)` pair trimming for native replay |
| `src/native-replay.mjs` | Protocol-native multi-turn tool replay & prefix-stable KV-cache layout (`<=3` Anthropic breakpoints; volatile state delivered in final tail) |
| `src/prompts.mjs` | System instruction blocks (`staticPrefix` + `dynamicTail`; keep `system` byte-identical when `context.nativePrefixStable === true`) |
| `src/broker.mjs` + `src/tool-schema.mjs` | Atomic workspace file ops (`O_NOFOLLOW`, `preHash`/`postHash`), schema validation, tool dispatch |
| `src/permissions.mjs` | Tool permission presets & semantic hard-deny shell guard. **Signature: `evaluatePermission(rules, toolName, args) -> { action, rule, target, reason }`** |
| `src/runner.mjs` | OS-sandboxed command execution (macOS Seatbelt + Linux `bwrap`), read-only `node_modules` bridge |
| `src/store.mjs` | SQLite WAL (`synchronous=NORMAL`), `task_snapshots` split, prepared-statement cache (`_stmt()`), `listTaskSummaries()` vs `listTasks()` |
| `src/providers.mjs` | 7 real provider classes. **All single-turn supervisor/compactor/prompter calls MUST use `provider.draft(messages, signal, maxTokens, params, opts)`, never `provider.turn()`.** |
| `src/autopilot.mjs` | Per-conversation time-boxed / milestone self-prompting loops with Overseer Twin persona & `provider.draft()` supervisor |
| `src/overseer-twin.mjs` | Local prompting-style analyzer & Twin persona profile (excludes `[Autopilot` / `[Overseer Twin` / `☾ Dream` synthetic prompts) |
| `src/dream.mjs` & `src/northstar.mjs` | Overnight Dream loops & git-atomic North Star metric hill-climbing |
| `src/model-catalog.mjs` + `data/model-benchmarks.json` | Master model strength matrix & canonical brand registry (`brands` + per-model `brand`) |
| `src/privacy.mjs` | ZDR classification, request shaping, Local-Only Airgap gate, outbound secret redactor |

### Frontend (`public/` — zero build step, strict CSP `style-src 'self'`)
| File | Owns |
|---|---|
| `public/index.html` | App shell, composer, dialogs (`#autopilot-dialog`, `#settings-dialog`, `#shortcuts-dialog`), `<script defer>` order |
| `public/app.js` | Core UI & timeline ("Calm Spine" `#live-rail-core` + `#live-rail-reasoning`). **FREEZE RULE: new features go in their own `public/<feature>.js` + `public/features.css` and talk to `window.G0DApp`.** |
| `public/autopilot-ui.js` | Conversation Autopilot modal, live composer banner, 15s countdown ticker, Twin sync |
| `public/dictation.js` | Voice Dictation 2.0 (`G0DDictationCore` pause-safe accumulator, live waveform bar, `⌘⇧M` / `Esc`) |
| `public/model-icons.js` | Zero-dep monochrome `currentColor` SVG brand icons (1:1 parity with `data/model-benchmarks.json`) |
| `public/loops.js` | Loops hub (Dreams, Schedules, North Star, Conversation Autopilots + Overseer Twin Persona) |
| `public/conclave.js` | Multi-agent Conclave stage, Blind Races, worker cards |
| `public/styles.css` + `public/workspace.css` + `public/features.css` + `public/themes.css` | Theme tokens + component CSS. **Put all new feature CSS in `public/features.css` (do not append to `workspace.css`).** |

### Native macOS (`native/`)
| File | Owns |
|---|---|
| `native/main.swift` | WKWebView desktop host, Node sidecar lifecycle, JS bridge (`dictation`, `alerts`, `quickLook`) |
| `native/Dictation.swift` | Continuous multi-segment `AVAudioEngine` + `SFSpeechRecognizer` (serial `audioQueue`, `AVAudioEngineConfigurationChange` recovery, 48s graceful rotation, Airgap `onDeviceOnly`) |
| `native/ProviderKeychain.swift` | Encrypted device-only API key storage |

---

## 2. Non-Negotiable Engineering Invariants

1. **Zero Runtime Dependencies & Strict CSP:** Never add npm runtime deps, external image/font/telemetry URLs, or inline `style="..."` attributes in `public/*`.
2. **Never Call `store.listTasks()` in Polls or Timers:** Always use `store.listTaskSummaries()` so multi-MB `task_snapshots` are never parsed on the Node event loop.
3. **Always Use `provider.draft()` for Single-Turn AI Helpers:** Never call `provider.turn()` with synthetic objects; test against a real `HttpProvider` (mocking `fetch`), not fictional method mocks.
4. **Tool Registration Checklist (4 Files):** Every new agent tool in `src/tool-schema.mjs` MUST be: (a) dispatched in `src/broker.mjs`, (b) gated in `src/permissions.mjs` presets (`PLAN_MODE_TOOLS` is strictly read-only / non-mutating!), and (c) covered in `test/security.test.mjs`'s full-tool matrix.
5. **Static Asset Manifest:** Every new file in `public/` MUST be added to `STATIC_FILES` in `src/server.mjs` and loaded in `public/index.html`.
6. **Sidebar Memoization:** `renderTasks()` in `public/app.js` memoizes on `signature`. Any new sidebar row badge MUST be included in `signature` or it will stay stale on updates.
7. **Voice Dictation Isolation:** Never call `writeTranscript()` when stopping due to manual user typing (`input`) or conversation switch (`scope !== getScopeId()`).
8. **Real-Wire Verification Before Commit:** Run sequentially (never concurrently):
   ```sh
   npm test                # Full unit & integration suite
   npm run smoke:deep      # 19+ layer headless Chrome E2E, WCAG 11-theme, CSP & geometry gauntlet
   npm run desktop:build   # macOS Swift + app bundle verification
   ```
