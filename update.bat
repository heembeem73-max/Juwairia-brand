@echo off
setlocal
title JUWAIRIA - GitHub Update
cd /d "%~dp0"

echo.
echo ==========================================
echo        JUWAIRIA - UPDATE FROM GITHUB
echo ==========================================
echo.

where git >nul 2>nul
if errorlevel 1 (
  echo ERROR: Git is not installed or not in PATH.
  pause
  exit /b 1
)

if not exist ".git" (
  echo ERROR: This folder is not connected to Git.
  pause
  exit /b 2
)

git pull --ff-only origin store-upgrade
if errorlevel 1 (
  echo Update failed. No reset was performed.
  pause
  exit /b 3
)

call npm install
if errorlevel 1 (
  echo Dependency installation failed.
  pause
  exit /b 4
)

echo.
echo Starting JUWAIRIA server without opening a browser...
start "JUWAIRIA SERVER" cmd /k "cd /d ""%~dp0"" && npm run dev"
echo.
echo Update complete. Store: http://localhost:3000
 echo Admin: http://localhost:3000/admin/
exit /b 0
