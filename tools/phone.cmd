@echo off
rem Run an adb command on the phone, over USB if plugged in, otherwise over Wi-Fi debugging.
setlocal
set ADB=F:\phone-backup\tools\platform-tools\adb.exe
%ADB% start-server >nul 2>&1
set TARGET=
for /f "tokens=1" %%d in ('%ADB% devices ^| findstr /r /c:"device$"') do set TARGET=%%d
if defined TARGET goto run
ping -n 6 127.0.0.1 >nul
for /f "tokens=3" %%a in ('%ADB% mdns services ^| findstr _adb-tls-connect') do set TARGET=%%a
if not defined TARGET (
  echo NO PHONE: plug it in, or switch on Wireless debugging on the same Wi-Fi.
  exit /b 1
)
%ADB% connect %TARGET% >nul
:run
%ADB% -s %TARGET% %*
