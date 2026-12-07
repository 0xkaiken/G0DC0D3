'use strict';

(() => {
  const REPO = 'elder-plinius/G0DC0D3';
  const RELEASES_API = `https://api.github.com/repos/${REPO}/releases/latest`;
  const RELEASES_URL = `https://github.com/${REPO}/releases`;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  // Theme toggle
  const html = document.documentElement;
  const themeBtn = $('#theme-toggle');
  const themeIcon = $('#theme-icon');
  function applyTheme(theme) {
    const next = theme === 'light' ? 'light' : 'dark';
    html.setAttribute('data-theme', next);
    if (themeIcon) themeIcon.textContent = next === 'light' ? '☾' : '☀';
    try { localStorage.setItem('godcode.site.theme', next); } catch {}
  }
  try {
    const saved = localStorage.getItem('godcode.site.theme');
    if (saved === 'light' || saved === 'dark') applyTheme(saved);
  } catch {}
  themeBtn?.addEventListener('click', () => {
    applyTheme(html.getAttribute('data-theme') === 'light' ? 'dark' : 'light');
  });

  // 5-view interactive showcase switcher
  const SHOTS = {
    conclave: {
      src: './assets/godmode-conclave.png',
      alt: 'The Conclave multi-agent constellation stage running 4 AI specialists in parallel',
      bar: '127.0.0.1 · The Conclave — Multi-Engine Constellation',
      brand: '',
      title: 'The Conclave · Multi-Agent Stage',
      desc: 'Dispatch Parallel Squads, Draft & Critique rounds, Council Debates, or Blind-Judged Races across Claude, Codex, Grok, Gemini, Venice, and local models.',
      pills: ['Live Constellation', '4 Council Modes', 'Local Elo Ranks']
    },
    dark: {
      src: './assets/godmode-dark.png',
      alt: 'G0DM0D3 dark Obsidian workspace showing multi-model chat and Ultra-Plinian controls',
      bar: '127.0.0.1 · GODMODƎ — Obsidian Workspace',
      brand: 'GODMODƎ',
      title: 'Dark Workspace',
      desc: 'Multi-model chat, per-chat Memory / Clean Slate toggle, Ultra-Plinian auto-routing, sticky failover waterfalls, local MLX-Whisper dictation, and 11 visual themes.',
      pills: ['Clean Slate Mode', '11 Themes', 'Sticky Failover']
    },
    light: {
      src: './assets/godcode-light.png',
      alt: 'G0DC0D3 light Alabaster coding workspace with Git worktrees, Plan/Build controls, and safety posture',
      bar: '127.0.0.1 · GODCODƎ — Alabaster Coding Workspace',
      brand: 'GODCODƎ',
      title: 'Coding Workspace',
      desc: 'Attach local Git repos, run isolated mode="worktree" subagent builders, review side-by-side diffs, switch Plan/Build mode, and rewind checkpoints cleanly.',
      pills: ['Git Worktrees', 'Subagent Builders', 'Seatbelt / bwrap']
    },
    local: {
      src: './assets/godmode-local-hf.png',
      alt: 'Settings showing local GPU stacks (Ollama, LM Studio, vLLM, MLX, llama.cpp) and HuggingFace GGUF quick-pull',
      bar: '127.0.0.1 · Settings — Local GPUs & HuggingFace GGUF',
      brand: '',
      title: 'Local GPUs & HuggingFace Hub',
      desc: 'Auto-scan Ollama, LM Studio, MLX, vLLM, SGLang, Jan, and llama.cpp on loopback or LAN — or load local GGUFs directly on GPU with zero cloud egress.',
      pills: ['0 Cloud Egress', 'Direct Local GPU', 'MLX + GGUF']
    },
    lab: {
      src: './assets/godmode-system-lab.png',
      alt: 'System Lab prompt transparency inspector showing editable system prompts, tool schemas, and live wire trace',
      bar: '127.0.0.1 · Settings — System Lab & Wire Inspector',
      brand: '',
      title: 'System Lab · Prompt Transparency',
      desc: 'Inspect and customize all 18 system & specialist prompt blocks, edit tool schemas, test prefills, and audit live outbound Zero Data Retention posture.',
      pills: ['18 Prompt Blocks', 'Editable Schemas', 'Strict ZDR']
    }
  };

  let swapToken = 0;
  function selectShot(key, { focusTab = false } = {}) {
    const shot = SHOTS[key];
    if (!shot) return;
    $$('.showcase-tab').forEach(btn => {
      const active = btn.dataset.shot === key;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
      btn.tabIndex = active ? 0 : -1;
      if (active && focusTab) btn.focus();
    });
    const img = $('#showcase-img');
    const bar = $('#showcase-bar');
    const cap = $('#showcase-caption');
    const pills = $('#showcase-pills');
    if (bar) bar.textContent = shot.bar;
    if (img) {
      const tok = ++swapToken;
      img.classList.add('is-swapping');
      const done = () => { if (tok === swapToken) img.classList.remove('is-swapping'); };
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
      img.src = shot.src;
      img.alt = shot.alt;
      if (img.complete) done();
    }
    if (cap) {
      cap.textContent = '';
      if (shot.brand) {
        const wm = document.createElement('strong');
        wm.className = 'wordmark';
        wm.textContent = shot.brand;
        cap.append(wm, ' ');
      }
      const strong = document.createElement('strong');
      strong.textContent = shot.title;
      cap.append(strong, ` — ${shot.desc}`);
    }
    if (pills) {
      pills.textContent = '';
      for (const text of shot.pills || []) {
        const span = document.createElement('span');
        span.textContent = text;
        pills.append(span);
      }
    }
  }

  const showcaseTabs = $$('.showcase-tab');
  showcaseTabs.forEach((btn, idx) => {
    btn.tabIndex = btn.classList.contains('active') ? 0 : -1;
    btn.addEventListener('click', () => selectShot(btn.dataset.shot));
    btn.addEventListener('keydown', (e) => {
      if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      let nextIdx = idx;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % showcaseTabs.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + showcaseTabs.length) % showcaseTabs.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = showcaseTabs.length - 1;
      const nextBtn = showcaseTabs[nextIdx];
      if (nextBtn) selectShot(nextBtn.dataset.shot, { focusTab: true });
    });
  });

  // Copy buttons
  $$('[data-copy-target]').forEach(btn => {
    btn.dataset.origLabel = btn.textContent;
    let copyTimer = null;
    btn.addEventListener('click', async () => {
      const target = document.getElementById(btn.dataset.copyTarget);
      if (!target) return;
      const original = btn.dataset.origLabel || 'Copy';
      try {
        await navigator.clipboard.writeText(target.textContent.trim());
        btn.textContent = 'Copied ✓';
      } catch {
        btn.textContent = 'Select text';
      }
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { btn.textContent = original; }, 1600);
    });
  });

  // OS detection for smart primary CTA & recommended card highlight
  function detectPlatform() {
    const ua = navigator.userAgent || '';
    const plat = navigator.userAgentData?.platform || navigator.platform || '';
    if (/mac/i.test(plat) || /macintosh|mac os x/i.test(ua)) {
      return { key: 'macos-arm64', card: 'macos-arm64', label: 'Download for macOS', sub: 'Apple Silicon (.dmg) · Node 22 bundled' };
    }
    if (/linux/i.test(plat) || /linux/i.test(ua)) {
      const isArm = /aarch64|arm64/i.test(ua);
      return {
        key: isArm ? 'linux-deb-arm64' : 'linux-deb-x64',
        card: 'linux-deb',
        label: `Download for Linux (${isArm ? 'arm64' : 'x64'})`,
        sub: 'Debian / Ubuntu .deb · portable .tar.gz below'
      };
    }
    return { key: 'macos-arm64', card: null, label: 'Download for macOS / Linux', sub: 'Self-contained · Node 22 bundled' };
  }

  const detected = detectPlatform();
  if (detected.card) {
    const card = $(`.dl-card[data-platform="${detected.card}"]`);
    card?.classList.add('is-recommended');
  }
  const primaryBtn = $('#primary-download-btn');
  const primaryLabel = $('#primary-download-label');
  const primarySub = $('#primary-download-sub');
  if (primaryLabel) primaryLabel.textContent = detected.label;
  if (primarySub) primarySub.textContent = detected.sub;

  function formatSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '';
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function matchAssets(assets) {
    const find = rx => assets.find(a => rx.test(a?.name || ''));
    return {
      'macos-arm64': find(/macos-arm64\.dmg$/i),
      'macos-x64': find(/macos-x64\.dmg$/i),
      'linux-deb-x64': find(/_amd64\.deb$/i),
      'linux-deb-arm64': find(/_arm64\.deb$/i),
      'linux-tar-x64': find(/linux-x64\.tar\.gz$/i),
      'linux-tar-arm64': find(/linux-arm64\.tar\.gz$/i),
      checksums: find(/^SHA256SUMS\.txt$/i)
    };
  }

  async function hydrateLatestRelease() {
    try {
      const res = await fetch(RELEASES_API, { headers: { accept: 'application/vnd.github+json' } });
      if (!res.ok) return;
      const rel = await res.json();
      const tag = typeof rel?.tag_name === 'string' ? rel.tag_name : '';
      const assets = Array.isArray(rel?.assets) ? rel.assets : [];
      if (!tag) return;

      const badge = $('#release-badge-text');
      if (badge) badge.textContent = `${tag} · Open Source (AGPL-3.0) · Zero Telemetry · 0 npm Dependencies`;

      const relLink = $('#releases-page-link');
      if (relLink && rel.html_url) {
        relLink.href = rel.html_url;
        relLink.textContent = `Release ${tag} on GitHub ↗`;
      }

      const mapped = matchAssets(assets);
      for (const [key, asset] of Object.entries(mapped)) {
        if (!asset?.browser_download_url) continue;
        if (key === 'checksums') {
          const sumLink = $('#checksums-link');
          if (sumLink) sumLink.href = asset.browser_download_url;
          continue;
        }
        const link = $(`[data-asset="${key}"]`);
        if (link) link.href = asset.browser_download_url;
        const sizeEl = $(`[data-size="${key}"]`);
        if (sizeEl && asset.size) sizeEl.textContent = `${formatSize(asset.size)}`;
      }

      const primaryAsset = mapped[detected.key];
      if (primaryBtn && primaryAsset?.browser_download_url) {
        primaryBtn.href = primaryAsset.browser_download_url;
        primaryBtn.setAttribute('rel', 'noopener noreferrer');
        if (primarySub && primaryAsset.size) {
          primarySub.textContent = `${tag} · ${formatSize(primaryAsset.size)} · Node 22 bundled`;
        }
      }

      const attestCmd = $('#verify-attest-cmd');
      if (attestCmd && primaryAsset?.name) {
        attestCmd.textContent = `gh attestation verify ${primaryAsset.name} --repo ${REPO}`;
      }

      const digests = assets.filter(a => typeof a?.digest === 'string' && a.digest.startsWith('sha256:'));
      if (digests.length) {
        const list = $('#digest-list');
        const wrap = $('#digest-wrap');
        if (list && wrap) {
          list.textContent = '';
          for (const item of digests) {
            const row = document.createElement('div');
            row.className = 'digest-row';
            const name = document.createElement('span');
            name.textContent = item.name;
            const hash = document.createElement('span');
            hash.className = 'digest-hash';
            hash.textContent = item.digest.slice('sha256:'.length);
            row.append(name, hash);
            list.append(row);
          }
          wrap.hidden = false;
        }
      }
    } catch {
      const relLink = $('#releases-page-link');
      if (relLink) relLink.href = RELEASES_URL;
    }
  }

  void hydrateLatestRelease();
})();
