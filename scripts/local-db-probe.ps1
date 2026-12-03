# Only an authenticated query against the expected physical datadir establishes readiness.
function Test-DatabaseDirectory([string]$Actual,[string]$Expected) {
 if ([string]::IsNullOrWhiteSpace($Actual)) { return $false }
 try {
  $a=[System.IO.Path]::GetFullPath($Actual.Replace('/','\')).TrimEnd('\')
  $e=[System.IO.Path]::GetFullPath($Expected.Replace('/','\')).TrimEnd('\')
  return $a.Equals($e,[StringComparison]::OrdinalIgnoreCase)
 } catch { return $false }
}
function Get-LocalMysqlArguments([string]$Client,[switch]$Bootstrap) {
 if ($Bootstrap) { '--no-defaults' }
 else { "--defaults-file=$Client" }
 '--no-login-paths'
 if ($Bootstrap) { '--skip-password' }
 '--protocol=TCP'; '--host=127.0.0.1'; '--port=3307'; '--user=root'
 '--default-character-set=utf8mb4'; '--connect-timeout=2'
}
# ASCII hex avoids the Windows native stdout code-page ambiguity.
function ConvertFrom-DatabaseIdentityRow([string[]]$Lines) {
 $rows=@($Lines | Where-Object {$_ -cmatch '^METUBE_DATADIR:'})
 if($rows.Count -ne 1){throw 'Missing or ambiguous MySQL identity response.'}
 $hex=$rows[0].Substring('METUBE_DATADIR:'.Length)
 if($hex.Length -eq 0 -or $hex.Length -gt 65536 -or ($hex.Length % 2) -ne 0 -or $hex -notmatch '^[0-9a-fA-F]+$'){throw 'Invalid MySQL identity encoding.'}
 $bytes=New-Object byte[] ($hex.Length / 2)
 for($i=0;$i -lt $bytes.Length;$i++){$bytes[$i]=[Convert]::ToByte($hex.Substring($i*2,2),16)}
 try{return [Text.UTF8Encoding]::new($false,$true).GetString($bytes)}catch{throw 'Invalid UTF-8 MySQL identity.'}
}
function Invoke-LocalMysqlProbe([string]$Mysql,[string[]]$Arguments) {
 $prior=$ErrorActionPreference
 $ErrorActionPreference='Continue'
 try {
  $lines=@(& $Mysql @Arguments --batch --skip-column-names --raw -e "SELECT CONCAT('METUBE_DATADIR:',HEX(CONVERT(@@datadir USING utf8mb4)))" 2>$null)
  if ($LASTEXITCODE -ne 0) { return $null }
  return ConvertFrom-DatabaseIdentityRow $lines
 } finally { $ErrorActionPreference=$prior }
}
function Get-LocalDatabaseMode([string]$Mysql,[string]$LocalRoot,[switch]$AllowBootstrap) {
 $client=Join-Path $LocalRoot 'mysql-client.ini'
 if (-not (Test-Path -LiteralPath $client -PathType Leaf)) { throw 'Local MySQL credentials are missing.' }
 $expected=Join-Path $LocalRoot 'mysql/data'
 $configured=Invoke-LocalMysqlProbe $Mysql @(Get-LocalMysqlArguments $client)
 if ($null -ne $configured) {
  if (-not (Test-DatabaseDirectory $configured $expected)) { throw 'Port 3307 belongs to a different database directory.' }
  return 'configured'
 }
 if ($AllowBootstrap) {
  if (-not (Test-Path -LiteralPath (Join-Path $LocalRoot 'setup-pending.json') -PathType Leaf)) {
   throw 'Passwordless bootstrap requires a pending setup journal.'
  }
  $fresh=Invoke-LocalMysqlProbe $Mysql @(Get-LocalMysqlArguments $client -Bootstrap)
  if ($null -ne $fresh) {
   if (-not (Test-DatabaseDirectory $fresh $expected)) { throw 'Port 3307 belongs to a different database directory.' }
   return 'bootstrap'
  }
 }
 return 'unavailable'
}
function Test-LocalMysqlPort {
 $socket=New-Object System.Net.Sockets.TcpClient
 try { return ($socket.ConnectAsync('127.0.0.1',3307).Wait(700) -and $socket.Connected) }
 catch { return $false } finally { $socket.Dispose() }
}
