// @ts-check
/**
 * Sandboxed Background Process / Dev-Server Pool (`process.start`, `process.logs`, `process.stop`).
 * Every daemon runs inside the exact same OS isolation (macOS Seatbelt / Linux bwrap) with
 * loopback-only bind allowed even in Local-Only Airgap mode, ring-buffered logs, and
 * guaranteed process-group cleanup on stop, idle timeout, or task/runtime close.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import {
  RUNNER_LIMITS,
  existingToolchainRoots,
  isSandboxSupportedPlatform,
  nodeRuntimePaths,
  resolveReadOnlySourceNodeModules,
  resolveTaskCommandDirectory,
  sandboxProfile,
  validateExecution,
} from './runner.mjs';
import { revalidateTaskSandboxRoots } from './workspace-grants.mjs';

const MAX_DAEMONS_PER_TASK = 4;
const MAX_LOG_CHARS = 32768;
const MAX_DAEMON_TTL_MS = 15 * 60 * 1000;
const MAX_RETAINED_EXITED = 8;

/** @param {string} code @param {string} message */
function fault(code, message) {
  return Object.assign(new Error(message), { code });
}

/**
 * Append to bounded log ring buffer without splitting a UTF-16 surrogate pair at the slice boundary.
 * @param {string} buf
 * @param {string} chunk
 * @param {number} [maxChars]
 */
export function appendRing(buf, chunk, maxChars = MAX_LOG_CHARS) {
  const next = buf + chunk;
  if (next.length <= maxChars) return next;
  let start = next.length - maxChars;
  // If start lands on a UTF-16 low surrogate (0xDC00..0xDFFF), advance past it so we never emit an unpaired surrogate.
  const code = next.charCodeAt(start);
  if (code >= 0xDC00 && code <= 0xDFFF) start += 1;
  return next.slice(start);
}

/** @param {Map<string, any>} map @param {number} [maxExited] */
export function evictExitedDaemons(map, maxExited = MAX_RETAINED_EXITED) {
  const exited = [...map.values()].filter(d => !d.running);
  if (exited.length > maxExited) {
    exited.sort((a, b) => a.startedAt - b.startedAt);
    for (const old of exited.slice(0, exited.length - maxExited)) map.delete(old.processId);
  }
}

const ACTIVE_DAEMON_PIDS = new Set();
let daemonExitReaperRegistered = false;
function registerDaemonExitReaper() {
  if (daemonExitReaperRegistered) return;
  daemonExitReaperRegistered = true;
  process.once('exit', () => {
    for (const pid of ACTIVE_DAEMON_PIDS) {
      try {
        if (process.platform !== 'win32') process.kill(-pid, 'SIGKILL');
        else process.kill(pid, 'SIGKILL');
      } catch {}
    }
    ACTIVE_DAEMON_PIDS.clear();
  });
}

export class ProcessDaemonPool {
  constructor() {
    /** @type {Map<string, Map<string, any>>} */
    this.byTask = new Map();
  }

  /**
   * Launch a sandboxed background process (e.g. dev server) and wait briefly for startup output.
   * @param {any} task
   * @param {{ command?: string, cwd?: string, waitMs?: number }} args
   * @param {{ signal?: AbortSignal | null, privacy?: any }} [opts]
   */
  async start(task, { command, cwd = '.', waitMs = 1500 } = {}, { signal = null, privacy = null } = {}) {
    const grant = validateExecution(task.execution);
    if (!grant.enabled) throw fault('EXECUTION_DENIED', 'The owner has not enabled command execution for this task.');
    if (!isSandboxSupportedPlatform() || process.platform !== 'darwin') {
      throw fault('ISOLATION_UNAVAILABLE', 'Sandboxed background daemons require macOS Seatbelt on this build.');
    }
    if (typeof command !== 'string' || !command.trim() || command.includes('\0') || command.length > RUNNER_LIMITS.maxCommandChars) {
      throw fault('INVALID_TOOL', 'Command must be nonempty and at most 16000 characters.');
    }
    if (signal?.aborted) throw fault('EXECUTION_CANCELLED', 'Background process cancelled before dispatch.');
    const taskId = String(task.id || 'default');
    let map = this.byTask.get(taskId);
    if (!map) {
      map = new Map();
      this.byTask.set(taskId, map);
    }
    const activeCount = [...map.values()].filter(d => d.running).length;
    if (activeCount >= MAX_DAEMONS_PER_TASK) {
      throw fault('DAEMON_LIMIT', `At most ${MAX_DAEMONS_PER_TASK} concurrent background processes are allowed per task; stop one first.`);
    }

    const effectiveNetwork = Boolean(grant.network) && !Boolean(privacy?.localOnly);
    const { workspaceReadOnly, extraReadOnlyDirs, extraReadWriteDirs } = await revalidateTaskSandboxRoots(task);
    const { root, cwd: directory } = await resolveTaskCommandDirectory(task, cwd);
    const scratch = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'g0dc0d3-daemon-')));
    let profileFile;
    let env;
    try {
      const home = path.join(scratch, 'home');
      const temporary = path.join(scratch, 'tmp');
      await fs.mkdir(home);
      await fs.mkdir(temporary);

      const [runtime, toolchainRoots, sourceDeps] = await Promise.all([
        nodeRuntimePaths(),
        existingToolchainRoots(),
        resolveReadOnlySourceNodeModules(task, root),
      ]);
      const extraReadOnlyRoots = [...(sourceDeps ? [sourceDeps.dir] : []), ...extraReadOnlyDirs];
      const profile = sandboxProfile({
        workspace: root,
        workspaceReadOnly,
        scratch,
        homeDir: home,
        tmpDir: temporary,
        ...runtime,
        toolchainRoots,
        extraReadOnlyRoots,
        extraReadWriteRoots: extraReadWriteDirs,
        protectedRootDirs: [...extraReadOnlyDirs, ...extraReadWriteDirs],
        network: effectiveNetwork,
        allowLoopback: true,
      });
      if (signal?.aborted) throw fault('EXECUTION_CANCELLED', 'Background process cancelled before spawn.');
      profileFile = path.join(scratch, 'daemon.sb');
      await fs.writeFile(profileFile, profile, { mode: 0o600 });

      const userHome = os.homedir();
      const binCandidates = [
        '/opt/homebrew/bin',
        '/usr/local/bin',
        ...(userHome ? [path.join(userHome, '.bun', 'bin'), path.join(userHome, '.cargo', 'bin'), path.join(userHome, '.local', 'bin'), path.join(userHome, '.volta', 'bin')] : []),
      ];
      const extraBins = binCandidates.filter(b => toolchainRoots.some(r => b === r || b.startsWith(r + '/')));
      const pathEntries = [path.dirname(runtime.nodeFile), ...(sourceDeps?.binDir ? [sourceDeps.binDir] : []), ...extraBins, '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
      env = {
        PATH: pathEntries.join(':'),
        ...(sourceDeps ? { NODE_PATH: sourceDeps.dir } : {}),
        HOME: home,
        TMPDIR: temporary,
        TMP: temporary,
        TEMP: temporary,
        LANG: 'en_US.UTF-8',
        LC_ALL: 'en_US.UTF-8',
        NO_COLOR: '1',
        TERM: 'dumb',
        CI: '1',
        G0DC0D3_EXECUTION: 'sandboxed-daemon',
      };
    } catch (setupErr) {
      await fs.rm(scratch, { recursive: true, force: true }).catch(() => {});
      throw setupErr;
    }

    registerDaemonExitReaper();
    const processId = `proc_${randomUUID().slice(0, 8)}`;
    const child = spawn('/usr/bin/sandbox-exec', ['-f', profileFile, '/bin/sh', '-c', 'umask 077; ulimit -f 262144; ' + command], {
      cwd: directory,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    if (child.pid) {
      ACTIVE_DAEMON_PIDS.add(child.pid);
      child.once('exit', () => { ACTIVE_DAEMON_PIDS.delete(child.pid); });
    }

    const record = {
      processId,
      command,
      cwd,
      pid: child.pid ?? null,
      child,
      scratch,
      startedAt: Date.now(),
      running: true,
      exitCode: null,
      signal: null,
      stdout: '',
      stderr: '',
      ttlTimer: null,
    };

    const stdoutDecoder = new StringDecoder('utf8');
    const stderrDecoder = new StringDecoder('utf8');
    const flushDecoders = () => {
      const remOut = stdoutDecoder.end();
      if (remOut) record.stdout = appendRing(record.stdout, remOut);
      const remErr = stderrDecoder.end();
      if (remErr) record.stderr = appendRing(record.stderr, remErr);
    };

    child.stdout?.on('data', chunk => {
      const text = Buffer.isBuffer(chunk) ? stdoutDecoder.write(chunk) : String(chunk);
      if (text) record.stdout = appendRing(record.stdout, text);
    });
    child.stderr?.on('data', chunk => {
      const text = Buffer.isBuffer(chunk) ? stderrDecoder.write(chunk) : String(chunk);
      if (text) record.stderr = appendRing(record.stderr, text);
    });
    child.on('exit', (code, sig) => {
      record.running = false;
      record.exitCode = code;
      record.signal = sig || null;
      if (record.ttlTimer) { clearTimeout(record.ttlTimer); record.ttlTimer = null; }
      if (Number.isInteger(record.pid)) {
        try { process.kill(-record.pid, 'SIGKILL'); } catch {}
      }
    });
    child.on('close', () => {
      flushDecoders();
      fs.rm(scratch, { recursive: true, force: true }).catch(() => {});
      // Evict oldest exited records to prevent unbounded log memory retention
      evictExitedDaemons(map);
    });
    child.on('error', err => {
      flushDecoders();
      record.running = false;
      if (record.ttlTimer) { clearTimeout(record.ttlTimer); record.ttlTimer = null; }
      record.stderr = appendRing(record.stderr, `\n[spawn error] ${err.message}`);
      fs.rm(scratch, { recursive: true, force: true }).catch(() => {});
      evictExitedDaemons(map);
    });

    record.ttlTimer = setTimeout(() => {
      this.stop(taskId, { processId }).catch(() => {});
    }, MAX_DAEMON_TTL_MS);
    record.ttlTimer.unref?.();

    map.set(processId, record);

    const boundedWait = Math.max(150, Math.min(5000, Number.isFinite(waitMs) ? Number(waitMs) : 1500));
    let abortedDuringWait = false;
    await new Promise(resolve => {
      const done = () => {
        clearTimeout(t);
        child.off('close', done);
        child.off('error', done);
        signal?.removeEventListener('abort', onAbort);
        resolve(undefined);
      };
      const onAbort = () => { abortedDuringWait = true; done(); };
      const t = setTimeout(done, boundedWait);
      child.once('close', done);
      child.once('error', done);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    if (abortedDuringWait || signal?.aborted) {
      await this.stop(taskId, { processId }).catch(() => {});
      throw fault('EXECUTION_CANCELLED', 'Background process cancelled during startup.');
    }

    return {
      ok: true,
      processId,
      pid: record.pid,
      running: record.running,
      exitCode: record.exitCode,
      stdout: record.stdout.slice(-4000),
      stderr: record.stderr.slice(-4000),
      cwd,
      network: effectiveNetwork,
    };
  }

  /**
   * Read ring-buffered logs for a specific background process, or list all processes for the task.
   * @param {string} taskId
   * @param {{ processId?: string, tailChars?: number }} [args]
   */
  logs(taskId, { processId, tailChars = 8000 } = {}) {
    const map = this.byTask.get(String(taskId || 'default'));
    const limit = Math.max(256, Math.min(MAX_LOG_CHARS, Number.isFinite(tailChars) ? Number(tailChars) : 8000));
    if (!processId) {
      const processes = map ? [...map.values()].map(d => ({
        processId: d.processId,
        command: d.command.slice(0, 160),
        running: d.running,
        exitCode: d.exitCode,
        durationMs: Date.now() - d.startedAt,
      })) : [];
      return { ok: true, processes };
    }
    const record = map?.get(processId);
    if (!record) throw fault('PROCESS_NOT_FOUND', `No background process with id "${processId}" exists for this task.`);
    return {
      ok: true,
      processId: record.processId,
      running: record.running,
      exitCode: record.exitCode,
      stdout: record.stdout.slice(-limit),
      stderr: record.stderr.slice(-limit),
      durationMs: Date.now() - record.startedAt,
    };
  }

  /**
   * Terminate a background process group cleanly and remove its scratch directory.
   * @param {string} taskId
   * @param {{ processId?: string }} [args]
   */
  async stop(taskId, { processId } = {}) {
    const map = this.byTask.get(String(taskId || 'default'));
    const record = processId ? map?.get(processId) : null;
    if (!record) throw fault('PROCESS_NOT_FOUND', `No background process with id "${processId}" exists for this task.`);
    if (record.ttlTimer) { clearTimeout(record.ttlTimer); record.ttlTimer = null; }
    if (Number.isInteger(record.pid) && record.running) {
      let groupAlive = true;
      if (groupAlive) {
        try { process.kill(-record.pid, 'SIGTERM'); } catch {}
        await new Promise(resolve => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(t);
            record.child.off('exit', onExit);
            resolve(undefined);
          };
          const onExit = () => {
            clearTimeout(t);
            setTimeout(() => {
              try { process.kill(-record.pid, 'SIGKILL'); } catch {}
              finish();
            }, 60);
          };
          const t = setTimeout(() => {
            try { process.kill(-record.pid, 'SIGKILL'); } catch {}
            try { record.child.kill('SIGKILL'); } catch {}
            finish();
          }, 500);
          record.child.once('exit', onExit);
        });
      }
    }
    record.running = false;
    await fs.rm(record.scratch, { recursive: true, force: true }).catch(() => {});
    return { ok: true, processId: record.processId, stopped: true, exitCode: record.exitCode };
  }

  /** @param {string} taskId */
  async stopAllForTask(taskId) {
    const map = this.byTask.get(String(taskId || 'default'));
    if (!map) return;
    await Promise.all([...map.keys()].map(processId => this.stop(taskId, { processId }).catch(() => {})));
    this.byTask.delete(String(taskId || 'default'));
  }

  async closeAll() {
    await Promise.all([...this.byTask.keys()].map(taskId => this.stopAllForTask(taskId)));
  }
}
