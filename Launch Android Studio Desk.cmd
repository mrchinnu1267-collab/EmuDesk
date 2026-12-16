@echo off
cd /d "%~dp0"
set ELECTRON_RUN_AS_NODE=

if not exist "%~dp0node_modules\electron\dist\electron.exe" (
  echo Installing dependencies...
  call npm.cmd install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)

if not exist "%~dp0dist\index.html" (
  echo Building UI bundle...
  call npm.cmd run build
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
