#requires -Version 7.0
<##
  Refresh the locally hosted, unmodified official Google Fonts WOFF2 subsets.
  Run from PowerShell 7. Network is required only when refreshing the assets.
  Existing MeTube typography overrides are preserved below their marker.
##>
$ErrorActionPreference = 'Stop'
$fontProject = Split-Path -Parent $PSScriptRoot
$fontStatic = Join-Path $fontProject 'src/main/webapp/static'
$fontArchive = Join-Path $fontProject 'docs/ui/font-sources'
$fontStylesheet = Join-Path $fontStatic 'css/typography.css'
$fontCssUrl = 'https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400..800&family=Noto+Serif+SC:wght@400..700&family=Titan+One&family=JetBrains+Mono:wght@400..700&display=swap'
$fontAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
$fontSlugs = @{ 'Noto Sans SC'='noto-sans-sc'; 'Noto Serif SC'='noto-serif-sc'; 'Titan One'='titan-one'; 'JetBrains Mono'='jetbrains-mono' }
$fontUpstream = @{ 'Noto Sans SC'='notosanssc'; 'Noto Serif SC'='notoserifsc'; 'Titan One'='titanone'; 'JetBrains Mono'='jetbrainsmono' }
New-Item -ItemType Directory -Path $fontArchive -Force | Out-Null
$fontCss = (Invoke-WebRequest -Uri $fontCssUrl -UserAgent $fontAgent -UseBasicParsing).Content
[IO.File]::WriteAllText((Join-Path $fontArchive 'google-fonts.css'), $fontCss)
$fontIndex = @{}
$fontAssets = @()
$fontLocalCss = $fontCss
foreach ($fontFace in [regex]::Matches($fontCss, '(?s)@font-face\s*\{(.*?)\}')) {
    $fontFamily = [regex]::Match($fontFace.Value, "font-family:\s*'([^']+)'").Groups[1].Value
    $fontSource = [regex]::Match($fontFace.Value, 'src:\s*url\((https://[^)]+\.woff2)\)').Groups[1].Value
    if (-not $fontSlugs.ContainsKey($fontFamily) -or ([uri]$fontSource).Host -ne 'fonts.gstatic.com') {
        throw 'Unexpected font family or non-official WOFF2 source.'
    }
    if (-not $fontIndex.ContainsKey($fontFamily)) { $fontIndex[$fontFamily] = 0 }
    $fontSlug = $fontSlugs[$fontFamily]
    $fontName = '{0}-{1:d3}.woff2' -f $fontSlug, $fontIndex[$fontFamily]
    $fontIndex[$fontFamily]++
    $fontDirectory = Join-Path $fontStatic "fonts/$fontSlug"
    New-Item -ItemType Directory -Path $fontDirectory -Force | Out-Null
    $fontAssets += [pscustomobject]@{ family=$fontFamily; url=$fontSource; path=(Join-Path $fontDirectory $fontName); relative="fonts/$fontSlug/$fontName" }
    $fontLocalCss = $fontLocalCss.Replace($fontSource, "../fonts/$fontSlug/$fontName")
}
if ($fontAssets.Count -lt 3) { throw 'The official CSS did not contain the expected font families.' }
$fontResults = $fontAssets | ForEach-Object -Parallel {
    $ErrorActionPreference = 'Stop'
    Invoke-WebRequest -Uri $_.url -OutFile $_.path -UseBasicParsing
    $fontBytes = [IO.File]::ReadAllBytes($_.path)
    if ($fontBytes.Length -lt 4 -or [Text.Encoding]::ASCII.GetString($fontBytes, 0, 4) -ne 'wOF2') { throw "Invalid WOFF2: $($_.path)" }
    [pscustomobject]@{ family=$_.family; path=$_.relative; source=$_.url; bytes=$fontBytes.Length; sha256=(Get-FileHash -LiteralPath $_.path -Algorithm SHA256).Hash.ToLowerInvariant() }
} -ThrottleLimit 6
if (@($fontResults).Count -ne $fontAssets.Count) { throw 'Some WOFF2 downloads failed; the local stylesheet and manifest were not replaced.' }
foreach ($fontFamily in $fontSlugs.Keys) {
    $fontLicense = "https://raw.githubusercontent.com/google/fonts/main/ofl/$($fontUpstream[$fontFamily])/OFL.txt"
    Invoke-WebRequest -Uri $fontLicense -OutFile (Join-Path $fontStatic "fonts/$($fontSlugs[$fontFamily])/OFL.txt") -UseBasicParsing
}
$fontMarker = '/* MeTube typography overrides */'
$fontOverrides = ''
if (Test-Path -LiteralPath $fontStylesheet) {
    $fontExisting = [IO.File]::ReadAllText($fontStylesheet)
    $fontOffset = $fontExisting.IndexOf($fontMarker, [StringComparison]::Ordinal)
    if ($fontOffset -ge 0) { $fontOverrides = $fontExisting.Substring($fontOffset) }
}
$fontHeader = "/* Official Google Fonts WOFF2 subsets, locally hosted. Sources and OFL licenses: docs/ui/fonts.md. */`n"
[IO.File]::WriteAllText($fontStylesheet, $fontHeader + $fontLocalCss + "`n" + $fontOverrides)
$fontManifest = [ordered]@{ retrieved=(Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'); cssSource=$fontCssUrl; files=@($fontResults | Sort-Object path) }
[IO.File]::WriteAllText((Join-Path $fontArchive 'manifest.json'), ($fontManifest | ConvertTo-Json -Depth 5))
$fontResults | Group-Object family | ForEach-Object {
    [pscustomobject]@{ Family=$_.Name; Files=$_.Count; Bytes=($_.Group | Measure-Object bytes -Sum).Sum }
} | Format-Table -AutoSize
Write-Output "Updated $fontStylesheet; all WOFF2 signatures verified."
