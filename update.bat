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
  echo Install Git for Windows, then run this file again.
  echo https://git-scm.com/download/win
  pause
  exit /b 1
)

if not exist ".git" (
  echo This folder is not connected to Git yet.
  echo One-time setup is required before updates can be pulled.
  echo Please tell ChatGPT that you ran this and saw this message.
  pause
  exit /b 2
)

git pull --ff-only origin store-upgrade
if errorlevel 1 (
  echo.
  echo Update could not be completed. Your local files were not reset.
  pause
  exit /b 3
)

if exist "package.json" (
  call npm install
  if errorlevel 1 (
    echo.
    echo Dependencies could not be updated.
    pause
    exit /b 4
  )
)

echo.
echo Update completed. If the website does not refresh, restart its server window.
echo Your .env, data and uploads folders are excluded from Git updates.
pause
