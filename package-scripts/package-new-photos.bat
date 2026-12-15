@echo off
rem Package after adding or replacing photos: compress public/photos (quality 80), skip npm install.
rem Same as: package.ps1 -SkipInstall -CompressPhotos
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0package.ps1" -SkipInstall -CompressPhotos %*
echo.
pause
