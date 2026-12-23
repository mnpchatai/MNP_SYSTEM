@echo off
rem MNP redesign demo: double-click to open. Uses Node.js for localhost; without Node.js it opens the same page as a local file.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  start "" "site\index.html"
  exit /b
)
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:5190/"
node static-server.mjs
pause
