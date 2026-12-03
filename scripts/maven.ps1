param([Parameter(ValueFromRemainingArguments=$true)][string[]]$MavenArgs)
$ErrorActionPreference='Stop'
# Only the isolated candidate runner opts into this mode; normal developer behavior is unchanged.
if($env:METUBE_CANDIDATE_OFFLINE -eq '1' -and $MavenArgs -notcontains '--offline' -and $MavenArgs -notcontains '-o'){$MavenArgs=@('--offline')+@($MavenArgs)}
$projectRoot=Split-Path $PSScriptRoot -Parent
if ($MavenArgs -contains 'clean') {
 . "$PSScriptRoot/protect-build-data.ps1"
 Assert-NoDesktopDataInTarget $projectRoot
}
if (-not $env:JAVA_HOME) { $env:JAVA_HOME='C:\Program Files\Java\jdk-17' }
if (-not (Test-Path "$env:JAVA_HOME/bin/java.exe")) { throw 'Set JAVA_HOME to a JDK 17+ installation.' }
$maven=Join-Path $projectRoot '.tools/apache-maven-3.9.11/bin/mvn.cmd'
if (-not (Test-Path $maven)) { throw 'Run scripts/setup.ps1 first.' }
Push-Location $projectRoot
try { & $maven "-Dmaven.repo.local=$projectRoot/.tools/repository" @MavenArgs; if($LASTEXITCODE -ne 0){throw "Maven failed: $LASTEXITCODE"} } finally {Pop-Location}
