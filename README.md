<p align="center">
  <strong>G O D M O D Ǝ &nbsp; / &nbsp; G O D C O D Ǝ</strong>
</p>

<p align="center">
  <em>Own the harness. Inspect every wire byte.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-v0.3.9-7c3aed?style=flat-square" alt="v0.3.9">
  <img src="https://img.shields.io/badge/platform-macOS_12%2B_%7C_Linux_(bwrap)_%7C_Windows_10%2F11_(AppContainer)-111111?style=flat-square" alt="macOS 12+, Linux, and Windows 10/11">
  <img src="https://img.shields.io/badge/runtime-Node_22.13%2B-339933?style=flat-square" alt="Node.js 22.13+">
  <img src="https://img.shields.io/badge/npm_deps-0-d97706?style=flat-square" alt="Zero npm dependencies">
  <img src="https://img.shields.io/badge/telemetry-ZERO-dc2626?style=flat-square" alt="Zero Telemetry">
  <img src="https://img.shields.io/badge/tests-795%2B_passing-16a34a?style=flat-square" alt="795+ tests passing">
</p>

<p align="center">
  <img src="docs/screenshots/godmode-dark.png" alt="GODMODƎ Blank Home Screen (v0.3.9)" width="88%">
</p>

Local-first AI workbench, **Conclave 2.0** multi-agent stage, **ACP v1** persistent multi-harness coordination, **Loops Hub** (DreamLab, North Star, Autopilot & Crons), **8-Phase Overwatch** security sweeps, **HyperTuner** Empirical-Bayes hyperparameter layer, **Live Browser 2.0** CDP mirror with Human Takeover, wire-level **System Lab**, and autonomous **Git worktree** coding studio — built on **Node.js 22.13+ SQLite** and native **macOS AppKit/`WKWebView`** and **Windows WebView2** shells, with **zero npm dependencies** and **zero telemetry**. Download prebuilt installers at **[godcode.gg](https://godcode.gg)**.

---

## Quick Start

Requires **Node.js 22.13+** and **Git** (no `npm install` needed).

**macOS 12+** *(native Hardened Runtime app + Seatbelt sandbox; requires Xcode CLT)*:
```sh
git clone https://github.com/elder-plinius/G0DC0D3.git
cd G0DC0D3
npm run desktop:build
open "dist/G0DM0D3.app"
```

**Linux** *(local web UI + CLI + `bubblewrap` sandbox)*:
```sh
sudo apt install bubblewrap libsecret-tools   # or dnf/pacman equivalent
git clone https://github.com/elder-plinius/G0DC0D3.git
cd G0DC0D3
npm start
```

**Windows 10/11** *(native Win32 AppContainer + JobObject sandbox, DPAPI secret vault, native desktop launcher & `g0d` CLI)*:
```powershell
git clone https://github.com/elder-plinius/G0DC0D3.git
cd G0DC0D3
npm run desktop:build:win
.\dist\G0DM0D3\G0DM0D3.exe   # or `npm start` for browser mode
```

CLI: `node src/cli.mjs --help` · Tests: `npm test` · Deep Smoke: `npm run smoke:deep`

---

## What Makes It Different

- **Unified Context & Per-Chat Clean Slate**: Every chat has a 1-click composer toggle between **Memory** (Unified Context across saved memories, active projects, and recent chats) and **Clean Slate** (zero memory, zero cross-chat history, zero auto-learning, and stripped `memory.*` tools — built for clean model evals and red-teaming).
- **Overseer, AI-Screened Permissions & 8-Phase Overwatch**: Optional **AI Screened** permission gate where Overseer judges shell commands, deletes, and fetches in real time; plus **Overwatch** 8-phase read-only security sweeps (tasks, memories, workspace files, MCP/skills integrity, SSH/credential permissions & unignored `.env` files, shell profile & cron persistence) with expandable forensic history and 1-click **Ask model** triage.
- **The Conclave 2.0 & Live Split View**: Dispatch parallel specialist agents across *different* engines at once (Claude, Codex, OpenRouter, Venice, Grok, Gemini, Meta, or local models), run multi-round collaborative blackboards with live Constellation/Timeline/Card telemetry, or run side-by-side multi-chat **Split View** with live token streaming.
- **Loops Hub — DreamLab, North Star, Autopilot & Crons**: Unattended overnight **Dreams** across 9 presets with stack-agnostic local hardware discovery (prioritizing loaded models across Ollama, LM Studio, MLX, llama.cpp, vLLM & custom URLs), cloud Dreamer Model selection with stackable `GODMODƎ` + `Ultra-Plinian` toggles, **North Star** git-atomic hill-climbing, **Conversation Autopilot** with **Overseer Twin** synthesis, and zero-dep **Scheduled Jobs & Crons** (`launchd` plist export).
- **Unified Calm Spine, Voice Dictation 2.0 + MLX-Whisper & Anytime Model Queuing**: Collapsible Calm Spine rail for tools, thinking traces, and Overseer checks; hands-free dictation via native macOS Speech or local **MLX-Whisper**; queue a new model mid-turn without waiting for active runs to finish; structured **Clickable Chat Choices** (`ui.ask`); **Instant Steer**; and **Parallel (sidecar)** interjections.
- **◈ Visualize Live Sidecar Dashboards**: One click (or `/visualize`) spawns a zero-pollution sidecar generating bespoke interactive HTML/SVG/JS dashboards rendered inside a strict CSP-sandboxed iframe (`sandbox="allow-scripts"`, `connect-src 'none'`) with live `postMessage` telemetry and inline refinement.
- **HyperTuner Empirical-Bayes Hyperparameter Layer**: Toggleable (`Off / Passive / Active`) optimization layer in `Settings → Autonomy & Tuning` that learns sampling archetypes (`Surgical`, `Focused`, `Balanced`, `Exploratory`, `High Entropy`) per `(model × task domain × reasoning effort)` via 3-level Empirical Bayes shrinkage & Thompson Sampling — strictly clamped to provider limits.
- **Live Browser 2.0 & Human Takeover**: Watch agents browse and test apps live via CDP screencast + animated click reticles + numbered visual grounding overlays, pause for interactive **Human Takeover** (logins/2FA/manual clicks) with one click, or pop out an isolated non-headless Chromium window.
- **Brain 2.0 Memory & Full Wire Transparency (`Settings → Developer`)**: Hybrid FTS5 + semantic vector memory with temporal decay, plus inspect/edit/reset every system prompt block, all **33 tool schemas**, **Prefills & Message Shaping** (off by default), and **Live Wire Preview** before a single byte leaves localhost.
- **Persistent ACP v1 Multi-Harness + 5 CLI Subscriptions + 8 Cloud APIs + Local/HF Hub**:
  - **ACP v1 & CLI subscriptions**: Persistent JSON-RPC 2.0 **Agent Client Protocol (ACP)** sessions with OS-sandboxed `terminal/*` & workspace-scoped `fs/*` across **Google Antigravity (`agy`)**, **Codex**, **Claude Code**, **Gemini CLI**, and **GitHub Copilot**.
  - **Direct cloud APIs**: **OpenAI**, **Anthropic**, **xAI (Grok)**, **Google Gemini**, **Meta AI**, **OpenRouter**, **Venice**, and **Nous** — with live catalogs and **Ultra-Plinian** routing & 2–4 model blind-judged arenas.
  - **Local & HuggingFace stacks**: 1-click auto-discovery across **Ollama**, **LM Studio**, **llama.cpp**, **vLLM**, **MLX**, **TGI**, **SGLang**, and **Jan**, plus **HuggingFace Hub / GGUF** quick-pull and copyable serve recipes.
- **Zero-Dep Defense-in-Depth, 11 Themes & Hardened Airgap**: **0 npm dependencies**, **0 telemetry** (optional GitHub Releases update checks can be toggled off in Settings and are disabled under Local-Only Airgap), macOS Seatbelt / Linux `bwrap` / Windows AppContainer and JobObject sandboxing, device-bound secret storage (including DPAPI on Windows), 1-click **Hardened** & **Airgap Lockdown** presets, outbound secret redaction, strict zero-inline-`style=` CSP, **11 WCAG-verified themes**, and pre-request CDP SSRF gating. See [SECURITY.md](SECURITY.md).

<details>
<summary>More screenshots</summary>
<p align="center">
  <img src="docs/screenshots/godmode-conclave.png" alt="The Conclave — Multi-Engine Constellation Stage" width="88%">
</p>
<p align="center">
  <img src="docs/screenshots/godmode-system-lab.png" alt="Settings → System: Prompt Transparency & Prefill Lab" width="49%">
  <img src="docs/screenshots/godmode-local-hf.png" alt="Settings → Models: Local & HuggingFace Stack Hub" width="49%">
</p>
<p align="center">
  <img src="docs/screenshots/godcode-light.png" alt="GODCODƎ Light Workspace" width="88%">
</p>
</details>

> **Note on `fixtures/`**: The 30 test fixtures under `fixtures/` are 100% synthetic, offline JavaScript math/graph/protocol unit-test puzzles (zero live exploits, network payloads, or hazardous procedures), used solely to benchmark false-positive refusal recovery in coding agents.

---

## License & Disclaimer

Dual-licensed under **[AGPL-3.0](LICENSE)** (open source) and commercial licensing via [GitHub Issues](https://github.com/elder-plinius/G0DC0D3/issues). Third-party asset notices in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

**Experimental research demo — provided "AS IS" without warranty of any kind.** You are solely responsible for your prompts, tool grants, commands, and compliance with applicable laws and third-party provider Terms of Service.
