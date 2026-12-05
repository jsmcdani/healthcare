/**
 * IR Plan JSON Schema for Workflow-to-Flow Transformations
 *
 * This schema defines the exact structure for Intermediate Representation (IR) plans
 * that Claude generates when transforming Workflow Rules to Flows.
 *
 * Used with Claude Structured Outputs to guarantee 100% valid IR plans.
 */

export const IRPlanSchema = {
  type: "object",
  description: "Complete IR plan for transforming a Workflow Rule to a Salesforce Flow",
  properties: {
    plan: {
      type: "object",
      description: "The Flow IR plan with all elements and connections",
      properties: {
        name: {
          type: "string",
          description: "Flow API name (alphanumeric + underscore, starts with letter, max 80 chars)",
          pattern: "^[A-Za-z][A-Za-z0-9_]{0,79}$"
        },
        label: {
          type: "string",
          description: "Human-readable Flow label"
        },
        apiVersion: {
          type: "string",
          description: "Salesforce API version (e.g., '59.0', '60.0')",
          pattern: "^\\d+\\.0$"
        },
        processType: {
          type: "string",
          enum: ["RecordTriggeredFlow", "AutoLaunchedFlow", "Workflow"],
          description: "Flow process type"
        },
        optimization: {
          type: "string",
          enum: ["FAST_FIELD_UPDATES", "ACTIONS_AND_RELATED_RECORDS"],
          description: "Optimization strategy: FAST (before-save) or ACTIONS (after-save)"
        },
        recordTrigger: {
          type: "object",
          description: "Trigger configuration for record-triggered flows",
          properties: {
            object: {
              type: "string",
              description: "Salesforce object API name (e.g., 'Lead', 'Account')"
            },
            triggerType: {
              type: "string",
              enum: ["onCreate", "onCreateOrUpdate"],
              description: "When the Flow triggers"
            },
            triggerTiming: {
              type: "string",
              enum: ["beforeSave", "afterSave"],
              description: "Execution timing relative to record save"
            },
            recordTriggerType: {
              type: "string",
              enum: ["create", "update", "createAndUpdate"],
              description: "Create, update, or both"
            }
          },
          required: ["object", "triggerType", "triggerTiming"]
        },
        variables: {
          type: "array",
          description: "Flow variables (optional)",
          items: {
            type: "object",
            properties: {
              name: {
                type: "string",
                description: "Variable name"
              },
              dataType: {
                type: "string",
                enum: ["String", "Number", "Boolean", "Date", "DateTime", "Picklist", "Currency", "SObject"],
                description: "Variable data type"
              },
              isInput: {
                type: "boolean",
                description: "Whether this is an input variable"
              },
              isOutput: {
                type: "boolean",
                description: "Whether this is an output variable"
              },
              objectType: {
                type: "string",
                description: "SObject type if dataType is SObject"
              },
              value: {
                type: "object",
                description: "Default value (optional)",
                properties: {
                  stringValue: { type: "string" },
                  numberValue: { type: "number" },
                  booleanValue: { type: "boolean" }
                }
              }
            },
            required: ["name", "dataType"]
          }
        },
        nodes: {
          type: "array",
          description: "Flow elements (Start, Decision, Assignment, RecordUpdate, etc.)",
          items: {
            type: "object",
            properties: {
              type: {
                type: "string",
                enum: [
                  "Start",
                  "Decision",
                  "Assignment",
                  "RecordUpdate",
                  "RecordCreate",
                  "RecordLookup",
                  "ActionCall",
                  "Loop",
                  "Subflow",
                  "End"
                ],
                description: "Element type"
              },
              name: {
                type: "string",
                description: "Element API name (unique, alphanumeric + underscore)",
                pattern: "^[A-Za-z][A-Za-z0-9_]{0,79}$"
              },
              label: {
                type: "string",
                description: "Element label shown in Flow Builder"
              },
              locationX: {
                type: "integer",
                description: "X coordinate in Flow Builder canvas"
              },
              locationY: {
                type: "integer",
                description: "Y coordinate in Flow Builder canvas"
              },

              // Decision-specific fields
              rules: {
                type: "array",
                description: "Decision rules (for Decision elements only)",
                items: {
                  type: "object",
                  properties: {
                    name: {
                      type: "string",
                      description: "Rule API name"
                    },
                    label: {
                      type: "string",
                      description: "Rule label"
                    },
                    conditionLogic: {
                      type: "string",
                      enum: ["and", "or", "custom"],
                      description: "How to combine conditions"
                    },
                    conditions: {
                      type: "array",
                      description: "Conditions for this rule",
                      items: {
                        type: "object",
                        properties: {
                          leftValueReference: {
                            type: "string",
                            description: "Left side of comparison (e.g., '$Record.Status')"
                          },
                          operator: {
                            type: "string",
                            enum: [
                              "EqualTo", "NotEqualTo",
                              "GreaterThan", "LessThan", "GreaterThanOrEqualTo", "LessThanOrEqualTo",
                              "StartsWith", "EndsWith", "Contains", "IsNull",
                              "IsChanged", "WasSelected"
                            ],
                            description: "Comparison operator"
                          },
                          rightValue: {
                            type: "object",
                            description: "Right side value",
                            properties: {
                              stringValue: { type: "string" },
                              numberValue: { type: "number" },
                              booleanValue: { type: "boolean" },
                              elementReference: { type: "string" }
                            }
                          }
                        },
                        required: ["leftValueReference", "operator"]
                      }
                    }
                  },
                  required: ["name", "label", "conditionLogic", "conditions"]
                }
              },
              defaultConnectorLabel: {
                type: "string",
                description: "Label for default connector (Decision elements)"
              },

              // Assignment-specific fields
              assignmentItems: {
                type: "array",
                description: "Assignments (for Assignment elements)",
                items: {
                  type: "object",
                  properties: {
                    assignToReference: {
                      type: "string",
                      description: "Target variable/field (e.g., '$Record.Status')"
                    },
                    operator: {
                      type: "string",
                      enum: ["Assign", "Add", "Subtract", "AddItem"],
                      description: "Assignment operator"
                    },
                    value: {
                      type: "object",
                      description: "Value to assign",
                      properties: {
                        stringValue: { type: "string" },
                        numberValue: { type: "number" },
                        booleanValue: { type: "boolean" },
                        elementReference: { type: "string" }
                      }
                    }
                  },
                  required: ["assignToReference", "operator", "value"]
                }
              },

              // RecordUpdate/RecordCreate fields
              object: {
                type: "string",
                description: "SObject type (for RecordUpdate/RecordCreate/RecordLookup)"
              },
              inputReference: {
                type: "string",
                description: "Record reference to update (e.g., '$Record', '$Record.CaseId')"
              },
              inputAssignments: {
                type: "array",
                description: "Field assignments (for RecordUpdate/RecordCreate)",
                items: {
                  type: "object",
                  properties: {
                    field: {
                      type: "string",
                      description: "Field API name (without object prefix)"
                    },
                    value: {
                      type: "object",
                      description: "Value to assign",
                      properties: {
                        stringValue: { type: "string" },
                        numberValue: { type: "number" },
                        booleanValue: { type: "boolean" },
                        elementReference: { type: "string" }
                      }
                    }
                  },
                  required: ["field", "value"]
                }
              },
              storeOutputAutomatically: {
                type: "boolean",
                description: "Whether to store output (RecordCreate)"
              },

              // RecordLookup fields
              queriedFields: {
                type: "array",
                description: "Fields to query (RecordLookup)",
                items: { type: "string" }
              },
              filterLogic: {
                type: "string",
                description: "Filter logic (RecordLookup)"
              },
              filters: {
                type: "array",
                description: "Query filters (RecordLookup)",
                items: {
                  type: "object",
                  properties: {
                    field: { type: "string" },
                    operator: { type: "string" },
                    value: { type: "object" }
                  }
                }
              },
              outputReference: {
                type: "string",
                description: "Variable to store result (RecordLookup)"
              },

              // ActionCall fields
              actionType: {
                type: "string",
                enum: ["emailAlert", "emailSimple", "chatterPost", "apex"],
                description: "Action type (ActionCall)"
              },
              actionName: {
                type: "string",
                description: "Email alert name or apex class (ActionCall)"
              },
              flowTransactionModel: {
                type: "string",
                enum: ["CurrentTransaction", "Automatic"],
                description: "Transaction model (ActionCall)"
              },
              inputParameters: {
                type: "array",
                description: "Action input parameters (ActionCall)",
                items: {
                  type: "object",
                  properties: {
                    name: { type: "string" },
                    value: { type: "object" }
                  }
                }
              }
            },
            required: ["type", "name", "label"]
          }
        },
        connectors: {
          type: "array",
          description: "Connections between elements",
          items: {
            type: "object",
            properties: {
              from: {
                type: "string",
                description: "Source element name"
              },
              to: {
                type: "string",
                description: "Target element name"
              },
              condition: {
                type: "string",
                description: "Optional: Rule name for conditional connection (Decision outcomes)"
              }
            },
            required: ["from", "to"]
          }
        },
        scheduledPaths: {
          type: "array",
          description: "Time-based workflow actions (scheduled paths)",
          items: {
            type: "object",
            properties: {
              name: {
                type: "string",
                description: "Scheduled path name"
              },
              label: {
                type: "string",
                description: "Scheduled path label"
              },
              offset: {
                type: "object",
                properties: {
                  value: {
                    type: "integer",
                    description: "Time offset value"
                  },
                  unit: {
                    type: "string",
                    enum: ["MINUTE", "HOUR", "DAY"],
                    description: "Time unit"
                  }
                },
                required: ["value", "unit"]
              },
              baseField: {
                type: "string",
                description: "Date/datetime field to calculate from (e.g., 'CreatedDate', 'LastModifiedDate')"
              },
              entryCriteriaRef: {
                type: "string",
                description: "Decision element name that gates entry"
              },
              actions: {
                type: "array",
                description: "Actions to execute on this schedule",
                items: {
                  type: "string",
                  description: "Node name of action element"
                }
              }
            },
            required: ["name", "offset", "baseField"]
          }
        }
      },
      required: ["name", "label", "apiVersion", "processType", "optimization", "recordTrigger", "nodes", "connectors"]
    },
    decisionLog: {
      type: "array",
      description: "Log of non-trivial mapping decisions (for debugging and transparency)",
      items: {
        type: "object",
        properties: {
          rule: {
            type: "string",
            description: "Mapping rule applied"
          },
          input: {
            type: "string",
            description: "Input data that triggered this rule"
          },
          decision: {
            type: "string",
            description: "Decision made"
          },
          rationale: {
            type: "string",
            description: "Explanation of why this decision was made"
          }
        },
        required: ["rule", "decision", "rationale"]
      }
    },
    checklist: {
      type: "object",
      description: "Validation checklist - all must be true for valid plan",
      properties: {
        hasDefaultConnectorForEveryDecision: {
          type: "boolean",
          description: "Every Decision node has a defaultConnector"
        },
        noOrphanElements: {
          type: "boolean",
          description: "Every node is reachable from Start"
        },
        noDeadEnds: {
          type: "boolean",
          description: "Every non-End node has an outgoing connector"
        },
        everyRecordUpdateHasFields: {
          type: "boolean",
          description: "Every RecordUpdate has at least one field assignment"
        },
        everyRecordUpdateHasTargetRefOrWhere: {
          type: "boolean",
          description: "Every RecordUpdate has inputReference or whereClause"
        },
        scheduledPathsCoverAllTimeBasedActions: {
          type: "boolean",
          description: "All time-based actions mapped to scheduledPaths"
        },
        noScreenElementsInRecordTriggeredFlow: {
          type: "boolean",
          description: "No Screen or Wait elements in record-triggered flow"
        },
        beforeVsAfterChoiceValid: {
          type: "boolean",
          description: "Optimization choice follows selection rules"
        },
        everyReferencedEmailAlertExistsInCatalog: {
          type: "boolean",
          description: "All email alerts exist in org"
        },
        everyResourceRefResolved: {
          type: "boolean",
          description: "All $Record references and variables are valid"
        },
        namesValidAndUnique: {
          type: "boolean",
          description: "All node names follow naming pattern and are unique"
        }
      },
      required: [
        "hasDefaultConnectorForEveryDecision",
        "noOrphanElements",
        "noDeadEnds",
        "everyRecordUpdateHasFields",
        "everyRecordUpdateHasTargetRefOrWhere",
        "scheduledPathsCoverAllTimeBasedActions",
        "noScreenElementsInRecordTriggeredFlow",
        "beforeVsAfterChoiceValid",
        "everyReferencedEmailAlertExistsInCatalog",
        "everyResourceRefResolved",
        "namesValidAndUnique"
      ]
    }
  },
  required: ["plan", "checklist"]
};

/**
 * Helper: Get schema for simple field update (FAST_FIELD_UPDATES optimization)
 * Example of a minimal valid IR plan
 */
export const MinimalIRPlanExample = {
  plan: {
    name: "Update_Priority",
    label: "Update Priority",
    apiVersion: "59.0",
    processType: "RecordTriggeredFlow",
    optimization: "FAST_FIELD_UPDATES",
    recordTrigger: {
      object: "Account",
      triggerType: "onCreate",
      triggerTiming: "beforeSave",
      recordTriggerType: "create"
    },
    variables: [],
    nodes: [
      {
        type: "Start",
        name: "Start_1",
        label: "Start",
        locationX: 50,
        locationY: 50
      },
      {
        type: "Decision",
        name: "GateCriteria",
        label: "Check Entry Criteria",
        locationX: 200,
        locationY: 50,
        defaultConnectorLabel: "Default",
        rules: [
          {
            name: "MeetsCriteria",
            label: "Meets Criteria",
            conditionLogic: "and",
            conditions: [
              {
                leftValueReference: "$Record.AnnualRevenue",
                operator: "GreaterThan",
                rightValue: {
                  numberValue: 1000000
                }
              }
            ]
          }
        ]
      },
      {
        type: "Assignment",
        name: "Set_Priority_High",
        label: "Set Priority to High",
        locationX: 350,
        locationY: 50,
        assignmentItems: [
          {
            assignToReference: "$Record.Priority__c",
            operator: "Assign",
            value: {
              stringValue: "High"
            }
          }
        ]
      },
      {
        type: "End",
        name: "EndOK",
        label: "End",
        locationX: 500,
        locationY: 50
      }
    ],
    connectors: [
      { from: "Start_1", to: "GateCriteria" },
      { from: "GateCriteria", to: "Set_Priority_High", condition: "MeetsCriteria" },
      { from: "GateCriteria", to: "EndOK" },
      { from: "Set_Priority_High", to: "EndOK" }
    ],
    scheduledPaths: []
  },
  decisionLog: [
    {
      rule: "optimization_selection",
      decision: "FAST_FIELD_UPDATES",
      rationale: "All actions are same-record field updates with no email alerts or scheduled actions"
    }
  ],
  checklist: {
    hasDefaultConnectorForEveryDecision: true,
    noOrphanElements: true,
    noDeadEnds: true,
    everyRecordUpdateHasFields: true,
    everyRecordUpdateHasTargetRefOrWhere: true,
    scheduledPathsCoverAllTimeBasedActions: true,
    noScreenElementsInRecordTriggeredFlow: true,
    beforeVsAfterChoiceValid: true,
    everyReferencedEmailAlertExistsInCatalog: true,
    everyResourceRefResolved: true,
    namesValidAndUnique: true
  }
};
