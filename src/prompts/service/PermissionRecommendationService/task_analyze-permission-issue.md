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
              "createPermissionSet",
              "createPermissionSetGroup",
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

[EXTRACTION-RULES]

**Step 1: Extract Core Data**
```javascript
category = input.category
component = input.component
severity = input.severity
metrics = input.metrics || {}
```

**Step 2: Determine Issue Type**
```javascript
if (category === "profile-drift") {
  profileId = metrics.profileId
  driftRate = metrics.driftRate
  affectedUserCount = metrics.userCount || 0
}
else if (category === "toxic-permissions") {
  userId = metrics.userId
  toxicPerms = metrics.toxicPermissions || []
}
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
