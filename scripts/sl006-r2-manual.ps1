param(
    [ValidateSet('normal','poc-sequence','b1','no-owner','owner-min','owner-tool','bottom')][string]$Case = 'normal',
    [switch]$Build
)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path $PSScriptRoot -Parent
$names = @('CARGO_HOME','CARGO_TARGET_DIR','STARRY_LIST_TEST_DATA_DIR','WEBVIEW2_USER_DATA_FOLDER','STARRY_LIST_DESKTOP_HOST','SL006_R2_CASE')
$previous = @{}
foreach ($name in $names) { $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
Push-Location -LiteralPath $taskRoot
try {
    $env:CARGO_HOME = Join-Path $taskRoot '.cache/cargo'
    $env:CARGO_TARGET_DIR = Join-Path $taskRoot 'src-tauri/target'
    if ($Build) {
        & cargo build --manifest-path research/sl006-r2-probe/Cargo.toml --locked --offline
        if ($LASTEXITCODE -ne 0) { throw 'Isolated research build failed.' }
    }
    $taskExe = Join-Path $env:CARGO_TARGET_DIR 'debug/sl006-r2-probe.exe'
    if (-not (Test-Path -LiteralPath $taskExe)) { throw 'Run -Build first.' }
    $env:STARRY_LIST_TEST_DATA_DIR = Join-Path $taskRoot ('.cache/sl006-r2-manual-' + $Case + '-' + [guid]::NewGuid().ToString('N'))
    $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $env:STARRY_LIST_TEST_DATA_DIR 'webview'
    $env:STARRY_LIST_DESKTOP_HOST = '1'
    $env:SL006_R2_CASE = $Case
    Write-Host "Independent research case: $Case. All three windows close after 120 seconds."
    Write-Host 'No shortcuts are sent. Press Win+D manually only on a suitable test desktop.'
    Write-Host 'Never restore other apps using this runner. Use only the two synthetic helpers as evidence.'
    & $taskExe
    if ($LASTEXITCODE -ne 0) { throw "Research exited with $LASTEXITCODE" }
} finally {
    Pop-Location
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
}
