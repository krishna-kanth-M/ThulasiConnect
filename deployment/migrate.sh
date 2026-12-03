#!/bin/sh
# ==============================================================================
# ThulasiConnect Controlled Database Migration Script
# ==============================================================================
# Usage:
#   sh deployment/migrate.sh
#
# Purpose:
#   Executes database migrations in an isolated, controlled release process
#   prior to traffic routing or container deployment.
# ==============================================================================

set -e

echo "=== ThulasiConnect Controlled Migration Runner ==="

if [ -z "${DATABASE_URL:-}" ]; then
    echo "ERROR: DATABASE_URL is not configured." >&2
    exit 1
fi

echo "Locating backend Alembic configuration..."
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
if [ -f /app/backend/alembic.ini ]; then
    cd /app/backend
elif [ -f "$SCRIPT_DIR/../backend/alembic.ini" ]; then
    cd "$SCRIPT_DIR/../backend"
else
    echo "ERROR: Could not locate backend/alembic.ini." >&2
    exit 1
fi

echo "Checking database connection and current Alembic revision..."
alembic current

echo "Applying pending migrations (alembic upgrade head)..."
alembic upgrade head

echo "Verifying post-migration Alembic revision..."
alembic current

echo "Verifying required PostgreSQL tables exist..."
python -c "
from sqlalchemy import inspect
from app.core.database import engine
insp = inspect(engine)
tables = set(insp.get_table_names())
required = {'alembic_version', 'permissions', 'roles', 'role_permissions', 'users'}
missing = sorted(required - tables)
if missing:
    raise SystemExit(f'Missing required database tables after migration: {missing}')
print(f'Verified {len(tables)} PostgreSQL tables including permissions, roles, role_permissions, and users.')
"

echo "=== Database migrations completed successfully ==="
