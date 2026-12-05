@echo off
cd /d "%~dp0sheepdog-3d"
if not exist node_modules\ws call npm ci
if errorlevel 1 exit /b %errorlevel%
call npm run build
if errorlevel 1 exit /b %errorlevel%
call npm run host:dev -- --open
