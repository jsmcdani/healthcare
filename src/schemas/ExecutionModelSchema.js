/**
 * Execution Model JSON Schema for LLM Structured Outputs
 *
 * Based on Salesforce's official 20-step Order of Execution.
 * Each automation is placed in its correct step number.
 */

/**
 * The 20 Salesforce Execution Steps (reference)
 *
 * Step 1:  Load Record
 * Step 2:  System Validation
 * Step 3:  Before-Save Flows ← Record-triggered flows (Before Save)
 * Step 4:  Before Triggers ← Apex before triggers
 * Step 5:  Validation Rules ← Custom validation rules
 * Step 6:  Duplicate Rules
 * Step 7:  Save (no commit)
 * Step 8:  After Triggers ← Apex after triggers
 * Step 9:  Assignment Rules
 * Step 10: Auto-Response Rules
 * Step 11: Workflow Rules (DEPRECATED)
 * Step 12: Escalation Rules
 * Step 13: Process Builder (DEPRECATED)
 * Step 14: After-Save Flows ← Record-triggered flows (After Save)
 * Step 15: Entitlement Rules
 * Step 16: Roll-up Summary (Parent)
 * Step 17: Roll-up Summary (Grandparent)
 * Step 18: Sharing Rules
 * Step 19: Database Commit
 * Step 20: Post-Commit ← Emails, async Apex, platform events
 */

export const ExecutionModelSchema = {
  type: "object",
  additionalProperties: false,
  description: "Salesforce 20-step execution order with automations placed in their correct steps",
  properties: {
    // The 20 execution steps
    steps: {
      type: "array",
      description: "Array of execution steps with automations. Only include steps that have automations or are key checkpoints (1, 5, 7, 19).",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          stepNumber: {
            type: "integer",
            description: "Salesforce execution step number (1-20)"
          },
          name: {
            type: "string",
            description: "Official Salesforce step name (e.g., 'Before-Save Flows', 'Validation Rules')"
          },
          phase: {
            type: "string",
            enum: ["before_save", "validation", "after_save", "rollup", "async"],
            description: "Phase grouping for UI organization"
          },
          canModify: {
            type: "boolean",
            description: "Whether automations at this step can modify the record"
          },
          canBlock: {
            type: "boolean",
            description: "Whether automations at this step can block/rollback the transaction"
          },
          items: {
            type: "array",
            description: "Automations that execute at this step",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                type: {
                  type: "string",
                  description: "Automation type: Flow, ApexTrigger, ValidationRule, ApexClass"
                },
                name: {
                  type: "string",
                  description: "Display name of the automation"
                },
                apiName: {
                  type: "string",
                  description: "API name of the automation"
                },
                isActive: {
                  type: "boolean",
                  description: "Whether the automation is currently active"
                },
                fieldsModified: {
                  type: "array",
                  description: "Fields this automation modifies (if known)",
                  items: { type: "string" }
                },
                triggerType: {
                  type: "string",
                  description: "For flows: RecordBeforeSave, RecordAfterSave, etc."
                }
              },
              required: ["type", "name", "apiName", "isActive"]
            }
          }
        },
        required: ["stepNumber", "name", "phase", "canModify", "canBlock", "items"]
      }
    },

    // Summary Statistics
    summary: {
      type: "object",
      additionalProperties: false,
      description: "Summary counts and complexity assessment",
      properties: {
        totalAutomations: {
          type: "integer",
          description: "Total number of automations across all steps"
        },
        activeCount: {
          type: "integer",
          description: "Number of active automations"
        },
        inactiveCount: {
          type: "integer",
          description: "Number of inactive automations"
        },
        stepsWithAutomations: {
          type: "integer",
          description: "Number of steps that have at least one automation"
        },
        complexity: {
          type: "string",
          enum: ["low", "medium", "high", "critical"],
          description: "Overall complexity: low (<5), medium (5-10), high (10-20), critical (>20)"
        }
      },
      required: ["totalAutomations", "activeCount", "inactiveCount", "stepsWithAutomations", "complexity"]
    },

    // Warnings and Risks
    warnings: {
      type: "array",
      description: "Specific execution order risks - name the actual automations involved",
      items: { type: "string" }
    },

    // Field Conflicts
    fieldConflicts: {
      type: "array",
      description: "Fields modified by multiple automations across different steps",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          field: {
            type: "string",
            description: "Field API name"
          },
          modifiedBy: {
            type: "array",
            description: "List of automations that modify this field, with their step numbers",
            items: { type: "string" }
          },
          risk: {
            type: "string",
            description: "Specific risk description - what could go wrong"
          }
        },
        required: ["field", "modifiedBy", "risk"]
      }
    },

    // Recursion Risks - categorized by type
    recursionRisks: {
      type: "array",
      description: "Potential for re-triggering execution, categorized by recursion type",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          category: {
            type: "string",
            enum: ["self", "mutual", "cascade"],
            description: "self=A→A same automation re-enters, mutual=A→B→A cycle across automations, cascade=crosses async boundary (not true recursion)"
          },
          automation: {
            type: "string",
            description: "Primary automation involved in the recursion risk"
          },
          cycle: {
            type: "array",
            description: "For mutual recursion: the chain of automations forming the cycle (e.g., ['FlowA', 'TriggerB', 'FlowA'])",
            items: { type: "string" }
          },
          step: {
            type: "integer",
            description: "Step number where recursion is triggered"
          },
          description: {
            type: "string",
            description: "How this causes re-entry - be specific about the mechanism"
          },
          severity: {
            type: "string",
            enum: ["low", "medium", "high", "critical"],
            description: "critical=same record re-entered, high=same object repeated, medium=cycle exists but likely converges, low=theoretical risk"
          },
          recordScope: {
            type: "string",
            enum: ["same_record", "same_object", "cross_object", "unknown"],
            description: "Whether the recursion affects same record, same object different records, or crosses objects"
          },
          mitigation: {
            type: "string",
            description: "How to prevent or guard against this recursion (e.g., entry conditions, static variables)"
          }
        },
        required: ["category", "automation", "step", "description", "severity"]
      }
    },

    // Input validation - echo back what was received
    inputCounts: {
      type: "object",
      additionalProperties: false,
      description: "Echo back the counts of automation items received for validation",
      properties: {
        triggers: { type: "integer" },
        flows: { type: "integer" },
        validationRules: { type: "integer" },
        apexClasses: { type: "integer" }
      },
      required: ["triggers", "flows", "validationRules", "apexClasses"]
    }
  },
  required: ["steps", "summary", "warnings", "fieldConflicts", "recursionRisks", "inputCounts"]
};

export default ExecutionModelSchema;
