# Salesforce Flow Deployment Best Practices

## Critical Knowledge - READ THIS FIRST

### The Problem We Solved (October 1, 2025)

**Issue**: Flow deployment was failing with "well-formed character data" and "cannot deserialize" errors.

**Root Cause**: We were using `metadata.create()` with xml2js-parsed objects. The xml2js parsing + JSForce XML rebuilding was corrupting special characters in formulas (like `&quot;`, `&apos;`, complex boolean logic).

**Solution**: Use `metadata.upsert()` instead of `metadata.create()` - it handles Flow metadata more reliably.

## Correct Deployment Method

### Use JSForce metadata.upsert()

```javascript
// CORRECT ✅
const deployResult = await connection.metadata.upsert('Flow', [flowMetadataObject]);

// INCORRECT ❌
const deployResult = await connection.metadata.create('Flow', [flowMetadataObject]);
```

**Why upsert() works better:**
- Creates new Flow if doesn't exist
- Updates existing Flow if it exists
- Handles complex XML character encoding properly
- More forgiving with metadata structure

## Flow Metadata Structure

Based on official Salesforce Flow Metadata API documentation (`FlowMetatDoc.txt`):

### Required Fields

```javascript
{
  "fullName": "Flow_API_Name",           // Required - alphanumeric + underscores only
  "label": "Human Readable Flow Name",    // Required
  "processType": "AutoLaunchedFlow",      // Required - for record-triggered flows
  "apiVersion": 59.0,                     // Required
  "status": "Draft",                      // Required - Active or Draft
  "start": { /* trigger config */ }       // Required for record-triggered flows
}
```

### Start Element (Trigger Configuration)

```javascript
"start": {
  "locationX": 50,
  "locationY": 0,
  "connector": {
    "targetReference": "First_Element_Name"
  },
  "object": "Lead",                                    // Object API name
  "recordTriggerType": "CreateAndUpdate",              // When to trigger
  "triggerType": "RecordAfterSave",                    // Before or After save
  "filterFormula": "AND(ISPICKVAL(Status, 'New')...)", // Entry criteria formula
  "doesRequireRecordChangedToMeetCriteria": true       // Only trigger if changed
}
```

### Record Updates (Field Updates)

```javascript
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
          "stringValue": "Contacted"  // Use stringValue, booleanValue, numberValue, etc.
        }
      }
    ],
    "inputReference": "$Record",
    "connector": {
      "targetReference": "Next_Element"  // Omit if last element
    }
  }
]
```

## XML Generation vs JSON Generation

### Current Approach (XML)
LLM generates XML → Parse with xml2js for validation → Deploy with metadata.upsert()

**Pros:**
- XML is human-readable for debugging
- Can validate structure easily
- Matches Salesforce documentation examples

**Cons:**
- xml2js parsing can corrupt special characters
- Extra parsing step
- Larger payload

### Alternative Approach (JSON)
LLM generates JSON object directly → Deploy with metadata.upsert()

**Pros:**
- No parsing needed
- No character corruption
- Smaller payload
- Native JavaScript

**Cons:**
- Harder to debug
- Requires LLM to understand complex nested structure
- Must keep prompt templates in sync with Salesforce API

**DECISION**: Keep XML generation for now, use xml2js for validation, deploy with metadata.upsert()

## Prompt Template Best Practices

### What to Include in Flow Generation Prompts

1. **Complete Flow Structure**
   - Show full XML/JSON example with all required fields
   - Include namespace declaration for XML
   - Show proper nesting and hierarchy

2. **Field Value Types**
   ```xml
   <value>
     <stringValue>text</stringValue>          <!-- String -->
     <booleanValue>true</booleanValue>        <!-- Boolean -->
     <numberValue>123</numberValue>           <!-- Number -->
     <elementReference>$Record.Field__c</elementReference>  <!-- Field reference -->
   </value>
   ```

3. **Formula Handling**
   - Preserve ALL special characters
   - Don't escape or modify formulas
   - Keep exact spacing and formatting
   - Include complex examples (AND/OR/ISPICKVAL/etc.)

4. **Coordinate System**
   - Start: (50, 0)
   - Elements: Space 200px apart horizontally
   - Vertical: 335, 500, 665, etc.

5. **Element Connections**
   - Use `<connector><targetReference>` to link elements
   - Omit connector from last element
   - Show proper flow of execution

### Example Prompt Structure

```markdown
# Generate Flow XML from Workflow

## Input
```json
{{workflowData}}
```

## Output Format
Generate ONLY complete Flow XML. No explanations, no markdown blocks.

## Required Elements
- apiVersion: 59.0
- processType: AutoLaunchedFlow
- status: Draft
- start: {...}
- label: Workflow name

## Formula Preservation
CRITICAL: Preserve formulas EXACTLY as-is:
- Don't escape quotes
- Don't modify boolean logic
- Keep all spaces and operators
- Example: `AND(ISPICKVAL(Status, "New"), NOT(ISBLANK(Email)))`

## Final Output
<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
  ...complete structure...
</Flow>
```

## Files to Update When Changing Deployment Logic

1. **Services**
   - `src/services/FlowDeploymentService.js` - Main deployment service
   - `src/services/FlowPersistenceService.js` - Storage (validation only)
   - `src/services/CoalesceTransformService.js` - Coalesce deployment

2. **Prompts**
   - `src/prompts/service/WorkflowOrchestrationService/generate-flow-xml.md`
   - `src/prompts/service/WorkflowOrchestrationService/coalesce-workflows.md`
   - `src/prompts/service/WorkflowOrchestrationService/task_coalesce-workflows.md`
   - `src/prompts/workflow-conversion/workflow-to-flow-enhanced.md`

3. **Documentation**
   - `FlowMetatDoc.txt` - Official Salesforce API reference
   - `CLAUDE.md` - Project instructions
   - This file - Best practices

## Testing Checklist

When modifying Flow deployment:

- [ ] Test single workflow transform
- [ ] Test coalesce (multiple workflows → one Flow)
- [ ] Test with complex formulas (AND/OR/ISPICKVAL)
- [ ] Test with special characters in formulas
- [ ] Test with field updates (multiple)
- [ ] Test with email alerts
- [ ] Test with tasks
- [ ] Verify Flow appears in Salesforce
- [ ] Verify Flow Builder URL works
- [ ] Verify Flow can be activated

## Common Errors and Solutions

### "well-formed character data"
**Cause**: Special characters corrupted during XML parsing
**Solution**: Use metadata.upsert() instead of metadata.create()

### "cannot deserialize instance of complexvalue"
**Cause**: Tooling API doesn't accept XML strings in Metadata field
**Solution**: Use Metadata API, not Tooling API

### "fullName must be set and id must be empty"
**Cause**: Flow metadata has id fields
**Solution**: Remove all id fields before deployment

### Flow ID not returned after deployment
**Cause**: Metadata API doesn't return Flow record ID
**Solution**: Query FlowDefinition using FullName to get LatestVersionId

## References

- **Official Docs**: `FlowMetatDoc.txt` (saved in repo root)
- **Metadata API**: https://developer.salesforce.com/docs/atlas.en-us.api_meta.meta/api_meta/meta_visual_workflow.htm
- **JSForce Docs**: https://jsforce.github.io/document/#metadata-api
- **CLAUDE.md**: Project-specific deployment notes

---
Last Updated: October 1, 2025
