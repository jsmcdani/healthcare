#!/bin/bash

# ===========================================
# Container Entrypoint Script
# ===========================================
# Handles automatic initialization and application startup
# for containerized deployments of the Servient Platform

set -e

echo "🚀 Servient Platform Container Starting..."
echo "📅 $(date)"
echo "🆔 Container ID: $(hostname)"
echo ""

# Set required environment variables if not provided
export NODE_ENV="${NODE_ENV:-development}"
export PORT="${PORT:-3001}"
export ANTHROPIC_API_KEY="${ANTHROPIC_API_KEY:-sk-ant-placeholder-for-testing}"
export ARANGO_URL="${ARANGO_URL:-http://arangodb:8529}"  
export JWT_SECRET="${JWT_SECRET:-test-jwt-secret-for-local-production-testing}"
export REDIS_URL="${REDIS_URL:-redis://redis:6379}"

# ===========================================
# STEP 1: Container Initialization
# ===========================================

if [[ "$CONTAINER_INIT" == "true" ]]; then
    echo "🔧 Container initialization enabled - running setup..."
    echo ""
    
    # Build initialization command
    INIT_CMD="node scripts/container-init.js"
    
    # Add admin email if provided
    if [[ -n "$ADMIN_EMAIL" ]]; then
        INIT_CMD="$INIT_CMD --admin-email \"$ADMIN_EMAIL\""
    fi
    
    # Add admin password if provided  
    if [[ -n "$ADMIN_PASSWORD" ]]; then
        INIT_CMD="$INIT_CMD --admin-password \"$ADMIN_PASSWORD\""
    fi
    
    # Add sample data flag if requested
    if [[ "$WITH_SAMPLE_DATA" == "true" ]]; then
        INIT_CMD="$INIT_CMD --with-sample-data"
    fi
    
    # Add max wait time (default 120 seconds)
    INIT_CMD="$INIT_CMD --max-wait ${MAX_WAIT_SECONDS:-120}"
    
    echo "📋 Running: $INIT_CMD"
    echo ""
    
    # Execute initialization
    eval $INIT_CMD
    
    # Check initialization result
    if [[ $? -eq 0 ]]; then
        echo ""
        echo "✅ Container initialization completed successfully!"
        echo "🎯 Ready to start application server..."
        echo ""
    else
        echo ""
        echo "❌ Container initialization failed!"
        echo "🛑 Cannot proceed with application startup"
        exit 1
    fi
else
    echo "⏭️  Container initialization disabled (CONTAINER_INIT != true)"
    echo "🎯 Proceeding directly to application startup..."
    echo ""
fi

# ===========================================  
# STEP 2: Application Startup
# ===========================================

echo "🌟 Starting Servient Platform Application..."
echo ""

# Function to handle shutdown
shutdown() {
    echo "🛑 Shutting down services..."
    if [ ! -z "$NODE_PID" ]; then
        kill -TERM "$NODE_PID" 2>/dev/null
    fi
    exit 0
}

# Trap signals for graceful shutdown
trap shutdown SIGTERM SIGINT

# Start the Node.js application
echo "🔧 Starting Node.js application on port ${PORT:-3001}..."
cd /app

# Use npm start for both production and development (supports hot reload in dev)
npm start &
NODE_PID=$!

# Wait for Node.js app to be ready 
echo "⏳ Waiting for Node.js application to be ready on port ${PORT}..."
for i in $(seq 1 30); do
    # Check if app is responding
    if curl -s http://localhost:${PORT}/api/ > /dev/null 2>&1; then
        echo "✅ Node.js application is ready on port ${PORT}!"
        break
    fi
    if ! kill -0 $NODE_PID 2>/dev/null; then
        echo "❌ Node.js application crashed during startup"
        exit 1
    fi
    echo "   Attempt $i/30: Waiting for application to start..."
    sleep 2
done

# Final check if Node.js is still running
if ! kill -0 $NODE_PID 2>/dev/null; then
    echo "❌ Node.js application failed to start"
    exit 1
fi

# Final connectivity check
if ! curl -s http://localhost:${PORT}/api/ > /dev/null 2>&1; then
    echo "❌ Node.js application not responding on port ${PORT}"
    exit 1
fi

echo "✅ Servient Platform Application started successfully!"
echo "   - Node.js app: PID $NODE_PID on port ${PORT}"
echo "   - Container ID: $(hostname)"
echo "   - Environment: ${NODE_ENV}"
echo ""

# Keep the container alive and monitor the application
echo "📋 Container ready - monitoring application..."
while true; do
    # Check if Node.js is still running
    if ! kill -0 $NODE_PID 2>/dev/null; then
        echo "❌ Node.js application crashed!"
        exit 1
    fi
    
    # Sleep before next check
    sleep 10
done