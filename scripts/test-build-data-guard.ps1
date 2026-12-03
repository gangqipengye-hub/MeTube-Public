$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/protect-build-data.ps1"
$root = Join-Path ([System.IO.Path]::GetTempPath()) ('metube-build-guard-' + [guid]::NewGuid())
$previous = $env:METUBE_DATA_DIR
function Assert-Blocked([scriptblock]$Action) {
  $blocked = $false
  try { & $Action } catch { $blocked = $true }
  if (-not $blocked) { throw 'Expected build cleanup to be refused.' }
}
try {
  $env:METUBE_DATA_DIR = $null
  New-Item -ItemType Directory -Path "$root/target/classes" -Force | Out-Null
  Set-Content -LiteralPath "$root/target/classes/fixture.txt" -Value 'ordinary build fixture'
  Assert-NoDesktopDataInTarget $root
  foreach ($variant in @('desktop','desktop-clean')) {
    $data = "$root/target/$variant/image/MeTube/data"
    New-Item -ItemType Directory -Path $data -Force | Out-Null
    Set-Content -LiteralPath "$data/keep.txt" -Value 'private fixture'
    Assert-Blocked { Assert-NoDesktopDataInTarget $root }
    if (-not (Test-Path -LiteralPath "$data/keep.txt")) { throw 'Guard altered fixture.' }
    Remove-Item -LiteralPath $data -Recurse
  }
  $custom = "$root/target/custom"
  New-Item -ItemType Directory -Path "$custom/mysql/data" -Force | Out-Null
  Assert-Blocked { Assert-NoDesktopDataInTarget $root }
  Remove-Item -LiteralPath "$custom/mysql/data"
  Set-Content -LiteralPath "$custom/desktop.properties" -Value 'synthetic private state'
  Assert-Blocked { Assert-NoDesktopDataInTarget $root }
  Remove-Item -LiteralPath "$custom/desktop.properties"
  $env:METUBE_DATA_DIR = "$root/target/future-library"
  Assert-Blocked { Assert-NoDesktopDataInTarget $root }
  $env:METUBE_DATA_DIR = "$root/target-sibling"
  Assert-NoDesktopDataInTarget $root
  Write-Host 'Build data guard fixture passed (normal, both portable layouts, MySQL, state and explicit override).'
} finally {
  $env:METUBE_DATA_DIR = $previous
  if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force }
}
