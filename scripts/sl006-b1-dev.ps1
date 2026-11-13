# Development-only isolated launch; no installer, production DB or global config.
param([switch]$Recover, [switch]$Build, [switch]$BuildOnly)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path $PSScriptRoot -Parent
$taskExe = Join-Path $taskRoot '.cache/sl006-r8-bin/starry-list.exe'
$oldPath = $env:PATH
$oldCargo = $env:CARGO_HOME
$oldData = $env:STARRY_LIST_TEST_DATA_DIR
$oldHostMode = $env:STARRY_LIST_DESKTOP_HOST
$oldWebview = $env:WEBVIEW2_USER_DATA_FOLDER
Push-Location -LiteralPath $taskRoot
try {
    $env:PATH = "$(Join-Path $taskRoot '.tools/node-v24.21.0-win-x64');$env:PATH"
    $env:CARGO_HOME = Join-Path $taskRoot '.cache/cargo'
    if ($Build) {
        if ($Recover) { throw 'Recovery must use the existing binary, without rebuilding.' }
        $taskConfig = Join-Path $taskRoot '.cache/sl006-r8.conf.json'
        New-Item -ItemType Directory -Force -Path (Split-Path $taskConfig -Parent) | Out-Null
        [System.IO.File]::WriteAllText($taskConfig, '{"identifier":"app.starrylist.sl006r8","bundle":{"active":false}}', (New-Object System.Text.UTF8Encoding($false)))
        & npm.cmd run tauri build -- --debug --no-bundle --config $taskConfig
        if ($LASTEXITCODE -ne 0) { throw 'B1 debug build failed.' }
        New-Item -ItemType Directory -Force -Path (Split-Path $taskExe -Parent) | Out-Null
        Copy-Item -LiteralPath (Join-Path $taskRoot 'src-tauri/target/debug/starry-list.exe') -Destination $taskExe
    }
    if ($BuildOnly) { return }
    if (-not (Test-Path -LiteralPath $taskExe)) { throw 'Run with -Build first.' }
    $env:STARRY_LIST_TEST_DATA_DIR = Join-Path $taskRoot '.cache/sl006-r8-manual-data'
    New-Item -ItemType Directory -Force -Path $env:STARRY_LIST_TEST_DATA_DIR | Out-Null
    Write-Host 'SL-006-B1-R8: verify revision=SL-006-B1-R8 and Child Parent in the debug panel. Use -Build after source changes.'
    Write-Host 'Native diagnostics: .cache/sl006-r8-manual-data/sl006-host-diagnostics.jsonl (append-only). No production data.'
    $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $env:STARRY_LIST_TEST_DATA_DIR 'webview'
    $env:STARRY_LIST_DESKTOP_HOST = if ($Recover) { '0' } else { '1' }
    if ($Recover) { & $taskExe --sl006-safe-normal }
    else { & $taskExe }
} finally {
    Pop-Location
    $env:PATH = $oldPath
    $env:CARGO_HOME = $oldCargo
    $env:STARRY_LIST_TEST_DATA_DIR = $oldData
    $env:STARRY_LIST_DESKTOP_HOST = $oldHostMode
    $env:WEBVIEW2_USER_DATA_FOLDER = $oldWebview
}
