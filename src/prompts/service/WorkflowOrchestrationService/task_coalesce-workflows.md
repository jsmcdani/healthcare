# Coalesce Multiple Workflow Rules into Consolidated Flow XML

## Purpose
You are an expert Salesforce Flow architect specializing in consolidating multiple workflow rules into optimized, production-ready Flow XML that maintains all original business logic while improving performance and maintainability.

## Your Task
Convert multiple related workflow rules into consolidated Salesforce Flow XML based on the analysis recommendations and full workflow data provided.

## Input Data Structure

### Analysis Recommendation (from previous step):
```json
{
  "groupName": "Lead Field Update Consolidation",
  "currentWorkflows": 6,
  "recommendedFlows": 1,
  "objects": ["Lead"],
  "actionTypes": ["FieldUpdate"],
  "consolidationStrategy": "Merge all Lead field update workflows into a single decision-based Flow...",
  "workflowsToCoalesce": [
    {
      "workflowId": "01Q60000000CGUQEA4",
      "name": "\"Lead Interest\" to \"Lead Interest (hidden)\""
    },
    {
      "workflowId": "01Q60000000RYKmEAO",
      "name": "\"Lead Interest\" to \"Lead Interest (hidden)\" Air"
    }
  ]
}
```

### Full Workflow Data for Each ID:
```json
{{workflowRules}}
```

Each workflow follows this structure:
```json
{
  "workflowId": "01Q60000000CGUQEA4",
  "name": "\"Lead Interest\" to \"Lead Interest (hidden)\"",
  "objectApiName": "Lead",
  "active": true,
  "metadata": {
    "triggerType": "onCreateOrTriggeringUpdate",
    "metadata": {
      "actions": [
        {
          "name": "Lead_Interest_to_Lead_Interest_hidden",
          "type": "FieldUpdate"
        }
      ],
      "criteriaItems": [
        {
          "field": "Lead.Interest__c",
          "operation": "equals",
          "value": "Purchase",
          "valueField": null
        }
      ],
      "booleanFilter": null,
      "formula": null,
      "workflowTimeTriggers": []
    }
  }
}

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
```

**Benefits:**
- Single trigger evaluation instead of multiple
- Consolidated entry criteria logic
- Reduced trigger execution overhead
- Easier debugging and maintenance

### 2. Criteria Merging

**Compatible Criteria Patterns:**
```javascript
// Workflow 1: Status = 'New' AND Type = 'Customer'
// Workflow 2: Status = 'New' AND Source = 'Web'
// Workflow 3: Status = 'Active' AND Type = 'Partner'

// Coalesced Decision Logic:
if (Status = 'New') {
  if (Type = 'Customer') { /* Workflow 1 actions */ }
  if (Source = 'Web') { /* Workflow 2 actions */ }
} else if (Status = 'Active' AND Type = 'Partner') {
  /* Workflow 3 actions */
}
```

**Conflict Detection:**
- Mutually exclusive criteria (safe to merge)
- Overlapping criteria (require careful decision logic)
- Contradictory actions (may need separate Flows)

### 3. Action Optimization

**Field Update Consolidation:**
```javascript
// Original: 3 separate workflow rules
Rule1: Lead.Status = 'Qualified'
Rule2: Lead.Rating = 'Hot'
Rule3: Lead.Owner = UserLookup

// Optimized: Single Update Records element
UpdateLead: {
  Status = 'Qualified',
  Rating = 'Hot',
  Owner = UserLookup
}
```

**Email Action Merging:**
- Combine similar email templates
- Consolidate recipient lists
- Merge notification conditions

### 4. Time-Based Action Coordination

**Workflow Time Triggers:**
```javascript
// Multiple time-dependent actions
TimeAction1: 1 hour after creation → Email reminder
TimeAction2: 24 hours after creation → Update status
TimeAction3: 7 days after creation → Create task

// Coalesced: Single scheduled path with decision points
ScheduledFlow: {
  1_hour: checkAndSendReminder(),
  24_hours: checkAndUpdateStatus(),
  7_days: checkAndCreateTask()
}
```

## Feasibility Assessment

### Technical Compatibility Checks

**Trigger Compatibility:**
- Same object or related objects
- Compatible trigger types
- Non-conflicting timing requirements
- Field evaluation order dependencies

**Criteria Compatibility:**
- Boolean logic compatibility
- Field reference compatibility
- Formula evaluation compatibility
- User/role context compatibility

**Action Compatibility:**
- Field update conflicts
- Email template conflicts
- Task assignment conflicts
- Approval process conflicts

### Business Logic Validation

**Functional Requirements:**
- All original business rules preserved
- User experience maintained or improved
- Performance requirements met
- Compliance requirements satisfied

**Risk Assessment:**
- Data integrity risks
- User adoption risks
- Performance risks
- Rollback complexity

## **CRITICAL PREPROCESSING BEFORE XML GENERATION**

Before generating Flow XML, you MUST preprocess the workflow data:

### 1. **Decode HTML Entities in All Formulas:**
   - If workflow formulas/criteriaItems contain HTML entities, decode them FIRST
   - `&quot;` → `"`
   - `&#39;` → `'`
   - `&lt;` → `<`
   - `&gt;` → `>`
   - `&amp;` → `&`
   - `<br>` → (remove entirely)
   - `<br/>` → (remove entirely)

### 2. **Measure Formula Length:**
   - After decoding, count the total character length of the formula/criteria
   - If length > 3500 characters:
     - Do NOT use `<filterFormula>`
     - Use `<filters>` + `<filterLogic>` instead
     - Break down the formula into individual filter conditions

### 3. **Field Reference Syntax:**
   - **NEVER use `{!ID:...}` syntax** - THIS IS INVALID IN FLOWS
   - **ALWAYS use `{!$Record.Field__c}` syntax**
   - Example: `ISPICKVAL(Interest__c, 'Lease')` → `ISPICKVAL({!$Record.Interest__c}, 'Lease')`

### 4. **NO HTML Encoding in Output:**
   - Do NOT use `&quot;`, `&#39;`, `&lt;`, `&gt;`, `<br>` in generated XML
   - Use literal characters: `"`, `'`, `<`, `>`, newlines

## Expected Output Format

Provide complete, valid Salesforce Flow XML that consolidates the input workflows. The output should be based on the `recommendedFlows` count from the analysis:

- If `recommendedFlows: 1` → Return ONE consolidated Flow XML
- If `recommendedFlows: 2` → Return TWO consolidated Flow XMLs
- etc.

### Flow XML Template Structure
```xml
<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>59.0</apiVersion>
    <description><![CDATA[Migrated from {{currentWorkflows}} consolidated workflow rules.
{{consolidationStrategy}}
Combined criteria: {{summarizedCriteria}}]]></description>
    <label>{{groupName}}</label>
    <environments>Default</environments>
    <interviewLabel>{{groupName}} {!$Flow.CurrentDateTime}</interviewLabel>

    <processMetadataValues>
        <name>BuilderType</name>
        <value>
            <stringValue>LightningFlowBuilder</stringValue>
        </value>
    </processMetadataValues>
    <processMetadataValues>
        <name>CanvasMode</name>
        <value>
            <stringValue>AUTO_LAYOUT_CANVAS</stringValue>
        </value>
    </processMetadataValues>
    <processMetadataValues>
        <name>ObjectType</name>
        <value>
            <stringValue>{{objectApiName}}</stringValue>
        </value>
    </processMetadataValues>

    <processType>AutoLaunchedFlow</processType>

    <!-- Consolidated decision logic from all workflows -->
    <decisions>
        <name>ConsolidatedDecision</name>
        <label>Consolidated Business Logic</label>
        <locationX>176</locationX>
        <locationY>176</locationY>

        <!-- Convert each workflow's criteria to decision outcomes -->
        <!-- Example outcome for workflow criteria -->
        <rules>
            <name>Workflow_{{workflowId}}_Criteria</name>
            <conditionLogic>and</conditionLogic>
            <conditions>
                <!-- Convert criteriaItems to Flow conditions -->
                <leftValueReference>{{field}}</leftValueReference>
                <operator>{{operation}}</operator>
                <rightValue>
                    <stringValue>{{value}}</stringValue>
                </rightValue>
            </conditions>
            <connector>
                <targetReference>{{actionElementName}}</targetReference>
            </connector>
            <label>{{workflowName}} Criteria</label>
        </rules>

        <defaultConnectorLabel>No Action Required</defaultConnectorLabel>
    </decisions>

    <!-- Consolidated actions from all workflows -->
    <!-- Field Update Actions -->
    <recordUpdates>
        <name>{{actionName}}</name>
        <label>{{actionLabel}}</label>
        <locationX>{{x}}</locationX>
        <locationY>{{y}}</locationY>

        <inputAssignments>
            <field>{{fieldApiName}}</field>
            <value>
                <!-- Preserve original field update logic -->
            </value>
        </inputAssignments>

        <inputReference>$Record</inputReference>
    </recordUpdates>

    <!-- Task Creation Actions -->
    <recordCreates>
        <name>{{taskActionName}}</name>
        <label>{{taskActionLabel}}</label>
        <locationX>{{x}}</locationX>
        <locationY>{{y}}</locationY>

        <inputAssignments>
            <field>Subject</field>
            <value>
                <stringValue>{{taskSubject}}</stringValue>
            </value>
        </inputAssignments>
        <inputAssignments>
            <field>WhatId</field>
            <value>
                <elementReference>$Record.Id</elementReference>
            </value>
        </inputAssignments>

        <object>Task</object>
    </recordCreates>

    <!-- CRITICAL: <start> element child order is STRICT per Salesforce schema -->
    <start>
        <!-- REQUIRED: Coordinates MUST come first -->
        <locationX>50</locationX>
        <locationY>0</locationY>

        <!-- Connector (only if an immediate element exists) -->
        <connector>
            <targetReference>ConsolidatedDecision</targetReference>
        </connector>

        <!-- Record trigger configuration -->
        <doesRequireRecordChangedToMeetCriteria>true</doesRequireRecordChangedToMeetCriteria>

        <!-- Choose ONE criteria style based on complexity -->

        <!-- A) Simple/short formula (< 3500 chars) -->
        <!-- CRITICAL: Use {!$Record.FieldAPIName__c} syntax, NEVER {!ID:...} -->
        <!-- CRITICAL: NO HTML encoding (&quot;, &#39;, <br>) -->
        <filterFormula>{!$Record.Status} = 'Qualified' AND {!$Record.Rating} = 'Hot'</filterFormula>

        <!-- OR B) Filters (for complex/long criteria > 3500 chars) -->
        <!-- Use this when filterFormula would exceed Salesforce's 4000 char limit -->
        <!--
        <filterLogic>1 AND 2</filterLogic>
        <filters>
            <field>FieldAPIName__c</field>
            <operator>EqualTo</operator>
            <value><stringValue>Value</stringValue></value>
        </filters>
        <filters>
            <field>AnotherField__c</field>
            <operator>NotEqualTo</operator>
            <value><booleanValue>false</booleanValue></value>
        </filters>
        -->

        <object>{{objectApiName}}</object>
        <recordTriggerType>CreateAndUpdate</recordTriggerType>
        <triggerType>RecordAfterSave</triggerType>
    </start>

    <status>Draft</status>
</Flow>
```

## Consolidation Instructions

1. **Analyze Input Workflows**: Parse each workflow's `triggerType`, `criteriaItems`, `actions`, and `workflowTimeTriggers`
2. **Identify Common Triggers**: Group workflows with compatible trigger types and objects
3. **Merge Decision Logic**: Convert all `criteriaItems` to Flow decision rules with proper `conditionLogic`
4. **Consolidate Actions**: Convert workflow `actions` to appropriate Flow elements:
   - `FieldUpdate` → `<recordUpdates>`
   - `Task` → `<recordCreates object="Task">`
   - `EmailAlert` → `<actionCalls actionType="emailSimple">`
5. **Generate Flow XML**: Create complete, deployable Flow XML based on the `recommendedFlows` count
6. **Preserve All Business Logic**: Ensure every workflow's criteria and actions are represented

## Output Requirements

**Return ONLY valid Flow XML** - no explanations, comments, or JSON analysis.

The XML must be:
- **Complete and deployable** - Ready for Salesforce deployment
- **Functionally equivalent** - Preserves all original workflow behavior
- **Properly consolidated** - Uses decision logic to handle multiple workflow patterns
- **Well-structured** - Valid XML syntax with proper element linking

**Critical**: Return the exact number of Flow XMLs specified by `recommendedFlows` in the analysis input.