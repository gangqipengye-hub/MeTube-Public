#requires -Version 5.1
# Pure synthetic process/HTTP fixtures; no real service or user library is touched.
$ErrorActionPreference='Stop'
. "$PSScriptRoot/setup-state.ps1"
. "$PSScriptRoot/source-server-identity.ps1"
function Assert-True($Condition,[string]$Message){if(-not $Condition){throw $Message}}
function Assert-Refused([scriptblock]$Action){
 $refused=$false
 try{& $Action | Out-Null}catch{$refused=$true}
 if(-not $refused){throw 'Expected safe refusal.'}
}
$root=Join-Path ([IO.Path]::GetTempPath()) ('metube-identity-fixture-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $root | Out-Null
try{
 $instance='a'*32
 $other='b'*32
 $process=[pscustomobject]@{Id=12345;StartTime=[datetime]'2026-01-01T10:00:00Z';HasExited=$false}
 Write-SourceServerRecord $root $process $instance
 $record=Read-SourceServerRecord $root
 $command='"C:\Program Files\Java\bin\java.exe" -Dyingku.source.instance='+$instance+' -cp "target/classes;target/runtime-libs/*" cn.yingku.LocalServer'
 Assert-True (Test-SourceProcessIdentity $record $process $command) 'Matching launch identity refused.'
 Assert-True (-not(Test-SourceProcessIdentity $record $process ($command.Replace($instance,$other)))) 'Wrong instance accepted.'
 Assert-True (-not(Test-SourceProcessIdentity $record $process ($command.Replace('cn.yingku.LocalServer','other.Server')))) 'Wrong main class accepted.'
 $process.StartTime=$process.StartTime.AddSeconds(1)
 Assert-True (-not(Test-SourceProcessIdentity $record $process $command)) 'Reused PID accepted.'
 $process.StartTime=$process.StartTime.AddSeconds(-1)
 $process.HasExited=$true
 Assert-True (-not(Test-SourceProcessIdentity $record $process $command)) 'Exited process accepted.'
 $response=[pscustomobject]@{StatusCode=200;Headers=@{'X-MeTube-Source-Instance'=$instance};Content='{"user":null,"csrf":"fixture","cleanMode":true}'}
 Assert-True (Test-SourceServerResponse $record $response) 'Matching web response rejected.'
 $response.Headers['X-MeTube-Source-Instance']=$other
 Assert-True (-not(Test-SourceServerResponse $record $response)) 'Different worktree accepted.'
 $response.Headers.Clear()
 Assert-True (-not(Test-SourceServerResponse $record $response)) 'Generic JSON accepted.'
 $response.Headers['X-MeTube-Source-Instance']=@($instance,$instance)
 Assert-True (-not(Test-SourceServerResponse $record $response)) 'Duplicate header accepted.'
 $response.Headers['X-MeTube-Source-Instance']=$instance
 $response.Content='{"csrf":"fixture"}'
 Assert-True (-not(Test-SourceServerResponse $record $response)) 'Incomplete response accepted.'
 $response.Content='not-json'
 Assert-True (-not(Test-SourceServerResponse $record $response)) 'Malformed response accepted.'
 $lock=Open-SourceLifecycleLock $root
 try{Assert-Refused { Open-SourceLifecycleLock $root }}finally{$lock.Dispose()}
 $again=Open-SourceLifecycleLock $root
 $again.Dispose()
 Assert-True (Test-Path -LiteralPath (Join-Path $root 'source-lifecycle.lock')) 'Lock file was removed.'
 $legacy=Join-Path $root 'legacy.pid'
 Assert-True (-not(Test-LegacyPidPresent $legacy)) 'Missing PID record accepted.'
 Write-SetupFile $legacy ([string]$PID)
 Assert-True (Test-LegacyPidPresent $legacy) 'A live legacy PID must prevent overlap.'
 Write-SetupFile $legacy 'not-a-pid'
 Assert-Refused { Test-LegacyPidPresent $legacy }
 Write-SetupFile (Join-Path $root 'server-instance.json') '{"version":1,"instance":"bad"}'
 Assert-Refused { Read-SourceServerRecord $root }
 Write-Host 'Source process/HTTP identity, stale PID, lock and invalid state fixtures passed.'
}finally{Remove-Item -LiteralPath $root -Recurse -Force}
