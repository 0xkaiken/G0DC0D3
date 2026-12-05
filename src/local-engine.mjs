/**
 * Built-in Zero-Config Local GPU/CPU Compute Engine (llama-server · Metal / CUDA / CPU).
 *
 * Scans existing GGUF models already on disk (~/.lmstudio/models, dataDir/models),
 * manages a local llama-server child process on an ephemeral loopback port,
 * and auto-registers the loaded model directly into G0DM0D3's local providers —
 * zero Ollama, zero LM Studio server setup, zero ports to configure.
 */
import { createHash } from 'node:crypto';
import { accessSync, constants as fsConstants, existsSync, promises as fs, statSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { normalizeHuggingFaceRef } from './local-providers.mjs';

const execFileAsync = promisify(execFile);
const MIN_GGUF_BYTES = 50 * 1024 * 1024; // 50 MB (skips tiny test/vocab files)
const MAX_SCAN_ENTRIES = 600;
const MAX_SCAN_DEPTH = 4;

function round1(n) {
  return Math.round(Number(n || 0) * 10) / 10;
}

function getModelRoots({ dataDir, homeDir = os.homedir() }) {
  const roots = [];
  if (dataDir) roots.push({ dir: path.join(dataDir, 'models'), source: 'g0dm0d3' });
  if (homeDir) {
    roots.push({ dir: path.join(homeDir, '.lmstudio', 'models'), source: 'lmstudio' });
    roots.push({ dir: path.join(homeDir, '.cache', 'lm-studio', 'models'), source: 'lmstudio' });
  }
  return roots;
}

function prettyModelName(filePath) {
  const base = path.basename(filePath, path.extname(filePath));
  const parent = path.basename(path.dirname(filePath));
  if (base.length < 10 && parent && parent !== 'models') {
    return `${parent} · ${base}`.slice(0, 96);
  }
  return base.slice(0, 96);
}

export async function scanLocalGgufModels({ dataDir, homeDir = os.homedir(), minBytes = MIN_GGUF_BYTES } = {}) {
  const roots = getModelRoots({ dataDir, homeDir });
  const results = [];
  const seenPaths = new Set();
  let visited = 0;

  async function walk(dir, source, depth) {
    if (depth > MAX_SCAN_DEPTH || visited >= MAX_SCAN_ENTRIES) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (visited >= MAX_SCAN_ENTRIES) break;
      visited += 1;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.')) continue;
        await walk(full, source, depth + 1);
      } else if (entry.isFile()) {
        const lower = entry.name.toLowerCase();
        if (!lower.endsWith('.gguf')) continue;
        if (lower.includes('mmproj') || lower.endsWith('.part')) continue;
        // Skip shard 2+ of multi-part GGUFs (llama-server loads shard 00001 automatically)
        if (/-0000[2-9]-of-\d+\.gguf$/i.test(lower) || /-000[1-9]\d-of-\d+\.gguf$/i.test(lower)) continue;
        let st;
        try { st = await fs.stat(full); } catch { continue; }
        if (st.size < minBytes) continue;
        const resolved = path.resolve(full);
        if (seenPaths.has(resolved)) continue;
        seenPaths.add(resolved);
        results.push({
          id: createHash('sha256').update(resolved).digest('hex').slice(0, 12),
          name: prettyModelName(resolved),
          fileName: entry.name,
          filePath: resolved,
          sizeBytes: st.size,
          sizeGb: round1(st.size / (1024 ** 3)),
          source,
          modifiedAt: st.mtime.toISOString(),
        });
      }
    }
  }

  for (const root of roots) {
    await walk(root.dir, root.source, 0);
  }
  results.sort((a, b) => new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime());
  return results;
}

function isExecutableFile(p) {
  if (!p) return false;
  try {
    if (!statSync(p).isFile()) return false;
    accessSync(p, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function detectLlamaServerBinary({ dataDir, env = process.env } = {}) {
  const exe = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
  const candidates = [];
  if (env?.G0D_LLAMA_SERVER) candidates.push(env.G0D_LLAMA_SERVER);
  if (dataDir) candidates.push(path.join(dataDir, 'engines', exe));
  candidates.push('/opt/homebrew/bin/llama-server', '/usr/local/bin/llama-server', '/usr/bin/llama-server');
  const pathDirs = String(env?.PATH || '').split(path.delimiter).filter(Boolean);
  for (const d of pathDirs) candidates.push(path.join(d, exe));

  for (const c of candidates) {
    if (isExecutableFile(c)) return c;
  }
  return null;
}

function detectHomebrewBinary() {
  for (const c of ['/opt/homebrew/bin/brew', '/usr/local/bin/brew']) {
    if (isExecutableFile(c)) return c;
  }
  return null;
}

async function allocateLoopbackPort() {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function resolveConfinedModelPath(targetPath, roots) {
  const realTarget = await fs.realpath(targetPath).catch(() => null);
  if (!realTarget) return null;
  for (const r of roots) {
    const realRoot = await fs.realpath(r.dir).catch(() => null);
    if (!realRoot) continue;
    if (realTarget === realRoot || realTarget.startsWith(realRoot + path.sep)) {
      return realTarget;
    }
  }
  return null;
}

export function createLocalEngineManager({
  dataDir,
  localProviders,
  getPrivacy = () => ({ localOnly: false }),
  homeDir = os.homedir(),
  env = process.env,
} = {}) {
  let state = 'stopped'; // stopped | installing | starting | running | error
  let child = null;
  let activePort = null;
  let activeModel = null; // { name, filePath, providerId, baseUrl, sizeGb }
  let lastError = null;
  let installPromise = null;
  let startPromise = null;
  let startingModelPath = null;
  let stopEpoch = 0;

  function isLocalOnly() {
    const p = getPrivacy?.();
    return Boolean(p?.localOnly || p?.settings?.localOnly);
  }

  async function getStatus() {
    const binPath = detectLlamaServerBinary({ dataDir, env });
    const brewPath = detectHomebrewBinary();
    const ggufModels = await scanLocalGgufModels({ dataDir, homeDir });
    return {
      state,
      binaryInstalled: Boolean(binPath),
      binaryPath: binPath,
      canAutoInstallEngine: Boolean(brewPath) && !isLocalOnly(),
      running: state === 'running' && Boolean(child && !child.killed),
      port: activePort,
      activeModel: activeModel ? { ...activeModel } : null,
      ggufModels,
      error: lastError,
    };
  }

  async function installEngine() {
    if (isLocalOnly()) {
      throw Object.assign(
        new Error('Installing the local GPU engine requires network access and is paused in Local-Only privacy mode.'),
        { status: 403, code: 'PRIVACY_LOCAL_ONLY' }
      );
    }
    const existing = detectLlamaServerBinary({ dataDir, env });
    if (existing) return await getStatus();
    if (installPromise) return installPromise;

    installPromise = (async () => {
      const brewPath = detectHomebrewBinary();
      if (!brewPath) {
        throw Object.assign(
          new Error('Homebrew was not found. Install llama.cpp via `brew install llama.cpp` or install Ollama from ollama.com.'),
          { status: 400, code: 'HOMEBREW_NOT_FOUND' }
        );
      }
      state = 'installing';
      lastError = null;
      try {
        await execFileAsync(brewPath, ['install', 'llama.cpp'], {
          timeout: 5 * 60 * 1000,
          maxBuffer: 16 * 1024 * 1024,
          env: { ...env, HOMEBREW_NO_AUTO_UPDATE: '1' },
        });
        const installedBin = detectLlamaServerBinary({ dataDir, env });
        if (!installedBin) {
          throw new Error('llama.cpp installed, but llama-server binary was not found on PATH.');
        }
        state = 'stopped';
        return await getStatus();
      } catch (err) {
        lastError = err?.message || 'Failed to install llama.cpp GPU engine.';
        state = 'error';
        throw Object.assign(new Error(lastError), { status: 502, code: 'ENGINE_INSTALL_FAILED' });
      } finally {
        installPromise = null;
      }
    })();
    return installPromise;
  }

  async function stop() {
    stopEpoch += 1;
    const proc = child;
    const prevProviderId = activeModel?.providerId || '';
    child = null;
    activePort = null;
    activeModel = null;
    if (state !== 'installing') state = 'stopped';
    if (prevProviderId && localProviders?.remove) {
      await localProviders.remove(prevProviderId).catch(() => {});
    }
    if (proc && proc.exitCode === null && proc.signalCode === null) {
      try { proc.kill('SIGTERM'); } catch {}
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          try { proc.kill('SIGKILL'); } catch {}
          resolve();
        }, 3000);
        timer.unref?.();
        proc.once('exit', () => { clearTimeout(timer); resolve(); });
      });
    }
    return await getStatus();
  }

  async function start({ modelPath, ctxSize = 16384 } = {}) {
    const rawPath = String(modelPath || '').trim();
    if (!rawPath) {
      throw Object.assign(new Error('Select a local .gguf model file to load on your GPU.'), { status: 400, code: 'INVALID_MODEL_PATH' });
    }
    if (startPromise) {
      if (startingModelPath && path.resolve(rawPath) !== startingModelPath) {
        throw Object.assign(new Error('Another local GPU model is currently loading. Please wait a moment.'), { status: 409, code: 'ENGINE_STARTING' });
      }
      return startPromise;
    }
    startingModelPath = path.resolve(rawPath);
    startPromise = (async () => {
      const roots = getModelRoots({ dataDir, homeDir });
      if (!rawPath.toLowerCase().endsWith('.gguf')) {
        throw Object.assign(new Error('Model path must be a .gguf file inside ~/.lmstudio/models or G0DM0D3 models.'), { status: 403, code: 'MODEL_PATH_DENIED' });
      }
      const st = await fs.stat(rawPath).catch(() => null);
      if (!st || !st.isFile()) {
        throw Object.assign(new Error('Selected .gguf model file was not found on disk.'), { status: 404, code: 'MODEL_NOT_FOUND' });
      }
      const realModelPath = await resolveConfinedModelPath(rawPath, roots);
      if (!realModelPath || !realModelPath.toLowerCase().endsWith('.gguf')) {
        throw Object.assign(new Error('Model path must resolve inside ~/.lmstudio/models or G0DM0D3 models.'), { status: 403, code: 'MODEL_PATH_DENIED' });
      }

      let binPath = detectLlamaServerBinary({ dataDir, env });
      if (!binPath) {
        await installEngine();
        binPath = detectLlamaServerBinary({ dataDir, env });
      }
      if (!binPath) {
        throw Object.assign(new Error('llama-server GPU engine is not installed.'), { status: 400, code: 'ENGINE_NOT_INSTALLED' });
      }

      // If same model is already running, return immediately
      if (state === 'running' && activeModel?.filePath === realModelPath && child && child.exitCode === null) {
        return await getStatus();
      }

      await stop();
      const myStopEpoch = stopEpoch;
      state = 'starting';
      lastError = null;

      const port = await allocateLoopbackPort();
      const alias = prettyModelName(realModelPath);
      const safeCtx = Math.max(2048, Math.min(65536, Number(ctxSize) || 16384));
      const args = [
        '--model', realModelPath,
        '--host', '127.0.0.1',
        '--port', String(port),
        '--ctx-size', String(safeCtx),
        '--ngl', '99',
        '--jinja',
        '--alias', alias,
      ];

      let stderrTail = '';
      let spawnError = null;
      const proc = spawn(binPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      child = proc;
      activePort = port;
      proc.once('error', (err) => {
        spawnError = err;
        if (child === proc) {
          child = null;
          activePort = null;
          activeModel = null;
          state = 'error';
          lastError = err?.message || 'Failed to start local GPU engine.';
        }
      });
      proc.stderr?.on('data', (chunk) => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-1200);
      });
      proc.once('exit', (code) => {
        if (child === proc) {
          const deadProviderId = activeModel?.providerId || '';
          child = null;
          activePort = null;
          activeModel = null;
          if (deadProviderId && localProviders?.remove) {
            void localProviders.remove(deadProviderId).catch(() => {});
          }
          if (state === 'running' || state === 'starting') {
            state = code === 0 || code === null ? 'stopped' : 'error';
            if (code && code !== 0) lastError = `Local GPU engine exited (code ${code}).`;
          }
        }
      });

      // Poll /health until model finishes loading into GPU/unified memory (up to 60s)
      let healthy = false;
      for (let i = 0; i < 120; i++) {
        if (spawnError || child !== proc || proc.exitCode !== null) break;
        try {
          const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(600) });
          if (r.ok) {
            const j = await r.json().catch(() => ({}));
            if (j?.status === 'ok' || r.status === 200) { healthy = true; break; }
          }
        } catch {}
        await new Promise(r => setTimeout(r, 500));
      }

      if (stopEpoch !== myStopEpoch) {
        throw Object.assign(new Error('Local GPU model startup was cancelled.'), { status: 409, code: 'ENGINE_START_CANCELLED' });
      }
      if (!healthy || child !== proc || proc.exitCode !== null) {
        await stop();
        lastError = spawnError?.message || stderrTail.trim().split(/\r?\n/).slice(-2).join(' ') || (proc.exitCode !== null ? `Local GPU engine exited before becoming ready (code ${proc.exitCode}).` : 'Local GPU engine failed to load the model in time.');
        state = 'error';
        throw Object.assign(new Error(lastError), { status: 502, code: 'ENGINE_START_FAILED' });
      }

      const baseUrl = `http://127.0.0.1:${port}/v1`;
      let providerId = '';
      if (localProviders?.register) {
        const reg = await localProviders.register({
          baseUrl,
          model: alias,
          label: `${alias} · Local GPU`.slice(0, 120),
          stack: 'llamacpp',
          tier: 'local',
        });
        providerId = reg?.registered?.[0] || reg?.provider?.id || '';
      }

      if (child !== proc) {
        if (providerId && localProviders?.remove) await localProviders.remove(providerId).catch(() => {});
        return await getStatus();
      }

      activeModel = {
        name: alias,
        filePath: realModelPath,
        sizeGb: round1(st.size / (1024 ** 3)),
        baseUrl,
        providerId,
      };
      state = 'running';
      return await getStatus();
    })().finally(() => {
      startPromise = null;
      startingModelPath = null;
    });
    return startPromise;
  }

  async function startHuggingFace({ ref, filePath = null, revision = null, ctxSize = 16384, recommendedParameters = null } = {}) {
    if (isLocalOnly()) {
      throw Object.assign(
        new Error('Downloading HuggingFace models requires network access and is paused in Local-Only Airgap Mode.'),
        { status: 403, code: 'PRIVACY_LOCAL_ONLY' }
      );
    }
    const parsed = normalizeHuggingFaceRef(ref, { filePath, revision });
    if (parsed.revision && parsed.revision !== 'main') {
      throw Object.assign(
        new Error(`llama-server -hf only supports the default branch (main); revision "${parsed.revision}" cannot be launched automatically.`),
        { status: 400, code: 'UNSUPPORTED_HF_REVISION' }
      );
    }
    const hfSpec = parsed.filePath
      ? `${parsed.repo}#${parsed.filePath}`
      : (parsed.quant ? `${parsed.repo}:${parsed.quant}` : parsed.repo);
    const hfKey = `hf:${hfSpec}`;
    if (startPromise) {
      if (startingModelPath && hfKey !== startingModelPath) {
        throw Object.assign(new Error('Another local GPU model is currently loading. Please wait a moment.'), { status: 409, code: 'ENGINE_STARTING' });
      }
      return startPromise;
    }
    startingModelPath = hfKey;
    startPromise = (async () => {
      let binPath = detectLlamaServerBinary({ dataDir, env });
      if (!binPath) {
        await installEngine();
        binPath = detectLlamaServerBinary({ dataDir, env });
      }
      if (!binPath) {
        throw Object.assign(new Error('llama-server GPU engine is not installed. Install via `brew install llama.cpp`.'), { status: 400, code: 'ENGINE_NOT_INSTALLED' });
      }

      if (state === 'running' && activeModel?.hfSpec === hfSpec && child && child.exitCode === null) {
        return await getStatus();
      }

      await stop();
      const myStopEpoch = stopEpoch;
      state = 'starting';
      lastError = null;

      const port = await allocateLoopbackPort();
      const alias = parsed.fileName
        ? parsed.fileName.replace(/\.gguf$/i, '').slice(0, 96)
        : (parsed.quant ? `${parsed.repo.split('/').pop()}:${parsed.quant}`.slice(0, 96) : (parsed.repo.split('/').pop() || parsed.repo).slice(0, 96));
      const safeCtx = Math.max(2048, Math.min(65536, Number(ctxSize) || 16384));
      const args = parsed.filePath
        ? [
            '-hf', parsed.repo,
            '--hf-file', parsed.filePath,
            '--host', '127.0.0.1',
            '--port', String(port),
            '--ctx-size', String(safeCtx),
            '--ngl', '99',
            '--jinja',
            '--alias', alias,
          ]
        : [
            '-hf', parsed.quant ? `${parsed.repo}:${parsed.quant}` : parsed.repo,
            '--host', '127.0.0.1',
            '--port', String(port),
            '--ctx-size', String(safeCtx),
            '--ngl', '99',
            '--jinja',
            '--alias', alias,
          ];

      let stderrTail = '';
      let spawnError = null;
      const proc = spawn(binPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      child = proc;
      activePort = port;
      proc.once('error', (err) => {
        spawnError = err;
        if (child === proc) {
          child = null;
          activePort = null;
          activeModel = null;
          state = 'error';
          lastError = err?.message || 'Failed to launch llama-server for HuggingFace model.';
        }
      });
      proc.stderr?.on('data', (chunk) => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-1600);
      });
      proc.once('exit', (code) => {
        if (child === proc) {
          const deadProviderId = activeModel?.providerId || '';
          child = null;
          activePort = null;
          activeModel = null;
          if (deadProviderId && localProviders?.remove) {
            void localProviders.remove(deadProviderId).catch(() => {});
          }
          if (state === 'running' || state === 'starting') {
            state = code === 0 || code === null ? 'stopped' : 'error';
            if (code && code !== 0) lastError = stderrTail.trim().split(/\r?\n/).slice(-2).join(' ') || `Local GPU engine exited (code ${code}).`;
          }
        }
      });

      // Poll /health until HF GGUF download + GPU load completes (up to 10 min)
      let healthy = false;
      for (let i = 0; i < 600; i++) {
        if (spawnError || stopEpoch !== myStopEpoch || child !== proc || proc.exitCode !== null) break;
        try {
          const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(800) });
          if (r.ok) {
            const j = await r.json().catch(() => ({}));
            if (j?.status === 'ok' || r.status === 200) { healthy = true; break; }
          }
        } catch {}
        await new Promise(r => setTimeout(r, 1000));
      }

      if (stopEpoch !== myStopEpoch) {
        throw Object.assign(new Error('HuggingFace GPU launch was cancelled.'), { status: 409, code: 'ENGINE_START_CANCELLED' });
      }
      if (!healthy || child !== proc || proc.exitCode !== null) {
        await stop();
        lastError = spawnError?.message || stderrTail.trim().split(/\r?\n/).slice(-2).join(' ') || (proc.exitCode !== null ? `llama-server exited before becoming ready (code ${proc.exitCode}).` : 'llama-server failed to download or load this HuggingFace GGUF model.');
        state = 'error';
        throw Object.assign(new Error(lastError), { status: 502, code: 'ENGINE_START_FAILED' });
      }

      const baseUrl = `http://127.0.0.1:${port}/v1`;
      let providerId = '';
      if (localProviders?.register) {
        const reg = await localProviders.register({
          baseUrl,
          model: alias,
          label: `${alias} · HF Local GPU`.slice(0, 120),
          stack: 'llamacpp',
          tier: 'local',
          ...(recommendedParameters ? { recommendedParameters } : {}),
        });
        providerId = reg?.registered?.[0] || reg?.provider?.id || '';
      }

      if (stopEpoch !== myStopEpoch || child !== proc || proc.exitCode !== null) {
        if (providerId && localProviders?.remove) await localProviders.remove(providerId).catch(() => {});
        if (stopEpoch !== myStopEpoch) {
          throw Object.assign(new Error('HuggingFace GPU launch was cancelled.'), { status: 409, code: 'ENGINE_START_CANCELLED' });
        }
        throw Object.assign(new Error(lastError || 'llama-server exited during provider registration.'), { status: 502, code: 'ENGINE_START_FAILED' });
      }

      activeModel = {
        name: alias,
        hfSpec,
        filePath: parsed.filePath || null,
        sizeGb: null,
        baseUrl,
        providerId,
      };
      state = 'running';
      return await getStatus();
    })().finally(() => {
      startPromise = null;
      startingModelPath = null;
    });
    return startPromise;
  }

  return {
    getStatus,
    installEngine,
    start,
    startHuggingFace,
    stop,
    close: stop,
  };
}
