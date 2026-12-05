/**
 * Flow XML Schema for Structured Outputs
 *
 * This schema ensures the LLM returns valid, well-formed Flow XML.
 * Used with the working fallback transformation (direct Workflow → XML).
 *
 * NOTE: This is a simplified schema that validates the XML structure
 * without being overly strict about every possible Flow element.
 */

export const FlowXMLSchema = {
  type: "object",
  description: "Complete Salesforce Flow XML structure",
  properties: {
    flowXML: {
      type: "string",
      description: "Complete Flow XML string starting with <?xml version=\"1.0\"?> and containing <Flow> root element"
    },
    metadata: {
      type: "object",
      description: "Metadata about the generated Flow",
      properties: {
        flowName: {
          type: "string",
          description: "Flow API name (alphanumeric + underscore)"
        },
        flowLabel: {
          type: "string",
          description: "Human-readable Flow label"
        },
        triggerObject: {
          type: "string",
          description: "Salesforce object that triggers this Flow (e.g., 'Lead', 'Account')"
        },
        processType: {
          type: "string",
          enum: ["AutoLaunchedFlow", "Workflow"],
          description: "Flow process type"
        },
        elementCount: {
          type: "object",
          description: "Count of each element type in the Flow",
          properties: {
            start: { type: "integer", description: "Number of start elements (should be 1)" },
            decisions: { type: "integer", description: "Number of decision elements" },
            assignments: { type: "integer", description: "Number of assignment elements" },
            recordUpdates: { type: "integer", description: "Number of recordUpdate elements" },
            recordCreates: { type: "integer", description: "Number of recordCreate elements" },
            actionCalls: { type: "integer", description: "Number of actionCall elements" }
          }
        },
        actionsMapped: {
          type: "array",
          description: "List of workflow actions that were successfully mapped to Flow elements",
          items: {
            type: "object",
            properties: {
              workflowActionName: { type: "string" },
              workflowActionType: { type: "string" },
              flowElementName: { type: "string" },
              flowElementType: { type: "string" }
            },
            required: ["workflowActionName", "workflowActionType", "flowElementName", "flowElementType"]
          }
        },
        warnings: {
          type: "array",
          description: "Any warnings or special considerations for this Flow",
          items: { type: "string" }
        }
      },
      required: ["flowName", "triggerObject", "processType", "elementCount", "actionsMapped"]
    }
  },
  required: ["flowXML", "metadata"]
};

/**
 * Example of expected output with this schema
 */
export const FlowXMLSchemaExample = {
  flowXML: `<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>59.0</apiVersion>
    <label>Lead Status Update</label>
    <processType>AutoLaunchedFlow</processType>
    <start>
        <locationX>50</locationX>
        <locationY>0</locationY>
        <connector>
            <targetReference>Check_Status</targetReference>
        </connector>
        <filterLogic>and</filterLogic>
        <filters>
            <field>Status</field>
            <operator>IsChanged</operator>
            <value>
                <booleanValue>true</booleanValue>
            </value>
        </filters>
        <object>Lead</object>
        <recordTriggerType>Update</recordTriggerType>
        <triggerType>RecordAfterSave</triggerType>
    </start>
    <decisions>
        <name>Check_Status</name>
        <label>Check Status</label>
        <locationX>250</locationX>
        <locationY>0</locationY>
        <defaultConnectorLabel>Default</defaultConnectorLabel>
        <rules>
            <name>Status_Changed_to_Unqualified</name>
            <conditionLogic>and</conditionLogic>
            <conditions>
                <leftValueReference>$Record.Status</leftValueReference>
                <operator>EqualTo</operator>
                <rightValue>
                    <stringValue>Unqualified</stringValue>
                </rightValue>
            </conditions>
            <connector>
                <targetReference>Update_Interest</targetReference>
            </connector>
            <label>Status Changed to Unqualified</label>
        </rules>
    </decisions>
    <recordUpdates>
        <name>Update_Interest</name>
        <label>Update Interest Field</label>
        <locationX>450</locationX>
        <locationY>0</locationY>
        <inputAssignments>
            <field>Interest__c</field>
            <value>
                <stringValue>Low</stringValue>
            </value>
        </inputAssignments>
        <inputReference>$Record</inputReference>
    </recordUpdates>
</Flow>`,
  metadata: {
    flowName: "Lead_Status_Update",
    flowLabel: "Lead Status Update",
    triggerObject: "Lead",
    processType: "AutoLaunchedFlow",
    elementCount: {
      start: 1,
      decisions: 1,
      assignments: 0,
      recordUpdates: 1,
      recordCreates: 0,
      actionCalls: 0
    },
    actionsMapped: [
      {
        workflowActionName: "Update_Interest_Field",
        workflowActionType: "FieldUpdate",
        flowElementName: "Update_Interest",
        flowElementType: "recordUpdates"
      }
    ],
    warnings: []
  }
};
