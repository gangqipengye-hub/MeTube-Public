# Supports Windows PowerShell 5.1 and PowerShell 7. No changes to existing media or assets.
param([switch]$SkipBuild)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
 . "$PSScriptRoot/source-server-identity.ps1"
$local=Join-Path $root '.local'
$existing=Get-SourceServerResponse
if($null -ne $existing){
 Assert-SourceServerResponse $local $existing
 $body=$existing.Content | ConvertFrom-Json
 if($body.cleanMode -ne $true){throw 'MeTube is running in ordinary mode. Close it safely before starting clean preview.'}
 Write-Host 'Clean preview is already running.'
 return
}
if(Test-SourceWebPort){throw 'Port 8080 is occupied by an unconfirmed service.'}
$prior=$env:METUBE_CLEAN_MODE
try {
 $env:METUBE_CLEAN_MODE='1'
 if(-not (Test-Path "$root/.local/initialized")){
  & "$PSScriptRoot/setup.ps1"
 }
 if(-not $SkipBuild){
  Push-Location $root
  try {
   & npm --prefix ui ci
   if($LASTEXITCODE -ne 0){throw 'npm ci failed.'}
   & npm --prefix ui run build
   if($LASTEXITCODE -ne 0){throw 'Frontend build failed.'}
  } finally {Pop-Location}
 }
 & "$PSScriptRoot/start.ps1" -SkipBuild:$SkipBuild
 $ready=Get-SourceServerResponse
 Assert-SourceServerResponse $local $ready
 if(($ready.Content | ConvertFrom-Json).cleanMode -ne $true){throw 'Server is not in clean preview mode. Do not use it as a clean preview.'}
 Write-Host 'Clean preview is ready. Imported local video and audio remain available.'
} finally {
 $env:METUBE_CLEAN_MODE=$prior
}
