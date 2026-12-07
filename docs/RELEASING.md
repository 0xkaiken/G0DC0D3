# Releasing G0DM0D3 (macOS Notarized `.dmg`, Linux `.deb`/`.tar.gz`, Windows `.zip`)

`.github/workflows/release.yml` builds signed, verifiable artifacts for all three platforms and publishes GitHub Sigstore SLSA Build Provenance attestations + `SHA256SUMS.txt`.

## 1. Apple Developer ID Signing & Notarization Secrets (Required for Public Release Tags)

`release.yml` is fail-closed for macOS release builds and aborts if signing/notarization secrets are missing (local dev builds via `npm run desktop:build` still use ad-hoc signing). Configure these **7 repository secrets** in GitHub (**Settings → Secrets and variables → Actions**):

| Secret | Description |
| :--- | :--- |
| `MACOS_CERT_P12_BASE64` | Base64-encoded Developer ID Application `.p12` certificate (`base64 -i cert.p12 \| pbcopy`) |
| `MACOS_CERT_PASSWORD` | Password used when exporting the `.p12` certificate |
| `MACOS_SIGN_IDENTITY` | Exact signing identity string, e.g. `Developer ID Application: Your Name (TEAMID)` |
| `MACOS_KEYCHAIN_PASSWORD` | Random password for the ephemeral CI signing keychain |
| `APPLE_ID` | Apple Developer account email used by `xcrun notarytool` |
| `APPLE_TEAM_ID` | 10-character Apple Developer Team ID |
| `APPLE_APP_PASSWORD` | App-specific password generated at `appleid.apple.com` |

## 2. Cutting a Release

1. Verify `package.json`, `src/version.mjs`, `native/Info.plist`, and `native/windows/G0DM0D3.csproj` share the exact same version (e.g. `0.3.6`).
2. Run the 3 local gates sequentially:
   ```bash
   npm test && npm run smoke:deep && npm run desktop:build
   ```
3. Tag and push:
   ```bash
   git tag v0.3.6 && git push origin v0.3.6
   ```
   GitHub Actions will verify `package.json` parity, run the full test + deep-smoke matrix, build macOS (`arm64` + `x64`), Linux (`x64` + `arm64`), and Windows (`x64` WebView2 + JobObject), generate `SHA256SUMS.txt` + Sigstore provenance attestations, and publish the GitHub Release.
