# Private first-run state. Never regenerate credentials for an unrecognized datadir.
function New-LocalPassword {
 $bytes=New-Object byte[] 24
 $rng=[System.Security.Cryptography.RandomNumberGenerator]::Create()
 try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
 return [BitConverter]::ToString($bytes).Replace('-','').ToLowerInvariant()
}
function Write-SetupFile([string]$Path,[string]$Content) {
 $temp=Join-Path (Split-Path $Path -Parent) ('.setup-write-' + [guid]::NewGuid())
 try {
  [System.IO.File]::WriteAllText($temp,$Content,(New-Object System.Text.UTF8Encoding($false)))
  if ([System.IO.File]::Exists($Path)) { [System.IO.File]::Replace($temp,$Path,[NullString]::Value) }
  else { [System.IO.File]::Move($temp,$Path) }
 } finally {
  if ([System.IO.File]::Exists($temp)) { [System.IO.File]::Delete($temp) }
 }
}
function Get-SetupJournal([string]$LocalRoot) {
 $path=Join-Path $LocalRoot 'setup-pending.json'
 $data=Join-Path $LocalRoot 'mysql/data'
 if (Test-Path -LiteralPath $path) {
  $journal=Get-Content -LiteralPath $path -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($journal.version -ne 1 -or $journal.root -cnotmatch '^[a-f0-9]{48}$' -or $journal.app -cnotmatch '^[a-f0-9]{48}$') {
   throw 'Invalid setup journal. Preserve .local and seek recovery assistance.'
  }
  return $journal
 }
 if ((Test-Path -LiteralPath (Join-Path $LocalRoot 'mysql-client.ini')) -or
     (Test-Path -LiteralPath (Join-Path $LocalRoot 'application.properties')) -or
     ((Test-Path -LiteralPath $data) -and @(Get-ChildItem -LiteralPath $data -Force).Count -gt 0)) {
  throw 'Existing unrecognized database/setup files. Preserve .local and do not regenerate credentials or initialize again.'
 }
 $journal=[pscustomobject]@{version=1;root=(New-LocalPassword);app=(New-LocalPassword)}
 Write-SetupFile $path ($journal | ConvertTo-Json -Compress)
 return $journal
}
function ConvertTo-JavaProperty([string]$Value) {
 $result=New-Object System.Text.StringBuilder
 foreach ($ch in $Value.ToCharArray()) {
  if ([int]$ch -lt 32 -or [int]$ch -gt 126 -or $ch -eq '\') {
   [void]$result.Append(('\u{0:x4}' -f [int]$ch))
  } else { [void]$result.Append($ch) }
 }
 return $result.ToString()
}
function Write-SetupSettings([string]$ProjectRoot,$Journal) {
 $local=Join-Path $ProjectRoot '.local'
 $media=ConvertTo-JavaProperty ((Join-Path $ProjectRoot 'media').Replace('\','/'))
 $client=@"
[client]
host=127.0.0.1
port=3307
user=root
password=$($Journal.root)
protocol=TCP
"@
 $settings=@"
db.url=jdbc:mysql://127.0.0.1:3307/media_platform?useUnicode=true&characterEncoding=UTF-8&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true&useSSL=false
db.username=yingku
db.password=$($Journal.app)
media.root=$media
"@
 Write-SetupFile (Join-Path $local 'mysql-client.ini') ($client + [Environment]::NewLine)
 Write-SetupFile (Join-Path $local 'application.properties') ($settings + [Environment]::NewLine)
}
function Assert-SetupInitialized([string]$LocalRoot) {
 foreach ($name in @('mysql-client.ini','application.properties','mysql/my.ini','mysql/data/mysql')) {
  if (-not (Test-Path -LiteralPath (Join-Path $LocalRoot $name))) {
   throw 'Initialized library is incomplete. Preserve .local and restore the missing files; do not reinitialize.'
  }
 }
}
