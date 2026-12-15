@echo off
rem Only compress public/photos (quality 80), do not build. Use to check the result in npm run dev before packaging.
rem Same as: package.ps1 -CompressOnly -SkipInstall
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0package.ps1" -CompressOnly -SkipInstall %*
echo.
pause
