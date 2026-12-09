@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo === CHE DO CHAY THU (DRY-RUN - KHONG BAM NUT DANG) ===
echo.
node src/index.js --dry-run %*
echo.
pause
