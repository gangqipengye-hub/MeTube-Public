# Dot-source this helper before any build cleanup. target is disposable only when
# it contains no portable/custom desktop library and no unreviewed reparse points.
function Assert-NoDesktopDataInTarget([string]$ProjectRoot) {
  $target = [System.IO.Path]::GetFullPath((Join-Path $ProjectRoot 'target'))
  $prefix = $target.TrimEnd([char[]]@('\','/')) + [System.IO.Path]::DirectorySeparatorChar
  if ($env:METUBE_DATA_DIR) {
    $custom = [System.IO.Path]::GetFullPath($env:METUBE_DATA_DIR)
    if ($custom.Equals($target,[StringComparison]::OrdinalIgnoreCase) -or $custom.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)) {
      throw 'METUBE_DATA_DIR is inside disposable target. Move your library outside target before any build cleanup.'
    }
  }
  if (-not (Test-Path -LiteralPath $target)) { return }
  $rootItem = Get-Item -LiteralPath $target -Force -ErrorAction Stop
  if (-not $rootItem.PSIsContainer -or ($rootItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) {
    throw 'Unsafe target directory; refusing build cleanup.'
  }
  # Both package variants can contain fallback portable data beside MeTube.exe.
  foreach ($variant in @('desktop','desktop-clean')) {
    $portable = Join-Path $target "$variant/image/MeTube/data"
    if (Test-Path -LiteralPath $portable) {
      throw 'Portable desktop data exists under target. Stop the app, verify a backup and move the data outside target before building.'
    }
  }
  $pending = New-Object 'System.Collections.Generic.Stack[string]'
  $pending.Push($target)
  while ($pending.Count -gt 0) {
    $directory = $pending.Pop()
    foreach ($item in (Get-ChildItem -LiteralPath $directory -Force -ErrorAction Stop)) {
      if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
        throw 'A reparse point exists under target; refusing automatic cleanup.'
      }
      if ($item.Name -in @('desktop.properties','.desktop.lock','.desktop-clean','mysql-client.ini')) {
        throw 'A possible desktop library exists under target. Refusing automatic cleanup.'
      }
      if ($item.PSIsContainer) {
        if ($item.Name -eq 'data' -and $item.Parent.Name -eq 'mysql') {
          throw 'A possible MySQL data directory exists under target. Refusing automatic cleanup.'
        }
        $pending.Push($item.FullName)
      }
    }
  }
}
