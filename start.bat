@echo off
setlocal
cd /d "%~dp0"

if not exist "node_modules\express" (
  echo [1/3] Installing dependencies...
  call npm install
  if errorlevel 1 exit /b 1
)

echo [2/3] Building frontend...
call npm run build
if errorlevel 1 exit /b 1

echo [3/3] Starting server and opening http://localhost:3001 ...
start "" powershell -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:3001'"
call npm start
