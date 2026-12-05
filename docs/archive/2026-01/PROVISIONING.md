# Servient Platform - Automated Container Provisioning

## Overview

The Servient Platform includes a comprehensive automated provisioning system for easy deployment and customer onboarding. This guide covers the complete Docker container-based architecture with Claude Code orchestration.

## Container Architecture

### Development Environment (3 Containers)
```bash
# Start development environment
docker-compose up -d

# Services: servient-app, arangodb, redis
```

### Production Environment (4 Containers)
```bash
# Start production environment with Nginx
docker-compose -f docker-compose.prod.yml up -d

# Services: nginx, servient-app, arangodb, redis
```

### Option 3: Custom Admin Settings
```bash
# Provision with custom admin credentials
node scripts/provision-platform.js \
  --admin-email="admin@mycompany.com" \
  --admin-password="MySecurePassword123!" \
  --company-name="My Company" \
  --org-id="00DU7000006cZZBMA2"
```

## What the Provisioning Script Does

The `provision-platform.js` script automates the complete setup:

1. **Infrastructure Readiness** - Waits for ArangoDB and Redis to be available
2. **Database Setup** - Creates all collections, indexes, and schemas
3. **Organization Creation** - Creates the system organization 
4. **Admin User Creation** - Creates admin user with full permissions
5. **Platform Verification** - Tests login and admin API access
6. **Token Generation** - Provides admin token for CLI operations

## Manual Steps (If Needed)

If you prefer manual control or need to troubleshoot:

```bash
# 1. Start containers
docker-compose up -d arangodb redis

# 2. Wait for services (15-30 seconds)
sleep 20

# 3. Setup database schemas
npm run setup

# 4. Create organization
npm run create-org "My Company" "admin@company.com" "00DU7000006cZZBMA2"

# 5. Create admin user
node scripts/create-user.js admin@company.com password123 00DU7000006cZZBMA2 "admin:read,admin:write,admin:delete,users:read,users:write,orgs:read,orgs:write"

# 6. Get admin token
export ADMIN_TOKEN=$(curl -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username": "admin@company.com", "password": "password123"}' \
  -s | jq -r '.token')

# 7. Test admin access
node scripts/list-orgs.js --all
```

## Environment Variables

The `.env` file contains all necessary infrastructure settings:

```bash
# Database (ArangoDB)
ARANGO_URL=http://localhost:8529
ARANGO_USERNAME=root
ARANGO_PASSWORD=servient123
ARANGO_DATABASE=servient

# Cache (Redis)
REDIS_URL=redis://localhost:6379
REDIS_PASSWORD=

# Security
JWT_SECRET=servient_jwt_secret_dev_12345_change_in_production
API_SECRET=servient_api_secret_dev_12345_change_in_production

# Salesforce (your org credentials)
SALESFORCE_USERNAME=jeffm@cscsw.com.full
SALESFORCE_PASSWORD=J3ffMcDanie1
SALESFORCE_SECURITY_TOKEN=jkmvoGoOl7BryFPQOSuLNR0BC
```

## After Provisioning

Once provisioning completes, you'll have:

- **Database**: Full schema with all collections and indexes
- **Admin User**: Login credentials for platform administration
- **Admin Token**: JWT token for CLI script access
- **Working Platform**: Ready to start the application

### Start the Application
```bash
npm start
# OR for development
npm run dev
```

### Test the Platform
```bash
# Health check
curl http://localhost:3001/health

# Admin API test (using provided token)
export ADMIN_TOKEN="eyJ0eXAiOiJKV1QiLCJhbGci..."
node scripts/list-customers.js
```

### Add Your First Customer and Org
```bash
# Add customer
node scripts/add-customer.js \
  --customer-id="acme-corp" \
  --name="Acme Corporation" \
  --tier="enterprise"

# Add Salesforce org
node scripts/add-org.js \
  --customer="acme-corp" \
  --org-id="00DU7000006cZZBMA2" \
  --name="Production Org" \
  --type="production" \
  --connection="R" \
  --username="user@acme.com" \
  --password="password" \
  --validate
```

## Troubleshooting

### Containers Not Ready
```bash
# Check container status
docker-compose ps

# View container logs
docker-compose logs arangodb
docker-compose logs redis

# Restart containers
docker-compose restart
```

### Database Connection Issues
```bash
# Test ArangoDB directly
curl -u root:servient123 http://localhost:8529/_api/version

# Access ArangoDB web interface
open http://localhost:8529
# Username: root, Password: servient123
```

### Redis Connection Issues
```bash
# Test Redis directly
redis-cli -h localhost -p 6379 ping

# Or with Docker
docker-compose exec redis redis-cli ping
```

### Admin User Issues
```bash
# Check if user exists
node scripts/check-users.js

# Recreate admin user (force)
node scripts/provision-platform.js --force
```

### Permission Errors
Make sure the admin user has these permissions:
- `admin:read`, `admin:write`, `admin:delete`
- `users:read`, `users:write`
- `orgs:read`, `orgs:write`
- `metadata:read`, `metadata:write`

## Production Deployment

For production deployments:

1. **Change Default Passwords**: Update ArangoDB and Redis passwords
2. **Secure Secrets**: Use proper secret management for JWT keys
3. **Environment Variables**: Set production-specific values
4. **SSL/TLS**: Enable HTTPS for all connections
5. **Network Security**: Restrict database access to application only

```bash
# Production provisioning example
ARANGO_PASSWORD="secure-production-password" \
REDIS_PASSWORD="secure-redis-password" \
JWT_SECRET="production-jwt-secret-very-long-and-random" \
node scripts/provision-platform.js \
  --admin-email="admin@company.com" \
  --admin-password="VerySecurePassword123!" \
  --company-name="Production Company"
```