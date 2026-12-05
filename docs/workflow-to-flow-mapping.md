# Workflow Rule to Flow Conversion Mapping

## Complete Metadata Requirements

### 1. Workflow Rule Trigger Configuration
**Workflow Rule Metadata Fields:**
- `TableEnumOrId` → Flow: `object`
- `Name` → Flow: `label`
- `Description` → Flow: `description`
- `Metadata.active` → Flow: `status` (Active/Draft)
- `Metadata.triggerType` → Flow trigger configuration:
  - `onCreateOnly` → `recordTriggerType: Create`
  - `onCreateOrTriggeringUpdate` → `recordTriggerType: CreateAndUpdate`
  - `onAllChanges` → `recordTriggerType: Update`

### 2. Rule Criteria (Entry Conditions)
**Workflow Rule Metadata:**
- `Metadata.formula` → Flow: Formula-based decision
- `Metadata.criteriaItems` → Flow: Decision conditions
  - `field` → `leftValueReference`
  - `operation` → `operator`
  - `value` → `rightValue`
- `Metadata.booleanFilter` → Flow: `conditionLogic`

### 3. Time-Dependent Actions
**Workflow Rule Metadata:**
- `Metadata.workflowTimeTriggers[]`:
  - `offsetFromField` → Flow: `scheduledPaths.recordField`
  - `timeLength` → Flow: `scheduledPaths.offsetNumber`
  - `workflowTimeTriggerUnit` → Flow: `scheduledPaths.offsetUnit`
  - `actions` → Flow: Actions within scheduled path

### 4. Immediate Actions

#### 4.1 Field Updates
**Workflow Metadata:**
- `Metadata.workflowFieldUpdates[]`:
  - `field` → Flow: `recordUpdates.inputAssignments.field`
  - `formula` → Flow: Formula resource + assignment
  - `literalValue` → Flow: Direct value assignment
  - `lookupValue` → Flow: Lookup reference
  - `notifyAssignee` → Flow: Additional email action
  - `operation` → Flow: Assignment type
  - `reevaluateOnChange` → Flow: Transaction control

**Flow Equivalent:**
```xml
<recordUpdates>
    <inputAssignments>
        <field>{field}</field>
        <value>
            <stringValue>{literalValue}</stringValue>
            <!-- or -->
            <elementReference>{formula}</elementReference>
        </value>
    </inputAssignments>
</recordUpdates>
```

#### 4.2 Email Alerts
**Workflow Metadata:**
- `Metadata.workflowAlerts[]`:
  - `template` → Flow: Email template ID
  - `recipients` → Flow: Email recipients
  - `senderType` → Flow: Sender configuration
  - `senderAddress` → Flow: From address

**Flow Equivalent:**
```xml
<actionCalls>
    <actionName>emailAlert</actionName>
    <actionType>emailAlert</actionType>
    <inputParameters>
        <name>emailAlertId</name>
        <value>
            <stringValue>{alertId}</stringValue>
        </value>
    </inputParameters>
</actionCalls>
```

#### 4.3 Tasks
**Workflow Metadata:**
- `Metadata.workflowTasks[]`:
  - `subject` → Flow: `Task.Subject`
  - `assignedTo` → Flow: `Task.OwnerId`
  - `dueDateOffset` → Flow: Calculate `ActivityDate`
  - `notifyAssignee` → Flow: Additional notification
  - `priority` → Flow: `Task.Priority`
  - `status` → Flow: `Task.Status`
  - `description` → Flow: `Task.Description`

**Flow Equivalent:**
```xml
<recordCreates>
    <object>Task</object>
    <inputAssignments>
        <field>Subject</field>
        <value><stringValue>{subject}</stringValue></value>
    </inputAssignments>
    <inputAssignments>
        <field>WhatId</field>
        <value><elementReference>$Record.Id</elementReference></value>
    </inputAssignments>
</recordCreates>
```

#### 4.4 Outbound Messages
**Workflow Metadata:**
- `Metadata.workflowOutboundMessages[]`:
  - `endpointUrl` → Flow: External Service endpoint
  - `fields` → Flow: JSON body construction
  - `includeSessionId` → Flow: Header parameters
  - `integrationUser` → Flow: Named Credential
  - `name` → Flow: Action name
  - `useDeadLetterQueue` → Flow: Error handling

**Flow Equivalent (Using External Services):**
```xml
<actionCalls>
    <actionName>ExternalService.{ServiceName}</actionName>
    <actionType>externalService</actionType>
    <inputParameters>
        <name>endpoint</name>
        <value><stringValue>{endpointUrl}</stringValue></value>
    </inputParameters>
    <inputParameters>
        <name>body</name>
        <value><stringValue>{jsonBody}</stringValue></value>
    </inputParameters>
</actionCalls>
```

**Alternative (Using Platform Events):**
```xml
<recordCreates>
    <object>OutboundEvent__e</object>
    <inputAssignments>
        <field>Endpoint__c</field>
        <value><stringValue>{endpointUrl}</stringValue></value>
    </inputAssignments>
    <inputAssignments>
        <field>Payload__c</field>
        <value><stringValue>{jsonPayload}</stringValue></value>
    </inputAssignments>
</recordCreates>
```

### 5. Complex Workflow Features

#### 5.1 Cross-Object Field Updates
**Workflow:** Updates parent/child records
**Flow:** Use Get Records + Update Records elements

#### 5.2 Multiple Rule Criteria
**Workflow:** OR/AND logic in criteria
**Flow:** Decision element with multiple rules

#### 5.3 Recursive Updates
**Workflow:** `reevaluateOnChange`
**Flow:** Loop elements with proper exit conditions

### 6. Additional Flow Requirements

#### Required Elements for Valid Flow:
1. **Proper Connections**: All elements must have connectors
2. **Variables**: Define all referenced variables
3. **Formulas**: Create formula resources for calculations
4. **Error Handling**: Add fault paths for DML operations
5. **Transaction Control**: Set `flowTransactionModel`

#### Flow-Specific Enhancements:
1. **Bulkification**: Use collection variables for bulk operations
2. **Governor Limits**: Add checks for SOQL/DML limits
3. **Error Messages**: User-friendly error handling
4. **Debug Info**: Add debug log entries

### 7. Metadata Query Requirements

To capture ALL necessary metadata for conversion:

```javascript
// Complete Workflow Rule Query
const workflowRules = await connection.tooling.query(`
  SELECT Id, Name, TableEnumOrId, Description, 
         CreatedDate, LastModifiedDate, 
         FullName, Metadata
  FROM WorkflowRule 
  WHERE TableEnumOrId = '${objectName}'
`);

// For each rule, parse Metadata to get:
const metadata = rule.Metadata;
const completeData = {
  // Basic Info
  name: rule.Name,
  object: rule.TableEnumOrId,
  active: metadata.active,
  
  // Trigger Configuration
  triggerType: metadata.triggerType,
  formula: metadata.formula,
  criteriaItems: metadata.criteriaItems,
  booleanFilter: metadata.booleanFilter,
  
  // Actions (Immediate)
  fieldUpdates: metadata.workflowFieldUpdates || [],
  emailAlerts: metadata.workflowAlerts || [],
  tasks: metadata.workflowTasks || [],
  outboundMessages: metadata.workflowOutboundMessages || [],
  
  // Time-Dependent Actions
  timeTriggers: metadata.workflowTimeTriggers || [],
  
  // Each time trigger contains:
  // - offsetFromField
  // - timeLength  
  // - workflowTimeTriggerUnit
  // - actions (array of field updates, alerts, tasks, outbound)
};
```

### 8. Conversion Challenges & Solutions

| Challenge | Solution |
|-----------|----------|
| Outbound Messages | Use External Services or Platform Events |
| Email Templates | Reference existing templates or create inline |
| Time-Based Actions | Use Scheduled Paths in Flow |
| Cross-Object Updates | Use Get Records + Update Records |
| Formula Fields | Create Formula Resources in Flow |
| Approval Processes | Use Approval Process action in Flow |
| Record Type Changes | Use Decision + Assignment elements |

### 9. Testing Requirements

Before marking a converted Flow as Active:
1. Test all trigger scenarios
2. Verify field updates work correctly
3. Confirm emails are sent
4. Test time-based actions (use debug)
5. Verify outbound messages/webhooks
6. Check bulk operation handling
7. Test error scenarios