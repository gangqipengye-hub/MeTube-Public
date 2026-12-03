@echo off
setlocal DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start.ps1" -SkipBuild
if errorlevel 1 (
  echo MeTube could not start. Review the message above.
  pause
  popd
  exit /b 1
)
popd
start "" "http://127.0.0.1:8080/yingku/"
