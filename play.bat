@echo off
setlocal
cd /d "%~dp0sheepdog-3d" || goto failed

set "entry=/"
if /i "%~1"=="editor" set "entry=/editor.html"

where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo Node.js and npm are required.
    goto failed
)

if not exist "node_modules\vite-plugin-singlefile" (
    call npm.cmd ci
    if errorlevel 1 goto failed
)

call npm.cmd run dev -- --host 127.0.0.1 --open "%entry%"
if errorlevel 1 goto failed
exit /b 0

:failed
echo Could not start the local server.
pause
exit /b 1
