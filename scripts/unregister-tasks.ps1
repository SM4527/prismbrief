<#
.SYNOPSIS
  Removes the PrismBrief Weekly and Daily tasks from Windows Task Scheduler.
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
