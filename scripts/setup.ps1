$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$toolsRoot=Join-Path $projectRoot '.tools'
$localRoot=Join-Path $projectRoot '.local'
New-Item -ItemType Directory -Force -Path $toolsRoot,$localRoot,"$localRoot/mysql" | Out-Null
. "$PSScriptRoot/setup-state.ps1"
. "$PSScriptRoot/local-db-probe.ps1"
$OutputEncoding=New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding=$OutputEncoding
$setupLock=[System.IO.File]::Open((Join-Path $localRoot 'setup.lock'),[System.IO.FileMode]::OpenOrCreate,[System.IO.FileAccess]::ReadWrite,[System.IO.FileShare]::None)
try {
$alreadyInitialized=Test-Path -LiteralPath "$localRoot/initialized"
if($alreadyInitialized){Assert-SetupInitialized $localRoot}
else{$journal=Get-SetupJournal $localRoot}
& "$PSScriptRoot/prepare-tools.ps1"
$mysqlRoot=Join-Path $toolsRoot 'mysql-8.4.8-winx64'
if($alreadyInitialized){
 Write-Host 'Local environment is already initialized; required tools are present.'
 return
}
$mysqlUnix=$mysqlRoot.Replace('\','/')
$dataUnix="$localRoot/mysql/data".Replace('\','/')
Write-SetupSettings $projectRoot $journal
Write-SetupFile "$localRoot/mysql/my.ini" @"
[mysqld]
basedir="$mysqlUnix"
datadir="$dataUnix"
port=3307
bind-address=127.0.0.1
mysqlx=0
character-set-server=utf8mb4
collation-server=utf8mb4_0900_ai_ci
max_allowed_packet=64M
"@
if(-not (Test-Path -LiteralPath "$localRoot/mysql/data/mysql" -PathType Container)){
 if(Test-LocalMysqlPort){throw 'Port 3307 is occupied. No database has been initialized.'}
 if((Test-Path -LiteralPath "$localRoot/mysql/data") -and @(Get-ChildItem -LiteralPath "$localRoot/mysql/data" -Force).Count -gt 0){
  throw 'Incomplete MySQL data directory. Preserve it for recovery; setup will not erase it.'
 }
 & "$mysqlRoot/bin/mysqld.exe" "--defaults-file=$localRoot/mysql/my.ini" --initialize-insecure --console
 if($LASTEXITCODE -ne 0){throw 'MySQL initialization failed. Preserve the pending setup journal and database directory.'}
}
& "$PSScriptRoot/start-db.ps1" -Bootstrap
$mysql=Join-Path $mysqlRoot 'bin/mysql.exe'
$client=Join-Path $localRoot 'mysql-client.ini'
$mode=Get-LocalDatabaseMode $mysql $localRoot -AllowBootstrap
if($mode -eq 'unavailable'){throw 'Could not verify local database identity.'}
$arguments=if($mode -eq 'bootstrap'){@(Get-LocalMysqlArguments $client -Bootstrap)}else{@(Get-LocalMysqlArguments $client)}
# Reuse the same passwords after an interrupted bootstrap. Never print SQL containing them.
$bootstrap="CREATE DATABASE IF NOT EXISTS media_platform CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci; CREATE USER IF NOT EXISTS 'yingku'@'127.0.0.1' IDENTIFIED BY '$($journal.app)'; ALTER USER 'yingku'@'127.0.0.1' IDENTIFIED BY '$($journal.app)'; GRANT SELECT,INSERT,UPDATE,DELETE ON media_platform.* TO 'yingku'@'127.0.0.1'; ALTER USER 'root'@'localhost' IDENTIFIED BY '$($journal.root)';"
$prior=$ErrorActionPreference
$ErrorActionPreference='Continue'
try {
 $bootstrap | & $mysql @arguments 2>&1 | Out-Null
 $code=$LASTEXITCODE
} finally { $ErrorActionPreference=$prior }
if($code -ne 0){throw 'Database account initialization failed. Pending setup journal has been retained; retry setup.'}
if((Get-LocalDatabaseMode $mysql $localRoot) -ne 'configured'){throw 'Root account verification failed. Setup remains pending.'}
$arguments=@(Get-LocalMysqlArguments $client)
Get-Content -Raw -Encoding UTF8 -LiteralPath "$projectRoot/database.sql" | & $mysql @arguments
if($LASTEXITCODE -ne 0){throw 'Database schema import failed. Setup remains pending.'}
& "$PSScriptRoot/migrate.ps1"
Assert-SetupInitialized $localRoot
Write-SetupFile "$localRoot/initialized" 'initialized'
Remove-Item -LiteralPath "$localRoot/setup-pending.json"
Write-Host 'Local MySQL setup complete; credentials stay in .local (Git ignored).'
} finally { $setupLock.Dispose() }
