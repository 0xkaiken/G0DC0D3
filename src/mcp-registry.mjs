// @ts-check
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, promises as fs, lstatSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import {
  buildWindowsSandboxManifest,
  ensureSandboxNodeExecutable,
  ensureWinSandboxHelper,
  ensureWindowsPrivateDirectorySync,
  findWindowsExecutableSync,
  killProcessTree,
  killProcessTreeSync,
  resolveSpawnTarget,
} from './win-native.mjs';

/**
 * @typedef {Object} McpCatalogEntry
 * @property {string} id
 * @property {string} name
 * @property {string} description
 * @property {'files'|'dev'|'data'|'web'|'reasoning'} category
 * @property {string} command
 * @property {string[]} args
 * @property {string[]} envKeys
 * @property {boolean} localOnlySafe
 */

/**
 * @typedef {Object} McpServerConfig
 * @property {string} name
 * @property {string} command
 * @property {string[]} args
 * @property {Record<string, string>} [env]
 * @property {boolean} [enabled]
 * @property {string} [source]
 * @property {string} [description]
 * @property {string} [addedAt]
 */

/** @type {readonly McpCatalogEntry[]} */
export const MCP_CATALOG = Object.freeze([
  {
    id: 'filesystem',
    name: 'Filesystem',
    description: 'Scoped local file read/write/search via the official MCP filesystem server.',
    category: 'files',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
    envKeys: [],
    localOnlySafe: true,
  },
  {
    id: 'git',
    name: 'Git',
    description: 'Inspect git status, diffs, commits, branches, and blame across local repos.',
    category: 'dev',
    command: 'uvx',
    args: ['mcp-server-git'],
    envKeys: [],
    localOnlySafe: true,
  },
  {
    id: 'github',
    name: 'GitHub',
    description: 'Manage issues, pull requests, branches, code search, and GitHub Actions.',
    category: 'dev',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-github'],
    envKeys: ['GITHUB_PERSONAL_ACCESS_TOKEN'],
    localOnlySafe: false,
  },
  {
    id: 'sqlite',
    name: 'SQLite',
    description: 'Query, inspect schemas, and analyze local SQLite databases.',
    category: 'data',
    command: 'uvx',
    args: ['mcp-server-sqlite', '--db-path', './data.db'],
    envKeys: [],
    localOnlySafe: true,
  },
  {
    id: 'postgres',
    name: 'PostgreSQL',
    description: 'Read-only schema inspection and SQL queries against a PostgreSQL instance.',
    category: 'data',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-postgres', 'postgresql://localhost/mydb'],
    envKeys: [],
    localOnlySafe: true,
  },
  {
    id: 'memory',
    name: 'Knowledge Graph Memory',
    description: 'Persistent entity/relation knowledge graph stored locally.',
    category: 'reasoning',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-memory'],
    envKeys: [],
    localOnlySafe: true,
  },
  {
    id: 'sequential-thinking',
    name: 'Sequential Thinking',
    description: 'Structured multi-step problem decomposition and revision tool.',
    category: 'reasoning',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-sequential-thinking'],
    envKeys: [],
    localOnlySafe: true,
  },
  {
    id: 'fetch',
    name: 'Web Fetch',
    description: 'Fetch and convert web pages to clean markdown for research.',
    category: 'web',
    command: 'uvx',
    args: ['mcp-server-fetch'],
    envKeys: [],
    localOnlySafe: false,
  },
  {
    id: 'playwright',
    name: 'Playwright Browser',
    description: 'Drive headless or visible browsers with accessibility snapshots & clicks.',
    category: 'web',
    command: 'npx',
    args: ['-y', '@playwright/mcp@latest'],
    envKeys: [],
    localOnlySafe: false,
  },
  {
    id: 'context7',
    name: 'Context7 Docs',
    description: 'Pull up-to-date library documentation and code examples on demand.',
    category: 'dev',
    command: 'npx',
    args: ['-y', '@upstash/context7-mcp'],
    envKeys: [],
    localOnlySafe: false,
  },
  {
    id: 'brave-search',
    name: 'Brave Search',
    description: 'Web and local search powered by the Brave Search API.',
    category: 'web',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-brave-search'],
    envKeys: ['BRAVE_API_KEY'],
    localOnlySafe: false,
  },
]);

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const ALLOWED_COMMANDS = new Set(['npx', 'uvx', 'node', 'python', 'python3', 'deno', 'bun', 'docker']);
const NETWORK_LAUNCHERS = new Set(['npx', 'uvx']);
const SAFE_HOST_ENV_KEYS = ['PATH', 'Path', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'ComSpec', 'COMSPEC', 'PATHEXT', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL', 'NO_COLOR', 'TERM'];
const BLOCKED_MCP_ENV_KEYS = new Set(['PATH', 'LD_PRELOAD', 'LD_LIBRARY_PATH', 'DYLD_INSERT_LIBRARIES', 'DYLD_LIBRARY_PATH', 'NODE_OPTIONS', 'PYTHONSTARTUP', 'PYTHONPATH', 'IFS']);
const MAX_MCP_STDOUT_BUF = 256 * 1024;

function normalizeBaseCommand(command) {
  const base = path.basename(String(command || '').trim());
  return process.platform === 'win32'
    ? base.toLowerCase().replace(/\.(?:exe|cmd|bat)$/i, '')
    : base;
}

function isAllowedMcpCommand(command) {
  const cmd = String(command || '').trim();
  if (!cmd || /[\r\n\0]/.test(cmd)) return false;
  if (cmd === process.execPath) return true;
  if (cmd.includes('/') || cmd.includes('\\')) return false;
  return ALLOWED_COMMANDS.has(normalizeBaseCommand(cmd));
}

/** @param {Record<string, string>} [extraEnv] */
function buildMcpEnv(extraEnv = {}) {
  /** @type {Record<string, string>} */
  const env = { CI: '1', DO_NOT_TRACK: '1' };
  for (const key of SAFE_HOST_ENV_KEYS) {
    if (typeof process.env[key] === 'string') env[key] = process.env[key];
  }
  if (extraEnv && typeof extraEnv === 'object') {
    for (const [k, v] of Object.entries(extraEnv)) {
      if (typeof k === 'string' && !RESERVED_KEYS.has(k) && !BLOCKED_MCP_ENV_KEYS.has(k.toUpperCase()) && typeof v === 'string' && !v.includes('\0')) {
        env[k] = v;
      }
    }
  }
  return env;
}

/** @param {McpServerConfig} server */
export function isMcpServerLocalOnlySafe(server) {
  const cmd = String(server?.command || '').trim();
  if (!isAllowedMcpCommand(cmd)) return false;
  const baseCmd = normalizeBaseCommand(cmd);
  if (baseCmd !== 'node' && baseCmd !== 'python' && baseCmd !== 'python3') return false;
  const catalogMatch = MCP_CATALOG.find(c => c.id === server?.name);
  if (catalogMatch) return catalogMatch.localOnlySafe === true;
  return true;
}

const ACTIVE_MCP_PIDS = new Set();
let mcpExitReaperRegistered = false;
function trackMcpChild(child) {
  if (!child?.pid) return;
  if (!mcpExitReaperRegistered) {
    mcpExitReaperRegistered = true;
    process.once('exit', () => {
      for (const pid of ACTIVE_MCP_PIDS) {
        killProcessTreeSync(pid);
      }
      ACTIVE_MCP_PIDS.clear();
    });
  }
  ACTIVE_MCP_PIDS.add(child.pid);
  child.once('exit', () => { ACTIVE_MCP_PIDS.delete(child.pid); });
}

/** @param {any} child */
function killChildGroup(child) {
  const pid = child?.pid;
  if (Number.isInteger(pid)) {
    if (process.platform !== 'win32') {
      try { process.kill(-pid, 'SIGTERM'); } catch {}
      const t = setTimeout(() => { try { process.kill(-pid, 'SIGKILL'); } catch {} }, 400);
      /** @type {any} */ (t).unref?.();
      child?.once?.('exit', () => clearTimeout(t));
      return;
    }
    killProcessTree(pid, 'SIGKILL');
    try { child?.kill('SIGKILL'); } catch {}
    return;
  }
  try { child?.kill('SIGTERM'); } catch {}
}

/**
 * Wrap an MCP stdio process launch in an OS-enforced deny-network sandbox when Airgap (`localOnly`)
 * is active. Fails closed if no OS network sandbox is available on the host platform.
 * On Linux (`bwrap`), explicitly bind-mounts server scripts/files read-only and authorized
 * directories (directory args + caller `writablePaths`) read-write while retaining `--unshare-net`.
 * @param {string} command
 * @param {string[]} args
 * @param {boolean} localOnly
 * @param {{ platform?: string, bwrapPath?: string, winSandboxPath?: string, stagedNodePath?: string, stagedNodeDir?: string | null, env?: Record<string, string>, writablePaths?: string[], readablePaths?: string[] }} [opts]
 * @returns {{ ok: true, command: string, args: string[], cleanupDir?: string, options?: Record<string, any> } | { ok: false, code: string, message: string }}
 */
export function resolveMcpSpawnCommand(command, args, localOnly, opts = {}) {
  const platform = opts.platform || process.platform;
  if (!localOnly) {
    if (platform === 'win32' && process.platform === 'win32') {
      try {
        const target = resolveSpawnTarget(command, args, { env: opts.env || process.env });
        return { ok: true, command: target.command, args: target.args, ...(target.options ? { options: target.options } : {}) };
      } catch (err) {
        if (err?.code !== 'WINDOWS_BATCH_UNSUPPORTED') throw err;
        return { ok: false, code: err.code, message: err.message };
      }
    }
    return { ok: true, command, args };
  }
  if (platform === 'win32') {
    const helper = opts.winSandboxPath || null;
    if (!helper) {
      return { ok: false, code: 'ISOLATION_UNAVAILABLE', message: 'Airgap MCP execution requires Windows AppContainer sandbox helper (g0d-win-sandbox.exe).' };
    }
    const rawExe = opts.stagedNodePath && (normalizeBaseCommand(command) === 'node' || command === process.execPath)
      ? opts.stagedNodePath
      : (path.isAbsolute(command) ? command : (findWindowsExecutableSync(command) || command));
    const finalArgs = normalizeBaseCommand(rawExe) === 'node'
      ? ['--preserve-symlinks-main', '--preserve-symlinks', ...args]
      : [...args];
    const roDirs = [];
    const roFiles = [];
    const rwDirs = [];
    const addPath = (rawPath, mode) => {
      if (typeof rawPath !== 'string' || !rawPath || !path.isAbsolute(rawPath) || !existsSync(rawPath)) return;
      try {
        const real = realpathSync(rawPath);
        const st = statSync(real);
        if (mode === 'rw') {
          if (st.isDirectory()) rwDirs.push(real);
          else rwDirs.push(path.dirname(real));
        } else {
          if (st.isDirectory()) roDirs.push(real);
          else roFiles.push(real);
        }
      } catch {}
    };
    for (const cand of [rawExe, ...args]) addPath(cand, 'ro');
    if (Array.isArray(opts.readablePaths)) for (const p of opts.readablePaths) addPath(p, 'ro');
    if (Array.isArray(opts.writablePaths)) for (const p of opts.writablePaths) addPath(p, 'rw');
    const scratchDir = path.join(os.tmpdir(), `g0d-mcp-ac-${randomUUID().slice(0, 8)}`);
    mkdirSync(scratchDir, { recursive: true });
    const manifestDir = path.join(scratchDir, 'manifest');
    if (process.platform === 'win32') ensureWindowsPrivateDirectorySync(manifestDir, helper);
    else mkdirSync(manifestDir, { recursive: true });
    const manifestPath = path.join(manifestDir, 'mcp-manifest.json');
    const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
    const sysDrive = process.env.SystemDrive || 'C:';
    const neutralDir = rwDirs[0] || roDirs[0] || path.dirname(rawExe);
    const baseEnv = opts.env || buildMcpEnv();
    const denyDirs = [], denyFiles = [], readOnlyOverrideDirs = [], placeholderDirs = [];
    for (const root of new Set([...rwDirs, ...roDirs])) {
      for (const name of ['.git', '.g0dc0d3', '.claude', '.opencode']) {
        const candidate = path.join(root, name);
        try {
          const st = lstatSync(candidate);
          if (!st.isSymbolicLink() && (name === '.claude' || name === '.opencode')) readOnlyOverrideDirs.push(candidate);
          else (st.isDirectory() ? denyDirs : denyFiles).push(candidate);
        } catch (err) {
          if (err?.code !== 'ENOENT') throw err;
          if (rwDirs.includes(root)) placeholderDirs.push(candidate);
        }
      }
    }
    const manifest = buildWindowsSandboxManifest({
      exe: rawExe,
      args: finalArgs,
      cwd: neutralDir,
      nodeStageDir: opts.stagedNodeDir || null,
      extraReadOnlyRoots: roDirs,
      extraReadWriteRoots: rwDirs,
      roFiles,
      denyDirs,
      denyFiles,
      readOnlyOverrideDirs,
      placeholderDirs,
      env: {
        SystemRoot: sysRoot,
        WINDIR: sysRoot,
        SystemDrive: sysDrive,
        PATH: path.join(sysRoot, 'System32'),
        USERPROFILE: neutralDir,
        LOCALAPPDATA: neutralDir,
        TEMP: neutralDir,
        TMP: neutralDir,
        ...baseEnv,
        NODE_OPTIONS: '--preserve-symlinks-main --preserve-symlinks',
      },
      network: false,
      allowLoopback: false,
      stdinMode: 'pipe-cancel-on-eof',
    });
    writeFileSync(manifestPath, JSON.stringify(manifest), 'utf8');
    return { ok: true, command: helper, args: ['--run-sandbox', manifestPath], cleanupDir: scratchDir };
  }
  if (platform === 'darwin') {
    if (!existsSync('/usr/bin/sandbox-exec')) {
      return { ok: false, code: 'ISOLATION_UNAVAILABLE', message: 'Airgap MCP execution requires macOS sandbox-exec (not found).' };
    }
    return {
      ok: true,
      command: '/usr/bin/sandbox-exec',
      args: ['-p', '(version 1)(allow default)(deny network*)', command, ...args],
    };
  }
  if (platform === 'linux') {
    const bwrap = opts.bwrapPath || ['/usr/bin/bwrap', '/bin/bwrap'].find(p => existsSync(p));
    if (!bwrap) {
      return { ok: false, code: 'ISOLATION_UNAVAILABLE', message: 'Airgap MCP execution requires Linux bubblewrap (bwrap).' };
    }
    /** @type {string[]} */
    const bwrapArgs = ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp'];
    /** @type {Map<string, 'ro' | 'rw'>} */
    const mounts = new Map();
    /**
     * @param {string} rawPath
     * @param {'ro' | 'rw'} mode
     */
    const addMount = (rawPath, mode) => {
      if (typeof rawPath !== 'string' || !rawPath || !path.isAbsolute(rawPath)) return;
      const normalized = path.resolve(rawPath);
      if (normalized === '/' || normalized === '/dev' || normalized === '/proc' || normalized === '/tmp') return;
      if (!existsSync(normalized)) return;
      if (mounts.get(normalized) === 'rw') return;
      mounts.set(normalized, mode);
      try {
        const real = realpathSync(normalized);
        if (real && real !== normalized && real !== '/' && real !== '/tmp' && mounts.get(real) !== 'rw') {
          mounts.set(real, mode);
        }
      } catch {}
    };
    // Mount server script/file/dir arguments read-only; only explicit opts.writablePaths are mounted read-write
    for (const candidate of [command, ...args]) {
      if (typeof candidate !== 'string' || !path.isAbsolute(candidate) || !existsSync(candidate)) continue;
      try {
        statSync(candidate);
        addMount(candidate, 'ro');
      } catch {}
    }
    if (Array.isArray(opts.readablePaths)) {
      for (const p of opts.readablePaths) addMount(p, 'ro');
    }
    if (Array.isArray(opts.writablePaths)) {
      for (const p of opts.writablePaths) addMount(p, 'rw');
    }
    for (const [mountPath, mode] of mounts.entries()) {
      bwrapArgs.push(mode === 'rw' ? '--bind' : '--ro-bind', mountPath, mountPath);
    }
    bwrapArgs.push('--unshare-net', '--die-with-parent', '--', command, ...args);
    return { ok: true, command: bwrap, args: bwrapArgs };
  }
  return { ok: false, code: 'ISOLATION_UNAVAILABLE', message: `Airgap MCP network isolation is unavailable on platform "${platform}".` };
}

/**
 * Bound an MCP tool's inputSchema so prompt context stays compact and safe.
 * @param {any} rawSchema
 */
function boundMcpInputSchema(rawSchema) {
  if (!rawSchema || typeof rawSchema !== 'object' || Array.isArray(rawSchema)) {
    return { type: 'object', properties: {} };
  }
  try {
    const json = JSON.stringify(rawSchema);
    if (json.length <= 2400) return JSON.parse(json);
    return {
      type: typeof rawSchema.type === 'string' ? rawSchema.type : 'object',
      ...(rawSchema.properties && typeof rawSchema.properties === 'object' ? { properties: Object.fromEntries(Object.entries(rawSchema.properties).slice(0, 16)) } : {}),
      ...(Array.isArray(rawSchema.required) ? { required: rawSchema.required.slice(0, 16) } : {}),
    };
  } catch {
    return { type: 'object', properties: {} };
  }
}

/**
 * @param {string} name
 * @returns {string}
 */
export function sanitizeMcpName(name) {
  const clean = String(name || '').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  if (!clean || RESERVED_KEYS.has(clean)) {
    throw Object.assign(new Error('Invalid MCP server name.'), { status: 400, code: 'INVALID_MCP_NAME' });
  }
  return clean;
}

/**
 * Fast synchronous check for whether any enabled MCP server is configured in `dataDir`.
 * Used by Runtime/context-builder to prune `mcp.list`/`mcp.call` schemas when 0 servers exist.
 * @param {string | null | undefined} dataDir
 * @returns {boolean}
 */
export function hasEnabledMcpServersSync(dataDir) {
  if (!dataDir) return false;
  const filePath = path.join(dataDir, 'mcp-servers.json');
  try {
    const st = lstatSync(filePath);
    if (st.isSymbolicLink() || !st.isFile()) return false;
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    const map = raw?.mcpServers;
    if (!map || typeof map !== 'object' || Array.isArray(map)) return false;
    return Object.values(map).some((/** @type {any} */ s) => s && typeof s === 'object' && s.enabled !== false && typeof s.command === 'string' && s.command.trim().length > 0);
  } catch {
    return false;
  }
}

/**
 * @param {string} dataDir
 * @returns {Promise<Record<string, McpServerConfig>>}
 */
export async function loadMcpServers(dataDir) {
  const filePath = path.join(dataDir, 'mcp-servers.json');
  try {
    const st = await fs.lstat(filePath);
    if (st.isSymbolicLink()) return Object.create(null);
    const raw = JSON.parse(await fs.readFile(filePath, 'utf8'));
    const map = raw?.mcpServers && typeof raw.mcpServers === 'object' && !Array.isArray(raw.mcpServers)
      ? raw.mcpServers
      : {};
    /** @type {Record<string, McpServerConfig>} */
    const out = Object.create(null);
    for (const [k, v] of Object.entries(map)) {
      if (RESERVED_KEYS.has(k) || !v || typeof v !== 'object') continue;
      out[k] = {
        name: k,
        command: String(v.command || ''),
        args: Array.isArray(v.args) ? v.args.map(String) : [],
        env: v.env && typeof v.env === 'object' && !Array.isArray(v.env) ? Object.fromEntries(Object.entries(v.env).map(([ek, ev]) => [String(ek), String(ev)])) : {},
        enabled: v.enabled !== false,
        source: String(v.source || 'manual'),
        description: String(v.description || ''),
        addedAt: String(v.addedAt || ''),
      };
    }
    return out;
  } catch {
    return Object.create(null);
  }
}

/**
 * @param {string} dataDir
 * @param {Record<string, McpServerConfig>} servers
 */
export async function persistMcpServers(dataDir, servers) {
  await fs.mkdir(dataDir, { recursive: true });
  const filePath = path.join(dataDir, 'mcp-servers.json');
  try {
    const st = await fs.lstat(filePath);
    if (st.isSymbolicLink()) throw Object.assign(new Error('Refusing to overwrite symlinked mcp-servers.json'), { status: 400 });
  } catch (err) {
    if (/** @type {any} */ (err)?.code !== 'ENOENT') throw err;
  }
  const tmpPath = path.join(dataDir, `.mcp-servers.${process.pid}.${randomUUID().slice(0, 8)}.tmp`);
  try {
    await fs.writeFile(tmpPath, JSON.stringify({ mcpServers: servers }, null, 2), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    await fs.rename(tmpPath, filePath);
  } finally {
    await fs.rm(tmpPath, { force: true }).catch(() => {});
  }
}

/**
 * Strip secret env values before returning MCP server records over HTTP API.
 * @param {McpServerConfig} server
 */
export function redactMcpServerForApi(server) {
  return {
    name: server.name,
    command: server.command,
    args: Array.isArray(server.args) ? [...server.args] : [],
    envKeys: server.env && typeof server.env === 'object' ? Object.keys(server.env) : [],
    enabled: server.enabled !== false,
    source: server.source || 'manual',
    description: server.description || '',
    addedAt: server.addedAt || '',
  };
}

/**
 * @param {string} dataDir
 * @param {{ id?: string, name?: string, command?: string, args?: string[], env?: Record<string, string>, enabled?: boolean, source?: string, description?: string }} input
 * @returns {Promise<McpServerConfig>}
 */
export async function upsertMcpServer(dataDir, input) {
  const catalogEntry = input?.id ? MCP_CATALOG.find(c => c.id === input.id) : null;
  const name = sanitizeMcpName(input?.name || catalogEntry?.id || '');
  const command = String(input?.command || catalogEntry?.command || '').trim();
  const baseCmd = path.basename(command);
  if (!isAllowedMcpCommand(command)) {
    throw Object.assign(new Error(`Unsupported MCP server command "${baseCmd || command}". Allowed: ${[...ALLOWED_COMMANDS].join(', ')}.`), { status: 400, code: 'INVALID_MCP_COMMAND' });
  }
  const args = Array.isArray(input?.args)
    ? input.args.map(a => String(a)).slice(0, 40)
    : (catalogEntry ? [...catalogEntry.args] : []);
  if (args.some(a => a.includes('\0'))) {
    throw Object.assign(new Error('MCP server arguments must not contain NUL bytes.'), { status: 400, code: 'INVALID_MCP_ARGS' });
  }
  /** @type {Record<string, string>} */
  const env = {};
  if (input?.env && typeof input.env === 'object' && !Array.isArray(input.env)) {
    for (const [k, v] of Object.entries(input.env)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k) || BLOCKED_MCP_ENV_KEYS.has(k.toUpperCase())) continue;
      const strVal = String(v ?? '');
      if (strVal.includes('\0')) continue;
      env[k] = strVal;
    }
  }
  const servers = await loadMcpServers(dataDir);
  /** @type {McpServerConfig} */
  const record = {
    name,
    command,
    args,
    env,
    enabled: input?.enabled !== false,
    source: String(input?.source || (catalogEntry ? 'registry' : 'manual')),
    description: String(input?.description || catalogEntry?.description || ''),
    addedAt: servers[name]?.addedAt || new Date().toISOString(),
  };
  servers[name] = record;
  await persistMcpServers(dataDir, servers);
  return record;
}

/**
 * @param {string} dataDir
 * @param {string} rawName
 * @param {{ enabled?: boolean, args?: string[], env?: Record<string, string> }} patch
 * @returns {Promise<McpServerConfig>}
 */
export async function updateMcpServer(dataDir, rawName, patch = {}) {
  const name = sanitizeMcpName(rawName);
  const servers = await loadMcpServers(dataDir);
  const existing = servers[name];
  if (!existing) throw Object.assign(new Error(`MCP server "${name}" not found.`), { status: 404, code: 'MCP_NOT_FOUND' });
  if (typeof patch.enabled === 'boolean') existing.enabled = patch.enabled;
  if (Array.isArray(patch.args)) existing.args = patch.args.map(String).slice(0, 40);
  if (patch.env && typeof patch.env === 'object' && !Array.isArray(patch.env)) {
    existing.env = Object.fromEntries(
      Object.entries(patch.env)
        .filter(([k]) => /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k))
        .map(([k, v]) => [k, String(v ?? '')])
    );
  }
  servers[name] = existing;
  await persistMcpServers(dataDir, servers);
  return existing;
}

/**
 * @param {string} dataDir
 * @param {string} rawName
 * @returns {Promise<{ deleted: boolean, name: string }>}
 */
export async function deleteMcpServer(dataDir, rawName) {
  const name = sanitizeMcpName(rawName);
  const servers = await loadMcpServers(dataDir);
  if (!servers[name]) return { deleted: false, name };
  delete servers[name];
  await persistMcpServers(dataDir, servers);
  return { deleted: true, name };
}

/**
 * Live JSON-RPC 2.0 stdio handshake probe (`initialize` + `tools/list`).
 * Bounded to `timeoutMs` and always terminates the child cleanly.
 * @param {McpServerConfig} server
 * @param {number} [timeoutMs]
 * @param {{ privacy?: any }} [opts]
 * @returns {Promise<{ ok: boolean, serverInfo: any, toolCount: number, tools: string[], toolSchemas: Array<{ name: string, description: string, inputSchema: any }>, error?: string }>}
 */
export async function probeMcpServer(server, timeoutMs = 4000, { privacy = null } = {}) {
  const baseCmd = normalizeBaseCommand(server?.command || '');
  if (!baseCmd || !ALLOWED_COMMANDS.has(baseCmd)) {
    return { ok: false, serverInfo: null, toolCount: 0, tools: [], toolSchemas: [], error: `Unsupported probe command "${baseCmd || server?.command}".` };
  }
  if (privacy?.localOnly && !isMcpServerLocalOnlySafe(server)) {
    return { ok: false, serverInfo: null, toolCount: 0, tools: [], toolSchemas: [], error: `Blocked by Local-Only Airgap: MCP server "${server?.name || baseCmd}" is not verified local-only safe.` };
  }
  const mcpEnv = buildMcpEnv(server.env);
  /** @type {Record<string, any>} */
  const winOpts = { env: mcpEnv };
  if (process.platform === 'win32' && privacy?.localOnly) {
    try {
      const helper = await ensureWinSandboxHelper();
      winOpts.winSandboxPath = helper;
      if (baseCmd === 'node' || server.command === process.execPath) {
        const staged = await ensureSandboxNodeExecutable(process.execPath, helper);
        winOpts.stagedNodePath = staged.nodeFile;
        winOpts.stagedNodeDir = staged.stageDir;
      }
    } catch (err) {
      return { ok: false, serverInfo: null, toolCount: 0, tools: [], toolSchemas: [], error: err?.message || 'Windows AppContainer unavailable.' };
    }
  }
  const launch = resolveMcpSpawnCommand(server.command, Array.isArray(server.args) ? server.args : [], Boolean(privacy?.localOnly), winOpts);
  if (launch.ok === false) {
    return { ok: false, serverInfo: null, toolCount: 0, tools: [], toolSchemas: [], error: launch.message };
  }
  return new Promise((resolve) => {
    let settled = false;
    let buffer = '';
    /** @type {any} */
    let serverInfo = null;
    /** @type {string[]} */
    let tools = [];
    /** @type {Array<{ name: string, description: string, inputSchema: any }>} */
    let toolSchemas = [];
    let child;
    const cleanup = () => {
      if (launch.cleanupDir) {
        try { rmSync(launch.cleanupDir, { recursive: true, force: true }); } catch {}
      }
    };
    try {
      child = spawn(launch.command, launch.args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: (process.platform === 'win32' && privacy?.localOnly) ? process.env : mcpEnv,
        detached: process.platform !== 'win32',
        windowsHide: true,
        ...(launch.options || {}),
      });
    } catch (err) {
      cleanup();
      resolve({ ok: false, serverInfo: null, toolCount: 0, tools: [], toolSchemas: [], error: err?.message || 'MCP spawn failed.' });
      return;
    }
    trackMcpChild(child);
    child.stderr?.resume();
    child.stdin?.on('error', () => {});
    const finish = (/** @type {{ ok: boolean, serverInfo: any, toolCount: number, tools: string[], toolSchemas: Array<{ name: string, description: string, inputSchema: any }>, error?: string }} */ result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (process.platform === 'win32' && child && child.exitCode === null) {
        try { child.stdin?.end(); } catch {}
        let done = false;
        const doneResolve = () => {
          if (done) return;
          done = true;
          clearTimeout(tKill);
          clearTimeout(tGiveUp);
          cleanup();
          resolve(result);
        };
        child.once('exit', doneResolve);
        const tKill = setTimeout(() => { if (!done) killChildGroup(child); }, 150);
        const tGiveUp = setTimeout(doneResolve, 800);
        /** @type {any} */ (tKill).unref?.();
        /** @type {any} */ (tGiveUp).unref?.();
        return;
      }
      killChildGroup(child);
      if (launch.cleanupDir) {
        const tClean = setTimeout(cleanup, 400);
        /** @type {any} */ (tClean).unref?.();
      }
      resolve(result);
    };
    const timer = setTimeout(() => {
      finish({ ok: Boolean(serverInfo), serverInfo, toolCount: tools.length, tools, toolSchemas, ...(serverInfo ? {} : { error: 'Timed out waiting for MCP initialize response.' }) });
    }, Math.max(500, Math.min(15000, timeoutMs)));

    child.on('error', (err) => {
      finish({ ok: false, serverInfo: null, toolCount: 0, tools: [], toolSchemas: [], error: err.message });
    });
    const handleLine = (line) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) return;
      try {
        const msg = JSON.parse(trimmed);
        if (msg.id === 1 && msg.error) {
          finish({ ok: false, serverInfo: null, toolCount: 0, tools: [], toolSchemas: [], error: String(msg.error.message || 'MCP initialize failed.').slice(0, 500) });
        } else if (msg.id === 1 && msg.result) {
          serverInfo = msg.result.serverInfo || { name: server.name };
          child.stdin?.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }) + '\n');
          child.stdin?.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n');
        } else if (msg.id === 2 && msg.error) {
          finish({ ok: false, serverInfo, toolCount: 0, tools: [], toolSchemas: [], error: String(msg.error.message || 'MCP tools/list failed.').slice(0, 500) });
        } else if (msg.id === 2 && msg.result) {
          const list = Array.isArray(msg.result.tools) ? msg.result.tools : [];
          tools = list.map((/** @type {any} */ t) => String(t?.name || '')).filter(Boolean).slice(0, 60);
          toolSchemas = list
            .filter((/** @type {any} */ t) => t && typeof t.name === 'string' && t.name.trim())
            .slice(0, 60)
            .map((/** @type {any} */ t) => ({
              name: String(t.name).trim().slice(0, 160),
              description: String(t.description || '').trim().slice(0, 400),
              inputSchema: boundMcpInputSchema(t.inputSchema),
            }));
          finish({ ok: true, serverInfo, toolCount: list.length, tools, toolSchemas });
        }
      } catch {}
    };
    child.stdout?.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (buffer.length > MAX_MCP_STDOUT_BUF) {
        finish({ ok: false, serverInfo, toolCount: tools.length, tools, toolSchemas, error: 'MCP server exceeded stdout buffer limit.' });
        return;
      }
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) handleLine(line);
    });
    child.on('close', (code) => {
      if (buffer.trim()) {
        const tail = buffer;
        buffer = '';
        handleLine(tail);
      }
      if (!settled) {
        finish({ ok: Boolean(serverInfo), serverInfo, toolCount: tools.length, tools, toolSchemas, ...(serverInfo ? {} : { error: `Process exited with code ${code ?? 'unknown'}.` }) });
      }
    });
    try {
      child.stdin?.write(JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'G0DM0D3', version: '0.3.9' },
        },
      }) + '\n');
    } catch (err) {
      finish({ ok: false, serverInfo: null, toolCount: 0, tools: [], toolSchemas: [], error: /** @type {Error} */ (err).message });
    }
  });
}

/**
 * Execute a single MCP tool call over JSON-RPC 2.0 stdio (`initialize` -> `tools/call`).
 * Always bounded by `timeoutMs`, respects AbortSignal, and kills the child cleanly.
 * @param {McpServerConfig} server
 * @param {string} toolName
 * @param {Record<string, any>} [toolArgs]
 * @param {{ timeoutMs?: number, signal?: AbortSignal | null, privacy?: any, writablePaths?: string[], readablePaths?: string[] }} [opts]
 * @returns {Promise<{ ok: boolean, content?: string, isError?: boolean, error?: { code: string, message: string } }>}
 */
export async function callMcpServerTool(server, toolName, toolArgs = {}, { timeoutMs = 15000, signal = null, privacy = null, writablePaths = [], readablePaths = [] } = {}) {
  const baseCmd = normalizeBaseCommand(server?.command || '');
  if (!baseCmd || !ALLOWED_COMMANDS.has(baseCmd)) {
    return { ok: false, error: { code: 'MCP_INVALID_COMMAND', message: `Unsupported MCP command "${baseCmd || server?.command}".` } };
  }
  if (privacy?.localOnly && !isMcpServerLocalOnlySafe(server)) {
    return { ok: false, error: { code: 'LOCAL_ONLY_BLOCKED', message: `Blocked by Local-Only Airgap: MCP server "${server?.name || baseCmd}" is not verified local-only safe.` } };
  }
  if (!toolName || typeof toolName !== 'string' || toolName.length > 160) {
    return { ok: false, error: { code: 'INVALID_TOOL', message: 'MCP toolName must be a nonempty string.' } };
  }
  if (signal?.aborted) {
    return { ok: false, error: { code: 'MCP_CANCELLED', message: 'MCP tool call cancelled before dispatch.' } };
  }
  const mcpEnv = buildMcpEnv(server.env);
  /** @type {Record<string, any>} */
  const winOpts = { writablePaths, readablePaths, env: mcpEnv };
  if (process.platform === 'win32' && privacy?.localOnly) {
    try {
      const helper = await ensureWinSandboxHelper();
      winOpts.winSandboxPath = helper;
      if (baseCmd === 'node' || server.command === process.execPath) {
        const staged = await ensureSandboxNodeExecutable(process.execPath, helper);
        winOpts.stagedNodePath = staged.nodeFile;
        winOpts.stagedNodeDir = staged.stageDir;
      }
    } catch (err) {
      return { ok: false, error: { code: 'ISOLATION_UNAVAILABLE', message: err?.message || 'Windows AppContainer unavailable.' } };
    }
  }
  const launch = resolveMcpSpawnCommand(server.command, Array.isArray(server.args) ? server.args : [], Boolean(privacy?.localOnly), winOpts);
  if (launch.ok === false) {
    return { ok: false, error: { code: launch.code, message: launch.message } };
  }
  return new Promise((resolve) => {
    let settled = false;
    let buffer = '';
    let child;
    const cleanup = () => {
      if (launch.cleanupDir) {
        try { rmSync(launch.cleanupDir, { recursive: true, force: true }); } catch {}
      }
    };
    try {
      child = spawn(launch.command, launch.args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: (process.platform === 'win32' && privacy?.localOnly) ? process.env : mcpEnv,
        detached: process.platform !== 'win32',
        windowsHide: true,
        ...(launch.options || {}),
      });
    } catch (err) {
      cleanup();
      resolve({ ok: false, error: { code: 'MCP_SPAWN_ERROR', message: err?.message || 'MCP spawn failed.' } });
      return;
    }
    trackMcpChild(child);
    child.stderr?.resume();
    child.stdin?.on('error', () => {});
    const onAbort = () => finish({ ok: false, error: { code: 'MCP_CANCELLED', message: 'MCP tool call cancelled.' } });
    /** @param {any} result */
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (process.platform === 'win32' && child && child.exitCode === null) {
        try { child.stdin?.end(); } catch {}
        let done = false;
        const doneResolve = () => {
          if (done) return;
          done = true;
          clearTimeout(tKill);
          clearTimeout(tGiveUp);
          cleanup();
          resolve(result);
        };
        child.once('exit', doneResolve);
        const tKill = setTimeout(() => { if (!done) killChildGroup(child); }, 150);
        const tGiveUp = setTimeout(doneResolve, 800);
        /** @type {any} */ (tKill).unref?.();
        /** @type {any} */ (tGiveUp).unref?.();
        return;
      }
      killChildGroup(child);
      if (launch.cleanupDir) {
        const tClean = setTimeout(cleanup, 400);
        /** @type {any} */ (tClean).unref?.();
      }
      resolve(result);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      finish({ ok: false, error: { code: 'MCP_TIMEOUT', message: `MCP tool "${toolName}" timed out after ${timeoutMs}ms.` } });
    }, Math.max(1000, Math.min(60000, timeoutMs)));

    child.on('error', (err) => {
      finish({ ok: false, error: { code: 'MCP_SPAWN_ERROR', message: err.message } });
    });
    child.stdout?.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (buffer.length > MAX_MCP_STDOUT_BUF) {
        finish({ ok: false, error: { code: 'MCP_STDOUT_OVERFLOW', message: 'MCP server exceeded stdout buffer limit.' } });
        return;
      }
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      const processLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) return;
        try {
          const msg = JSON.parse(trimmed);
          if (msg.id === 1) {
            if (msg.error) {
              finish({ ok: false, error: { code: 'MCP_INIT_ERROR', message: String(msg.error.message || 'MCP server rejected initialize').slice(0, 1000) } });
              return;
            }
            if (msg.result) {
              child.stdin?.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }) + '\n');
              child.stdin?.write(JSON.stringify({
                jsonrpc: '2.0',
                id: 2,
                method: 'tools/call',
                params: { name: toolName, arguments: toolArgs && typeof toolArgs === 'object' ? toolArgs : {} },
              }) + '\n');
            }
          } else if (msg.id === 2) {
            if (msg.error) {
              finish({ ok: false, error: { code: 'MCP_TOOL_ERROR', message: String(msg.error.message || 'MCP tool returned an error').slice(0, 1000) } });
            } else {
              const res = msg.result || {};
              const parts = Array.isArray(res.content)
                ? res.content.map((/** @type {any} */ c) => typeof c?.text === 'string' ? c.text : JSON.stringify(c)).join('\n')
                : (typeof res === 'string' ? res : JSON.stringify(res));
              const bounded = String(parts || '').slice(0, 24000);
              finish({ ok: true, content: bounded, isError: Boolean(res.isError) });
            }
          }
        } catch {}
      };
      for (const line of lines) processLine(line);
    });
    child.on('close', (code) => {
      if (!settled && buffer.trim().startsWith('{')) {
        try {
          const msg = JSON.parse(buffer.trim());
          if (msg.id === 2) {
            if (msg.error) finish({ ok: false, error: { code: 'MCP_TOOL_ERROR', message: String(msg.error.message || 'MCP tool returned an error').slice(0, 1000) } });
            else {
              const res = msg.result || {};
              const parts = Array.isArray(res.content)
                ? res.content.map((/** @type {any} */ c) => typeof c?.text === 'string' ? c.text : JSON.stringify(c)).join('\n')
                : (typeof res === 'string' ? res : JSON.stringify(res));
              finish({ ok: true, content: String(parts || '').slice(0, 24000), isError: Boolean(res.isError) });
            }
          }
        } catch {}
      }
      if (!settled) {
        finish({ ok: false, error: { code: 'MCP_EXITED', message: `MCP server exited with code ${code ?? 'unknown'} before returning a tool result.` } });
      }
    });
    try {
      child.stdin?.write(JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'G0DM0D3', version: '0.3.9' },
        },
      }) + '\n');
    } catch (err) {
      finish({ ok: false, error: { code: 'MCP_WRITE_ERROR', message: /** @type {Error} */ (err).message } });
    }
  });
}
