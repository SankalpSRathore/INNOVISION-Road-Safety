@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 goto node
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 goto node
if not exist ".env.local" copy ".env.example" ".env.local" >nul
if not exist "node_modules\.bin\vite.cmd" (
  call npm.cmd install
  if errorlevel 1 goto end
)
echo Open http://localhost:5173 in Edge or Chrome when the server is ready.
echo Keep this window open. Press Ctrl+C to stop.
call npm.cmd run dev
goto end
:node
echo Install Node.js 24 LTS for Windows, then reopen the launcher.
:end
pause
