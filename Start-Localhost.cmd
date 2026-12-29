@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Сначала установите Node.js LTS с https://nodejs.org/
  pause
  exit /b 1
)
if not exist "%SystemRoot%\System32\OpenSSH\ssh.exe" goto missing
if not exist "%SystemRoot%\System32\OpenSSH\ssh-keyscan.exe" goto missing
echo Интернет v15. Подключаем пульт через localhost.run...
node wifi.cjs --internet --localhost-run
pause
exit /b
:missing
echo В дополнительных компонентах Windows установите «Клиент OpenSSH».
pause
exit /b 1
