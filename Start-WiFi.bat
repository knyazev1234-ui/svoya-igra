@echo off
cd /d "%~dp0"
set "PY=py -3"
where py >nul 2>nul || set "PY=python"
%PY% -c "import sys; assert sys.version_info >= (3,10)" || goto missing
%PY% -c "import aiohttp" 2>nul
if not errorlevel 1 goto start
%PY% -m pip install "aiohttp>=3.13.4,<4" || goto failed
:start
%PY% wifi.py
goto failed
:missing
echo Install Python 3.10+ from https://www.python.org/downloads/windows/
:failed
pause
