# Salesforce Workflow Action Types - Complete Metadata Reference

**Date:** October 3, 2025
**Purpose:** Define complete metadata requirements for ALL workflow action types

---

## Overview

Salesforce Workflows support **4 primary action types**:

1. **FieldUpdate** - Update field values on records
2. **Alert** - Send email notifications
3. **Task** - Create tasks assigned to users/queues
4. **OutboundMessage** - Send data to external systems via HTTP

Each action type requires specific metadata fetched via `metadata.read('Workflow{Type}', [names])`.

---

## 1. FieldUpdate Actions

### Metadata Type: `WorkflowFieldUpdate`

### Fields Retrieved:
```javascript
{
  fullName: "string",              // Action API name
  field: "string",                 // CRITICAL: Field API name (e.g., "Convert_Button_Active__c")
  literalValue: "string|boolean",  // Static value (mutually exclusive with formula)
  formula: "string",               // Formula expression (mutually exclusive with literalValue)
  name: "string",                  // Display name
  notifyAssignee: "boolean",       // Notify record owner of change
  operation: "string",             // Literal | Formula | LookupValue | Null
  protected: "boolean",            // Protected component
  reevaluateOnChange: "boolean"    // Re-evaluate workflow rules on field change
}
```

### Enriched Action Structure:
```javascript
{
  name: "Activate_Convert_Button",
  type: "FieldUpdate",
  // ENRICHED FIELDS:
  field: "Convert_Button_Active__c",     // ← From WorkflowFieldUpdate
  literalValue: "true",                  // ← From WorkflowFieldUpdate
  formula: null,                         // ← From WorkflowFieldUpdate
  reevaluateOnChange: false              // ← From WorkflowFieldUpdate
}
```

### Flow XML Conversion:
```xml
<recordUpdates>
    <name>{{action.name}}</name>
    <label>{{humanize(action.name)}}</label>
    <locationX>176</locationX>
    <locationY>335</locationY>
    <inputAssignments>
        <field>{{action.field}}</field>  <!-- EXACT copy from metadata -->
        <value>
            <booleanValue>{{action.literalValue}}</booleanValue>  <!-- or stringValue, numberValue -->
        </value>
    </inputAssignments>
    <object>{{workflow.TableEnumOrId}}</object>
    <inputReference>$Record</inputReference>
</recordUpdates>
```

### Critical Rules:
- ✅ **ALWAYS use `field` value EXACTLY** - no transformation
- ✅ **Choose `literalValue` OR `formula`** - never both
- ✅ **Type coercion**: `"true"` → `<booleanValue>true</booleanValue>`

---

## 2. Alert (Email) Actions

### Metadata Type: `WorkflowAlert`

### Fields Retrieved:
```javascript
{
  fullName: "string",                    // Action API name
  description: "string",                 // Alert description
  protected: "boolean",                  // Protected component
  recipients: [                          // Email recipients
    {
      field: "string",                   // Field reference (e.g., "OwnerId")
      type: "string",                    // owner | creator | accountOwner | opportunityOwner | user | group | role | email
      recipient: "string"                // User/Group/Role ID or email address
    }
  ],
  senderAddress: "string",               // Sender email (optional)
  senderType: "string",                  // CurrentUser | OrgWideEmailAddress | DefaultWorkflowUser
  template: "string",                    // Email template API name
  ccEmails: "string"                     // Comma-separated CC emails
}
```

### Enriched Action Structure:
```javascript
{
  name: "Send_Qualification_Alert",
  type: "Alert",
  // ENRICHED FIELDS:
  recipients: [                          // ← From WorkflowAlert
    {
      type: "owner",
      field: "OwnerId"
    },
    {
      type: "email",
      recipient: "sales@company.com"
    }
  ],
  template: "Lead_Qualified_Email",      // ← From WorkflowAlert
  description: "Notify owner of qualification",  // ← From WorkflowAlert
  ccEmails: "manager@company.com",       // ← From WorkflowAlert
  senderType: "CurrentUser"              // ← From WorkflowAlert
}
```

### Flow XML Conversion:
```xml
<actionCalls>
    <name>{{action.name}}</name>
    <label>{{humanize(action.name)}}</label>
    <locationX>176</locationX>
    <locationY>134</locationY>
    <actionName>{{action.template}}</actionName>  <!-- Email template name -->
    <actionType>emailAlert</actionType>
    <flowTransactionModel>CurrentTransaction</flowTransactionModel>
    <inputParameters>
        <name>SObjectRowId</name>
        <value>
            <elementReference>$Record.Id</elementReference>
        </value>
    </inputParameters>
    <!-- Recipients handled by email template -->
</actionCalls>
```

### Critical Rules:
- ✅ **Use `template` value** for email template reference
- ✅ **Recipients** may be field-based (`OwnerId`) or literal emails
- ✅ **senderType** determines who email appears from

---

## 3. Task Actions

### Metadata Type: `WorkflowTask`

### Fields Retrieved:
```javascript
{
  fullName: "string",                    // Action API name
  assignedTo: "string",                  // User/Queue/Role ID
  assignedToType: "string",              // user | role | opportunityTeam | accountTeam | owner | creator | accountOwner | partnerUser
  description: "string",                 // Task description/comments
  dueDateOffset: "number",               // Days from trigger date (can be negative)
  notifyAssignee: "boolean",             // Send notification to assignee
  offsetFromField: "string",             // Date field to offset from (e.g., "CloseDate")
  priority: "string",                    // High | Normal | Low
  protected: "boolean",                  // Protected component
  status: "string",                      // Not Started | In Progress | Completed | etc.
  subject: "string"                      // Task subject line
}
```

### Enriched Action Structure:
```javascript
{
  name: "Follow_Up_Task_24_Hours",
  type: "Task",
  // ENRICHED FIELDS:
  assignedTo: "00560000001abc",          // ← From WorkflowTask (User ID)
  assignedToType: "user",                // ← From WorkflowTask
  subject: "Follow up on qualified lead",  // ← From WorkflowTask
  status: "Not Started",                 // ← From WorkflowTask
  priority: "High",                      // ← From WorkflowTask
  offsetFromField: "CreatedDate",        // ← From WorkflowTask
  dueDateOffset: 1,                      // ← From WorkflowTask (1 day after created)
  description: "Contact lead within 24 hours of qualification"  // ← From WorkflowTask
}
```

### Flow XML Conversion:
```xml
<actionCalls>
    <name>{{action.name}}</name>
    <label>{{humanize(action.name)}}</label>
    <locationX>176</locationX>
    <locationY>134</locationY>
    <actionName>NewTask</actionName>
    <actionType>quickAction</actionType>
    <flowTransactionModel>CurrentTransaction</flowTransactionModel>
    <inputParameters>
        <name>Subject</name>
        <value>
            <stringValue>{{action.subject}}</stringValue>
        </value>
    </inputParameters>
    <inputParameters>
        <name>Status</name>
        <value>
            <stringValue>{{action.status}}</stringValue>
        </value>
    </inputParameters>
    <inputParameters>
        <name>Priority</name>
        <value>
            <stringValue>{{action.priority}}</stringValue>
        </value>
    </inputParameters>
    <inputParameters>
        <name>OwnerId</name>
        <value>
            <stringValue>{{action.assignedTo}}</stringValue>  <!-- or elementReference if field-based -->
        </value>
    </inputParameters>
    <inputParameters>
        <name>ActivityDate</name>
        <value>
            <elementReference>{{calculateDueDate(action.offsetFromField, action.dueDateOffset)}}</elementReference>
        </value>
    </inputParameters>
</actionCalls>
```

### Critical Rules:
- ✅ **assignedToType** determines how to interpret `assignedTo` (user ID vs. field reference)
- ✅ **dueDateOffset** can be negative (task due before trigger date)
- ✅ **offsetFromField** specifies which date field to calculate from

---

## 4. OutboundMessage Actions

### Metadata Type: `WorkflowOutboundMessage`

### Fields Retrieved:
```javascript
{
  fullName: "string",                    // Action API name
  apiVersion: "number",                  // Salesforce API version
  description: "string",                 // Message description
  endpointUrl: "string",                 // HTTP endpoint URL
  fields: ["string"],                    // Array of field API names to include
  includeSessionId: "boolean",           // Include session ID in message
  integrationUser: "string",             // User context for sending
  name: "string",                        // Display name
  protected: "boolean",                  // Protected component
  useDeadLetterQueue: "boolean"          // Retry failed messages
}
```

### Enriched Action Structure:
```javascript
{
  name: "Send_To_External_System",
  type: "OutboundMessage",
  // ENRICHED FIELDS:
  endpointUrl: "https://api.external.com/webhook",  // ← From WorkflowOutboundMessage
  description: "Send lead data to CRM",   // ← From WorkflowOutboundMessage
  integrationUser: "integration@company.com",  // ← From WorkflowOutboundMessage
  fields: ["Id", "FirstName", "LastName", "Email"],  // ← From WorkflowOutboundMessage
  includeSessionId: true                  // ← From WorkflowOutboundMessage
}
```

### Flow XML Conversion:
**Note:** Outbound Messages cannot be directly converted to Flow. Recommended approach:

```xml
<!-- ARCHITECTURAL GUIDANCE:
     Original workflow had outbound message action.

     Outbound Messages are NOT supported in Flows.

     RECOMMENDED IMPLEMENTATION:
     1. Use Platform Event instead:
        - Create Platform Event with same fields
        - Publish event from Flow
        - Subscribe to event with Apex/Integration

     2. Or use HTTP Callout Action:
        - Create Apex class with @InvocableMethod
        - Make HTTP POST to {{action.endpointUrl}}
        - Include fields: {{action.fields.join(', ')}}

     Fields to send:
     {{#each action.fields}}
     - {{this}}
     {{/each}}

     Endpoint: {{action.endpointUrl}}
-->

<actionCalls>
    <name>{{action.name}}_Apex_Callout</name>
    <label>{{humanize(action.name)}}</label>
    <locationX>176</locationX>
    <locationY>134</locationY>
    <actionName>SendOutboundMessage</actionName>  <!-- Custom Apex invocable -->
    <actionType>apex</actionType>
    <flowTransactionModel>CurrentTransaction</flowTransactionModel>
    <inputParameters>
        <name>recordId</name>
        <value>
            <elementReference>$Record.Id</elementReference>
        </value>
    </inputParameters>
    <inputParameters>
        <name>endpointUrl</name>
        <value>
            <stringValue>{{action.endpointUrl}}</stringValue>
        </value>
    </inputParameters>
</actionCalls>
```

### Critical Rules:
- ⚠️ **OutboundMessages are NOT directly supported in Flows**
- ✅ **Use Platform Events** or **Custom Apex Callout** instead
- ✅ **Document the conversion** - add architectural guidance in Flow
- ✅ **Preserve endpoint URL and fields** for manual implementation

---

## Metadata Fetch Summary

### Batch Fetch Strategy:

```javascript
// Extract action names by type
const actionsByType = {
  FieldUpdate: new Set(),      // → metadata.read('WorkflowFieldUpdate', names)
  Alert: new Set(),            // → metadata.read('WorkflowAlert', names)
  Task: new Set(),             // → metadata.read('WorkflowTask', names)
  OutboundMessage: new Set()   // → metadata.read('WorkflowOutboundMessage', names)
};

workflows.forEach(wf => {
  wf.actions.forEach(action => {
    if (actionsByType[action.type]) {
      actionsByType[action.type].add(action.name);
    }
  });
});

// Fetch each type in batches of 10
for (const [type, names] of Object.entries(actionsByType)) {
  if (names.size === 0) continue;

  const metadataType = `Workflow${type}`;  // e.g., WorkflowFieldUpdate
  const nameArray = Array.from(names);

  for (let i = 0; i < nameArray.length; i += 10) {
    const chunk = nameArray.slice(i, i + 10);
    const results = await connection.metadata.read(metadataType, chunk);
    // Store results in actionMetadata[name] = result
  }
}
```

### Enrichment Application:

```javascript
for (const action of workflow.actions) {
  const meta = actionMetadata[action.name];

  switch (action.type) {
    case 'FieldUpdate':
      enrichedAction = {
        ...action,
        field: meta.field,
        literalValue: meta.literalValue,
        formula: meta.formula
      };
      break;

    case 'Alert':
      enrichedAction = {
        ...action,
        recipients: meta.recipients,
        template: meta.template,
        description: meta.description
      };
      break;

    case 'Task':
      enrichedAction = {
        ...action,
        assignedTo: meta.assignedTo,
        subject: meta.subject,
        status: meta.status,
        priority: meta.priority,
        dueDateOffset: meta.dueDateOffset
      };
      break;

    case 'OutboundMessage':
      enrichedAction = {
        ...action,
        endpointUrl: meta.endpointUrl,
        fields: meta.fields,
        description: meta.description
      };
      break;
  }
}
```

---

## Golden Test Requirements

### One Golden Test Per Action Type:

1. **FieldUpdate Test**
   - Workflow with literal value field update
   - Workflow with formula field update
   - Verify exact field name in Flow XML

2. **Alert Test**
   - Workflow with email alert to owner
   - Workflow with email alert to specific users
   - Verify template reference in Flow XML

3. **Task Test**
   - Workflow with task assigned to user
   - Workflow with task assigned to queue
   - Verify due date calculation in Flow XML

4. **OutboundMessage Test**
   - Workflow with outbound message
   - Verify architectural guidance comment in Flow XML
   - Verify endpoint URL preserved

---

## Prompt Template Updates

### Each action type needs explicit extraction rules:

```markdown
[EXTRACTION-RULES]

**FieldUpdate Actions:**
```javascript
if (action.type === "FieldUpdate") {
  const fieldName = actionMetadata[action.name].field;     // EXACT field API name
  const value = actionMetadata[action.name].literalValue;  // or formula
  // Generate <recordUpdates> with <field>{{fieldName}}</field>
}
```

**Alert Actions:**
```javascript
if (action.type === "Alert") {
  const template = actionMetadata[action.name].template;   // Email template
  const recipients = actionMetadata[action.name].recipients;
  // Generate <actionCalls> with <actionName>{{template}}</actionName>
}
```

**Task Actions:**
```javascript
if (action.type === "Task") {
  const subject = actionMetadata[action.name].subject;
  const assignedTo = actionMetadata[action.name].assignedTo;
  const dueDate = calculateDueDate(
    actionMetadata[action.name].offsetFromField,
    actionMetadata[action.name].dueDateOffset
  );
  // Generate <actionCalls> for task creation
}
```

**OutboundMessage Actions:**
```javascript
if (action.type === "OutboundMessage") {
  const endpoint = actionMetadata[action.name].endpointUrl;
  const fields = actionMetadata[action.name].fields;
  // Generate architectural guidance comment (not directly convertible)
}
```
[/EXTRACTION-RULES]
```

---

## Testing Checklist

### Pre-Deployment Validation:

- [ ] Discovery enriches ALL 4 action types (FieldUpdate, Alert, Task, OutboundMessage)
- [ ] Each action type has complete metadata fields
- [ ] FieldUpdate actions have `field`, `literalValue`, `formula`
- [ ] Alert actions have `template`, `recipients`, `description`
- [ ] Task actions have `subject`, `assignedTo`, `dueDateOffset`, `priority`, `status`
- [ ] OutboundMessage actions have `endpointUrl`, `fields`, `description`
- [ ] Golden test exists for each action type
- [ ] Flow XML generation handles all action types
- [ ] Prompt template has extraction rules for all action types

---

## Implementation Status

### Completed:
- [x] Updated `enrichWorkflowsWithFieldUpdates` to `enrichWorkflowsWithActionDetails`
- [x] Fetch WorkflowFieldUpdate metadata (batched, limit 10)
- [x] Fetch WorkflowAlert metadata (batched, limit 10)
- [x] Fetch WorkflowTask metadata (batched, limit 10)
- [x] Fetch WorkflowOutboundMessage metadata (batched, limit 10)
- [x] Enrich actions with type-specific metadata

### In Progress:
- [ ] Test discovery with workflows containing all action types
- [ ] Document metadata fields for each type (this file)
- [ ] Update prompt templates for Alert, Task, OutboundMessage

### Pending:
- [ ] Create golden test for FieldUpdate (literal value)
- [ ] Create golden test for FieldUpdate (formula)
- [ ] Create golden test for Alert
- [ ] Create golden test for Task
- [ ] Create golden test for OutboundMessage
- [ ] Update Flow XML generation prompt with all action types
- [ ] Add validation rules for each action type

---

**End of Document**
