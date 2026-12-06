# SL-018-A isolated debug preview. Never launches a production identifier.
param([switch]$Build, [switch]$BuildOnly, [switch]$Dev, [string]$ToolchainRoot = $env:STARRY_LIST_TOOLCHAIN_ROOT)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path $PSScriptRoot -Parent
$taskExe = Join-Path $taskRoot '.cache/sl018a-preview/Starry-List-SL018A-refined-preview.exe'
$taskNames = @('PATH', 'CARGO_HOME', 'CARGO_TARGET_DIR', 'STARRY_LIST_TEST_DATA_DIR', 'WEBVIEW2_USER_DATA_FOLDER', 'STARRY_LIST_DESKTOP_HOST', 'WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS')
$taskSaved = @{}
foreach ($taskName in $taskNames) { $taskSaved[$taskName] = [Environment]::GetEnvironmentVariable($taskName) }
Push-Location -LiteralPath $taskRoot
try {
    if ($ToolchainRoot) {
        $taskNode = Get-ChildItem -LiteralPath (Join-Path $ToolchainRoot '.tools') -Directory -Filter 'node-v*-win-x64' | Sort-Object Name -Descending | Select-Object -First 1
        if ($taskNode) { $env:PATH = "$($taskNode.FullName);$env:PATH" }
        $env:CARGO_HOME = Join-Path $ToolchainRoot '.cache/cargo'
    }
    $env:CARGO_TARGET_DIR = Join-Path $taskRoot '.cache/reschedule-target'
    $env:STARRY_LIST_TEST_DATA_DIR = Join-Path $taskRoot '.cache/reschedule-refined-manual-data'
    $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $taskRoot '.cache/reschedule-refined-manual-profile'
    $env:STARRY_LIST_DESKTOP_HOST = '0'
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = ''
    New-Item -ItemType Directory -Force -Path $env:STARRY_LIST_TEST_DATA_DIR, $env:WEBVIEW2_USER_DATA_FOLDER | Out-Null
    if ($Dev) {
        $taskDevConfig = Join-Path $taskRoot '.cache/reschedule-dev.conf.json'
        [IO.File]::WriteAllText($taskDevConfig, '{"identifier":"app.starrylist.sl018arefined","build":{"beforeDevCommand":"npm run dev -- --port 1438 --strictPort","devUrl":"http://127.0.0.1:1438"},"bundle":{"active":false}}', [Text.UTF8Encoding]::new($false))
        & npm.cmd run tauri dev -- --config $taskDevConfig
        if ($LASTEXITCODE -ne 0) { throw 'Isolated development launch failed.' }
        return
    }
    if ($Build) {
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
        $taskConfig = Join-Path $taskRoot '.cache/reschedule.conf.json'
        [IO.File]::WriteAllText($taskConfig, '{"identifier":"app.starrylist.sl018arefined","build":{"beforeBuildCommand":"","beforeDevCommand":"","devUrl":"http://127.0.0.1:1438"},"bundle":{"active":false}}', [Text.UTF8Encoding]::new($false))
        & npm.cmd run tauri build -- --debug --no-bundle --config $taskConfig
        if ($LASTEXITCODE -ne 0) { throw 'Isolated native build failed.' }
        New-Item -ItemType Directory -Force -Path (Split-Path $taskExe -Parent) | Out-Null
        Copy-Item -LiteralPath (Join-Path $env:CARGO_TARGET_DIR 'debug/starry-list.exe') -Destination $taskExe
    }
    if ($BuildOnly) { return }
    if (-not (Test-Path -LiteralPath $taskExe)) { throw 'Build this isolated preview with -Build first.' }
    Write-Host 'SL-018-A synthetic sandbox. No production database; B1 desktop host stays disabled.'
    & $taskExe
} finally {
    Pop-Location
    foreach ($taskName in $taskNames) { [Environment]::SetEnvironmentVariable($taskName, $taskSaved[$taskName]) }
}
