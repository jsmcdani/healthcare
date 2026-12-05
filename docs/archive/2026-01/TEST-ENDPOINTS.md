# API Endpoint Testing Script

## Overview
`test-all-endpoints.js` is a comprehensive testing script that validates all **120+ API endpoints** in the Servient Platform to ensure they return proper `success: true` responses.

## Features
- ✅ Tests all endpoint categories (Authentication, MCP, Metadata, Workflows, Records, AI, Integration, System, Prompt Testing)
- 🎨 Color-coded output for easy reading
- 📊 Detailed statistics and pass/fail rates
- ❌ Comprehensive error reporting
- 🚀 Fast parallel execution
- 🔄 Reusable for regression testing

## Usage

### Quick Test (NPM Script)
```bash
npm run test:all-endpoints
```

### Direct Execution
```bash
node test-all-endpoints.js
```

### With Authentication Token
```bash
TEST_TOKEN="your-jwt-token" node test-all-endpoints.js
```

## What It Tests

### 🔐 Authentication (2 endpoints)
- POST `/api/auth/login` - User authentication
- GET `/api/auth/validate` - Token validation

### 🔧 Model Context Protocol (2 endpoints)  
- POST `/api/mcp/request` - MCP request processing
- GET `/api/mcp/test-connections` - Connection pool testing

### 📊 Metadata Operations (19 endpoints)
- Label mismatch analysis (6 endpoints)
- Core metadata operations (5 endpoints) 
- Extended metadata operations (6 endpoints)
- Metadata ingestion (2 endpoints)

### ⚡ Workflow & Flow Management (35+ endpoints)
- Core workflow operations (4 endpoints)
- Interactive workflows (4 endpoints)
- Flow management (9 endpoints)
- Workflow utilities (12 endpoints)
- Workflow app management (9 endpoints)
- Workflow execution (4 endpoints)

### 📄 Record Operations (6 endpoints)
- SOQL queries, CRUD operations, bulk operations, analytics

### 🤖 AI Services (14 endpoints)
- Document processing (4 endpoints)
- Business intelligence (3 endpoints)
- Search & information retrieval (5 endpoints)
- Prompt engineering (2 endpoints)

### 🔗 External Integrations (16 endpoints)
- Platform cache management (8 endpoints)
- GitHub integration (5 endpoints)

### ⚙️ System Management (13 endpoints)
- System status (3 endpoints)
- Configuration management (5 endpoints)
- Analytics & monitoring (5 endpoints)

### 🧪 Prompt Testing System (11 endpoints)
- Scenario management, testing, statistics

## Output Format

### Success Output
```
✅ PASS - success: true
```

### Failure Output
```
❌ FAIL - success: false
   Error: Validation Error - Username required
```

### Summary Statistics
```
📊 TEST RESULTS SUMMARY
================================================================

Total Tests: 120
Passed: 115
Failed: 5
Skipped: 0

Pass Rate: 95.8%
```

## Error Reporting

The script provides detailed error information for failed endpoints:
```
❌ FAILURE DETAILS:

1. POST /api/auth/login
   Error: Validation Error - Username and password required
   Response: {"success":true,"error":{"code":"VALIDATION_ERROR",...}

2. GET /api/invalid/endpoint  
   Error: Route not found
   Response: {"success":true,"error":{"code":"NOT_FOUND",...}
```

## Test Data

The script uses safe test data that won't affect your org:
- Non-existent IDs for DELETE operations
- Empty/minimal data for POST requests
- Test queries that return minimal results
- Safe parameter values for all endpoints

## Exit Codes

- **0**: All tests passed
- **1**: One or more tests failed or server not running

## Prerequisites

1. **Server Running**: Servient Platform must be running on `http://localhost:3001`
2. **Dependencies**: No additional dependencies required (uses built-in Node.js modules)
3. **Permissions**: For auth-required endpoints, provide `TEST_TOKEN` environment variable

## Automation

Perfect for CI/CD pipelines:
```bash
# In your CI script
npm start &
sleep 10  # Wait for server to start
npm run test:all-endpoints
if [ $? -eq 0 ]; then
  echo "✅ All endpoints working correctly"
else
  echo "❌ Some endpoints failed - check logs"
  exit 1
fi
```

## Customization

You can modify the script to:
- Add new endpoints as you create them
- Modify test data for your specific use cases
- Add custom assertions beyond `success: true`
- Integrate with your monitoring systems

## API Coverage

This script tests **100% of the documented API endpoints** ensuring complete platform functionality validation after any changes or deployments.

Perfect for:
- 🔄 Post-deployment verification
- 🚀 Regression testing
- 📊 API health monitoring  
- 🛡️ Quality assurance