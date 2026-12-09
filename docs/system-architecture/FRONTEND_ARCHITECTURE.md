# THULASICONNECT — FRONTEND ARCHITECTURE

**Document Identifier:** TC-ARCH-03  
**Category:** Frontend Client Architecture  
**Framework:** React 18.3 / Vite 6.4 / TypeScript  
**Target Audience:** Frontend Engineers, UI Architects, Full-Stack Developers  
**Implementation Status:** `IMPLEMENTED & AUDITED (ZERO MOCK AUTH IN PRODUCTION)`  

---

## 1. COMPONENT & MODULE ARCHITECTURE

The ThulasiConnect frontend is structured as a **Single Page Application (SPA)** optimized for fast initial rendering, client-side caching, and role-restricted views.

```mermaid
flowchart TD
    %% Styling
    classDef root fill:#1E293B,stroke:#0F172A,stroke-width:2px,color:#FFFFFF;
    classDef provider fill:#EFF6FF,stroke:#2563EB,stroke-width:2px,color:#1E3A8A;
    classDef layout fill:#F8FAFC,stroke:#3B82F6,stroke-width:2px,color:#1E293B;
    classDef pages fill:#F0FDF4,stroke:#16A34A,stroke-width:2px,color:#14532D;
    classDef services fill:#FEFCE8,stroke:#CA8A04,stroke-width:2px,color:#713F12;
    classDef ui fill:#FAF5FF,stroke:#9333EA,stroke-width:2px,color:#581C87;

    %% Entry Points
    HTML["index.html"]:::root --> Main["main.tsx (Root DOM Mounting)"]:::root
    Main --> App["App.tsx (Routing & Global Context Provider)"]:::root

    %% Global Providers
    subgraph GlobalProviders["Context & Cache Providers"]
        App --> QueryProv["QueryClientProvider\n(@tanstack/react-query)"]:::provider
        QueryProv --> ToastProv["ToastProvider\n(ui.tsx Notification System)"]:::provider
        ToastProv --> AuthProv["AuthProvider\n(AuthContext.tsx)"]:::provider
    end

    %% Router & Layout
    subgraph RoutingAndLayout["Routing & Layout System"]
        AuthProv --> Router["BrowserRouter (Vite Base Routing)"]:::layout
        Router --> PublicRoute["PublicOnlyRoute (/login)"]:::layout
        Router --> ProtRoute["ProtectedRoute (Permission Guard)"]:::layout
        ProtRoute --> Layout["AppLayout.tsx\n(Header, RBAC Sidebar, Notification Bell)"]:::layout
    end

    %% Page Components
    subgraph PageComponents["14 Enterprise Page Components"]
        Layout --> Desk["LiveCallDeskPage.tsx (/live-call)"]:::pages
        Layout --> Dash["DashboardPage.tsx (/)"]:::pages
        Layout --> Calls["CallsPage.tsx (/calls)"]:::pages
        Layout --> CallDetail["CallDetailPage.tsx (/calls/:id)"]:::pages
        Layout --> Cust["CustomersPage.tsx (/customers)"]:::pages
        Layout --> Req["RequestsPage.tsx (/requests)"]:::pages
        Layout --> FUp["FollowUpsPage.tsx (/followups)"]:::pages
        Layout --> Emp["EmployeesPage.tsx (/employees)"]:::pages
        Layout --> Br["BranchesPage.tsx (/branches)"]:::pages
        Layout --> Zn["ZonesPage.tsx (/zones)"]:::pages
        Layout --> Rep["ReportsPage.tsx (/reports)"]:::pages
        Layout --> Notif["NotificationsPage.tsx (/notifications)"]:::pages
        Layout --> Admin["AdministrationPage.tsx (/administration)"]:::pages
        Layout --> Health["SystemHealthPage.tsx (/system-health)"]:::pages
        Layout --> Sett["SettingsPage.tsx (/settings)"]:::pages
        PublicRoute --> Login["LoginPage.tsx (/login)"]:::pages
    end

    %% Client Services Layer
    subgraph ServicesLayer["Client Network & State Services"]
        Desk <-->|"WSS Audio Stream"| WSClient["LiveCallDesk WebSocket\n(/api/ws/transcription/live)"]:::services
        Desk -->|"REST API"| APISvc["api.ts (apiRequest & Token Storage)"]:::services
        Dash -->|"REST API"| APISvc
        Req -->|"REST API"| APISvc
        FUp -->|"REST API"| APISvc
        Login -->|"POST /api/auth/login"| APISvc
        APISvc -->|"Token Validation"| JWTGuard["isValidJwtFormat Guard\n(Strict Base64URL Check)"]:::services
        APISvc -->|"HTTP Bearer"| Storage["localStorage / sessionStorage\n(Key: tc_access_token)"]:::services
    end

    %% Shared UI Kit
    subgraph UIKit["Shared UI Design System (components/ui.tsx)"]
        UIElements["Buttons, Cards, Modals, Badges, Tables, Toast Alerts, Empty States"]:::ui
        Desk -.-> UIElements
        Req -.-> UIElements
        Dash -.-> UIElements
    end
```

---

## 2. ROUTING & CLIENT-SIDE ACCESS CONTROL MATRIX

The frontend implements double-layer route guarding in `frontend/src/App.tsx`:
1. **Authentication Guard (`ProtectedRoute`):** If `loading === true`, displays a loading spinner. If `user === null`, redirects immediately to `/login`.
2. **Permission Guard (`hasPermission`):** Evaluates user permissions against the required route permissions. If unauthorized, silently redirects to `/` (Dashboard).

| Route Path | Page Component | Required Permissions | Navigation Target User |
| :--- | :--- | :--- | :--- |
| `/login` | `LoginPage` | *Public only* (Redirects to `/` if logged in) | Unauthenticated users |
| `/` | `DashboardPage` | Authenticated session | All roles |
| `/live-call` | `LiveCallDeskPage` | `live_call:use` | Pharmacists, Counter Staff, Branch Managers |
| `/calls` | `CallsPage` | `calls:read_own` \| `calls:read_branch` \| `calls:read_zone` \| `calls:read_org` | All operational roles |
| `/calls/:id` | `CallDetailPage` | `calls:read_own` \| `calls:read_branch` \| `calls:read_zone` \| `calls:read_org` | All operational roles |
| `/customers` | `CustomersPage` | `customers:read` | Pharmacists, Branch Managers, Admins |
| `/requests` | `RequestsPage` | `requests:read_own` \| `requests:read_branch` \| `requests:read_zone` \| `requests:read_org` | All operational roles |
| `/followups` | `FollowUpsPage` | `followups:read_own` \| `followups:read_branch` \| `followups:read_zone` \| `followups:read_org` | All operational roles |
| `/employees` | `EmployeesPage` | `performance:read_own` \| `performance:read_branch` \| `performance:read_zone` \| `performance:read_org` | Branch/Zonal Managers, Owner, Admin |
| `/branches` | `BranchesPage` | `branches:read` \| `admin:branches` | Branch/Zonal Managers, Owner, Admin |
| `/zones` | `ZonesPage` | `zones:read` \| `admin:zones` | Zonal Managers, Owner, Admin |
| `/reports` | `ReportsPage` | `reports:branch` \| `reports:zone` \| `reports:org` | Branch/Zonal Managers, Owner, Admin |
| `/notifications` | `NotificationsPage` | `notifications:read` | All roles |
| `/administration` | `AdministrationPage` | `admin:users` \| `admin:roles` \| `admin:integrations` \| `admin:audit_logs` \| `admin:settings` | System Administrators only |
| `/system-health` | `SystemHealthPage` | `admin:audit_logs` \| `admin:settings` \| `admin:integrations` | System Administrators only |
| `/settings` | `SettingsPage` | Authenticated session | All roles (Personal preferences & password change) |

---

## 3. CLIENT NETWORK & STATE MANAGEMENT

### 3.1 Network Engine (`frontend/src/services/api.ts`)
- **Base URL Resolution:** Reads `import.meta.env.VITE_API_BASE_URL`. Falls back to relative paths for same-origin reverse proxies.
- **Header Injection:** Injects `Authorization: Bearer <token>` on all requests unless `skipAuth: true` is passed.
- **Cryptographic Token Integrity:** `isValidJwtFormat(token)` validates that tokens contain three non-empty, Base64URL-compliant segments (`header.payload.signature`). Corrupted or arbitrary strings are immediately wiped from storage.
- **Zero Mock Auth Invariant:** All `/api/auth/*` requests bypass mock handlers in all environments. In production (`import.meta.env.PROD === true`), all mock data fallbacks are disabled.

### 3.2 WebSocket Streaming Client (`LiveCallDeskPage.tsx`)
- **Protocol:** Dynamically selects `wss://` over HTTPS and `ws://` over HTTP.
- **Audio Capture:** Uses the browser `navigator.mediaDevices.getUserMedia({ audio: true })` and `AudioContext` with a `ScriptProcessorNode` / `AudioWorkletNode`.
- **Downsampling & Framing:** Downsamples live microphone input to 16 kHz mono 16-bit PCM binary chunks.
- **Transmission:** Transmits raw binary chunks every ~250–500ms across the WebSocket connection.
- **State Feedback:** Receives real-time JSON events (`{"text": "...", "speaker": "caller", "is_final": false}`) and appends to the live transcript view.
