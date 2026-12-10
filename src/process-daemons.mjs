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
import {
  buildWindowsSandboxManifest,
  checkWindowsPrivatePath,
  ensureSandboxNodeExecutable,
  ensureWinSandboxHelper,
  isPathWithin,
  killProcessTree,
  killProcessTreeSync,
  pathsEqual,
  windowsCliSearchDirs,
  windowsSystem32Dir,
} from './win-native.mjs';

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
      killProcessTreeSync(pid);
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
    if (!isSandboxSupportedPlatform() || (process.platform !== 'darwin' && process.platform !== 'win32')) {
      throw fault('ISOLATION_UNAVAILABLE', 'Sandboxed background daemons require macOS Seatbelt or Windows AppContainer on this build.');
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
    let winSpawnHelper = null;
    let winManifestPath = null;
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

      if (process.platform === 'win32') {
        const helper = await ensureWinSandboxHelper();
        const staged = await ensureSandboxNodeExecutable(runtime.nodeFile, helper);
        if (runtime.npmRoot) extraReadOnlyRoots.push(runtime.npmRoot);
        const appData = path.join(home, 'AppData', 'Roaming');
        const localAppData = path.join(home, 'AppData', 'Local');
        await fs.mkdir(appData, { recursive: true });
        await fs.mkdir(localAppData, { recursive: true });
        const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
        const sys32 = windowsSystem32Dir();
        const comspec = process.env.ComSpec || path.join(sys32, 'cmd.exe');
        const winBinCandidates = [
          path.dirname(staged.nodeFile),
          ...(runtime.npmRoot ? [path.dirname(runtime.nodeFile)] : []),
          ...(sourceDeps?.binDir ? [sourceDeps.binDir] : []),
          ...toolchainRoots,
          ...windowsCliSearchDirs().filter(d => toolchainRoots.some(r => isPathWithin(d, r))),
          path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'cmd'),
          sys32,
          sysRoot,
          path.join(sys32, 'Wbem'),
          path.join(sys32, 'WindowsPowerShell', 'v1.0'),
        ];
        const winEnv = {
          PATH: [...new Set(winBinCandidates.filter(Boolean))].join(';'),
          SystemRoot: sysRoot,
          WINDIR: sysRoot,
          SystemDrive: process.env.SystemDrive || 'C:',
          ComSpec: comspec,
          PATHEXT: process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC',
          ...(sourceDeps ? { NODE_PATH: sourceDeps.dir } : {}),
          HOME: home,
          USERPROFILE: home,
          APPDATA: appData,
          LOCALAPPDATA: localAppData,
          TMPDIR: temporary,
          TMP: temporary,
          TEMP: temporary,
          NODE_OPTIONS: '--preserve-symlinks-main --preserve-symlinks',
          PYTHONUTF8: '1',
          PYTHONIOENCODING: 'utf-8',
          LANG: 'en_US.UTF-8',
          NO_COLOR: '1',
          TERM: 'dumb',
          CI: '1',
          DO_NOT_TRACK: '1',
          G0DC0D3_EXECUTION: 'sandboxed-daemon',
        };
        const denyDirs = [];
        const denyFiles = [];
        const readOnlyOverrideDirs = [];
        const placeholderDirs = [];
        const inspectProtected = async (dirRoot, isWritableRoot) => {
          for (const name of ['.git', '.g0dc0d3']) {
            const candidate = path.join(dirRoot, name);
            try {
              const st = await fs.lstat(candidate);
              if (st.isSymbolicLink()) {
                if (pathsEqual(dirRoot, root)) throw fault('SYMLINK_DENIED', `Protected workspace entry ${name} cannot be a symbolic link.`);
                denyFiles.push(candidate);
              } else if (st.isDirectory()) denyDirs.push(candidate);
              else denyFiles.push(candidate);
            } catch (err) {
              if (err?.code === 'SYMLINK_DENIED') throw err;
              if (err?.code === 'ENOENT' && isWritableRoot) placeholderDirs.push(candidate);
            }
          }
          for (const name of ['.claude', '.opencode']) {
            const candidate = path.join(dirRoot, name);
            try {
              const st = await fs.lstat(candidate);
              if (st.isSymbolicLink()) denyFiles.push(candidate);
              else readOnlyOverrideDirs.push(candidate);
            } catch (err) {
              if (err?.code === 'ENOENT' && isWritableRoot) placeholderDirs.push(candidate);
            }
          }
        };
        await inspectProtected(root, !workspaceReadOnly);
        for (const extraDir of extraReadOnlyDirs) await inspectProtected(extraDir, false);
        for (const extraDir of extraReadWriteDirs) await inspectProtected(extraDir, true);
        if (signal?.aborted) throw fault('EXECUTION_CANCELLED', 'Background process cancelled before spawn.');
        const manifest = buildWindowsSandboxManifest({
          exe: comspec,
          rawCommandLine: `"${comspec}" /d /s /c "${command}"`,
          cwd: directory,
          workspace: root,
          workspaceReadOnly,
          homeDir: home,
          tmpDir: temporary,
          nodeStageDir: staged.stageDir,
          toolchainRoots,
          extraReadOnlyRoots,
          extraReadWriteRoots: extraReadWriteDirs,
          denyDirs,
          denyFiles,
          readOnlyOverrideDirs,
          placeholderDirs,
          roFiles: runtime.runtimeFiles,
          env: winEnv,
          network: effectiveNetwork,
          allowLoopback: true,
          stdinMode: 'cancel-on-eof',
        });
        const winManifestDir = path.join(scratch, 'manifest');
        await checkWindowsPrivatePath(winManifestDir, { directory: true });
        winManifestPath = path.join(winManifestDir, 'daemon-manifest.json');
        await fs.writeFile(winManifestPath, JSON.stringify({ ...manifest, reportDaemonReady: true }), 'utf8');
        winSpawnHelper = helper;
      } else {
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
      }
    } catch (setupErr) {
      await fs.rm(scratch, { recursive: true, force: true }).catch(() => {});
      throw setupErr;
    }

    registerDaemonExitReaper();
    const processId = `proc_${randomUUID().slice(0, 8)}`;
    const child = process.platform === 'win32'
      ? spawn(winSpawnHelper, ['--run-sandbox', winManifestPath], {
          cwd: directory,
          env: process.env,
          stdio: ['pipe', 'pipe', 'pipe'],
          detached: false,
          windowsHide: true,
        })
      : spawn('/usr/bin/sandbox-exec', ['-f', profileFile, '/bin/sh', '-c', 'umask 077; ulimit -f 262144; ' + command], {
          cwd: directory,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
          detached: true,
        });
    if (process.platform === 'win32' && child.stdin) {
      child.stdin.on('error', () => {});
    }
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
        if (process.platform !== 'win32') {
          try { process.kill(-record.pid, 'SIGKILL'); } catch {}
        }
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
    const startedWaiting = Date.now();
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

    if (process.platform === 'win32') {
      const deadline = startedWaiting + Math.max(boundedWait, 10000);
      let helperReady = false;
      while (record.running && !signal?.aborted && Date.now() < deadline) {
        helperReady = await fs.access(path.join(path.dirname(winManifestPath), 'daemon-ready.flag')).then(() => true, () => false);
        if (helperReady) break;
        await new Promise(resolve => setTimeout(resolve, 45));
      }
      if (signal?.aborted) {
        await this.stop(taskId, { processId }).catch(() => {});
        throw fault('EXECUTION_CANCELLED', 'Background process cancelled during startup.');
      }
      if (!helperReady) {
        if (record.running) await this.stop(taskId, { processId }).catch(() => {});
        return { ok: false, code: 'PROCESS_START_FAILED', message: 'Windows sandbox startup did not reach readiness.',
          processId, running: false, exitCode: record.exitCode, stderr: record.stderr.slice(-4000) };
      }
    }

    // Windows reports helper setup failures. Preserve the POSIX API contract:
    // a command that launched and exited reports its exit code as a result.
    if (process.platform === 'win32' && !record.running && record.exitCode !== 0) {
      return {
        ok: false,
        code: 'PROCESS_START_FAILED',
        message: 'Background process exited during startup. Check the startup log.',
        processId,
        running: false,
        exitCode: record.exitCode,
        stdout: record.stdout.slice(-4000),
        stderr: record.stderr.slice(-4000),
      };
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
      if (process.platform === 'win32') {
        try { record.child.stdin?.end(); } catch {}
        await new Promise(resolve => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(t);
            record.child.off('exit', finish);
            resolve(undefined);
          };
          const t = setTimeout(() => {
            killProcessTree(record.pid, 'SIGKILL');
            try { record.child.kill('SIGKILL'); } catch {}
            finish();
          }, 1500);
          record.child.once('exit', finish);
        });
      } else {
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
