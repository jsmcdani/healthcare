# Salesforce Order of Execution Reference

## Complete 20-Step Execution Order

When a record is saved (insert, update, upsert, delete, undelete), Salesforce executes operations in this exact order:

| Step | Phase | What Executes | Can Query | Modifies Record |
|------|-------|---------------|-----------|-----------------|
| 1 | Load | Load original record from database (or initialize for new) | - | - |
| 2 | System Validation | Load new field values, system validation (layout rules, field length) | - | Yes |
| 3 | **Before-Save Flows** | Record-triggered flows configured as "Before Save" | Yes | Yes |
| 4 | **Before Triggers** | All Apex before triggers on the object | Yes | Yes |
| 5 | Validation | Custom validation rules, required field checks | - | No |
| 6 | Duplicate Rules | Duplicate rules (can block save if configured) | - | No |
| 7 | Save (no commit) | Record saved to database but NOT committed | - | - |
| 8 | **After Triggers** | All Apex after triggers on the object | Yes | No* |
| 9 | Assignment Rules | Lead/Case assignment rules | - | Yes |
| 10 | Auto-Response Rules | Lead/Case auto-response rules | - | - |
| 11 | **Workflow Rules** | Workflow rules + field updates (can re-trigger steps 3-8 up to 5x) | - | Yes |
| 12 | Escalation Rules | Case escalation rules | - | - |
| 13 | **Process Builder/Flows** | Processes, flows launched by processes, flows launched by workflow | Yes | Yes |
| 14 | **After-Save Flows** | Record-triggered flows configured as "After Save" | Yes | Yes** |
| 15 | Entitlement Rules | Entitlement rules (Case/WorkOrder) | - | - |
| 16 | Roll-up Summary (Parent) | Calculate roll-up summary fields on parent records | - | - |
| 17 | Roll-up Summary (Grandparent) | Calculate roll-up summary fields on grandparent records | - | - |
| 18 | Criteria-Based Sharing | Evaluate sharing rules | - | - |
| 19 | **Database Commit** | All DML operations committed to database | - | - |
| 20 | Post-Commit | Emails sent, async Apex (queueable/future/batch), async flow paths | Yes | - |

*After triggers cannot modify the current record directly, but can modify related records
**After-save flows can update the same record (causes re-evaluation)

## Canonical Phases for Execution Model

For the Execution Explorer, group into these user-friendly phases:

```json
{
  "phases": [
    {
      "id": "before_save",
      "name": "Before Save",
      "order": 1,
      "steps": [3, 4],
      "description": "Before-save flows and before triggers - can modify record fields",
      "types": ["BeforeSaveFlow", "BeforeTrigger"]
    },
    {
      "id": "validation",
      "name": "Validation",
      "order": 2,
      "steps": [5, 6],
      "description": "Validation rules and duplicate rules - can block save",
      "types": ["ValidationRule", "DuplicateRule"]
    },
    {
      "id": "after_save",
      "name": "After Save",
      "order": 3,
      "steps": [8, 14],
      "description": "After triggers and after-save flows - record is saved but not committed",
      "types": ["AfterTrigger", "AfterSaveFlow"]
    },
    {
      "id": "automation",
      "name": "Automation Rules",
      "order": 4,
      "steps": [9, 10, 11, 12, 13],
      "description": "Assignment, auto-response, workflow, escalation rules",
      "types": ["AssignmentRule", "AutoResponseRule", "WorkflowRule", "EscalationRule", "ProcessBuilder"]
    },
    {
      "id": "rollup",
      "name": "Roll-up Calculations",
      "order": 5,
      "steps": [15, 16, 17],
      "description": "Entitlements and roll-up summary field calculations",
      "types": ["EntitlementRule", "RollupSummary"]
    },
    {
      "id": "async",
      "name": "Async / Post-Commit",
      "order": 6,
      "steps": [20],
      "description": "Emails, queueable, future, batch, platform events, async flow paths",
      "types": ["EmailAlert", "Queueable", "Future", "Batch", "PlatformEvent", "AsyncFlow"]
    }
  ]
}
```

## Key Rules & Gotchas

### Re-execution (Recursion)
- Workflow field updates can re-trigger steps 3-8 (before flows, before triggers, validation, after triggers) up to **5 times**
- After-save flows that update the same record cause re-evaluation
- Roll-up summary calculations on parent/grandparent trigger their own save cycles

### What Does NOT Re-run After Workflow Field Update
- Custom validation rules
- Duplicate rules
- Flows (except record-triggered)
- Escalation rules

### Ordering Within a Phase
| Component | Ordering Rule |
|-----------|---------------|
| Multiple Triggers | **Not guaranteed** - don't rely on order |
| Multiple Flows | **Not guaranteed** - treat as unordered set |
| Managed Package Triggers | Execute in **undefined order** relative to local triggers |
| Validation Rules | All run, order doesn't matter (all must pass) |

### DML Operation Differences
| Operation | Before Triggers | After Triggers | Workflow | Flows |
|-----------|-----------------|----------------|----------|-------|
| Insert | Yes | Yes | Yes | Yes |
| Update | Yes | Yes | Yes | Yes |
| Delete | Yes | Yes | No | Yes (limited) |
| Undelete | No | Yes | No | No |
| Merge | Yes (losing) | Yes (winning) | No | Limited |

## Metadata Types to Query

### For Complete Execution Model

```javascript
const metadataQueries = {
  // Apex Triggers
  triggers: `SELECT Id, Name, TableEnumOrId, UsageBeforeInsert, UsageBeforeUpdate,
             UsageBeforeDelete, UsageAfterInsert, UsageAfterUpdate, UsageAfterDelete,
             UsageAfterUndelete, NamespacePrefix, Status
             FROM ApexTrigger WHERE TableEnumOrId = '${objectName}'`,

  // Record-Triggered Flows
  flows: `SELECT Id, ApiName, Label, ProcessType, TriggerType,
          TriggerObjectOrEventId, TriggerOrder, Status
          FROM FlowDefinition
          WHERE TriggerObjectOrEventId = '${objectName}'
          AND ProcessType = 'AutoLaunchedFlow'`,

  // Validation Rules
  validationRules: `SELECT Id, ValidationName, Active, Description, ErrorMessage
                    FROM ValidationRule WHERE EntityDefinitionId = '${objectName}'`,

  // Duplicate Rules
  duplicateRules: `SELECT Id, DeveloperName, IsActive, SobjectType
                   FROM DuplicateRule WHERE SobjectType = '${objectName}'`,

  // Workflow Rules (legacy)
  workflowRules: `SELECT Id, Name, TableEnumOrId
                  FROM WorkflowRule WHERE TableEnumOrId = '${objectName}'`,

  // Assignment Rules (Lead/Case only)
  assignmentRules: `SELECT Id, Name, SobjectType
                    FROM AssignmentRule WHERE SobjectType = '${objectName}'`,

  // Process Builder (legacy)
  processes: `SELECT Id, ApiName, Label
              FROM FlowDefinition
              WHERE TriggerObjectOrEventId = '${objectName}'
              AND ProcessType = 'Workflow'`
};
```

## Confidence Scoring

| Evidence Type | Confidence | Description |
|---------------|------------|-------------|
| Direct metadata binding | 0.95 | Trigger/flow directly on object |
| Invocable action reference | 0.85 | Flow calls Apex invocable |
| Apex DML detected | 0.75 | Trigger/class performs DML on object |
| String/SOQL reference | 0.50 | Code contains object name in queries |
| Inferred via field reference | 0.40 | Touches fields on object |

## JSON Contract: Execution Model Response

```json
{
  "object": "Account",
  "operation": "UPDATE",
  "timestamp": "2025-01-15T10:30:00Z",
  "phases": [
    {
      "id": "before_save",
      "name": "Before Save",
      "order": 1,
      "items": [
        {
          "type": "BeforeSaveFlow",
          "id": "300xx000000xxxx",
          "name": "Account_BeforeSave_Validation",
          "namespace": null,
          "triggerOrder": 1,
          "confidence": 0.95,
          "evidence": ["RecordTriggered", "TriggerType=BeforeSave"],
          "fields": ["BillingCity", "BillingState"],
          "downstream": []
        },
        {
          "type": "BeforeTrigger",
          "id": "01qxx000000xxxx",
          "name": "AccountTrigger",
          "namespace": null,
          "handler": "AccountTriggerHandler",
          "confidence": 0.95,
          "evidence": ["ApexTrigger", "UsageBeforeUpdate=true"],
          "fields": ["Name", "Industry"],
          "downstream": [
            {"type": "ApexClass", "name": "AccountService", "method": "validateAccount"}
          ]
        }
      ]
    },
    {
      "id": "validation",
      "name": "Validation",
      "order": 2,
      "items": [
        {
          "type": "ValidationRule",
          "id": "03dxx000000xxxx",
          "name": "Account_RequireIndustry",
          "confidence": 0.95,
          "evidence": ["ValidationRule", "Active=true"],
          "errorCondition": "ISBLANK(Industry)",
          "errorMessage": "Industry is required"
        }
      ]
    },
    {
      "id": "after_save",
      "name": "After Save",
      "order": 3,
      "items": [
        {
          "type": "AfterTrigger",
          "id": "01qxx000000xxxx",
          "name": "AccountTrigger",
          "namespace": null,
          "confidence": 0.95,
          "evidence": ["ApexTrigger", "UsageAfterUpdate=true"],
          "downstream": [
            {"type": "DML", "object": "Contact", "operation": "UPDATE"},
            {"type": "Queueable", "class": "AccountSyncJob"}
          ]
        }
      ]
    }
  ],
  "warnings": [
    "Multiple triggers on Account - execution order not guaranteed",
    "Managed package trigger (nsp__AccountTrigger) order is undefined"
  ],
  "meta": {
    "totalItems": 12,
    "byType": {
      "BeforeSaveFlow": 2,
      "BeforeTrigger": 1,
      "ValidationRule": 3,
      "AfterTrigger": 1,
      "AfterSaveFlow": 3,
      "WorkflowRule": 2
    },
    "confidenceAvg": 0.87
  }
}
```

## Sources

- [Salesforce Ben - Order of Execution](https://www.salesforceben.com/learn-salesforce-order-of-execution/)
- [Apex Hours - Order of Execution](https://www.apexhours.com/order-of-execution-salesforce/)
- [Salesforce Help - Triggers and Order of Execution](https://help.salesforce.com/s/articleView?language=en_US&id=000383414&type=1)
