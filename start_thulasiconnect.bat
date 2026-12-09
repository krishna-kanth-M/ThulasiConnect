@echo off
setlocal enabledelayedexpansion
title ThulasiConnect — Local Service Launcher

echo ======================================================================
echo  THULASICONNECT — PRODUCTION-READY LOCAL SERVER LAUNCHER
echo ======================================================================
echo.

cd /d "%~dp0"

:: 1. Check & Start PostgreSQL 16
echo [1/3] Checking PostgreSQL 16 on 127.0.0.1:5432...
netstat -ano | findstr "LISTENING" | findstr ":5432" >nul
if %ERRORLEVEL% equ 0 (
    echo       PostgreSQL is already running.
) else (
    echo       Starting local PostgreSQL cluster...
    powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\start-postgres.ps1"
    timeout /t 2 >nul
)

:: 2. Check & Start FastAPI Backend
echo [2/3] Checking FastAPI Backend on 127.0.0.1:8000...
netstat -ano | findstr "LISTENING" | findstr ":8000" >nul
if %ERRORLEVEL% equ 0 (
    echo       FastAPI Backend is already running.
) else (
    echo       Starting FastAPI Backend server in separate console...
    start "ThulasiConnect Backend (FastAPI)" cmd /k "cd /d "%~dp0backend" && ..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000"
    timeout /t 3 >nul
)

:: 3. Check & Start React Frontend
echo [3/3] Checking React Frontend on 127.0.0.1:5173...
netstat -ano | findstr "LISTENING" | findstr ":5173" >nul
if %ERRORLEVEL% equ 0 (
    echo       React Frontend is already running.
) else (
    echo       Starting Vite React Frontend in separate console...
    start "ThulasiConnect Frontend (Vite)" cmd /k "cd /d "%~dp0frontend" && npm run dev"
    timeout /t 3 >nul
)

echo.
echo ======================================================================
echo  THULASICONNECT SERVICES ACTIVE:
echo    • Frontend:          http://localhost:5173
echo    • Backend API:       http://127.0.0.1:8000
echo    • Interactive Docs:  http://127.0.0.1:8000/docs
echo    • Health Diagnostic: http://127.0.0.1:8000/api/health
echo ======================================================================
echo.

:: Automatically open frontend in default browser
echo Opening ThulasiConnect in default browser...
start http://localhost:5173

pause
