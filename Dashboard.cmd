@echo off
chcp 65001 >nul
title Dashboard du portfolio
cd /d "%~dp0"
rem Sans installation de Node.js ou de Git, utilise les copies deja presentes sur cet ordinateur.
set "OUTILS=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies"
set "PATH=%PATH%;%OUTILS%\node\bin;%OUTILS%\native\git\cmd"
where node >nul 2>nul || (echo Node.js 24 est introuvable. Installez-le depuis https://nodejs.org, puis reessayez. & pause & exit /b 1)
node "scripts\dashboard.js"
echo.
pause
