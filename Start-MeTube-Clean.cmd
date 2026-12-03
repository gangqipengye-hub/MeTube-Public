@echo off
setlocal DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-clean.ps1"
if errorlevel 1 (
  echo Clean preview could not start. Review the message above.
  pause
  popd
  exit /b 1
)
popd
start "" "http://127.0.0.1:8080/yingku/"
