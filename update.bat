@echo off
setlocal
title JUWAIRIA - Update Files Only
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

echo Checking current branch...
for /f "delims=" %%B in ('git branch --show-current') do set CURRENT_BRANCH=%%B
if not "%CURRENT_BRANCH%"=="store-upgrade" (
  echo ERROR: This folder is on branch "%CURRENT_BRANCH%".
  echo Switch to store-upgrade before updating.
  pause
  exit /b 3
)

echo.
echo Downloading the latest store and admin files...
git pull --ff-only origin store-upgrade
if errorlevel 1 (
  echo.
  echo UPDATE FAILED. Your local files were not reset or deleted.
  pause
  exit /b 4
)

echo.
echo Checking project dependencies...
call npm install
if errorlevel 1 (
  echo Dependency installation failed.
  pause
  exit /b 5
)

echo.
echo ==========================================
echo UPDATE COMPLETE
echo Store: http://localhost:3000
echo Admin: http://localhost:3000/admin/
echo.
echo Files updated only. No browser or server was opened.
echo ==========================================
pause
exit /b 0
