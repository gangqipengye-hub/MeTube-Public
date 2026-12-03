#requires -Version 5.1
# Materialize exact existing license/notice bytes; missing upstream texts remain review findings.
param([Parameter(Mandatory=$true)][string]$AppRoot,[switch]$Write)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$app=(Resolve-Path -LiteralPath $AppRoot).Path
# Refuse linked entries before traversing or materializing notice evidence.
function Assert-NoticePath([string]$Path){
 $item=Get-Item -LiteralPath $Path -Force
 if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked notice input or output.'}
 $parent=if($item.PSIsContainer){$item.Parent}else{$item.Directory}
 while($null -ne $parent){
  if($parent.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked notice directory ancestor.'}
  $parent=$parent.Parent
 }
}
function Assert-NoticeTree([string]$Path){
 Assert-NoticePath $Path
 $pending=[Collections.Generic.Stack[string]]::new()
 $pending.Push($Path)
 $count=0
 while($pending.Count){
  foreach($item in Get-ChildItem -LiteralPath ($pending.Pop()) -Force){
   if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked notice tree entry.'}
   if($item.PSIsContainer){$pending.Push($item.FullName)}else{$count++}
  }
 }
 return $count
}
Assert-NoticePath $app
if($Write){
 $expected=(Resolve-Path -LiteralPath (Join-Path $root 'target/desktop-clean/input')).Path
 if($app -ne $expected){throw 'Notice writes are restricted to fresh clean staging.'}
}
$published=Join-Path $app 'notices/collected'
Assert-NoticePath (Join-Path $app 'notices')
$base=$published
$staging=$null
try{
 if($Write){
  if(Test-Path -LiteralPath $published){throw 'Notice collection must not already exist.'}
  # Keep incomplete files beside the input tree so they cannot enter the app image.
  $pending=Join-Path (Split-Path $app -Parent) ('notice-staging-'+[guid]::NewGuid().ToString('N'))
  $staging=(New-Item -ItemType Directory -Path $pending).FullName
  $base=$staging
 }else{
  $null=Assert-NoticeTree $base
 }
 $indexPath=Join-Path $base 'index.json'
 if(-not ('System.IO.Compression.ZipFile' -as [type])){Add-Type -AssemblyName System.IO.Compression.FileSystem}
 . (Join-Path $PSScriptRoot 'runtime-license-evidence.ps1')
 $records=[Collections.Generic.List[object]]::new()
 $missing=[Collections.Generic.List[string]]::new()
 function Add-Notice([string]$Relative,[string]$Source,[byte[]]$Bytes,[string]$Kind='material_candidate'){
  if($Kind -notin @('material_candidate','license_or_attribution_candidate','root_about_candidate')){throw 'Invalid evidence candidate kind.'}
  if($Relative -notmatch '^[A-Za-z0-9_.+-]+(?:/[A-Za-z0-9_.+-]+)*$' -or $Relative -match '(?:^|/)\.{1,2}(?:/|$)' -or -not $Bytes.Length){throw 'Invalid notice record.'}
  $file=Join-Path $base $Relative
  $hash=[Security.Cryptography.SHA256]::Create()
  try{$digest=[BitConverter]::ToString($hash.ComputeHash($Bytes)).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
  if($Write){
   New-Item -ItemType Directory -Path (Split-Path $file -Parent) -Force | Out-Null
   Assert-NoticePath (Split-Path $file -Parent)
   if(Test-Path -LiteralPath $file){throw 'Duplicate notice output.'}
   [IO.File]::WriteAllBytes($file,$Bytes)
  }
  Assert-NoticePath $file
  $item=Get-Item -LiteralPath $file
  if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -ne $Bytes.Length -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $digest){throw ('Readable notice mismatch: '+$Relative)}
  $records.Add([ordered]@{path=$Relative;source=$Source;bytes=$Bytes.Length;sha256=$digest;kind=$Kind})
 }
 foreach($jar in Get-ChildItem -LiteralPath (Join-Path $app 'lib') -Filter '*.jar' -File | Sort-Object Name){
  if($jar.Name -notmatch '^[A-Za-z0-9_.+-]+\.jar$'){throw 'Unexpected JAR filename.'}
  Assert-NoticePath $jar.FullName
  $zip=[IO.Compression.ZipFile]::OpenRead($jar.FullName)
  try{
   $scan=Get-JarNoticeEvidence $zip
   # about.html is review evidence, not a substitute for a full license or NOTICE.
   if(-not @($scan.candidates | Where-Object {$_.kind -eq 'license_or_attribution_candidate'}).Count){$missing.Add('jar:'+ $jar.Name)}
   $i=0
   foreach($entry in $scan.candidates){
    $i++
    Add-Notice ('maven/'+$jar.Name+'/'+('{0:D3}.txt' -f $i)) ($jar.Name+'!/'+$entry.entry) $entry.content $entry.kind
   }
  }finally{$zip.Dispose()}
 }
 foreach($name in @('THIRD-PARTY-NOTICES.md','dependency-licenses.md','clean-preview.md','quickstart-and-demo.md','offline-backup.md','setup-recovery.md','shared-video-storage.md')){
  $original=if($name -eq 'THIRD-PARTY-NOTICES.md'){Join-Path $root $name}else{Join-Path $root ('docs/release/'+$name)}
  $staged=Join-Path $app ('notices/'+$name)
  Assert-NoticePath $staged
  if((Get-FileHash -LiteralPath $original -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $staged -Algorithm SHA256).Hash){throw ('Staged notice document differs: '+$name)}
 }
 $static=Join-Path $app 'webapp/static'
 foreach($family in @('noto-sans-sc','noto-serif-sc','titan-one','jetbrains-mono')){
  $relative='fonts/'+$family+'/OFL.txt'
  Assert-NoticePath (Join-Path $static $relative)
  Add-Notice $relative ('webapp/static/'+$relative) ([IO.File]::ReadAllBytes((Join-Path $static $relative)))
 }
 foreach($name in @('react-MIT.txt','react-dom-MIT.txt','three-MIT.txt','react-bits-LICENSE.md')){
  Assert-NoticePath (Join-Path $static ('licenses/'+$name))
  Add-Notice ('frontend/'+$name) ('webapp/static/licenses/'+$name) ([IO.File]::ReadAllBytes((Join-Path $static ('licenses/'+$name))))
 }
 foreach($name in @('LICENSE','README')){
  Assert-NoticePath (Join-Path $app ('mysql/'+$name))
  Add-Notice ('mysql/'+$name+'.txt') ('mysql/'+$name) ([IO.File]::ReadAllBytes((Join-Path $app ('mysql/'+$name))))
 }
 # Capture actual npm notice files, not generated license claims. Include the build-tool
 # root esbuild license as context for the platform binary; do not ship the binary here.
 foreach($package in @('react','react-dom','scheduler','three','esbuild')){
  $directory=Join-Path $root ('ui/node_modules/'+$package)
  $packageFile=Join-Path $directory 'package.json'
  if(-not(Test-Path -LiteralPath $packageFile -PathType Leaf)){throw ('Missing installed package: '+$package)}
  Assert-NoticePath $packageFile
  $metadata=[IO.File]::ReadAllText($packageFile) | ConvertFrom-Json
  if($metadata.name -cne $package -or [string]::IsNullOrWhiteSpace([string]$metadata.version)){throw ('Unexpected installed package identity: '+$package)}
  $slug=$package.Replace('@','').Replace('/','-')
  $entries=@(Get-ChildItem -LiteralPath $directory -File | Where-Object {$_.Name -match '^(?i:LICENSE|NOTICE|COPYING)(?:[._-].*)?$'} | Sort-Object Name)
  if(-not $entries.Count){$missing.Add('npm:'+$package+'@'+$metadata.version)}
  $i=0
  foreach($entry in $entries){
   $i++
   Assert-NoticePath $entry.FullName
   Add-Notice ('npm/'+$slug+'/'+('{0:D3}.txt' -f $i)) ($package+'@'+$metadata.version+'/'+$entry.Name) ([IO.File]::ReadAllBytes($entry.FullName))
  }
 }
 $hlsReport=Join-Path $app 'notices/hls-provenance.json'
 Assert-NoticePath $hlsReport
 $hls=[IO.File]::ReadAllText($hlsReport) | ConvertFrom-Json
 $hlsHash=(Get-FileHash -LiteralPath (Join-Path $static 'vendor/hls.min.js') -Algorithm SHA256).Hash
 if($hls.schemaVersion -ne 1 -or $hls.publicationApproved -ne $false -or $hls.version -ne '1.5.17' -or $hls.exactByteMatch -ne $true -or $hls.local.sha256 -ne $hlsHash -or $hls.upstream.sha256 -ne $hlsHash){throw 'HLS notice provenance mismatch.'}
 $hasLicense=$false
 $seen=@{}
 foreach($notice in $hls.noticeFiles){
  if($notice.file -notmatch '^notice-\d{3}\.txt$' -or $seen.ContainsKey($notice.file)){throw 'Invalid HLS notice entry.'}
  $seen[$notice.file]=$true
  $file=Join-Path $app ('notices/hls/'+$notice.file)
  Assert-NoticePath $file
  $bytes=[IO.File]::ReadAllBytes($file)
  if($bytes.Length -ne $notice.bytes -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $notice.sha256){throw 'HLS notice bytes mismatch.'}
  if($notice.name -match '^package/LICENSE' -and $notice.sha256 -eq 'ca8773cf798c7ed997d4dd7c8e23c348699f8d5b7462636694cc14de6cda12db'){$hasLicense=$true}
  Add-Notice ('hls/'+$notice.file) ('hls.js@1.5.17/'+$notice.name) $bytes
 }
 if(-not $hasLicense){throw 'Expected exact upstream HLS license not present.'}
 $report=[ordered]@{schemaVersion=1;publicationApproved=$false;files=@($records.ToArray());missing=@($missing.ToArray());jdkLegalLocation='../../../runtime/legal';notes='Exact existing candidate bytes only; about.html is not a complete license. Missing texts, provenance, source delivery and owner approval remain open.'}
 $json=$report | ConvertTo-Json -Depth 6
 if($Write){[IO.File]::WriteAllText($indexPath,$json,[Text.UTF8Encoding]::new($false))}
 else{
  $previous=[IO.File]::ReadAllText($indexPath) | ConvertFrom-Json
  if($previous.schemaVersion -ne 1 -or $previous.publicationApproved -ne $false -or $previous.files.Count -ne $records.Count -or ($previous.missing -join '|') -ne ($missing.ToArray() -join '|')){throw 'Notice index mismatch.'}
  for($i=0;$i -lt $records.Count;$i++){
   foreach($key in @('path','source','bytes','sha256','kind')){
    if($previous.files[$i].$key -cne $records[$i][$key]){throw 'Notice index record differs.'}
   }
  }
 }
 if((Assert-NoticeTree $base) -ne ($records.Count+1)){throw 'Unexpected collected notice files.'}
 if($Write){
  # Directory.Move publishes the verified tree without replacing an existing collection.
  [IO.Directory]::Move($staging,$published)
  $staging=$null
 }
}finally{
 if($staging){Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue}
}
Write-Host ('Readable notice evidence: '+$records.Count+' exact material candidates; '+$missing.Count+' unresolved embedded notice findings; publicationApproved=false.')
