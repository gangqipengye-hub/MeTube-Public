param([switch]$SkipBuild, [switch]$SkipJlink, [switch]$PublicRelease, [switch]$CleanTemplate, [string]$IconPath)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
. "$PSScriptRoot/protect-build-data.ps1"
Assert-NoDesktopDataInTarget $root
# A clean template is a private candidate, not a bypass for the public release gate.
if ($CleanTemplate -and $PublicRelease) { throw 'CleanTemplate is a private candidate; public release requires separate approval.' }
if ($CleanTemplate -and ($SkipBuild -or $SkipJlink)) { throw 'CleanTemplate requires a fresh frontend, Java build and linked runtime.' }
# An external original icon is for the private full experience only. Never bypass
# the existing public asset inventory or insert an unreviewed icon into CleanTemplate.
if (($CleanTemplate -or $PublicRelease) -and $PSBoundParameters.ContainsKey('IconPath')) { throw '-IconPath is for private full-experience builds only.' }
function Read-LauncherIcon([string]$Path) {
  $entry = Get-Item -LiteralPath $Path -Force
  if ($entry -isnot [IO.FileInfo] -or $entry.Extension -ine '.ico' -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $entry.Length -lt 22 -or $entry.Length -gt 32MB) { throw 'Expected a real non-linked ICO file (22 bytes to 32 MiB).' }
  for ($dir=$entry.Directory; $null -ne $dir; $dir=$dir.Parent) {
    if (($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not ($dir.Attributes -band [IO.FileAttributes]::Directory)) { throw 'Icon directory or ancestor is linked or invalid.' }
  }
  $bytes=[IO.File]::ReadAllBytes($entry.FullName)
  if ($bytes.Length -lt 22 -or $bytes.Length -gt 32MB -or [BitConverter]::ToUInt16($bytes,0) -ne 0 -or [BitConverter]::ToUInt16($bytes,2) -ne 1) { throw 'Invalid ICO header.' }
  $count=[int][BitConverter]::ToUInt16($bytes,4)
  $tableEnd=6+16*$count
  if ($count -lt 1 -or $tableEnd -gt $bytes.Length) { throw 'Invalid ICO image directory.' }
  for ($i=0;$i -lt $count;$i++) {
    $at=6+16*$i
    $length=[long][BitConverter]::ToUInt32($bytes,$at+8)
    $offset=[long][BitConverter]::ToUInt32($bytes,$at+12)
    if ($bytes[$at+3] -ne 0 -or $length -lt 8 -or $offset -lt $tableEnd -or ($offset+$length) -gt $bytes.Length) { throw 'Invalid ICO image entry.' }
  }
  Add-Type -AssemblyName System.Drawing
  $stream=[IO.MemoryStream]::new($bytes)
  try {
    $decoded=[Drawing.Icon]::new($stream)
    try { if ($decoded.Width -lt 1 -or $decoded.Height -lt 1) { throw 'Invalid ICO dimensions.' } } finally { $decoded.Dispose() }
  } finally { $stream.Dispose() }
  return ,$bytes
}
$iconBytes=$null
if (-not $CleanTemplate) {
  if ($PSBoundParameters.ContainsKey('IconPath')) {
    if ([string]::IsNullOrWhiteSpace($IconPath)) { throw 'Provide a real .ico path.' }
    $iconBytes=Read-LauncherIcon $IconPath
  } else {
    $defaultIcon=Join-Path $root 'icons/metube.ico'
    if (Get-Item -LiteralPath $defaultIcon -Force -ErrorAction SilentlyContinue) { $iconBytes=Read-LauncherIcon $defaultIcon }
  }
}
if ($CleanTemplate) {
  & node (Join-Path $root 'scripts/check-release-assets.cjs') --audit
  if ($LASTEXITCODE -ne 0) { throw 'Source asset audit failed.' }
  Push-Location $root
  try {
    & npm --prefix ui ci
    if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
    & npm --prefix ui run build
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
  } finally { Pop-Location }
}
# Private development packages remain unchanged; public distribution requires review evidence.
if ($PublicRelease) {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js is required for public release verification.' }
  & node (Join-Path $root 'scripts/check-release-assets.cjs') --release
  if ($LASTEXITCODE -ne 0) { throw 'Public release blocked: complete the asset and license audit first.' }
}
if (-not $env:JAVA_HOME) { $env:JAVA_HOME = 'C:\Program Files\Java\jdk-17' }
if (-not (Test-Path "$env:JAVA_HOME/bin/javac.exe")) { throw 'Set JAVA_HOME to a JDK 17+ installation.' }
if (-not (Test-Path "$env:JAVA_HOME/bin/jpackage.exe")) { throw "$env:JAVA_HOME has no jpackage; a JDK 17+ is required." }

$appName = 'MeTube'
[xml]$pom = Get-Content -LiteralPath (Join-Path $root 'pom.xml') -Raw -Encoding UTF8
$appVersion = [string]$pom.project.version
if ($appVersion -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a numeric three-part Maven project version for jpackage.' }
$work = if ($CleanTemplate) { Join-Path $root 'target/desktop-clean' } else { Join-Path $root 'target/desktop' }
$staging = Join-Path $work 'input'
$runtime = Join-Path $work 'runtime'
$image = Join-Path $work 'image'
$libs = Join-Path $root 'target/desktop-libs'
$mysqlSource = Join-Path $root '.tools/mysql-8.4.8-winx64'
if (-not (Test-Path "$mysqlSource/bin/mysqld.exe")) { throw 'Run scripts/setup.ps1 first: the portable MySQL server is missing.' }

function Copy-PrunedMysql([string]$source, [string]$stage) {
  # The zip ships 992 MB of debug symbols, docs, installers and unused storage engines.
  New-Item -ItemType Directory -Force -Path "$stage/bin", "$stage/lib", "$stage/lib/plugin", "$stage/share" | Out-Null
  Copy-Item -LiteralPath "$source/bin/mysqld.exe", "$source/bin/mysql.exe" -Destination "$stage/bin"
  Get-ChildItem -LiteralPath "$source/bin" -Filter '*.dll' | Where-Object { $_.Name -notlike '*-debug.dll' } | Copy-Item -Destination "$stage/bin"
  Copy-Item -LiteralPath "$source/lib/libmysql.dll" -Destination "$stage/lib"
  Copy-Item -LiteralPath "$source/lib/private" -Destination "$stage/lib" -Recurse
  # Without this component mysqld logs a load failure on every start.
  Copy-Item -LiteralPath "$source/lib/plugin/component_reference_cache.dll" -Destination "$stage/lib/plugin"
  foreach ($keep in 'english', 'charsets', 'dictionary.txt') { Copy-Item -LiteralPath "$source/share/$keep" -Destination "$stage/share" -Recurse }
  # MySQL 8.4.8's Windows zip ships other locales with errmsg.sys but leaves
  # share/english empty. setup.ps1 now restores the verified English file from
  # scripts/assets, so the copy above normally carries real English messages.
  # If it is still missing, prefer the tracked asset; only as a last resort use
  # a same-format locale so a fresh packaged datadir can initialize at all.
  $english = "$stage/share/english"
  if (-not (Test-Path "$english/errmsg.sys")) {
    $asset = Join-Path $root 'scripts/assets/mysql-8.4.8-english-errmsg.sys'
    if (Test-Path $asset) {
      Copy-Item -LiteralPath $asset -Destination "$english/errmsg.sys"
    } else {
      $fallback = Get-ChildItem -LiteralPath "$source/share" -Directory |
        Where-Object { $_.Name -ne 'english' -and (Test-Path (Join-Path $_.FullName 'errmsg.sys')) } |
        Select-Object -First 1
      if ($fallback) { Copy-Item -LiteralPath (Join-Path $fallback.FullName 'errmsg.sys') -Destination "$english/errmsg.sys" }
    }
  }
  Copy-Item -LiteralPath "$source/LICENSE", "$source/README" -Destination $stage
}

Write-Host '[1/5] Building the web application'
if (-not $SkipBuild) {
  & "$PSScriptRoot/maven.ps1" '--offline' 'clean' 'package' '-DskipTests' 'dependency:copy-dependencies' '-DincludeScope=test' '-DoutputDirectory=target/desktop-libs'
}
if (-not (Test-Path "$root/target/classes/cn/yingku/DesktopLauncher.class")) { throw 'Build the project first (scripts/package-windows.ps1 without -SkipBuild).' }
if (-not (Test-Path "$libs")) { throw 'Dependency jars are missing; re-run without -SkipBuild.' }

Write-Host '[2/5] Staging the application directory'
if (Test-Path $staging) { Remove-Item -LiteralPath $staging -Recurse -Force }
New-Item -ItemType Directory -Force -Path "$staging/webapp", "$staging/database/migrations", "$staging/lib" | Out-Null
# The set is the one start.ps1 boots with, minus the jars that only exist to run the tests.
Copy-Item -LiteralPath (Get-ChildItem -LiteralPath $libs -Filter '*.jar' | Where-Object { $_.Name -notmatch '^(junit|opentest4j|apiguardian|spring-test)' }).FullName -Destination "$staging/lib"
Copy-Item -LiteralPath (Get-ChildItem -LiteralPath "$root/src/main/webapp").FullName -Destination "$staging/webapp" -Recurse
$jarClasses = "$root/target/classes"
if ($CleanTemplate) {
  $jarClasses = Join-Path $work 'classes'
  if (Test-Path $jarClasses) { throw 'Clean classes directory already exists; use a fresh build.' }
  New-Item -ItemType Directory -Path $jarClasses | Out-Null
  Copy-Item -LiteralPath (Get-ChildItem -LiteralPath "$root/target/classes").FullName -Destination $jarClasses -Recurse
  & node (Join-Path $root 'scripts/check-release-assets.cjs') --clean-stage
  if ($LASTEXITCODE -ne 0) { throw 'Clean staging validation failed.' }
  New-Item -ItemType Directory -Path "$staging/notices" | Out-Null
  Copy-Item -LiteralPath "$root/THIRD-PARTY-NOTICES.md","$root/docs/release/dependency-licenses.md","$root/docs/release/clean-preview.md","$root/docs/release/quickstart-and-demo.md","$root/docs/release/offline-backup.md","$root/docs/release/setup-recovery.md","$root/docs/release/shared-video-storage.md" -Destination "$staging/notices"
}
& "$env:JAVA_HOME/bin/jar.exe" '--create' '--file' "$staging/yingku.jar" '--no-manifest' '-C' "$jarClasses" '.'
if ($LASTEXITCODE -ne 0) { throw 'jar failed.' }
if ($CleanTemplate) {
  $entries = & "$env:JAVA_HOME/bin/jar.exe" '--list' '--file' "$staging/yingku.jar"
  if ($LASTEXITCODE -ne 0 -or -not ($entries -contains 'metube-clean-template.flag') -or ($entries | Where-Object { $_ -match '^anime-default-rules/.+\.json$' })) { throw 'Clean JAR validation failed.' }
}
Copy-Item -LiteralPath "$root/database.sql" -Destination "$staging/database/database.sql"
Copy-Item -LiteralPath (Get-ChildItem -LiteralPath "$root/database/migrations" -Filter '*.sql').FullName -Destination "$staging/database/migrations"
Copy-PrunedMysql $mysqlSource "$staging/mysql"
if ($CleanTemplate) {
  $catalog = Join-Path $staging 'mysql/share/english/errmsg.sys'
  $expectedCatalog = Join-Path $root 'scripts/assets/mysql-8.4.8-english-errmsg.sys'
  if (-not (Test-Path -LiteralPath $catalog -PathType Leaf) -or (Get-FileHash -LiteralPath $catalog -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $expectedCatalog -Algorithm SHA256).Hash) {
    throw 'Clean candidate MySQL English catalogue differs from the inventoried bytes.'
  }
  # Obtain the actual HLS license from the verified upstream tarball, not a guessed text.
  & node (Join-Path $root 'scripts/test-vendor-provenance.cjs') (Join-Path $staging 'notices/hls-provenance.json') (Join-Path $staging 'notices/hls')
  if ($LASTEXITCODE -ne 0) { throw 'HLS readable notice collection failed.' }
  & "$PSScriptRoot/test-package-notices.ps1" -AppRoot $staging -Write
}

Write-Host '[3/5] Linking a runtime that only carries what the launcher uses'
. (Join-Path $PSScriptRoot 'runtime-license-evidence.ps1')
$linkedJdkEvidencePath=Join-Path $work 'linked-jdk-evidence.json'
if (-not $SkipJlink -or -not (Test-Path "$runtime/bin/server/jvm.dll")) {
  $hostRelease=Join-Path $env:JAVA_HOME 'release'
  $buildJdk=Get-BuildJdkReleaseEvidence $hostRelease
  if (Test-Path $runtime) { Remove-Item -LiteralPath $runtime -Recurse -Force }
  # A missing module is a NoClassDefFoundError at the first request that touches it — Connector/J
  # needs java.security.jgss during login — so this is the union of `jdeps --print-module-deps` over
  # yingku.jar with the bundled jars on the classpath, plus what only shows up reflectively
  # (the JDBC driver's SASL/GSSAPI and XA paths, EC keys for TLS, JNDI, MyBatis' XML parser).
  # jdk.charsets is the one no jdeps reports: without it Connector/J cannot resolve UTF-8 and
  # negotiates eucjpms for the session, so every Chinese literal fails with error 1267.
  $modules = 'java.base,java.compiler,java.desktop,java.instrument,java.logging,java.management,' +
    'java.naming,java.net.http,java.prefs,java.rmi,java.scripting,java.security.jgss,java.security.sasl,' +
    'java.sql,java.sql.rowset,java.transaction.xa,java.xml,jdk.attach,jdk.charsets,jdk.crypto.ec,jdk.jdi,' +
    'jdk.jfr,jdk.security.auth,jdk.unsupported'
  $jlinkArgs = @('--no-header-files', '--no-man-pages', '--strip-debug', '--compress=2', '--add-modules', $modules, '--output', $runtime)
  & "$env:JAVA_HOME/bin/jlink.exe" @jlinkArgs
  if ($LASTEXITCODE -ne 0) { throw 'jlink failed.' }
  if((Get-BuildJdkReleaseEvidence $hostRelease).sourceReleaseSha256 -cne $buildJdk.sourceReleaseSha256){throw 'Build JDK release changed during linking.'}
  $buildJdk=Complete-LinkedJdkEvidence $buildJdk (Join-Path $runtime 'lib/modules')
  if(Test-Path -LiteralPath $linkedJdkEvidencePath){$null=Assert-EvidenceFile $linkedJdkEvidencePath}
  [IO.File]::WriteAllText($linkedJdkEvidencePath,($buildJdk | ConvertTo-Json -Depth 5),[Text.UTF8Encoding]::new($false))
}
if(-not (Test-Path -LiteralPath $linkedJdkEvidencePath -PathType Leaf)){throw 'No original JDK build evidence for cached runtime; rerun without -SkipJlink.'}
$null=Read-LinkedJdkEvidence $linkedJdkEvidencePath (Join-Path $runtime 'lib/modules') (Join-Path $runtime 'release')
# Checked on every run, including -SkipJlink: a runtime without jdk.charsets boots happily and then
# fails only when a user types Chinese into the library, so this is the last cheap place to catch it.
if (-not (& "$runtime/bin/java.exe" '--list-modules' | Select-String -Quiet 'jdk\.charsets')) {
  throw 'Linked runtime is missing jdk.charsets: Connector/J would negotiate eucjpms for the session and every Chinese value would fail with error 1267.'
}

Write-Host '[4/5] Assembling the app image'
Assert-NoDesktopDataInTarget $root
if (Test-Path $image) { Remove-Item -LiteralPath $image -Recurse -Force }
New-Item -ItemType Directory -Force -Path $image | Out-Null
$jpackageArgs = @(
  '--type', 'app-image', '--name', $appName, '--app-version', $appVersion,
  '--input', $staging, '--main-jar', 'yingku.jar', '--main-class', 'cn.yingku.DesktopLauncher',
  '--runtime-image', $runtime, '--dest', $image, '--java-options', '-Dfile.encoding=UTF-8',
  '--java-options', '-Xms32m', '--java-options', '-Xmx224m', '--java-options', '-XX:+UseG1GC',
  '--java-options', '-XX:+UseStringDeduplication', '--java-options', '-XX:SoftRefLRUPolicyMSPerMB=50',
  '--description', '本地流媒体管理平台：自带的数据库、媒体库与网页端'
)
# Snapshot validated bytes outside the staging input (Maven clean may remove
# the original caller path under target). The icon is embedded, not copied as media.
if ($null -ne $iconBytes) {
  $embeddedIcon=Join-Path $work 'launcher.ico'
  [IO.File]::WriteAllBytes($embeddedIcon,$iconBytes)
  $jpackageArgs+=@('--icon',$embeddedIcon)
}
& "$env:JAVA_HOME/bin/jpackage.exe" @jpackageArgs
if ($LASTEXITCODE -ne 0) { throw 'jpackage failed.' }

Write-Host '[5/5] Result'
$built = Join-Path $image $appName
# Bind producer evidence to the actual assembled image, not just the work directory.
$null=Read-LinkedJdkEvidence $linkedJdkEvidencePath (Join-Path $built 'runtime/lib/modules') (Join-Path $built 'runtime/release')
Copy-Item -LiteralPath "$root/Diagnose-MeTube.cmd" -Destination (Join-Path $built 'Diagnose-MeTube.cmd')
Copy-Item -LiteralPath "$root/docs/release/desktop-diagnostics.txt" -Destination (Join-Path $built 'DIAGNOSTICS.txt')
if ($CleanTemplate) {
  Copy-Item -LiteralPath "$root/docs/release/desktop-first-start.txt" -Destination (Join-Path $built 'START-HERE.txt')
  & "$PSScriptRoot/test-package-notices.ps1" -AppRoot (Join-Path $built 'app')
}
foreach ($part in '', '\app', '\app\mysql', '\app\webapp', '\app\lib', '\runtime') {
  $size = (Get-ChildItem -LiteralPath "$built$part" -Recurse -File | Measure-Object -Property Length -Sum).Sum
  Write-Host ("  {0,-14} {1,8} MB" -f ($(if ($part) { $part.TrimStart('\') } else { 'total' }), [Math]::Round($size / 1MB, 1)))
}
if ($CleanTemplate) { Write-Host 'PRIVATE CLEAN TEMPLATE ONLY. Distribution reviews still open; do not publish.' }
elseif (-not $PublicRelease) { Write-Host 'PRIVATE FULL EXPERIENCE ONLY. Noncommercial intent does not grant redistribution rights.' }
Write-Host "Executable: $built/$appName.exe"
Write-Host ('Architecture: ' + (& "$built/runtime/bin/java.exe" -Xinternalversion))
Write-Host ('User data, media and the generated database live in %LOCALAPPDATA%\MeTube\data. If that folder refuses a write, the same files land in a "data" folder beside ' + $appName + '.exe instead, which makes the package portable; the first line of data\mysql\log\desktop.log says which one was used.')
