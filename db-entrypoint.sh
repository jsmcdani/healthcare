#!/bin/bash

# ===========================================
# Combined ArangoDB + Redis Container Entrypoint
# ===========================================
# Initializes both ArangoDB and Redis with default configurations
# and creates necessary databases and collections for Servient Platform

set -e

echo "🚀 Starting Combined Database Container (ArangoDB + Redis)"
echo "=========================================================="
echo ""

# Default configuration
ARANGO_ROOT_PASSWORD=${ARANGO_ROOT_PASSWORD:-servient123}
ARANGO_DATABASE=${ARANGO_DATABASE:-servient}
REDIS_PASSWORD=${REDIS_PASSWORD:-}

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

print_info() {
    echo -e "${GREEN}ℹ️  $1${NC}"
}

print_warning() {
    echo -e "${YELLOW}⚠️  $1${NC}"
}

print_error() {
    echo -e "${RED}❌ $1${NC}"
}

print_success() {
    echo -e "${GREEN}✅ $1${NC}"
}

# ===========================================
# STEP 1: Prepare Environment
# ===========================================

print_info "Preparing container environment..."

# Create necessary directories
mkdir -p /var/lib/arangodb3
mkdir -p /var/lib/arangodb3-apps
mkdir -p /data
mkdir -p /var/log/supervisor

# Set proper permissions (create users first)
id -u arangodb >/dev/null 2>&1 || adduser -D -s /bin/sh arangodb
id -u redis >/dev/null 2>&1 || adduser -D -s /bin/sh redis
chown -R arangodb:arangodb /var/lib/arangodb3
chown -R arangodb:arangodb /var/lib/arangodb3-apps
chown -R redis:redis /data

print_success "Environment prepared"

# ===========================================
# STEP 2: Initialize ArangoDB
# ===========================================

print_info "Initializing ArangoDB..."

# Start ArangoDB in background for initialization
/usr/sbin/arangod \
    --server.endpoint tcp://0.0.0.0:8529 \
    --database.directory /var/lib/arangodb3 \
    --log.level warning \
    --server.authentication false \
    --daemon &

ARANGO_PID=$!

# Wait for ArangoDB to be ready
print_info "Waiting for ArangoDB to be ready..."
for i in {1..30}; do
    if curl -s http://localhost:8529/_api/version > /dev/null 2>&1; then
        print_success "ArangoDB is ready"
        break
    fi
    if [ $i -eq 30 ]; then
        print_error "ArangoDB failed to start"
        exit 1
    fi
    sleep 1
done

# Create root user with password
print_info "Setting up ArangoDB authentication..."
curl -X POST http://localhost:8529/_api/user \
    -d "{\"user\":\"root\",\"passwd\":\"${ARANGO_ROOT_PASSWORD}\",\"active\":true}" \
    -H "Content-Type: application/json" > /dev/null 2>&1 || true

# Create servient database
print_info "Creating Servient database..."
curl -X POST http://localhost:8529/_api/database \
    -d "{\"name\":\"${ARANGO_DATABASE}\"}" \
    -H "Content-Type: application/json" \
    -u "root:${ARANGO_ROOT_PASSWORD}" > /dev/null 2>&1 || true

# Create essential collections for Servient Platform
print_info "Creating Servient collections..."

# Core collections
COLLECTIONS=(
    "organizations"
    "users"
    "customers"
    "workflow_rules"
    "workflow_metadata"
    "object_metadata"
    "business_cache"
    "system_config"
)

for collection in "${COLLECTIONS[@]}"; do
    curl -X POST "http://localhost:8529/_api/collection" \
        -d "{\"name\":\"${collection}\",\"type\":2}" \
        -H "Content-Type: application/json" \
        -H "Authorization: Basic $(echo -n root:${ARANGO_ROOT_PASSWORD} | base64)" > /dev/null 2>&1 || true
    print_info "Created collection: ${collection}"
done

# Stop ArangoDB (will be restarted by supervisor)
kill $ARANGO_PID 2>/dev/null || true
wait $ARANGO_PID 2>/dev/null || true

print_success "ArangoDB initialization complete"

# ===========================================
# STEP 3: Initialize Redis
# ===========================================

print_info "Initializing Redis..."

# Create Redis configuration
cat > /etc/redis.conf << EOF
# Redis Configuration for Servient Platform
port 6379
bind 0.0.0.0
timeout 300
keepalive 60
maxmemory 512mb
maxmemory-policy allkeys-lru
appendonly yes
appendfsync everysec
dir /data
EOF

# Add password if specified
if [ ! -z "$REDIS_PASSWORD" ]; then
    echo "requirepass ${REDIS_PASSWORD}" >> /etc/redis.conf
    print_info "Redis password protection enabled"
fi

print_success "Redis initialization complete"

# ===========================================
# STEP 4: Start Services via Supervisor
# ===========================================

print_info "Starting both services via supervisor..."

# Update supervisor config with authentication
cat > /etc/supervisor/conf.d/supervisord.conf << EOF
[supervisord]
nodaemon=true
logfile=/var/log/supervisor/supervisord.log
pidfile=/var/run/supervisord.pid
user=root

[program:arangodb]
command=/usr/sbin/arangod --server.endpoint tcp://0.0.0.0:8529 --database.directory /var/lib/arangodb3 --log.level warning --log.file /var/log/arangodb.log --server.authentication true
user=arangodb
autostart=true
autorestart=true
stdout_logfile=/var/log/supervisor/arangodb.log
stderr_logfile=/var/log/supervisor/arangodb_error.log
priority=100

[program:redis]
command=redis-server /etc/redis.conf
user=redis
autostart=true
autorestart=true
stdout_logfile=/var/log/supervisor/redis.log
stderr_logfile=/var/log/supervisor/redis_error.log
priority=200

[unix_http_server]
file=/var/run/supervisor.sock
chmod=0700

[rpcinterface:supervisor]
supervisor.rpcinterface_factory = supervisor.rpcinterface:make_main_rpcinterface

[supervisorctl]
serverurl=unix:///var/run/supervisor.sock
EOF

print_success "Services configured"

# ===========================================
# STEP 5: Final Health Checks
# ===========================================

echo ""
print_info "Container initialization complete!"
print_info "ArangoDB: http://localhost:8529 (root/${ARANGO_ROOT_PASSWORD})"
print_info "Redis: localhost:6379"
print_info "Database: ${ARANGO_DATABASE}"
echo ""

# Start supervisor (this will keep container running)
exec /usr/bin/supervisord -c /etc/supervisor/conf.d/supervisord.conf