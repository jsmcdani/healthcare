# PRODUCTION DEPLOYMENT PIPELINE REQUIREMENTS

## 🚨 **CRITICAL: PROD-SPECIFIC SCRIPTS**

The CSCSW security implementation requires **production-only scripts** that must be part of the deployment pipeline. These scripts **CANNOT** run in DEV and must be executed in PROD after container deployment.

## 📋 **REQUIRED PROD SCRIPTS**

### **1. Database Health Check & Restart**
```bash
# Check ArangoDB health
sudo docker ps | grep arangodb
sudo docker logs arangodb --tail 5

# Restart if unhealthy
sudo docker restart arangodb
```

### **2. Organization Setup Scripts**
```bash
# Create CSCSW organizations (PROD environment specific)
cd /opt/mcp
./setup-existing-admin.sh
./add-cscsw-org.sh

# Verify organizations created
curl -s http://localhost:3001/api/admin/organizations
```

### **3. Security Validation Scripts**
```bash
# Test subdomain validation
curl -s https://cscsw.agentservient.com/health
curl -s https://cscsw-full.agentservient.com/health

# Test invalid subdomain blocking
curl -s https://invalid-company.agentservient.com/health
```

### **4. User Account Creation**
```bash
# Create admin users for platform management
# Create demo users for testing
# Set up role-based permissions
```

### **5. Infrastructure Health Checks**
```bash
# Nginx proxy configuration
sudo docker logs nginx-proxy --tail 5

# Network connectivity validation
sudo docker network ls | grep mcp

# SSL certificate validation
openssl s_client -connect agentservient.com:443 -servername agentservient.com
```

## 🔄 **DEPLOYMENT PIPELINE INTEGRATION**

### **Current Pipeline Issues**
- ❌ **DEV builds containers** but doesn't handle PROD infrastructure
- ❌ **PROD scripts missing** from CI/CD pipeline
- ❌ **Database initialization** not automated
- ❌ **Organization setup** manual process

### **Required Pipeline Changes**

#### **DEV Responsibilities**
```yaml
# .github/workflows/build-and-push.yml
- Build container
- Run unit tests
- Push to Docker Hub
- Tag with version
```

#### **PROD Responsibilities (NEW)**
```yaml
# .github/workflows/prod-deploy.yml (NEEDED)
- Pull latest container
- Run database health checks
- Execute organization setup scripts
- Validate security middleware
- Run infrastructure tests
- Send deployment notifications
```

## 🛠️ **SPECIFIC PROD SCRIPTS NEEDED**

### **1. Container Health Validator**
```bash
# /opt/mcp/scripts/validate-container-health.sh
#!/bin/bash
# Check if all containers are healthy
# Restart unhealthy containers
# Validate network connectivity
```

### **2. Database Provisioner**
```bash
# /opt/mcp/scripts/provision-database.sh
#!/bin/bash
# Ensure ArangoDB is healthy
# Create required collections
# Set up initial data
```

### **3. Security Setup Automator**
```bash
# /opt/mcp/scripts/setup-security.sh
#!/bin/bash
# Create organizations
# Set up admin users
# Configure role-based permissions
# Test authentication flows
```

### **4. Domain Configuration**
```bash
# /opt/mcp/scripts/configure-domains.sh
#!/bin/bash
# Validate DNS settings
# Configure SSL certificates
# Test subdomain routing
```

## 🚧 **CURRENT DEPLOYMENT GAPS**

### **What's Missing**
1. **Automated organization creation** for new customers
2. **Database health monitoring** and auto-recovery
3. **Security validation** after deployment
4. **Customer onboarding automation**
5. **Production-specific environment variables**

### **Manual Steps Currently Required**
1. ✋ **Restart ArangoDB** when unhealthy
2. ✋ **Run organization setup scripts** after deployment
3. ✋ **Validate security middleware** manually
4. ✋ **Test customer-specific subdomains** manually
5. ✋ **Configure environment-specific settings** manually

## 📈 **RECOMMENDED PIPELINE ARCHITECTURE**

```
DEV Environment:
├── Code development
├── Container building
├── Unit testing
└── Push to registry

PROD Environment:
├── Pull containers
├── Database health checks ← NEW
├── Infrastructure validation ← NEW
├── Organization setup ← NEW
├── Security configuration ← NEW
├── Domain validation ← NEW
├── End-to-end testing ← NEW
└── Monitoring setup ← NEW
```

## 🎯 **IMMEDIATE ACTIONS NEEDED**

1. **Create GitHub Actions workflow** for PROD deployment
2. **Move PROD scripts** to repository with proper documentation
3. **Automate database health monitoring**
4. **Create customer onboarding automation**
5. **Set up production monitoring and alerting**

---

**Critical Note**: The CSCSW security system is ready but requires these PROD-specific scripts to be integrated into the deployment pipeline for full automation.

*Created: 2025-09-28 by PROD Claude*