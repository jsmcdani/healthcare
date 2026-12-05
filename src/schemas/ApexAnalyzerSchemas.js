/**
 * Apex Analyzer JSON Schemas for LLM Structured Outputs
 *
 * These schemas define the expected output structure for Apex code analysis.
 * Used by recipes to ensure consistent, parseable LLM responses.
 */

/**
 * Apex Risks Analysis Schema
 * Used by apex-risks.recipe.json
 */
export const ApexRisksSchema = {
  type: "object",
  additionalProperties: false,
  description: "Apex code quality and risk analysis results",
  properties: {
    overallHealth: {
      type: "string",
      enum: ["excellent", "good", "fair", "poor", "critical"],
      description: "Overall health assessment of the Apex codebase"
    },
    summary: {
      type: "string",
      description: "Executive summary of the code health (2-3 sentences)"
    },
    criticalIssues: {
      type: "array",
      description: "Critical issues that must be fixed immediately",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          component: { type: "string", description: "Class or trigger name" },
          issue: { type: "string", description: "Description of the critical issue" },
          risk: { type: "string", description: "What could go wrong if not fixed" },
          recommendation: { type: "string", description: "How to fix it" }
        },
        required: ["component", "issue", "risk", "recommendation"]
      }
    },
    governorLimitRisks: {
      type: "array",
      description: "Components at risk of hitting governor limits",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          component: { type: "string" },
          riskType: {
            type: "string",
            enum: ["soql-in-loop", "dml-in-loop", "cpu-time", "heap-size", "callout-limit", "query-rows"]
          },
          severity: { type: "string", enum: ["high", "medium", "low"] },
          description: { type: "string" },
          fix: { type: "string" }
        },
        required: ["component", "riskType", "severity", "description", "fix"]
      }
    },
    refactoringPriorities: {
      type: "array",
      description: "Classes that should be refactored, in priority order",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          component: { type: "string" },
          reason: { type: "string" },
          impact: { type: "string", enum: ["high", "medium", "low"] },
          effort: { type: "string", enum: ["high", "medium", "low"] },
          recommendation: { type: "string" }
        },
        required: ["component", "reason", "impact", "effort", "recommendation"]
      }
    },
    quickWins: {
      type: "array",
      description: "Easy fixes that provide immediate benefit",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          component: { type: "string" },
          action: { type: "string" },
          benefit: { type: "string" }
        },
        required: ["component", "action", "benefit"]
      }
    },
    strategicImprovements: {
      type: "array",
      description: "Longer-term improvements for better architecture",
      items: { type: "string" }
    }
  },
  required: ["overallHealth", "summary", "criticalIssues", "governorLimitRisks", "refactoringPriorities"]
};

/**
 * Trigger Execution Order Schema
 * Used by trigger-order.recipe.json
 */
export const TriggerOrderSchema = {
  type: "object",
  additionalProperties: false,
  description: "Trigger execution order analysis results",
  properties: {
    summary: {
      type: "string",
      description: "Summary of the execution order analysis"
    },
    executionSteps: {
      type: "array",
      description: "Salesforce 20-step execution order with which automations fire at each step",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          step: { type: "integer", minimum: 1, maximum: 20 },
          name: { type: "string", description: "Name of this step in Salesforce execution order" },
          automations: {
            type: "array",
            description: "Automations that fire at this step",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                name: { type: "string" },
                type: { type: "string", enum: ["trigger", "flow", "workflow", "process-builder", "validation-rule"] }
              },
              required: ["name", "type"]
            }
          }
        },
        required: ["step", "name", "automations"]
      }
    },
    conflicts: {
      type: "array",
      description: "Potential conflicts between triggers/flows",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          type: {
            type: "string",
            enum: ["same-field-write", "recursion-risk", "order-dependency", "data-inconsistency"]
          },
          severity: { type: "string", enum: ["critical", "high", "medium", "low"] },
          components: { type: "array", items: { type: "string" } },
          description: { type: "string" },
          recommendation: { type: "string" }
        },
        required: ["type", "severity", "components", "description", "recommendation"]
      }
    },
    recursionRisks: {
      type: "array",
      description: "Potential recursion scenarios",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          triggerOrFlow: { type: "string" },
          scenario: { type: "string" },
          likelihood: { type: "string", enum: ["high", "medium", "low"] },
          mitigation: { type: "string" }
        },
        required: ["triggerOrFlow", "scenario", "likelihood", "mitigation"]
      }
    },
    bestPractices: {
      type: "array",
      description: "Best practice recommendations",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          area: { type: "string" },
          recommendation: { type: "string" },
          priority: { type: "string", enum: ["high", "medium", "low"] }
        },
        required: ["area", "recommendation", "priority"]
      }
    },
    frameworkRecommendation: {
      type: "object",
      additionalProperties: false,
      description: "Recommendation for trigger framework adoption",
      properties: {
        needed: { type: "boolean" },
        reason: { type: "string" },
        suggestedFramework: { type: "string" }
      },
      required: ["needed", "reason"]
    },

    // Deterministic Behavior Prediction (CBA-001)
    behaviorPrediction: {
      type: "object",
      additionalProperties: false,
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
          description: "WHY this will happen (e.g., 'Lock contention on parent with 15k children')"
        },
        failureRate: {
          type: "string",
          description: "Estimated failure rate - only for WILL_FAIL predictions"
        },
        dataEvidence: {
          type: "string",
          description: "Specific data driving prediction (e.g., 'Account X has 15,420 Contacts')"
        },
        recommendation: {
          type: "string",
          description: "Specific fix recommendation"
        }
      },
      required: ["type", "confidence", "mechanism", "dataEvidence", "recommendation"]
    }
  },
  required: ["summary", "executionSteps", "conflicts", "recursionRisks", "bestPractices"]
};

/**
 * Apex Class Analysis Schema
 * Used by apex-class-analysis.recipe.json
 */
export const ApexClassAnalysisSchema = {
  type: "object",
  additionalProperties: false,
  description: "Deep analysis of a specific Apex class",
  properties: {
    purpose: {
      type: "object",
      additionalProperties: false,
      description: "Class purpose and responsibility analysis",
      properties: {
        primaryResponsibility: { type: "string" },
        secondaryResponsibilities: { type: "array", items: { type: "string" } },
        singleResponsibilityCompliant: { type: "boolean" },
        violationDetails: { type: "string" }
      },
      required: ["primaryResponsibility", "singleResponsibilityCompliant"]
    },
    coupling: {
      type: "object",
      additionalProperties: false,
      description: "Dependency coupling analysis",
      properties: {
        couplingLevel: { type: "string", enum: ["low", "moderate", "high", "excessive"] },
        afferentCoupling: { type: "integer", description: "Number of classes that depend on this class" },
        efferentCoupling: { type: "integer", description: "Number of classes this class depends on" },
        instability: { type: "number", minimum: 0, maximum: 1, description: "Instability metric (0=stable, 1=unstable)" },
        problematicDependencies: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              dependency: { type: "string" },
              reason: { type: "string" }
            },
            required: ["dependency", "reason"]
          }
        }
      },
      required: ["couplingLevel", "afferentCoupling", "efferentCoupling"]
    },
    codeQuality: {
      type: "object",
      additionalProperties: false,
      description: "Code quality observations",
      properties: {
        overallQuality: { type: "string", enum: ["excellent", "good", "fair", "poor"] },
        strengths: { type: "array", items: { type: "string" } },
        concerns: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              issue: { type: "string" },
              severity: { type: "string", enum: ["high", "medium", "low"] },
              recommendation: { type: "string" }
            },
            required: ["issue", "severity", "recommendation"]
          }
        }
      },
      required: ["overallQuality", "strengths", "concerns"]
    },
    governorLimits: {
      type: "object",
      additionalProperties: false,
      description: "Governor limit risk analysis",
      properties: {
        riskLevel: { type: "string", enum: ["none", "low", "medium", "high", "critical"] },
        potentialIssues: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              issue: { type: "string" },
              risk: { type: "string" },
              recommendation: { type: "string" }
            },
            required: ["issue", "risk", "recommendation"]
          }
        },
        bulkPatternCompliant: { type: "boolean" }
      },
      required: ["riskLevel", "potentialIssues", "bulkPatternCompliant"]
    },
    refactoring: {
      type: "array",
      description: "Specific refactoring recommendations",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          type: {
            type: "string",
            enum: ["extract-method", "extract-class", "introduce-interface", "remove-duplication", "simplify-logic", "add-tests", "improve-naming", "add-error-handling"]
          },
          description: { type: "string" },
          priority: { type: "string", enum: ["high", "medium", "low"] },
          effort: { type: "string", enum: ["small", "medium", "large"] }
        },
        required: ["type", "description", "priority", "effort"]
      }
    },
    overallAssessment: {
      type: "string",
      description: "Overall assessment paragraph summarizing the class analysis"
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
          description: "WHY this will happen (e.g., 'Ownership change triggers sharing recalc for 12,500 records')"
        },
        failureRate: {
          type: "string",
          description: "Estimated failure rate - only for WILL_FAIL predictions"
        },
        dataEvidence: {
          type: "string",
          description: "Specific data driving prediction (e.g., 'Integration User owns 12,500 records')"
        },
        recommendation: {
          type: "string",
          description: "Specific fix recommendation"
        }
      },
      required: ["type", "confidence", "mechanism", "dataEvidence", "recommendation"]
    }
  },
  required: ["purpose", "coupling", "codeQuality", "governorLimits", "refactoring", "overallAssessment"]
};

/**
 * Apex Dependency Graph Schema
 * Used by apex-dependencies.recipe.json
 */
export const ApexDependencySchema = {
  type: "object",
  additionalProperties: false,
  description: "Apex class dependency graph analysis",
  properties: {
    architectureHealth: {
      type: "string",
      enum: ["excellent", "good", "fair", "poor", "critical"],
      description: "Overall architecture health rating"
    },
    summary: {
      type: "string",
      description: "Executive summary of the dependency analysis"
    },
    hubClasses: {
      type: "array",
      description: "Central hub classes that many others depend on",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          className: { type: "string" },
          incomingDependencies: { type: "integer" },
          role: { type: "string", description: "What role this class plays in the architecture" },
          concern: { type: "string", description: "Any concerns about this being a hub" }
        },
        required: ["className", "incomingDependencies", "role"]
      }
    },
    problematicPatterns: {
      type: "array",
      description: "Problematic dependency patterns found",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          pattern: {
            type: "string",
            enum: ["circular-dependency", "deep-chain", "god-class", "excessive-coupling", "tight-coupling", "missing-abstraction"]
          },
          severity: { type: "string", enum: ["critical", "high", "medium", "low"] },
          classes: { type: "array", items: { type: "string" } },
          description: { type: "string" },
          recommendation: { type: "string" }
        },
        required: ["pattern", "severity", "classes", "description", "recommendation"]
      }
    },
    refactoringOpportunities: {
      type: "array",
      description: "Opportunities to improve the dependency structure",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          opportunity: { type: "string" },
          impact: { type: "string", enum: ["high", "medium", "low"] },
          effort: { type: "string", enum: ["small", "medium", "large"] },
          classes: { type: "array", items: { type: "string" } },
          action: { type: "string" }
        },
        required: ["opportunity", "impact", "effort", "action"]
      }
    },
    layeringSuggestions: {
      type: "array",
      description: "Suggestions for better layering/architecture",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          suggestion: { type: "string" },
          rationale: { type: "string" }
        },
        required: ["suggestion", "rationale"]
      }
    },
    metrics: {
      type: "object",
      additionalProperties: false,
      description: "Dependency metrics",
      properties: {
        totalDependencies: { type: "integer" },
        circularDependencyCount: { type: "integer" },
        maxChainDepth: { type: "integer" },
        averageDependenciesPerClass: { type: "number" }
      },
      required: ["totalDependencies", "circularDependencyCount"]
    }
  },
  required: ["architectureHealth", "summary", "hubClasses", "problematicPatterns", "refactoringOpportunities", "metrics"]
};

/**
 * Apex Trigger Analysis Schema
 * Used by apex-trigger-analysis.recipe.json (if created)
 */
export const ApexTriggerAnalysisSchema = {
  type: "object",
  additionalProperties: false,
  description: "Deep analysis of a specific Apex trigger",
  properties: {
    summary: {
      type: "string",
      description: "Summary of the trigger purpose and behavior"
    },
    events: {
      type: "array",
      description: "Events this trigger handles",
      items: { type: "string" }
    },
    bulkSafe: {
      type: "boolean",
      description: "Whether the trigger properly handles bulk operations"
    },
    concerns: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          issue: { type: "string" },
          severity: { type: "string", enum: ["critical", "high", "medium", "low"] },
          recommendation: { type: "string" }
        },
        required: ["issue", "severity", "recommendation"]
      }
    },
    recommendations: {
      type: "array",
      items: { type: "string" }
    }
  },
  required: ["summary", "events", "bulkSafe", "concerns", "recommendations"]
};

/**
 * Test Coverage Analysis Schema
 */
export const TestCoverageSchema = {
  type: "object",
  additionalProperties: false,
  description: "Test coverage analysis results",
  properties: {
    overallCoverage: { type: "number", minimum: 0, maximum: 100 },
    coverageStatus: { type: "string", enum: ["excellent", "good", "acceptable", "at-risk", "failing"] },
    summary: { type: "string" },
    atRiskClasses: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          className: { type: "string" },
          coverage: { type: "number" },
          risk: { type: "string" },
          action: { type: "string" }
        },
        required: ["className", "coverage", "risk", "action"]
      }
    },
    testQualityIssues: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          testClass: { type: "string" },
          issue: { type: "string" },
          recommendation: { type: "string" }
        },
        required: ["testClass", "issue", "recommendation"]
      }
    },
    recommendations: {
      type: "array",
      items: { type: "string" }
    }
  },
  required: ["overallCoverage", "coverageStatus", "summary", "atRiskClasses", "recommendations"]
};

/**
 * Apex Overview Schema
 * Used by apex-overview.recipe.json
 */
export const ApexOverviewSchema = {
  type: "object",
  additionalProperties: false,
  description: "Complete overview of Apex classes and triggers with analysis",
  properties: {
    summary: {
      type: "object",
      additionalProperties: false,
      description: "Summary statistics",
      properties: {
        totalClasses: { type: "integer", description: "Total number of Apex classes" },
        totalTriggers: { type: "integer", description: "Total number of triggers" },
        testClasses: { type: "integer", description: "Number of test classes" },
        productionClasses: { type: "integer", description: "Non-test classes" },
        objectsWithTriggers: { type: "integer", description: "Number of objects that have triggers" },
        healthScore: {
          type: "string",
          enum: ["excellent", "good", "fair", "poor"],
          description: "Overall codebase health based on test coverage ratio and patterns"
        }
      },
      required: ["totalClasses", "totalTriggers", "testClasses", "objectsWithTriggers", "healthScore"]
    },
    classes: {
      type: "array",
      description: "All Apex classes with analysis",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          apiVersion: { type: "string" },
          status: { type: "string" },
          isTest: { type: "boolean" },
          category: {
            type: "string",
            enum: ["controller", "service", "trigger-handler", "test", "utility", "batch", "scheduled", "other"],
            description: "Inferred class category based on naming conventions"
          },
          complexity: {
            type: "string",
            enum: ["low", "medium", "high"],
            description: "Inferred complexity based on size"
          }
        },
        required: ["name", "isTest", "category"]
      }
    },
    triggers: {
      type: "array",
      description: "All triggers with analysis",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          objectName: { type: "string" },
          status: { type: "string" },
          events: { type: "array", items: { type: "string" } },
          hasHandler: { type: "boolean", description: "Whether a handler class likely exists" }
        },
        required: ["name", "objectName"]
      }
    },
    triggersByObject: {
      type: "array",
      description: "Trigger counts grouped by object",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          object: { type: "string" },
          triggerCount: { type: "integer" },
          risk: {
            type: "string",
            enum: ["low", "medium", "high"],
            description: "Risk level based on trigger count (>3 = high)"
          }
        },
        required: ["object", "triggerCount", "risk"]
      }
    },
    insights: {
      type: "array",
      description: "Key insights about the codebase",
      items: { type: "string" }
    },
    recommendations: {
      type: "array",
      description: "Actionable recommendations",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          priority: { type: "string", enum: ["high", "medium", "low"] },
          action: { type: "string" },
          reason: { type: "string" }
        },
        required: ["priority", "action"]
      }
    }
  },
  required: ["summary", "classes", "triggers", "triggersByObject", "insights"]
};

// Export all schemas
export default {
  ApexRisksSchema,
  TriggerOrderSchema,
  ApexClassAnalysisSchema,
  ApexDependencySchema,
  ApexTriggerAnalysisSchema,
  TestCoverageSchema,
  ApexOverviewSchema
};
