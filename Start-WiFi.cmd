@echo off
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js LTS from https://nodejs.org/ and run Start-WiFi.cmd again.
  pause
  exit /b 1
)
node wifi.cjs
pause
