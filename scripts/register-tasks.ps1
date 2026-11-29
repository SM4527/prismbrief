<#
.SYNOPSIS
  Registers the PrismBrief Weekly and Daily tasks in Windows Task Scheduler.
.DESCRIPTION
  Resolves absolute paths for node.exe, dist\cli.js and the config file, checks that each exists, and registers
  both tasks to run only while you are logged on, starting in the repo. A missed start runs as soon as possible.
  No secrets go on the command line: the Pushover keys come from user-level environment variables.
.PARAMETER ConfigPath
  Absolute path to the PrismBrief config file. Defaults to $env:PRISMBRIEF_CONFIG.
.PARAMETER EnvFile
  Optional absolute path to an env file (for example with the Pushover keys). Only its existence is checked; it is
  never read or printed. When given, node starts with --env-file=<path> in both tasks.
.PARAMETER DryRun
  Check the paths and print what would be registered, without registering anything.
#>
param(
  [string]$ConfigPath = $env:PRISMBRIEF_CONFIG,
  [string]$EnvFile,
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"

$repo = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node).Source
$cli = Join-Path $repo "dist\cli.js"

if (-not $ConfigPath) { throw "Pass -ConfigPath or set PRISMBRIEF_CONFIG." }
if (-not [System.IO.Path]::IsPathRooted($ConfigPath)) { throw "ConfigPath must be an absolute path: $ConfigPath" }
if ($EnvFile -and -not [System.IO.Path]::IsPathRooted($EnvFile)) { throw "EnvFile must be an absolute path: $EnvFile" }
$required = @($node, $cli, $ConfigPath)
if ($EnvFile) { $required += $EnvFile }
foreach ($path in $required) {
  if (-not (Test-Path -LiteralPath $path)) { throw "Not found: $path (run 'npm run build' for dist\cli.js)" }
}

$tasks = @(
  @{ Name = "PrismBrief Weekly"; Run = "run weekly"; Trigger = (New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At "8:20AM") },
  @{ Name = "PrismBrief Daily"; Run = "run daily"; Trigger = (New-ScheduledTaskTrigger -Daily -At "7:10AM") }
)

$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2)
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited

foreach ($task in $tasks) {
  $envFlag = if ($EnvFile) { "--env-file=`"$EnvFile`" " } else { "" }
  $arguments = "$envFlag`"$cli`" $($task.Run) --config `"$ConfigPath`""
  $action = New-ScheduledTaskAction -Execute $node -Argument $arguments -WorkingDirectory $repo
  if ($DryRun) {
    Write-Host "Would register '$($task.Name)': $node $arguments (start in $repo)"
  } else {
    Register-ScheduledTask -TaskName $task.Name -Action $action -Trigger $task.Trigger -Settings $settings -Principal $principal -Force | Out-Null
    Write-Host "Registered '$($task.Name)': $node $arguments (start in $repo)"
  }
}
