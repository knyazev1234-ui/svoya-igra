@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Интернет v16.3. Готовый клиент Pinggy для Windows.
where node.exe >nul 2>&1
if errorlevel 1 goto node
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 18 ? 0 : 1)"
if errorlevel 1 goto node
if not exist "cli-tunnel.cjs" goto unpack
if not exist "pinggy\download.cjs" goto unpack
node pinggy\download.cjs --check
if not errorlevel 1 goto start
echo Требуется загрузить Pinggy CLI 0.7.3 в папку игры с GitHub.
choice /C YN /M "Скачать и запустить клиент для пультов? Y - да, N - отмена"
if errorlevel 2 exit /b 1
node pinggy\download.cjs
if errorlevel 1 goto end
:start
node wifi.cjs --internet
goto end
:unpack
echo Распакуйте весь архив v16.3 в новую папку.
goto end
:node
echo Установите Node.js версии 18 или новее с https://nodejs.org/
:end
pause
exit /b
