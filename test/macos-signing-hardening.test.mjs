import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseMacCodesignDetails, verifyMacAppSignature } from '../src/updates.mjs';

test('verifyMacAppSignature rejects ad-hoc, missing TeamIdentifier, non-Developer-ID, and mismatched Team IDs', () => {
  const adhocOut = `Executable=/Applications/G0DM0D3.app/Contents/MacOS/G0DM0D3
Identifier=local.g0dc0d3.operator
Signature=adhoc
TeamIdentifier=not set
`;
  const parsedAdhoc = parseMacCodesignDetails(adhocOut);
  assert.equal(parsedAdhoc.adhoc, true);
  assert.equal(parsedAdhoc.teamId, null);
  assert.equal(parsedAdhoc.hasDeveloperId, false);
  assert.throws(() => verifyMacAppSignature(adhocOut), /ad-hoc signature/i);

  const missingTeamOut = `Authority=Developer ID Application: Example Corp (ABCDE12345)
TeamIdentifier=not set
`;
  assert.throws(() => verifyMacAppSignature(missingTeamOut), /TeamIdentifier/i);

  const nonDevIdOut = `Authority=Apple Development: dev@example.com (ABCDE12345)
TeamIdentifier=ABCDE12345
`;
  assert.throws(() => verifyMacAppSignature(nonDevIdOut), /Developer ID Application/i);

  const validOut = `Executable=/Volumes/G0DM0D3/G0DM0D3.app/Contents/MacOS/G0DM0D3
Identifier=local.g0dc0d3.operator
Authority=Developer ID Application: Lysios Inc (ABCDE12345)
Authority=Developer ID Certification Authority
Authority=Apple Root CA
TeamIdentifier=ABCDE12345
`;
  assert.throws(() => verifyMacAppSignature(validOut, { expectedTeamId: 'ZZZZZ99999' }), /does not match installed app/i);

  const ok = verifyMacAppSignature(validOut, { expectedTeamId: 'ABCDE12345' });
  assert.equal(ok.adhoc, false);
  assert.equal(ok.teamId, 'ABCDE12345');
  assert.equal(ok.hasDeveloperId, true);
});

test('release workflow and package-macos.sh enforce fail-closed Developer ID signing and notarization', () => {
  const releaseYml = readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8');
  const pkgSh = readFileSync(new URL('../scripts/package-macos.sh', import.meta.url), 'utf8');

  assert.match(releaseYml, /G0D_REQUIRE_SIGNED_RELEASE:\s*(?:'1'|\$\{\{\s*steps\.cert\.outputs\.require_signed\s*\}\})/);
  assert.match(releaseYml, /require_signed=1/);
  assert.match(releaseYml, /allow_unsigned_macos:[\s\S]*?default:\s*false/);
  assert.match(releaseYml, /Refusing to publish an ad-hoc build/);
  assert.match(releaseYml, /Refusing to publish an unnotarized build/);
  assert.match(pkgSh, /Authority=Developer ID Application:/);
  assert.match(pkgSh, /TeamIdentifier=\[A-Z0-9\]\{10\}/);
  assert.match(pkgSh, /spctl --assess --type execute/);
  assert.match(pkgSh, /xcrun stapler validate/);
});
