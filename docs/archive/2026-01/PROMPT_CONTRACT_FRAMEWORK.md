# Prompt Contract Framework
## Structured Template for Deterministic AI Outputs

**Version:** 1.0
**Date:** October 3, 2025
**Purpose:** Eliminate hallucinations, reduce drift, enforce strict contracts

---

## Core Principle: CONTRACT-FIRST PROMPTING

**Philosophy:**
> Every prompt is a SOFTWARE CONTRACT between the system and the LLM.
> The contract defines EXACTLY what goes in, EXACTLY what comes out, and EXACTLY how to transform input → output.

**No room for interpretation. No room for creativity. Pure determinism.**

---

## Standard Prompt Template Structure

### Required Sections (in order):

```markdown
[CONTRACT]
<Strict JSON Schema or XML Schema>
<Explicit field-by-field rules>
<Forbidden behaviors>
[/CONTRACT]

[INPUT-SCHEMA]
<Exact structure of input data>
<Field locations and access paths>
<Type definitions>
[/INPUT-SCHEMA]

[EXTRACTION-RULES]
<Step-by-step field extraction>
<Exact JSONPath or XPath for each field>
<Type coercion rules>
[/EXTRACTION-RULES]

[TRANSFORMATION-RULES]
<Mapping: input field → output field>
<Formula conversion rules>
<Conditional logic (if-then-else)>
[/TRANSFORMATION-RULES]

[VALIDATION-RULES]
<Output must satisfy these checks>
<Required elements>
<Forbidden elements>
[/VALIDATION-RULES]

[EXAMPLES]
<2-3 complete input → output examples>
<Edge cases with explicit handling>
<Counterexamples: "NEVER do this">
[/EXAMPLES]

[OUTPUT-FORMAT]
<Exact format specification>
<Character-level precision>
<No deviation allowed>
[/OUTPUT-FORMAT]
```

---

## Section 1: [CONTRACT]

**Purpose:** Define the immutable output contract with zero ambiguity.

### Template:

```markdown
[CONTRACT]
You MUST return output that satisfies this contract EXACTLY:

**JSON Schema:**
```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "flowXml": {
      "type": "string",
      "pattern": "^<\\?xml version=\\"1\\.0\\".*</Flow>$",
      "description": "Complete Flow XML starting with <?xml and ending with </Flow>"
    },
    "flowApiName": {
      "type": "string",
      "pattern": "^[A-Za-z][A-Za-z0-9_]{0,79}$",
      "description": "Flow API name: start with letter, alphanumeric + underscore, max 80 chars"
    }
  },
  "required": ["flowXml", "flowApiName"],
  "additionalProperties": false
}
```

**CRITICAL INVARIANTS:**
1. Output MUST be valid JSON matching schema above
2. flowXml MUST be valid Salesforce Flow XML (parseable, deployable)
3. flowApiName MUST NOT contain spaces, special chars, or start with number
4. NO additional fields allowed (additionalProperties: false)
5. NO explanations, NO markdown, NO prose - ONLY the contract JSON

**FORBIDDEN:**
- ❌ Inventing field names not present in input
- ❌ Guessing field types or values
- ❌ Adding comments or explanations
- ❌ Returning partial outputs
- ❌ Using generic placeholders like "fieldName" or "value"

[/CONTRACT]
```

### Key Elements:

1. **JSON Schema with strict validation**
   - `additionalProperties: false` - NO extra fields
   - `pattern` regex for string fields
   - `enum` for closed sets
   - `required` array - NO optional ambiguity

2. **CRITICAL INVARIANTS** - Non-negotiable rules
   - Business logic constraints
   - Data integrity rules
   - Format requirements

3. **FORBIDDEN** list - Explicit anti-patterns
   - Learned from production failures
   - Common hallucination patterns
   - Edge case gotchas

---

## Section 2: [INPUT-SCHEMA]

**Purpose:** Define EXACTLY where every piece of data lives in the input.

### Template:

```markdown
[INPUT-SCHEMA]
The input is a JSON object with this EXACT structure:

```json
{
  "workflowData": {
    "id": "string (Salesforce 15 or 18 char ID)",
    "name": "string (workflow name)",
    "objectApiName": "string (e.g., Lead, Account, Opportunity)",
    "TableEnumOrId": "string (same as objectApiName)",
    "metadata": {
      "triggerType": "string (onCreateOnly | onAllChanges | onCreateOrTriggeringUpdate)",
      "formula": "string (workflow formula expression, optional)",
      "criteriaItems": "array (criteria-based rules, optional)",
      "actions": [
        {
          "name": "string (action API name)",
          "type": "string (FieldUpdate | Alert | Task | etc.)",
          "field": "string (FIELD API NAME - e.g., Convert_Button_Active__c)",
          "literalValue": "string | boolean (static value, optional)",
          "formula": "string (formula expression, optional)"
        }
      ]
    }
  }
}
```

**CRITICAL FIELD LOCATIONS:**

1. **Workflow Name:**
   - Path: `workflowData.name`
   - Type: string
   - Example: `"Lead Status: (Lease) Activate Convert Button Air"`

2. **Object Type:**
   - Path: `workflowData.TableEnumOrId` OR `workflowData.objectApiName`
   - Type: string
   - Example: `"Lead"`

3. **Actions Array:**
   - Path: `workflowData.metadata.actions`
   - Type: array of action objects
   - ALWAYS present (may be empty)

4. **Field Name for FieldUpdate Actions:**
   - Path: `workflowData.metadata.actions[i].field` (where `actions[i].type === "FieldUpdate"`)
   - Type: string (EXACT field API name)
   - Example: `"Convert_Button_Active__c"` (NEVER `"IsConverted"` or guessed name)
   - **CRITICAL:** This is the ONLY source of field names - NEVER invent

5. **Field Value:**
   - Path (literal): `workflowData.metadata.actions[i].literalValue`
   - Path (formula): `workflowData.metadata.actions[i].formula`
   - One or the other, NEVER both
   - Example literal: `"true"`, `"Qualified"`
   - Example formula: `"TODAY()"`, `"ISPICKVAL(Status, 'Active')"`

[/INPUT-SCHEMA]
```

### Key Elements:

1. **Exact JSON structure** - No ambiguity about shape
2. **Field-by-field paths** - JSONPath to every piece of data
3. **Type specifications** - String vs. boolean vs. array
4. **Examples for every field** - Show actual values
5. **CRITICAL annotations** - Highlight where hallucinations happen

---

## Section 3: [EXTRACTION-RULES]

**Purpose:** Step-by-step instructions for extracting data with ZERO interpretation.

### Template:

```markdown
[EXTRACTION-RULES]

**STEP 1: Extract Workflow Metadata**

1.1. Workflow Name:
   ```javascript
   const workflowName = workflowData.name;
   // Example: "Lead Status: (Lease) Activate Convert Button Air"
   ```

1.2. Object Type:
   ```javascript
   const objectType = workflowData.TableEnumOrId || workflowData.objectApiName;
   // Example: "Lead"
   ```

1.3. Trigger Type:
   ```javascript
   const triggerType = workflowData.metadata.triggerType;
   // Example: "onCreateOrTriggeringUpdate"
   // Map to Flow trigger:
   //   "onCreateOnly" → "Create"
   //   "onAllChanges" → "CreateAndUpdate"
   //   "onCreateOrTriggeringUpdate" → "CreateAndUpdate"
   ```

**STEP 2: Extract Actions (FieldUpdate Type ONLY)**

2.1. Filter FieldUpdate Actions:
   ```javascript
   const fieldUpdateActions = workflowData.metadata.actions.filter(
     action => action.type === "FieldUpdate"
   );
   // Example: [
   //   { name: "Activate_Convert_Button", type: "FieldUpdate", field: "Convert_Button_Active__c", literalValue: "true" },
   //   { name: "Changed_to_Qualified", type: "FieldUpdate", field: "Status", literalValue: "Qualified" }
   // ]
   ```

2.2. For EACH FieldUpdate action, extract:
   ```javascript
   for (const action of fieldUpdateActions) {
     const actionName = action.name;              // EXACT string from input
     const fieldName = action.field;              // CRITICAL: EXACT field API name
     const literalValue = action.literalValue;    // Use if present
     const formula = action.formula;              // Use if present (mutually exclusive)

     // VALIDATION:
     if (!fieldName) {
       throw Error("FieldUpdate action MUST have 'field' property");
     }
     if (literalValue && formula) {
       throw Error("Action cannot have BOTH literalValue AND formula");
     }
   }
   ```

**STEP 3: Extract Criteria Formula (if present)**

3.1. Check for formula-based criteria:
   ```javascript
   const criteriaFormula = workflowData.metadata.formula;
   // Example: "AND(ISPICKVAL(Interest__c, \"Air\"), NOT(Lead_Dead__c))"
   ```

3.2. Or extract criteria items (if no formula):
   ```javascript
   const criteriaItems = workflowData.metadata.criteriaItems || [];
   // Example: [
   //   { field: "Status", operation: "equals", value: "Qualified" }
   // ]
   ```

**CRITICAL EXTRACTION RULES:**

1. **Field Names:**
   - ALWAYS use `action.field` EXACTLY as provided
   - NEVER convert, translate, or guess field names
   - NEVER use related object names (e.g., `Lead.Status` → use `Status`)
   - If `action.field` is missing → FAIL, do not proceed

2. **Field Values:**
   - IF `action.literalValue` exists → use EXACTLY as-is
   - IF `action.formula` exists → convert formula syntax (see TRANSFORMATION-RULES)
   - If BOTH exist → FAIL, invalid input
   - If NEITHER exists → FAIL, invalid input

3. **Type Coercion:**
   - String `"true"` → boolean in XML: `<booleanValue>true</booleanValue>`
   - String `"false"` → boolean in XML: `<booleanValue>false</booleanValue>`
   - String dates → keep as string: `<stringValue>2025-10-03</stringValue>`
   - Numbers → keep as string unless explicitly numeric field

[/EXTRACTION-RULES]
```

### Key Elements:

1. **Code-like precision** - Actual JavaScript-like pseudocode
2. **Step numbering** - Unambiguous sequence
3. **Inline examples** - Show actual values at every step
4. **Validation checks** - Fail-fast on bad input
5. **CRITICAL annotations** - Where hallucinations occur

---

## Section 4: [TRANSFORMATION-RULES]

**Purpose:** Explicit mapping from input → output with NO creativity.

### Template:

```markdown
[TRANSFORMATION-RULES]

**RULE 1: Workflow Name → Flow Label**

Input: `workflowData.name`
Output: `<Flow><label>{{workflowData.name}}</label></Flow>`

Example:
```
Input:  "Lead Status: (Lease) Activate Convert Button Air"
Output: <label>Lead Status: (Lease) Activate Convert Button Air</label>
```

**RULE 2: Workflow Name → Flow API Name**

Input: `workflowData.name`
Transformation:
1. Replace all non-alphanumeric chars with underscore: `/[^a-zA-Z0-9]+/g` → `_`
2. Remove leading/trailing underscores
3. Ensure starts with letter (if starts with number, prepend "Flow_")
4. Max 80 characters

Example:
```
Input:  "Lead Status: (Lease) Activate Convert Button Air"
Step 1: "Lead_Status___Lease__Activate_Convert_Button_Air"
Step 2: "Lead_Status_Lease_Activate_Convert_Button_Air"
Output: "Lead_Status_Lease_Activate_Convert_Button_Air"
```

**RULE 3: FieldUpdate Action → recordUpdates Element**

For EACH action where `type === "FieldUpdate"`:

Input:
```json
{
  "name": "Activate_Convert_Button",
  "type": "FieldUpdate",
  "field": "Convert_Button_Active__c",
  "literalValue": "true"
}
```

Output:
```xml
<recordUpdates>
    <name>Activate_Convert_Button</name>
    <label>Activate Convert Button</label>
    <locationX>176</locationX>
    <locationY>335</locationY>
    <inputAssignments>
        <field>Convert_Button_Active__c</field>
        <value>
            <booleanValue>true</booleanValue>
        </value>
    </inputAssignments>
    <object>Lead</object>
    <inputReference>$Record</inputReference>
</recordUpdates>
```

**Field Mapping (EXACT, NO DEVIATION):**

| Input Path | Output Path | Transformation |
|------------|-------------|----------------|
| `action.name` | `<recordUpdates><name>` | EXACT copy |
| `action.name` | `<recordUpdates><label>` | Convert underscores to spaces, title case |
| `action.field` | `<inputAssignments><field>` | EXACT copy (CRITICAL) |
| `action.literalValue` | `<inputAssignments><value>` | Coerce type (see below) |
| `action.formula` | `<inputAssignments><value>` | Convert formula syntax (see below) |
| `workflowData.TableEnumOrId` | `<recordUpdates><object>` | EXACT copy |

**Type Coercion for literalValue:**

| Input Type | Input Value | Output XML |
|------------|-------------|------------|
| String "true" | `"true"` | `<booleanValue>true</booleanValue>` |
| String "false" | `"false"` | `<booleanValue>false</booleanValue>` |
| String number | `"123"` | `<numberValue>123</numberValue>` |
| String date | `"2025-10-03"` | `<stringValue>2025-10-03</stringValue>` |
| String text | `"Qualified"` | `<stringValue>Qualified</stringValue>` |
| Boolean | `true` | `<booleanValue>true</booleanValue>` |
| Number | `123` | `<numberValue>123</numberValue>` |

**Formula Conversion (Workflow → Flow):**

| Workflow Formula | Flow Formula |
|------------------|--------------|
| `TODAY()` | `{!$Flow.CurrentDate}` |
| `NOW()` | `{!$Flow.CurrentDateTime}` |
| `Field__c` | `{!$Record.Field__c}` |
| `ISPICKVAL(Field__c, "Value")` | `ISPICKVAL({!$Record.Field__c}, "Value")` |
| `ISBLANK(Field__c)` | `ISBLANK({!$Record.Field__c})` |
| `AND(A, B)` | `AND(A, B)` (no change, but wrap field refs) |

**RULE 4: Trigger Type Mapping**

| Workflow triggerType | Flow recordTriggerType |
|----------------------|------------------------|
| `onCreateOnly` | `Create` |
| `onAllChanges` | `CreateAndUpdate` |
| `onCreateOrTriggeringUpdate` | `CreateAndUpdate` |

**RULE 5: Criteria Formula → filterFormula**

Input: `workflowData.metadata.formula`
Output: `<start><filterFormula>{{converted formula}}</filterFormula></start>`

Conversion:
1. Wrap all field references with `{!$Record.FIELD}`
2. Preserve ISPICKVAL function calls (DO NOT convert to equality)
3. Remove ALL extra whitespace (compact to one line)
4. Replace literal quotes if needed

Example:
```
Input:  "AND(ISPICKVAL(Interest__c, \"Air\"), NOT(Lead_Dead__c))"
Output: "AND(ISPICKVAL({!$Record.Interest__c},\"Air\"),NOT({!$Record.Lead_Dead__c}))"
```

[/TRANSFORMATION-RULES]
```

### Key Elements:

1. **Lookup tables** - No ambiguity in mappings
2. **Type coercion matrix** - Every possible input type
3. **Formula conversion** - Explicit syntax transformations
4. **Examples for every rule** - Input/output pairs
5. **NO creativity zone** - Pure mechanical transformation

---

## Section 5: [VALIDATION-RULES]

**Purpose:** Define what makes a valid output (before returning it).

### Template:

```markdown
[VALIDATION-RULES]

Before returning output, validate it satisfies ALL these rules:

**STRUCTURAL VALIDATION:**

1. ✓ Output is valid JSON
2. ✓ Output has EXACTLY 2 properties: `flowXml` and `flowApiName`
3. ✓ NO additional properties (additionalProperties: false)

**flowXml VALIDATION:**

4. ✓ Starts with `<?xml version="1.0" encoding="UTF-8"?>`
5. ✓ Has root element `<Flow xmlns="http://soap.sforce.com/2006/04/metadata">`
6. ✓ Ends with `</Flow>`
7. ✓ Is valid XML (parseable by XML parser)
8. ✓ Has EXACTLY ONE `<apiVersion>` element
9. ✓ Has EXACTLY ONE `<label>` element
10. ✓ Has EXACTLY ONE `<start>` element
11. ✓ Has EXACTLY ONE `<status>` element
12. ✓ Has ONE `<recordUpdates>` element per FieldUpdate action in input

**recordUpdates VALIDATION (for EACH element):**

13. ✓ Has `<name>` matching `action.name` from input
14. ✓ Has `<inputAssignments>` with `<field>` EXACTLY matching `action.field` from input
15. ✓ Has `<value>` with correct type wrapper (booleanValue, stringValue, numberValue, or elementReference)
16. ✓ Has `<object>` matching `workflowData.TableEnumOrId`
17. ✓ Has `<inputReference>$Record</inputReference>`

**flowApiName VALIDATION:**

18. ✓ Matches pattern: `^[A-Za-z][A-Za-z0-9_]{0,79}$`
19. ✓ Does NOT contain spaces
20. ✓ Does NOT start with number
21. ✓ Max 80 characters

**FIELD NAME VALIDATION (CRITICAL):**

22. ✓ Every `<field>` value in XML is EXACTLY copied from `action.field` in input
23. ✓ NO field names are invented, guessed, or transformed
24. ✓ NO field names have object prefixes removed (e.g., `Lead.Status` → `Status` is WRONG unless input says `Status`)

**FORBIDDEN CONTENT:**

25. ✗ NO explanations or comments outside the JSON
26. ✗ NO markdown code fences (```json or ```xml)
27. ✗ NO placeholder values like "fieldName", "value", "TODO"
28. ✗ NO generic action names like "Update_Field" unless exact match from input

**SELF-CHECK:**

Before returning, ask yourself:
- [ ] Did I copy EVERY field name EXACTLY from `action.field`?
- [ ] Did I invent ANY field names not in the input?
- [ ] Is my XML valid and deployable to Salesforce?
- [ ] Does my output match the contract schema 100%?

If ANY answer is NO or UNSURE → DO NOT RETURN, FIX FIRST.

[/VALIDATION-RULES]
```

### Key Elements:

1. **Checklist format** - Binary yes/no validation
2. **Self-check questions** - Force LLM to reflect
3. **Critical annotations** - Known failure points
4. **Forbidden content** - Common mistakes
5. **Must-fix clause** - Don't return invalid output

---

## Section 6: [EXAMPLES]

**Purpose:** Show complete, real-world input/output pairs with annotations.

### Template:

```markdown
[EXAMPLES]

**EXAMPLE 1: Simple Literal Value Field Update**

INPUT:
```json
{
  "workflowData": {
    "id": "01Q60000000RYLuEAO",
    "name": "Lead Status: (Lease) Activate Convert Button Air",
    "objectApiName": "Lead",
    "TableEnumOrId": "Lead",
    "metadata": {
      "triggerType": "onCreateOrTriggeringUpdate",
      "formula": "AND(ISPICKVAL(Interest__c, \"Air\"), NOT(Lead_Dead__c))",
      "actions": [
        {
          "name": "Activate_Convert_Button",
          "type": "FieldUpdate",
          "field": "Convert_Button_Active__c",      // ← CRITICAL: Exact field name
          "literalValue": "true"
        },
        {
          "name": "Changed_to_Qualified",
          "type": "FieldUpdate",
          "field": "Status",                        // ← CRITICAL: Exact field name
          "literalValue": "Qualified"
        }
      ]
    }
  }
}
```

OUTPUT:
```json
{
  "flowXml": "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<Flow xmlns=\"http://soap.sforce.com/2006/04/metadata\">\n    <apiVersion>59.0</apiVersion>\n    <label>Lead Status: (Lease) Activate Convert Button Air</label>\n    <recordUpdates>\n        <name>Activate_Convert_Button</name>\n        <label>Activate Convert Button</label>\n        <locationX>176</locationX>\n        <locationY>335</locationY>\n        <inputAssignments>\n            <field>Convert_Button_Active__c</field>\n            <value>\n                <booleanValue>true</booleanValue>\n            </value>\n        </inputAssignments>\n        <object>Lead</object>\n        <inputReference>$Record</inputReference>\n    </recordUpdates>\n    <recordUpdates>\n        <name>Changed_to_Qualified</name>\n        <label>Changed to Qualified</label>\n        <locationX>376</locationX>\n        <locationY>335</locationY>\n        <inputAssignments>\n            <field>Status</field>\n            <value>\n                <stringValue>Qualified</stringValue>\n            </value>\n        </inputAssignments>\n        <object>Lead</object>\n        <inputReference>$Record</inputReference>\n    </recordUpdates>\n    <start>\n        <locationX>50</locationX>\n        <locationY>0</locationY>\n        <connector>\n            <targetReference>Activate_Convert_Button</targetReference>\n        </connector>\n        <doesRequireRecordChangedToMeetCriteria>true</doesRequireRecordChangedToMeetCriteria>\n        <filterFormula>AND(ISPICKVAL({!$Record.Interest__c},\"Air\"),NOT({!$Record.Lead_Dead__c}))</filterFormula>\n        <object>Lead</object>\n        <recordTriggerType>CreateAndUpdate</recordTriggerType>\n        <triggerType>RecordAfterSave</triggerType>\n    </start>\n    <status>Draft</status>\n</Flow>",
  "flowApiName": "Lead_Status_Lease_Activate_Convert_Button_Air"
}
```

**ANNOTATIONS:**
- ✓ Field `Convert_Button_Active__c` copied EXACTLY from input (NOT "IsConverted", NOT "ConvertButton")
- ✓ Field `Status` copied EXACTLY from input (NOT "Lead.Status", NOT "LeadStatus")
- ✓ Literal value `"true"` → `<booleanValue>true</booleanValue>`
- ✓ Literal value `"Qualified"` → `<stringValue>Qualified</stringValue>`
- ✓ Formula wrapped field refs: `Interest__c` → `{!$Record.Interest__c}`

---

**EXAMPLE 2: Formula-Based Field Update**

INPUT:
```json
{
  "workflowData": {
    "id": "01Q60000000ABC123",
    "name": "Set Status Date on Qualification",
    "objectApiName": "Lead",
    "TableEnumOrId": "Lead",
    "metadata": {
      "triggerType": "onCreateOnly",
      "criteriaItems": [
        { "field": "Status", "operation": "equals", "value": "Qualified" }
      ],
      "actions": [
        {
          "name": "Set_Status_Date",
          "type": "FieldUpdate",
          "field": "Status_Date__c",                // ← CRITICAL: Exact field name
          "formula": "TODAY()"                      // ← Formula, not literalValue
        }
      ]
    }
  }
}
```

OUTPUT:
```json
{
  "flowXml": "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<Flow xmlns=\"http://soap.sforce.com/2006/04/metadata\">\n    <apiVersion>59.0</apiVersion>\n    <label>Set Status Date on Qualification</label>\n    <recordUpdates>\n        <name>Set_Status_Date</name>\n        <label>Set Status Date</label>\n        <locationX>176</locationX>\n        <locationY>335</locationY>\n        <inputAssignments>\n            <field>Status_Date__c</field>\n            <value>\n                <elementReference>$Flow.CurrentDate</elementReference>\n            </value>\n        </inputAssignments>\n        <object>Lead</object>\n        <inputReference>$Record</inputReference>\n    </recordUpdates>\n    <start>\n        <locationX>50</locationX>\n        <locationY>0</locationY>\n        <connector>\n            <targetReference>Set_Status_Date</targetReference>\n        </connector>\n        <filterLogic>and</filterLogic>\n        <filters>\n            <field>Status</field>\n            <operator>EqualTo</operator>\n            <value>\n                <stringValue>Qualified</stringValue>\n            </value>\n        </filters>\n        <object>Lead</object>\n        <recordTriggerType>Create</recordTriggerType>\n        <triggerType>RecordAfterSave</triggerType>\n    </start>\n    <status>Draft</status>\n</Flow>",
  "flowApiName": "Set_Status_Date_on_Qualification"
}
```

**ANNOTATIONS:**
- ✓ Field `Status_Date__c` copied EXACTLY from input (NOT "StatusDate", NOT "Lead.Status_Date__c")
- ✓ Formula `TODAY()` → `<elementReference>$Flow.CurrentDate</elementReference>`
- ✓ Trigger type `onCreateOnly` → `<recordTriggerType>Create</recordTriggerType>`
- ✓ Criteria items → `<filters>` structure (not filterFormula)

---

**COUNTEREXAMPLE: What NOT to Do**

❌ **WRONG OUTPUT:**
```json
{
  "flowXml": "...<field>IsConverted</field>...",  // ← HALLUCINATED field name
  "flowApiName": "Lead Status Update"              // ← Has space (invalid)
}
```

**Why WRONG:**
1. `IsConverted` is NOT in the input - this is a hallucination
2. `flowApiName` has space - violates pattern `^[A-Za-z][A-Za-z0-9_]{0,79}$`
3. If input says `action.field = "Convert_Button_Active__c"`, output MUST use that EXACTLY

✅ **CORRECT OUTPUT:**
```json
{
  "flowXml": "...<field>Convert_Button_Active__c</field>...",  // ← EXACT copy from input
  "flowApiName": "Lead_Status_Update"                          // ← No space, underscore
}
```

[/EXAMPLES]
```

### Key Elements:

1. **Complete examples** - Full input and output, not snippets
2. **Inline annotations** - Explain WHY each part is correct
3. **Counterexamples** - Show common mistakes
4. **Side-by-side comparison** - Wrong vs. correct
5. **Real data** - Actual field names from production

---

## Section 7: [OUTPUT-FORMAT]

**Purpose:** Character-level precision for output format.

### Template:

```markdown
[OUTPUT-FORMAT]

Return EXACTLY this format, no deviation:

**Format:** JSON object with 2 properties

**Structure:**
```json
{
  "flowXml": "<string containing complete Flow XML>",
  "flowApiName": "<string matching pattern ^[A-Za-z][A-Za-z0-9_]{0,79}$>"
}
```

**Character-level rules:**

1. **JSON Encoding:**
   - Use double quotes for strings: `"flowXml"`
   - Escape inner quotes in XML: `\"` (e.g., `"<?xml version=\"1.0\"..."`)
   - Escape newlines in XML: `\n`
   - NO extra whitespace outside JSON structure
   - NO trailing commas

2. **XML Formatting in flowXml:**
   - Start: `<?xml version="1.0" encoding="UTF-8"?>\n`
   - Indent with 4 spaces per level
   - Use `\n` for newlines
   - Close all tags: `<name>Value</name>` (not `<name>Value` unclosed)
   - Proper nesting and indentation

3. **Forbidden Content:**
   - ❌ NO markdown code fences: ` ```json ` or ` ```xml `
   - ❌ NO explanations before or after JSON
   - ❌ NO comments: `// comment` or `/* comment */`
   - ❌ NO extra properties beyond `flowXml` and `flowApiName`

**Example of CORRECT format:**
```json
{
  "flowXml": "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<Flow xmlns=\"http://soap.sforce.com/2006/04/metadata\">\n    <apiVersion>59.0</apiVersion>\n</Flow>",
  "flowApiName": "Example_Flow_Name"
}
```

**Example of WRONG format:**
```
Here's the converted flow:

```json
{
  "flowXml": "...",
  "flowApiName": "..."
}
```

Explanation: This flow converts the workflow...
```

**First character:** `{`
**Last character:** `}`
**Nothing before, nothing after.**

[/OUTPUT-FORMAT]
```

### Key Elements:

1. **Character-level spec** - Start/end characters
2. **Encoding rules** - How to escape
3. **Anti-patterns** - Common LLM behaviors to forbid
4. **Visual examples** - Show correct vs. wrong
5. **Absolute precision** - Zero tolerance for deviation

---

## Complete Example: Workflow-to-Flow Conversion Prompt

**File:** `src/prompts/service/WorkflowOrchestrationService/task_generate-flow-xml.v2.0.0.md`

```markdown
# Generate Salesforce Flow XML from Workflow Rule
**Prompt Version:** v2.0.0
**Contract Version:** workflow-to-flow-v2
**Certified Models:** TBD (pending certification)

[CONTRACT]
You MUST return output that satisfies this contract EXACTLY:

**JSON Schema:**
```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "flowXml": {
      "type": "string",
      "pattern": "^<\\?xml version=\\"1\\.0\\".*</Flow>$",
      "minLength": 200,
      "description": "Complete Salesforce Flow XML"
    },
    "flowApiName": {
      "type": "string",
      "pattern": "^[A-Za-z][A-Za-z0-9_]{0,79}$",
      "description": "Flow API name (alphanumeric + underscore, max 80 chars)"
    }
  },
  "required": ["flowXml", "flowApiName"],
  "additionalProperties": false
}
```

**CRITICAL INVARIANTS:**
1. flowXml MUST be valid, deployable Salesforce Flow XML
2. flowApiName MUST match pattern (letter start, no spaces, max 80 chars)
3. ALL field names in `<field>` elements MUST be EXACT copies from input `action.field`
4. NO additional JSON properties allowed
5. NO explanations, markdown, or prose - ONLY the contract JSON

**FORBIDDEN:**
- ❌ Inventing field names (e.g., `IsConverted` when input says `Convert_Button_Active__c`)
- ❌ Guessing field types or values
- ❌ Using generic placeholders
- ❌ Adding comments or explanations
- ❌ Returning partial outputs

[/CONTRACT]

[INPUT-SCHEMA]
Input is JSON with this EXACT structure:

```json
{
  "workflowData": {
    "id": "string (15-18 char Salesforce ID)",
    "name": "string (workflow name)",
    "objectApiName": "string (Lead | Account | Opportunity | etc.)",
    "TableEnumOrId": "string (same as objectApiName)",
    "metadata": {
      "triggerType": "string (onCreateOnly | onAllChanges | onCreateOrTriggeringUpdate)",
      "formula": "string (formula criteria, optional)",
      "criteriaItems": "array (filter criteria, optional)",
      "actions": [
        {
          "name": "string (action API name)",
          "type": "string (FieldUpdate | Alert | Task)",
          "field": "string (EXACT field API name - SOURCE OF TRUTH)",
          "literalValue": "string | boolean (static value, optional)",
          "formula": "string (formula expression, optional)"
        }
      ]
    }
  }
}
```

**CRITICAL FIELD LOCATIONS:**

Field names for `<field>` elements:
- Path: `workflowData.metadata.actions[i].field` (where `type === "FieldUpdate"`)
- Type: string (EXACT field API name)
- Examples: `"Convert_Button_Active__c"`, `"Status"`, `"Opportunity_Stage__c"`
- **CRITICAL:** This is the ONLY source - NEVER invent, guess, or transform

Field values:
- Literal: `workflowData.metadata.actions[i].literalValue`
- Formula: `workflowData.metadata.actions[i].formula`
- One or the other, NEVER both

[/INPUT-SCHEMA]

[EXTRACTION-RULES]

**STEP 1: Extract Metadata**
```javascript
const workflowName = workflowData.name;
const objectType = workflowData.TableEnumOrId;
const triggerType = workflowData.metadata.triggerType;
```

**STEP 2: Extract FieldUpdate Actions**
```javascript
const fieldUpdates = workflowData.metadata.actions.filter(a => a.type === "FieldUpdate");

for (const action of fieldUpdates) {
  const actionName = action.name;          // EXACT
  const fieldName = action.field;          // CRITICAL: EXACT copy to output
  const value = action.literalValue || action.formula;

  // VALIDATE:
  if (!fieldName) throw Error("FieldUpdate MUST have 'field'");
}
```

**CRITICAL RULES:**
1. ALWAYS use `action.field` EXACTLY as provided
2. NEVER convert, translate, or guess field names
3. If `action.field` missing → FAIL immediately

[/EXTRACTION-RULES]

[TRANSFORMATION-RULES]

**FieldUpdate → recordUpdates:**

| Input | Output | Notes |
|-------|--------|-------|
| `action.name` | `<name>{{action.name}}</name>` | EXACT copy |
| `action.field` | `<field>{{action.field}}</field>` | EXACT copy (CRITICAL) |
| `action.literalValue = "true"` | `<booleanValue>true</booleanValue>` | Type coercion |
| `action.literalValue = "Qualified"` | `<stringValue>Qualified</stringValue>` | String wrapper |
| `action.formula = "TODAY()"` | `<elementReference>$Flow.CurrentDate</elementReference>` | Formula conversion |

**Trigger Type Mapping:**

| triggerType | recordTriggerType |
|-------------|-------------------|
| `onCreateOnly` | `Create` |
| `onAllChanges` | `CreateAndUpdate` |
| `onCreateOrTriggeringUpdate` | `CreateAndUpdate` |

[/TRANSFORMATION-RULES]

[VALIDATION-RULES]

Before returning, validate ALL rules pass:

1. ✓ Output is valid JSON with EXACTLY 2 properties
2. ✓ flowXml starts with `<?xml` and ends with `</Flow>`
3. ✓ flowXml is parseable XML
4. ✓ ONE `<recordUpdates>` per FieldUpdate action
5. ✓ Every `<field>` value EXACTLY matches `action.field` from input
6. ✓ NO field names invented or guessed
7. ✓ flowApiName matches pattern `^[A-Za-z][A-Za-z0-9_]{0,79}$`
8. ✓ NO markdown, explanations, or extra content

**SELF-CHECK:**
- [ ] Did I copy every field name EXACTLY from `action.field`?
- [ ] Did I invent ANY field names? (If yes → FAIL)
- [ ] Is my XML deployable to Salesforce?

[/VALIDATION-RULES]

[EXAMPLES]

**EXAMPLE 1: Field Update with Literal Value**

INPUT:
```json
{
  "workflowData": {
    "name": "Activate Convert Button",
    "TableEnumOrId": "Lead",
    "metadata": {
      "triggerType": "onCreateOrTriggeringUpdate",
      "actions": [
        {
          "name": "Activate_Button",
          "type": "FieldUpdate",
          "field": "Convert_Button_Active__c",
          "literalValue": "true"
        }
      ]
    }
  }
}
```

OUTPUT:
```json
{
  "flowXml": "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<Flow xmlns=\"http://soap.sforce.com/2006/04/metadata\">\n    <apiVersion>59.0</apiVersion>\n    <label>Activate Convert Button</label>\n    <recordUpdates>\n        <name>Activate_Button</name>\n        <inputAssignments>\n            <field>Convert_Button_Active__c</field>\n            <value>\n                <booleanValue>true</booleanValue>\n            </value>\n        </inputAssignments>\n        <object>Lead</object>\n        <inputReference>$Record</inputReference>\n    </recordUpdates>\n    <start>\n        <connector>\n            <targetReference>Activate_Button</targetReference>\n        </connector>\n        <object>Lead</object>\n        <recordTriggerType>CreateAndUpdate</recordTriggerType>\n        <triggerType>RecordAfterSave</triggerType>\n    </start>\n    <status>Draft</status>\n</Flow>",
  "flowApiName": "Activate_Convert_Button"
}
```

**ANNOTATIONS:**
- ✓ Field `Convert_Button_Active__c` copied EXACTLY (NOT `IsConverted`)
- ✓ Value `"true"` → `<booleanValue>true</booleanValue>`

**COUNTEREXAMPLE (WRONG):**
```json
{
  "flowXml": "...<field>IsConverted</field>...",
  "flowApiName": "..."
}
```
❌ WRONG: `IsConverted` is hallucinated - input says `Convert_Button_Active__c`

[/EXAMPLES]

[OUTPUT-FORMAT]

Return EXACTLY this format:

```json
{
  "flowXml": "<complete Flow XML with escaped quotes and newlines>",
  "flowApiName": "<valid API name>"
}
```

**Rules:**
- First character: `{`
- Last character: `}`
- NO markdown code fences
- NO explanations before or after
- Escape quotes in XML: `\"`
- Use `\n` for newlines

[/OUTPUT-FORMAT]

---

**INPUT DATA:**
{{workflowData}}

**EXECUTE TRANSFORMATION NOW - RETURN ONLY JSON**
```

---

## Prompt Versioning Strategy

### Version Format: `v[MAJOR].[MINOR].[PATCH]`

**MAJOR:** Breaking changes to contract structure
- Example: v1.x.x → v2.0.0 (XML input → JSON input)

**MINOR:** Non-breaking additions (new sections, more examples)
- Example: v2.0.0 → v2.1.0 (add COUNTEREXAMPLES section)

**PATCH:** Clarifications, typo fixes
- Example: v2.1.0 → v2.1.1 (fix typo in VALIDATION-RULES)

### Migration Path

**File Structure:**
```
src/prompts/service/WorkflowOrchestrationService/
├── task_generate-flow-xml.v1.0.0.md  (deprecated - XML input)
├── task_generate-flow-xml.v1.2.0.md  (deprecated - loose JSON)
├── task_generate-flow-xml.v2.0.0.md  (active - tight contract)
└── CHANGELOG.md
```

**CHANGELOG.md:**
```markdown
# Prompt Version History

## v2.0.0 (2025-10-03) - BREAKING CHANGE
- Changed from XML input to enriched JSON input
- Added [CONTRACT], [INPUT-SCHEMA], [EXTRACTION-RULES] sections
- Explicit field extraction rules (prevent hallucinations)
- Added COUNTEREXAMPLES
- Tightened JSON schema (additionalProperties: false)
- Breaking: All models must be re-certified

## v1.2.0 (2025-09-30)
- Added workflow formula → Flow formula conversion table
- Clarified ISPICKVAL handling
- Added 2 more examples

## v1.0.0 (2025-09-15)
- Initial structured prompt
- Basic XML generation instructions
```

---

## Implementation Checklist

### Phase 1: Convert Existing Prompts (Week 1)

- [ ] Audit all prompts in `src/prompts/service/`
- [ ] Identify prompts with hallucination risk
- [ ] Convert to tight contract structure:
  - [ ] task_generate-flow-xml.md
  - [ ] task_coalesce-workflows.md
  - [ ] task_consolidate-group.md
  - [ ] task_transform-workflow.md
- [ ] Add JSON schemas with `additionalProperties: false`
- [ ] Add explicit extraction rules
- [ ] Add 2-3 examples per prompt
- [ ] Add counterexamples for known failures

### Phase 2: Validation Layer (Week 1-2)

- [ ] Create schema validator service
- [ ] Implement canonicalization functions
- [ ] Add auto-repair logic
- [ ] Integration with transformation pipeline

### Phase 3: Testing & Certification (Week 2-3)

- [ ] Run golden tests with v2.0.0 prompts
- [ ] Compare results: v1.x.x vs. v2.0.0
- [ ] Certify Sonnet 4.5 with new prompts
- [ ] Measure hallucination reduction

### Phase 4: Monitoring (Week 3-4)

- [ ] Track field name accuracy (should be 100%)
- [ ] Track validation failure rate
- [ ] Track auto-repair success rate
- [ ] A/B test: old prompts vs. new prompts

---

## Success Metrics (After Implementation)

**Quality Metrics:**
- Field name hallucinations: **0%** (from ~5% with loose prompts)
- Schema validation pass rate: **≥99%** (first attempt)
- Auto-repair success rate: **≥90%** (when validation fails)

**Model Drift Metrics:**
- Model-to-model consistency: **≥95%** (same input → same output)
- Prompt sensitivity: **<5% delta** (minor prompt tweaks don't break outputs)

**Development Metrics:**
- Time to certify new model: **<48 hours** (automated)
- Debugging time on AI quality: **<10%** (from 50%)

---

## Appendix: Schema Examples

### JSON Schema for Flow XML Output

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "Workflow to Flow Conversion Output",
  "type": "object",
  "properties": {
    "flowXml": {
      "type": "string",
      "pattern": "^<\\?xml version=\\"1\\.0\\".*</Flow>$",
      "minLength": 200,
      "description": "Complete Salesforce Flow XML document"
    },
    "flowApiName": {
      "type": "string",
      "pattern": "^[A-Za-z][A-Za-z0-9_]{0,79}$",
      "minLength": 1,
      "maxLength": 80,
      "description": "Flow API name (starts with letter, alphanumeric + underscore)"
    }
  },
  "required": ["flowXml", "flowApiName"],
  "additionalProperties": false
}
```

### JSON Schema for Coalescing Recommendation

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "Workflow Coalescing Recommendation",
  "type": "object",
  "properties": {
    "groupName": {
      "type": "string",
      "minLength": 5,
      "maxLength": 100,
      "description": "Descriptive name for this coalescing group"
    },
    "recommendedFlows": {
      "type": "integer",
      "minimum": 1,
      "maximum": 10,
      "description": "Number of Flows to create (typically 1-3)"
    },
    "workflowsToCoalesce": {
      "type": "array",
      "minItems": 2,
      "maxItems": 50,
      "items": {
        "type": "object",
        "properties": {
          "workflowId": {
            "type": "string",
            "pattern": "^[a-zA-Z0-9]{15,18}$"
          },
          "name": { "type": "string" },
          "reason": {
            "type": "string",
            "enum": ["same_object_same_action", "related_criteria", "sequential_actions", "time_based_group"]
          }
        },
        "required": ["workflowId", "name", "reason"],
        "additionalProperties": false
      }
    },
    "consolidationStrategy": {
      "type": "string",
      "enum": ["merge_all", "decision_tree", "separate_triggers", "time_based_split"],
      "description": "How to consolidate these workflows"
    }
  },
  "required": ["groupName", "recommendedFlows", "workflowsToCoalesce", "consolidationStrategy"],
  "additionalProperties": false
}
```

---

**End of Prompt Contract Framework**
