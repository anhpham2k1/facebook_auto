@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo === DANG CHAY TOOL DANG BAI NHOM FACEBOOK ===
echo.
node src/index.js %*
echo.
pause
