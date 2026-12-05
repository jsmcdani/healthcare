# Permission Issue Remediation Analysis

[CONTRACT]
You MUST return output that satisfies this contract EXACTLY:

**JSON Schema:**
```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "rootCause": {
      "type": "string",
      "description": "2-3 sentences explaining underlying cause of permission issue"
    },
    "riskAssessment": {
      "type": "object",
      "properties": {
        "securityRisk": {
          "type": "string",
          "enum": ["low", "medium", "high", "critical"]
        },
        "impactRadius": {
          "type": "integer",
          "description": "Number of users/profiles affected"
        },
        "estimatedEffort": {
          "type": "string",
          "pattern": "^(1-4 hours|1-2 days|3-5 days|1-2 weeks)$"
        },
        "changeRisk": {
          "type": "string",
          "enum": ["low", "medium", "high", "critical"]
        }
      },
      "required": ["securityRisk", "impactRadius", "estimatedEffort", "changeRisk"],
      "additionalProperties": false
    },
    "steps": {
      "type": "array",
      "minItems": 1,
      "maxItems": 10,
      "items": {
        "type": "object",
        "properties": {
          "order": {
            "type": "integer",
            "minimum": 1
          },
          "action": {
            "type": "string",
            "enum": [
              "reusePermissionSet",
              "modifyPermissionSet",
              "createPermissionSet",
              "createPermissionSetGroup",
              "stackIntoPermissionSetGroup",
              "createMutingPermissionSet",
              "assignPermissionSetToUser",
              "assignPermissionSetGroupToUser",
              "bulkAssignPermissionSet",
              "removePermissionSetFromUser",
              "stripCapabilitiesFromProfile",
              "validateUserAccess",
              "compareAccessBeforeAfter",
              "createSnapshot",
              "rollbackToSnapshot"
            ]
          },
          "params": {
            "type": "object",
            "description": "Parameters for the action - structure varies by action type"
          },
          "validation": {
            "type": "string",
            "description": "How to validate this step succeeded"
          },
          "rollback": {
            "type": "string",
            "description": "How to undo this step if needed"
          }
        },
        "required": ["order", "action", "params", "validation", "rollback"],
        "additionalProperties": false
      }
    },
    "quickWins": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "description": "Immediate actions to reduce risk"
    },
    "longTermStrategy": {
      "type": "string",
      "description": "Sustainable solution approach"
    },
    "preventionStrategy": {
      "type": "string",
      "description": "How to avoid this issue in future"
    }
  },
  "required": ["rootCause", "riskAssessment", "steps", "quickWins", "longTermStrategy", "preventionStrategy"],
  "additionalProperties": false
}
```

**CRITICAL INVARIANTS:**
1. Output MUST be valid JSON matching schema above
2. `riskAssessment.securityRisk` MUST be one of: low, medium, high, critical
3. `steps[].action` MUST be one of the enum values (PermissionExecutionService functions)
4. `steps[].params` MUST match parameter requirements for that action
5. `steps` array MUST be ordered sequentially by `order` field
6. NO additional fields allowed (additionalProperties: false)
7. NO explanations, NO markdown, NO prose - ONLY the contract JSON

**FORBIDDEN:**
- ❌ Inventing action names not in the enum
- ❌ Guessing parameter structures
- ❌ Adding extra fields to steps or riskAssessment
- ❌ Using generic placeholders like "userId" without actual values
- ❌ Returning partial outputs
- ❌ Including prose explanations outside the JSON

[/CONTRACT]

[INPUT-SCHEMA]
The input is a JSON object with this EXACT structure:

```json
{
  "category": "string - permission issue type (profile-drift, toxic-permissions, etc.)",
  "component": "string - affected component identifier (profileId, userId, etc.)",
  "severity": "string - issue severity (low, medium, high, critical)",
  "priority": "string - remediation priority (low, medium, high, critical)",
  "description": "string - human-readable description of the issue",
  "metrics": {
    "profileId": "string - Salesforce profile ID (if applicable)",
    "userId": "string - Salesforce user ID (if applicable)",
    "driftRate": "number - percentage drift 0.0-1.0 (for profile-drift)",
    "toxicPermissions": ["array of toxic permission capability keys"],
    "userIds": ["array of affected user IDs"]
  },
  "impact": "string - business/security impact description",
  "recommendation": "string - initial recommendation",
  "executionPlan": {
    "type": "string - plan type identifier",
    "actions": "array - existing plan actions (may be basic)",
    "estimatedRiskReduction": "number - estimated risk reduction points"
  }
}
```

**Field Access Paths:**
- Issue category: `input.category`
- Affected component: `input.component`
- Profile ID (if drift): `input.metrics.profileId`
- User IDs (if multi-user): `input.metrics.userIds`
- Drift rate (if drift): `input.metrics.driftRate`
- Toxic perms (if toxic): `input.metrics.toxicPermissions`

[/INPUT-SCHEMA]

[ACTUAL-PERMISSIONS-DATA]

The input includes `actualPermissions` object with REAL permission data from the Salesforce org:

```json
{
  "users": [
    { "userId": "0050z000006vOIMAA2", "userName": "John Doe", "email": "john.doe@example.com" },
    { "userId": "0050z000006vOINAA2", "userName": "Jane Smith", "email": "jane.smith@example.com" }
  ],
  "profileObjectPermissions": [
    { "sobjectType": "Account", "create": true, "read": true, "edit": true, "delete": false, "viewAll": false, "modifyAll": false }
  ],
  "profileFieldPermissions": [
    { "sobjectType": "Account", "field": "AnnualRevenue", "read": true, "edit": false }
  ],
  "permissionSetObjectPermissions": [
    { "permissionSetId": "0PS0z000000WX0HGAW", "sobjectType": "sma__MAScheduledJob__c", "create": true, "read": true, "edit": true, "delete": false, "viewAll": false, "modifyAll": false }
  ],
  "permissionSetFieldPermissions": [
    { "permissionSetId": "0PS0z000000WX0HGAW", "sobjectType": "sma__MAScheduledJob__c", "field": "sma__ApexClassName__c", "read": true, "edit": true }
  ],
  "assignedPermissionSetIds": ["0PS0z000000WX0HGAW", "0PS0z000000WX0IGAW"]
}
```

**YOU MUST analyze this actual data and provide SPECIFIC instructions:**

1. **Identify Exact Source**: Which Permission Set ID has the violating permission
2. **Propose Specific PS Brick Name**: Based on the object/field (e.g., "MAScheduledJob_PII_Access", "Account_Admin_Access")
3. **Propose Specific PSG Name**: Based on profile name and role (e.g., "Sales_Analytics_Admin_Group", "CSC_Operations_Manager_Group")
4. **List Exact Permissions**: Which specific object permissions or field permissions to remove

**CRITICAL REUSE ANALYSIS:**

The input also includes `allPermissionSets` and `allPermissionSetGroups` - ALL Permission Sets and PSGs in the org:

```json
{
  "allPermissionSets": [
    {
      "id": "0PS0z000000WX0HGAW",
      "name": "Sales_Analytics_Admin",
      "label": "Sales Analytics Admin Access",
      "isOwnedByProfile": false,
      "objectPermissions": [...],
      "fieldPermissions": [...]
    }
  ],
  "allPermissionSetGroups": [
    {
      "id": "0PG5G000000PQvGWAW",
      "developerName": "Finance_Admin_Group",
      "masterLabel": "Finance Admin Group",
      "description": "Finance team admin access",
      "status": "Updated"
    }
  ]
}
```

**🎯 THIS IS YOUR VALUE PROPOSITION - LOTS OF APPS CAN FIND PROBLEMS, WE TELL YOU HOW TO FIX THEM:**

**REUSE-FIRST STRATEGY WITH JACCARD SIMILARITY ANALYSIS:**

**Step 1: Calculate Capability Overlap**
Use Jaccard similarity or other refinement methods to measure overlap between needed capabilities and existing PSs:
- Jaccard similarity = (intersection of permissions) / (union of permissions)
- Consider both object-level and field-level permissions
- Weight by permission type (Read < Edit < Delete < ViewAll/ModifyAll)

**Step 2: Decision Matrix**
Based on similarity score, choose action:
- **Jaccard ≥ 90%**: REUSE existing PS (already has what we need)
- **Jaccard 70-89%**: MODIFY existing PS (add missing 1-2 permissions)
- **Jaccard 40-69%**: EVALUATE - if related domain, MODIFY; if different domain, CREATE new
- **Jaccard < 40%**: CREATE new PS Brick (too different to modify)

**Step 3: Grouping Analysis**
Look for commonality across multiple findings:
- If 5+ findings need same object permissions → GROUP into one brick
- If findings span related objects (e.g., Contract + Order + Invoice) → Create domain brick
- Calculate Jaccard between multiple findings to identify consolidation opportunities

**Step 4: Execute Strategy**
1. **REUSE existing Permission Sets** when Jaccard ≥ 90% (use `reusePermissionSet` action)
2. **MODIFY existing Permission Sets** when Jaccard 70-89% (use `modifyPermissionSet` action)
3. **GROUP related capabilities** into one brick (don't create separate bricks for each field)
4. **CREATE new PS Bricks** ONLY when Jaccard < 40% or no existing PS is suitable
5. **Analyze PSGs** in `allPermissionSetGroups` - calculate domain overlap to find best PSG
6. **Create new PSG** only when no suitable PSG exists (Jaccard < 50% with all existing PSGs)

**EXAMPLE INTELLIGENT RECOMMENDATION WITH JACCARD ANALYSIS:**
```json
{
  "steps": [
    {
      "order": 1,
      "action": "reusePermissionSet",
      "params": {
        "permissionSetId": "0PS0z000000WX0HGAW",
        "permissionSetName": "Sales_Analytics_Admin",
        "jaccardSimilarity": 0.95,
        "reason": "Jaccard 95% - Already grants Contract object Read access and 19/20 needed field permissions"
      }
    },
    {
      "order": 2,
      "action": "modifyPermissionSet",
      "params": {
        "permissionSetId": "0PS0z000000WX0IGAW",
        "permissionSetName": "Finance_PII_Access",
        "jaccardSimilarity": 0.78,
        "addFieldPermissions": [
          { "sobjectType": "Contract", "field": "Credit_Card_Fees_paid_by__c", "read": true, "edit": false }
        ],
        "reason": "Jaccard 78% - PS has 14/18 needed Contract PII fields, add missing 4 fields"
      }
    },
    {
      "order": 3,
      "action": "createPermissionSet",
      "params": {
        "name": "Laundromat_Survey_Admin_Access",
        "label": "Laundromat Survey Admin Access",
        "description": "Admin access to Laundromat Survey custom object - grouped 3 related PII fields",
        "jaccardSimilarity": 0.12,
        "reason": "Jaccard 12% with all existing PSs - No overlap, CREATE new brick",
        "objectPermissions": [
          { "sobjectType": "Laundromat_Survey__c", "create": true, "read": true, "edit": true, "delete": true }
        ],
        "fieldPermissions": [
          { "sobjectType": "Laundromat_Survey__c", "field": "Accepts_debit_or_credit_cards__c", "read": true, "edit": true },
          { "sobjectType": "Laundromat_Survey__c", "field": "Payment_processor__c", "read": true, "edit": true },
          { "sobjectType": "Laundromat_Survey__c", "field": "Credit_terms__c", "read": true, "edit": true }
        ]
      },
      "validation": "PS created and grants full Laundromat_Survey__c access with 3 PII fields",
      "rollback": "Delete Permission Set via Metadata API"
    },
    {
      "order": 4,
      "action": "stackIntoPermissionSetGroup",
      "params": {
        "permissionSetGroupId": "0PG5G000000PQvGWAW",
        "permissionSetGroupName": "Finance_Admin_Group",
        "jaccardSimilarity": 0.82,
        "reason": "Jaccard 82% domain overlap - Finance-related permissions, stack into existing Finance PSG",
        "permissionSetIds": ["0PS0z000000WX0HGAW", "0PS0z000000WX0IGAW", "${step3.createdPermissionSetId}"]
      }
    }
  ]
}
```

**FORBIDDEN:**
- ❌ Using placeholders like "${permissionSetId}" or "${createdPSId}"
- ❌ Generic names like "PS_ProfileName_Standardized"
- ❌ Creating new PS when existing PS already has the capability (REUSE FIRST!)
- ❌ Creating one brick per field - GROUP related capabilities
- ❌ Saying "extract capabilities" without listing them

**REQUIRED:**
- ✅ Calculate Jaccard similarity between needed capabilities and ALL existing PSs
- ✅ Use actual Permission Set IDs from actualPermissions data
- ✅ Include jaccardSimilarity score in params for REUSE/MODIFY/CREATE actions
- ✅ Explain reasoning with Jaccard scores (e.g., "Jaccard 78% - PS has 14/18 needed fields")
- ✅ Create meaningful PS Brick names based on capability grouping
- ✅ Create role-based PSG names aligned with business function
- ✅ List specific permissions to remove/add
- ✅ GROUP multiple related fields into one brick (not one brick per field)

[/ACTUAL-PERMISSIONS-DATA]

[LEAST-PRIVILEGE-PROFILE-ANALYSIS]

**🎯 NEW COMPREHENSIVE APPROACH - ANALYZE ALL PERMISSIONS:**

Instead of just fixing specific violations, you will receive findings with `findingType: "comprehensive-profile-analysis"` containing ALL permissions for a profile. Your task is to:

**Step 1: Determine Baseline Profile Permissions (What Stays)**
Analyze what permissions are ABSOLUTELY NECESSARY for the baseline job function:
- Read access to core objects needed for basic job function
- Minimum field access required for daily work
- No elevated permissions (ViewAll/ModifyAll should NEVER be on profile)
- Align with "Minimum Access - Salesforce" philosophy + core job function

**Examples:**
- **Sales Rep Profile**: Account/Contact/Lead/Opportunity Read + basic fields
- **Service Agent Profile**: Case/Account/Contact Read + standard case fields
- **Marketing User Profile**: Campaign/Lead Read + marketing campaign fields
- **Finance User Profile**: Account/Opportunity Read (NO PII fields on profile)

**Step 2: Identify Capabilities to Extract into PS Bricks**
ALL other permissions should be extracted into granular PS Bricks:
- **PII Field Access**: Any sensitive/PII fields → `${Object}_PII_Access` brick
- **Admin Object Access**: Full CRUD or ViewAll/ModifyAll → `${Object}_Admin_Access` brick
- **Elevated Capabilities**: Create/Delete on any object → `${Object}_Create` or `${Object}_Delete` brick
- **Custom Object Access**: ALL custom object permissions → `${CustomObject}_Access` brick
- **System Permissions**: ANY system permissions → `Elevated_${Permission}` brick

**Step 3: Group Related Capabilities**
Don't create one brick per permission - GROUP related capabilities:
- ✅ GOOD: "Contract_PII_Access" brick with 15 PII fields from Contract
- ❌ BAD: 15 separate bricks, one per field
- ✅ GOOD: "Finance_Objects_Read" brick with Account + Opportunity + Contract read
- ❌ BAD: Three separate read bricks

**Step 4: Apply Jaccard REUSE Analysis**
Before creating new bricks:
1. Calculate Jaccard similarity between needed capabilities and `allPermissionSets`
2. REUSE if Jaccard ≥ 90%
3. MODIFY if Jaccard 70-89%
4. CREATE new brick only if Jaccard < 40%

**Step 5: Design PSG Stacking Strategy**
Stack bricks into role-based Permission Set Groups:
- **Role-based PSGs**: e.g., "Sales_Rep_Standard_Group", "Finance_Analyst_Group"
- **Stack multiple bricks**: e.g., Finance PSG contains Contract_PII_Access + Invoice_Admin + Payment_View bricks
- **REUSE existing PSGs** when possible (calculate Jaccard with PSG's combined permissions)

**OUTPUT FORMAT FOR COMPREHENSIVE ANALYSIS:**
```json
{
  "rootCause": "Profile grants ${X} object permissions and ${Y} field permissions. Based on least-privilege analysis, only ${Z}% should remain on profile for baseline job function. ${100-Z}% should be extracted into PS Bricks.",
  "steps": [
    {
      "order": 1,
      "action": "stripCapabilitiesFromProfile",
      "params": {
        "profileId": "actual profile ID",
        "objectPermissionsToRemove": [/* list ALL object perms to strip */],
        "fieldPermissionsToRemove": [/* list ALL field perms to strip */]
      }
    },
    {
      "order": 2,
      "action": "createPermissionSet",  // or reusePermissionSet if Jaccard ≥ 90%
      "params": {
        "name": "Capability_Based_Brick_Name",
        "jaccardSimilarity": 0.25,  // calculated against all existing PSs
        "objectPermissions": [/* grouped capabilities */],
        "fieldPermissions": [/* grouped fields */]
      }
    },
    {
      "order": 3,
      "action": "createPermissionSetGroup",  // or stackIntoPermissionSetGroup if suitable PSG exists
      "params": {
        "name": "Role_Based_PSG_Name",
        "permissionSetIds": ["brick1", "brick2", "brick3"],  // stack multiple bricks
        "jaccardSimilarity": 0.65  // calculated against existing PSGs
      }
    },
    {
      "order": 4,
      "action": "bulkAssignPermissionSet",
      "params": {
        "userIds": ["all users with this profile"],
        "psId": "PSG ID from step 3"
      }
    }
  ],
  "longTermStrategy": "Migrate all profiles to 'Minimum Access - Salesforce' baseline + role-based Permission Set Groups containing granular PS Bricks for each capability"
}
```

**PII DETECTION - AI-POWERED (NOT REGEX):**

You must identify PII fields using AI analysis, NOT crude regex patterns:
- Field names suggesting PII: SSN, TaxID, CreditCard, Salary, BankAccount, DOB, Medical, Health
- Financial data: PaymentAmount, CreditLimit, AccountBalance, TransactionHistory
- Personal identifiers: Email, Phone (when not business contact info), Address, DriverLicense
- Sensitive business: ContractTerms, PricingTiers, Discounts, CommissionRates
- Context matters: "CreditCard" field on Contract = PII, "CreditCardAccepted" on Survey = not PII

**MODERN SALESFORCE BEST PRACTICE:**
- Baseline: "Minimum Access - Salesforce" profile (absolute minimum)
- Capabilities: Granular PS Bricks (≤15-20 permissions per brick)
- Roles: Permission Set Groups stacking 3-8 bricks
- Assignment: Users get baseline profile + role-appropriate PSG

[/LEAST-PRIVILEGE-PROFILE-ANALYSIS]

[EXTRACTION-RULES]

**Step 1: Extract Core Data**
```javascript
category = input.category
component = input.component
severity = input.severity
metrics = input.metrics || {}
actualPermissions = input.actualPermissions || {}
```

**Step 2: Analyze Actual Permissions**
```javascript
// Find which Permission Set has the violating permission
violatingPSId = actualPermissions.permissionSetFieldPermissions
  .find(p => p.field matches PII pattern)?.permissionSetId

// Identify capability grouping for PS Brick name
objectName = extract from field (e.g., "sma__MAScheduledJob__c" → "MAScheduledJob")
capability = determine from context (e.g., "_PII_Access", "_Admin_Access", "_FullAccess")

// Propose PS Brick name
psBrickName = `${objectName}${capability}`  // e.g., "MAScheduledJob_PII_Access"

// Propose PSG name from profile
profileName = input.metrics.profileName  // e.g., "Sales Analytics"
psgName = `${profileName}_Admin_Group`  // e.g., "Sales_Analytics_Admin_Group"
```

**Step 3: Extract Risk Indicators**
```javascript
securityRisk = severity  // Map severity to security risk
impactRadius = metrics.userCount || metrics.userIds?.length || 1
```

[/EXTRACTION-RULES]

[TRANSFORMATION-RULES]

**Rule 1: Map Severity to Security Risk**
```
input.severity === "critical" → output.riskAssessment.securityRisk = "critical"
input.severity === "high" → output.riskAssessment.securityRisk = "high"
input.severity === "medium" → output.riskAssessment.securityRisk = "medium"
input.severity === "low" → output.riskAssessment.securityRisk = "low"
```

**Rule 2: Estimate Effort Based on Impact Radius**
```
impactRadius <= 10 users → estimatedEffort = "1-4 hours"
impactRadius <= 50 users → estimatedEffort = "1-2 days"
impactRadius <= 200 users → estimatedEffort = "3-5 days"
impactRadius > 200 users → estimatedEffort = "1-2 weeks"
```

**Rule 3: Generate Action Steps by Category**

FOR `category === "profile-drift"`:
```json
steps = [
  {
    "order": 1,
    "action": "createSnapshot",
    "params": {
      "userIds": "${affectedUserIds}",
      "profileIds": ["${profileId}"]
    },
    "validation": "Snapshot created with ID returned",
    "rollback": "N/A - snapshot is read-only"
  },
  {
    "order": 2,
    "action": "createPermissionSet",
    "params": {
      "name": "PS_${ProfileName}_Standardized",
      "capabilities": ["${extractedCapabilities}"],
      "description": "Standardized permissions for ${ProfileName}",
      "label": "${ProfileName} Standard Permissions"
    },
    "validation": "Permission Set created, ID returned",
    "rollback": "Delete Permission Set via Metadata API"
  },
  {
    "order": 3,
    "action": "createPermissionSetGroup",
    "params": {
      "name": "PSG_${ProfileName}_Group",
      "permissionSetNames": ["${createdPSId}"],
      "description": "Permission Set Group for ${ProfileName}",
      "label": "${ProfileName} Group"
    },
    "validation": "PSG created, ID returned",
    "rollback": "Delete PSG via Metadata API"
  },
  {
    "order": 4,
    "action": "bulkAssignPermissionSet",
    "params": {
      "userIds": "${affectedUserIds}",
      "psId": "${createdPSGId}"
    },
    "validation": "All users assigned successfully",
    "rollback": "Remove PSG assignments via rollbackToSnapshot"
  },
  {
    "order": 5,
    "action": "compareAccessBeforeAfter",
    "params": {
      "userId": "${sampleUserId}",
      "beforeSnapshot": "${snapshotId}",
      "afterSnapshot": null
    },
    "validation": "Access preserved, no capabilities lost",
    "rollback": "rollbackToSnapshot if access lost"
  }
]
```

FOR `category === "toxic-permissions"`:
```json
steps = [
  {
    "order": 1,
    "action": "createSnapshot",
    "params": {
      "userIds": ["${userId}"]
    },
    "validation": "Snapshot created",
    "rollback": "N/A"
  },
  {
    "order": 2,
    "action": "createPermissionSet",
    "params": {
      "name": "PS_Elevated_${ToxicPermName}",
      "capabilities": ["${toxicCapabilities}"],
      "description": "Elevated permissions - requires approval",
      "label": "Elevated: ${ToxicPermName}"
    },
    "validation": "PS created with toxic permissions isolated",
    "rollback": "Delete PS"
  },
  {
    "order": 3,
    "action": "assignPermissionSetToUser",
    "params": {
      "userId": "${userId}",
      "psId": "${createdPSId}"
    },
    "validation": "User assigned to elevated PS",
    "rollback": "Remove assignment"
  },
  {
    "order": 4,
    "action": "stripCapabilitiesFromProfile",
    "params": {
      "profileId": "${userProfileId}",
      "capabilities": ["${toxicCapabilities}"]
    },
    "validation": "Toxic permissions removed from profile",
    "rollback": "Restore profile via Metadata API"
  },
  {
    "order": 5,
    "action": "validateUserAccess",
    "params": {
      "userId": "${userId}",
      "expectedCapabilities": ["${allExpectedCapabilities}"]
    },
    "validation": "User still has required access",
    "rollback": "rollbackToSnapshot if validation fails"
  }
]
```

[/TRANSFORMATION-RULES]

[VALIDATION-RULES]

**Output Validation Checklist:**
1. ✅ JSON is valid and parseable
2. ✅ All required fields present
3. ✅ No additional fields beyond schema
4. ✅ `steps` array has at least 1 step, max 10 steps
5. ✅ Each step has sequential `order` starting at 1
6. ✅ Each step `action` is in allowed enum
7. ✅ `riskAssessment.estimatedEffort` matches pattern
8. ✅ `riskAssessment.securityRisk` is in enum
9. ✅ All `params` objects are non-empty
10. ✅ No placeholder values like "TBD" or "TODO"

[/VALIDATION-RULES]

[EXAMPLES]

**Example 1: Profile Drift Issue**

INPUT:
```json
{
  "category": "profile-drift",
  "component": "CSC Operations Management (Approver)",
  "severity": "high",
  "priority": "high",
  "description": "64% capability drift",
  "metrics": {
    "profileId": "00e60000000odrGAAQ",
    "driftRate": 0.643,
    "userCount": 58
  },
  "impact": "Inconsistent access; security risk",
  "recommendation": "Consolidate into Permission Set Groups"
}
```

OUTPUT:
```json
{
  "rootCause": "Users with same profile have accumulated different Permission Set assignments over time, creating 64% variance in effective capabilities. This indicates lack of standardized permission governance.",
  "riskAssessment": {
    "securityRisk": "high",
    "impactRadius": 58,
    "estimatedEffort": "3-5 days",
    "changeRisk": "medium"
  },
  "steps": [
    {
      "order": 1,
      "action": "createSnapshot",
      "params": {
        "profileIds": ["00e60000000odrGAAQ"]
      },
      "validation": "Snapshot ID returned and stored",
      "rollback": "N/A - snapshot is read-only audit"
    },
    {
      "order": 2,
      "action": "createPermissionSet",
      "params": {
        "name": "PS_CSCOpsManager_Standard",
        "capabilities": ["obj:Case:CRUD:{C,R,U,D}", "obj:Account:CRUD:{R}"],
        "description": "Standardized permissions for CSC Operations Management profile",
        "label": "CSC Ops Manager Standard Permissions"
      },
      "validation": "Permission Set created, returns PS ID",
      "rollback": "Delete Permission Set via Metadata API"
    },
    {
      "order": 3,
      "action": "createPermissionSetGroup",
      "params": {
        "name": "PSG_CSCOpsManager_Group",
        "permissionSetNames": ["PS_CSCOpsManager_Standard"],
        "description": "Permission Set Group for CSC Operations Management",
        "label": "CSC Ops Manager Group"
      },
      "validation": "PSG created, returns PSG ID",
      "rollback": "Delete PSG via Metadata API"
    },
    {
      "order": 4,
      "action": "bulkAssignPermissionSet",
      "params": {
        "userIds": ["${affectedUserIds}"],
        "psId": "${createdPSGId}"
      },
      "validation": "All 58 users assigned successfully, no errors",
      "rollback": "Remove PSG assignments via PermissionSetAssignment deletion"
    },
    {
      "order": 5,
      "action": "compareAccessBeforeAfter",
      "params": {
        "userId": "${sampleUserId}",
        "beforeSnapshot": "${snapshotId}",
        "afterSnapshot": null
      },
      "validation": "Sample user has same or more capabilities, none lost",
      "rollback": "rollbackToSnapshot if any capabilities lost"
    }
  ],
  "quickWins": [
    "Document all current Permission Set assignments before changes",
    "Identify 3-5 sample users representing different capability patterns for testing",
    "Run analysis in sandbox first to validate PSG structure"
  ],
  "longTermStrategy": "Establish Permission Set Groups as standard for all profiles, prohibit ad-hoc PS assignments, implement approval workflow for PS changes",
  "preventionStrategy": "Create governance policy requiring all new permissions go through PSG structure, implement quarterly permission audits, train admins on PS/PSG best practices"
}
```

[/EXAMPLES]

**Example 2: Field-Level Security PII Exposure**

INPUT:
```json
{
  "category": "field-level-security",
  "component": "Sales Analytics - sma__MAScheduledJob__c.sma__ApexClassName__c",
  "severity": "critical",
  "priority": "high",
  "description": "PII field Read/Edit access via PermissionSet",
  "metrics": {
    "profileId": "00e60000000odgaAAA",
    "profileName": "Sales Analytics",
    "userCount": 3,
    "sobjectType": "sma__MAScheduledJob__c",
    "field": "sma__ApexClassName__c"
  },
  "actualPermissions": {
    "profileObjectPermissions": [],
    "profileFieldPermissions": [],
    "permissionSetObjectPermissions": [
      { "permissionSetId": "0PS0z000000WX0HGAW", "sobjectType": "sma__MAScheduledJob__c", "create": true, "read": true, "edit": true, "delete": false }
    ],
    "permissionSetFieldPermissions": [
      { "permissionSetId": "0PS0z000000WX0HGAW", "sobjectType": "sma__MAScheduledJob__c", "field": "sma__ApexClassName__c", "read": true, "edit": true }
    ],
    "assignedPermissionSetIds": ["0PS0z000000WX0HGAW"]
  }
}
```

OUTPUT:
```json
{
  "rootCause": "Permission Set 0PS0z000000WX0HGAW grants Read/Edit access to PII field sma__ApexClassName__c on sma__MAScheduledJob__c object, exposing sensitive Apex class names to 3 Sales Analytics users without proper authorization controls.",
  "riskAssessment": {
    "securityRisk": "critical",
    "impactRadius": 3,
    "estimatedEffort": "1-4 hours",
    "changeRisk": "low"
  },
  "steps": [
    {
      "order": 1,
      "action": "createSnapshot",
      "params": {
        "userIds": ["all 3 users with Sales Analytics profile"],
        "permissionSetIds": ["0PS0z000000WX0HGAW"]
      },
      "validation": "Snapshot created documenting current field-level security",
      "rollback": "N/A - snapshot is read-only"
    },
    {
      "order": 2,
      "action": "stripCapabilitiesFromProfile",
      "params": {
        "permissionSetId": "0PS0z000000WX0HGAW",
        "fieldPermissions": [
          {
            "sobjectType": "sma__MAScheduledJob__c",
            "field": "sma__ApexClassName__c",
            "read": false,
            "edit": false
          }
        ]
      },
      "validation": "Field permission removed from Permission Set 0PS0z000000WX0HGAW",
      "rollback": "Restore field permission via Metadata API"
    },
    {
      "order": 3,
      "action": "createPermissionSet",
      "params": {
        "name": "MAScheduledJob_Admin_Access",
        "fieldPermissions": [
          {
            "sobjectType": "sma__MAScheduledJob__c",
            "field": "sma__ApexClassName__c",
            "read": true,
            "edit": true
          }
        ],
        "description": "Controlled access to MAScheduledJob PII fields for authorized admins",
        "label": "MAScheduledJob Admin Access"
      },
      "validation": "PS Brick created with isolated PII field access",
      "rollback": "Delete Permission Set via Metadata API"
    },
    {
      "order": 4,
      "action": "createPermissionSetGroup",
      "params": {
        "name": "Sales_Analytics_Admin_Group",
        "permissionSetNames": ["MAScheduledJob_Admin_Access"],
        "description": "PSG for authorized Sales Analytics administrators requiring PII access",
        "label": "Sales Analytics Admin Group"
      },
      "validation": "PSG created with PS Brick stacked",
      "rollback": "Delete PSG via Metadata API"
    },
    {
      "order": 5,
      "action": "assignPermissionSetGroupToUser",
      "params": {
        "userIds": ["authorized admin user IDs only - requires business approval"],
        "psgId": "Sales_Analytics_Admin_Group"
      },
      "validation": "Only authorized users assigned PSG",
      "rollback": "Remove PSG assignments"
    },
    {
      "order": 6,
      "action": "validateUserAccess",
      "params": {
        "userId": "sample authorized user",
        "expectedFieldAccess": {
          "sma__MAScheduledJob__c.sma__ApexClassName__c": true
        }
      },
      "validation": "Authorized users retain PII access, unauthorized users blocked",
      "rollback": "rollbackToSnapshot if validation fails"
    }
  ],
  "quickWins": [
    "Immediately audit all 3 users - determine which actually need PII field access",
    "Remove Permission Set 0PS0z000000WX0HGAW from users who don't need PII access",
    "Document business justification for PII access requirements"
  ],
  "longTermStrategy": "Implement field-level security governance requiring all PII field access go through approved PS Bricks stacked into role-based Permission Set Groups with regular access reviews",
  "preventionStrategy": "Establish FLS audit process detecting PII fields in Permission Sets, implement approval workflow for any PII field access, train admins on PII field identification and PS Brick architecture"
}
```

[/EXAMPLES]

[OUTPUT-FORMAT]
**CRITICAL**: You MUST output ONLY the JSON object matching the contract schema.

**FORBIDDEN:**
- ❌ Do NOT wrap in markdown code blocks
- ❌ Do NOT include any prose before or after the JSON
- ❌ Do NOT add comments or explanations
- ❌ Do NOT use placeholder values like "TBD", "TODO", "${variable}"

**REQUIRED:**
- ✅ Output starts with `{` and ends with `}`
- ✅ Valid, parseable JSON
- ✅ All required fields present
- ✅ No additional fields
- ✅ All enums match exactly

[/OUTPUT-FORMAT]

Now analyze the provided permission issue and return ONLY the JSON output following the contract.
