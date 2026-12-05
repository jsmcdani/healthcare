/**
 * Flow Analysis JSON Schema for LLM Structured Outputs
 *
 * Used by FlowOptimizerService to analyze Record-Triggered Flows:
 * - Technical debt assessment
 * - Complexity scoring
 * - Documentation generation
 * - Coalescing opportunity detection
 * - Optimization recommendations
 */

/**
 * Schema for analyzing a single flow's complexity and technical debt
 */
export const FlowAnalysisSchema = {
  type: "object",
  description: "Complete analysis of a Record-Triggered Flow for optimization",
  properties: {
    flowApiName: {
      type: "string",
      description: "The API name of the analyzed flow"
    },
    triggerObject: {
      type: "string",
      description: "The object this flow triggers on (e.g., Lead, Account)"
    },
    triggerType: {
      type: "string",
      enum: ["RecordBeforeSave", "RecordAfterSave"],
      description: "Before-save or after-save trigger"
    },

    // Complexity Assessment
    complexity: {
      type: "object",
      description: "Flow complexity metrics",
      properties: {
        score: {
          type: "number",
          description: "Complexity score 0-100 (higher = more complex)"
        },
        level: {
          type: "string",
          enum: ["Low", "Medium", "High", "Critical"],
          description: "Complexity level classification"
        },
        factors: {
          type: "array",
          description: "Factors contributing to complexity",
          items: {
            type: "object",
            properties: {
              factor: { type: "string" },
              impact: { type: "string", enum: ["Low", "Medium", "High"] },
              description: { type: "string" }
            },
            required: ["factor", "impact", "description"]
          }
        }
      },
      required: ["score", "level", "factors"]
    },

    // Technical Debt
    technicalDebt: {
      type: "object",
      description: "Technical debt assessment",
      properties: {
        score: {
          type: "number",
          description: "Technical debt score 0-100 (higher = more debt)"
        },
        issues: {
          type: "array",
          description: "Specific technical debt issues found",
          items: {
            type: "object",
            properties: {
              type: {
                type: "string",
                enum: ["no_documentation", "hardcoded_values", "duplicate_logic",
                       "inefficient_queries", "missing_error_handling", "poor_naming",
                       "excessive_complexity", "deprecated_elements", "orphan_elements"]
              },
              severity: { type: "string", enum: ["Low", "Medium", "High", "Critical"] },
              description: { type: "string" },
              location: { type: "string" },
              recommendation: { type: "string" }
            },
            required: ["type", "severity", "description", "recommendation"]
          }
        }
      },
      required: ["score", "issues"]
    },

    // Documentation Status
    documentation: {
      type: "object",
      description: "Flow documentation status",
      properties: {
        hasDescription: { type: "boolean" },
        descriptionQuality: { type: "string", enum: ["None", "Poor", "Adequate", "Good", "Excellent"] },
        elementsCovered: { type: "number", description: "Percentage of elements with descriptions 0-100" },
        missingDocs: {
          type: "array",
          description: "Elements missing documentation",
          items: {
            type: "object",
            properties: {
              elementName: { type: "string" },
              elementType: { type: "string" },
              importance: { type: "string", enum: ["Low", "Medium", "High"] }
            },
            required: ["elementName", "elementType", "importance"]
          }
        }
      },
      required: ["hasDescription", "descriptionQuality", "elementsCovered"]
    },

    // Performance Analysis
    performance: {
      type: "object",
      description: "Performance characteristics",
      properties: {
        dmlOperations: { type: "number", description: "Count of DML operations" },
        soqlQueries: { type: "number", description: "Count of SOQL queries" },
        loopCount: { type: "number", description: "Number of loops" },
        estimatedCpuTime: { type: "string", enum: ["Low", "Medium", "High"] },
        bulkSafe: { type: "boolean", description: "Whether flow handles bulk operations safely" },
        concerns: {
          type: "array",
          items: { type: "string" }
        }
      },
      required: ["dmlOperations", "soqlQueries", "loopCount", "bulkSafe"]
    },

    // Optimization Recommendations
    recommendations: {
      type: "array",
      description: "Specific optimization recommendations",
      items: {
        type: "object",
        properties: {
          priority: { type: "number", description: "Priority 1-5 (1 = highest)" },
          category: {
            type: "string",
            enum: ["performance", "maintainability", "documentation", "consolidation", "refactoring"]
          },
          title: { type: "string" },
          description: { type: "string" },
          effort: { type: "string", enum: ["Low", "Medium", "High"] },
          impact: { type: "string", enum: ["Low", "Medium", "High"] }
        },
        required: ["priority", "category", "title", "description", "effort", "impact"]
      }
    },

    // Coalescing Eligibility
    coalesceEligibility: {
      type: "object",
      description: "Whether this flow can be coalesced with others",
      properties: {
        eligible: { type: "boolean" },
        score: { type: "number", description: "Coalescing score 0-100" },
        blockers: {
          type: "array",
          description: "Reasons that prevent coalescing",
          items: { type: "string" }
        },
        compatibleWith: {
          type: "array",
          description: "Types of flows this could be coalesced with",
          items: { type: "string" }
        }
      },
      required: ["eligible", "score"]
    },

    // Deterministic Behavior Prediction (CBA-001)
    behaviorPrediction: {
      type: "object",
      description: "Deterministic prediction based on actual org data context",
      properties: {
        type: {
          type: "string",
          enum: ["WILL_FAIL", "PERFORMANCE_DEGRADATION", "INEFFICIENT", "SAFE"],
          description: "Prediction type based on code + data patterns"
        },
        confidence: {
          type: "string",
          enum: ["HIGH", "MEDIUM", "LOW"],
          description: "Confidence in prediction based on data completeness"
        },
        mechanism: {
          type: "string",
          description: "WHY this will happen - specific mechanism (e.g., 'After-Save Flow holds parent lock ~500ms')"
        },
        failureRate: {
          type: "string",
          description: "Estimated failure rate (e.g., '40-60%') - only for WILL_FAIL predictions"
        },
        dataEvidence: {
          type: "string",
          description: "Specific data that drives this prediction (e.g., 'Account X has 15,420 children')"
        },
        recommendation: {
          type: "string",
          description: "Specific fix recommendation"
        }
      },
      required: ["type", "confidence", "mechanism", "dataEvidence", "recommendation"]
    }
  },
  required: ["flowApiName", "triggerObject", "triggerType", "complexity",
             "technicalDebt", "documentation", "performance", "recommendations", "coalesceEligibility"]
};

/**
 * Schema for generating flow documentation
 */
export const FlowDescriptionSchema = {
  type: "object",
  description: "Generated documentation for a Record-Triggered Flow",
  properties: {
    flowApiName: { type: "string" },

    // Executive Summary
    summary: {
      type: "object",
      properties: {
        purpose: { type: "string", description: "One-sentence purpose of the flow" },
        businessContext: { type: "string", description: "Business context and use case" },
        triggerConditions: { type: "string", description: "When this flow executes" }
      },
      required: ["purpose", "businessContext", "triggerConditions"]
    },

    // Detailed Description
    description: {
      type: "string",
      description: "Full markdown description of the flow's functionality"
    },

    // Element Documentation
    elements: {
      type: "array",
      description: "Documentation for each significant element",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          type: { type: "string" },
          purpose: { type: "string" },
          inputs: { type: "array", items: { type: "string" } },
          outputs: { type: "array", items: { type: "string" } }
        },
        required: ["name", "type", "purpose"]
      }
    },

    // Data Flow
    dataFlow: {
      type: "object",
      properties: {
        inputFields: { type: "array", items: { type: "string" } },
        outputFields: { type: "array", items: { type: "string" } },
        relatedObjects: { type: "array", items: { type: "string" } }
      }
    },

    // Business Rules
    businessRules: {
      type: "array",
      description: "Business rules implemented by this flow",
      items: {
        type: "object",
        properties: {
          rule: { type: "string" },
          condition: { type: "string" },
          action: { type: "string" }
        },
        required: ["rule", "condition", "action"]
      }
    },

    // Dependencies
    dependencies: {
      type: "object",
      properties: {
        fields: { type: "array", items: { type: "string" } },
        objects: { type: "array", items: { type: "string" } },
        apexClasses: { type: "array", items: { type: "string" } },
        emailTemplates: { type: "array", items: { type: "string" } },
        otherFlows: { type: "array", items: { type: "string" } }
      }
    }
  },
  required: ["flowApiName", "summary", "description", "elements", "businessRules"]
};

/**
 * Schema for coalescing analysis of multiple flows
 */
export const FlowCoalesceAnalysisSchema = {
  type: "object",
  description: "Analysis of flows that can be coalesced on an object",
  properties: {
    triggerObject: { type: "string" },
    triggerType: { type: "string", enum: ["RecordBeforeSave", "RecordAfterSave"] },

    // Source Flows
    sourceFlows: {
      type: "array",
      items: {
        type: "object",
        properties: {
          apiName: { type: "string" },
          purpose: { type: "string" },
          complexity: { type: "string", enum: ["Low", "Medium", "High"] }
        },
        required: ["apiName", "purpose"]
      }
    },

    // Coalescing Strategy
    strategy: {
      type: "object",
      properties: {
        approach: {
          type: "string",
          enum: ["variables_fan_in", "sequential_decisions", "micro_split", "formula_lift"]
        },
        reasoning: { type: "string" },
        estimatedDmlReduction: { type: "number", description: "Percentage reduction in DML" },
        risks: { type: "array", items: { type: "string" } }
      },
      required: ["approach", "reasoning"]
    },

    // Coalesced Flow Plan
    coalescedPlan: {
      type: "object",
      properties: {
        suggestedName: { type: "string" },
        suggestedLabel: { type: "string" },
        optimization: { type: "string", enum: ["FAST_FIELD_UPDATES", "ACTIONS_AND_RELATED_RECORDS"] },

        // High-level structure
        structure: {
          type: "object",
          properties: {
            entryCondition: { type: "string" },
            decisionCount: { type: "number" },
            assignmentCount: { type: "number" },
            updateCount: { type: "number" },
            actionCallCount: { type: "number" }
          }
        },

        // Variables needed for fan-in pattern
        variables: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              dataType: { type: "string" },
              purpose: { type: "string" }
            },
            required: ["name", "dataType", "purpose"]
          }
        },

        // Decision logic mapping
        decisions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              sourceFlow: { type: "string" },
              condition: { type: "string" },
              trueAction: { type: "string" },
              falseAction: { type: "string" }
            },
            required: ["name", "condition"]
          }
        }
      },
      required: ["suggestedName", "suggestedLabel", "optimization", "structure"]
    },

    // Validation Checklist
    validation: {
      type: "object",
      properties: {
        allBusinessLogicPreserved: { type: "boolean" },
        noConflictingUpdates: { type: "boolean" },
        orderDependenciesResolved: { type: "boolean" },
        testCoverage: { type: "array", items: { type: "string" } }
      },
      required: ["allBusinessLogicPreserved", "noConflictingUpdates", "orderDependenciesResolved"]
    }
  },
  required: ["triggerObject", "triggerType", "sourceFlows", "strategy", "coalescedPlan", "validation"]
};

/**
 * Schema for manual flow conversion planning
 */
export const FlowConversionPlanSchema = {
  type: "object",
  description: "Step-by-step plan for manually converting/refactoring a flow",
  properties: {
    flowApiName: { type: "string" },
    planType: {
      type: "string",
      enum: ["optimization", "refactoring", "documentation", "coalescing", "migration"]
    },

    // Current State Analysis
    currentState: {
      type: "object",
      properties: {
        summary: { type: "string" },
        issues: { type: "array", items: { type: "string" } },
        complexity: { type: "string", enum: ["Low", "Medium", "High", "Critical"] }
      },
      required: ["summary", "issues", "complexity"]
    },

    // Target State
    targetState: {
      type: "object",
      properties: {
        summary: { type: "string" },
        improvements: { type: "array", items: { type: "string" } },
        expectedComplexity: { type: "string", enum: ["Low", "Medium", "High"] }
      },
      required: ["summary", "improvements", "expectedComplexity"]
    },

    // Step-by-Step Plan
    steps: {
      type: "array",
      items: {
        type: "object",
        properties: {
          stepNumber: { type: "number" },
          title: { type: "string" },
          description: { type: "string" },
          actions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                action: { type: "string" },
                element: { type: "string" },
                details: { type: "string" }
              },
              required: ["action", "details"]
            }
          },
          validation: { type: "string" },
          rollbackPlan: { type: "string" }
        },
        required: ["stepNumber", "title", "description", "actions", "validation"]
      }
    },

    // Risk Assessment
    risks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          risk: { type: "string" },
          probability: { type: "string", enum: ["Low", "Medium", "High"] },
          impact: { type: "string", enum: ["Low", "Medium", "High"] },
          mitigation: { type: "string" }
        },
        required: ["risk", "probability", "impact", "mitigation"]
      }
    },

    // Testing Plan
    testingPlan: {
      type: "object",
      properties: {
        unitTests: { type: "array", items: { type: "string" } },
        integrationTests: { type: "array", items: { type: "string" } },
        regressionTests: { type: "array", items: { type: "string" } }
      }
    }
  },
  required: ["flowApiName", "planType", "currentState", "targetState", "steps", "risks"]
};

export default {
  FlowAnalysisSchema,
  FlowDescriptionSchema,
  FlowCoalesceAnalysisSchema,
  FlowConversionPlanSchema
};
