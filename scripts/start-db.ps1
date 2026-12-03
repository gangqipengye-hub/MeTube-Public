param([switch]$Bootstrap)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$localRoot=Join-Path $projectRoot '.local'
$ini=Join-Path $localRoot 'mysql/my.ini'
if(-not (Test-Path -LiteralPath $ini)){throw 'Run scripts/setup.ps1 first.'}
. "$PSScriptRoot/local-db-probe.ps1"
$OutputEncoding=New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding=$OutputEncoding
if($Bootstrap){
 if(-not (Test-Path -LiteralPath "$localRoot/setup-pending.json" -PathType Leaf) -or (Test-Path -LiteralPath "$localRoot/initialized")){
  throw 'Bootstrap is only available during a pending first-run setup.'
 }
}elseif(-not (Test-Path -LiteralPath "$localRoot/initialized")){
 throw 'Setup has not completed. Run setup.ps1 before starting MeTube.'
}
$mysql=Join-Path $projectRoot '.tools/mysql-8.4.8-winx64/bin/mysql.exe'
$mode=Get-LocalDatabaseMode $mysql $localRoot -AllowBootstrap:$Bootstrap
if($mode -ne 'unavailable'){Write-Host 'Verified local MySQL is ready on 127.0.0.1:3307';return}
if(Test-LocalMysqlPort){throw 'Port 3307 is occupied or the database is still starting. Refusing to use an unverified service.'}
$exe=Join-Path $projectRoot '.tools/mysql-8.4.8-winx64/bin/mysqld.exe'
$databaseTemp=Join-Path $localRoot 'mysql/tmp'
New-Item -ItemType Directory -Path $databaseTemp -Force | Out-Null
# Quote both paths for Start-Process, including project directories containing spaces.
$p=Start-Process -FilePath $exe -ArgumentList ('--defaults-file="' + $ini + '"'),('--tmpdir="' + $databaseTemp + '"'),'--console' -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput "$localRoot/mysql/stdout.log" -RedirectStandardError "$localRoot/mysql/stderr.log"
$p.Id | Set-Content "$localRoot/mysql.pid" -Encoding ASCII
for($i=0;$i -lt 40;$i++){
 Start-Sleep -Milliseconds 500
 if($p.HasExited){throw 'MySQL exited; inspect .local/mysql/stderr.log'}
 $mode=Get-LocalDatabaseMode $mysql $localRoot -AllowBootstrap:$Bootstrap
 if($mode -ne 'unavailable' -and -not $p.HasExited){Write-Host 'Verified local MySQL is ready on 127.0.0.1:3307';return}
}
throw 'MySQL startup timed out without authenticated identity verification. Inspect .local/mysql/stderr.log.'
