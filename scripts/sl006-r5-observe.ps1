param(
    [Parameter(Mandatory=$true)][int]$TargetPid,
    [Parameter(Mandatory=$true)][string]$TargetHwnd,
    [string]$HostLog,
    [ValidateRange(180,600)][int]$Seconds = 180
)
$ErrorActionPreference = 'Stop'
if (-not [Environment]::Is64BitProcess) { throw 'Use 64-bit Windows PowerShell with -STA.' }
if ([Threading.Thread]::CurrentThread.ApartmentState -ne 'STA') { throw 'Start with powershell.exe -NoProfile -STA -File scripts/sl006-r5-observe.ps1 ...' }
$taskRoot = Split-Path $PSScriptRoot -Parent
$process = Get-Process -Id $TargetPid
if ($process.ProcessName -notin @('starry-list','sl006-r2-probe','sl006-r4-probe','sl006-r5-probe')) { throw 'Target must be a Starry List isolated development/research process.' }
$windowValue = if ($TargetHwnd.StartsWith('0x')) { [Convert]::ToInt64($TargetHwnd.Substring(2),16) } else { [long]::Parse($TargetHwnd) }
$taskDir = Join-Path $taskRoot ('.cache/sl006-r5-observer-' + [guid]::NewGuid().ToString('N'))
Add-Type -Path (Join-Path $taskRoot 'research/sl006-r5-observer/Observer.cs') -ReferencedAssemblies System.dll,System.Core.dll,System.Drawing.dll,System.Windows.Forms.dll,System.Web.Extensions.dll
Write-Host 'Two OWN ordinary helper windows will open. Set the target mode, then click ARM once.'
Write-Host '180s passive timeline. Physical Win+D PAIRS only when the protocol calls for them; >=3s between presses. Mode-change clicks/interventions are logged.'
Write-Host "Local private evidence: $taskDir"
[R5Observer]::Configure($HostLog,$Seconds)
[R5Observer]::Run($TargetPid,$windowValue,$taskDir)
