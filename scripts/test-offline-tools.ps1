#requires -Version 5.1
# Test the actual prepare-tools script in an isolated synthetic cache.
$ErrorActionPreference='Stop'
$root=Join-Path ([IO.Path]::GetTempPath()) ('metube-offline-fixture-'+[guid]::NewGuid().ToString('N'))
$prior=$env:METUBE_CANDIDATE_OFFLINE
$script:networkCalls=0
function Invoke-WebRequest {
 $script:networkCalls++
 throw 'Unexpected network operation in offline fixture.'
}
function Assert-Refused([string]$Expected){
 $refused=$false
 try{& (Join-Path $root 'scripts/prepare-tools.ps1')}catch{
  if($_.Exception.Message -notlike ('*Offline tool cache is incomplete: '+$Expected+'*')){throw}
  $refused=$true
 }
 if(-not $refused -or $script:networkCalls -ne 0){throw 'Offline tool preparation did not refuse incomplete cache.'}
}
try{
 New-Item -ItemType Directory -Path (Join-Path $root 'scripts') | Out-Null
 Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'prepare-tools.ps1') -Destination (Join-Path $root 'scripts/prepare-tools.ps1')
 $env:METUBE_CANDIDATE_OFFLINE='1'
 Assert-Refused 'apache-maven-3.9.11/bin/mvn.cmd'
 $maven=Join-Path $root '.tools/apache-maven-3.9.11/bin'
 New-Item -ItemType Directory -Path $maven -Force | Out-Null
 [IO.File]::WriteAllText((Join-Path $maven 'mvn.cmd'),'synthetic fixture')
 Assert-Refused 'mysql-8.4.8-winx64/bin/mysqld.exe'
 $mysql=Join-Path $root '.tools/mysql-8.4.8-winx64'
 New-Item -ItemType Directory -Path (Join-Path $mysql 'bin'),(Join-Path $mysql 'share/english') -Force | Out-Null
 [IO.File]::WriteAllText((Join-Path $mysql 'bin/mysqld.exe'),'synthetic fixture')
 [IO.File]::WriteAllText((Join-Path $mysql 'share/english/errmsg.sys'),'synthetic fixture')
 & (Join-Path $root 'scripts/prepare-tools.ps1')
 if($script:networkCalls -ne 0){throw 'Complete offline fixture attempted network.'}
 Write-Host 'Offline tools fixture passed: missing Maven, missing MySQL, complete cache; zero network calls.'
}finally{
 $env:METUBE_CANDIDATE_OFFLINE=$prior
 if(Test-Path -LiteralPath $root){Remove-Item -LiteralPath $root -Recurse -Force}
}
