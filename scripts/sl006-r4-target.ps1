param(
    [ValidateSet('normal','bottom','b1','formal-normal','formal-desktop','original-bottom')][string]$Case = 'normal',
    [switch]$Build
)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path $PSScriptRoot -Parent
$names = @('CARGO_HOME','CARGO_TARGET_DIR','STARRY_LIST_TEST_DATA_DIR','WEBVIEW2_USER_DATA_FOLDER','STARRY_LIST_DESKTOP_HOST','SL006_R4_CASE','SL006_R2_CASE')
$previous = @{}
foreach ($name in $names) { $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
Push-Location -LiteralPath $taskRoot
try {
    $env:CARGO_HOME = Join-Path $taskRoot '.cache/cargo'
    $env:CARGO_TARGET_DIR = Join-Path $taskRoot 'src-tauri/target'
    $formal = $Case -like 'formal-*'
    $original = $Case -eq 'original-bottom'
    if ($Build -and ($formal -or $original)) { throw 'Formal cases use the existing R3 debug executable; no production rebuild in this diagnosis.' }
    if ($Build) {
        & cargo build --manifest-path research/sl006-r4-probe/Cargo.toml --locked --offline
        if ($LASTEXITCODE -ne 0) { throw 'Isolated research build failed.' }
    }
    $taskExe = if ($formal) { Join-Path $taskRoot '.cache/sl006-b1-bin/starry-list.exe' } elseif ($original) { Join-Path $env:CARGO_TARGET_DIR 'debug/sl006-r2-probe.exe' } else { Join-Path $env:CARGO_TARGET_DIR 'debug/sl006-r4-probe.exe' }
    if (-not (Test-Path -LiteralPath $taskExe)) { throw 'Run -Build first.' }
    $env:STARRY_LIST_TEST_DATA_DIR = Join-Path $taskRoot ('.cache/sl006-r4-manual-' + $Case + '-' + [guid]::NewGuid().ToString('N'))
    $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $env:STARRY_LIST_TEST_DATA_DIR 'webview'
    $env:STARRY_LIST_DESKTOP_HOST = '1'
    $env:SL006_R4_CASE = $Case
    if ($original) { $env:SL006_R2_CASE = 'bottom' }
    New-Item -ItemType Directory -Force -Path $env:STARRY_LIST_TEST_DATA_DIR | Out-Null
    Write-Host "R4 case $Case. Observer owns the two shared helpers."
    if ($formal) { Write-Host 'Existing R3 with NEW isolated data/profile. For formal-desktop, enter desktop before arming; for formal-normal, stay ordinary.' }
    else { Write-Host 'Synthetic target exits at 120 seconds.' }
    Write-Host 'No shortcuts are sent. Press Win+D manually only on a suitable test desktop.'
    Write-Host 'Never restore other apps using this runner. Use only the two synthetic helpers as evidence.'
    $targetProcess = Start-Process -FilePath $taskExe -PassThru -WindowStyle Normal
    Write-Host "Target PID: $($targetProcess.Id)"
    $taskHwnd = $null
    $taskLog = Join-Path $env:STARRY_LIST_TEST_DATA_DIR 'sl006-host-diagnostics.jsonl'
    for ($attempt=0; $attempt -lt 100 -and -not $taskHwnd -and -not $targetProcess.HasExited; $attempt++) {
        if (Test-Path -LiteralPath $taskLog) {
            foreach ($line in (Get-Content -LiteralPath $taskLog -Encoding UTF8)) {
                try { $entry = $line | ConvertFrom-Json; if ($entry.hwnd) { $taskHwnd = $entry.hwnd; break } } catch { }
            }
        }
        if (-not $taskHwnd) { Start-Sleep -Milliseconds 100 }
    }
    if ($taskHwnd) { Write-Host "powershell.exe -NoProfile -STA -File scripts/sl006-r4-observe.ps1 -TargetPid $($targetProcess.Id) -TargetHwnd $taskHwnd" }
    else { Write-Host 'No HWND yet. Read hwnd from the target debug panel/own diagnostic log, then use -TargetHwnd explicitly. Do not guess another window.' }
    $targetProcess.WaitForExit()
    if ($targetProcess.ExitCode -and $targetProcess.ExitCode -ne 0) { throw "Research exited with $($targetProcess.ExitCode)" }
} finally {
    Pop-Location
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
}
