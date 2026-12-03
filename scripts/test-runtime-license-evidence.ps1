#requires -Version 5.1
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'runtime-license-evidence.ps1')
$dir=Join-Path ([IO.Path]::GetTempPath()) ('metube-license-test-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dir | Out-Null
function Assert-Equal($Actual,$Expected,[string]$Message){if($Actual -ne $Expected){throw "$Message expected=$Expected actual=$Actual"}}
function Write-Pom([string]$Artifact,[string]$Body){
 $base=Join-Path $dir ('org/fixture/'+$Artifact+'/1')
 New-Item -ItemType Directory -Path $base -Force | Out-Null
 $xml='<project xmlns="http://maven.apache.org/POM/4.0.0">'+$Body+'</project>'
 [IO.File]::WriteAllText((Join-Path $base ($Artifact+'-1.pom')),$xml,[Text.UTF8Encoding]::new($false))
}
function Parent([string]$Name){'<parent><groupId>org.fixture</groupId><artifactId>'+$Name+'</artifactId><version>1</version><relativePath>../ignored.xml</relativePath></parent>'}
try{
 $license='<licenses><license><name>Fixture license</name><url>https://example.invalid/license</url></license></licenses>'
 Write-Pom 'grand' $license
 Write-Pom 'parent' (Parent 'grand')
 Write-Pom 'child' (Parent 'parent')
 $result=Get-PomLicenseEvidence $dir 'org.fixture' 'child' '1'
 Assert-Equal $result.status 'inherited' 'Grandparent inheritance'
 Assert-Equal $result.chain.Count 3 'Chain depth'
 Assert-Equal $result.licenses[0].name 'Fixture license' 'Inherited label'
 Assert-Equal $result.publicationApproved $false 'Approval boundary'
 foreach($record in $result.chain){Assert-Equal $record.sha256.Length 64 'POM hash'}
 Write-Pom 'override' ((Parent 'parent')+'<licenses><license><name>Override</name></license></licenses>')
 $result=Get-PomLicenseEvidence $dir 'org.fixture' 'override' '1'
 Assert-Equal $result.status 'direct' 'Child declaration precedence'
 Assert-Equal $result.licenses[0].name 'Override' 'Child label'
 Write-Pom 'absent' (Parent 'missing')
 Assert-Equal (Get-PomLicenseEvidence $dir 'org.fixture' 'absent' '1').status 'missing-pom' 'Missing parent'
 Write-Pom 'a' (Parent 'b')
 Write-Pom 'b' (Parent 'a')
 Assert-Equal (Get-PomLicenseEvidence $dir 'org.fixture' 'a' '1').status 'cycle' 'Cycle'
 Write-Pom 'empty' '<name>No license</name>'
 Assert-Equal (Get-PomLicenseEvidence $dir 'org.fixture' 'empty' '1').status 'no-declaration' 'No declaration'
 Write-Pom 'property' ('<parent><groupId>org.fixture</groupId><artifactId>parent</artifactId><version>$'+'{revision}</version></parent>')
 Assert-Equal (Get-PomLicenseEvidence $dir 'org.fixture' 'property' '1').status 'unresolved-coordinate' 'Unresolved property'
 Write-Pom 'blank' '<licenses><license/></licenses>'
 Assert-Equal (Get-PomLicenseEvidence $dir 'org.fixture' 'blank' '1').status 'unresolved-license' 'Blank license'
 $textPath=Join-Path $dir 'lines.txt'
 [IO.File]::WriteAllText($textPath,"one"+[Environment]::NewLine+"JAVA_VERSION=17",[Text.UTF8Encoding]::new($false))
 $lines=@([IO.File]::ReadAllLines($textPath,[Text.Encoding]::UTF8))
 $release=@([IO.File]::ReadAllLines($textPath,[Text.Encoding]::UTF8) | Where-Object {$_ -match '^JAVA_VERSION='})
 foreach($line in @($lines)+@($release)){
  if($line.PSObject.Properties['PSPath'] -or $line.PSObject.Properties['PSProvider']){throw 'Decorated line in report.'}
 }
 $roundTrip=([ordered]@{tree=[ordered]@{lines=$lines};jdk=[ordered]@{release=$release}} | ConvertTo-Json -Depth 12 | ConvertFrom-Json)
 Assert-Equal $roundTrip.tree.lines.Count 2 'Tree JSON'
 Assert-Equal $roundTrip.jdk.release[0] 'JAVA_VERSION=17' 'Release JSON'
 $runtime=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'test-runtime-inventory.ps1'))
 if($runtime -notmatch 'lines=\$treeLines' -or $runtime -notmatch 'release=\$releaseLines' -or $runtime -match '(?:lines|release)\s*=\s*@\(Get-Content'){throw 'Runtime report must use plain lines.'}
 Write-Host 'Runtime license and plain JSON line regression passed.'
}finally{Remove-Item -LiteralPath $dir -Recurse -Force}

# F04 fixture: no production artifacts, no downloads or publication decisions.
function Assert-F04Rejected([scriptblock]$Action,[string]$Label){
 $rejected=$false
 try{& $Action | Out-Null}catch{$rejected=$true}
 if(-not $rejected){throw ('Expected F04 rejection: '+$Label)}
}
if(-not ('System.IO.Compression.ZipFile' -as [type])){Add-Type -AssemblyName System.IO.Compression.FileSystem}
$f04=Join-Path ([IO.Path]::GetTempPath()) ('metube-f04-test-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $f04 | Out-Null
function New-F04Jar([string]$Path,$Entries){
 $archive=[IO.Compression.ZipFile]::Open($Path,[IO.Compression.ZipArchiveMode]::Create)
 try{foreach($spec in $Entries){
  $entry=$archive.CreateEntry($spec.name);$stream=$entry.Open()
  try{$stream.Write($spec.content,0,$spec.content.Length)}finally{$stream.Dispose()}
 }}finally{$archive.Dispose()}
}
function Read-F04Jar([string]$Path){
 $archive=[IO.Compression.ZipFile]::OpenRead($Path)
 try{Get-JarNoticeEvidence $archive}finally{$archive.Dispose()}
}
function New-F04Legal([string]$Relative,[string]$Text){
 $path=Join-Path $f04 $Relative
 New-Item -ItemType Directory -Force -Path (Split-Path $path -Parent) | Out-Null
 [IO.File]::WriteAllText($path,$Text,[Text.UTF8Encoding]::new($false))
 [ordered]@{path=$Relative;bytes=(Get-Item -LiteralPath $path).Length;sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()}
}
try{
 $text=[Text.Encoding]::UTF8.GetBytes('Synthetic legal evidence fixture only.')
 $binary=[byte[]]@(202,254,186,190,0,0,0,61)
 $jar=Join-Path $f04 'fixture.jar'
 New-F04Jar $jar @(@{name='META-INF/LICENSE';content=$text},@{name='about.html';content=$text},@{name='com/example/Notice.class';content=$binary},@{name='META-INF/NOTICE.txt';content=$binary},@{name='META-INF/LICENSE.exe';content=$text},@{name='META-INF/NOTICE.md';content=[byte[]]@(255,128,0)})
 $scan=Read-F04Jar $jar
 Assert-Equal $scan.candidates.Count 2 'F04 accepted candidates'
 Assert-Equal @($scan.candidates | Where-Object {$_.kind -eq 'root_about_candidate'}).Count 1 'F04 about classification'
 Assert-Equal @($scan.candidates | Where-Object {$_.kind -eq 'license_or_attribution_candidate'}).Count 1 'F04 legal text classification'
 Assert-Equal $scan.excluded.Count 4 'F04 binary exclusion'
 Assert-Equal ($scan.candidates | Where-Object {$_.entry -eq 'META-INF/LICENSE'}).sha256 (Get-EvidenceByteHash $text) 'F04 exact bytes'
 Assert-Equal (Get-JarNoticeKind 'foo/about.html') $null 'F04 only root about'
 Assert-Equal (Get-JarNoticeKind 'NOTICE.class') $null 'F04 class suffix'
 Assert-Equal (Get-EvidenceText ([byte[]]@(80,0,69))) $null 'F04 NUL bytes'
 Assert-Equal (Get-EvidenceText ([byte[]]@(0xC0,0xAF))) $null 'F04 invalid UTF8'
 $bom=[byte[]](@(255,254)+[Text.Encoding]::Unicode.GetBytes('fixture'))
 Assert-Equal (Get-EvidenceText $bom) 'fixture' 'F04 BOM text'
 $bad=Join-Path $f04 'duplicate.jar'
 New-F04Jar $bad @(@{name='LICENSE';content=$text},@{name='LICENSE';content=$text})
 Assert-F04Rejected {Read-F04Jar $bad} 'duplicate entry'
 $bad=Join-Path $f04 'escape.jar'
 New-F04Jar $bad @(@{name='../LICENSE';content=$text})
 Assert-F04Rejected {Read-F04Jar $bad} 'unsafe entry'
 $bad=Join-Path $f04 'oversize.jar'
 New-F04Jar $bad @(@{name='LICENSE';content=[byte[]]::new(4194305)})
 Assert-F04Rejected {Read-F04Jar $bad} 'oversize entry'
 $buildRelease=Join-Path $f04 'host-release'
 $linkedRelease=Join-Path $f04 'linked-release'
 $module=Join-Path $f04 'modules'
 $sidecar=Join-Path $f04 'linked-jdk-evidence.json'
 [string[]]$hostLines=@('JAVA_VERSION="17.0.9"','JAVA_RUNTIME_VERSION="17.0.9+11-LTS-201"','IMPLEMENTOR="Oracle Corporation"','SOURCE="private local example ignored"')
 [IO.File]::WriteAllLines($buildRelease,$hostLines,[Text.UTF8Encoding]::new($false))
 [IO.File]::WriteAllText($linkedRelease,'JAVA_VERSION="17.0.9"',[Text.UTF8Encoding]::new($false))
 [IO.File]::WriteAllBytes($module,[byte[]]@(1,2,3))
 $e=Get-BuildJdkReleaseEvidence $buildRelease
 Assert-Equal $e.release.Count 3 'F04 host allowlist'
 Assert-Equal $e.release[2] 'IMPLEMENTOR="Oracle Corporation"' 'F04 vendor'
 Assert-Equal $e.publicationApproved $false 'F04 no approval'
 $e=Complete-LinkedJdkEvidence $e $module
 [IO.File]::WriteAllText($sidecar,($e | ConvertTo-Json -Depth 5),[Text.UTF8Encoding]::new($false))
 $checked=Read-LinkedJdkEvidence $sidecar $module $linkedRelease
 Assert-Equal $checked.moduleImageSha256 (Get-EvidenceByteHash ([byte[]]@(1,2,3))) 'F04 module identity'
 Assert-Equal $checked.evidenceSha256 ((Get-FileHash -LiteralPath $sidecar -Algorithm SHA256).Hash.ToLowerInvariant()) 'F04 producer record identity'
 Assert-F04Rejected {Get-BuildJdkFields @('JAVA_VERSION="17.0.9"','JAVA_RUNTIME_VERSION="17.0.9+11"')} 'missing vendor'
 Assert-F04Rejected {Get-BuildJdkFields ($hostLines+@('IMPLEMENTOR="Other"'))} 'duplicate vendor'
 Assert-F04Rejected {Get-BuildJdkFields @('JAVA_VERSION="17.0.9"','JAVA_RUNTIME_VERSION="17.0.8+1"','IMPLEMENTOR="Fixture"')} 'different build version'
 $newerJdk=Get-BuildJdkFields @('JAVA_VERSION="21.0.13.1"','JAVA_RUNTIME_VERSION="21.0.13.1+2-1-deb13u1-Debian"','IMPLEMENTOR="Debian"')
 Assert-Equal $newerJdk.JAVA_VERSION '21.0.13.1' 'F04 JDK 17+ direct package'
 Assert-F04Rejected {Get-BuildJdkFields @('JAVA_VERSION="16.0.2"','JAVA_RUNTIME_VERSION="16.0.2+7"','IMPLEMENTOR="Fixture"')} 'JDK older than the package minimum'
 Assert-F04Rejected {Get-BuildJdkFields @('JAVA_VERSION="17.0.9"','JAVA_RUNTIME_VERSION="17.0.9+11"','IMPLEMENTOR="C:\private"')} 'absolute path in vendor'
 [IO.File]::WriteAllBytes($module,[byte[]]@(1,2,4))
 Assert-F04Rejected {Read-LinkedJdkEvidence $sidecar $module $linkedRelease} 'changed module image'
 [IO.File]::WriteAllBytes($module,[byte[]]@(1,2,3))
 [IO.File]::WriteAllText($linkedRelease,'JAVA_VERSION="17.0.8"',[Text.UTF8Encoding]::new($false))
 Assert-F04Rejected {Read-LinkedJdkEvidence $sidecar $module $linkedRelease} 'changed linked version'
 [IO.File]::WriteAllText($linkedRelease,'JAVA_VERSION="17.0.9"',[Text.UTF8Encoding]::new($false))
 $e.publicationApproved=$true
 [IO.File]::WriteAllText($sidecar,($e | ConvertTo-Json -Depth 5),[Text.UTF8Encoding]::new($false))
 Assert-F04Rejected {Read-LinkedJdkEvidence $sidecar $module $linkedRelease} 'approval injection'
 $legal=@()
 $legal+=New-F04Legal 'runtime/legal/java.base/LICENSE' ('fixture terminal text '*10)
 $legal+=New-F04Legal 'runtime/legal/java.compiler/LICENSE' ('Please see ..\java.base\LICENSE'+"`r`n")
 $legal+=New-F04Legal 'runtime/legal/java.xml/LICENSE' ('Please see ../java.compiler/LICENSE'+"`n")
 $legal+=New-F04Legal 'runtime/legal/java.logging/LICENSE' 'Please see ..\java.naming\LICENSE'
 $legal+=New-F04Legal 'runtime/legal/java.naming/LICENSE' 'Please see ../java.logging/LICENSE'
 $legal+=New-F04Legal 'runtime/legal/java.sql/LICENSE' 'Please see ../../outside/LICENSE'
 $legal+=New-F04Legal 'runtime/legal/java.desktop/LICENSE' 'Please see ../missing/LICENSE'
 $legal+=New-F04Legal 'runtime/legal/java.rmi/LICENSE' 'Please see C:\outside\LICENSE'
 $rows=@(Get-ShortLegalEvidence $f04 $legal)
 Assert-Equal @($rows | Where-Object {$_.referenceVerified}).Count 2 'F04 verified references'
 Assert-Equal @($rows | Where-Object {-not $_.referenceVerified}).Count 5 'F04 unresolved references'
 Assert-Equal ($rows | Where-Object {$_.path -eq 'runtime/legal/java.xml/LICENSE'}).target 'runtime/legal/java.base/LICENSE' 'F04 chained references'
 Assert-Equal (Get-LegalReferenceTarget 'Please see ..\java.base\COPYRIGHT') 'runtime/legal/java.base/COPYRIGHT' 'F04 Windows separator'
 Assert-Equal (Get-LegalReferenceTarget 'Please see ../../java.base/LICENSE') $null 'F04 traversal refused'
 Assert-Equal @($rows | Where-Object {$_.legalReviewComplete}).Count 0 'F04 legal review remains open'
 [IO.File]::WriteAllText((Join-Path $f04 'runtime/legal/java.base/LICENSE'),'changed')
 Assert-F04Rejected {Get-ShortLegalEvidence $f04 $legal} 'changed target'
 $noticeFixture=Join-Path $f04 'notice-retry'
 $fixtureScripts=Join-Path $noticeFixture 'scripts'
 $fixtureInput=Join-Path $noticeFixture 'target/desktop-clean/input'
 $fixtureNotices=Join-Path $fixtureInput 'notices'
 $fixtureLib=Join-Path $fixtureInput 'lib'
 New-Item -ItemType Directory -Force -Path $fixtureScripts,$fixtureNotices,$fixtureLib | Out-Null
 Copy-Item -LiteralPath @((Join-Path $PSScriptRoot 'test-package-notices.ps1'),(Join-Path $PSScriptRoot 'runtime-license-evidence.ps1')) -Destination $fixtureScripts
 Copy-Item -LiteralPath $jar -Destination $fixtureLib
 $failure=$null
 try{& (Join-Path $fixtureScripts 'test-package-notices.ps1') -AppRoot $fixtureInput -Write | Out-Null}
 catch{$failure=$_.Exception.Message}
 if($failure -notlike '*THIRD-PARTY-NOTICES.md*'){throw 'The notice fixture did not reach the missing staged document.'}
 Assert-Equal (Test-Path -LiteralPath (Join-Path $fixtureNotices 'collected')) $false 'Failed notice write leaves no published directory'
 Assert-Equal @(Get-ChildItem -LiteralPath (Split-Path $fixtureInput -Parent) -Force).Count 1 'Failed notice write cleans its staging directory'
 Write-Host 'F04 evidence regressions passed (notice candidates, build identity, legal references).'
}finally{Remove-Item -LiteralPath $f04 -Recurse -Force}
