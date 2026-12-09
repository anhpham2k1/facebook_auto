@echo off
chcp 65001 >nul
setlocal

set "EXT_DIR=%~dp0chrome_extension"
if not exist "%EXT_DIR%\manifest.json" (
    echo [LOI] Khong tim thay thu muc chrome_extension\manifest.json!
    pause
    exit /b 1
)

powershell -NoProfile -Command "Set-Clipboard -Value '%EXT_DIR%'" >nul 2>&1

set "CHROME_EXE=C:\Program Files\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME_EXE%" (
    set "CHROME_EXE=C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
)
if not exist "%CHROME_EXE%" (
    set "CHROME_EXE=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
)

echo ====================================================================
echo   CAI DAT EXTENSION "TRO LY DANG BAI NHOM FACEBOOK" VAO CHROME
echo ====================================================================
echo.
echo [OK] Da copy san duong dan thu muc extension vao Clipboard:
echo      %EXT_DIR%
echo.
echo Dang mo trang chrome://extensions tren Chrome cua ban...
echo.
echo Lam nhanh 3 thao tac tren Chrome (mat 5 giay):
echo   1. Bat cong tac "Che do danh cho nha phat trien" (goc tren phai)
echo   2. Bam nut "Tai tien ich da giai nen" (Load unpacked - goc tren trai)
echo   3. Bam vao o chon thu muc -> nhan Ctrl + V -> Enter -> Chon thu muc
echo.
echo Sau khi cai xong: bam icon manh ghep (Extensions) tren goc phai Chrome
echo -> ghim "Tro Ly Dang Bai Nhom Facebook" -> bam vao icon de mo Side Panel!
echo ====================================================================

if exist "%CHROME_EXE%" (
    start "" "%CHROME_EXE%" "chrome://extensions"
) else (
    echo [LUU Y] Hay mo Chrome va go chrome://extensions vao thanh dia chi.
)

echo.
pause
endlocal
