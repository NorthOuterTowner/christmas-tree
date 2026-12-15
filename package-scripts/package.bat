@echo off
rem Full package: npm install + build installer. Use for the first package, after package.json changes or after pulling new code.
rem Same as: package.ps1 (no parameters). Extra parameters are passed through.
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0package.ps1" %*
echo.
pause
