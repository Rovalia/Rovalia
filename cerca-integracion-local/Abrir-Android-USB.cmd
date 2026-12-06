@echo off
where node.exe >nul 2>nul
if errorlevel 1 (
  echo No se encontro Node.js. Abre esta carpeta en el equipo donde preparaste Cerca.
  pause
  exit /b 1
)
node.exe "%~dp0vista-local.cjs" --android
if errorlevel 1 pause
