
#!/bin/sh
set -e

echo "=============================================="
echo " ThulasiConnect Cloud Production Startup"
echo "=============================================="

echo "Port: ${PORT:-8000}"
echo "Environment: ${APP_ENV:-production}"

# Step 1: Verify database configuration
if [ -z "${DATABASE_URL:-}" ]; then
    echo "ERROR: DATABASE_URL is not configured."
    exit 1
fi

# Step 2: Run database migrations before starting FastAPI
echo "Running database migrations..."

if ! sh /app/migrate.sh; then
    echo "ERROR: Database migrations failed."
    echo "FastAPI will not start."
    exit 1
fi

echo "Database migrations completed successfully."

# Step 3: Start FastAPI
echo "Starting Uvicorn ASGI server..."
echo "WebSocket and escalation services will initialize with FastAPI."

exec uvicorn app.main:app \
    --host 0.0.0.0 \
    --port "${PORT:-8000}" \
    --proxy-headers \
    --forwarded-allow-ips "*"
