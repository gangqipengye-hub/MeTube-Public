$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$toolsRoot=Join-Path $projectRoot '.tools'
New-Item -ItemType Directory -Force -Path $toolsRoot | Out-Null
$lock=[System.IO.File]::Open((Join-Path $toolsRoot 'prepare.lock'),[System.IO.FileMode]::OpenOrCreate,[System.IO.FileAccess]::ReadWrite,[System.IO.FileShare]::None)
try {
# Offline candidate mode must never silently fall back to a network download.
if($env:METUBE_CANDIDATE_OFFLINE -eq '1'){
 foreach($relative in @('apache-maven-3.9.11/bin/mvn.cmd','mysql-8.4.8-winx64/bin/mysqld.exe')){
  if(-not(Test-Path -LiteralPath (Join-Path $toolsRoot $relative) -PathType Leaf)){throw ('Offline tool cache is incomplete: '+$relative)}
 }
}
if(-not (Test-Path "$toolsRoot/apache-maven-3.9.11/bin/mvn.cmd")){
 $urls=@(
  'https://repo.maven.apache.org/maven2/org/apache/maven/apache-maven/3.9.11/apache-maven-3.9.11-bin.zip',
  'https://archive.apache.org/dist/maven/maven-3/3.9.11/binaries/apache-maven-3.9.11-bin.zip'
 )
 $verified=$false
 foreach($url in $urls){
  try{
   Remove-Item -LiteralPath "$toolsRoot/maven.zip","$toolsRoot/maven.zip.sha512" -Force -ErrorAction SilentlyContinue
   Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile "$toolsRoot/maven.zip" -TimeoutSec 120
   Invoke-WebRequest -UseBasicParsing -Uri ($url + '.sha512') -OutFile "$toolsRoot/maven.zip.sha512" -TimeoutSec 30
   $expected=((Get-Content -Raw -Encoding ASCII -LiteralPath "$toolsRoot/maven.zip.sha512").Trim() -split '\s+')[0]
   $actual=(Get-FileHash -LiteralPath "$toolsRoot/maven.zip" -Algorithm SHA512).Hash
   if($expected -notmatch '^[a-fA-F0-9]{128}$' -or $actual -ne $expected){throw 'Maven archive checksum mismatch.'}
   $verified=$true;break
  }catch{
   Write-Warning "Maven download/verification failed at $url : $($_.Exception.Message)"
   Remove-Item -LiteralPath "$toolsRoot/maven.zip","$toolsRoot/maven.zip.sha512" -Force -ErrorAction SilentlyContinue
  }
 }
 if(-not $verified){throw 'No official Maven source returned a verified archive.'}
 Expand-Archive -LiteralPath "$toolsRoot/maven.zip" -DestinationPath $toolsRoot -Force
}
$mysqlRoot=Join-Path $toolsRoot 'mysql-8.4.8-winx64'
if(-not (Test-Path "$mysqlRoot/bin/mysqld.exe")){
 Invoke-WebRequest 'https://cdn.mysql.com/archives/mysql-8.4/mysql-8.4.8-winx64.zip' -OutFile "$toolsRoot/mysql.zip"
 Expand-Archive -LiteralPath "$toolsRoot/mysql.zip" -DestinationPath $toolsRoot -Force
}
# The source distribution does not redistribute MySQL's binary message catalogue.
# A complete, independently obtained portable runtime must supply its own files.
# Prefer the self-provided runtime instructions in docs/release/source-only-build.md.
if(-not (Test-Path "$mysqlRoot/share/english/errmsg.sys")){
 throw 'The optional portable MySQL runtime is incomplete: share/english/errmsg.sys is missing. Obtain a complete official matching-version runtime, or follow docs/release/source-only-build.md with an independently installed MySQL server. No database has been opened.'
}

Write-Host 'Portable tools prepared without opening a database.'
} finally { $lock.Dispose() }
