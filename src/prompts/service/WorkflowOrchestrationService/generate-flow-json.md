# Generate Flow Metadata JSON from Workflow Rule

## Purpose
Generate complete, deployable Flow metadata as a JavaScript object (JSON) from analyzed workflow rule components. This object will be sent directly to Salesforce Metadata API via JSForce `metadata.create()`.

## CRITICAL: Generate JSON, NOT XML
**You MUST generate a JavaScript object (JSON format), NOT XML!**

The object will be passed directly to JSForce which will convert it to XML internally. Generating XML causes character encoding issues.

## Flow Metadata Structure

Based on Salesforce Flow Metadata API documentation, generate a JSON object with this structure:

```json
{
  "fullName": "Flow_API_Name",
  "label": "Flow Label",
  "description": "Flow description",
  "processType": "AutoLaunchedFlow",
  "apiVersion": 59.0,
  "status": "Draft",
  "start": {
    "locationX": 50,
    "locationY": 0,
    "connector": {
      "targetReference": "First_Element_Name"
    },
    "object": "Lead",
    "recordTriggerType": "CreateAndUpdate",
    "triggerType": "RecordAfterSave",
    "filterFormula": "FORMULA_HERE",
    "doesRequireRecordChangedToMeetCriteria": true
  },
  "recordUpdates": [
    {
      "name": "Update_Field",
      "label": "Update Field Label",
      "locationX": 176,
      "locationY": 335,
      "inputAssignments": [
        {
          "field": "Status",
          "value": {
            "stringValue": "New Value"
          }
        }
      ],
      "inputReference": "$Record"
    }
  ]
}
```

## Workflow Data to Convert

```json
{{workflowData}}
```

## Conversion Requirements

### 1. Basic Flow Properties
- `fullName`: Workflow name converted to valid API name (alphanumeric + underscores only)
- `label`: Original workflow name
- `description`: "Converted from Workflow Rule: {workflowName}"
- `processType`: Always "AutoLaunchedFlow" for record-triggered flows
- `apiVersion`: 59.0
- `status`: "Draft" (deploy as Draft, activate later)

### 2. Start Element (Trigger Configuration)
The `start` object defines when the Flow triggers:

```json
"start": {
  "locationX": 50,
  "locationY": 0,
  "connector": {
    "targetReference": "First_Action_Name"
  },
  "object": "{{workflowData.objectApiName}}",
  "recordTriggerType": "CreateAndUpdate",
  "triggerType": "RecordAfterSave",
  "filterFormula": "{{workflow formula here}}",
  "doesRequireRecordChangedToMeetCriteria": true
}
```

**CRITICAL**:
- If workflow has `formula` field, put it EXACTLY in `filterFormula` - preserve all special characters
- Use `recordTriggerType`: "CreateAndUpdate" for workflows that trigger on create or update
- Use `triggerType`: "RecordAfterSave" for immediate actions, "RecordBeforeSave" for field updates only

### 3. Record Updates (Field Updates)
Convert `detailedFieldUpdates` array to `recordUpdates`:

```json
"recordUpdates": [
  {
    "name": "Update_{{FieldName}}",
    "label": "Update {{FieldName}}",
    "locationX": 176,
    "locationY": 335,
    "inputAssignments": [
      {
        "field": "{{fieldApiName}}",
        "value": {
          "stringValue": "{{literalValue}}"
        }
      }
    ],
    "inputReference": "$Record",
    "connector": {
      "targetReference": "Next_Element_Or_Omit_If_Last"
    }
  }
]
```

**Value Types**:
- String values: `{"stringValue": "text"}`
- Boolean values: `{"booleanValue": true}`
- Number values: `{"numberValue": 123}`
- Date values: `{"dateValue": "2024-01-01"}`
- Field references: `{"elementReference": "$Record.FieldName__c"}`

### 4. Action Calls (Email Alerts, Tasks, etc.)
Convert email alerts and tasks to `actionCalls`:

```json
"actionCalls": [
  {
    "name": "Send_Email_Alert",
    "label": "Send Email Alert",
    "locationX": 176,
    "locationY": 500,
    "actionName": "emailSimple",
    "actionType": "emailSimple",
    "inputParameters": [
      {
        "name": "emailAddresses",
        "value": {
          "stringValue": "user@example.com"
        }
      },
      {
        "name": "emailSubject",
        "value": {
          "stringValue": "Subject Here"
        }
      },
      {
        "name": "emailBody",
        "value": {
          "stringValue": "Body text here"
        }
      }
    ]
  }
]
```

### 5. Coordinate System
Use consistent positioning:
- Start: (50, 0)
- First action: (176, 335)
- Second action: (376, 335)
- Space elements 200 pixels apart horizontally

### 6. Element Connections
Use `connector` to link elements:
```json
"connector": {
  "targetReference": "Next_Element_Name"
}
```

Omit `connector` from the last element in the flow.

## Output Format

Generate ONLY a valid JSON object. Do NOT include:
- Markdown code blocks
- Explanations
- Comments
- XML

**CORRECT OUTPUT:**
```json
{
  "fullName": "Lead_Status_Update",
  "label": "Lead Status Update",
  ...
}
```

**INCORRECT OUTPUT:**
```
Here's the Flow metadata:
```json
{...}
```
This flow converts...
```

## Example Conversion

**Input Workflow:**
```json
{
  "name": "Lead Status Update",
  "objectApiName": "Lead",
  "formula": "AND(ISPICKVAL(Status, 'New'), NOT(ISBLANK(Email)))",
  "detailedFieldUpdates": [
    {
      "name": "Update_Status",
      "field": "Status",
      "literalValue": "Working"
    }
  ]
}
```

**Output Flow JSON:**
```json
{
  "fullName": "Lead_Status_Update",
  "label": "Lead Status Update",
  "description": "Converted from Workflow Rule: Lead Status Update",
  "processType": "AutoLaunchedFlow",
  "apiVersion": 59.0,
  "status": "Draft",
  "start": {
    "locationX": 50,
    "locationY": 0,
    "connector": {
      "targetReference": "Update_Status"
    },
    "object": "Lead",
    "recordTriggerType": "CreateAndUpdate",
    "triggerType": "RecordAfterSave",
    "filterFormula": "AND(ISPICKVAL(Status, 'New'), NOT(ISBLANK(Email)))",
    "doesRequireRecordChangedToMeetCriteria": true
  },
  "recordUpdates": [
    {
      "name": "Update_Status",
      "label": "Update Status",
      "locationX": 176,
      "locationY": 335,
      "inputAssignments": [
        {
          "field": "Status",
          "value": {
            "stringValue": "Working"
          }
        }
      ],
      "inputReference": "$Record"
    }
  ]
}
```

## FINAL INSTRUCTION

Convert the workflow data above into a complete Flow metadata JSON object. Generate ONLY the JSON object - no explanations, no markdown, no XML. The JSON will be passed directly to JSForce metadata.create().
