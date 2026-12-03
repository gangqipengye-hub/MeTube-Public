function Invoke-Stage8Cleanup([scriptblock]$Cleanup,[System.Management.Automation.ErrorRecord]$PrimaryError) {
 try {
  & $Cleanup
 } catch {
  if ($null -eq $PrimaryError) { throw }
  Write-Warning ('Stage 8 cleanup also failed; original startup error retained. ' + $_.Exception.Message) -WarningAction Continue
 }
}
