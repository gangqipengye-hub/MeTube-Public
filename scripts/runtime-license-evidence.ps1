#requires -Version 5.1
# Resolve the nearest declared Maven license from the isolated local repository.
# No network, relativePath, profile interpolation or legal approval.
function Get-PomLicenseEvidence([string]$Repository,[string]$Group,[string]$Artifact,[string]$Version){
 $chain=@()
 $seen=@{}
 $licenses=@()
 $status='no-declaration'
 for($depth=0;$depth -lt 32;$depth++){
  if($Group -notmatch '^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$' -or $Artifact -notmatch '^[A-Za-z0-9_-][A-Za-z0-9_.-]*$' -or $Version -notmatch '^[A-Za-z0-9_-][A-Za-z0-9_.+-]*$'){
   $status='unresolved-coordinate';break
  }
  $coordinate="$($Group):$($Artifact):$($Version)"
  if($seen.ContainsKey($coordinate)){$status='cycle';break}
  $seen[$coordinate]=$true
  $relative=$Group.Replace('.','/')+'/'+$Artifact+'/'+$Version+'/'+$Artifact+'-'+$Version+'.pom'
  $file=Join-Path $Repository $relative
  if(-not(Test-Path -LiteralPath $file -PathType Leaf)){$status='missing-pom';break}
  $chain+=[ordered]@{coordinate=$coordinate;path=$relative;sha256=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()}
  $settings=[Xml.XmlReaderSettings]::new()
  $settings.DtdProcessing=[Xml.DtdProcessing]::Prohibit
  $settings.XmlResolver=$null
  $reader=[Xml.XmlReader]::Create($file,$settings)
  $xml=[Xml.XmlDocument]::new()
  $xml.XmlResolver=$null
  try{$xml.Load($reader)}finally{$reader.Dispose()}
  $project=$xml.DocumentElement
  if($project.LocalName -ne 'project'){throw 'Invalid Maven POM root.'}
  $declared=@($project.SelectNodes("*[local-name()='licenses']/*[local-name()='license']"))
  if($declared.Count){
   foreach($license in $declared){
    $name=$license.SelectSingleNode("*[local-name()='name']")
    $url=$license.SelectSingleNode("*[local-name()='url']")
    $licenses+=[ordered]@{name=[string]$name.InnerText;url=[string]$url.InnerText}
   }
   if(@($licenses | Where-Object {(-not $_.name.Trim() -and -not $_.url.Trim()) -or $_.name.Contains('$'+'{') -or $_.url.Contains('$'+'{')}).Count){$status='unresolved-license'}
   elseif($depth -eq 0){$status='direct'}else{$status='inherited'}
   break
  }
  $parent=$project.SelectSingleNode("*[local-name()='parent']")
  if(-not $parent){break}
  $Group=[string]$parent.SelectSingleNode("*[local-name()='groupId']").InnerText
  $Artifact=[string]$parent.SelectSingleNode("*[local-name()='artifactId']").InnerText
  $Version=[string]$parent.SelectSingleNode("*[local-name()='version']").InnerText
  if($depth -eq 31){$status='depth-limit'}
 }
 [ordered]@{status=$status;licenses=@($licenses);chain=@($chain);publicationApproved=$false}
}

# F04: evidence candidates only; never infer a license grant from a filename.
if(-not ('System.IO.Compression.ZipArchive' -as [type])){Add-Type -AssemblyName System.IO.Compression}
function Get-EvidenceByteHash([byte[]]$Bytes){
 $hash=[Security.Cryptography.SHA256]::Create()
 try{return [BitConverter]::ToString($hash.ComputeHash($Bytes)).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
}
function Get-EvidenceText([byte[]]$Bytes){
 if(-not $Bytes.Length){return $null}
 if($Bytes.Length -ge 4 -and $Bytes[0] -eq 202 -and $Bytes[1] -eq 254 -and $Bytes[2] -eq 186 -and $Bytes[3] -eq 190){return $null}
 try{
  if($Bytes.Length -ge 2 -and $Bytes[0] -eq 255 -and $Bytes[1] -eq 254){$encoding=[Text.UnicodeEncoding]::new($false,$true,$true)}
  elseif($Bytes.Length -ge 2 -and $Bytes[0] -eq 254 -and $Bytes[1] -eq 255){$encoding=[Text.UnicodeEncoding]::new($true,$true,$true)}
  else{$encoding=[Text.UTF8Encoding]::new($false,$true)}
  $text=$encoding.GetString($Bytes).TrimStart([char]0xFEFF)
 }catch{return $null}
 if([string]::IsNullOrWhiteSpace($text) -or $text -match '[\x00-\x08\x0B\x0E-\x1F\x7F-\x9F]'){return $null}
 return $text
}
function Get-JarNoticeKind([string]$Name){
 if($Name -ieq 'about.html'){return 'root_about_candidate'}
 if($Name -match '(?i)(?:^|/)(?:LICENSE|LICENCE|NOTICE|COPYING|COPYRIGHT)(?:[-_][A-Za-z0-9+-]+)*(?:\.(?:txt|md|html|htm|rst|adoc|text))?$'){return 'license_or_attribution_candidate'}
 return $null
}
function Get-JarNoticeEvidence([System.IO.Compression.ZipArchive]$Archive){
 $records=[Collections.Generic.List[object]]::new()
 $excluded=[Collections.Generic.List[string]]::new()
 $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
 [long]$total=0
 if($Archive.Entries.Count -gt 100000){throw 'Excessive JAR entries.'}
 foreach($entry in $Archive.Entries){
  $name=$entry.FullName
  if(-not $seen.Add($name)){throw 'Duplicate JAR entry.'}
  if($name.EndsWith('/')){continue}
  $kind=Get-JarNoticeKind $name
  if(-not $kind){
   if($name -match '(?i)(?:^|/)(?:LICENSE|LICENCE|NOTICE|COPYING|COPYRIGHT)(?:[._-][^/]*)?$'){$excluded.Add($name)}
   continue
  }
  if($name -notmatch '^[A-Za-z0-9_.+@-]+(?:/[A-Za-z0-9_.+@-]+)*$' -or $name -match '(?:^|/)\.{1,2}(?:/|$)'){throw 'Unsafe JAR evidence entry.'}
  if($entry.Length -lt 1){$excluded.Add($name);continue}
  $total+=$entry.Length
  if($entry.Length -gt 4194304 -or $total -gt 33554432){throw 'Oversized JAR evidence; manual review needed.'}
  $stream=$entry.Open();$buffer=[IO.MemoryStream]::new();$chunk=[byte[]]::new(65536)
  try{
   while(($read=$stream.Read($chunk,0,$chunk.Length)) -gt 0){
    if($buffer.Length+$read -gt $entry.Length){throw 'JAR entry length mismatch.'}
    $buffer.Write($chunk,0,$read)
   }
   $bytes=$buffer.ToArray()
  }finally{$stream.Dispose();$buffer.Dispose()}
  if($bytes.Length -ne $entry.Length){throw 'JAR entry length mismatch.'}
  if($null -eq (Get-EvidenceText $bytes)){$excluded.Add($name);continue}
  $records.Add([ordered]@{entry=$name;kind=$kind;bytes=$bytes.Length;sha256=(Get-EvidenceByteHash $bytes);content=$bytes})
 }
 [ordered]@{candidates=@($records.ToArray() | Sort-Object entry -CaseSensitive);excluded=@($excluded.ToArray() | Sort-Object -CaseSensitive)}
}
# Keep the host JDK identity separate from the linked image's abbreviated release.
# The producer record is written at jlink time, not retroactively from JAVA_HOME.
function Assert-EvidenceFile([string]$Path){
 $item=Get-Item -LiteralPath $Path -Force
 if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Expected regular evidence file.'}
 for($parent=$item.Directory;$null -ne $parent;$parent=$parent.Parent){if($parent.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked evidence directory.'}}
 return $item
}
function Get-BuildJdkFields([string[]]$Lines){
 $fields=[ordered]@{}
 foreach($line in $Lines){
  if($line -notmatch '^(JAVA_VERSION|JAVA_RUNTIME_VERSION|IMPLEMENTOR|IMPLEMENTOR_VERSION|OS_NAME|OS_ARCH)='){continue}
  $key=$Matches[1]
  if($fields.Contains($key)){throw 'Duplicate build JDK identity field.'}
  if($line -cmatch '^[A-Z_]+="([A-Za-z0-9 ._+()\-]{1,160})"$'){$fields[$key]=$Matches[1]}else{throw 'Invalid build JDK identity field.'}
 }
 foreach($key in @('JAVA_VERSION','JAVA_RUNTIME_VERSION','IMPLEMENTOR')){if(-not $fields.Contains($key) -or [string]::IsNullOrWhiteSpace($fields[$key])){throw 'Incomplete build JDK release identity.'}}
 $version=$fields.JAVA_VERSION
 if($version -notmatch '^(?<major>[1-9][0-9]{0,8})(?:\.|$)' -or [int]$Matches.major -lt 17 -or
    $fields.JAVA_RUNTIME_VERSION -notmatch ('^'+[regex]::Escape($version)+'(?:\+|-|$)')){
  throw 'Inconsistent build JDK version.'
 }
 return $fields
}
function Get-BuildJdkReleaseEvidence([string]$ReleaseFile){
 $item=Assert-EvidenceFile $ReleaseFile
 if($item.Length -lt 1 -or $item.Length -gt 65536){throw 'Invalid JDK release size.'}
 $bytes=[IO.File]::ReadAllBytes($item.FullName)
 $text=Get-EvidenceText $bytes
 if($null -eq $text){throw 'Invalid JDK release text.'}
 $fields=Get-BuildJdkFields ($text -split '\r?\n')
 [ordered]@{schemaVersion=1;publicationApproved=$false;sourceReleaseSha256=(Get-EvidenceByteHash $bytes);release=@($fields.Keys | ForEach-Object {$_+'="'+$fields[$_]+'"'})}
}
function Complete-LinkedJdkEvidence($Evidence,[string]$ModuleImage){
 $file=Assert-EvidenceFile $ModuleImage
 if($file.Length -lt 1){throw 'Empty linked module image.'}
 $Evidence['moduleImageBytes']=$file.Length
 $Evidence['moduleImageSha256']=(Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
 return $Evidence
}
function Read-LinkedJdkEvidence([string]$EvidencePath,[string]$ModuleImage,[string]$LinkedRelease){
 $file=Assert-EvidenceFile $EvidencePath
 if($file.Length -lt 1 -or $file.Length -gt 65536){throw 'Invalid linked JDK evidence size.'}
 $bytes=[IO.File]::ReadAllBytes($file.FullName)
 $text=Get-EvidenceText $bytes
 if($null -eq $text){throw 'Invalid linked JDK evidence text.'}
 $record=$text | ConvertFrom-Json
 if($record.schemaVersion -ne 1 -or $record.publicationApproved -isnot [bool] -or $record.publicationApproved -ne $false -or $record.sourceReleaseSha256 -cnotmatch '^[a-f0-9]{64}$' -or $record.moduleImageSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'Invalid linked JDK evidence.'}
 $fields=Get-BuildJdkFields @($record.release)
 $canonical=@($fields.Keys | ForEach-Object {$_+'="'+$fields[$_]+'"'})
 if(($canonical -join "`n") -cne (@($record.release) -join "`n")){throw 'Unexpected build JDK release fields.'}
 $releaseFile=Assert-EvidenceFile $LinkedRelease
 if($releaseFile.Length -lt 1 -or $releaseFile.Length -gt 65536){throw 'Invalid linked release size.'}
 $version=@([IO.File]::ReadAllLines($releaseFile.FullName,[Text.Encoding]::UTF8) | Where-Object {$_ -cmatch '^JAVA_VERSION='})
 if($version.Count -ne 1 -or $version[0] -cne ('JAVA_VERSION="'+$fields.JAVA_VERSION+'"')){throw 'Linked JDK version differs from build evidence.'}
 $module=Assert-EvidenceFile $ModuleImage
 if($module.Length -ne $record.moduleImageBytes -or (Get-FileHash -LiteralPath $module.FullName -Algorithm SHA256).Hash.ToLowerInvariant() -cne $record.moduleImageSha256){throw 'Linked module image differs from build evidence.'}
 [ordered]@{schemaVersion=1;publicationApproved=$false;sourceReleaseSha256=$record.sourceReleaseSha256;release=$canonical;moduleImageBytes=$module.Length;moduleImageSha256=$record.moduleImageSha256;evidenceSha256=(Get-EvidenceByteHash $bytes)}
}
# Only one-module-relative links inside runtime/legal, never arbitrary paths.
function Get-LegalReferenceTarget([string]$Text){
 if($Text -cmatch '^\s*Please see\s+\.\.[\\/]([A-Za-z0-9_.+-]+)[\\/]([A-Za-z0-9_.+-]+)\s*$'){
  if($Matches[1] -notin @('.','..') -and $Matches[2] -notin @('.','..')){return ('runtime/legal/'+$Matches[1]+'/'+$Matches[2])}
 }
 return $null
}
function Get-ShortLegalEvidence([string]$Image,$Records){
 $index=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
 foreach($record in $Records){
  if($record.path -cnotmatch '^runtime/legal/[A-Za-z0-9_.+-]+/[A-Za-z0-9_.+-]+$' -or $record.path -match '(?:^|/)\.{1,2}(?:/|$)' -or $index.ContainsKey($record.path)){throw 'Invalid or duplicate JDK legal record.'}
  $index.Add($record.path,$record)
 }
 foreach($record in $Records){
  if($record.bytes -ge 100){continue}
  $row=[ordered]@{path=$record.path;bytes=$record.bytes;sha256=$record.sha256;referenceVerified=$false;legalReviewComplete=$false}
  $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal);$current=$record.path
  $chain=[Collections.Generic.List[string]]::new()
  for($depth=0;$depth -lt 27;$depth++){
   if(-not $index.ContainsKey($current) -or -not $seen.Add($current)){break}
   $candidate=$index[$current];$file=Assert-EvidenceFile (Join-Path $Image $current)
   if($file.Length -ne $candidate.bytes -or (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant() -cne $candidate.sha256){throw 'JDK legal evidence hash mismatch.'}
   $chain.Add($current)
   if($candidate.bytes -ge 100){$row.referenceVerified=$true;$row['target']=$current;break}
   $bytes=[IO.File]::ReadAllBytes($file.FullName)
   if($bytes.Length -ne $candidate.bytes -or (Get-EvidenceByteHash $bytes) -cne $candidate.sha256){throw 'JDK reference bytes changed during read.'}
   $text=Get-EvidenceText $bytes
   if($null -eq $text){break}
   $current=Get-LegalReferenceTarget $text
   if(-not $current){break}
  }
  $row['chain']=@($chain.ToArray())
  $row
 }
}
