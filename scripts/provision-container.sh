#!/bin/bash
# Container-based provisioning script
# This runs inside the Servient container to provision the platform

echo "🚀 Container-based Platform Provisioning..."
echo "📍 Running inside container with database hosts:"
echo "   ArangoDB: $ARANGODB_URL"
echo "   Redis: $REDIS_URL"
echo ""

# Wait for services to be ready
echo "⏳ Waiting for database services..."
timeout=60
counter=0

# Wait for ArangoDB
while ! curl -f -u root:servient123 "$ARANGODB_URL/_api/version" >/dev/null 2>&1; do
    sleep 2
    counter=$((counter + 2))
    if [ $counter -gt $timeout ]; then
        echo "❌ ArangoDB not ready after ${timeout}s"
        exit 1
    fi
    echo "   ⏳ Waiting for ArangoDB... (${counter}s)"
done
echo "   ✅ ArangoDB ready"

# Wait for Redis  
while ! redis-cli -h redis -p 6379 ping >/dev/null 2>&1; do
    sleep 2
    counter=$((counter + 2))
    if [ $counter -gt $timeout ]; then
        echo "❌ Redis not ready after ${timeout}s"
        exit 1
    fi
    echo "   ⏳ Waiting for Redis... (${counter}s)"
done
echo "   ✅ Redis ready"

echo ""
echo "🔧 Running Node.js provisioning script..."

# Run the main provisioning script with container-friendly settings
node scripts/provision-platform.js \
    --admin-email="${ADMIN_EMAIL:-admin@servient.local}" \
    --admin-password="${ADMIN_PASSWORD:-admin123!}" \
    --company-name="${COMPANY_NAME:-Servient Platform}" \
    --org-id="${SALESFORCE_ORG_ID}" \
    --skip-wait

echo "✅ Container provisioning complete!"