@echo off
rem Double-click to build the Christmas Tree desktop installer (see scripts\package.ps1)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\package.ps1" %*
echo.
pause
