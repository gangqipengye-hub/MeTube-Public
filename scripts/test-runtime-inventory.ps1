#requires -Version 5.1
# Private engineering evidence; never reads a user library and never grants publication approval.
param([Parameter(Mandatory=$true)][string]$ImageRoot,
      [Parameter(Mandatory=$true)][string]$DependencyTree,
      [Parameter(Mandatory=$true)][string]$OutputFile,
      [string]$BuildJdkEvidence)
$ErrorActionPreference = 'Stop'
if(-not ('System.IO.Compression.ZipFile' -as [type])){Add-Type -AssemblyName System.IO.Compression.FileSystem}
$root = Split-Path $PSScriptRoot -Parent
. (Join-Path $PSScriptRoot 'runtime-license-evidence.ps1')
$image = (Resolve-Path -LiteralPath $ImageRoot).Path
$required = @('MeTube.exe','app/yingku.jar','app/mysql/bin/mysqld.exe','app/mysql/LICENSE','app/mysql/README','runtime/bin/java.exe','runtime/release','runtime/lib/modules','app/webapp/static/vendor/hls.min.js')
foreach ($relative in $required) {
 if (-not (Test-Path -LiteralPath (Join-Path $image $relative) -PathType Leaf)) { throw ('Incomplete image: '+$relative) }
}
function Get-Record([string]$Base,[System.IO.FileInfo]$File) {
 $prefix=[IO.Path]::GetFullPath($Base).TrimEnd([char[]]@('\','/'))+[IO.Path]::DirectorySeparatorChar
 $full=[IO.Path]::GetFullPath($File.FullName)
 if(-not $full.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)){throw 'Inventory file is outside its base.'}
 if($File.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked inventory file.'}
 [ordered]@{path=$full.Substring($prefix.Length).Replace('\','/');bytes=$File.Length;sha256=(Get-FileHash -LiteralPath $full -Algorithm SHA256).Hash.ToLowerInvariant()}
}
function Get-Records([string]$Base,[string]$Folder) {
 @(Get-ChildItem -LiteralPath $Folder -Recurse -File | Sort-Object FullName | ForEach-Object { Get-Record $Base $_ })
}
$jars = @()
foreach ($jar in @(Get-ChildItem -LiteralPath (Join-Path $image 'app/lib') -Filter '*.jar' -File | Sort-Object Name)) {
 $row = Get-Record $image $jar
 $licenses = @(); $coordinates = @()
 $zip = [IO.Compression.ZipFile]::OpenRead($jar.FullName)
 try {
  $scan=Get-JarNoticeEvidence $zip
  $licenses=@($scan.candidates | ForEach-Object {[ordered]@{entry=$_.entry;bytes=$_.bytes;sha256=$_.sha256;kind=$_.kind}})
  $row['excludedNoticeCandidates']=@($scan.excluded)
  foreach ($entry in $zip.Entries) {
   if ($entry.FullName -match '^META-INF/maven/[^/]+/[^/]+/pom\.properties$') {
    $stream=$entry.Open();$reader=[IO.StreamReader]::new($stream)
    try {
     $properties=@{}
     foreach ($line in ($reader.ReadToEnd() -split "\r?\n")) { if($line -match '^(groupId|artifactId|version)=(.+)$'){$properties[$Matches[1]]=$Matches[2]} }
     if($properties.ContainsKey('groupId') -and $properties.ContainsKey('artifactId') -and $properties.ContainsKey('version')){$coordinates += "$($properties.groupId):$($properties.artifactId):$($properties.version)"}
    } finally {$reader.Dispose()}
   }
  }
 } finally {$zip.Dispose()}
 $row['coordinates']=@($coordinates | Sort-Object -Unique)
 $row['noticeEntries']=@($licenses)
 $jars += $row
}
if($jars.Count -lt 18){throw 'Unexpectedly incomplete staged Java dependencies.'}
$modules=@(& (Join-Path $image 'runtime/bin/java.exe') --list-modules)
if($LASTEXITCODE -ne 0 -or -not ($modules -match '^jdk\.charsets@')){throw 'Invalid linked runtime module inventory.'}
$legal=Get-Records $image (Join-Path $image 'runtime/legal')
if($legal.Count -eq 0){throw 'Missing linked JDK legal directory.'}
$mysql=Get-Records $image (Join-Path $image 'app/mysql')
$mysqlVersion=(& (Join-Path $image 'app/mysql/bin/mysqld.exe') --no-defaults --version | Out-String).Trim()
if($LASTEXITCODE -ne 0 -or $mysqlVersion -notmatch '8\.4\.8'){throw 'Unexpected MySQL server version.'}
# Strip the executable path from native version output; keep only the version line suffix.
$mysqlVersion=($mysqlVersion -replace '^.*?(?=\bVer\s)','')
$archivePath=Join-Path $root '.tools/mysql.zip'
$mysqlArchive=if(Test-Path -LiteralPath $archivePath -PathType Leaf){Get-Record $root (Get-Item -LiteralPath $archivePath)}else{$null}
# The lockfile has an empty-string root package key. Windows PowerShell 5.1
# ConvertFrom-Json cannot deserialize that key, so use Node (already a build prerequisite)
# to produce an array of non-root records before parsing it in PowerShell.
$lockFile=Join-Path $root 'ui/package-lock.json'
$lockJson=& node -e "const p=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).packages;process.stdout.write(JSON.stringify({packages:Object.keys(p).filter(Boolean).sort().map(k=>({path:k,item:p[k]}))}))" $lockFile
if($LASTEXITCODE -ne 0){throw 'Cannot read npm lockfile.'}
$lockDoc=($lockJson | Out-String) | ConvertFrom-Json
$lockRows=@($lockDoc.packages)
if($lockRows.Count -eq 0){throw 'Empty npm dependency inventory.'}
$npm=@()
foreach($row in $lockRows){
 $key=$row.path
 if($key -notmatch '^node_modules/(?:@[^/]+/)?[^/]+(?:/node_modules/(?:@[^/]+/)?[^/]+)*$' -or $key -match '[\\:]|(?:^|/)\.{1,2}(?:/|$)'){throw 'Invalid npm package path.'}
 $item=$row.item
 $dir=Join-Path (Join-Path $root 'ui') $key
 $present=Test-Path -LiteralPath (Join-Path $dir 'package.json') -PathType Leaf
 $notices=@()
 if($present){
  $installed=Get-Content -LiteralPath (Join-Path $dir 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if($installed.version -ne $item.version){throw ('Installed npm version differs from lock: '+$key)}
  $notices=@(Get-ChildItem -LiteralPath $dir -File | Where-Object {$_.Name -match '^(?i:LICENSE|NOTICE|COPYING)(?:[._-].*)?$'} | Sort-Object Name | ForEach-Object {Get-Record $dir $_})
 }
 $npm += [ordered]@{path=$key;version=$item.version;license=$item.license;integrity=$item.integrity;dev=[bool]$item.dev;optional=[bool]$item.optional;installed=$present;noticeFiles=$notices}
}
# Reconcile resolved Maven artifacts against the exact copied and staged JAR bytes.
$treeFile=Get-Item -LiteralPath $DependencyTree
$treeLines=@([IO.File]::ReadAllLines($treeFile.FullName,[Text.Encoding]::UTF8))
$releaseLines=@([IO.File]::ReadAllLines((Join-Path $image 'runtime/release'),[Text.Encoding]::UTF8) | Where-Object {$_ -match '^(JAVA_VERSION|JAVA_RUNTIME_VERSION|IMPLEMENTOR|IMPLEMENTOR_VERSION|OS_NAME|OS_ARCH|MODULES)='})
# Use the original producer sidecar; do not substitute the current host release.
if(-not $BuildJdkEvidence){$BuildJdkEvidence=Join-Path $root 'target/desktop-clean/linked-jdk-evidence.json'}
if(-not (Test-Path -LiteralPath $BuildJdkEvidence -PathType Leaf)){throw 'Missing original linked JDK build evidence; rebuild the candidate without -SkipJlink.'}
$jdkBuildEvidence=Read-LinkedJdkEvidence $BuildJdkEvidence (Join-Path $image 'runtime/lib/modules') (Join-Path $image 'runtime/release')
$legalRefs=@(Get-ShortLegalEvidence $image $legal)
$resolved=@()
$expected=@{}
foreach($line in $treeLines){
 if($line -notmatch '^\s*(?:\|\s*|\s)*(?:\+-|\\-)\s+'){continue}
 if($line -notmatch '(?:\+-|\\-)\s+([^\s:]+):([^\s:]+):([^\s:]+):(?:([^\s:]+):)?([^\s:]+):(compile|provided|runtime|test|system)(?:\s|$)'){throw 'Unrecognized Maven dependency tree row.'}
 $group=$Matches[1];$artifact=$Matches[2];$kind=$Matches[3];$classifier=$Matches[4];$version=$Matches[5];$scope=$Matches[6]
 if($group -notmatch '^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$' -or $artifact -notmatch '^[A-Za-z0-9_-][A-Za-z0-9_.-]*$' -or $version -notmatch '^[A-Za-z0-9_-][A-Za-z0-9_.+-]*$' -or ($classifier -and $classifier -notmatch '^[A-Za-z0-9_-][A-Za-z0-9_.-]*$')){throw 'Invalid Maven coordinate.'}
 $name=$null
 if($kind -eq 'jar'){
  $name="$artifact-$version"
  if($classifier){$name+="-$classifier"}
  $name+='.jar'
  if($expected.ContainsKey($name)){throw ('Ambiguous resolved JAR filename: '+$name)}
  $expected[$name]=$scope
 }
 $resolved+=[ordered]@{group=$group;artifact=$artifact;type=$kind;classifier=$classifier;version=$version;scope=$scope;expectedFile=$name;shipped=$false}
}
if($resolved.Count -lt 18){throw 'Resolved Maven dependency tree missing or incomplete.'}
[xml]$projectPom=Get-Content -LiteralPath (Join-Path $root 'pom.xml') -Raw -Encoding UTF8
$direct=@($projectPom.project.dependencies.dependency)
foreach($dependency in $direct){
 $version=[string]$dependency.version
 if($version -match '^\$\{([A-Za-z0-9_.-]+)\}$'){
  $property=$Matches[1]
  $node=$projectPom.project.properties.SelectSingleNode("*[local-name()='$property']")
  if(-not $node){throw ('Unresolved POM property: '+$property)}
  $version=$node.InnerText
 }
 $scope=if($dependency.scope){[string]$dependency.scope}else{'compile'}
 $kind=if($dependency.type){[string]$dependency.type}else{'jar'}
 $matchesDirect=@($resolved | Where-Object {$_.group -eq [string]$dependency.groupId -and $_.artifact -eq [string]$dependency.artifactId -and $_.version -eq $version -and $_.type -eq $kind -and $_.scope -eq $scope -and [string]$_.classifier -eq [string]$dependency.classifier})
 if($matchesDirect.Count -ne 1){throw ('Direct POM declaration not uniquely resolved: '+$dependency.groupId+':'+$dependency.artifactId)}
}
$staged=@{}
foreach($jar in $jars){
 $name=[IO.Path]::GetFileName($jar.path)
 if(-not $expected.ContainsKey($name)){throw ('Unmapped staged JAR: '+$name)}
 if($expected[$name] -notin @('compile','provided','runtime')){throw ('Non-runtime JAR in image: '+$name)}
 $copiedJar=Get-Item -LiteralPath (Join-Path $root ('target/desktop-libs/'+$name))
 if($jar.sha256 -ne (Get-FileHash -LiteralPath $copiedJar.FullName -Algorithm SHA256).Hash){throw ('Staged JAR bytes differ: '+$name)}
 $staged[$name]=$jar
}
foreach($row in $resolved){
 if($row.expectedFile){
  $row.shipped=$staged.ContainsKey($row.expectedFile)
  if($row.scope -in @('compile','provided','runtime') -and -not $row.shipped){throw ('Missing resolved runtime JAR: '+$row.expectedFile)}
  # Match the resolved group/artifact/version in the Maven repository, not just its filename.
  $repoDir=Join-Path $root ('.tools/repository/'+$row.group.Replace('.','/')+'/'+$row.artifact+'/'+$row.version)
  $artifactFile=Join-Path $repoDir $row.expectedFile
  $row.resolvedSha256=(Get-FileHash -LiteralPath $artifactFile -Algorithm SHA256).Hash.ToLowerInvariant()
  if($row.shipped -and $row.resolvedSha256 -ne $staged[$row.expectedFile].sha256){throw ('Resolved Maven artifact differs from image: '+$row.expectedFile)}
  $pomFile=Join-Path $repoDir ($row.artifact+'-'+$row.version+'.pom')
  $row.pomLicenses=@()
  $evidence=Get-PomLicenseEvidence (Join-Path $root '.tools/repository') $row.group $row.artifact $row.version
  $row.pomLicenseEvidence=$evidence
  if($evidence.chain.Count){$row.pomSha256=$evidence.chain[0].sha256}
  if($evidence.status -eq 'direct'){$row.pomLicenses=@($evidence.licenses)}
 }
}
$missingNpm=@($npm | Where-Object {-not $_.installed -and -not $_.optional})
if($missingNpm.Count){throw ('Missing required npm packages: '+($missingNpm.path -join ', '))}
$fontRoot=Join-Path $image 'app/webapp/static'
$sourceStatic=Join-Path $root 'src/main/webapp/static'
$fontManifest=Get-Content -LiteralPath (Join-Path $root 'docs/ui/font-sources/manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$fontFiles=@()
$seenFonts=@{}
foreach($font in $fontManifest.files){
 if($font.path -notmatch '^fonts/(?:noto-sans-sc|noto-serif-sc|titan-one|jetbrains-mono)/[A-Za-z0-9_.-]+\.woff2$' -or $seenFonts.ContainsKey($font.path)){throw 'Invalid or duplicate font inventory path.'}
 $seenFonts[$font.path]=$true
 $record=Get-Record $image (Get-Item -LiteralPath (Join-Path $fontRoot $font.path))
 $sourceHash=(Get-FileHash -LiteralPath (Join-Path $sourceStatic $font.path) -Algorithm SHA256).Hash
 if($record.bytes -ne $font.bytes -or $record.sha256 -ne $font.sha256 -or $record.sha256 -ne $sourceHash){throw ('Staged font mismatch: '+$font.path)}
 $fontFiles+=$record
}
if($fontFiles.Count -eq 0 -or @(Get-ChildItem -LiteralPath (Join-Path $fontRoot 'fonts') -Recurse -Filter '*.woff2' -File).Count -ne $fontFiles.Count){throw 'Unexpected staged font count.'}
$fontNotices=@()
foreach($family in @('noto-sans-sc','noto-serif-sc','titan-one','jetbrains-mono')){
 $relative="fonts/$family/OFL.txt"
 $record=Get-Record $image (Get-Item -LiteralPath (Join-Path $fontRoot $relative))
 if($record.sha256 -ne (Get-FileHash -LiteralPath (Join-Path $sourceStatic $relative) -Algorithm SHA256).Hash){throw ('Staged font notice mismatch: '+$family)}
 $fontNotices+=$record
}
$catalog=Get-Record $image (Get-Item -LiteralPath (Join-Path $image 'app/mysql/share/english/errmsg.sys'))
$catalogSource=Join-Path $root 'scripts/assets/mysql-8.4.8-english-errmsg.sys'
if($catalog.sha256 -ne (Get-FileHash -LiteralPath $catalogSource -Algorithm SHA256).Hash){throw 'Staged MySQL English catalogue differs from inventoried source.'}
# Accept exact commit identity from a pristine export or a checked-out source tree.
$manifestPath=Join-Path $root 'CLEAN-SOURCE-CANDIDATE.json'
if(Test-Path -LiteralPath $manifestPath){
 $manifest=Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
 if($manifest.publicationApproved -ne $false){throw 'Unexpected source manifest publication state.'}
 $sourceCommit=$manifest.sourceCommit
}else{
 $sourceCommit=(& git -C $root rev-parse HEAD | Out-String).Trim()
 if($LASTEXITCODE -ne 0){throw 'Cannot resolve source commit.'}
 $dirty=@(& git -C $root status --porcelain --untracked-files=no)
 if($LASTEXITCODE -ne 0 -or $dirty.Count){throw 'Runtime evidence requires a clean tracked source tree.'}
}
if($sourceCommit -notmatch '^[a-f0-9]{40}$' -or ($env:GITHUB_SHA -and $env:GITHUB_SHA -ne $sourceCommit)){throw 'Source commit identity mismatch.'}

# The novice guide must also survive the actual image assembly and extraction.
$guide=Get-Record $image (Get-Item -LiteralPath (Join-Path $image 'START-HERE.txt'))
if($guide.sha256 -ne (Get-FileHash -LiteralPath (Join-Path $root 'docs/release/desktop-first-start.txt') -Algorithm SHA256).Hash){throw 'Packaged first-start guide differs from source.'}
# Require actual readable notice bytes in the clean image, not only embedded hashes.
& (Join-Path $PSScriptRoot 'test-package-notices.ps1') -AppRoot (Join-Path $image 'app')
$readableIndex=Join-Path $image 'app/notices/collected/index.json'
$readableNotices=[IO.File]::ReadAllText($readableIndex) | ConvertFrom-Json
$report=[ordered]@{
 schemaVersion=1;publicationApproved=$false;sourceCommit=$sourceCommit
 appVersion=([xml](Get-Content -LiteralPath (Join-Path $root 'pom.xml') -Raw -Encoding UTF8)).project.version
 mavenDependencyTree=[ordered]@{sha256=(Get-FileHash -LiteralPath $treeFile.FullName -Algorithm SHA256).Hash.ToLowerInvariant();lines=$treeLines}
 stagedJars=$jars
 firstStartGuide=$guide
 readableNoticeIndex=Get-Record $image (Get-Item -LiteralPath $readableIndex)
 readableNotices=$readableNotices
 directMavenCount=$direct.Count
 resolvedMavenArtifacts=$resolved
 fonts=[ordered]@{files=$fontFiles;noticeFiles=$fontNotices}
 mysqlEnglishCatalog=$catalog
 noticeReview=[ordered]@{stagedJarsWithoutEmbeddedNotices=@($jars | Where-Object {-not @($_.noticeEntries | Where-Object {$_.kind -eq 'license_or_attribution_candidate'}).Count} | ForEach-Object {$_.path});rootAboutCandidateJars=@($jars | Where-Object {@($_.noticeEntries | Where-Object {$_.kind -eq 'root_about_candidate'}).Count -gt 0} | ForEach-Object {$_.path});installedNpmWithoutNoticeFiles=@($npm | Where-Object {$_.installed -and -not $_.noticeFiles.Count} | ForEach-Object {$_.path});resolvedJarsWithoutDirectPomLicense=@($resolved | Where-Object {$_.expectedFile -and -not $_.pomLicenses.Count} | ForEach-Object {$_.expectedFile});resolvedJarsWithInheritedPomLicense=@($resolved | Where-Object {$_.pomLicenseEvidence.status -eq 'inherited'} | ForEach-Object {$_.expectedFile});resolvedJarsWithoutEffectivePomLicense=@($resolved | Where-Object {$_.expectedFile -and $_.pomLicenseEvidence.status -notin @('direct','inherited')} | ForEach-Object {$_.expectedFile})}
 npmLockedPackages=$npm
 hlsLocal=Get-Record $image (Get-Item -LiteralPath (Join-Path $image 'app/webapp/static/vendor/hls.min.js'))
 jdk=[ordered]@{release=$releaseLines;buildJdk=$jdkBuildEvidence;modules=$modules;legalFiles=$legal;shortLegalReferenceReview=$legalRefs;legalReviewComplete=$false;moduleImage=Get-Record $image (Get-Item -LiteralPath (Join-Path $image 'runtime/lib/modules'))}
 mysql=[ordered]@{version=$mysqlVersion;sourceArchive=$mysqlArchive;upstreamChecksumVerified=$false;files=$mysql}
 unresolved=@('Legal review and corresponding-source obligations','JAR notices and license interpretation','Vendor HLS source correspondence and notices','MySQL official archive checksum/signature verification','Contributor rights and privacy/history approval')
}
[IO.File]::WriteAllText($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputFile),($report | ConvertTo-Json -Depth 12),[Text.UTF8Encoding]::new($false))
Write-Host ("Private runtime inventory: {0} staged JARs, {1} npm lock packages, {2} JDK modules, {3} JDK legal files, {4} MySQL files; publicationApproved=false." -f $jars.Count,$npm.Count,$modules.Count,$legal.Count,$mysql.Count)
