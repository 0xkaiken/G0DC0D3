/* Local uncensored Whisper voice transcription service (Apple Silicon MLX-Whisper / faster-whisper / whisper-cli).
 * 100% offline, zero profanity censoring, zero ffmpeg dependency (reads 16 kHz mono 16-bit PCM WAV directly). */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { findWindowsExecutableSync } from './win-native.mjs';

const IDLE_SHUTDOWN_MS = 15 * 60 * 1000;
const MAX_WAV_BYTES = 25 * 1024 * 1024;

function findExecutable(candidates) {
  if (process.platform === 'win32') {
    for (const name of candidates) {
      const hit = findWindowsExecutableSync(name);
      if (hit) return hit;
    }
    return null;
  }
  const pathDirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const extraDirs = [
    path.join(os.homedir(), '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ];
  const dirs = [...new Set([...extraDirs, ...pathDirs])];
  for (const name of candidates) {
    if (path.isAbsolute(name) && existsSync(name)) return name;
    for (const dir of dirs) {
      const full = path.join(dir, name);
      if (existsSync(full)) return full;
    }
  }
  return null;
}

function findCachedHfSnapshot(repoSlug) {
  const hubDir = path.join(os.homedir(), '.cache', 'huggingface', 'hub', `models--${repoSlug.replace('/', '--')}`, 'snapshots');
  try {
    const entries = readdirSync(hubDir, { withFileTypes: true }).filter(e => e.isDirectory());
    if (entries.length) return path.join(hubDir, entries[0].name);
  } catch {}
  return null;
}

export function detectLocalWhisper() {
  const uvBin = findExecutable(['uv']);
  const mlxRepo = 'mlx-community/whisper-large-v3-turbo';
  const mlxSnap = findCachedHfSnapshot(mlxRepo);
  if (uvBin && process.platform === 'darwin' && process.arch === 'arm64' && mlxSnap) {
    return {
      available: true,
      engine: 'mlx-whisper',
      model: mlxRepo,
      modelPath: mlxSnap,
      bin: uvBin,
      uncensored: true,
    };
  }
  const fasterRepo = 'Systran/faster-whisper-base';
  const fasterSnap = findCachedHfSnapshot(fasterRepo);
  if (uvBin && fasterSnap) {
    return {
      available: true,
      engine: 'faster-whisper',
      model: fasterRepo,
      modelPath: fasterSnap,
      bin: uvBin,
      uncensored: true,
    };
  }
  return {
    available: false,
    engine: process.platform === 'win32' ? 'windows-speech' : process.platform === 'darwin' ? 'apple-speech' : 'browser-speech',
    model: null,
    modelPath: null,
    bin: null,
    uncensored: false,
  };
}

const MLX_WORKER_PY = `
import json, sys, time, wave, numpy as np, mlx_whisper

MODEL_PATH = sys.argv[1]

def read_wav_f32(wav_path):
    with wave.open(wav_path, 'rb') as wf:
        ch = wf.getnchannels()
        sw = wf.getsampwidth()
        sr = wf.getframerate()
        raw = wf.readframes(wf.getnframes())
    if sw == 2:
        data = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    elif sw == 4:
        data = np.frombuffer(raw, dtype=np.int32).astype(np.float32) / 2147483648.0
    else:
        raise ValueError(f"Unsupported sample width: {sw}")
    if ch > 1:
        data = data.reshape(-1, ch).mean(axis=1)
    if sr != 16000 and len(data) > 0:
        # Linear resample to 16 kHz if caller sent another sample rate
        target_len = max(1, int(round(len(data) * 16000.0 / sr)))
        x_old = np.linspace(0.0, 1.0, len(data), endpoint=False)
        x_new = np.linspace(0.0, 1.0, target_len, endpoint=False)
        data = np.interp(x_new, x_old, data).astype(np.float32)
    return data

sys.stdout.write(json.dumps({"ready": True}) + "\\n")
sys.stdout.flush()

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    t0 = time.time()
    try:
        req = json.loads(line)
        audio = read_wav_f32(req["wavPath"])
        rms = float(np.sqrt(np.mean(audio * audio))) if len(audio) > 0 else 0.0
        if len(audio) < 800 or rms < 0.0015:
            out = {"ok": True, "text": "", "durationMs": int((time.time() - t0) * 1000)}
        else:
            res = mlx_whisper.transcribe(
                audio,
                path_or_hf_repo=MODEL_PATH,
                condition_on_previous_text=False,
                language=req.get("language") or None,
            )
            text = str(res.get("text") or "").strip()
            out = {"ok": True, "text": text, "durationMs": int((time.time() - t0) * 1000)}
    except Exception as exc:
        out = {"ok": False, "error": str(exc), "durationMs": int((time.time() - t0) * 1000)}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`;

const FASTER_WORKER_PY = `
import json, sys, time, wave, numpy as np
from faster_whisper import WhisperModel

MODEL_PATH = sys.argv[1]
model = WhisperModel(MODEL_PATH, device="cpu", compute_type="int8", local_files_only=True)

def read_wav_f32(wav_path):
    with wave.open(wav_path, 'rb') as wf:
        ch = wf.getnchannels()
        sw = wf.getsampwidth()
        raw = wf.readframes(wf.getnframes())
    data = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if ch > 1:
        data = data.reshape(-1, ch).mean(axis=1)
    return data

sys.stdout.write(json.dumps({"ready": True}) + "\\n")
sys.stdout.flush()

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    t0 = time.time()
    try:
        req = json.loads(line)
        audio = read_wav_f32(req["wavPath"])
        segments, _ = model.transcribe(audio, vad_filter=True, condition_on_previous_text=False)
        text = " ".join(seg.text.strip() for seg in segments if seg.text.strip()).strip()
        out = {"ok": True, "text": text, "durationMs": int((time.time() - t0) * 1000)}
    except Exception as exc:
        out = {"ok": False, "error": str(exc), "durationMs": int((time.time() - t0) * 1000)}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`;

export function createLocalWhisperService() {
  const info = detectLocalWhisper();
  let child = null;
  let readyPromise = null;
  let idleTimer = null;
  let lineBuffer = '';
  let pendingQueue = [];
  let closed = false;

  const resetIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => stopWorker(), IDLE_SHUTDOWN_MS);
    idleTimer.unref?.();
  };

  const failPending = (reason) => {
    const q = pendingQueue;
    pendingQueue = [];
    for (const item of q) item.reject(new Error(reason));
  };

  const stopWorker = () => {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    const proc = child;
    child = null;
    readyPromise = null;
    lineBuffer = '';
    if (proc) {
      try { proc.stdin?.end(); } catch {}
      try { proc.kill('SIGTERM'); } catch {}
      const killTimer = setTimeout(() => {
        if (proc.exitCode === null && proc.signalCode === null) {
          try { proc.kill('SIGKILL'); } catch {}
        }
      }, 3000);
      killTimer.unref?.();
      proc.once('exit', () => clearTimeout(killTimer));
    }
    failPending('Local Whisper worker stopped.');
  };

  const ensureWorker = () => {
    if (!info.available) throw Object.assign(new Error('Local Whisper is not installed on this machine.'), { status: 503, code: 'WHISPER_UNAVAILABLE' });
    if (closed) throw Object.assign(new Error('Local Whisper service is closed.'), { status: 503, code: 'WHISPER_CLOSED' });
    if (child && readyPromise) { resetIdle(); return readyPromise; }

    const pkg = info.engine === 'mlx-whisper' ? 'mlx-whisper' : 'faster-whisper';
    const pyScript = info.engine === 'mlx-whisper' ? MLX_WORKER_PY : FASTER_WORKER_PY;
    const args = ['run', '--offline', '--with', pkg, 'python3', '-u', '-c', pyScript, info.modelPath];

    readyPromise = new Promise((resolve, reject) => {
      let settled = false;
      let stderrTail = '';
      const proc = spawn(info.bin, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: {
          ...process.env,
          HF_HUB_OFFLINE: '1',
          TRANSFORMERS_OFFLINE: '1',
          TOKENIZERS_PARALLELISM: 'false',
        },
      });
      child = proc;
      let procLineBuffer = '';
      const startTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          if (child === proc) { child = null; readyPromise = null; lineBuffer = ''; }
          try { proc.kill('SIGKILL'); } catch {}
          reject(new Error('Local Whisper worker startup timed out after 45s.'));
        }
      }, 45000);
      startTimer.unref?.();

      proc.stderr.on('data', chunk => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-1200);
      });

      proc.stdout.on('data', chunk => {
        if (child !== proc) return;
        procLineBuffer += chunk.toString('utf8');
        let nl;
        while ((nl = procLineBuffer.indexOf('\n')) >= 0) {
          const line = procLineBuffer.slice(0, nl).trim();
          procLineBuffer = procLineBuffer.slice(nl + 1);
          if (!line) continue;
          let msg;
          try { msg = JSON.parse(line); } catch { continue; }
          if (!settled && msg.ready) {
            settled = true;
            clearTimeout(startTimer);
            resetIdle();
            resolve();
            continue;
          }
          const next = pendingQueue.shift();
          if (next) next.resolve(msg);
        }
      });

      proc.on('error', err => {
        clearTimeout(startTimer);
        const isCurrent = child === proc;
        if (isCurrent) { child = null; readyPromise = null; lineBuffer = ''; }
        if (!settled) { settled = true; reject(err); }
        if (isCurrent) failPending(err.message);
      });

      proc.on('exit', (code, signal) => {
        clearTimeout(startTimer);
        const isCurrent = child === proc;
        if (isCurrent) { child = null; readyPromise = null; lineBuffer = ''; }
        const reason = `Local Whisper worker exited (code=${code}, signal=${signal}): ${stderrTail.slice(-300)}`;
        if (!settled) { settled = true; reject(new Error(reason)); }
        if (isCurrent) failPending(reason);
      });
    });

    return readyPromise;
  };

  let serializeChain = Promise.resolve();

  return {
    status() {
      return {
        available: info.available,
        engine: info.engine,
        model: info.model,
        uncensored: info.uncensored,
        warm: Boolean(child),
      };
    },
    async transcribeWav(wavBuffer, { language = null } = {}) {
      if (!Buffer.isBuffer(wavBuffer) || wavBuffer.length < 44) {
        throw Object.assign(new Error('Valid WAV audio buffer is required.'), { status: 400, code: 'INVALID_AUDIO' });
      }
      if (wavBuffer.length > MAX_WAV_BYTES) {
        throw Object.assign(new Error('Audio clip exceeds 25 MiB limit.'), { status: 413, code: 'AUDIO_TOO_LARGE' });
      }
      const runOne = async () => {
        await ensureWorker();
        const tmpWav = path.join(os.tmpdir(), `g0d-voice-${randomUUID()}.wav`);
        await fs.writeFile(tmpWav, wavBuffer);
        try {
          if (!child || !child.stdin || child.stdin.destroyed) {
            throw new Error('Local Whisper worker is not running.');
          }
          const res = await new Promise((resolve, reject) => {
            const entry = {
              resolve: (val) => { clearTimeout(timer); resolve(val); },
              reject: (err) => { clearTimeout(timer); reject(err); },
            };
            const timer = setTimeout(() => {
              const i = pendingQueue.indexOf(entry);
              if (i >= 0) pendingQueue.splice(i, 1);
              reject(new Error('Local Whisper transcription timed out.'));
              stopWorker();
            }, 60000);
            pendingQueue.push(entry);
            try {
              child.stdin.write(JSON.stringify({ wavPath: tmpWav, language }) + '\n');
            } catch (writeErr) {
              const i = pendingQueue.indexOf(entry);
              if (i >= 0) pendingQueue.splice(i, 1);
              clearTimeout(timer);
              reject(writeErr);
            }
          });
          resetIdle();
          if (!res?.ok) throw Object.assign(new Error(res?.error || 'Whisper transcription failed.'), { status: 500, code: 'WHISPER_ERROR' });
          return {
            ok: true,
            text: String(res.text || '').trim(),
            engine: info.engine,
            model: info.model,
            uncensored: true,
            durationMs: res.durationMs || 0,
          };
        } finally {
          await fs.unlink(tmpWav).catch(() => {});
        }
      };
      const next = serializeChain.then(runOne, runOne);
      serializeChain = next.catch(() => {});
      return next;
    },
    close() {
      closed = true;
      stopWorker();
    },
  };
}
