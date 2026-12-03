$ErrorActionPreference='Stop'
. "$PSScriptRoot/stage8-cleanup.ps1"
function Assert-True($value,[string]$message){if(-not $value){throw $message}}
# Primary startup failure + cleanup failure: the startup exception must survive.
$primaryMessage='PRIMARY_STARTUP_FAILURE_SENTINEL'
$cleanupMessage='SECONDARY_CLEANUP_FAILURE_SENTINEL'
$observed=$null
try {
 try { throw [InvalidOperationException]::new($primaryMessage) }
 catch {
  $primary=$_
  Invoke-Stage8Cleanup { throw [InvalidOperationException]::new($cleanupMessage) } $primary
  $observed=$primary.Exception.Message
 }
} catch { $observed=$_.Exception.Message }
Assert-True ($observed -eq $primaryMessage) 'Cleanup exception replaced the primary startup failure.'
# Successful startup + cleanup failure: cleanup failure must remain fatal.
$cleanupObserved=$null
try {
 Invoke-Stage8Cleanup { throw [InvalidOperationException]::new($cleanupMessage) } $null
} catch { $cleanupObserved=$_.Exception.Message }
Assert-True ($cleanupObserved -eq $cleanupMessage) 'Cleanup failure was swallowed after successful startup.'
# Successful startup + successful cleanup remains successful.
$ran=$false
Invoke-Stage8Cleanup { $script:ran=$true } $null
Assert-True $ran 'Successful cleanup action was not executed.'
Write-Host 'Stage 8 cleanup exception regression passed (primary preserved; standalone cleanup failure fatal).'
