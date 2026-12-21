@echo off
setlocal
title FaceSort
cd /d "%~dp0"

if exist ".venv\installed.ok" goto run

echo.
echo  FaceSort - first run: installing. This takes 5-10 minutes. Please wait...
echo.

rem --- find Python and create the environment (tries py launcher, then usual install folders) ---
for %%V in (3.13 3.12 3.11) do (
  if not exist ".venv\Scripts\python.exe" py -%%V -m venv .venv >nul 2>&1
)
for %%D in (Python313 Python312 Python311) do (
  if not exist ".venv\Scripts\python.exe" if exist "%LocalAppData%\Programs\Python\%%D\python.exe" "%LocalAppData%\Programs\Python\%%D\python.exe" -m venv .venv
)
if not exist ".venv\Scripts\python.exe" python -m venv .venv >nul 2>&1

if not exist ".venv\Scripts\python.exe" (
  echo.
  echo  Python 3.13 was not found on this computer.
  echo  Install it from https://www.python.org/downloads/ and run start.bat again.
  echo.
  pause
  exit /b
)

".venv\Scripts\python.exe" -m pip install --upgrade pip
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 (
  echo.
  echo  Installing packages failed. Take a screenshot of the text above and send it.
  echo.
  pause
  exit /b
)
echo ok> ".venv\installed.ok"

:run
echo.
echo  ============================================================
echo   FaceSort is starting. KEEP THIS WINDOW OPEN while you use it.
echo   Your OWNER passcode appears below in a few seconds.
echo  ============================================================
echo.
echo   To put it online for other people: double-click go_online.bat
echo.
start "" /min powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 8; Start-Process 'http://127.0.0.1:8000'"
".venv\Scripts\python.exe" -m uvicorn app:app --host 0.0.0.0 --port 8000
echo.
echo  FaceSort stopped. Take a screenshot of any error above and send it.
pause
