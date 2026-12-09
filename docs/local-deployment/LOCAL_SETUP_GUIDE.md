# THULASICONNECT — LOCAL SETUP & OPERATOR GUIDE

**Document Identifier:** TC-LOCAL-SETUP-v1.0  
**Target Environment:** Windows 11 (8 GB RAM, Intel Core i3)  
**Primary Access URL:** `http://localhost:5173`  
**API Documentation:** `http://127.0.0.1:8000/docs`  

---

## 1. QUICK START (ONE-CLICK LAUNCH)

To start the entire ThulasiConnect local stack in one step:

1. Double-click `start_thulasiconnect.bat` in the project root directory.
   - Automatically checks and starts PostgreSQL 16 on `127.0.0.1:5432`.
   - Launches the FastAPI Backend on `http://127.0.0.1:8000`.
   - Launches the Vite React Frontend on `http://localhost:5173`.
   - Opens `http://localhost:5173` in your default browser.
2. To stop all running services cleanly:
   - Double-click `stop_thulasiconnect.bat`.

---

## 2. MANUAL STEP-BY-STEP LAUNCH

If you prefer starting services manually in separate PowerShell terminal windows:

### Terminal 1: PostgreSQL 16 Database
```powershell
cd "c:\Users\KRISHNA KANTH M\Downloads\ThulasiConnect"
.\scripts\start-postgres.ps1
```
*Port:* `5432`  
*Data Directory:* `%LOCALAPPDATA%\ThulasiConnect\pgdata`  

### Terminal 2: FastAPI Backend Server
```powershell
cd "c:\Users\KRISHNA KANTH M\Downloads\ThulasiConnect\backend"
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
*API Base URL:* `http://127.0.0.1:8000`  
*Swagger Documentation:* `http://127.0.0.1:8000/docs`  
*Health Check:* `http://127.0.0.1:8000/api/health`  

### Terminal 3: React Frontend Application
```powershell
cd "c:\Users\KRISHNA KANTH M\Downloads\ThulasiConnect\frontend"
npm run dev
```
*Frontend Base URL:* `http://localhost:5173`  

---

## 3. VERIFIED LOCAL TEST ACCOUNTS

The local database contains seeded organizational accounts representing each RBAC role:

| Role Code | Test Email | Default Dev Password | Scope Level | Primary Access Capabilities |
| :--- | :--- | :--- | :--- | :--- |
| **`pharmacist`** | `pharmacist.rspuram@thulasipharmacy.local` | `ThulasiDev#2026` | `branch` (RS Puram) | Live call desk, speech-to-text, medicine requests, personal follow-ups |
| **`branch_manager`** | `manager.rspuram@thulasipharmacy.local` | `ThulasiDev#2026` | `branch` (RS Puram) | Branch dashboard, employee performance, L1 escalations, branch follow-ups |
| **`zonal_manager`** | `zonal.coimbatore@thulasipharmacy.local` | `ThulasiDev#2026` | `zone` (Coimbatore) | Inter-branch inventory, zonal performance, L2 escalations |
| **`owner`** | `owner@thulasipharmacy.local` | `ThulasiDev#2026` | `org` (Chain HQ) | Network-wide executive KPIs, L3 escalations, signed CSV export reports |
| **`system_admin`** | `admin@thulasipharmacy.local` | `ThulasiDev#2026` | `org` (Platform) | User management, branch settings, integration health, security audit logs |

---

## 4. DATABASE BACKUP & RESTORE PROCEDURE

### Creating a Safe Local Backup
Run the following PowerShell command to dump the `thulasiconnect_dev` database to a timestamped SQL archive:
```powershell
$pgBin = Join-Path $env:LOCALAPPDATA "Programs\PostgreSQL\16\bin"
$backupDir = "c:\Users\KRISHNA KANTH M\Downloads\ThulasiConnect\database\backups"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$dumpFile = Join-Path $backupDir "thulasiconnect_backup_$timestamp.sql"

& "$pgBin\pg_dump.exe" -h 127.0.0.1 -p 5432 -U postgres -d thulasiconnect_dev -F c -b -v -f $dumpFile
Write-Host "Backup saved to: $dumpFile"
```

### Restoring from Backup
```powershell
$pgBin = Join-Path $env:LOCALAPPDATA "Programs\PostgreSQL\16\bin"
$dumpFile = "c:\Users\KRISHNA KANTH M\Downloads\ThulasiConnect\database\backups\thulasiconnect_backup_XXXXXXXX_XXXXXX.sql"

& "$pgBin\pg_restore.exe" -h 127.0.0.1 -p 5432 -U postgres -d thulasiconnect_dev -v --clean $dumpFile
```
