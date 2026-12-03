@echo off
setlocal
if not exist "%~dp0runtime\bin\java.exe" (
 echo PACKAGE_INCOMPLETE: Extract the entire verified ZIP again into a new folder.
 if "%~1"=="" pause
 exit /b 1
)
if not exist "%~dp0app\yingku.jar" (
 echo PACKAGE_INCOMPLETE: Extract the entire verified ZIP again into a new folder.
 if "%~1"=="" pause
 exit /b 1
)
"%~dp0runtime\bin\java.exe" -cp "%~dp0app\yingku.jar" cn.yingku.DesktopDiagnostics %*
set "result=%ERRORLEVEL%"
if "%~1"=="" pause
exit /b %result%
