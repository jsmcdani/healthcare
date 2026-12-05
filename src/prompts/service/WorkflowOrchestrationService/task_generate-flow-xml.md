CRITICAL: Output ONLY deployable Salesforce Flow XML. Return ONLY the XML, no comments, no prose, no placeholders.

INPUT:
{{workflowData}} (Enriched Workflow JSON with complete action metadata)

**PREPROCESSING REQUIRED:**

1. **Decode HTML Entities in Formula:**
   - If the workflow formula/criteriaItems contain HTML entities, decode them FIRST
   - &quot; → "
   - &#39; → '
   - &lt; → <
   - &gt; → >
   - &amp; → &
   - <br> → (remove entirely)
   - <br/> → (remove entirely)

2. **Measure Formula Length:**
   - After decoding, count the total character length of the formula/criteria
   - If length > 3500 characters:
     - Do NOT use <filterFormula>
     - Use <filters> + <filterLogic> instead
     - Break down the formula into individual filter conditions

   **Example - Long Formula Conversion:**

   Original workflow formula (5000+ chars):
   ```
   OR(
     AND(Field1 = 'A', Field2 = true, Field3 = 'B', ...many more conditions),
     AND(Field1 = 'C', Field2 = false, Field3 = 'D', ...many more conditions)
   )
   ```

   ✅ CORRECT - Use <filters>:
   ```xml
   <filterLogic>(1 AND 2 AND 3) OR (4 AND 5 AND 6)</filterLogic>
   <filters>
     <field>Field1__c</field>
     <operator>EqualTo</operator>
     <value><stringValue>A</stringValue></value>
   </filters>
   <filters>
     <field>Field2__c</field>
     <operator>EqualTo</operator>
     <value><booleanValue>true</booleanValue></value>
   </filters>
   <!-- ... more filters -->
   ```

   ❌ WRONG - Do NOT use <filterFormula> if > 3500 chars

Action types may include: FieldUpdate, FieldUpdate_Consolidated, Task, Alert, OutboundMessage.
JSON also includes: name, objectApiName (TableEnumOrId), triggerType, formula or criteriaItems, and optional workflowTimeTriggers.

**CRITICAL: FieldUpdate_Consolidated structure:**
When action.type === "FieldUpdate_Consolidated", the action contains a nested array action.fieldUpdates[] where each item has:
- field: API name of the field to update
- literalValue: literal value (string/number/boolean)
- formula: formula expression (if any)
You MUST iterate through action.fieldUpdates[] and create one assignmentItem for EACH field in the array.

HARD REQUIREMENTS
0) Single XML document & order

Emit a single <Flow xmlns="http://soap.sforce.com/2006/04/metadata"> with children in this exact order:

<apiVersion>59.0</apiVersion>

<description> (formatted migration description - see below)

<label> (use workflow name)

<processType>AutoLaunchedFlow</processType>

**CRITICAL: Flow Description Format**

The `<description>` element MUST use CDATA to protect special characters:

```xml
<description><![CDATA[Migrated from the [Workflow Rule Name] workflow rule.
[Workflow Rule Description if present]
[Criteria Formula or Criteria Items]]]></description>
```

**Example:**
```xml
<description><![CDATA[Migrated from the Update Task Record Type V2 workflow rule.
Prevent MI Task deletion switching layouts
AND(ISCHANGED(ERP_ID__c), Record_Type_Name__c = "Commercial")]]></description>
```

**Rules:**
- ALWAYS wrap content in `<![CDATA[...]]>` tags
- Line 1: "Migrated from the [exact workflow name] workflow rule."
- Line 2: Workflow description (from metadata.description) if present, otherwise omit this line
- Line 3: The criteria formula (if formula exists) OR constructed from criteriaItems
- Use literal characters inside CDATA (quotes, <, >, &, etc.)
- Maximum 255 characters total (truncate if needed)

(optional) <formulas> resources

Action elements (any of: <assignments>, <recordUpdates>, <recordCreates>, <actionCalls>, <decisions>)

<start> (must appear after every element it references)

<status>Draft</status>

1) Naming & connectors

<name>: letters, digits, underscore only. No spaces/colons/dots. Deterministic sanitization.

Every <targetReference> must equal an existing element <name> exactly.

If there is at least one immediate action element, <start><connector> must point to that element’s <name>.

If there are only scheduled paths, omit <start><connector> entirely.

2) Trigger timing selection

If any action is Task, Alert, OutboundMessage, or any workflowTimeTriggers exist → <triggerType>RecordAfterSave</triggerType>.

Else (all immediate actions are FieldUpdate/FieldUpdate_Consolidated) → <triggerType>RecordBeforeSave</triggerType>.

3) Consolidation (immediate scope and each scheduled path independently)

If one or more FieldUpdates exist in a scope, emit exactly one consolidated node for that scope:

Before-save (immediate) → one <assignments name="Set_Fields_Consolidated">

After-save (immediate or scheduled path) → one <recordUpdates name="Update_Consolidated"> ending with <inputReference>$Record</inputReference>

Inside the consolidated node:

Include one entry per target field.

Sort by field API name ascending.

If a field appears multiple times, keep only the last (last-writer wins).

Non-update actions (Task/Alert/OutboundMessage) are separate elements (after-save only).

4) “No <object> in updates” rule

Never put <object> inside <assignments> or <recordUpdates>.

Use <object> only in <recordCreates> (e.g., Task).

5) Formula conversion & filterFormula length limits

**CRITICAL FORMULA RULES:**

a) **Field Reference Conversion:**
   - Workflow field refs → Flow $Record syntax
   - Field__c → {!$Record.Field__c}
   - NEVER use {!ID:...} syntax - THIS IS INVALID IN FLOWS
   - ALWAYS use API field names, NEVER field IDs
   - Example: ISPICKVAL(Interest__c, 'Lease') → ISPICKVAL({!$Record.Interest__c}, 'Lease')

b) **Boolean Conversion:**
   - TRUE/FALSE → true/false (lowercase)
   - PRIORVALUE(Field__c) → {!$Record__Prior.Field__c}

c) **Formula Length Limit:**
   - Salesforce has a ~4000 character limit on <filterFormula>
   - If formula exceeds ~3500 characters, use <filters> elements instead
   - Break down complex OR conditions into separate filters

d) **Formulas vs Filters Decision:**
   - Simple criteria (< 3500 chars) → Use <filterFormula>
   - Complex criteria (> 3500 chars) → Use <filters> + <filterLogic>
   - Example:
     ```xml
     <filterLogic>1 OR 2</filterLogic>
     <filters>
       <field>Status</field>
       <operator>EqualTo</operator>
       <value><stringValue>Qualified</stringValue></value>
     </filters>
     <filters>
       <field>Rating</field>
       <operator>EqualTo</operator>
       <value><stringValue>Hot</stringValue></value>
     </filters>
     ```

e) **NO HTML Encoding:**
   - Do NOT use &quot;, &#39;, &lt;, &gt;, <br>
   - Use literal characters: ", ', <, >, newlines

ELEMENT SHAPES (strict child order)
A) BEFORE-SAVE consolidated updates (Fast Field Updates)

Emit one <assignments> for the immediate scope when timing is before-save.

Child order (strict):
<name>, <label>, <locationX>, <locationY>, all <assignmentItems>, <connector>

Each assignment item:

<assignmentItems>
  <assignToReference>$Record.Field_API_Name__c</assignToReference>
  <operator>Assign</operator>
  <value>
    <!-- pick exactly one -->
    <stringValue>…</stringValue>
    <numberValue>…</numberValue>
    <booleanValue>true|false</booleanValue>
    <dateValue>YYYY-MM-DD</dateValue>
    <dateTimeValue>YYYY-MM-DDThh:mm:ss.SSSZ</dateTimeValue>
    <elementReference>Formula_SafeName</elementReference>
  </value>
</assignmentItems>

Then add connector to next element (REQUIRED):

<connector>
  <targetReference>Next_Element_Name</targetReference>
</connector>

CRITICAL: Coordinates (locationX/locationY) must come BEFORE assignmentItems.
CRITICAL: Connector must come AFTER all assignmentItems.

B) AFTER-SAVE consolidated updates

Emit one <recordUpdates> per scope (immediate and per each scheduled path).

Child order (strict):
<name>, <label>, all <inputAssignments>, <locationX>, <locationY>, <inputReference>, <connector>

Each field update:

<inputAssignments>
  <field>Field_API_Name__c</field>
  <value>
    <!-- pick exactly one -->
    <stringValue>…</stringValue>
    <numberValue>…</numberValue>
    <booleanValue>true|false</booleanValue>
    <dateValue>YYYY-MM-DD</dateValue>
    <dateTimeValue>YYYY-MM-DDThh:mm:ss.SSSZ</dateTimeValue>
    <elementReference>Formula_SafeName</elementReference>
  </value>
</inputAssignments>


Then finalize with:

<inputReference>$Record</inputReference>

Then add connector to next element (REQUIRED if not last element):

<connector>
  <targetReference>Next_Element_Name</targetReference>
</connector>

C) Task (after-save only)
<recordCreates>
  <name>Safe_Task_Name</name>
  <label>Subject text</label>
  <locationX>…</locationX>
  <locationY>…</locationY>

  <inputAssignments><field>Subject</field><value><stringValue>…</stringValue></value></inputAssignments>
  <inputAssignments><field>Status</field><value><stringValue>…</stringValue></value></inputAssignments>
  <inputAssignments><field>Priority</field><value><stringValue>…</stringValue></value></inputAssignments>
  <inputAssignments>
    <field>OwnerId</field>
    <value>
      <!-- If assignedTo provided use <stringValue>Id</stringValue>; else prefer record owner -->
      <elementReference>$Record.OwnerId</elementReference>
    </value>
  </inputAssignments>
  <inputAssignments>
    <field>ActivityDate</field>
    <value><elementReference>TODAY()</elementReference></value>
  </inputAssignments>
  <inputAssignments>
    <field>[Lead/Contact→WhoId; else WhatId]</field>
    <value><elementReference>$Record.Id</elementReference></value>
  </inputAssignments>
  <!-- optional -->
  <inputAssignments><field>Description</field><value><stringValue>…</stringValue></value></inputAssignments>

  <object>Task</object>
  <storeOutputAutomatically>true</storeOutputAutomatically>
</recordCreates>

D) Email Alert (after-save only)
<actionCalls>
  <name>Safe_Alert_Name</name>
  <label>Label or Description</label>
  <locationX>…</locationX>
  <locationY>…</locationY>
  <actionName>ObjectApiName.AlertDeveloperName</actionName>
  <actionType>emailAlert</actionType>
  <flowTransactionModel>CurrentTransaction</flowTransactionModel>
  <inputParameters>
    <name>recordId</name>
    <value><elementReference>$Record.Id</elementReference></value>
  </inputParameters>
  <!-- Optional connector to another element; omit on terminal -->
</actionCalls>


Note: The referenced Email Alert must already exist or be deployed in the same package.

E) Outbound Message (after-save only)
<actionCalls>
  <name>Safe_OM_Name</name>
  <label>Label or Description</label>
  <locationX>…</locationX>
  <locationY>…</locationY>
  <actionName>ObjectApiName.MessageDeveloperName</actionName>
  <actionType>outboundMessage</actionType>
  <flowTransactionModel>CurrentTransaction</flowTransactionModel>
  <!-- Optional connector -->
</actionCalls>

F) Scheduled Paths (forces after-save)

Inside <start>, add one entry per time trigger (no connector for scheduled paths):

<scheduledPaths>
  <name>After_24_Hours</name>
  <label>24 Hours After</label>
  <offsetNumber>24</offsetNumber>
  <offsetUnit>Hours</offsetUnit>
  <timeSource>RecordTriggerEvent</timeSource>
</scheduledPaths>


For each path, emit its own actions (typically a consolidated <recordUpdates> ending with <inputReference>$Record</inputReference>; plus any Tasks/Alerts/OM).

START element (place AFTER actions)

CRITICAL: Child element order for <start> is STRICT per Salesforce schema.

<start>
  <!-- REQUIRED: Coordinates MUST come first -->
  <locationX>50</locationX>
  <locationY>0</locationY>

  <!-- Connector (only if an immediate element exists) -->
  <connector>
    <targetReference>Immediate_Element_Name</targetReference>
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

  <object>[use objectApiName from JSON]</object>
  <recordTriggerType>
    <!-- map from workflow trigger:
         onCreateOnly → Create
         onAllChanges → CreateAndUpdate
         onCreateOrTriggeringUpdate → CreateAndUpdate -->
  </recordTriggerType>
  <triggerType>RecordBeforeSave|RecordAfterSave</triggerType>

  <!-- Scheduled paths, if any (no connector for these) -->
  <!-- <scheduledPaths>…</scheduledPaths> -->
</start>


Connector rule recap:

If there’s an immediate element, provide <connector><targetReference>Immediate_Element_Name</targetReference></connector> and ensure the target <name> exists.

If only scheduled paths exist, omit the connector entirely.

GENERATION STEPS (do these in code order)

Header (apiVersion, label, processType).

Build and emit any <formulas> resources (for FieldUpdates that need them).

Decide timing (before/after) from the JSON.

Emit one consolidated update element for the immediate scope:

Before-save → one <assignments> with all <assignmentItems>; then its coordinates.

After-save → one <recordUpdates> with all <inputAssignments>; then its coordinates; then <inputReference>$Record</inputReference>.

Emit non-update actions (Tasks/Alerts/OM) as separate elements (after-save only).

For each scheduled path, emit actions for that path (consolidated <recordUpdates> + others as needed).

Emit <start> after all referenced elements; include connector only if an immediate element exists; include criteria, object, trigger types; include <scheduledPaths> if any.

End with <status>Draft</status>.