# THULASICONNECT — DATABASE ARCHITECTURE & ENTITY-RELATIONSHIP DIAGRAM

**Document Identifier:** TC-ARCH-05  
**Category:** Data Model & Entity Relationship Specification  
**Database Engine:** PostgreSQL 16  
**ORM Framework:** SQLAlchemy 2.0 (Declarative Base) / Alembic Migrations  
**Target Audience:** Database Administrators, Backend Engineers, Solution Architects  
**Implementation Status:** `VERIFIED AGAINST CODEBASE (26 TABLES)`  

---

## 1. DATA MODEL OVERVIEW

The ThulasiConnect database schema consists of **26 relational tables** organized into five core functional domains:
1. **Identity & Access Management (IAM):** Users, roles, permissions, user roles, role permissions, revoked tokens, password reset tokens.
2. **Organizational Hierarchy:** Zones, branches, employees.
3. **Operations & Call Records:** Customers, calls, call outcomes, call transcripts, speakers, transcript segments.
4. **Medicine Request State Machine:** Medicine requests, medicine request items, request status history.
5. **Workflow, SLA & System Control:** Follow-ups, escalations, notifications, audit logs, app settings, integration configs, ShopAid catalog items.

---

## 2. SIMPLIFIED BUSINESS-DOMAIN ER DIAGRAM

This diagram represents the core day-to-day transactional relationships between Branches, Employees, Customers, Calls, Medicine Requests, and Follow-up Escalations.

```mermaid
erDiagram
    ZONES ||--o{ BRANCHES : "contains"
    BRANCHES ||--o{ EMPLOYEES : "employs"
    USERS ||--|| EMPLOYEES : "identifies"
    BRANCHES ||--o{ CUSTOMERS : "registered_at"
    CUSTOMERS ||--o{ CALLS : "places"
    BRANCHES ||--o{ CALLS : "handles"
    EMPLOYEES ||--o{ CALLS : "attends"
    CALL_OUTCOMES ||--o{ CALLS : "classified_as"
    CALLS ||--o| CALL_TRANSCRIPTS : "transcribed_into"
    CALLS ||--o{ MEDICINE_REQUESTS : "originates"
    CUSTOMERS ||--o{ MEDICINE_REQUESTS : "orders"
    BRANCHES ||--o{ MEDICINE_REQUESTS : "fulfills"
    EMPLOYEES ||--o{ MEDICINE_REQUESTS : "assigned_to"
    MEDICINE_REQUESTS ||--o{ MEDICINE_REQUEST_ITEMS : "contains"
    MEDICINE_REQUESTS ||--o{ REQUEST_STATUS_HISTORY : "tracks"
    MEDICINE_REQUESTS ||--o{ FOLLOW_UPS : "triggers"
    FOLLOW_UPS ||--o{ ESCALATIONS : "breaches_sla_into"
    USERS ||--o{ NOTIFICATIONS : "receives"

    ZONES {
        int id PK
        string code UK
        string name
    }
    BRANCHES {
        int id PK
        int zone_id FK
        string code UK
        string name
        int escalation_overdue_minutes
    }
    USERS {
        int id PK
        string email UK
        string password_hash
        string full_name
        boolean is_active
    }
    EMPLOYEES {
        int id PK
        int user_id FK
        int branch_id FK
        string employee_code UK
        string designation
    }
    CUSTOMERS {
        int id PK
        int branch_id FK
        string phone_number UK
        string full_name
    }
    CALLS {
        int id PK
        string call_reference UK
        int branch_id FK
        int employee_id FK
        int customer_id FK
        int outcome_id FK
        datetime started_at
        datetime ended_at
    }
    CALL_OUTCOMES {
        int id PK
        string code UK
        string label
        boolean requires_followup
    }
    CALL_TRANSCRIPTS {
        int id PK
        int call_id FK
        text full_text
        string language_detected
    }
    MEDICINE_REQUESTS {
        int id PK
        string request_reference UK
        int branch_id FK
        int call_id FK
        int customer_id FK
        int assigned_employee_id FK
        string status
        string priority
    }
    MEDICINE_REQUEST_ITEMS {
        int id PK
        int request_id FK
        string medicine_name
        string strength
        string quantity
        string availability_status
        string verification_status
    }
    FOLLOW_UPS {
        int id PK
        int branch_id FK
        int request_id FK
        int assigned_employee_id FK
        datetime due_at
        string status
    }
    ESCALATIONS {
        int id PK
        int follow_up_id FK
        int escalation_level
        string target_role
        string status
        datetime triggered_at
    }
    NOTIFICATIONS {
        int id PK
        int recipient_user_id FK
        string category
        string severity
        string title
        boolean is_read
    }
```

---

## 3. COMPLETE REPOSITORY ER DIAGRAM (ALL 26 TABLES)

Below is the comprehensive schema mapping all 26 tables, foreign keys, and cascading relationships verified from the SQLAlchemy models:

```mermaid
erDiagram
    %% IAM Domain
    USERS ||--o{ USER_ROLES : "assigned"
    ROLES ||--o{ USER_ROLES : "grants"
    ROLES ||--o{ ROLE_PERMISSIONS : "contains"
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : "defines"
    USERS ||--o{ PASSWORD_RESET_TOKENS : "requests"
    USERS ||--o{ AUDIT_LOGS : "acts"
    USERS ||--o{ NOTIFICATIONS : "receives"
    USERS ||--o| EMPLOYEES : "represented_by"

    %% Organization Domain
    ZONES ||--o{ USERS : "supervises_zone"
    ZONES ||--o{ BRANCHES : "partitions"
    BRANCHES ||--o{ USERS : "managed_by"
    BRANCHES ||--o{ EMPLOYEES : "stations"
    BRANCHES ||--o{ CUSTOMERS : "serves"

    %% Operations Domain
    CUSTOMERS ||--o{ CALLS : "participates"
    BRANCHES ||--o{ CALLS : "routes"
    EMPLOYEES ||--o{ CALLS : "logs"
    CALL_OUTCOMES ||--o{ CALLS : "categorizes"
    CALLS ||--o| CALL_TRANSCRIPTS : "records"
    CALL_TRANSCRIPTS ||--o{ SPEAKERS : "identifies"
    CALL_TRANSCRIPTS ||--o{ TRANSCRIPT_SEGMENTS : "segments"
    SPEAKERS ||--o{ TRANSCRIPT_SEGMENTS : "speaks"

    %% Requests Domain
    CALLS ||--o{ MEDICINE_REQUESTS : "creates"
    CUSTOMERS ||--o{ MEDICINE_REQUESTS : "requests"
    BRANCHES ||--o{ MEDICINE_REQUESTS : "handles"
    EMPLOYEES ||--o{ MEDICINE_REQUESTS : "assigned"
    USERS ||--o{ MEDICINE_REQUESTS : "created_by"
    MEDICINE_REQUESTS ||--o{ MEDICINE_REQUEST_ITEMS : "lists"
    MEDICINE_REQUESTS ||--o{ REQUEST_STATUS_HISTORY : "audits"
    USERS ||--o{ REQUEST_STATUS_HISTORY : "changed_by"

    %% Workflow & Escalation Domain
    MEDICINE_REQUESTS ||--o{ FOLLOW_UPS : "schedules"
    BRANCHES ||--o{ FOLLOW_UPS : "tracks"
    CUSTOMERS ||--o{ FOLLOW_UPS : "contacts"
    EMPLOYEES ||--o{ FOLLOW_UPS : "owns"
    CALLS ||--o{ FOLLOW_UPS : "references"
    FOLLOW_UPS ||--o{ ESCALATIONS : "escalates"
    BRANCHES ||--o{ ESCALATIONS : "contains"
    USERS ||--o{ ESCALATIONS : "targets"
    USERS ||--o{ ESCALATIONS : "resolves"

    %% Integration & Configuration
    USERS ||--o{ APP_SETTINGS : "updated_by"
    USERS ||--o{ INTEGRATION_CONFIGS : "configured_by"

    %% Table Definitions
    USERS {
        int id PK
        string email UK
        string full_name
        string phone
        string password_hash
        boolean is_active
        boolean must_change_password
        int branch_id FK
        int zone_id FK
        datetime last_login_at
        datetime created_at
        datetime updated_at
    }
    ROLES {
        int id PK
        string code UK
        string name
        string description
        int hierarchy_level
        datetime created_at
    }
    PERMISSIONS {
        int id PK
        string code UK
        string module
        string description
    }
    USER_ROLES {
        int id PK
        int user_id FK
        int role_id FK
        datetime assigned_at
    }
    ROLE_PERMISSIONS {
        int id PK
        int role_id FK
        int permission_id FK
    }
    REVOKED_TOKENS {
        int id PK
        string jti UK
        datetime expires_at
        datetime revoked_at
    }
    PASSWORD_RESET_TOKENS {
        int id PK
        int user_id FK
        string token_hash
        datetime expires_at
        datetime used_at
        datetime created_at
    }
    ZONES {
        int id PK
        string code UK
        string name
        string region_description
        int zonal_manager_user_id FK
        boolean is_active
        datetime created_at
        datetime updated_at
    }
    BRANCHES {
        int id PK
        int zone_id FK
        string code UK
        string name
        string city
        string address
        string phone_number
        int branch_manager_user_id FK
        int escalation_overdue_minutes
        string operating_hours
        boolean is_active
        datetime created_at
        datetime updated_at
    }
    EMPLOYEES {
        int id PK
        int user_id FK
        string employee_code UK
        int branch_id FK
        string designation
        boolean is_active
        datetime created_at
        datetime updated_at
    }
    CUSTOMERS {
        int id PK
        int branch_id FK
        string full_name
        string phone_number UK
        string preferred_language
        string notes
        datetime created_at
        datetime updated_at
    }
    CALL_OUTCOMES {
        int id PK
        string code UK
        string label
        boolean requires_followup
        boolean is_active
    }
    CALLS {
        int id PK
        string call_reference UK
        int branch_id FK
        int employee_id FK
        int customer_id FK
        string customer_phone_snapshot
        string customer_name_snapshot
        string call_direction
        string call_source_type
        string attendance_status
        string registration_status
        int outcome_id FK
        string outcome_notes
        string summary
        string detected_language
        string external_telephony_id
        datetime started_at
        datetime ended_at
        datetime created_at
        datetime updated_at
    }
    CALL_TRANSCRIPTS {
        int id PK
        int call_id FK
        text full_text
        string language_detected
        string model_used
        float average_confidence
        string review_status
        json ai_extraction_json
        datetime created_at
        datetime updated_at
    }
    SPEAKERS {
        int id PK
        int transcript_id FK
        string speaker_label
        string identity_status
        string display_name
    }
    TRANSCRIPT_SEGMENTS {
        int id PK
        int transcript_id FK
        int speaker_id FK
        string speaker_label
        int sequence_index
        float start_seconds
        float end_seconds
        text text
        string language
        float confidence
        boolean is_edited
        datetime created_at
    }
    MEDICINE_REQUESTS {
        int id PK
        string request_reference UK
        int branch_id FK
        int call_id FK
        int customer_id FK
        string customer_name_snapshot
        string customer_phone_snapshot
        int assigned_employee_id FK
        int created_by_user_id FK
        string status
        string priority
        string inquiry_type
        text employee_notes
        text resolution_details
        string cancellation_reason
        datetime required_followup_at
        datetime resolved_at
        datetime closed_at
        datetime created_at
        datetime updated_at
    }
    MEDICINE_REQUEST_ITEMS {
        int id PK
        int request_id FK
        string medicine_name
        string strength
        string dosage_form
        string quantity
        string availability_status
        boolean price_inquiry
        string quoted_price
        string verification_status
        string notes
        datetime created_at
    }
    REQUEST_STATUS_HISTORY {
        int id PK
        int request_id FK
        string from_status
        string to_status
        int changed_by_user_id FK
        string note
        datetime changed_at
    }
    FOLLOW_UPS {
        int id PK
        int branch_id FK
        int call_id FK
        int request_id FK
        int customer_id FK
        int assigned_employee_id FK
        int created_by_user_id FK
        string title
        text notes
        datetime due_at
        string priority
        string status
        text completion_notes
        datetime completed_at
        datetime reminder_sent_at
        datetime created_at
        datetime updated_at
    }
    ESCALATIONS {
        int id PK
        int branch_id FK
        int follow_up_id FK
        int request_id FK
        int call_id FK
        int escalation_level
        string target_role
        int target_user_id FK
        text reason
        string status
        text resolution_notes
        int resolved_by_user_id FK
        datetime triggered_at
        datetime resolved_at
    }
    NOTIFICATIONS {
        int id PK
        int recipient_user_id FK
        string category
        string severity
        string title
        text message
        string entity_type
        int entity_id
        string dedup_key UK
        boolean is_read
        datetime read_at
        datetime created_at
    }
    AUDIT_LOGS {
        int id PK
        int actor_user_id FK
        string actor_email
        string action
        string entity_type
        int entity_id
        json details_json
        string ip_address
        datetime created_at
    }
    APP_SETTINGS {
        string key PK
        string value
        string description
        int updated_by_user_id FK
        datetime updated_at
    }
    INTEGRATION_CONFIGS {
        int id PK
        string integration_key UK
        string display_name
        string status
        string mode
        string endpoint_url
        json config_json
        string status_message
        datetime last_synced_at
        int updated_by_user_id FK
        datetime updated_at
    }
    SHOPAID_CATALOG_ITEMS {
        int id PK
        string sku UK
        string medicine_name
        string strength
        string dosage_form
        string manufacturer
        float mrp_price
        string stock_status_snapshot
        string source_label
        datetime imported_at
    }
```
