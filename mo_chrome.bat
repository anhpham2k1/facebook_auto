@echo off
chcp 65001 >nul
setlocal

set "CHROME_EXE=C:\Program Files\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME_EXE%" (
    set "CHROME_EXE=C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
)
if not exist "%CHROME_EXE%" (
    set "CHROME_EXE=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
)

if not exist "%CHROME_EXE%" (
    echo [LOI] Khong tim thay trinh duyet Google Chrome tren may!
    pause
    exit /b 1
)

set "PROFILE_DIR=%~dp0chrome_profile"
if not exist "%PROFILE_DIR%" mkdir "%PROFILE_DIR%"

echo Dang mo Google Chrome voi cong dieu khien noi bo 127.0.0.1:9222...
echo Thu muc profile rieng: %PROFILE_DIR%
echo.
echo LUU Y:
echo  - Lan dau mo, hay dang nhap Facebook tren cua so Chrome nay.
echo  - Giu nguyen cua so Chrome va tab Facebook dang mo, sau do chay chay_thu.bat hoac chay_tool.bat.
echo.

start "" "%CHROME_EXE%" --remote-debugging-port=9222 --user-data-dir="%PROFILE_DIR%" --no-first-run --no-default-browser-check "https://www.facebook.com/"
endlocal
