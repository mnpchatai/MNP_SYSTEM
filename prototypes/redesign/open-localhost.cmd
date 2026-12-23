@echo off
rem Double-click to try the redesign prototype. Needs Node.js only. Close this window to stop.
cd /d "%~dp0..\.."
where node >nul 2>nul || (echo Node.js is not installed. Get it from https://nodejs.org then try again. & pause & exit /b 1)
set PORT=5190
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:5190/prototypes/redesign/"
node scripts\pilot-harness.mjs
pause
