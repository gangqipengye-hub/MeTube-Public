# Stop only this source worktree. Desktop applications use their own normal exit control.
$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$local=Join-Path $projectRoot '.local'
if(-not(Test-Path -LiteralPath $local -PathType Container)){Write-Host 'No source library exists.';return}
. "$PSScriptRoot/setup-state.ps1"
. "$PSScriptRoot/source-server-identity.ps1"
. "$PSScriptRoot/local-db-probe.ps1"
$lifecycle=Open-SourceLifecycleLock $local
try{
 $record=Read-SourceServerRecord $local
 $serverPid=Join-Path $local 'server.pid'
 if($null -eq $record -and (Test-LegacyPidPresent $serverPid)){
  throw 'Legacy source instance has no ownership record. Close the original application normally; no process was stopped.'
 }
 $proc=Get-SourceOwnedProcess $record
 if($null -ne $proc){
  try{
   $request=Join-Path $local ('server-stop-'+$record.instance+'.request')
   if(Test-Path -LiteralPath $request){
    $item=Get-Item -LiteralPath $request -Force
    if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or [IO.File]::ReadAllText($item.FullName) -cne $record.instance){throw 'Invalid source stop request.'}
   }else{Write-SetupFile $request $record.instance}
   if(-not $proc.WaitForExit(30000)){throw 'Source web server did not stop normally. Retain its state and investigate; database was not stopped.'}
   Remove-Item -LiteralPath $request
  }finally{$proc.Dispose()}
 }elseif(Test-SourceWebPort){throw 'An unconfirmed web service is listening on port 8080. No process was stopped.'}
 # Stale PID files are bookkeeping only, never a signal to terminate another process.
 foreach($name in @('server-instance.json','server.pid')){
  $file=Join-Path $local $name
  if(Test-Path -LiteralPath $file -PathType Leaf){Remove-Item -LiteralPath $file}
 }
 $mysqlPid=Join-Path $local 'mysql.pid'
 if(Test-Path -LiteralPath $mysqlPid -PathType Leaf){
  if(Test-LocalMysqlPort){
   $mysql=Join-Path $projectRoot '.tools/mysql-8.4.8-winx64/bin/mysql.exe'
   $pending=Join-Path $local 'setup-pending.json'
   $allowBootstrap=(Test-Path -LiteralPath $pending -PathType Leaf) -and -not (Test-Path -LiteralPath (Join-Path $local 'initialized'))
   if($allowBootstrap){
    if((Get-Item -LiteralPath $pending -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked setup journal; no database was stopped.'}
    $null=Get-SetupJournal $local
   }
   $mode=Get-LocalDatabaseMode $mysql $local -AllowBootstrap:$allowBootstrap
   if($mode -notin @('configured','bootstrap')){throw 'Database identity could not be confirmed. No database was stopped.'}
   $admin=Join-Path $projectRoot '.tools/mysql-8.4.8-winx64/bin/mysqladmin.exe'
   $client=Join-Path $local 'mysql-client.ini'
   $arguments=@(Get-LocalMysqlArguments $client -Bootstrap:($mode -eq 'bootstrap'))
   & $admin @arguments shutdown
   if($LASTEXITCODE -ne 0){throw 'Verified local MySQL graceful shutdown failed.'}
   for($i=0;$i -lt 40 -and (Test-LocalMysqlPort);$i++){Start-Sleep -Milliseconds 250}
   if(Test-LocalMysqlPort){throw 'Database port is still occupied; retain local state.'}
  }elseif(Test-LegacyPidPresent $mysqlPid){throw 'The recorded database PID is still present but port 3307 is closed. Retain the record and investigate; no process was stopped.'}
  Remove-Item -LiteralPath $mysqlPid
 }elseif(Test-LocalMysqlPort){throw 'Database port is occupied without a local PID record. No database was stopped.'}
 Write-Host 'Source-mode local services stopped.'
}finally{$lifecycle.Dispose()}
