param([Parameter(Mandatory=$true)][string]$ImageRoot)
$ErrorActionPreference='Stop'
$original=(Resolve-Path -LiteralPath $ImageRoot).Path
# Reject a linked image root or ancestor before copying any candidate contents.
$parent=Get-Item -LiteralPath $original -Force
if(-not $parent.PSIsContainer){throw 'Expected a real private image directory.'}
while($null -ne $parent){
 if(-not ($parent.Attributes -band [IO.FileAttributes]::Directory) -or ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Expected a real private image directory.'}
 $parent=$parent.Parent
}
foreach($relative in @('runtime/bin/java.exe','app/yingku.jar','MeTube.exe','Diagnose-MeTube.cmd','DIAGNOSTICS.txt')){
 if(-not(Test-Path -LiteralPath (Join-Path $original $relative) -PathType Leaf)){throw 'Incomplete app image.'}
}
$root=Join-Path ([IO.Path]::GetTempPath()) ('metube-package-smoke-' + [guid]::NewGuid())
# Use BMP Chinese code points to keep this script ASCII-compatible under PS5.1/CP936.
$zh=[string][char]0x6D4B+[char]0x8BD5
$image=Join-Path $root ('MeTube '+$zh)
$java=Join-Path $image 'runtime/bin/java.exe'
$jar=Join-Path $image 'app/yingku.jar'
$exe=Join-Path $image 'MeTube.exe'
$first=Join-Path $root ($zh+' first library')
$backup=Join-Path $root ($zh+' backup')
$restored=Join-Path $root ($zh+' restored library')
$oldData=$env:METUBE_DATA_DIR
$oldWindow=$env:METUBE_NO_WINDOW
$oldClean=$env:METUBE_CLEAN_MODE
$completed=$false
# Detect the actual immutable marker rather than allowing a caller to mask the mode.
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[IO.Compression.ZipFile]::OpenRead((Join-Path $original 'app/yingku.jar'))
try{$cleanImage=$null -ne $archive.GetEntry('metube-clean-template.flag')}finally{$archive.Dispose()}
$startupArg=if($cleanImage){'--verify-clean-startup'}else{'--verify-full-startup'}
Write-Host "Private image startup verification: $startupArg"
function Invoke-PackagedStartup([string]$Data) {
 $env:METUBE_DATA_DIR=$Data
 $process=Start-Process -FilePath $exe -ArgumentList $startupArg -PassThru
 if(-not $process.WaitForExit(240000)){
  throw 'Packaged launcher did not exit normally within the diagnostic deadline.'
 }
 if($process.ExitCode -ne 0 -or -not(Test-Path -LiteralPath "$Data/.desktop-clean" -PathType Leaf)){
  # Only the launcher log is emitted; never print config.properties, client.ini or database files.
  $log=Join-Path $Data 'mysql/log/desktop.log'
  if(Test-Path -LiteralPath $log){
   Get-Content -LiteralPath $log -Tail 25 -Encoding UTF8 | Where-Object {$_ -match 'Startup failed:|MySQL identity probe:|shutdown was not confirmed|\u672a\u80fd\u6267\u884c|Local database stopped cleanly|Clean desktop shutdown'} | Write-Host
  }
  $serverLog=Join-Path $Data 'mysql/log/mysqld.err'
  if(Test-Path -LiteralPath $serverLog){
   # Report only standard server diagnostic codes, not file paths or raw error text.
   $codes=[regex]::Matches((Get-Content -LiteralPath $serverLog -Raw -Encoding UTF8),'MY-[0-9]{6}') | ForEach-Object {$_.Value} | Select-Object -Unique
   if($codes){Write-Host ('MySQL server diagnostic codes: ' + ($codes -join ', '))}
  }
  throw 'Packaged startup mode or ordered shutdown failed.'
 }
}
function Invoke-Backup([string[]]$Arguments) {
 & $java -cp $jar cn.yingku.OfflineBackup @Arguments
 if($LASTEXITCODE -ne 0){throw 'Packaged backup operation failed.'}
}
try {
 New-Item -ItemType Directory -Path $root | Out-Null
 # Test the actual packaged native launcher, MySQL options, Tomcat, and backup under
 # Chinese + space installation/data paths. Copy only the supplied private image.
 # Reject portable libraries and linked content before copying.
 if(Test-Path -LiteralPath (Join-Path $original 'data')){throw 'Use an unlaunched candidate image, not a portable library.'}
 $dirs=[System.Collections.Generic.Stack[string]]::new()
 $dirs.Push($original)
 while($dirs.Count){
  $dir=$dirs.Pop()
  foreach($entry in Get-ChildItem -LiteralPath $dir -Force){
   if(($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $entry.Name -in @('desktop.properties','.desktop.lock','.desktop-clean','client.ini','config.properties','ibdata1','mysql.ibd','manifest.sha256')){throw 'Unexpected linked or live-library entry in candidate image.'}
   if($entry.PSIsContainer){$dirs.Push($entry.FullName)}
  }
 }
 Copy-Item -LiteralPath $original -Destination $image -Recurse -Force
 $env:METUBE_NO_WINDOW='1'
 $env:METUBE_CLEAN_MODE=$null
 # First startup must avoid both occupied preferred ports without touching their owners.
 $listeners=@()
 try {
  foreach($port in @(8080,3307)){
   $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$port)
   $listeners+=,$listener
   $listener.ExclusiveAddressUse=$true
   $listener.Start()
  }
  $diagnostics=@(& $java -cp $jar cn.yingku.DesktopDiagnostics inspect $first)
  $diagCode=$LASTEXITCODE
  $diagnosticText=$diagnostics -join "\n"
  if($diagCode -ne 1 -or $diagnosticText -notmatch 'FRESH_OR_ABSENT' -or $diagnosticText -notmatch 'WEB_PORT_UNAVAILABLE: 8080' -or $diagnosticText -notmatch 'DATABASE_PORT_UNAVAILABLE: 3307' -or $diagnosticText.Contains($first) -or (Test-Path -LiteralPath $first)){throw 'Read-only packaged diagnostics did not report both occupied ports without creating a library.'}
  Invoke-PackagedStartup $first
  $state=[IO.File]::ReadAllLines((Join-Path $first 'desktop.properties'),[Text.Encoding]::ASCII)
  $preferredPorts=[ordered]@{'app.port'=8080;'db.port'=3307}
  foreach($key in $preferredPorts.Keys){
   $prefix=$key+'='
   $rows=@($state | Where-Object {$_.StartsWith($prefix,[StringComparison]::Ordinal)})
   if($rows.Count -ne 1 -or $rows[0].Substring($prefix.Length) -notmatch '^\d+$'){throw 'Missing selected port in fixture state.'}
   $selected=[int]$rows[0].Substring($prefix.Length)
   if($selected -eq $preferredPorts[$key] -or $selected -lt 1 -or $selected -gt 65535){throw 'Preferred-port collision was not avoided.'}
  }
  Write-Host 'Preferred web/database port collision fixture passed.'
 } finally {foreach($listener in $listeners){$listener.Stop()}}
 $file=Join-Path $first ('media/' + [char]0x5a92 + [char]0x4f53 + '.fixture')
 [IO.File]::WriteAllBytes($file,[byte[]](1,2,3,4,5))
 Invoke-Backup @('create',$first,$backup)
 Invoke-Backup @('verify',$backup)
 $diagnostic=@(& (Join-Path $image 'Diagnose-MeTube.cmd') backup $backup)
 if($LASTEXITCODE -ne 0 -or ($diagnostic -join "\n") -notmatch 'BACKUP_VERIFIED' -or ($diagnostic -join "\n").Contains($backup)){throw 'Packaged redacted backup diagnostic failed.'}
 $before=(Get-FileHash -LiteralPath "$backup/manifest.sha256" -Algorithm SHA256).Hash
 Invoke-Backup @('restore',$backup,$restored)
 Invoke-PackagedStartup $restored
 $copied=Join-Path $restored ('media/' + [char]0x5a92 + [char]0x4f53 + '.fixture')
 if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $copied -Algorithm SHA256).Hash){
  throw 'Restored fixture bytes differ.'
 }
 Invoke-Backup @('verify',$backup)
 if((Get-FileHash -LiteralPath "$backup/manifest.sha256" -Algorithm SHA256).Hash -ne $before){
  throw 'Original backup changed during restored startup.'
 }
 $completed=$true
 Write-Host 'Packaged smoke passed: Chinese + space install/data paths, preferred port collision, real first startup, empty-library API, orderly MySQL shutdown, backup, isolated restore, restart and immutable manifest.'
} finally {
 $env:METUBE_DATA_DIR=$oldData
 $env:METUBE_NO_WINDOW=$oldWindow
 $env:METUBE_CLEAN_MODE=$oldClean
 if($completed){Remove-Item -LiteralPath $root -Recurse -Force}
 else{Write-Host "Synthetic fixture retained for local diagnostics: $root"}
}
