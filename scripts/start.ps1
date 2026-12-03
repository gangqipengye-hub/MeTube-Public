param([switch]$SkipBuild)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
if(-not (Test-Path "$projectRoot/.local/application.properties")){throw 'Run scripts/setup.ps1 first.'}
. "$PSScriptRoot/setup-state.ps1"
. "$PSScriptRoot/source-server-identity.ps1"
$local=Join-Path $projectRoot '.local'
$lifecycle=Open-SourceLifecycleLock $local
try{
$existingApp=Get-SourceServerResponse
if($null -ne $existingApp){
 Assert-SourceServerResponse $local $existingApp
 if(-not $SkipBuild){throw 'MeTube is already running. Stop this source instance before rebuilding.'}
 Write-Host 'MeTube is already ready: http://127.0.0.1:8080/yingku/'
 return
}
if(Test-SourceWebPort){throw 'Port 8080 is occupied by an unconfirmed service or MeTube is still starting.'}
$priorRecord=Read-SourceServerRecord $local
if($null -eq $priorRecord -and (Test-LegacyPidPresent (Join-Path $local 'server.pid'))){throw 'A legacy recorded process is still present. Confirm it has exited before starting another server.'}
$priorProcess=Get-SourceOwnedProcess $priorRecord
if($null -ne $priorProcess){$priorProcess.Dispose();throw 'The recorded source process is still starting or stopping.'}
& "$PSScriptRoot/start-db.ps1"
& "$PSScriptRoot/migrate.ps1"
if(-not $SkipBuild){
 $runtimeLibs=Join-Path $projectRoot 'target/runtime-libs'
 if(Test-Path $runtimeLibs){
  $resolvedLibs=(Resolve-Path -LiteralPath $runtimeLibs).Path
  $expectedLibs=[System.IO.Path]::GetFullPath((Join-Path $projectRoot 'target/runtime-libs'))
  if($resolvedLibs -ne $expectedLibs -or (Get-Item -LiteralPath $resolvedLibs).Attributes -band [System.IO.FileAttributes]::ReparsePoint){throw 'Unexpected runtime dependency directory.'}
  Remove-Item -LiteralPath $resolvedLibs -Recurse -Force
 }
 & "$PSScriptRoot/maven.ps1" package dependency:copy-dependencies '-DincludeScope=test' '-DoutputDirectory=target/runtime-libs'
 if($LASTEXITCODE -ne 0){throw 'Build failed. The server has not been started.'}
}
if(-not (Test-Path "$projectRoot/target/classes/cn/yingku/LocalServer.class") -or -not (Test-Path "$projectRoot/target/runtime-libs/*.jar")){throw 'Build artifacts are missing. Run scripts/start.ps1 without -SkipBuild first.'}
$java=if($env:JAVA_HOME){Join-Path $env:JAVA_HOME 'bin/java.exe'}else{'C:\Program Files\Java\jdk-17\bin\java.exe'}
$instance=[guid]::NewGuid().ToString('N')
$process=Start-Process -FilePath $java -ArgumentList '-Dfile.encoding=UTF-8',("-Dyingku.source.instance="+$instance),'-cp','"target/classes;target/runtime-libs/*"','cn.yingku.LocalServer' -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput "$projectRoot/.local/server.log" -RedirectStandardError "$projectRoot/.local/server-error.log"
Write-SourceServerRecord $local $process $instance
$process.Id | Set-Content "$projectRoot/.local/server.pid" -Encoding ASCII
$record=Read-SourceServerRecord $local
for($i=0;$i -lt 40;$i++){
 Start-Sleep -Milliseconds 500
 if($process.HasExited){throw 'Server exited. Check .local/server-error.log'}
 $response=Get-SourceServerResponse
 if(Test-SourceServerResponse $record $response){Write-Host 'MeTube is ready: http://127.0.0.1:8080/yingku/';return}
 if($null -ne $response){throw 'Unexpected web service responded during source startup.'}
}
throw 'Server startup timed out. Check .local/server-error.log'

}finally{$lifecycle.Dispose()}
