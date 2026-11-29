<#
.SYNOPSIS
  Removes the PrismBrief Daily task, and the old PrismBrief Weekly task if present, from Windows Task Scheduler.
#>
$ErrorActionPreference = "Stop"

foreach ($name in @("PrismBrief Weekly", "PrismBrief Daily")) {
  if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $name -Confirm:$false
    Write-Host "Removed '$name'."
  } else {
    Write-Host "'$name' is not registered."
  }
}
