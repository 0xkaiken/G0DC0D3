import test from 'node:test';
import assert from 'node:assert/strict';
import { validateReleasePolicy } from '../scripts/release-policy.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

test('stable release signing cannot be opted out, even with a mismatched prerelease flag', () => {
  assert.throws(() => validateReleasePolicy({ tag: 'v0.3.10', allowUnsignedMac: true }), /Stable updates/);
  assert.throws(() => validateReleasePolicy({ tag: 'v0.3.10', prerelease: true, allowUnsignedMac: true }), /prerelease tag/);
  assert.throws(() => validateReleasePolicy({ tag: 'v0.3.10-dev.1', allowUnsignedMac: true }), /explicitly marked prerelease/);
  assert.equal(validateReleasePolicy({ tag: 'v0.3.10' }).allowUnsignedMac, false);
  assert.throws(() => validateReleasePolicy({ tag: 'v0.3.10-rc.1' }), /stable channel/);
  assert.equal(validateReleasePolicy({ tag: 'v0.3.10-dev.1', prerelease: true, allowUnsignedMac: true }).prerelease, true);
});

test('release gate rejects an existing tag on a different commit', async t => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'g0d-release-policy-'));
  t.after(() => fs.rm(cwd, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' };
  const git = args => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd, env, stdio: 'pipe' });
  git(['init']); git(['commit', '--allow-empty', '-m', 'first']); git(['tag', 'v9.9.9']);
  const script = fileURLToPath(new URL('../scripts/release-policy.mjs', import.meta.url));
  const options = { cwd, env: { ...env, RAW_INPUT_TAG: 'v9.9.9', PRERELEASE: 'false', ALLOW_UNSIGNED: 'false' }, stdio: 'pipe' };
  assert.match(execFileSync(process.execPath, [script], options).toString(), /requires Developer ID/);
  git(['commit', '--allow-empty', '-m', 'second']);
  assert.throws(() => execFileSync(process.execPath, [script], options), /different commit/);
});
