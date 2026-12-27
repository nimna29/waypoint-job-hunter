<#
  Registers the daily job harvest as a Windows scheduled task - Asked for on
  2026-10-08. It runs `npm run search:harvest` (every FREE source, collect only) once a
  day, under their own account and only while they are logged on, so it never needs their password.

    npm run search:harvest:schedule                       # daily at 19:00
    npm run search:harvest:schedule -- -At 09:30          # another time
    npm run search:harvest:schedule -- -Status            # is it registered, when did it last run
    npm run search:harvest:schedule -- -Remove            # take it away

  If the PC is off or asleep at the set time, the task runs as soon as they next log on
  (StartWhenAvailable). It does not touch port 37370, the database or any paid source.
#>
param(
  [string]$At = "19:00",
  [switch]$Remove,
  [switch]$Status
)

$TaskName = "JobHunter-Harvest"
$Web = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)

if ($Remove) {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "Removed the scheduled task $TaskName. Nothing will run on its own now."
  } else {
    Write-Host "There is no scheduled task called $TaskName."
  }
  exit 0
}

if ($Status) {
  $t = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if (-not $t) { Write-Host "Not scheduled."; exit 0 }
  $i = Get-ScheduledTaskInfo -TaskName $TaskName
  Write-Host "$TaskName is $($t.State)."
  Write-Host "  next run   $($i.NextRunTime)"
  # 267011 is SCHED_S_TASK_HAS_NOT_RUN; the date Windows reports then is meaningless.
  if ($i.LastTaskResult -eq 267011) { Write-Host "  last run   never" }
  else { Write-Host "  last run   $($i.LastRunTime)  (result $($i.LastTaskResult), 0 = ok)" }
  exit 0
}

# cmd /c keeps npm's own .cmd shim happy; the window is hidden.
$cmd = "cd /d `"$Web`" && npm run --silent search:harvest"
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c $cmd" -WorkingDirectory $Web
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 3) `
  -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -Hidden
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
  -Principal $principal -Description "Waypoint: collect jobs from the free sources into data/sources (no scoring, no import, no paid sources)." `
  -Force | Out-Null

$i = Get-ScheduledTaskInfo -TaskName $TaskName
Write-Host "Scheduled $TaskName daily at $At. Next run: $($i.NextRunTime)"
Write-Host "Logs: data\sources\harvest-logs\   Remove with: npm run search:harvest:schedule -- -Remove"
