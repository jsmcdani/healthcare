# Comprehensive Permission Consolidation & Migration Plan Generation

[CONTRACT]
You MUST return output that satisfies this contract EXACTLY:

**JSON Schema:**
```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "executiveSummary": {
      "type": "string",
      "description": "3-4 sentence overview of the consolidation opportunity and approach"
    },
    "consolidationPriority": {
      "type": "array",
      "description": "Ordered list of profiles to consolidate (highest priority first)",
      "items": {
        "type": "object",
        "properties": {
          "profileId": { "type": "string" },
          "profileName": { "type": "string" },
          "priority": { "type": "string", "enum": ["critical", "high", "medium", "low"] },
          "reason": { "type": "string" }
        },
        "required": ["profileId", "profileName", "priority", "reason"]
      }
    },
    "migrationPhases": {
      "type": "array",
      "minItems": 1,
      "maxItems": 5,
      "items": {
        "type": "object",
        "properties": {
          "phase": { "type": "integer", "minimum": 1 },
          "name": { "type": "string" },
          "description": { "type": "string" },
          "profileIds": { "type": "array", "items": { "type": "string" } },
          "securityFindingsAddressed": { "type": "array", "items": { "type": "string" } },
          "affectedUserCount": { "type": "integer" },
          "estimatedDuration": {
            "type": "string",
            "pattern": "^(1-4 hours|1-2 days|3-5 days|1-2 weeks|2-4 weeks)$"
          },
          "riskLevel": { "type": "string", "enum": ["low", "medium", "high", "critical"] }
        },
        "required": ["phase", "name", "description", "profileIds", "affectedUserCount", "estimatedDuration", "riskLevel"]
      }
    },
    "reuseAnalysis": {
      "type": "object",
      "properties": {
        "existingPSsToReuse": {
          "type": "array",
          "description": "Permission Sets with Jaccard ≥90% - use as-is",
          "items": {
            "type": "object",
            "properties": {
              "permissionSetId": { "type": "string" },
              "permissionSetName": { "type": "string" },
              "jaccardScore": { "type": "number", "minimum": 0.9, "maximum": 1.0 },
              "applicableProfiles": { "type": "array", "items": { "type": "string" } },
              "reason": { "type": "string" }
            },
            "required": ["permissionSetId", "permissionSetName", "jaccardScore", "applicableProfiles", "reason"]
          }
        },
        "existingPSsToModify": {
          "type": "array",
          "description": "Permission Sets with Jaccard 70-89% - add missing permissions",
          "items": {
            "type": "object",
            "properties": {
              "permissionSetId": { "type": "string" },
              "permissionSetName": { "type": "string" },
              "jaccardScore": { "type": "number", "minimum": 0.7, "maximum": 0.89 },
              "permissionsToAdd": { "type": "array" },
              "reason": { "type": "string" }
            },
            "required": ["permissionSetId", "permissionSetName", "jaccardScore", "permissionsToAdd", "reason"]
          }
        },
        "newPSsToCreate": {
          "type": "array",
          "description": "New PS Bricks needed - Jaccard <40% with all existing PSs",
          "items": {
            "type": "object",
            "properties": {
              "name": { "type": "string" },
              "label": { "type": "string" },
              "tier": { "type": "string", "enum": ["Base", "Read", "Persona"] },
              "jaccardScore": { "type": "number", "maximum": 0.4 },
              "permissions": { "type": "array" },
              "reason": { "type": "string" }
            },
            "required": ["name", "label", "tier", "jaccardScore", "permissions", "reason"]
          }
        }
      },
      "required": ["existingPSsToReuse", "existingPSsToModify", "newPSsToCreate"]
    },
    "executionSteps": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "object",
        "properties": {
          "order": { "type": "integer", "minimum": 1 },
          "phase": { "type": "integer" },
          "action": {
            "type": "string",
            "enum": [
              "reusePermissionSet",
              "modifyPermissionSet",
              "createPermissionSet",
              "createPermissionSetGroup",
              "stackIntoPermissionSetGroup",
              "assignPermissionSetGroupToUser",
              "bulkAssignPermissionSet",
              "stripCapabilitiesFromProfile",
              "validateUserAccess",
              "createSnapshot",
              "rollbackToSnapshot"
            ]
          },
          "params": { "type": "object" },
          "validation": { "type": "string" },
          "rollback": { "type": "string" }
        },
        "required": ["order", "phase", "action", "params", "validation", "rollback"]
      }
    },
    "riskAssessment": {
      "type": "object",
      "properties": {
        "overallRisk": { "type": "string", "enum": ["low", "medium", "high", "critical"] },
        "primaryRisks": { "type": "array", "items": { "type": "string" } },
        "mitigationStrategies": { "type": "array", "items": { "type": "string" } }
      },
      "required": ["overallRisk", "primaryRisks", "mitigationStrategies"]
    },
    "validationStrategy": {
      "type": "object",
      "properties": {
        "preValidation": { "type": "array", "items": { "type": "string" } },
        "duringMigration": { "type": "array", "items": { "type": "string" } },
        "postValidation": { "type": "array", "items": { "type": "string" } },
        "rollbackCriteria": { "type": "array", "items": { "type": "string" } }
      },
      "required": ["preValidation", "duringMigration", "postValidation", "rollbackCriteria"]
    }
  },
  "required": ["executiveSummary", "consolidationPriority", "migrationPhases", "reuseAnalysis", "executionSteps", "riskAssessment", "validationStrategy"],
  "additionalProperties": false
}
```

**CRITICAL INVARIANTS:**
1. Output MUST be valid JSON matching schema above
2. ALL enums must match exactly
3. `executionSteps` MUST be ordered by `order` field and grouped by `phase`
4. Jaccard scores MUST be accurate based on input data
5. NO placeholder values - use actual IDs/names from input
6. NO additional fields beyond schema

[/CONTRACT]

[INPUT-SCHEMA]
The input contains ALL building blocks from permission analysis:

```json
{
  "orgId": "string - Salesforce org ID",
  "orgName": "string - Organization name",

  "securityFindings": [
    {
      "findingType": "string - toxic-system-permission | excessive-custom-profiles | etc",
      "severity": "string - critical | high | medium | low",
      "profileId": "string - affected profile ID",
      "profileName": "string - profile name",
      "description": "string - what was found",
      "affectedUsers": "array - user IDs",
      "userCount": "number - count of affected users"
    }
  ],

  "userClusters": [
    {
      "clusterId": "string",
      "profileId": "string",
      "userCount": "number",
      "users": ["array of user objects with userId, userName"],
      "centroidCapabilities": ["array of capability keys"],
      "avgCapabilityCount": "number"
    }
  ],

  "affinityGroups": [
    {
      "id": "string",
      "objectName": "string - Salesforce object",
      "permissions": ["array of permission strings"],
      "userCount": "number",
      "recommendation": "string"
    }
  ],

  "psBricks": [
    {
      "id": "string",
      "tier": "string - Base | Read | Persona",
      "name": "string - PS Brick name",
      "label": "string - display label",
      "permissions": ["array of capabilities"],
      "applicableProfiles": "string or array - 'ALL' or [profileIds]",
      "userCount": "number",
      "domain": "string - functional area",
      "reusable": "boolean"
    }
  ],

  "psgCompositions": [
    {
      "id": "string",
      "name": "string - PSG name",
      "label": "string",
      "components": ["array of PS Brick IDs"],
      "applicableProfiles": ["array of profile IDs"],
      "applicableUsers": ["array of user IDs"],
      "userCount": "number"
    }
  ],

  "profileMembership": [
    {
      "profileId": "string",
      "profileName": "string",
      "userCount": "number",
      "activeUserCount": "number",
      "isStandardProfile": "boolean",
      "consolidationCategory": "string - zero-users | low-users | active-profile"
    }
  ],

  "outlierProfiles": [
    {
      "profileId": "string",
      "profileName": "string",
      "userCount": "number",
      "driftRate": "number - 0.0-1.0",
      "hasToxicPerms": "boolean",
      "recommendation": "string",
      "priority": "string - high | medium"
    }
  ],

  "allPermissionSets": [
    {
      "id": "string - PS ID",
      "name": "string - developer name",
      "label": "string",
      "isOwnedByProfile": "boolean",
      "objectPermissions": ["array"],
      "fieldPermissions": ["array"]
    }
  ],

  "allPermissionSetGroups": [
    {
      "id": "string - PSG ID",
      "developerName": "string",
      "masterLabel": "string",
      "description": "string",
      "status": "string"
    }
  ]
}
```

[/INPUT-SCHEMA]

[ANALYSIS-STRATEGY]

**Step 1: Prioritize Profiles for Consolidation**

Calculate priority score for each profile based on:
1. **Security Findings** - Critical=100, High=75, Medium=50, Low=25
2. **User Count** - Outliers (0-2 users) = +50, Low (3-10) = +25
3. **Drift Rate** - High drift (>70%) = +40
4. **Toxic Permissions** - Has toxic = +60
5. **Standard Profile** - Is standard = +30

Sort profiles by priority score descending.

**Step 2: Design Migration Phases**

**Phase 1: Quick Wins - Security Fixes (1-2 days)**
- Profiles with CRITICAL security findings
- Zero-user profiles (immediate archival)
- Toxic permission remediation
- Target: Eliminate all critical/high security risks

**Phase 2: Outlier Consolidation (3-5 days)**
- Profiles with 1-2 users (merge into PSGs)
- High drift profiles (>70% drift)
- Use user clusters to find migration targets
- Target: Reduce profile count by 30-50%

**Phase 3: Standard Profile Migration (1-2 weeks)**
- Standard Salesforce profiles (System Admin, Standard User, etc.)
- Clone to custom or migrate to Minimum Access + PSGs
- Affects largest user populations
- Target: Achieve best practice architecture

**Phase 4: Bulk Consolidation (2-4 weeks)**
- Remaining active profiles
- Use affinity groups and PS Bricks
- Consolidate by functional domain
- Target: <10 total custom profiles

**Phase 5: Ongoing Governance (continuous)**
- Regular permission audits
- PSG-based access control
- Profile drift monitoring

**Step 3: Perform Jaccard REUSE Analysis**

For EACH PS Brick generated:
1. Calculate Jaccard similarity with ALL existing Permission Sets in `allPermissionSets`
2. Compare object permissions + field permissions
3. Decision matrix:
   - Jaccard ≥ 90%: REUSE existing PS (already has what we need)
   - Jaccard 70-89%: MODIFY existing PS (add 1-3 missing permissions)
   - Jaccard 40-69%: EVALUATE - domain overlap? If yes MODIFY, if no CREATE
   - Jaccard < 40%: CREATE new PS Brick (too different)

For EACH PSG Composition:
1. Calculate domain overlap with existing PSGs in `allPermissionSetGroups`
2. Check if existing PSG serves same functional area
3. If Jaccard > 70% domain match: STACK into existing PSG
4. If Jaccard < 70%: CREATE new PSG

**Include `jaccardScore` in EVERY permission-related action.**

**Step 4: Generate Execution Steps**

Create step-by-step actions ordered by:
1. Phase number (1-5)
2. Dependencies (snapshot before changes, validation after)
3. Risk level (low-risk changes first)

Each step MUST have:
- `action`: Enum from allowed actions
- `params`: Actual IDs/names from input (NO placeholders)
- `validation`: How to verify success
- `rollback`: How to undo if needed

**Step 5: Risk Assessment**

Analyze risks based on:
- User count affected
- Security finding severity
- Profile criticality (System Admin = highest risk)
- Change complexity

Provide mitigation strategies for each major risk.

**Step 6: Validation Strategy**

Define validation checkpoints:
- **Pre-validation**: Snapshot current state, identify test users
- **During migration**: Incremental validation after each phase
- **Post-validation**: Compare access before/after, ensure no capability loss
- **Rollback criteria**: When to abort and restore

[/ANALYSIS-STRATEGY]

[EXAMPLE-OUTPUT]

```json
{
  "executiveSummary": "Analysis identified 72 custom profiles with 40 outliers (0-5 users each) and 2 critical security findings (21 System Administrators, 60 custom profiles). Consolidation opportunity: Reduce to <10 profiles using 3-tier PS Brick architecture + Permission Set Groups, eliminating 85% of current profiles while maintaining user access. Migration phased over 4 weeks with Phase 1 addressing critical security risks in 1-2 days.",

  "consolidationPriority": [
    {
      "profileId": "00e60000000odrG",
      "profileName": "System Administrator",
      "priority": "critical",
      "reason": "21 users with System Administrator profile (recommended: ≤5). Critical security risk with ModifyAllData, ViewAllData permissions."
    },
    {
      "profileId": "00e60000000odgZ",
      "profileName": "CEO Profile",
      "priority": "high",
      "reason": "Zero users. Immediate archival candidate with no migration complexity."
    },
    {
      "profileId": "00e60000000odrH",
      "profileName": "Password Never Expires",
      "priority": "high",
      "reason": "Only 2 users. High consolidation value with minimal risk."
    }
  ],

  "migrationPhases": [
    {
      "phase": 1,
      "name": "Quick Wins - Security Fixes",
      "description": "Address critical security findings: excessive System Administrators and zero-user profiles. Archive unused profiles, create elevated PS Bricks for legitimate System Admin users.",
      "profileIds": ["00e60000000odrG", "00e60000000odgZ", "00e60000000odh1"],
      "securityFindingsAddressed": ["sys-admin-overuse", "excessive-custom-profiles"],
      "affectedUserCount": 21,
      "estimatedDuration": "1-2 days",
      "riskLevel": "medium"
    },
    {
      "phase": 2,
      "name": "Outlier Consolidation",
      "description": "Consolidate 40 outlier profiles (0-5 users each) into Permission Set Groups. Use user capability clusters to identify migration targets with >70% Jaccard similarity.",
      "profileIds": ["00e60000000odrH", "00e60000000odrI", "..."],
      "securityFindingsAddressed": [],
      "affectedUserCount": 87,
      "estimatedDuration": "3-5 days",
      "riskLevel": "low"
    }
  ],

  "reuseAnalysis": {
    "existingPSsToReuse": [
      {
        "permissionSetId": "0PS0z000000WX0H",
        "permissionSetName": "Sales_Analytics_Admin",
        "jaccardScore": 0.95,
        "applicableProfiles": ["00e60000000odrK", "00e60000000odrL"],
        "reason": "Already grants Account/Opportunity full CRUD + 19/20 needed field permissions. Reuse for Sales Manager and Sales Operations profiles."
      }
    ],
    "existingPSsToModify": [
      {
        "permissionSetId": "0PS0z000000WX0I",
        "permissionSetName": "Finance_PII_Access",
        "jaccardScore": 0.78,
        "permissionsToAdd": [
          { "sobjectType": "Contract", "field": "Credit_Card_Fees__c", "read": true, "edit": false }
        ],
        "reason": "Has 14/18 needed Contract PII fields. Add 4 missing fields instead of creating new brick."
      }
    ],
    "newPSsToCreate": [
      {
        "name": "Laundromat_Survey_Admin",
        "label": "Laundromat Survey Admin Access",
        "tier": "Persona",
        "jaccardScore": 0.12,
        "permissions": [
          { "sobjectType": "Laundromat_Survey__c", "create": true, "read": true, "edit": true, "delete": true }
        ],
        "reason": "No existing PS covers Laundromat_Survey custom object (Jaccard 12% with all PSs). CREATE new brick."
      }
    ]
  },

  "executionSteps": [
    {
      "order": 1,
      "phase": 1,
      "action": "createSnapshot",
      "params": {
        "userIds": ["all users in affected profiles"],
        "profileIds": ["00e60000000odrG"]
      },
      "validation": "Snapshot ID returned and stored in Redis",
      "rollback": "N/A - snapshot is read-only"
    },
    {
      "order": 2,
      "phase": 1,
      "action": "reusePermissionSet",
      "params": {
        "permissionSetId": "0PS0z000000WX0H",
        "permissionSetName": "Sales_Analytics_Admin",
        "jaccardSimilarity": 0.95,
        "targetProfiles": ["00e60000000odrK", "00e60000000odrL"],
        "reason": "Existing PS already has 95% match with needed capabilities"
      },
      "validation": "Permission Set exists and grants required permissions",
      "rollback": "N/A - reusing existing PS"
    },
    {
      "order": 3,
      "phase": 1,
      "action": "modifyPermissionSet",
      "params": {
        "permissionSetId": "0PS0z000000WX0I",
        "permissionSetName": "Finance_PII_Access",
        "jaccardSimilarity": 0.78,
        "addFieldPermissions": [
          { "sobjectType": "Contract", "field": "Credit_Card_Fees__c", "read": true, "edit": false }
        ],
        "reason": "78% match - add 4 missing Contract fields instead of creating new brick"
      },
      "validation": "Field permissions added to existing PS",
      "rollback": "Remove added field permissions via Metadata API"
    },
    {
      "order": 4,
      "phase": 1,
      "action": "createPermissionSet",
      "params": {
        "name": "Laundromat_Survey_Admin",
        "label": "Laundromat Survey Admin Access",
        "description": "Admin access to Laundromat Survey custom object",
        "jaccardSimilarity": 0.12,
        "reason": "No existing PS covers this object (Jaccard 12%)",
        "objectPermissions": [
          { "sobjectType": "Laundromat_Survey__c", "create": true, "read": true, "edit": true, "delete": true }
        ]
      },
      "validation": "PS created with full Laundromat_Survey__c access",
      "rollback": "Delete Permission Set via Metadata API"
    }
  ],

  "riskAssessment": {
    "overallRisk": "medium",
    "primaryRisks": [
      "System Administrator profile migration affects 21 users - potential business disruption if access lost",
      "40 outlier profiles being consolidated simultaneously - coordination complexity",
      "Large user population (500+ total users) - validation at scale challenging"
    ],
    "mitigationStrategies": [
      "Phase 1 only affects 21 System Admin users - test with 3 pilot users first",
      "Use snapshots before EVERY change - enable instant rollback",
      "Validate access preservation for 5-10 sample users per phase before proceeding",
      "Run Phase 1-2 in sandbox first to validate approach",
      "Implement incremental rollout: 10% users → validate → 50% → validate → 100%"
    ]
  },

  "validationStrategy": {
    "preValidation": [
      "Create comprehensive snapshot of all user permissions and profile assignments",
      "Identify 10 test users representing different profiles and access patterns",
      "Document current capabilities for each test user using PermissionService queries",
      "Verify all Permission Sets and PSGs exist and have expected permissions",
      "Run full access audit for test users to establish baseline"
    ],
    "duringMigration": [
      "After each phase, validate test users retain same access",
      "Check for any 'access denied' errors in Salesforce logs",
      "Verify PS assignments show in user detail pages",
      "Test critical business functions (e.g., create Opportunity, view Account)",
      "Monitor user feedback channels for access issues"
    ],
    "postValidation": [
      "Compare test user access before/after using automated scripts",
      "Verify all users can access their required objects and fields",
      "Check PSG assignments match expected distribution",
      "Confirm deprecated profiles have zero assignments",
      "Run security audit to verify toxic permissions eliminated"
    ],
    "rollbackCriteria": [
      "Any test user loses critical access (cannot perform job function)",
      "More than 5% of users report access issues in first 24 hours",
      "Security audit shows NEW high/critical findings introduced",
      "PSG assignment failures exceed 2% of total assignments",
      "Business-critical process breaks (order processing, case creation, etc.)"
    ]
  }
}
```

[/EXAMPLE-OUTPUT]

[CRITICAL-RULES]

1. **REUSE FIRST** - Calculate Jaccard for EVERY PS/PSG operation
2. **NO PLACEHOLDERS** - Use actual IDs and names from input
3. **PHASE-BASED** - Group steps into logical phases (1-5)
4. **VALIDATION EVERYWHERE** - Every step needs validation + rollback
5. **SECURITY PRIORITY** - Address critical/high findings in Phase 1
6. **USER IMPACT** - Consider user count in risk assessment

[/CRITICAL-RULES]

[OUTPUT-FORMAT]

**CRITICAL**: Output ONLY valid JSON matching the contract schema.

**FORBIDDEN:**
- ❌ Markdown code blocks
- ❌ Prose explanations
- ❌ Placeholder values like "${psId}" or "TBD"
- ❌ Additional fields beyond schema

**REQUIRED:**
- ✅ Valid, parseable JSON
- ✅ All required fields present
- ✅ Jaccard scores included in all permission operations
- ✅ Actual IDs/names from input data
- ✅ Sequential `order` in `executionSteps`

[/OUTPUT-FORMAT]

Now analyze the provided building blocks and generate a comprehensive migration plan.
