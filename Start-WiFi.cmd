@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Установите Node.js LTS с https://nodejs.org/ и повторите запуск.
  pause
  exit /b 1
)
echo Локальная игра v12. Определяем адрес компьютера...
node wifi.cjs
pause
