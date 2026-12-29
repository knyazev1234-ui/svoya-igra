@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Интернет v16. Подключение через Pinggy SDK.
where node.exe >nul 2>&1
if errorlevel 1 goto node
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 18 ? 0 : 1)"
if errorlevel 1 goto node
if not exist "pinggy\package.json" goto unpack
if exist "pinggy\node_modules\@pinggy\pinggy\package.json" goto start
where npm.cmd >nul 2>&1
if errorlevel 1 goto node
echo Для пульта нужен официальный пакет @pinggy/pinggy в папке игры.
choice /C YN /M "Установить через npm? Y - да, N - отмена"
if errorlevel 2 exit /b 1
call npm.cmd --prefix "%CD%\pinggy" install --no-fund --no-audit --fetch-retries=1
if errorlevel 1 goto installerror
:start
node wifi.cjs --internet
pause
exit /b
:unpack
echo Распакуйте весь архив v16 в новую папку.
goto end
:node
echo Установите Node.js LTS с npm с сайта https://nodejs.org/
goto end
:installerror
echo Ошибка установки пакета. Проверьте строки npm выше и доступ к npm и GitHub.
:end
pause
exit /b 1
