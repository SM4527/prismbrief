<#
.SYNOPSIS
  Registers the PrismBrief Daily task in Windows Task Scheduler.
.DESCRIPTION
  Resolves absolute paths for node.exe, dist\cli.js and the config file, checks that each exists, and registers
  one task, PrismBrief Daily (default 20:10 local time, see -At), to run only while you are logged on, starting in the repo. A missed start runs
  as soon as possible. The daily run checks health and writes the weekly brief when it is due (the first run since
  Sunday 00:00 ET), so there is no separate weekly task; an existing PrismBrief Weekly task is removed.
  No secrets go on the command line: the Pushover keys come from user-level environment variables.
.PARAMETER ConfigPath
  Absolute path to the PrismBrief config file. Defaults to $env:PRISMBRIEF_CONFIG.
.PARAMETER EnvFile
  Optional absolute path to an env file (for example with the Pushover keys). Only its existence is checked; it is
  never read or printed. When given, node starts with --env-file=<path> in the task.
.PARAMETER At
  Local time of the daily trigger as HH:mm (24 hour). Default 20:10. If the computer is asleep then, the task runs as
  soon as possible after it wakes.
.PARAMETER DryRun
  Check the paths and print what would be registered, without registering anything.
#>
param(
  [string]$ConfigPath = $env:PRISMBRIEF_CONFIG,
  [string]$EnvFile,
  [string]$At = "20:10",
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"

$repo = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
$cli = Join-Path $repo "dist\cli.js"

if (-not $ConfigPath) { throw "Pass -ConfigPath or set PRISMBRIEF_CONFIG." }
if (-not [System.IO.Path]::IsPathRooted($ConfigPath)) { throw "ConfigPath must be an absolute path: $ConfigPath" }
if ($EnvFile -and -not [System.IO.Path]::IsPathRooted($EnvFile)) { throw "EnvFile must be an absolute path: $EnvFile" }
if (-not $node) { throw "node.exe not found on PATH; install Node 24 or fix PATH." }
if (-not (Test-Path -LiteralPath $cli)) { throw "dist\cli.js not found: $cli (run 'npm run build')" }
if (-not (Test-Path -LiteralPath $ConfigPath)) { throw "Config file not found: $ConfigPath" }
if ($EnvFile -and -not (Test-Path -LiteralPath $EnvFile)) { throw "Env file not found: $EnvFile" }

$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2)
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
if ($At -notmatch '^([01]\d|2[0-3]):[0-5]\d$') { throw "At must be a 24 hour time like 20:10, got: $At" }
$trigger = New-ScheduledTaskTrigger -Daily -At ([datetime]::ParseExact($At, "HH:mm", $null))

$envFlag = if ($EnvFile) { "--env-file=`"$EnvFile`" " } else { "" }
$arguments = "$envFlag`"$cli`" run daily --config `"$ConfigPath`""
# Run hidden through run-hidden.vbs, which passes node's exit code to Task Scheduler's Last Run Result.
# "conhost.exe --headless" was rejected: it always returns 0 and loses the exit code.
$vbs = Join-Path $PSScriptRoot "run-hidden.vbs"
if (-not (Test-Path -LiteralPath $vbs)) { throw "Not found: $vbs" }
$execute = Join-Path $env:SystemRoot "System32\wscript.exe"
$taskArguments = "//B //Nologo `"$vbs`" `"$node`" $arguments"
$action = New-ScheduledTaskAction -Execute $execute -Argument $taskArguments -WorkingDirectory $repo

if ($DryRun) {
  Write-Host "Would register 'PrismBrief Daily': $execute $taskArguments (start in $repo) daily at $At"
} else {
  Register-ScheduledTask -TaskName "PrismBrief Daily" -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
  Write-Host "Registered 'PrismBrief Daily': $execute $taskArguments (start in $repo) daily at $At"
}

# The weekly brief is now part of the daily run; remove the old separate task if it exists.
if (Get-ScheduledTask -TaskName "PrismBrief Weekly" -ErrorAction SilentlyContinue) {
  if ($DryRun) {
    Write-Host "Would remove the old 'PrismBrief Weekly' task."
  } else {
    Unregister-ScheduledTask -TaskName "PrismBrief Weekly" -Confirm:$false
    Write-Host "Removed the old 'PrismBrief Weekly' task."
  }
} else {
  Write-Host "No old 'PrismBrief Weekly' task to remove."
}
