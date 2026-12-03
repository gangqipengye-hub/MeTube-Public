$ErrorActionPreference='Stop'
$OutputEncoding=New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding=$OutputEncoding
$projectRoot=Split-Path $PSScriptRoot -Parent
$mysql=Join-Path $projectRoot '.tools/mysql-8.4.8-winx64/bin/mysql.exe'
$client=Join-Path $projectRoot '.local/mysql-client.ini'
if(-not (Test-Path -LiteralPath $client)){throw 'Local MySQL configuration is missing. Run setup.ps1 first.'}
. "$PSScriptRoot/local-db-probe.ps1"
if((Get-LocalDatabaseMode $mysql (Join-Path $projectRoot '.local')) -ne 'configured'){throw 'Migration requires the authenticated local database identity.'}
$arguments=@(Get-LocalMysqlArguments $client)
foreach($migration in (Get-ChildItem -LiteralPath "$projectRoot/database/migrations" -Filter '*.sql' | Sort-Object Name)){
 Get-Content -Raw -Encoding utf8 -LiteralPath $migration.FullName | & $mysql @arguments
 if($LASTEXITCODE -ne 0){throw "Database migration failed: $($migration.Name)"}
}
Write-Host 'MeTube database migrations are ready.'
