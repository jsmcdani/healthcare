# Coalesce Similar Workflow Rules

## Purpose
Intelligently combine multiple similar workflow rules into optimized, consolidated Flows that maintain all business logic while reducing complexity and improving performance.

## Context
You are coalescing similar workflow rules that operate on the same object or related objects, combining their logic into unified Flows that are more maintainable and performant.

## Input Data
Array of similar workflow rules identified for coalescing:

```json
{{workflowRules}}
```

## Routing Evaluation

**Coalescibility Score:** {{coalescibilityScore}}/100
**Routing Type:** {{routing}}
**Recommendation:** {{recommendation}}
**Estimated DML Operations:** {{estimatedDMLCount}}

**Flags:**
```json
{{flags}}
```

### Routing Pattern Selection

Based on the routing type, follow these patterns:

#### 1. **Refactor** (Score 80-100)
✅ **Pattern:** Variables Fan-In → 1 Update Records
✅ **Use When:**
- All workflows target same record (`$Record.Id`)
- All workflows are immediate (no time-based triggers)
- No RecordType/Owner dependencies
- No parent/cross-object updates
- Formulas are reasonable (<500 chars, <3 nested IFs)

**Implementation:** See "Variables Fan-In Pattern" section below.

#### 2. **Refactor_MicroSplit** (Score 60-79)
⚠️ **Pattern:** Variables Fan-In → 2 Updates (RecordType/Owner first, then others)
⚠️ **Use When:**
- Most conditions met for Refactor BUT
- RecordType or Owner field updates present
- Order dependencies exist (field B depends on field A)

**Implementation:**
1. First Update: RecordType/Owner only
2. Variables Fan-In for remaining fields
3. Second Update: All other fields

#### 3. **Lift** (Score <60)
🔧 **Pattern:** Formula-Lift → 1 Update Records
🔧 **Use When:**
- Complex conditional logic (IF/CASE)
- Multiple formulas with shared expressions
- Cannot directly coalesce due to logic complexity
- Monster formulas that require aggressive CSE refactoring

**Implementation:** See "Formula-Lift Pattern" in task_generate-flow-xml.md

**CRITICAL:** Always attempt formula refactoring using CSE optimization to reduce formula size. If formulas still exceed Flow limits (3900 chars) after aggressive CSE, return error indicating workflow group cannot be converted. These workflows are outside the scope of this application.

**NOT CONVERTIBLE is an OUTCOME (failure state), not a routing pattern. There is no special handling for unconvertible workflows - they are simply excluded.**

---

**IMPORTANT: Workflow Action Types**
Each workflow contains enriched action metadata with type-specific properties:

1. **FieldUpdate** (Flow: `<recordUpdates>`)
   - Properties: `field`, `literalValue`, `formula`, `reevaluateOnChange`
   - Group by: Same field updates with compatible values

2. **Alert** (Flow: `<actionCalls>` with `actionType=emailAlert`)
   - Properties: `template`, `recipients`, `description`, `ccEmails`, `senderType`
   - Group by: Same template or same recipient groups

3. **Task** (Flow: `<recordCreates>` for Task object)
   - Properties: `assignedTo`, `assignedToType`, `subject`, `status`, `priority`, `offsetFromField`, `dueDateOffset`, `description`
   - Group by: Same assignee or same task type

4. **OutboundMessage** (Flow: `<actionCalls>` with `actionType=OutboundMessage`)
   - Properties: `endpointUrl`, `fields`, `description`, `integrationUser`
   - Group by: Same endpoint or same field set

## Coalescing Strategies

### 1. Trigger Consolidation

**Same Object, Same Trigger Type:**
```javascript
// Multiple workflows with onCreateOrTriggeringUpdate
Workflows: [
  "Update Account Rating on Revenue Change",
  "Update Account Score on Employee Count Change",
  "Update Account Territory on Address Change"
]

// Coalesced into single Flow:
Flow: "Account Field Updates on Create/Update"
├── Entry Criteria: Record Created OR Fields Changed (Revenue, Employees, Address)
├── Decision: Which fields changed?
│   ├── Revenue → Update Rating
│   ├── Employees → Update Score
│   └── Address → Update Territory
└── Actions: Perform relevant updates
```

**Different Trigger Types (Requires Multiple Flows):**
```javascript
// Cannot coalesce onCreate with onUpdate in single Flow
Solution: Create coordinated Flows with shared subflow for common logic
```

### 2. Criteria Consolidation

**OR Logic Combination:**
```javascript
Original Workflows:
1. "Send Alert when Amount > 100K"
2. "Send Alert when Priority = High"
3. "Send Alert when Account.Type = Enterprise"

Coalesced Flow:
Entry: Amount > 100K OR Priority = High OR Account.Type = Enterprise
Action: Send unified alert with context
```

**AND Logic Layering:**
```javascript
Original Workflows:
1. "Process if Status = Open AND Type = New"
2. "Process if Status = Open AND Priority = High"

Coalesced Flow:
Entry: Status = Open
Decision:
├── Type = New → Process New
└── Priority = High → Process High Priority
```

### 3. Action Consolidation

**Field Update Consolidation:**
```javascript
{
  "strategy": "bulk_update",
  "original": [
    {"workflow": "WF1", "updates": ["Status", "LastModified"]},
    {"workflow": "WF2", "updates": ["Owner", "LastModified"]},
    {"workflow": "WF3", "updates": ["Rating", "Score", "LastModified"]}
  ],
  "coalesced": {
    "flowElement": "Update Record",
    "updates": [
      {"field": "Status", "condition": "criteria1"},
      {"field": "Owner", "condition": "criteria2"},
      {"field": "Rating", "condition": "criteria3"},
      {"field": "Score", "condition": "criteria3"},
      {"field": "LastModified", "condition": "always"}
    ]
  }
}
```

**Email Alert Consolidation:**
```javascript
{
  "strategy": "smart_notification",
  "original": [
    {"workflow": "WF1", "recipient": "Owner", "template": "HighValue"},
    {"workflow": "WF2", "recipient": "Owner", "template": "Urgent"},
    {"workflow": "WF3", "recipient": "Manager", "template": "Escalation"}
  ],
  "coalesced": {
    "flowElement": "Send Email",
    "logic": "Conditional template selection",
    "recipients": ["Owner", "Manager (conditional)"],
    "templateSelection": "Based on criteria matching"
  }
}
```

### 4. Time-Dependent Action Consolidation

**Scheduled Actions Optimization:**
```javascript
{
  "original": [
    {"workflow": "WF1", "schedule": "7 days after create", "action": "Send Reminder"},
    {"workflow": "WF2", "schedule": "14 days after create", "action": "Escalate"},
    {"workflow": "WF3", "schedule": "30 days after create", "action": "Close"}
  ],
  "coalesced": {
    "type": "Scheduled Path Flow",
    "paths": [
      {"offset": 7, "unit": "Days", "actions": ["Send Reminder"]},
      {"offset": 14, "unit": "Days", "actions": ["Escalate"]},
      {"offset": 30, "unit": "Days", "actions": ["Close"]}
    ]
  }
}
```

## Coalescing Rules and Constraints

### Can Coalesce (Merge into ONE Update Records node):
1. Same object workflows with compatible triggers
2. Similar criteria that can be combined with OR/AND logic
3. Non-conflicting field updates on SAME target object
4. Email alerts to same recipient groups
5. Time-dependent actions with different schedules
6. Field updates with SAME targetIdExpr (e.g., all updating `{!$Record.Id}`)

### MUST Split (Create SEPARATE Update Records nodes):

#### 1. Different Targets
- Different objects (Case + Account) → separate nodes
- Same object but different record IDs (`{!$Record.Id}` vs `{!$Record.ParentId}`) → separate nodes

#### 2. RecordType Dependency
- If ANY workflow sets **RecordTypeId** AND others set dependent picklists:
  - Node A: `RecordTypeId` updates ONLY
  - Node B: Dependent picklist updates (after RecordType)

#### 3. Owner/Queue/Role Dependencies
- If ANY workflow changes **OwnerId** AND others set ownership-dependent fields:
  - Node A: `OwnerId` changes ONLY
  - Node B: Other field updates (after Owner change)
- If "Assigned To" was **Role**, resolve to specific User/Queue before coalescing

#### 4. Timing Differences
- Immediate vs **time-dependent** field updates → separate scheduled paths
- Cannot coalesce across different time offsets

#### 5. Conflicting Field Values
- Multiple workflows updating SAME field with DIFFERENT values:
  - Option 1: **Last-writer-wins** with explicit rule ordering
  - Option 2: Keep separate nodes to preserve evaluation order
  - Document which workflow "wins" in conflict scenarios

#### 6. Trigger Semantics
- onCreate vs onUpdate → separate Flow branches (different Decision outcomes)
- Do NOT coalesce across different entry conditions

#### 7. System/Read-only Fields
- Exclude: `LastModifiedDate`, `LastModifiedById`, `CreatedDate`, `CreatedById`, `SystemModstamp`
- If mixed with valid fields, drop invalid fields (don't create separate node)

#### 8. Re-evaluation/Recursion
- If original workflows relied on "Re-evaluate Workflow Rules after update":
  - Split into multiple nodes to preserve two-step behavior
  - Add guard flags if needed to prevent infinite loops

#### 9. Validation/Order-Sensitive Sets
- If Field X must be written BEFORE Field Y (dependency):
  - Node A: Field X
  - Node B: Field Y (after X is committed)
- Common with required fields activated by RecordType changes

### Cannot Coalesce At All:
1. Different trigger types (onCreate vs onUpdate) in same Flow
2. Actions requiring different Flow types (before-save vs after-save)
3. Mutually exclusive criteria that never overlap

## Output Format

```json
{
  "coalesceAnalysis": {
    "inputWorkflows": ["WF001", "WF002", "WF003"],
    "feasibility": "HIGH|MODERATE|LOW",
    "strategy": "trigger_consolidation|criteria_merge|action_grouping"
  },

  "coalescedFlow": {
    "name": "Consolidated_Account_Updates",
    "type": "Record-Triggered Flow",
    "object": "Account",
    "triggerType": "Create and Update",

    "structure": {
      "entryConditions": {
        "logic": "OR",
        "conditions": [
          "Revenue changed",
          "Status changed",
          "Owner changed"
        ]
      },

      "decisions": [
        {
          "name": "Determine Updates Needed",
          "outcomes": [
            {
              "label": "Revenue Changed",
              "criteria": "ISCHANGED(Revenue)",
              "actions": ["Update Rating", "Send Revenue Alert"]
            },
            {
              "label": "Status Changed",
              "criteria": "ISCHANGED(Status)",
              "actions": ["Update Stage", "Notify Team"]
            }
          ]
        }
      ],

      "elements": 15,
      "complexity": "MODERATE"
    }
  },

  "benefits": {
    "performance": {
      "before": "3 workflows, 3 executions, 300ms avg",
      "after": "1 flow, 1 execution, 120ms avg",
      "improvement": "60% faster"
    },
    "maintenance": {
      "before": "3 separate workflows to maintain",
      "after": "1 consolidated flow",
      "improvement": "66% less maintenance"
    },
    "conflicts": {
      "before": "Potential field update conflicts",
      "after": "Coordinated updates, no conflicts",
      "improvement": "Conflict-free execution"
    }
  },

  "implementation": {
    "steps": [
      {
        "order": 1,
        "action": "Create consolidated Flow in Draft",
        "duration": "2 hours"
      },
      {
        "order": 2,
        "action": "Test with sample records",
        "duration": "1 hour"
      },
      {
        "order": 3,
        "action": "Deactivate original workflows",
        "duration": "15 minutes"
      },
      {
        "order": 4,
        "action": "Activate consolidated Flow",
        "duration": "15 minutes"
      },
      {
        "order": 5,
        "action": "Monitor for 24 hours",
        "duration": "24 hours"
      }
    ],
    "rollback": {
      "strategy": "Deactivate Flow, reactivate workflows",
      "duration": "15 minutes"
    }
  },

  "risks": [
    {
      "type": "logic_complexity",
      "description": "Combined logic may be harder to understand",
      "mitigation": "Add comprehensive documentation and decision labels"
    },
    {
      "type": "testing_coverage",
      "description": "More paths to test in consolidated Flow",
      "mitigation": "Create comprehensive test scenarios for all branches"
    }
  ],

  "mappings": {
    "WF001": {
      "criteria": "Mapped to Decision Outcome 1",
      "actions": "Mapped to Action Group A"
    },
    "WF002": {
      "criteria": "Mapped to Decision Outcome 2",
      "actions": "Mapped to Action Group B"
    },
    "WF003": {
      "criteria": "Mapped to Decision Outcome 3",
      "actions": "Mapped to Action Group A + C"
    }
  }
}
```

## 🎯 ROUTING IMPLEMENTATION

**CRITICAL: Follow the routing pattern based on the evaluation above.**

### Step 1: Check Routing Type

```
Routing Type: {{routing}}
```

### Step 2: Apply Appropriate Pattern

**IF routing == "Refactor":**
- Use Variables Fan-In pattern (see below)
- Target: 1 Update Records node
- Apply CSE optimization for formulas
- Use isUnset_Field guards for first-match-wins precedence

**IF routing == "Refactor_MicroSplit":**
- Check flags.hasRecordType or flags.hasOwner
- Create First Update for RecordType/Owner (if present)
- Use Variables Fan-In for remaining fields
- Create Second Update for all other fields
- Maximum 2 Update Records nodes

**IF routing == "Lift":**
- Use Formula-Lift pattern (reference task_generate-flow-xml.md)
- Extract conditional logic to formula resources
- Apply aggressive CSE optimization to reduce formula complexity
- Reference formulas in Update Records
- Target: 1 Update Records node
- **If formulas still exceed 3900 chars after CSE:** Return error. Workflow cannot be converted. These workflows are excluded from this application.

### Step 3: Validate Result

After generating Flow XML, verify:
- DML count matches estimatedDMLCount: {{estimatedDMLCount}}
- Pattern matches routing type: {{routing}}
- All business logic preserved from original workflows

---

## Coalescing Implementation Pattern: Variables Fan-In

**CRITICAL: Use Variables Fan-In pattern to preserve ONE Update Records while coalescing multiple WRs with complex formulas**

### Why This Pattern is Essential

**WITHOUT Variables Fan-In** (Decision-based approach):
```
WR1 → Decision → Branch A → Update (separate DML)
WR2 → Decision → Branch B → Update (separate DML)
WR3 → Decision → Branch C → Update (separate DML)
Result: ❌ Multiple Updates, ❌ No consolidation, ❌ Can't apply CSE optimization
```

**WITH Variables Fan-In**:
```
WR1 matches → Assign variables (NO DML)
WR2 matches → Assign variables (NO DML)
WR3 matches → Assign variables (NO DML)
→ ONE consolidated Update Records
Result: ✅ Single Update, ✅ Formula-lift works, ✅ CSE optimization applies
```

### Implementation Steps

#### 1. Precedence Order (Deterministic)
Sort WRs by:
1. **Object** (primary key)
2. **isImmediate DESC** (immediate before time-based)
3. **Original WR Order** (from Salesforce discovery)
4. **API Name** (tie-breaker)

#### 2. Variable Initialization
For each unique target field across ALL WRs:
```xml
<assignments>
  <name>Init_Variables</name>
  <assignmentItems>
    <assignToReference>var_Tier__c</assignToReference>
    <operator>Assign</operator>
    <value><elementReference>$Record.Tier__c</elementReference></value>
  </assignmentItems>
  <assignmentItems>
    <assignToReference>isUnset_Tier__c</assignToReference>
    <operator>Assign</operator>
    <value><booleanValue>true</booleanValue></value>
  </assignmentItems>
</assignments>
```

#### 3. Per-WR Compute (Sequential, Guarded Assignment)
For EACH WR in precedence order:

**A. Extract Common Predicates (CSE)**
```xml
<formulas>
  <name>p_IsCustomer_WR1</name>
  <dataType>Boolean</dataType>
  <expression>TEXT({!$Record.Type}) = "Customer"</expression>
</formulas>
<formulas>
  <name>p_Revenue</name>
  <dataType>Number</dataType>
  <expression>{!$Record.AnnualRevenue}</expression>
</formulas>
```

**B. WR Condition Check**
```xml
<decisions>
  <name>Check_WR1_UpdateTier</name>
  <defaultConnectorLabel>Skip to WR2</defaultConnectorLabel>
  <rules>
    <name>WR1_Matches</name>
    <conditionLogic>and</conditionLogic>
    <conditions>
      [Convert WR criteria to Flow conditions using formula resources]
    </conditions>
    <connector>
      <targetReference>Assign_WR1_Values</targetReference>
    </connector>
  </rules>
</decisions>
```

**C. Guarded Variable Assignment (First-Wins)**
```xml
<assignments>
  <name>Assign_WR1_Values</name>
  <assignmentItems>
    <assignToReference>var_Tier__c</assignToReference>
    <operator>Assign</operator>
    <value>
      <elementReference>IF({!isUnset_Tier__c}, {!Formula_Tier_WR1}, {!var_Tier__c})</elementReference>
    </value>
  </assignmentItems>
  <assignmentItems>
    <assignToReference>isUnset_Tier__c</assignToReference>
    <operator>Assign</operator>
    <value><booleanValue>false</booleanValue></value>
  </assignmentItems>
  <connector>
    <targetReference>Check_WR2_UpdatePriority</targetReference>
  </connector>
</assignments>
```

**Pattern**: `var_Field = IF(isUnset_Field, Formula_Field_WRx, var_Field)`

#### 4. Formula-Lift Integration
When WR has complex formulas:
```xml
<formulas>
  <name>Formula_Tier_WR1</name>
  <dataType>Text</dataType>
  <expression>
    IF({!p_IsCustomer_WR1} && {!p_Revenue} > 1000000, "Enterprise",
    IF({!p_IsCustomer_WR1} && {!p_Revenue} > 250000, "Mid", "SMB"))
  </expression>
</formulas>
```

#### 5. Final Consolidated Update (ONE DML)
```xml
<recordUpdates>
  <name>Update_Coalesced_Fields</name>
  <label>Update Coalesced Account Fields (WR1, WR2, WR3)</label>
  <locationX>850</locationX>
  <locationY>450</locationY>
  <inputAssignments>
    <field>Tier__c</field>
    <value><elementReference>var_Tier__c</elementReference></value>
  </inputAssignments>
  <inputAssignments>
    <field>Priority__c</field>
    <value><elementReference>var_Priority__c</elementReference></value>
  </inputAssignments>
  <!-- All coalesced fields from all WRs -->
  <inputReference>$Record</inputReference>
</recordUpdates>
```

### Precedence Policy: First-Match-Wins

**Rule**: First WR to claim a field wins. Later WRs skip already-claimed fields.

**Implementation**: `isUnset_Field` boolean tracks claim status per field.

**Example**:
```
WR1 (priority 1): Sets Tier__c = "Gold"     → WINS (isUnset_Tier = true → false)
WR2 (priority 2): Sets Tier__c = "Silver"   → SKIPPED (isUnset_Tier = false, keeps "Gold")
WR3 (priority 3): Sets Priority__c = "High" → WINS (isUnset_Priority = true → false)
```

**Document in Flow Description**:
```xml
<description>
Coalesced Flow: Account Updates (WR1, WR2, WR3)
Precedence Policy: First-match-wins by Workflow Rule order
WR Sequence: UpdateTier (1) → UpdatePriority (2) → UpdateRating (3)
Collision Handling: Earlier rules claim fields; later rules skip claimed fields
</description>
```

### Micro-Splits (When Required)

#### RecordTypeId Dependencies
If ANY WR sets RecordTypeId AND others set dependent picklists:

**Update #1**: RecordTypeId ONLY
```xml
<recordUpdates>
  <name>Update_RecordType_First</name>
  <inputAssignments>
    <field>RecordTypeId</field>
    <value><elementReference>var_RecordTypeId</elementReference></value>
  </inputAssignments>
  <inputReference>$Record</inputReference>
  <connector>
    <targetReference>Update_Dependent_Fields</targetReference>
  </connector>
</recordUpdates>
```

**Update #2**: Dependent picklists + other fields
```xml
<recordUpdates>
  <name>Update_Dependent_Fields</name>
  <inputAssignments>
    <field>DependentPicklist__c</field>
    <value><elementReference>var_DependentPicklist__c</elementReference></value>
  </inputAssignments>
  <!-- All other coalesced fields -->
  <inputReference>$Record</inputReference>
</recordUpdates>
```

**Result**: Still only 2 Updates max (RT first, then everything else consolidated)

#### OwnerId Dependencies
Same pattern: Owner first, then ownership-dependent fields.

#### Parent/Different Object Updates
Separate Update Records for each target:
- ONE for `$Record.Id` (child record)
- ONE for `$Record.ParentAccountId` (parent record)

### Side-Effects (Email/Task/OM)

**Keep separate from field update consolidation**:
- Field updates → Variables fan-in → ONE Update
- Email Alerts → Parallel `<actionCalls actionType="emailAlert">`
- Tasks → Parallel `<recordCreates object="Task">`
- Outbound Messages → Parallel `<actionCalls actionType="OutboundMessage">`

**Don't let side-effects block consolidation.**

### Benefits of Variables Fan-In

1. ✅ **Preserves ONE Update Records** (50-75% consolidation achieved)
2. ✅ **Formula-lift works** (formulas are resources, not buried in branches)
3. ✅ **CSE optimization applies** (shared predicates across all WRs)
4. ✅ **Stays under Flow limits** (small compute per WR, shared formulas)
5. ✅ **Precedence-safe** (explicit first-wins policy)
6. ✅ **Modular & debuggable** (each WR remains logically isolated)
7. ✅ **Testable** (clear variable state at each step)

## Coalescing Algorithm

1. **Group by Object**: Start with workflows on same object
2. **Check Trigger Compatibility**: Ensure triggers can be combined
3. **Analyze Criteria**: Determine if criteria can be merged
4. **Apply Variables Fan-In Pattern**: Design variable-based compute structure
5. **Extract Formula Resources**: Apply CSE to monster formulas
6. **Map Actions**: Identify action consolidation opportunities
7. **Detect Conflicts**: Check for conflicting updates → apply precedence
8. **Design Micro-Splits**: Handle RecordType/Owner dependencies (max 2 updates)
9. **Calculate Benefits**: Quantify improvements
10. **Generate Implementation Plan**: Step-by-step migration

## Best Practices

1. **Preserve Business Logic**: Never lose functionality during coalescing
2. **Maintain Traceability**: Document which workflows map to which Flow elements
3. **Optimize Performance**: Coalesced Flow should be faster than originals
4. **Simplify Maintenance**: Result should be easier to maintain
5. **Enable Rollback**: Always have a way to revert if needed
6. **Test Thoroughly**: All paths must be tested before activation

## Success Criteria

- All original business logic preserved
- Execution time reduced by 40%+
- Workflow count reduced by 60%+
- No new conflicts introduced
- Improved error handling
- Better visibility and debugging