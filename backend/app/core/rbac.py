"""Role-Based Access Control (RBAC), scope resolution, and FastAPI dependencies."""

from dataclasses import dataclass, field
from datetime import UTC, datetime

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.database import get_db
from app.core.security import decode_access_token
from app.models.identity import (
    Permission,
    RevokedToken,
    Role,
    RolePermission,
    User,
    UserRole,
)
from app.models.organization import Branch, Zone

ROLE_PHARMACIST = "pharmacist"
ROLE_BRANCH_MANAGER = "branch_manager"
ROLE_ZONAL_MANAGER = "zonal_manager"  # Legacy historical role; blocked from Version 1 login/access
ROLE_OWNER = "owner"
ROLE_SYSTEM_ADMIN = "system_admin"  # Legacy historical role; not auto-converted to owner

ALLOWED_APP_ROLES = {
    ROLE_PHARMACIST,
    ROLE_BRANCH_MANAGER,
    ROLE_OWNER,
}

ACTIVE_OPERATIONAL_ROLES = ALLOWED_APP_ROLES

OWNER_FORBIDDEN_PERMISSIONS = {
    "live_call:use",
    "calls:create",
    "calls:update_own",
    "calls:update_branch",
}

ROLE_DEFINITIONS: dict[str, dict[str, object]] = {
    ROLE_PHARMACIST: {
        "name": "Pharmacist",
        "description": "Counter pharmacist managing branch calls, medicine requests, and follow-ups.",
        "hierarchy_level": 1,
        "permissions": [
            "dashboard:view",
            "live_call:use",
            "calls:read_own",
            "calls:create",
            "calls:update_own",
            "customers:read",
            "customers:write",
            "requests:read_own",
            "requests:create",
            "requests:update_own",
            "followups:read_own",
            "followups:create",
            "followups:update_own",
            "performance:read_own",
            "notifications:read",
            "integrations:lookup_catalog",
        ],
    },
    ROLE_BRANCH_MANAGER: {
        "name": "Branch Manager",
        "description": "Supervises assigned branch interactions, employee activity, requests, follow-ups, and reports.",
        "hierarchy_level": 2,
        "permissions": [
            "dashboard:view",
            "live_call:use",
            "calls:read_branch",
            "calls:create",
            "calls:update_branch",
            "customers:read",
            "customers:write",
            "requests:read_branch",
            "requests:create",
            "requests:update_branch",
            "requests:assign_branch",
            "followups:read_branch",
            "followups:create",
            "followups:update_branch",
            "escalations:read_branch",
            "escalations:manage_branch",
            "performance:read_branch",
            "branches:read",
            "branches:manage_settings",
            "reports:branch",
            "notifications:read",
            "integrations:lookup_catalog",
        ],
    },
    ROLE_OWNER: {
        "name": "Owner",
        "description": (
            "All-branch supervision and administration over saved records, users, branches, roles, and reports "
            "(live microphone/transcription excluded)."
        ),
        "hierarchy_level": 3,
        "permissions": [
            "dashboard:view",
            "calls:read_org",
            "customers:read",
            "requests:read_org",
            "followups:read_org",
            "escalations:read_org",
            "escalations:manage_org",
            "performance:read_org",
            "branches:read",
            "branches:manage_settings",
            "reports:branch",
            "reports:org",
            "notifications:read",
            "admin:users",
            "admin:roles",
            "admin:branches",
            "admin:settings",
            "admin:integrations",
            "admin:audit_logs",
            "catalog:manage_prices",
        ],
    },
}

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass
class AuthContext:
    user: User
    roles: set[str]
    permissions: set[str]
    employee_id: int | None
    primary_role: str
    scope_level: str  # "org" | "zone" | "branch" | "self"
    allowed_branch_ids: set[int] = field(default_factory=set)
    allowed_zone_ids: set[int] = field(default_factory=set)
    token_jti: str = ""
    token_exp: datetime | None = None

    def has_role(self, *role_codes: str) -> bool:
        return bool(self.roles.intersection(role_codes))

    def has_permission(self, permission_code: str) -> bool:
        return permission_code in self.permissions

    def can_access_branch(self, branch_id: int | None) -> bool:
        if self.scope_level == "org":
            return True
        if branch_id is None:
            return False
        return branch_id in self.allowed_branch_ids

    def can_access_zone(self, zone_id: int | None) -> bool:
        if self.scope_level == "org":
            return True
        if zone_id is None:
            return False
        return zone_id in self.allowed_zone_ids


def resolve_auth_context(
    db: Session,
    user: User,
    jti: str = "",
    exp: datetime | None = None,
    *,
    strict_active_role: bool = True,
) -> AuthContext:
    all_db_roles: set[str] = set()
    roles: set[str] = set()
    permissions: set[str] = set()

    for ur in user.user_roles:
        if ur.role:
            all_db_roles.add(ur.role.code)
            if ur.role.code in ALLOWED_APP_ROLES:
                roles.add(ur.role.code)
                for rp in ur.role.role_permissions:
                    if rp.permission:
                        permissions.add(rp.permission.code)

    if strict_active_role and not roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account role is not enabled for Version 1 (allowed roles: pharmacist, branch_manager, owner).",
        )

    effective_roles = roles if roles else all_db_roles

    # Determine highest operational scope & primary role among strictly 3 allowed roles
    if ROLE_OWNER in effective_roles:
        scope_level = "org"
        primary_role = ROLE_OWNER
        # Hard security invariant: Owner can NEVER use live mic, initiate interactions, or monitor live streams
        permissions.difference_update(OWNER_FORBIDDEN_PERMISSIONS)
    elif ROLE_BRANCH_MANAGER in effective_roles:
        scope_level = "branch"
        primary_role = ROLE_BRANCH_MANAGER
    elif ROLE_PHARMACIST in effective_roles:
        scope_level = "self"
        primary_role = ROLE_PHARMACIST
    else:
        # Unmigrated legacy role (strict_active_role=False display mode only)
        scope_level = "self"
        primary_role = next(iter(sorted(all_db_roles)), ROLE_PHARMACIST)

    allowed_zone_ids: set[int] = set()
    allowed_branch_ids: set[int] = set()

    if scope_level == "org":
        allowed_zone_ids = set(db.scalars(select(Zone.id)).all())
        allowed_branch_ids = set(db.scalars(select(Branch.id)).all())
    elif scope_level == "zone":
        if user.zone_id:
            allowed_zone_ids.add(user.zone_id)
        managed_zones = db.scalars(select(Zone.id).where(Zone.zonal_manager_user_id == user.id)).all()
        allowed_zone_ids.update(managed_zones)
        if allowed_zone_ids:
            zone_branches = db.scalars(select(Branch.id).where(Branch.zone_id.in_(allowed_zone_ids))).all()
            allowed_branch_ids.update(zone_branches)
    elif scope_level == "branch":
        cond = Branch.branch_manager_user_id == user.id
        if user.branch_id:
            allowed_branch_ids.add(user.branch_id)
            cond = or_(cond, Branch.id == user.branch_id)
        for b_id, z_id in db.execute(select(Branch.id, Branch.zone_id).where(cond)).all():
            allowed_branch_ids.add(b_id)
            if z_id is not None:
                allowed_zone_ids.add(z_id)
    else:
        if user.branch_id:
            allowed_branch_ids.add(user.branch_id)
        if user.employee_profile and user.employee_profile.branch_id:
            allowed_branch_ids.add(user.employee_profile.branch_id)
        if user.branch and user.branch.id in allowed_branch_ids:
            allowed_zone_ids.add(user.branch.zone_id)
        missing_zone_branches = {
            b_id for b_id in allowed_branch_ids if not (user.branch and user.branch.id == b_id)
        }
        if missing_zone_branches:
            z_ids = db.scalars(select(Branch.zone_id).where(Branch.id.in_(missing_zone_branches))).all()
            allowed_zone_ids.update(z_ids)

    employee_id = user.employee_profile.id if user.employee_profile else None

    return AuthContext(
        user=user,
        roles=roles,
        permissions=permissions,
        employee_id=employee_id,
        primary_role=primary_role,
        scope_level=scope_level,
        allowed_branch_ids=allowed_branch_ids,
        allowed_zone_ids=allowed_zone_ids,
        token_jti=jti,
        token_exp=exp,
    )


def load_user_with_rbac(db: Session, user_id: int) -> User | None:
    stmt = (
        select(User)
        .options(
            joinedload(User.employee_profile),
            joinedload(User.branch),
            joinedload(User.zone),
            selectinload(User.user_roles)
            .joinedload(UserRole.role)
            .selectinload(Role.role_permissions)
            .joinedload(RolePermission.permission),
        )
        .where(User.id == user_id)
    )
    return db.scalars(stmt).unique().first()


def authenticate_token(db: Session, token: str) -> AuthContext:
    try:
        payload = decode_access_token(token)
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        ) from exc

    sub = payload.get("sub")
    jti = payload.get("jti", "")
    exp_ts = payload.get("exp")
    if not sub or not jti or not exp_ts:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token claims.")

    try:
        user_id = int(sub)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token subject.") from exc

    revoked = db.scalar(select(RevokedToken.id).where(RevokedToken.jti == jti))
    if revoked is not None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has been logged out. Please sign in again.",
        )

    user = load_user_with_rbac(db, user_id)
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account is inactive or no longer exists.",
        )

    exp_dt = datetime.fromtimestamp(exp_ts, tz=UTC)
    return resolve_auth_context(db, user, jti=jti, exp=exp_dt)


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> AuthContext:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    return authenticate_token(db, credentials.credentials)


def require_permissions(*required: str):
    def _checker(ctx: AuthContext = Depends(get_current_user)) -> AuthContext:
        if not any(ctx.has_permission(p) for p in required):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Insufficient permissions. Required one of: {', '.join(required)}.",
            )
        return ctx

    return _checker


def require_roles(*required_roles: str):
    def _checker(ctx: AuthContext = Depends(get_current_user)) -> AuthContext:
        if not ctx.has_role(*required_roles):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have the required role for this action.",
            )
        return ctx

    return _checker


def ensure_roles_and_permissions_seeded(db: Session) -> None:
    """Idempotently seed standard roles, permissions, and mappings."""
    all_perm_codes: set[str] = set()
    for role_cfg in ROLE_DEFINITIONS.values():
        all_perm_codes.update(role_cfg["permissions"])  # type: ignore[arg-type]

    existing_perms = {p.code: p for p in db.scalars(select(Permission)).all()}
    for code in sorted(all_perm_codes):
        if code not in existing_perms:
            module = code.split(":")[0]
            perm = Permission(code=code, module=module, description=f"Permission to {code.replace(':', ' ')}")
            db.add(perm)
            db.flush()
            existing_perms[code] = perm

    existing_roles = {r.code: r for r in db.scalars(select(Role)).all()}
    for code, cfg in ROLE_DEFINITIONS.items():
        role = existing_roles.get(code)
        is_new_role = False
        if not role:
            role = Role(
                code=code,
                name=str(cfg["name"]),
                description=str(cfg["description"]),
                hierarchy_level=int(cfg["hierarchy_level"]),  # type: ignore[arg-type]
            )
            db.add(role)
            db.flush()
            existing_roles[code] = role
            is_new_role = True

        # Seed default permissions ONLY when a role is newly created so admin revocations persist across restarts.
        # Non-destructive upgrade: also ensure pre-existing 'owner' receives baseline admin permissions if unseeded.
        if is_new_role:
            for pcode in cfg["permissions"]:  # type: ignore[iterable]
                perm = existing_perms[pcode]
                db.add(RolePermission(role_id=role.id, permission_id=perm.id))
        elif code == ROLE_OWNER:
            current_owner_perms = set(
                db.scalars(
                    select(Permission.code)
                    .join(RolePermission, RolePermission.permission_id == Permission.id)
                    .where(RolePermission.role_id == role.id)
                ).all()
            )
            if "admin:users" not in current_owner_perms or "catalog:manage_prices" not in current_owner_perms:
                for pcode in cfg["permissions"]:  # type: ignore[iterable]
                    if pcode not in current_owner_perms:
                        db.add(RolePermission(role_id=role.id, permission_id=existing_perms[pcode].id))

    db.flush()
