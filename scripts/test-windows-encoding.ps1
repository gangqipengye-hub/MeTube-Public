# Regression for Windows PowerShell 5.1 ANSI decoding and UTF-8 XML/log files.
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$pomPath=Join-Path $root 'pom.xml'
$pack=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'package-windows.ps1') -Raw -Encoding UTF8
$match=[regex]::Match($pack,"(?m)^\[xml\]\x24pom = Get-Content -LiteralPath \(Join-Path \x24root 'pom.xml'\) -Raw -Encoding UTF8\r?$")
if(-not $match.Success){throw 'Package POM read must explicitly use UTF-8.'}
& ([scriptblock]::Create($match.Value + [Environment]::NewLine + 'if ($pom.project.version -ne "1.0.0") { throw "Wrong project version" }; $pom.project.name')) | Out-Null
$expected='MeTube '+(-join ([char[]]@(0x672c,0x5730,0x6d41,0x5a92,0x4f53,0x7ba1,0x7406,0x5e73,0x53f0)))
[xml]$xml=Get-Content -LiteralPath $pomPath -Raw -Encoding UTF8
if($xml.project.name -cne $expected){throw 'Chinese POM name corrupted.'}
# Exercise a CP936-sensitive UTF-8 file, including the final character before XML markup.
$utf8=New-Object System.Text.UTF8Encoding($false)
$tmp=Join-Path ([IO.Path]::GetTempPath()) ('metube-encoding-'+[guid]::NewGuid()+'.xml')
try {
 [IO.File]::WriteAllText($tmp,('<project><name>'+$expected+'</name></project>'),$utf8)
 [xml]$probe=Get-Content -LiteralPath $tmp -Raw -Encoding UTF8
 if($probe.project.name -cne $expected){throw 'BOM-less XML regression.'}
 try {
  if($PSVersionTable.PSEdition -eq 'Core'){[Text.Encoding]::RegisterProvider([Text.CodePagesEncodingProvider]::Instance)}
  $wrong=[Text.Encoding]::GetEncoding(936).GetString([IO.File]::ReadAllBytes($tmp))
  if($wrong.Contains($expected)){throw 'CP936 regression fixture did not exercise mojibake.'}
 } catch { throw ('CP936 simulation failed: '+$_.Exception.Message) }
 $pattern='\u672a\u80fd\u6267\u884c'
 $message=-join ([char[]]@(0x672a,0x80fd,0x6267,0x884c))
 [IO.File]::WriteAllText($tmp,$message,$utf8)
 if((Get-Content -LiteralPath $tmp -Raw -Encoding UTF8) -notmatch $pattern){throw 'UTF-8 log matcher failed.'}
} finally {Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue}
Write-Host ('Windows UTF-8 XML/log and simulated CP936 regression passed; PowerShell '+$PSVersionTable.PSVersion)
