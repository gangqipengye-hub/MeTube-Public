$ErrorActionPreference='Stop'
. "$PSScriptRoot/setup-state.ps1"
. "$PSScriptRoot/local-db-probe.ps1"
function Assert-True($condition,[string]$message) { if(-not $condition){throw $message} }
function Assert-Blocked([scriptblock]$action) {
 $blocked=$false
 try{& $action | Out-Null}catch{$blocked=$true}
 if(-not $blocked){throw 'Expected safe refusal.'}
}
$root=Join-Path ([System.IO.Path]::GetTempPath()) ('metube-setup-fixture-' + [guid]::NewGuid())
# Construct the non-ASCII folder from code points so Windows PowerShell 5.1 can read this script.
$project=Join-Path $root ('project ' + [char]0x5a92 + [char]0x4f53)
$local=Join-Path $project '.local'
try {
 New-Item -ItemType Directory -Path "$local/mysql" -Force | Out-Null
 $first=Get-SetupJournal $local
 Assert-True ($first.root -cmatch '^[a-f0-9]{48}$' -and $first.app -cmatch '^[a-f0-9]{48}$' -and $first.root -ne $first.app) 'Invalid random credentials.'
 Write-SetupSettings $project $first
 New-Item -ItemType Directory -Path "$local/mysql/data/mysql" -Force | Out-Null
 Set-Content -LiteralPath "$local/mysql/data/keep" -Value 'fixture'
 $retry=Get-SetupJournal $local
 Assert-True ($retry.root -ceq $first.root -and $retry.app -ceq $first.app) 'Credentials changed after interrupted setup.'
 Write-SetupSettings $project $retry
 $settings=Get-Content -LiteralPath "$local/application.properties" -Raw -Encoding UTF8
 Assert-True ($settings.Contains('\u5a92\u4f53')) 'Non-ASCII path did not round-trip through Java properties encoding.'
 $iniBytes=[System.IO.File]::ReadAllBytes("$local/mysql-client.ini")
 Assert-True ($iniBytes[0] -eq 91) 'Client INI contains an unexpected BOM.'
 Assert-True ((Get-Content -LiteralPath "$local/mysql/data/keep" -Encoding UTF8) -eq 'fixture') 'Existing bytes were modified.'
 $expected=Join-Path $local 'mysql/data'
 Assert-True (Test-DatabaseDirectory ($expected.Replace('\','/') + '/') $expected) 'Expected path refused.'
 Assert-True (-not (Test-DatabaseDirectory ($expected + '-other') $expected)) 'Different database accepted.'
 $hex=[BitConverter]::ToString([Text.Encoding]::UTF8.GetBytes($expected)).Replace('-','')
 $row='METUBE_DATADIR:'+$hex
 Assert-True ((ConvertFrom-DatabaseIdentityRow @('mysql warning',$row)) -ceq $expected) 'Unicode identity did not round trip.'
 Assert-Blocked { ConvertFrom-DatabaseIdentityRow @($row,$row) }
 Assert-Blocked { ConvertFrom-DatabaseIdentityRow @('METUBE_DATADIR:FF') }
 Assert-Blocked { ConvertFrom-DatabaseIdentityRow @('METUBE_DATADIR:0') }
 Assert-Blocked { ConvertFrom-DatabaseIdentityRow @('unexpected path') }
 $normalArguments=@(Get-LocalMysqlArguments (Join-Path $local 'mysql-client.ini'))
 Assert-True ($normalArguments[0] -eq ('--defaults-file='+(Join-Path $local 'mysql-client.ini')) -and $normalArguments[1] -eq '--no-login-paths') 'Client must use only the selected option file.'
 $bootstrapArguments=@(Get-LocalMysqlArguments (Join-Path $local 'mysql-client.ini') -Bootstrap)
 Assert-True ($bootstrapArguments[0] -ceq '--no-defaults' -and $bootstrapArguments[1] -ceq '--no-login-paths' -and $bootstrapArguments[2] -ceq '--skip-password') 'Bootstrap option-file flags must precede normal client options.'
 # Replace only the probe function with a synthetic reply, never start or connect to a real DB.
 $script:probeReplies=@($expected)
 function Invoke-LocalMysqlProbe([string]$Mysql,[string[]]$Arguments) {
  if($script:probeReplies.Count -eq 0){return $null}
  $result=$script:probeReplies[0]
  # Pipeline enumeration drops null replies, which model a failed login.
  if($script:probeReplies.Count -gt 1){
   $script:probeReplies=@($script:probeReplies[1..($script:probeReplies.Count-1)])
  }else{$script:probeReplies=@()}
  return $result
 }
 Assert-True ((Get-LocalDatabaseMode 'fixture' $local) -eq 'configured') 'Authenticated database rejected.'
 $script:probeReplies=@(($expected + '-other'))
 Assert-Blocked { Get-LocalDatabaseMode 'fixture' $local }
 $script:probeReplies=@($null,$expected)
 Assert-True ((Get-LocalDatabaseMode 'fixture' $local -AllowBootstrap) -eq 'bootstrap') 'Journaled bootstrap rejected.'
 $script:probeReplies=@($null,$expected)
 Assert-True ((Get-LocalDatabaseMode 'fixture' $local) -eq 'unavailable') 'Normal startup allowed passwordless database.'
 $script:probeReplies=@($null,($expected + '-other'))
 Assert-Blocked { Get-LocalDatabaseMode 'fixture' $local -AllowBootstrap }
 Remove-Item -LiteralPath "$local/setup-pending.json"
 Assert-Blocked { Get-SetupJournal $local }
 $script:probeReplies=@($null,$expected)
 Assert-Blocked { Get-LocalDatabaseMode 'fixture' $local -AllowBootstrap }
 Assert-Blocked { Assert-SetupInitialized $local }
 Write-SetupFile "$local/mysql/my.ini" '[mysqld]'
 Assert-SetupInitialized $local
 Write-Host 'Setup state fixture passed (password persistence, Unicode paths, partial recovery, identity and bootstrap refusal).'
} finally {
 if(Test-Path -LiteralPath $root){Remove-Item -LiteralPath $root -Recurse -Force}
}
