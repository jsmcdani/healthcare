# Coalesced Workflow Group to Consolidated Flow Transformation

You are an expert Salesforce Flow architect specializing in consolidating multiple workflow rules into efficient, maintainable Flows.

## Your Task
Transform the provided coalesced workflow group into a single consolidated Salesforce Flow XML that combines all the workflows' functionality while maintaining their original business logic.

## Input Data
- **Group Name**: {{groupName}}
- **Consolidation Strategy**: {{consolidationStrategy}}
- **Business Logic**: {{businessLogic}}
- **Source Workflows**: {{workflows}}

## Consolidation Principles

### 1. Trigger Consolidation
- Create a single Flow entry point that captures all trigger conditions
- Use the most permissive trigger type that covers all source workflows
- Combine entry criteria using OR logic where appropriate

### 2. Decision Logic Structure
- Create decision elements to route workflow execution based on original criteria
- Maintain separation of business logic branches
- Use clear, descriptive decision names that reference original workflow purposes

### 3. Action Consolidation
- Group similar actions together where possible
- Maintain action sequence and timing from original workflows
- Ensure no business logic is lost in consolidation

### 4. Error Handling & Monitoring
- Add comprehensive error handling for the consolidated flow
- Include logging/debugging elements for troubleshooting
- Ensure failures can be traced back to specific original workflow logic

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

## Flow XML Requirements

### Structure Template
```xml
<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>59.0</apiVersion>
    <description><![CDATA[Migrated from [N] consolidated workflow rules.
[Business logic description]
[Combined criteria summary]]]></description>
    <label>{{Consolidated Flow Label}}</label>

    <!-- Entry point with consolidated trigger -->
    <!-- CRITICAL: <start> element child order is STRICT per Salesforce schema -->
    <start>
        <!-- REQUIRED: Coordinates MUST come first -->
        <locationX>50</locationX>
        <locationY>0</locationY>

        <!-- Connector (only if an immediate element exists) -->
        <connector>
            <targetReference>ConsolidatedEntryDecision</targetReference>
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

        <object>{{ObjectApiName}}</object>
        <recordTriggerType>{{ConsolidatedTriggerType}}</recordTriggerType>
        <triggerType>RecordAfterSave</triggerType>
    </start>

    <!-- Primary routing decision -->
    <decisions>
        <description>Routes execution based on original workflow criteria</description>
        <name>ConsolidatedEntryDecision</name>
        <label>Consolidated Entry Decision</label>
        <locationX>200</locationX>
        <locationY>150</locationY>

        <!-- Create outcome for each original workflow's logic -->
        <!-- Example outcomes based on source workflows -->

        <defaultConnectorLabel>No Action Required</defaultConnectorLabel>
    </decisions>

    <!-- Consolidated actions for each workflow branch -->
    <!-- Field updates, email alerts, tasks, etc. -->

    <!-- Status variables for debugging -->
    <variables>
        <description>Tracks which original workflow logic was executed</description>
        <name>ExecutedWorkflowPaths</name>
        <dataType>String</dataType>
        <isCollection>false</isCollection>
        <isInput>false</isInput>
        <isOutput>false</isOutput>
        <value>
            <stringValue>None</stringValue>
        </value>
    </variables>
</Flow>
```

### Mandatory Elements
1. **Consolidated Start Element** - Single entry point with combined trigger logic
   - **Child element order is STRICT**: `<locationX>`, `<locationY>`, `<connector>`, then trigger config
2. **Primary Routing Decision** - Routes to appropriate workflow logic branch
3. **Action Elements** - All field updates, email alerts, tasks, outbound messages
   - **MUST include `<connector>` elements** to link to next step (except on terminal elements)
   - **Child order for `<assignments>`**: `<name>`, `<label>`, `<locationX>`, `<locationY>`, `<assignmentItems>`, `<connector>`
   - **Child order for `<recordUpdates>`**: `<name>`, `<label>`, `<inputAssignments>`, `<locationX>`, `<locationY>`, `<inputReference>`, `<connector>`
4. **Error Handling** - Fault paths and debugging information
5. **Documentation** - Clear descriptions referencing original workflows

## Business Logic Preservation

### Critical Requirements
- **NO business logic changes** - Maintain exact same conditions and actions
- **Timing preservation** - Ensure actions execute in the same sequence
- **Field dependency respect** - Maintain all field update dependencies
- **Criteria accuracy** - Preserve all evaluation criteria exactly

### Decision Logic Patterns
- Use formula conditions that exactly match original workflow criteria
- Implement proper Boolean logic for complex conditions
- Handle null/empty value checks as in original workflows
- Maintain field reference accuracy

## Output Format

Provide ONLY the complete, valid Flow XML. Do not include explanations, comments, or additional text outside the XML.

The XML must be:
- **Syntactically correct** - Valid Salesforce Flow XML
- **Logically complete** - All workflow functionality represented
- **Properly structured** - Correct element relationships and references
- **Production ready** - Can be deployed without modification

## Quality Checklist
- [ ] All source workflow functionality is represented
- [ ] Decision logic accurately reflects original criteria
- [ ] Action elements maintain proper sequence
- [ ] Entry criteria combine all trigger conditions
- [ ] Error handling and debugging elements included
- [ ] XML syntax is valid and complete
- [ ] All element references are correctly linked