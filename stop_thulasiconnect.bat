@echo off
setlocal enabledelayedexpansion
title ThulasiConnect — Local Service Terminator

echo ======================================================================
echo  THULASICONNECT — SHUTTING DOWN LOCAL SERVICES
echo ======================================================================
echo.

cd /d "%~dp0"

:: 1. Terminate Frontend on port 5173
echo [1/3] Stopping React Frontend on port 5173...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr "LISTENING" ^| findstr ":5173"') do (
    taskkill /F /PID %%a >nul 2>&1
)

:: 2. Terminate Backend on port 8000
echo [2/3] Stopping FastAPI Backend on port 8000...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr "LISTENING" ^| findstr ":8000"') do (
    taskkill /F /PID %%a >nul 2>&1
)

:: 3. Stop PostgreSQL cluster cleanly using pg_ctl
echo [3/3] Stopping PostgreSQL 16 cluster cleanly...
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\stop-postgres.ps1"

echo.
echo ======================================================================
echo  ALL THULASICONNECT LOCAL SERVICES HAVE BEEN STOPPED CLEANLY.
echo ======================================================================
echo.
pause
