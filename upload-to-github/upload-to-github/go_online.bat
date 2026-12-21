@echo off
title FaceSort - ONLINE
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo.
  echo  Run start.bat first to install FaceSort.
  echo.
  pause
  exit /b
)
".venv\Scripts\python.exe" go_online.py
echo.
pause
