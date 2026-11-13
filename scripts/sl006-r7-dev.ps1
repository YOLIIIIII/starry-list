param([switch]$Build,[switch]$Recover,[string]$InstanceDirectory)
$ErrorActionPreference='Stop'
$taskRoot=Split-Path $PSScriptRoot -Parent
$taskCache=[IO.Path]::GetFullPath((Join-Path $taskRoot '.cache'))
$taskLatest=Join-Path $taskCache 'sl006-r7-latest.json'
if($Recover){
 if($InstanceDirectory){$taskDir=[IO.Path]::GetFullPath($InstanceDirectory)}else{$latest=Get-Content -LiteralPath $taskLatest -Raw -Encoding UTF8 | ConvertFrom-Json;$taskDir=[IO.Path]::GetFullPath($latest.directory)}
 if(-not $taskDir.StartsWith($taskCache+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase) -or -not (Split-Path $taskDir -Leaf).StartsWith('sl006-r7-')){throw 'Recovery directory outside isolated R7 cache.'}
 $instance=Get-Content -LiteralPath (Join-Path $taskDir 'instance.json') -Raw -Encoding UTF8 | ConvertFrom-Json
 if($instance.identifier -ne 'app.starrylist.research.r7'){throw 'Not an isolated R7 instance.'}
 $taskProcess=Get-Process -Id $instance.pid
 $taskExpected=[IO.Path]::GetFullPath((Join-Path $taskRoot 'src-tauri/target/debug/sl006-r7-probe.exe'))
 if($taskProcess.ProcessName -ne 'sl006-r7-probe' -or $taskProcess.Path -ne $taskExpected){throw 'PID/path mismatch; refusing another process.'}
 $sent=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
 [IO.File]::WriteAllText((Join-Path $taskDir 'recover.request'),'external explicit recovery')
 for($attempt=0;$attempt -lt 50;$attempt++){
  foreach($line in (Get-Content -LiteralPath (Join-Path $taskDir 'r7.jsonl') -Encoding UTF8)){
   try{$entry=$line|ConvertFrom-Json;if([long]$entry.utcMs -ge $sent -and $entry.stage -eq 'safety-restore' -and $entry.data.result -eq 'Ok(())' -and $entry.data.native.child -eq $false -and $entry.data.native.minimizeBox -eq $true){Write-Host 'R7 recovery verified: ordinary window restored.';return}}catch{}
  }
  Start-Sleep -Milliseconds 100
 }
 throw 'Recovery requested but no verified normal restoration within 5 seconds. Inspect this isolated r7.jsonl; no other process was changed.'
}
$names=@('CARGO_HOME','CARGO_TARGET_DIR','SL006_R7_DATA','SL006_R7_WITNESSES','WEBVIEW2_USER_DATA_FOLDER')
$previous=@{}
foreach($name in $names){$previous[$name]=[Environment]::GetEnvironmentVariable($name,'Process')}
Push-Location -LiteralPath $taskRoot
try{
 $env:CARGO_HOME=Join-Path $taskRoot '.cache/cargo';$env:CARGO_TARGET_DIR=Join-Path $taskRoot 'src-tauri/target'
 if($Build){& cargo build --manifest-path research/sl006-r7-probe/Cargo.toml --locked --offline;if($LASTEXITCODE -ne 0){throw 'R7 isolated build failed.'}}
 $taskExe=Join-Path $env:CARGO_TARGET_DIR 'debug/sl006-r7-probe.exe'
 if(-not(Test-Path -LiteralPath $taskExe)){throw 'Use -Build first.'}
 $env:SL006_R7_DATA=Join-Path $taskCache ('sl006-r7-manual-'+[guid]::NewGuid().ToString('N'))
 New-Item -ItemType Directory -Path $env:SL006_R7_DATA | Out-Null
 $env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $env:SL006_R7_DATA 'webview'
 $env:SL006_R7_WITNESSES='1'
 $taskProcess=Start-Process -FilePath $taskExe -PassThru -WindowStyle Normal
 [IO.File]::WriteAllText($taskLatest,(@{pid=$taskProcess.Id;directory=$env:SL006_R7_DATA}|ConvertTo-Json))
 Write-Host 'R7 A only: ordinary startup -> Enter Child desktop. Two OWN ordinary witness windows are intentional; the calendar must be absent from Alt+Tab.'
 Write-Host 'Physical double Win+D with no intermediate interaction; then test click/IME/edit/normal restore. 120s auto-return; external Recover remains available.'
 Write-Host "Local evidence: $env:SL006_R7_DATA"
}finally{
 Pop-Location
 foreach($name in $names){[Environment]::SetEnvironmentVariable($name,$previous[$name],'Process')}
}
