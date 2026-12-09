import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

export function validateReleasePolicy({ tag, prerelease = false, allowUnsignedMac = false }) {
  if (!/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(tag || '')) throw new Error('Invalid release tag');
  if (tag.includes('-') && !prerelease) throw new Error('A prerelease tag must be explicitly marked as a prerelease; it cannot enter the stable channel.');
  return { tag, prerelease, allowUnsignedMac };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tag = process.env.RAW_INPUT_TAG || (process.env.REF_TYPE === 'tag' ? process.env.RAW_REF : '') || `v${JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version}`;
  const policy = validateReleasePolicy({ tag, prerelease: process.env.PRERELEASE === 'true', allowUnsignedMac: process.env.ALLOW_UNSIGNED === 'true' });
  // workflow_dispatch may run on a branch while naming an existing tag. Never
  // label binaries built from one commit as a release of another commit.
  let taggedCommit;
  try { taggedCommit = execFileSync('git', ['rev-parse', '--verify', `refs/tags/${tag}^{commit}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch {}
  if (taggedCommit && taggedCommit !== execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()) throw new Error('Release tag points to a different commit than this build. Check out the tag or choose a new version.');
  console.log(policy.allowUnsignedMac ? 'Manual opt-in: ad-hoc macOS build permitted when Developer ID secrets are not configured.' : 'Release requires Developer ID signing and notarization.');
}
