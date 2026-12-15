@echo off
rem Full package with new photos: npm install + compress public/photos (quality 80) + build installer.
rem Use when dependencies changed and photos were added at the same time.
rem Same as: package.ps1 -CompressPhotos
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0package.ps1" -CompressPhotos %*
echo.
pause
