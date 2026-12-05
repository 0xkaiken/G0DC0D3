import { readFileSync } from 'node:fs';

let resolved = '0.3.7';
let resolvedCommit = '';
try {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  if (typeof pkg?.version === 'string' && pkg.version.trim()) {
    resolved = pkg.version.trim();
  }
  const pkgCommit = pkg?.buildCommit || pkg?.gitCommit;
  if (typeof pkgCommit === 'string' && /^[0-9a-f]{7,40}$/i.test(pkgCommit.trim())) {
    resolvedCommit = pkgCommit.trim().slice(0, 12).toLowerCase();
  }
} catch {}

function readGitHeadCommit() {
  const envCommit = String(process.env.G0DC0D3_COMMIT || process.env.GIT_COMMIT || '').trim();
  if (/^[0-9a-f]{7,40}$/i.test(envCommit)) return envCommit.slice(0, 12).toLowerCase();
  if (resolvedCommit) return resolvedCommit;
  try {
    const headRaw = readFileSync(new URL('../.git/HEAD', import.meta.url), 'utf8').trim();
    if (/^[0-9a-f]{7,40}$/i.test(headRaw)) return headRaw.slice(0, 12).toLowerCase();
    const refMatch = /^ref:\s*(.+)$/.exec(headRaw);
    if (refMatch) {
      const refName = refMatch[1].trim();
      try {
        const sha = readFileSync(new URL(`../.git/${refName}`, import.meta.url), 'utf8').trim();
        if (/^[0-9a-f]{7,40}$/i.test(sha)) return sha.slice(0, 12).toLowerCase();
      } catch {}
      try {
        const packed = readFileSync(new URL('../.git/packed-refs', import.meta.url), 'utf8');
        for (const line of packed.split(/\r?\n/)) {
          if (!line || line.startsWith('#') || line.startsWith('^')) continue;
          const [sha, ref] = line.trim().split(/\s+/);
          if (ref === refName && /^[0-9a-f]{7,40}$/i.test(sha)) return sha.slice(0, 12).toLowerCase();
        }
      } catch {}
    }
  } catch {}
  return 'unknown';
}

export const APP_VERSION = resolved;
export const APP_COMMIT = readGitHeadCommit();
export const APP_BUILD_INFO = Object.freeze({ version: APP_VERSION, commit: APP_COMMIT });
