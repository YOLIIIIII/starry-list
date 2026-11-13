param([ValidateSet('A','B','C','D')][string]$Case='C',[switch]$Build)
$ErrorActionPreference='Stop'
$taskRoot=Split-Path $PSScriptRoot -Parent
$names=@('CARGO_HOME','CARGO_TARGET_DIR','STARRY_LIST_TEST_DATA_DIR','WEBVIEW2_USER_DATA_FOLDER','STARRY_LIST_DESKTOP_HOST','SL006_R5_CASE')
$previous=@{}
foreach($name in $names){$previous[$name]=[Environment]::GetEnvironmentVariable($name,'Process')}
Push-Location -LiteralPath $taskRoot
try {
 $env:CARGO_HOME=Join-Path $taskRoot '.cache/cargo'
 $env:CARGO_TARGET_DIR=Join-Path $taskRoot 'src-tauri/target'
 if($Build){& cargo build --manifest-path research/sl006-r5-probe/Cargo.toml --locked --offline;if($LASTEXITCODE -ne 0){throw 'Isolated build failed.'}}
 $taskExe=Join-Path $env:CARGO_TARGET_DIR 'debug/sl006-r5-probe.exe'
 if(-not(Test-Path -LiteralPath $taskExe)){throw 'Run with -Build first.'}
 $env:STARRY_LIST_TEST_DATA_DIR=Join-Path $taskRoot ('.cache/sl006-r5-target-'+$Case+'-'+[guid]::NewGuid().ToString('N'))
 New-Item -ItemType Directory -Force -Path $env:STARRY_LIST_TEST_DATA_DIR | Out-Null
 $env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $env:STARRY_LIST_TEST_DATA_DIR 'webview'
 $env:STARRY_LIST_DESKTOP_HOST='1';$env:SL006_R5_CASE=$Case
 $taskProcess=Start-Process -FilePath $taskExe -PassThru -WindowStyle Normal
 $taskLog=Join-Path $env:STARRY_LIST_TEST_DATA_DIR 'sl006-host-diagnostics.jsonl'
 $taskHwnd=$null
 for($attempt=0;$attempt -lt 100 -and -not $taskHwnd -and -not $taskProcess.HasExited;$attempt++){
  if(Test-Path -LiteralPath $taskLog){foreach($line in(Get-Content -LiteralPath $taskLog -Encoding UTF8)){try{$entry=$line|ConvertFrom-Json;if($entry.hwnd){$taskHwnd=$entry.hwnd;break}}catch{}}}
  if(-not $taskHwnd){Start-Sleep -Milliseconds 100}
 }
 if(-not $taskHwnd){throw 'Exact target HWND not available. Do not attach to another process.'}
 Write-Host "Case $Case; target PID $($taskProcess.Id). The observer opens automatically. ARM before changing mode."
 & (Join-Path $PSScriptRoot 'sl006-r5-observe.ps1') -TargetPid $taskProcess.Id -TargetHwnd $taskHwnd -HostLog $taskLog
} finally {
 Pop-Location
 foreach($name in $names){[Environment]::SetEnvironmentVariable($name,$previous[$name],'Process')}
}
