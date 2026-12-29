@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Сначала установите Node.js LTS с https://nodejs.org/
  pause
  exit /b 1
)
set "PATH=%PATH%;%ProgramFiles%\cloudflared;%ProgramFiles(x86)%\cloudflared"
where cloudflared.exe >nul 2>&1
if errorlevel 1 (
  echo Для доступа с телефона через интернет нужен Cloudflare Tunnel.
  choice /C YN /M "Установить cloudflared через WinGet? Y - да, N - нет"
  if errorlevel 2 exit /b 1
  winget install --id Cloudflare.cloudflared --exact --source winget
  where cloudflared.exe >nul 2>&1
  if errorlevel 1 (
    echo После установки откройте Start-Internet.cmd заново.
    echo Если WinGet недоступен, скачайте cloudflared.exe с официального сайта Cloudflare.
    pause
    exit /b 1
  )
)
echo Интернет v13. Создаём временную ссылку на пульт через Cloudflare...
node wifi.cjs --internet
pause
