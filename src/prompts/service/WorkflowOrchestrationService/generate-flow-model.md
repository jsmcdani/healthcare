# Generate Flow Model from Workflow Rule

## Context
Convert a Salesforce Workflow Rule into a canonical Flow model structure that can be transformed into Flow XML.

## Workflow Rule Input
```xml
{{workflowRuleXML}}
```

## Conversion Rules

### Trigger Context Decision
- **Before-save**: ONLY if all actions are same-record field updates
- **After-save**: For emails, tasks, cross-object updates, time-based actions

### Element Mapping
| Workflow Element | Flow Element |
|-----------------|--------------|
| Rule Criteria | Entry Conditions + Decision |
| Field Update (same) | Assignment (Before) or Update Records (After) |
| Field Update (cross) | Get Records + Update Records |
| Email Alert | Action: Email Alert |
| Task | Create Records (Task) |
| Time-based | Scheduled Path |
| Outbound Message | HTTP Callout or Apex Action |

## Required Flow Model Structure
```yaml
flow:
  object: <API_Name>
  label: <Flow_Label>
  apiName: <Flow_API_Name>
  trigger:
    type: RECORD_TRIGGERED
    triggerType: CREATE | CREATE_OR_UPDATE | UPDATE | DELETE
    recordTriggerType: BEFORE_SAVE | AFTER_SAVE
  entryConditions:
    logic: <AND|OR|CUSTOM>
    conditions:
      - field: <field_path>
        operator: <EQUALS|NOT_EQUALS|GREATER_THAN|etc>
        value: <value>
  elements:
    decisions:
      - apiName: DEC_<WFR_Name>
        label: <Decision_Label>
        defaultConnector: <next_element>
        rules:
          - name: <outcome_name>
            label: <outcome_label>
            conditionLogic: <AND|OR|CUSTOM>
            conditions: [...]
            connector: <next_element>
    assignments:
      - apiName: ASGN_<Name>
        label: <Assignment_Label>
        assignments:
          - field: <field_reference>
            operator: <ASSIGN|ADD|SUBTRACT>
            value: <value_or_formula>
    recordUpdates:
      - apiName: UPD_<Name>
        label: <Update_Label>
        object: <object_name>
        filterLogic: <filter>
        fields:
          - field: <field_name>
            value: <value>
    recordCreates:
      - apiName: CREATE_<Name>
        label: <Create_Label>
        object: Task
        fields:
          - field: Subject
            value: <subject>
          - field: OwnerId
            value: <owner>
    scheduledPaths:
      - apiName: SCH_<Name>
        label: <Schedule_Label>
        offsetNumber: <number>
        offsetUnit: Minutes|Hours|Days
        recordField: <date_field>
        connector: <element_to_execute>
    actions:
      - apiName: ACT_<Name>
        actionType: emailAlert
        actionName: <email_alert_name>
  connectors:
    - from: <element>
      to: <element>
```

## Special Handling

### Re-evaluation Logic
If workflow has "Re-evaluate after field change":
- Option 1: Enable Flow recursion with entry guards
- Option 2: Add explicit loop-back logic with stage tracking

### Time-based Actions
For each time trigger:
- Create Scheduled Path with same offset
- Add re-check conditions at execution time
- Handle "remove from queue" scenarios

### Field Update Conflicts
When multiple updates target same field:
- Define priority order
- Add ISCHANGED checks
- Document conflict resolution

## Output
Generate the complete FLOW_MODEL that preserves all workflow functionality while following Flow best practices.