@echo off
chcp 65001 >nul
title Robot de Mobility - Cargas QR
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Falta Node.js, un programa gratis que usa el robot. Se instala ahora.
  echo Cuando termine, cerra esta ventana y volve a abrir "Instalar robot".
  echo.
  winget install -e --id OpenJS.NodeJS.LTS
  pause
  exit /b
)
node instalar.mjs
pause
