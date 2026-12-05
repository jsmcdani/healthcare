# Production Deployment Handoff - v2.3.1
**Date**: November 8, 2025
**Container**: `jsmcdani/servient-platform:v2.3.1`
**Digest**: `sha256:ad02bc119b36060cf38b9093f472e748601c1a8754d327b24d8f93a568e1035a`

---

## 🚀 What Changed Since Last Container Push

### 1. **CRITICAL: Org Discovery Architectural Fix**

**Problem**: ServientOrchestrator was hardcoding org metadata instead of using actual Salesforce data.

**Location**: `src/core/ServientOrchestrator.js` lines 3304-3328

**Before** (BAD):
```javascript
// Lines 3281-3293: Queried Salesforce Organization
const result = await this.salesforceService.query(orgQuery, salesforceContext);
// Got result.records[0].Name and result.records[0].Id

// Lines 3312-3321: But then HARDCODED values instead of using query result
return [{
  id: realOrgId,
  name: 'CSCSW',              // ❌ Hardcoded
  customerName: 'CSCSW',      // ❌ Hardcoded
  type: 'FULL',               // ❌ Hardcoded
  // ...
}];
```

**After** (FIXED):
```javascript
// Lines 3304-3328: Now uses SalesforceService properly
const orgInfo = await this.salesforceService.getOrganizationInfo(realOrgId);

return [{
  id: orgInfo.salesforceOrgId,
  name: orgInfo.organizationName,         // ✅ From Salesforce API
  customerName: orgInfo.organizationName, // ✅ From Salesforce API
  type: orgInfo.organizationType,         // ✅ From Salesforce API
  // ...
}];
```

**Why This Matters**:
- **Before**: Org name always showed as "CSCSW", type as "FULL" regardless of actual org
- **After**: Shows real org name (e.g., "CSC ServiceWorks, Inc.") and real type (e.g., "Unlimited Edition")
- **Design**: Proper separation of concerns - orchestrator delegates to service layer

---

### 2. **Compliance Field Analysis - Phase 1 Enhancements**

**Location**: `src/services/ComplianceFieldAnalysisService.js`

#### New Pattern Categories Added (Lines 111-213):

1. **Digital Identifiers** (Weight: 1.5)
   - IP addresses, MAC addresses, device IDs
   - Cookies, tracking pixels, session IDs
   - User agents, browser IDs

2. **Auth & Security** (Weight: 2.5 - Highest)
   - API keys, secret keys, private keys
   - Access tokens, refresh tokens, bearer tokens
   - Passwords, credentials, security questions
   - 2FA/MFA, OTP, verification codes

3. **Consent & Privacy** (Weight: 1.2)
   - Consent tracking, opt-in/opt-out preferences
   - Marketing communication preferences
   - Right to be forgotten, deletion requests
   - CCPA "do not sell/share" flags
   - Data retention policies

4. **GDPR Special Categories** (Weight: 2.0)
   - Religion, political affiliation
   - Trade union membership
   - Philosophical beliefs

5. **Unstructured Data** (Weight: 0.8)
   - Comments, notes, descriptions
   - Attachments, documents, file uploads
   - Transcripts, conversations, messages
   - Free text, rich text, HTML fields

#### Impact:
- **CSCSW org**: 800 findings → 1,455 findings (+81.9% improvement)
- **New classifications**:
  - 644 unstructured data fields
  - 191 consent/privacy fields
  - 36 credentials fields
  - 25 digital identifier fields

---

### 3. **Research-Based Exposure Scoring**

**Location**: `src/services/ComplianceFieldAnalysisService.js` lines 764-879

**Problem**: Simple thresholds caused all scores to cluster at 35/100

**Old Formula** (BROKEN):
```javascript
if (readCount > 20) score += 35;  // Everyone got same score
else if (readCount > 10) score += 25;
```

**New Formula** (RESEARCH-BASED):
```javascript
// Based on FAIR Risk Model, CVSS v4.0, GDPR Article 32

Risk = Data Sensitivity (0-50pts) + Access Exposure (0-50pts) + Modifiers (-20 to +25pts)

// Data Sensitivity (confidence-based)
sensitivityPoints = confidence * 50

// Read Access (logarithmic scaling)
readPoints = 10 + (log10(readCount + 1) * 10)  // Max 30pts

// Edit Access (logarithmic scaling)
editPoints = 5 + (log10(editCount + 1) * 8)    // Max 20pts

// Modifiers:
// - Encryption: -20pts
// - Indexed sensitive field: +8pts
// - Formula propagation: 0-25pts
```

**Why Logarithmic**:
- Fair to both small (5 profiles) and large (100 profiles) orgs
- 1 profile = 10pts, 10 profiles = 20pts, 100 profiles = 30pts (max)
- Based on NIST, FAIR, and CVSS industry standards

---

### 4. **Enhanced Formula Field Analysis**

**Location**: `src/services/ComplianceFieldAnalysisService.js` lines 491-559

**New Capabilities**:
1. **Field Reference Parsing**: Detects references like `Account.SSN__c`, `Contact.Email`
2. **Sensitive Data Propagation**: Checks if formula references sensitive fields
3. **Cross-Object Detection**: Identifies formulas pulling data from related objects
4. **Pattern Matching**: Tests all field references against compliance heuristics

**Example**:
```javascript
// Formula: IF(Account.Type = "Customer", Account.TaxID__c, "N/A")

// Detected:
// - Cross-object reference: Account (from Opportunity)
// - Sensitive field: TaxID__c (matches PCI/tax patterns)
// - Risk score: +0.2 (sensitive field) + 0.1 (cross-object) = 0.3
```

---

## 📋 Org Registry Changes

### What Changed
The org discovery process now dynamically retrieves org metadata from Salesforce instead of using hardcoded defaults.

### Data Structure (Redis Key: `org_registry:inbound:{orgId}`)

**Before**:
```json
{
  "orgId": "00Dcf000002TDjzEAG",
  "name": "CSCSW",
  "type": "FULL",
  "customerName": "CSCSW"
}
```

**After**:
```json
{
  "orgId": "00Dcf000002TDjzEAG",
  "name": "CSC ServiceWorks, Inc.",
  "type": "Unlimited Edition",
  "customerName": "CSC ServiceWorks, Inc.",
  "instanceUrl": "https://cscserviceworks.my.salesforce.com",
  "organizationType": "Unlimited Edition",
  "defaultLocale": "en_US",
  "timeZone": "America/New_York"
}
```

### How It Works
1. ServientOrchestrator queries Salesforce Organization object on startup
2. Calls `SalesforceService.getOrganizationInfo(orgId)`
3. Stores complete org metadata in registry
4. UI displays actual org name and type

---

## 🔄 Metadata Ingestion Updates

### No Breaking Changes
The metadata ingestion pipeline remains unchanged. All improvements are backward compatible.

### Field Permission Analysis Enhanced
- **Location**: `src/services/ComplianceFieldAnalysisService.js` lines 644-760
- **Fix**: Now correctly queries ArangoDB for field permissions
- **Cache Key**: `sf:field_permissions:{orgId}`
- **Collection**: `org_{orgId}_field_permissions`

**What Was Fixed**:
```javascript
// BEFORE (BROKEN):
const db = this.store?.database;  // ❌ undefined
const cache = this.store?.cache;  // ❌ undefined

// AFTER (FIXED):
const db = this.arango?.db;       // ✅ Correct reference
const cache = this.cache;         // ✅ Correct reference
```

---

## 🚀 How to Run in PROD

### Step 1: Pull New Container

```bash
# SSH to GCP VM
gcloud compute ssh ubuntu@mcp-servops-vm1 --zone us-central1-a

# Pull new version
docker pull jsmcdani/servient-platform:v2.3.1
docker pull jsmcdani/servient-platform:latest
```

### Step 2: Update docker-compose.yml

```yaml
services:
  mcp-app:
    image: jsmcdani/servient-platform:v2.3.1  # or :latest
    # ... rest of config unchanged
```

### Step 3: Restart Containers

```bash
cd /opt/mcp
docker-compose down
docker-compose up -d
```

### Step 4: Verify Deployment

```bash
# Check container health
docker ps
docker logs mcp-app-1 --tail 50

# Test health endpoint
curl http://localhost:3001/health

# Verify org context shows REAL org name (not "CSCSW")
curl http://localhost:3001/api/org/context
```

**Expected Response**:
```json
{
  "success": true,
  "data": {
    "orgId": "00Dcf000002TDjzEAG",
    "orgDetails": {
      "name": "CSC ServiceWorks, Inc.",  // ✅ Real name from Salesforce
      "type": "Unlimited Edition",        // ✅ Real type from Salesforce
      "isActive": true
    }
  }
}
```

---

## 🔍 Testing Compliance Enhancements

### Run Permission Security Audit

```bash
# From GCP VM or via API
curl -X POST http://localhost:3001/api/permission-analysis/security-audit \
  -H "Content-Type: application/json" \
  -d '{"orgId": "00Dcf000002TDjzEAG"}'
```

**What to Verify**:
- **Finding Count**: Should see ~1,400+ findings (up from ~800)
- **New Categories**: Check for `digital_identifiers`, `auth_security`, `consent_privacy`, `gdpr_special_category`, `unstructured_data`
- **Exposure Scores**: Should see variety (not all 35/100)
- **Score Distribution**:
  - 0-20: Low sensitivity fields
  - 20-40: Medium sensitivity with limited access
  - 40-60: Medium sensitivity with broad access
  - 60-80: High sensitivity fields
  - 80-100: Critical exposure (high sensitivity + very broad access)

### Verify Formula Analysis

```bash
# Check compliance findings for formula fields
curl http://localhost:3001/api/permission-analysis/security-audit?orgId=00Dcf000002TDjzEAG \
  | jq '.findings[] | select(.signals.formula_propagation > 0)'
```

**Should see**:
- Formulas with `sensitiveFieldCount` > 0
- Formulas with `crossObjectCount` > 0
- Risk scores reflecting propagation (0.0 - 1.5 range)

---

## ⚠️ Known Issues / Limitations

### 1. Org Registry Re-initialization
**Issue**: If container restarts, org registry gets re-discovered from Salesforce
**Impact**: None - this is expected behavior
**Action**: No action needed - automatic

### 2. Redis Password Configuration
**Issue**: Some environments use Redis with password, some without
**Current**: `.env` has `REDIS_PASSWORD=servient123`
**Action**: Verify REDIS_PASSWORD matches your PROD setup

### 3. Exposure Scoring First Run
**Issue**: First run needs field permissions in ArangoDB
**Dependency**: Requires Step 14 (Phase 2) ingestion to complete
**Action**: If scores show 0, run permission ingestion:

```bash
# Trigger permission ingestion
curl -X POST http://localhost:3001/api/metadata/ingest \
  -H "Content-Type: application/json" \
  -d '{"orgId": "00Dcf000002TDjzEAG", "runPhase2": true}'
```

---

## 📊 Success Metrics

### Org Discovery
- ✅ Org name shows actual Salesforce org name (not "CSCSW")
- ✅ Org type shows actual edition (Unlimited, Enterprise, Developer, etc.)
- ✅ No hardcoded values in `/api/org/context` response

### Compliance Analysis
- ✅ ~1,400+ findings (up from ~800)
- ✅ Exposure scores distributed across 0-100 range
- ✅ Formula fields show propagation risk
- ✅ 5 new pattern categories detected

### Performance
- ✅ Container startup < 30 seconds
- ✅ Health check passes
- ✅ 21 services initialized
- ✅ 42 MCP handlers registered

---

## 🆘 Troubleshooting

### Container Won't Start

**Check logs**:
```bash
docker logs mcp-app-1 --tail 100
```

**Common Issues**:
1. **Redis NOAUTH error**: Set REDIS_PASSWORD environment variable
2. **ArangoDB connection failed**: Verify ARANGO_URL and ARANGO_PASSWORD
3. **Missing SALESFORCE_OAUTH_CREDENTIALS**: Required for org discovery

### Org Name Still Wrong

**Verify SalesforceService has credentials**:
```bash
docker exec mcp-app-1 curl -s http://localhost:3001/api/org/context | jq '.data.orgDetails'
```

**If still shows null**:
1. Check SALESFORCE_OAUTH_CREDENTIALS is set
2. Verify API_SECRET for decryption
3. Check logs for "Could not get org info from SalesforceService"

### Exposure Scores Still 0

**Check field permissions exist**:
```bash
# From inside container
docker exec mcp-app-1 node -e "
const { Database } = require('arangojs');
const db = new Database({ url: 'http://database:8529' });
db.useBasicAuth('root', 'servient123');
db.useDatabase('servient');

(async () => {
  const cursor = await db.query('FOR fp IN org_00Dcf000002TDjzEAG_field_permissions LIMIT 5 RETURN fp');
  console.log(await cursor.all());
})();
"
```

**If empty**: Run Step 14 ingestion (see Known Issues #3 above)

---

## 📝 File Changes Summary

### Modified Files
1. `src/core/ServientOrchestrator.js`
   - Lines 3304-3328: Org discovery using SalesforceService.getOrganizationInfo()
   - Lines 988-997: Fixed ComplianceFieldAnalysisService initialization

2. `src/services/ComplianceFieldAnalysisService.js`
   - Lines 111-213: Phase 1 pattern categories
   - Lines 491-559: Enhanced formula analysis
   - Lines 644-760: Fixed field permission retrieval
   - Lines 764-879: Research-based exposure scoring

3. `src/api/routes.js`
   - Lines 4915-4936: Fixed /api/org/context to return orgDetails

### New Files
- `COMPLIANCE_HEURISTICS_GAPS.md` - Gap analysis
- `COMPLIANCE_PHASE1_SUMMARY.md` - Implementation results
- `COMPLIANCE_EXPOSURE_SCORING_METHODOLOGY.md` - Research documentation
- `PROD_DEPLOYMENT_HANDOFF_v2.3.1.md` - This file

---

## 🎯 Next Steps for PROD Claude

1. **Deploy Container**: Follow "How to Run in PROD" steps above
2. **Verify Org Discovery**: Check that org name is correct (not "CSCSW")
3. **Test Compliance**: Run security audit and verify ~1,400+ findings
4. **Monitor Logs**: Watch for any errors during first run
5. **Report Back**: Document any issues in container deployment status

---

**Questions?** Check the research documents:
- `COMPLIANCE_EXPOSURE_SCORING_METHODOLOGY.md` for scoring details
- `COMPLIANCE_HEURISTICS_GAPS.md` for pattern definitions
- `CAPABILITY_GRAPH_INTEGRATION_PLAN.md` for ArangoDB graph structure

**Good luck with deployment! 🚀**
