# Source-mode process identity; a PID or generic JSON response alone is never proof.
function Read-SourceServerRecord([string]$LocalRoot) {
 $file=Join-Path $LocalRoot 'server-instance.json'
 if(-not(Test-Path -LiteralPath $file -PathType Leaf)){return $null}
 $item=Get-Item -LiteralPath $file -Force
 if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked source instance record.'}
 $record=[IO.File]::ReadAllText($item.FullName) | ConvertFrom-Json
 if($record.version -ne 1 -or $record.instance -cnotmatch '^[a-f0-9]{32}$' -or [string]$record.processId -notmatch '^[1-9][0-9]{0,9}$' -or [string]$record.startedTicks -notmatch '^[1-9][0-9]{0,18}$'){throw 'Invalid source instance record.'}
 return $record
}
function Write-SourceServerRecord([string]$LocalRoot,$Process,[string]$Instance) {
 if($Instance -cnotmatch '^[a-f0-9]{32}$'){throw 'Invalid source instance identifier.'}
 $record=[ordered]@{version=1;instance=$Instance;processId=$Process.Id;startedTicks=[string]$Process.StartTime.ToUniversalTime().Ticks}
 Write-SetupFile (Join-Path $LocalRoot 'server-instance.json') ($record | ConvertTo-Json -Compress)
}
function Test-SourceProcessIdentity($Record,$Process,[string]$CommandLine) {
 if($null -eq $Record -or $null -eq $Process -or $Process.HasExited){return $false}
 if($Record.instance -cnotmatch '^[a-f0-9]{32}$' -or $Process.Id -ne $Record.processId -or [string]$Process.StartTime.ToUniversalTime().Ticks -cne [string]$Record.startedTicks){return $false}
 $token=[regex]::Escape('-Dyingku.source.instance='+$Record.instance)
 return ($CommandLine -cmatch ('(?:^|\s)"?'+$token+'"?\s') -and $CommandLine -cmatch '(?:^|\s)"?cn\.yingku\.LocalServer"?(?:\s|$)')
}
function Get-SourceOwnedProcess($Record) {
 if($null -eq $Record){return $null}
 try{$proc=Get-Process -Id ([int]$Record.processId) -ErrorAction Stop}
 catch{if($_.FullyQualifiedErrorId -like 'NoProcessFoundForGivenId*'){return $null};throw}
 try{
  # Hold the handle through validation and any subsequent stop operation.
  $null=$proc.Handle
  if($proc.HasExited -or [string]$proc.StartTime.ToUniversalTime().Ticks -cne [string]$Record.startedTicks){$proc.Dispose();return $null}
  $info=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$Record.processId) -ErrorAction Stop
  if(-not(Test-SourceProcessIdentity $Record $proc ([string]$info.CommandLine))){throw 'Source process ownership cannot be confirmed. No process was stopped.'}
  return $proc
 }catch{$proc.Dispose();throw}
}
function Test-SourceServerResponse($Record,$Response) {
 if($null -eq $Record -or $null -eq $Response -or $Response.StatusCode -ne 200){return $false}
 $values=@($Response.Headers['X-MeTube-Source-Instance'])
 if($values.Count -ne 1 -or [string]$values[0] -cne [string]$Record.instance){return $false}
 try{$body=$Response.Content | ConvertFrom-Json}catch{return $false}
 return ($null -ne $body -and $null -ne $body.PSObject.Properties['user'] -and $body.csrf -is [string] -and -not [string]::IsNullOrWhiteSpace($body.csrf))
}
function Get-SourceServerResponse {
 try{return Invoke-WebRequest 'http://127.0.0.1:8080/yingku/api/auth/me' -TimeoutSec 3 -UseBasicParsing -MaximumRedirection 0}
 catch{return $null}
}
function Test-SourceWebPort {
 $socket=[Net.Sockets.TcpClient]::new()
 try{return ($socket.ConnectAsync('127.0.0.1',8080).Wait(1000) -and $socket.Connected)}
 catch{return $false}finally{$socket.Dispose()}
}
function Assert-SourceServerResponse([string]$LocalRoot,$Response) {
 $record=Read-SourceServerRecord $LocalRoot
 if(-not(Test-SourceServerResponse $record $Response)){throw 'Port 8080 is not confirmed as this source worktree. Close the correct application normally before retrying.'}
 $proc=Get-SourceOwnedProcess $record
 if($null -eq $proc){throw 'Source server process no longer exists.'}
 $proc.Dispose()
}
# The lock coordinates the supported source start/stop scripts; do not unlink it.
function Open-SourceLifecycleLock([string]$LocalRoot){
 $file=Join-Path $LocalRoot 'source-lifecycle.lock'
 if(Test-Path -LiteralPath $file){
  $item=Get-Item -LiteralPath $file -Force
  if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Invalid source lifecycle lock.'}
 }
 try{return [IO.File]::Open($file,[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)}
 catch{throw 'Another source start or stop is in progress, or the library is not writable.'}
}

# A legacy PID is only a reason to refuse unsafe overlap, never permission to stop it.
function Test-LegacyPidPresent([string]$File){
 if(-not(Test-Path -LiteralPath $File -PathType Leaf)){return $false}
 $item=Get-Item -LiteralPath $File -Force
 if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked PID record.'}
 $value=[IO.File]::ReadAllText($item.FullName).Trim()
 if($value -notmatch '^[1-9][0-9]{0,9}$'){throw 'Invalid legacy PID record; preserve it for review.'}
 try{$proc=Get-Process -Id ([int]$value) -ErrorAction Stop}
 catch{if($_.FullyQualifiedErrorId -like 'NoProcessFoundForGivenId*'){return $false};throw}
 try{return (-not $proc.HasExited)}finally{$proc.Dispose()}
}
