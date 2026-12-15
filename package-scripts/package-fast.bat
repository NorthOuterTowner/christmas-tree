@echo off
rem Fastest package: skip npm install. Use when only code, letter, config or sounds changed (dependencies unchanged).
rem Same as: package.ps1 -SkipInstall
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0package.ps1" -SkipInstall %*
echo.
pause
