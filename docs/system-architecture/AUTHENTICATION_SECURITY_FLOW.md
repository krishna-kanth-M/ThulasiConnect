# THULASICONNECT — AUTHENTICATION & SECURITY FLOW

**Document Identifier:** TC-ARCH-06  
**Category:** Security, Cryptography & Identity Flow  
**Hashing Standard:** Argon2id (`time_cost=2`, `memory_cost=65536`, `parallelism=1`)  
**Token Standard:** Cryptographic Signed JWT (HS256, 480-minute validity)  
**Target Audience:** Security Engineers, Penetration Testers, Compliance Auditors, Backend Developers  
**Implementation Status:** `AUDITED & PRODUCTION-READY (HARDENED AGAINST MOCK AUTHENTICATION)`  

---

## 1. END-TO-END AUTHENTICATION LIFECYCLE SEQUENCE

```mermaid
sequenceDiagram
    autonumber
    actor User as Pharmacy Employee
    participant UI as React Frontend (LoginPage.tsx)
    participant AuthContext as AuthContext & apiRequest
    participant API as FastAPI Auth Router (/api/auth)
    participant Argon as Argon2id Engine (argon2-cffi)
    participant JWT as PyJWT Token Generator
    participant DB as PostgreSQL 16 (Users & RevokedTokens)
    participant Audit as Audit Logger (app/core/audit.py)

    %% Step 1: User Login Interaction
    User->>UI: Enters Email & Password
    UI->>AuthContext: login(email, password)
    AuthContext->>API: POST /api/auth/login {email, password}

    %% Step 2: Backend Validation
    activate API
    API->>DB: Query User by Normalized Email
    DB-->>API: Returns User Record (or None)

    alt Non-existent User or Inactive Account
        API-->>UI: HTTP 401 Unauthorized ("Invalid email or password")
        UI-->>User: Displays Error: "Invalid email or password"
    else User Found & Active
        API->>Argon: verify_password(password, user.password_hash)
        activate Argon
        Argon-->>API: Password Match Verification
        deactivate Argon

        alt Invalid Password
            API->>Audit: Log Failed Login Attempt (actor_email, IP)
            API-->>UI: HTTP 401 Unauthorized ("Invalid email or password")
            UI-->>User: Displays Error: "Invalid credentials"
        else Valid Password
            API->>JWT: generate_token(user_id, email, roles, jti, exp=480m)
            activate JWT
            JWT-->>API: Signed JWT String (Header.Payload.Signature)
            deactivate JWT

            API->>DB: Update last_login_at timestamp
            API->>Audit: write_audit_log("auth.login", user_id, IP)
            API-->>AuthContext: HTTP 200 OK {access_token, token_type, expires_at, user}
            deactivate API

            %% Step 3: Frontend Client Storage
            activate AuthContext
            AuthContext->>AuthContext: isValidJwtFormat(token) Check
            AuthContext->>UI: Store in localStorage (tc_access_token)
            AuthContext->>UI: Set user state in React Context
            deactivate AuthContext
            UI->>User: Redirects to Dashboard (/)
        end
    end
```

---

## 2. PROTECTED API REQUEST & RBAC AUTHORIZATION SEQUENCE

```mermaid
sequenceDiagram
    autonumber
    actor User as Authenticated Employee
    participant UI as React View (e.g. RequestsPage.tsx)
    participant Client as apiRequest (api.ts)
    participant Middleware as HTTPBearer / FastAPI Depends
    participant RBAC as Scope & Permission Resolver (app/core/rbac.py)
    participant DB as PostgreSQL 16 (revoked_tokens / domain tables)

    User->>UI: Navigates to Medicine Requests
    UI->>Client: apiRequest("/api/requests", method="GET")

    %% Step 1: Client Token Attachment
    Client->>Client: Retrieve & Validate Token from Storage
    Client->>Middleware: GET /api/requests (Header: Authorization: Bearer <token>)

    %% Step 2: Backend Authentication Guard
    activate Middleware
    alt Missing Authorization Header
        Middleware-->>Client: HTTP 401 Unauthorized ("Not authenticated")
        Client->>UI: Purge Token & Redirect to /login
    else Header Present
        Middleware->>Middleware: decode_access_token(token)
        
        alt Token Expired or Cryptographically Invalid Signature
            Middleware-->>Client: HTTP 401 Unauthorized ("Token expired / invalid signature")
            Client->>UI: Wipe tc_access_token & Redirect to /login
        else Valid Signature & Unexpired
            Middleware->>DB: SELECT id FROM revoked_tokens WHERE jti = :jti
            DB-->>Middleware: Revocation Status

            alt Token Has Been Revoked (User Logged Out)
                Middleware-->>Client: HTTP 401 Unauthorized ("Token has been revoked")
                Client->>UI: Purge Token & Redirect to /login
            else Token Active
                Middleware->>RBAC: Resolve AuthContext (User, Roles, Permissions, Scope)
                activate RBAC
                RBAC-->>Middleware: Injected AuthContext (scope_level, allowed_branch_ids)
                deactivate RBAC

                %% Step 3: Endpoint Permission Guard
                alt Missing Required Permission (e.g. requests:read_org)
                    Middleware-->>Client: HTTP 403 Forbidden ("Insufficient permissions")
                    Client->>UI: Display Access Denied Toast
                else Permission Granted
                    Middleware->>DB: Execute Query with Row-Level Branch Scoping Filter
                    DB-->>Middleware: Scoped Dataset
                    Middleware-->>Client: HTTP 200 OK [MedicineRequestOut, ...]
                    Client-->>UI: Render Data Table
                end
            end
        end
    end
    deactivate Middleware
```

---

## 3. LOGOUT & AUDIT TRAIL SEQUENCE

```mermaid
sequenceDiagram
    autonumber
    actor User as Authenticated Employee
    participant UI as AppLayout Header
    participant Client as apiRequest (api.ts)
    participant API as FastAPI Auth Router (/api/auth/logout)
    participant DB as PostgreSQL 16 (revoked_tokens)
    participant Audit as Audit Logger (app/core/audit.py)

    User->>UI: Clicks "Sign Out"
    UI->>Client: apiRequest("/api/auth/logout", method="POST")
    Client->>API: POST /api/auth/logout (Bearer <token>)

    activate API
    API->>DB: INSERT INTO revoked_tokens (jti, expires_at, revoked_at)
    API->>Audit: write_audit_log("auth.logout", user_id, IP)
    API-->>Client: HTTP 200 OK {"message": "Logged out successfully"}
    deactivate API

    Client->>Client: localStorage.removeItem("tc_access_token")
    Client->>Client: sessionStorage.removeItem("tc_access_token")
    Client->>UI: Clear AuthContext state
    UI->>User: Redirects to /login view
```

---

## 4. SECURITY CONTROLS COMPARISON: FRONTEND VS BACKEND

| Security Attribute | Frontend Client Responsibility | Backend API Responsibility |
| :--- | :--- | :--- |
| **Authentication Enforcement** | Hides navigation links; redirects unauthenticated visitors to `/login` | Validates signed JWT cryptographic header, expiry timestamp, and checks against `revoked_tokens` database table on **every single request** |
| **Role-Based Permissions** | Disables or hides UI action buttons (e.g. "Create Request", "Reassign Branch") | Enforces strict FastAPI dependencies (`require_permissions(...)`). Returns **HTTP 403 Forbidden** if caller lacks permission |
| **Data Scoping (Multi-Branch)** | Filters UI display lists by user's assigned branch ID | Injects SQL `WHERE branch_id IN (:allowed_branch_ids)` into ORM queries. **Prevents cross-branch data leaks even if client attempts forged API calls** |
| **Token Format Integrity** | `isValidJwtFormat()` validates Base64URL structure before saving | Cryptographically verifies HS256 secret key signature; rejects any modified payload |
| **Mock Authentication** | **Hardened:** Guarded by `import.meta.env.PROD`; strictly deleted from production bundle | **None:** Backend never contains dummy passwords or hardcoded test credentials |
