#!/usr/bin/env node
/**
 * `g0d` — Zero-dependency interactive ANSI TUI & one-shot CLI for G0DM0D3.
 *
 * Usage:
 *   g0d                         Launch interactive ANSI TUI in current repo
 *   g0d "fix failing tests"     One-shot streaming run in current repo
 *   g0d chat --plan             Interactive TUI in read-only Plan Mode
 *   g0d run|list|inspect|cron|bench|help|--version
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SUBCOMMANDS = new Set([
  'chat', 'tui', 'run', 'fixtures', 'list', 'inspect', 'resume',
  'verify', 'cron', 'bench', 'help', '--help', '-h', '--version', '-v', 'version'
]);

const args = process.argv.slice(2);
const first = args[0];

function detectGitRoot(dir) {
  let cur = path.resolve(dir);
  for (let i = 0; i < 12; i++) {
    if (fs.existsSync(path.join(cur, '.git'))) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

const hasExplicitSource = args.some(a => a === '--source' || a.startsWith('--source=') || a === '--fixture' || a.startsWith('--fixture=') || a === '--no-source');

if (!first || first.startsWith('-')) {
  if (first !== '--help' && first !== '-h' && first !== '--version' && first !== '-v') {
    const injected = ['tui', ...args];
    if (!hasExplicitSource) {
      const repoRoot = detectGitRoot(process.cwd());
      if (repoRoot) injected.push('--source', repoRoot);
    }
    process.argv = [process.argv[0], process.argv[1], ...injected];
  }
} else if (!SUBCOMMANDS.has(first)) {
  // One-shot prompt: `g0d "fix the failing tests"`
  const flags = [];
  const promptParts = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      flags.push(args[i]);
      if (!args[i].includes('=') && args[i + 1] && !args[i + 1].startsWith('--') && !['--plan', '--no-source', '--godmode-off'].includes(args[i])) {
        flags.push(args[++i]);
      }
    } else {
      promptParts.push(args[i]);
    }
  }
  const injected = ['tui', '--prompt', promptParts.join(' '), ...flags];
  if (!hasExplicitSource) {
    const repoRoot = detectGitRoot(process.cwd());
    if (repoRoot) injected.push('--source', repoRoot);
  }
  process.argv = [process.argv[0], process.argv[1], ...injected];
}

const cliPath = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
await import(cliPath);
