@echo off
setlocal
cd /d "%~dp0sheepdog-3d" || goto failed

where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo Node.js and npm are required.
    goto failed
)

if not exist "node_modules\vite-plugin-singlefile" (
    call npm.cmd ci
    if errorlevel 1 goto failed
)

call npm.cmd run build
if errorlevel 1 goto failed

echo.
echo Build finished. Output folder: %~dp0sheepdog-3d\dist
start "" "%~dp0sheepdog-3d\dist"
exit /b 0

:failed
echo.
echo Build failed.
pause
exit /b 1
