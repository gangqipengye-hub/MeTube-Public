# Parse every top-level PowerShell script without executing it.
param()
$ErrorActionPreference = 'Stop'
$files = @(Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.ps1' -File | Sort-Object Name)
if ($files.Count -lt 1) { throw 'No PowerShell scripts found.' }
$failed = 0
$utf8 = New-Object System.Text.UTF8Encoding($false,$true)
function Test-ScriptEncoding([byte[]]$Bytes) {
  if ($Bytes.Length -ge 3 -and $Bytes[0] -eq 239 -and $Bytes[1] -eq 187 -and $Bytes[2] -eq 191) {
    try { $null = $utf8.GetString($Bytes,3,$Bytes.Length-3); return $true } catch { return $false }
  }
  foreach ($b in $Bytes) { if ($b -gt 127 -or $b -eq 0) { return $false } }
  return $true
}
# Exercise the byte guard with an actual CP936-sensitive character, independent of runner locale.
$fixture = $utf8.GetBytes([string][char]0x53F0 + '</name>')
if ((Test-ScriptEncoding $fixture) -or -not (Test-ScriptEncoding ([byte[]](@(239,187,191)+$fixture))) -or -not (Test-ScriptEncoding ([byte[]]@(65,13,10))) -or (Test-ScriptEncoding ([byte[]]@(239,187,191,255)))) {
  throw 'PowerShell encoding guard self-test failed.'
}
foreach ($file in $files) {
  if (-not (Test-ScriptEncoding ([IO.File]::ReadAllBytes($file.FullName)))) {
    $failed++
    Write-Host ($file.Name + ': expected ASCII or valid UTF-8 with BOM (Windows PowerShell 5.1 compatibility)')
    continue
  }
  $tokens = $null
  $errors = $null
  $null = [System.Management.Automation.Language.Parser]::ParseFile($file.FullName, [ref]$tokens, [ref]$errors)
  foreach ($err in $errors) {
    $failed++
    Write-Host ('{0}:{1}:{2}: {3}' -f $file.Name, $err.Extent.StartLineNumber, $err.Extent.StartColumnNumber, $err.ErrorId)
  }
}
if ($failed -gt 0) { throw ('PowerShell syntax check failed: {0} parser/encoding error(s) in {1} scripts.' -f $failed,$files.Count) }
Write-Host ('PowerShell AST syntax passed: {0} scripts; PowerShell {1}.' -f $files.Count,$PSVersionTable.PSVersion)
