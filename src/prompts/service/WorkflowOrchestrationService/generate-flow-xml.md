# Generate Flow XML from Workflow Rule

## Purpose
Generate complete, deployable Flow XML metadata from analyzed workflow rule components.

## Context
You are creating a record-triggered Flow that replaces a legacy Workflow Rule. The Flow must be functionally equivalent and follow Salesforce Flow XML standards.

## Input
- **Workflow Analysis**: JSON analysis from the workflow rule analysis
- **Flow Name**: Desired name for the new Flow
- **Flow Description**: Description of what the Flow does
- **API Version**: Salesforce API version to target (default: 59.0)

## Flow XML Generation Requirements

### 1. Flow Metadata Structure
Generate complete Flow XML with proper structure:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>59.0</apiVersion>
    <description>Flow Description</description>
    <label>Flow Label</label>
    <processMetadataValues>...</processMetadataValues>
    <processType>AutoLaunchedFlow</processType>
    <start>...</start>
    <!-- Flow elements -->
</Flow>
```

### 2. Trigger Configuration
Configure the record trigger properly:

**Before Save Triggers:**
```xml
<processMetadataValues>
    <name>ObjectType</name>
    <value>
        <stringValue>ObjectAPIName</stringValue>
    </value>
</processMetadataValues>
<processMetadataValues>
    <name>TriggerType</name>
    <value>
        <stringValue>RecordBeforeSave</stringValue>
    </value>
</processMetadataValues>
```

**After Save Triggers:**
- Use `RecordAfterSave` for field updates to other objects
- Use for email alerts, task creation, outbound messages

### 3. Flow Elements

**Decision Elements for Conditions:**
```xml
<decisions>
    <name>Check_Conditions</name>
    <label>Check Workflow Conditions</label>
    <locationX>X</locationX>
    <locationY>Y</locationY>
    <defaultConnectorLabel>Default</defaultConnectorLabel>
    <rules>
        <name>Condition_Met</name>
        <conditionLogic>AND</conditionLogic>
        <conditions>
            <leftValueReference>{!$Record.FieldName}</leftValueReference>
            <operator>EqualTo</operator>
            <rightValue>
                <stringValue>Value</stringValue>
            </rightValue>
        </conditions>
        <connector>
            <targetReference>Field_Update</targetReference>
        </connector>
        <label>Condition Met</label>
    </rules>
</decisions>
```

**Record Update Elements for Field Updates:**
```xml
<recordUpdates>
    <name>Update_Fields</name>
    <label>Update Record Fields</label>
    <locationX>200</locationX>
    <locationY>200</locationY>
    <inputAssignments>
        <field>FieldName__c</field>
        <value>
            <stringValue>New Value</stringValue>
        </value>
    </inputAssignments>
    <inputReference>$Record</inputReference>
    <connector>
        <targetReference>NextElement</targetReference>
    </connector>
</recordUpdates>
```

**Action Elements for Email/Tasks:**
```xml
<actionCalls>
    <name>Send_Email</name>
    <label>Send Email Alert</label>
    <locationX>X</locationX>
    <locationY>Y</locationY>
    <actionName>emailSimple</actionName>
    <actionType>emailSimple</actionType>
    <inputParameters>
        <name>emailBody</name>
        <value>
            <stringValue>Email body content</stringValue>
        </value>
    </inputParameters>
    <inputParameters>
        <name>emailSubject</name>
        <value>
            <stringValue>Email subject</stringValue>
        </value>
    </inputParameters>
    <inputParameters>
        <name>emailAddresses</name>
        <value>
            <stringValue>recipient@email.com</stringValue>
        </value>
    </inputParameters>
</actionCalls>
```

### 4. Coordinate System
Use proper Flow coordinates for visual layout:
- Start at (50, 0)
- Space elements 200-300 pixels apart vertically
- Center horizontally around 176-200px

### 5. Required Elements

**Start Element:**
```xml
<start>
    <locationX>50</locationX>
    <locationY>0</locationY>
    <connector>
        <targetReference>First_Element</targetReference>
    </connector>
    <object>ObjectAPIName</object>
    <recordTriggerType>CreateAndUpdate</recordTriggerType>
    <triggerType>RecordAfterSave</triggerType>
</start>
```

### DEPLOYMENT-TESTED WORKING TEMPLATE:
```xml
<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>59.0</apiVersion>
    <description>Brief description of Flow purpose</description>
    <label>Flow Name</label>
    <processType>AutoLaunchedFlow</processType>
    <start>
        <locationX>50</locationX>
        <locationY>50</locationY>
        <connector>
            <targetReference>CheckConditions</targetReference>
        </connector>
        <object>ObjectAPIName</object>
        <recordTriggerType>CreateAndUpdate</recordTriggerType>
        <triggerType>RecordAfterSave</triggerType>
    </start>
    <status>Draft</status>
</Flow>
```

**Simple Termination (NO endpoints):**
```xml
<screens>
    <name>endFlow</name>
    <label>End Flow</label>
    <locationX>350</locationX>
    <locationY>50</locationY>
</screens>
```

## Expected Output
Complete Flow XML file that:
1. ✅ **Is syntactically valid** and deployable
2. ✅ **Replicates workflow functionality** exactly
3. ✅ **Follows Flow best practices** for performance
4. ✅ **Includes proper error handling** where needed
5. ✅ **Has descriptive labels** and names
6. ✅ **DEPLOYS SUCCESSFULLY via Tooling API** (critical requirement)

## Validation Requirements
The generated Flow XML must:
- Pass Salesforce metadata validation
- Handle all workflow rule conditions correctly
- Maintain the same trigger timing as the original workflow
- Include all field updates, emails, and tasks
- Use proper data types and references
- **Deploy without errors via Salesforce Tooling API**

## CRITICAL WORKFLOW ACTION CONVERSION REQUIREMENTS

### 🚨 MANDATORY: Convert ALL Actions from Workflow JSON

When you receive workflow JSON data with `fullMetadata.actions[]`, you MUST convert EVERY action:

**Action Type Mapping:**
- `"type": "FieldUpdate"` → Use `<assignments>` elements with field assignments
- `"type": "Alert"` → Use `<actionCalls>` with `emailSimple` actionType
- `"type": "Task"` → Use `<actionCalls>` with task creation
- `"type": "OutboundMessage"` → Use `<actionCalls>` with HTTP callout

**EXAMPLE - FieldUpdate Action Conversion:**
```xml
<recordUpdates>
    <name>Action_Name_From_JSON</name>
    <label>Action Name From JSON</label>
    <locationX>200</locationX>
    <locationY>200</locationY>
    <inputAssignments>
        <field>FieldName__c</field>
        <value>
            <stringValue>Updated Value</stringValue>
        </value>
    </inputAssignments>
    <inputReference>$Record</inputReference>
    <connector>
        <targetReference>NextElement</targetReference>
    </connector>
</recordUpdates>
```

**EXAMPLE - Email Alert Action Conversion:**
```xml
<actionCalls>
    <name>Alert_Name_From_JSON</name>
    <label>Alert Name From JSON</label>
    <locationX>200</locationX>
    <locationY>300</locationY>
    <actionName>emailSimple</actionName>
    <actionType>emailSimple</actionType>
    <inputParameters>
        <name>emailBody</name>
        <value>
            <stringValue>Email notification body</stringValue>
        </value>
    </inputParameters>
    <inputParameters>
        <name>emailSubject</name>
        <value>
            <stringValue>Email notification subject</stringValue>
        </value>
    </inputParameters>
    <connector>
        <targetReference>NextElement</targetReference>
    </connector>
</actionCalls>
```

### 🚨 MANDATORY: Include processType Element

**ALWAYS include processType in your Flow XML:**
```xml
<processType>AutoLaunchedFlow</processType>
```

## COMPREHENSIVE WORKFLOW → FLOW MAPPING GUIDE

### 🧠 DEEP FLOW XML UNDERSTANDING REQUIRED

**You MUST understand these Flow XML fundamentals:**

1. **Flow Structure Hierarchy:**
   ```xml
   <Flow xmlns="http://soap.sforce.com/2006/04/metadata">
     <apiVersion>59.0</apiVersion>
     <description>...</description>
     <label>...</label>
     <processType>AutoLaunchedFlow</processType>
     <start>...</start>          <!-- Entry point with trigger -->
     <decisions>...</decisions>   <!-- Workflow criteria → Flow conditions -->
     <assignments>...</assignments> <!-- FieldUpdate → Record field updates -->
     <actionCalls>...</actionCalls> <!-- Alert/Task/Outbound → Actions -->
     <status>Draft</status>
   </Flow>
   ```

2. **Element Connection Pattern:**
   - `<start>` → `<decisions>` → `<assignments>` or `<actionCalls>` → end
   - Each element connects via `<connector><targetReference>`
   - Elements need unique names and proper coordinates

### 🎯 PRECISE WORKFLOW ACTION MAPPING

**WORKFLOW RULE TO CONVERT:**
```json
{{workflowData}}
```

**Example JSON Structure Format:**
```json
{
  "criteriaItems": [{"field": "Lead.Status", "operation": "equals", "value": "New"}],
  "workflowActionReferences": [{"type": "FieldUpdate", "name": "Update_Status"}],
  "detailedFieldUpdates": [
    {
      "name": "Update_Status",
      "field": "Status", 
      "operation": "LiteralValue",
      "literalValue": "Qualified"
    }
  ],
  "workflowTimeTriggers": [/* scheduled actions */]
}
```

### 🔄 MANDATORY ACTION TYPE CONVERSIONS

#### **1. FIELD UPDATES → RECORD UPDATES**
**Input:** `detailedFieldUpdates[]` array
**Output:** `<recordUpdates>` elements

```xml
<recordUpdates>
    <name>Update_{FieldName}</name>
    <label>Update {FieldName}</label>
    <locationX>200</locationX>
    <locationY>200</locationY>
    <inputAssignments>
        <field>{FieldAPIName}</field>
        <value>
            <stringValue>{literalValue}</stringValue>
        </value>
    </inputAssignments>
    <inputReference>$Record</inputReference>
    <connector>
        <targetReference>NextElement</targetReference>
    </connector>
</recordUpdates>
```

#### **2. EMAIL ALERTS → EMAIL ACTION CALLS**
**Input:** Email alert references with template info
**Output:** `<actionCalls>` with `emailSimple`

```xml
<actionCalls>
    <name>Send_{AlertName}</name>
    <label>Send {AlertName}</label>
    <locationX>200</locationX>
    <locationY>300</locationY>
    <actionName>emailSimple</actionName>
    <actionType>emailSimple</actionType>
    <inputParameters>
        <name>emailAddresses</name>
        <value>
            <stringValue>{recipientEmail}</stringValue>
        </value>
    </inputParameters>
    <connector>
        <targetReference>NextElement</targetReference>
    </connector>
</actionCalls>
```

#### **3. TASKS → CREATE RECORD ACTION CALLS**
**Input:** Task references with assignee/subject
**Output:** `<actionCalls>` with record creation

```xml
<actionCalls>
    <name>Create_{TaskName}</name>
    <label>Create {TaskName}</label>
    <locationX>200</locationX>
    <locationY>400</locationY>
    <actionName>NewTask</actionName>
    <actionType>apex</actionType>
    <inputParameters>
        <name>Subject</name>
        <value>
            <stringValue>{taskSubject}</stringValue>
        </value>
    </inputParameters>
    <connector>
        <targetReference>NextElement</targetReference>
    </connector>
</actionCalls>
```

### ⏰ TIME-DEPENDENT ACTIONS → SCHEDULED PATHS

**Input:** `workflowTimeTriggers[]` with delay and actions
**Output:** Flow with `<scheduledPaths>` elements

```xml
<scheduledPaths>
    <name>Scheduled_{TriggerName}</name>
    <label>Scheduled {TriggerName}</label>
    <offsetNumber>{timeLength}</offsetNumber>
    <offsetUnit>{timeUnit}</offsetUnit>
    <connector>
        <targetReference>{TimedActionElement}</targetReference>
    </connector>
</scheduledPaths>
```

### 📐 COORDINATE SYSTEM & LAYOUT

**Consistent Element Positioning:**
- `<start>`: (50, 50)
- `<decisions>`: (200, 200) 
- `<assignments>`: (400, 200)
- `<actionCalls>`: (400, 350)
- Space elements 150-200 pixels apart

### 🔧 CRITERIA → DECISION CONVERSION

**Workflow criteriaItems → Flow decision conditions:**

```xml
<decisions>
    <name>Check_Criteria</name>
    <label>Check Workflow Criteria</label>
    <locationX>200</locationX>
    <locationY>200</locationY>
    <defaultConnectorLabel>Default Outcome</defaultConnectorLabel>
    <rules>
        <name>Criteria_Met</name>
        <conditionLogic>AND</conditionLogic>
        <conditions>
            <leftValueReference>{!$Record.{FieldAPI}}</leftValueReference>
            <operator>EqualTo</operator>
            <rightValue>
                <stringValue>{criteriaValue}</stringValue>
            </rightValue>
        </conditions>
        <connector>
            <targetReference>ActionElement</targetReference>
        </connector>
        <label>Criteria Met</label>
    </rules>
</decisions>
```

## EXECUTION INSTRUCTIONS

1. **ANALYZE INPUT:** Count all actions in `detailedFieldUpdates[]`, `detailedEmailAlerts[]`, etc.
2. **MAP ACTIONS:** Convert each detailed action to precise Flow element using patterns above
3. **BUILD STRUCTURE:** Create complete Flow XML with proper element hierarchy
4. **CONNECT ELEMENTS:** Ensure proper `<connector><targetReference>` chains
5. **VALIDATE:** Verify every workflow action becomes a Flow element
6. **FINALIZE:** Include all required metadata and proper coordinates

**CRITICAL SUCCESS CRITERIA:**
- ✅ Every workflow action = 1 Flow element
- ✅ All field updates use exact field names from `detailedFieldUpdates[]`
- ✅ All elements properly connected with valid references
- ✅ Flow XML is deployable (no ID fields, status=Draft)
- ✅ Consistent coordinate positioning

---

## DYNAMIC WORKFLOW CONVERSION INSTRUCTIONS

You are an expert Salesforce Flow developer. Generate ONLY complete, valid Flow XML without any explanations, markdown, or comments. 

**MANDATORY**: The XML must start with `<?xml version="1.0" encoding="UTF-8"?>` and include the complete Flow wrapper with ALL required elements: namespace declaration, apiVersion, processType, label, start, and status.

**WORKFLOW RULE TO CONVERT:**
```json
{{workflowData}}
```

**CONVERSION REQUIREMENTS:**
- Must be a record-triggered Flow (processType: AutoLaunchedFlow)
- Object: Extract from workflowData.objectApiName
- Trigger: Convert triggerType (onCreateOrTriggeringUpdate → CreateAndUpdate)
- Status: Convert active flag (true → Active, false → Draft)

**FORMULA CRITERIA HANDLING:**
If workflowData contains formula field, convert complex nested AND/OR logic:

For formulas like:
```
AND(
  X48_Hour_Notification__c = TRUE,
  OR(
    General_Manager__r.UserRole.Name = 'Role1',
    General_Manager__r.UserRole.Name = 'Role2'
  )
)
```

Create separate decision rules for EACH role that includes ALL conditions:
- Rule 1 (conditionLogic="and"): Check notification flag AND Role1
- Rule 2 (conditionLogic="and"): Check notification flag AND Role2  
- Rules are evaluated as OR between them in Flow

**SIMPLE CRITERIA HANDLING:**
If workflowData contains criteriaItems array, convert to standard decision conditions with proper operators and field references.

**ACTION HANDLING:**
- If workflowData.actions is empty: Create decision-only Flow with terminator
- If workflowData.actions has items: Create appropriate Flow elements (assignments, actionCalls)
- Use recordUpdates with inputAssignments for field updates
- Include proper field assignments and value references

**FIELD UPDATE EXAMPLE:**
```xml
<recordUpdates>
    <name>Update_Target_Field</name>
    <label>Update Target Field</label>
    <inputAssignments>
        <field>Target_Field__c</field>
        <value>
            <elementReference>$Record.Source_Field__c</elementReference>
        </value>
    </inputAssignments>
    <inputReference>$Record</inputReference>
</recordUpdates>
```

**CRITICAL REQUIREMENTS:**
- **ALWAYS start with complete Flow XML structure** including XML declaration and namespace
- **ALWAYS include ALL required elements**: apiVersion, processType, label, start, status
- Handle related object field references (General_Manager__r.UserRole.Name)
- Use correct Flow syntax for all data types (booleanValue, stringValue)
- If no actions, Flow should end with terminator element
- Convert workflow boolean logic to proper Flow conditionLogic
- Generate ONLY complete valid XML, no text before or after

**MANDATORY COMPLETE FLOW STRUCTURE:**
```xml
<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>59.0</apiVersion>
    <label>Flow Name Here</label>
    <processType>AutoLaunchedFlow</processType>
    <start>
        <locationX>50</locationX>
        <locationY>0</locationY>
        <connector>
            <targetReference>NextElement</targetReference>
        </connector>
        <object>ObjectAPIName</object>
        <recordTriggerType>CreateAndUpdate</recordTriggerType>
        <triggerType>RecordAfterSave</triggerType>
    </start>
    <status>Draft</status>
    <!-- Your Flow elements go here -->
</Flow>
```

**FINAL INSTRUCTION: Generate ONLY the complete Flow XML above, with the workflow data from {{workflowData}} properly converted. Do NOT return JSON, explanations, or examples - ONLY the complete Flow XML starting with <?xml version="1.0" encoding="UTF-8"?>**