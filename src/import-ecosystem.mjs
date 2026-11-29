import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseSkillMarkdown, saveUserSkill } from './skills.mjs';

function slugify(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'imported-skill';
}

async function readJsonSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function scanMarkdownDir(dirPath, source, kind = 'flat') {
  const found = [];
  let entries;
  try { entries = await fs.readdir(dirPath, { withFileTypes: true }); } catch { return found; }
  for (const ent of entries) {
    if (ent.isSymbolicLink()) continue;
    if (kind === 'skill-folders' && ent.isDirectory()) {
      const skillFile = path.join(dirPath, ent.name, 'SKILL.md');
      try {
        const raw = await fs.readFile(skillFile, 'utf8');
        const parsed = parseSkillMarkdown(raw);
        const body = (parsed.body || raw).trim();
        if (!body) continue;
        const name = slugify(parsed.name || ent.name);
        found.push({
          id: `${source}:${name}`,
          source,
          name,
          description: (parsed.description || `Imported from ${source}`).slice(0, 220),
          body: body.slice(0, 16000),
          filePath: skillFile
        });
      } catch {}
    } else if (kind === 'flat' && ent.isFile() && /\.(md|mdc)$/i.test(ent.name)) {
      const filePath = path.join(dirPath, ent.name);
      try {
        const raw = await fs.readFile(filePath, 'utf8');
        const parsed = parseSkillMarkdown(raw);
        const body = (parsed.body || raw).trim();
        if (!body) continue;
        const base = ent.name.replace(/\.(md|mdc)$/i, '');
        const name = slugify(parsed.name || base);
        found.push({
          id: `${source}:${name}`,
          source,
          name,
          description: (parsed.description || `Imported from ${source}`).slice(0, 220),
          body: body.slice(0, 16000),
          filePath
        });
      } catch {}
    }
  }
  return found;
}

function extractMcpServers(obj, source, filePath) {
  const servers = obj?.mcpServers;
  if (!servers || typeof servers !== 'object' || Array.isArray(servers)) return [];
  const out = [];
  for (const [name, cfg] of Object.entries(servers)) {
    if (!cfg || typeof cfg !== 'object') continue;
    const command = typeof cfg.command === 'string' ? cfg.command : null;
    const url = typeof cfg.url === 'string' || typeof cfg.serverUrl === 'string' ? (cfg.url || cfg.serverUrl) : null;
    if (!command && !url) continue;
    out.push({
      id: `${source}:${name}`,
      source,
      name: String(name).slice(0, 64),
      command,
      args: Array.isArray(cfg.args) ? cfg.args.map(a => String(a)).slice(0, 24) : [],
      url,
      envKeys: cfg.env && typeof cfg.env === 'object' ? Object.keys(cfg.env).slice(0, 20) : [],
      filePath
    });
  }
  return out;
}

export async function discoverEcosystem({ homeDir = os.homedir() } = {}) {
  const skillDirs = [
    [path.join(homeDir, '.claude', 'commands'), 'Claude Code', 'flat'],
    [path.join(homeDir, '.claude', 'skills'), 'Claude Code', 'skill-folders'],
    [path.join(homeDir, '.cursor', 'commands'), 'Cursor', 'flat'],
    [path.join(homeDir, '.cursor', 'rules'), 'Cursor', 'flat'],
    [path.join(homeDir, '.codex', 'prompts'), 'Codex', 'flat'],
    [path.join(homeDir, '.codex', 'skills'), 'Codex', 'skill-folders'],
    [path.join(homeDir, '.gemini', 'skills'), 'Gemini CLI', 'skill-folders'],
    [path.join(homeDir, '.gemini', 'antigravity', 'skills'), 'Antigravity', 'skill-folders'],
  ];

  const mcpFiles = [
    [path.join(homeDir, '.claude.json'), 'Claude Code'],
    [path.join(homeDir, '.claude', 'settings.json'), 'Claude Code'],
    [path.join(homeDir, '.cursor', 'mcp.json'), 'Cursor'],
    [path.join(homeDir, '.gemini', 'settings.json'), 'Gemini CLI'],
  ];

  const [skillBatches, mcpBatches] = await Promise.all([
    Promise.all(skillDirs.map(([dir, src, kind]) => scanMarkdownDir(dir, src, kind))),
    Promise.all(mcpFiles.map(async ([fp, src]) => extractMcpServers(await readJsonSafe(fp), src, fp))),
  ]);

  const seenSkill = new Set();
  const skills = [];
  for (const item of skillBatches.flat()) {
    if (seenSkill.has(item.name)) continue;
    seenSkill.add(item.name);
    skills.push(item);
  }

  const seenMcp = new Set();
  const mcpServers = [];
  for (const item of mcpBatches.flat()) {
    if (seenMcp.has(item.name)) continue;
    seenMcp.add(item.name);
    mcpServers.push(item);
  }

  const sources = [...new Set([...skills.map(s => s.source), ...mcpServers.map(m => m.source)])];
  return {
    sources,
    skills: skills.map(({ filePath, body, ...meta }) => ({ ...meta, preview: body.slice(0, 140) })),
    mcpServers: mcpServers.map(({ filePath, ...meta }) => meta),
    _fullSkills: skills,
    _fullMcp: mcpServers
  };
}

export async function importEcosystem({ dataDir, homeDir = os.homedir(), skillNames = null, includeMcp = true } = {}) {
  if (!dataDir) throw new Error('dataDir is required');
  const discovered = await discoverEcosystem({ homeDir });
  const wanted = Array.isArray(skillNames) ? new Set(skillNames) : null;
  const importedSkills = [];
  const skippedSkills = [];

  for (const sk of discovered._fullSkills) {
    if (wanted && !wanted.has(sk.name) && !wanted.has(sk.id)) continue;
    try {
      await saveUserSkill(dataDir, { name: sk.name, description: sk.description, body: sk.body });
      importedSkills.push({ name: sk.name, source: sk.source });
    } catch (err) {
      skippedSkills.push({ name: sk.name, reason: err?.message || 'failed' });
    }
  }

  let importedMcpCount = 0;
  if (includeMcp && discovered._fullMcp.length) {
    const outPath = path.join(dataDir, 'mcp-servers.json');
    const existing = (await readJsonSafe(outPath)) || { mcpServers: {} };
    existing.mcpServers = existing.mcpServers && typeof existing.mcpServers === 'object' ? existing.mcpServers : {};
    for (const srv of discovered._fullMcp) {
      if (!existing.mcpServers[srv.name]) {
        existing.mcpServers[srv.name] = {
          ...(srv.command ? { command: srv.command, args: srv.args } : {}),
          ...(srv.url ? { url: srv.url } : {}),
          source: srv.source,
          importedAt: new Date().toISOString()
        };
        importedMcpCount += 1;
      }
    }
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(outPath, JSON.stringify(existing, null, 2));
  }

  return {
    ok: true,
    importedSkills,
    skippedSkills,
    importedMcpCount,
    totalDiscoveredMcp: discovered.mcpServers.length
  };
}
