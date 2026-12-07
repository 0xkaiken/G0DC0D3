<#
.SYNOPSIS
  Packages G0DM0D3 for Windows x64 with a native WebView2 + JobObject launcher
  and bundled Node.js 22 runtime into dist/release/G0DM0D3-<version>-windows-x64.zip.
#>
$ErrorActionPreference = 'Stop'

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Pkg = Get-Content (Join-Path $Root 'package.json') -Raw | ConvertFrom-Json
$Version = if ($env:G0D_VERSION) { $env:G0D_VERSION } else { $Pkg.version }
$OutDir = Join-Path $Root 'dist\release'
$StageDir = Join-Path $Root "dist\stage-windows-$Version"
$RuntimeDir = Join-Path $StageDir 'runtime'

Remove-Item -Recurse -Force $StageDir -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $OutDir, $RuntimeDir | Out-Null

# 1. Bundle zero-dependency runtime assets
foreach ($dir in @('src', 'public', 'bin', 'fixtures', 'bench', 'data')) {
  $srcPath = Join-Path $Root $dir
  if (Test-Path $srcPath) {
    Copy-Item -Recurse -Force $srcPath (Join-Path $RuntimeDir $dir)
  }
}
foreach ($file in @('package.json', 'LICENSE', 'README.md')) {
  $srcFile = Join-Path $Root $file
  if (Test-Path $srcFile) {
    Copy-Item -Force $srcFile (Join-Path $RuntimeDir $file)
  }
}
$BuildCommit = try { (& git rev-parse --short=7 HEAD 2>$null).Trim() } catch { 'unknown' }
if (-not $BuildCommit) { $BuildCommit = 'unknown' }
$PkgPath = Join-Path $RuntimeDir 'package.json'
if (Test-Path $PkgPath) {
  $PkgObj = Get-Content -Raw $PkgPath | ConvertFrom-Json
  if ($Version) { $PkgObj.version = $Version }
  $PkgObj | Add-Member -NotePropertyName 'buildCommit' -NotePropertyValue $BuildCommit -Force
  ($PkgObj | ConvertTo-Json -Depth 10) + "`n" | Set-Content -Encoding UTF8 $PkgPath
}

# 2. Bundle portable node.exe from the build runner
$NodeExe = (Get-Command node.exe -ErrorAction Stop).Source
Copy-Item -Force $NodeExe (Join-Path $RuntimeDir 'node.exe')

# 3. Compile native WebView2 + JobObject launcher when dotnet SDK is available
$Dotnet = Get-Command dotnet -ErrorAction SilentlyContinue
if ($Dotnet) {
  Write-Host "Building native Windows WebView2 + JobObject launcher..."
  & dotnet publish (Join-Path $Root 'native\windows\G0DM0D3.csproj') `
    -c Release -r win-x64 --self-contained true `
    -p:Version=$Version `
    -o $StageDir
  if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed with exit code $LASTEXITCODE" }
} else {
  Write-Host "dotnet SDK not installed; emitting portable G0DM0D3.cmd launcher."
  @"
@echo off
setlocal
"%~dp0runtime\node.exe" "%~dp0runtime\src\server.mjs" %*
"@ | Set-Content -Encoding ASCII (Join-Path $StageDir 'G0DM0D3.cmd')
}

# 4. Also emit g0d.cmd CLI shim for Windows terminals
@"
@echo off
setlocal
"%~dp0runtime\node.exe" "%~dp0runtime\bin\g0d.mjs" %*
"@ | Set-Content -Encoding ASCII (Join-Path $StageDir 'g0d.cmd')

$ZipPath = Join-Path $OutDir "G0DM0D3-$Version-windows-x64.zip"
Remove-Item -Force $ZipPath -ErrorAction SilentlyContinue
Compress-Archive -Path (Join-Path $StageDir '*') -DestinationPath $ZipPath -CompressionLevel Optimal
Write-Host "Built $ZipPath"
