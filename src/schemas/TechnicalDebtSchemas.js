/**
 * Technical Debt JSON Schemas for LLM Structured Outputs
 *
 * These schemas define the expected output structure for Technical Debt analysis.
 * Used by recipes to ensure consistent, parseable LLM responses.
 */

/**
 * Apex Code Quality Analysis Schema
 */
export const ApexCodeQualitySchema = {
  type: "object",
  additionalProperties: false,
  description: "Apex code quality analysis results",
  properties: {
    issues: {
      type: "array",
      description: "List of code quality issues found",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          component: { type: "string", description: "Class or trigger name" },
          issueType: {
            type: "string",
            enum: ["soql-in-loop", "dml-in-loop", "hardcoded-id", "missing-null-check", "low-coverage", "deprecated-api", "security-risk", "governor-risk", "best-practice"],
            description: "Type of issue detected"
          },
          severity: { type: "string", enum: ["critical", "high", "medium", "low"] },
          line: { type: "integer", description: "Line number if applicable" },
          description: { type: "string", description: "Detailed description of the issue" },
          recommendation: { type: "string", description: "How to fix this issue" }
        },
        required: ["component", "issueType", "severity", "description", "recommendation"]
      }
    },
    recommendations: {
      type: "array",
      description: "Overall recommendations for code quality improvement",
      items: { type: "string" }
    },
    summary: {
      type: "object",
      additionalProperties: false,
      properties: {
        totalIssues: { type: "integer" },
        criticalCount: { type: "integer" },
        highCount: { type: "integer" },
        mediumCount: { type: "integer" },
        lowCount: { type: "integer" }
      },
      required: ["totalIssues", "criticalCount", "highCount", "mediumCount", "lowCount"]
    }
  },
  required: ["issues", "recommendations", "summary"]
};

/**
 * Debt Score Calculation Schema
 */
export const DebtScoreSchema = {
  type: "object",
  additionalProperties: false,
  description: "Overall technical debt score and breakdown",
  properties: {
    score: {
      type: "integer",
      minimum: 0,
      maximum: 100,
      description: "Overall debt score (0=no debt, 100=critical debt)"
    },
    trend: {
      type: "string",
      enum: ["improving", "stable", "worsening", "unknown"],
      description: "Trend direction if historical data available"
    },
    categories: {
      type: "object",
      additionalProperties: false,
      properties: {
        fieldSprawl: {
          type: "object",
          properties: {
            score: { type: "integer" },
            severity: { type: "string", enum: ["none", "low", "medium", "high", "critical"] }
          }
        },
        complexFormulas: {
          type: "object",
          properties: {
            score: { type: "integer" },
            severity: { type: "string", enum: ["none", "low", "medium", "high", "critical"] }
          }
        },
        highCoupling: {
          type: "object",
          properties: {
            score: { type: "integer" },
            severity: { type: "string", enum: ["none", "low", "medium", "high", "critical"] }
          }
        },
        orphanedFields: {
          type: "object",
          properties: {
            score: { type: "integer" },
            severity: { type: "string", enum: ["none", "low", "medium", "high", "critical"] }
          }
        },
        codeQuality: {
          type: "object",
          properties: {
            score: { type: "integer" },
            severity: { type: "string", enum: ["none", "low", "medium", "high", "critical"] }
          }
        }
      }
    },
    topPriorities: {
      type: "array",
      description: "Top 5 items to address first",
      items: {
        type: "object",
        properties: {
          item: { type: "string" },
          category: { type: "string" },
          impact: { type: "string" },
          effort: { type: "string", enum: ["low", "medium", "high"] }
        }
      }
    },
    recommendations: {
      type: "array",
      description: "Strategic recommendations",
      items: { type: "string" }
    }
  },
  required: ["score", "categories", "topPriorities", "recommendations"]
};

/**
 * Quick Wins Schema
 */
export const QuickWinsSchema = {
  type: "object",
  additionalProperties: false,
  description: "Quick win prioritization results",
  properties: {
    total: { type: "integer", description: "Total quick wins identified" },
    totalEffort: { type: "string", description: "Total estimated effort (e.g., '2-3 days')" },
    totalImpact: { type: "string", description: "Expected overall impact (e.g., 'High - reduces debt by 15%')" },
    immediate: {
      type: "array",
      description: "Do today - minimal effort, immediate benefit",
      items: {
        type: "object",
        properties: {
          component: { type: "string" },
          action: { type: "string" },
          effort: { type: "string" },
          impact: { type: "string" },
          steps: { type: "array", items: { type: "string" } }
        }
      }
    },
    thisSprint: {
      type: "array",
      description: "Do this sprint - moderate effort, good impact",
      items: {
        type: "object",
        properties: {
          component: { type: "string" },
          action: { type: "string" },
          effort: { type: "string" },
          impact: { type: "string" },
          steps: { type: "array", items: { type: "string" } }
        }
      }
    },
    backlog: {
      type: "array",
      description: "Backlog - worth doing when time allows",
      items: {
        type: "object",
        properties: {
          component: { type: "string" },
          action: { type: "string" },
          effort: { type: "string" },
          impact: { type: "string" }
        }
      }
    },
    actionPlan: {
      type: "array",
      description: "Step-by-step action plan",
      items: { type: "string" }
    }
  },
  required: ["total", "immediate", "thisSprint", "backlog"]
};

/**
 * Field Risk Analysis Schema
 */
export const FieldRiskSchema = {
  type: "object",
  additionalProperties: false,
  description: "Field sprawl risk analysis",
  properties: {
    averageCustomFields: { type: "number" },
    riskAssessment: {
      type: "array",
      items: {
        type: "object",
        properties: {
          object: { type: "string" },
          riskLevel: { type: "string", enum: ["low", "medium", "high", "critical"] },
          reason: { type: "string" },
          recommendation: { type: "string" }
        }
      }
    },
    recommendations: {
      type: "array",
      items: { type: "string" }
    }
  },
  required: ["riskAssessment", "recommendations"]
};

/**
 * Formula Analysis Schema
 */
export const FormulaAnalysisSchema = {
  type: "object",
  additionalProperties: false,
  description: "Complex formula analysis results",
  properties: {
    maxDepth: { type: "integer" },
    analysis: {
      type: "array",
      items: {
        type: "object",
        properties: {
          field: { type: "string" },
          issue: { type: "string" },
          risk: { type: "string", enum: ["low", "medium", "high", "critical"] },
          recommendation: { type: "string" }
        }
      }
    },
    refactoringPlan: {
      type: "array",
      items: {
        type: "object",
        properties: {
          field: { type: "string" },
          action: { type: "string", enum: ["break-into-fields", "migrate-to-flow", "migrate-to-apex", "simplify"] },
          steps: { type: "array", items: { type: "string" } },
          effort: { type: "string" }
        }
      }
    }
  },
  required: ["analysis", "refactoringPlan"]
};

/**
 * Coupling Analysis Schema
 */
export const CouplingAnalysisSchema = {
  type: "object",
  additionalProperties: false,
  description: "High coupling analysis results",
  properties: {
    brittleCount: { type: "integer", description: "Count of brittle components" },
    riskAssessment: {
      type: "array",
      items: {
        type: "object",
        properties: {
          component: { type: "string" },
          riskLevel: { type: "string", enum: ["medium", "high", "critical"] },
          reason: { type: "string" }
        }
      }
    },
    brittleComponents: {
      type: "array",
      description: "Components that are both highly coupled AND complex",
      items: {
        type: "object",
        properties: {
          component: { type: "string" },
          coupling: { type: "integer" },
          complexity: { type: "integer" },
          combinedRisk: { type: "string" },
          recommendation: { type: "string" }
        }
      }
    },
    recommendations: {
      type: "array",
      items: { type: "string" }
    }
  },
  required: ["brittleCount", "brittleComponents", "recommendations"]
};

/**
 * Orphaned Analysis Schema
 */
export const OrphanedAnalysisSchema = {
  type: "object",
  additionalProperties: false,
  description: "Orphaned components analysis",
  properties: {
    totalCount: { type: "integer" },
    safeToDeleteCount: { type: "integer" },
    needsReviewCount: { type: "integer" },
    categorized: {
      type: "object",
      properties: {
        safeToDelete: { type: "array", items: { type: "string" } },
        reviewFirst: { type: "array", items: { type: "string" } },
        archiveOnly: { type: "array", items: { type: "string" } }
      }
    },
    cleanupPlan: {
      type: "array",
      items: {
        type: "object",
        properties: {
          phase: { type: "string" },
          items: { type: "array", items: { type: "string" } },
          steps: { type: "array", items: { type: "string" } }
        }
      }
    }
  },
  required: ["totalCount", "safeToDeleteCount", "needsReviewCount", "categorized", "cleanupPlan"]
};

/**
 * Action Plan Schema
 */
export const ActionPlanSchema = {
  type: "object",
  additionalProperties: false,
  description: "Technical debt remediation action plan",
  properties: {
    totalTasks: { type: "integer" },
    totalEffort: { type: "string" },
    expectedImpact: { type: "string" },
    phases: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          duration: { type: "string" },
          tasks: { type: "array", items: { type: "string" } },
          deliverables: { type: "array", items: { type: "string" } }
        }
      }
    },
    milestones: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          criteria: { type: "string" },
          targetPhase: { type: "string" }
        }
      }
    },
    dependencies: {
      type: "array",
      items: {
        type: "object",
        properties: {
          task: { type: "string" },
          dependsOn: { type: "array", items: { type: "string" } }
        }
      }
    },
    successMetrics: {
      type: "array",
      items: {
        type: "object",
        properties: {
          metric: { type: "string" },
          baseline: { type: "string" },
          target: { type: "string" }
        }
      }
    },
    risks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          risk: { type: "string" },
          mitigation: { type: "string" }
        }
      }
    }
  },
  required: ["totalTasks", "phases", "milestones", "successMetrics"]
};

/**
 * Migration Plan Schema
 */
export const MigrationPlanSchema = {
  type: "object",
  additionalProperties: false,
  description: "Workflow to Flow migration plan",
  properties: {
    objectCount: { type: "integer" },
    byObject: {
      type: "array",
      items: {
        type: "object",
        properties: {
          object: { type: "string" },
          workflowCount: { type: "integer" },
          processBuilderCount: { type: "integer" },
          existingFlowCount: { type: "integer" },
          priority: { type: "string", enum: ["high", "medium", "low"] },
          complexity: { type: "string", enum: ["simple", "moderate", "complex"] }
        }
      }
    },
    phases: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          objects: { type: "array", items: { type: "string" } },
          approach: { type: "string" }
        }
      }
    },
    migrationOrder: { type: "array", items: { type: "string" } },
    testingPlan: { type: "array", items: { type: "string" } },
    rollbackStrategy: { type: "string" }
  },
  required: ["objectCount", "byObject", "phases", "migrationOrder"]
};

/**
 * Prioritized Debt Schema
 */
export const PrioritizedDebtSchema = {
  type: "object",
  additionalProperties: false,
  description: "Prioritized technical debt items",
  properties: {
    criticalCount: { type: "integer" },
    highCount: { type: "integer" },
    mediumCount: { type: "integer" },
    lowCount: { type: "integer" },
    critical: {
      type: "array",
      items: {
        type: "object",
        properties: {
          component: { type: "string" },
          reason: { type: "string" },
          impact: { type: "string" },
          action: { type: "string" }
        }
      }
    },
    high: { type: "array", items: { type: "object" } },
    medium: { type: "array", items: { type: "object" } },
    low: { type: "array", items: { type: "object" } },
    rationale: { type: "string" }
  },
  required: ["criticalCount", "highCount", "mediumCount", "lowCount", "critical", "high"]
};

/**
 * Blast Radius Schema
 */
export const BlastRadiusSchema = {
  type: "object",
  additionalProperties: false,
  description: "Impact analysis for a component change",
  properties: {
    riskLevel: { type: "string", enum: ["low", "medium", "high", "critical"] },
    riskSummary: { type: "string" },
    riskAssessment: {
      type: "object",
      properties: {
        immediateBreaks: { type: "array", items: { type: "string" } },
        potentialIssues: { type: "array", items: { type: "string" } },
        dataIntegrityRisks: { type: "array", items: { type: "string" } }
      }
    },
    testingRequirements: {
      type: "array",
      items: {
        type: "object",
        properties: {
          area: { type: "string" },
          testType: { type: "string" },
          priority: { type: "string" }
        }
      }
    },
    changeProcess: {
      type: "array",
      items: {
        type: "object",
        properties: {
          step: { type: "integer" },
          action: { type: "string" },
          details: { type: "string" }
        }
      }
    }
  },
  required: ["riskLevel", "riskSummary", "riskAssessment", "testingRequirements", "changeProcess"]
};

/**
 * Risk Cluster Schema
 */
export const RiskClusterSchema = {
  type: "object",
  additionalProperties: false,
  description: "Risk cluster identification results",
  properties: {
    clusterCount: { type: "integer" },
    largestClusterSize: { type: "integer" },
    clusters: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          description: { type: "string" },
          components: { type: "array", items: { type: "string" } },
          combinedRisk: { type: "string" },
          remediation: { type: "string" }
        }
      }
    },
    isolatedRisks: {
      type: "array",
      items: { type: "string" }
    },
    remediationStrategy: {
      type: "array",
      items: {
        type: "object",
        properties: {
          cluster: { type: "string" },
          approach: { type: "string" },
          order: { type: "integer" }
        }
      }
    }
  },
  required: ["clusterCount", "clusters", "remediationStrategy"]
};

/**
 * Hypothesis Parse Schema
 */
export const HypothesisParseSchema = {
  type: "object",
  additionalProperties: false,
  description: "Parsed hypothesis for what-if analysis",
  properties: {
    componentId: { type: "string", description: "ArangoDB document ID" },
    targetComponent: { type: "string", description: "Human-readable component name" },
    componentType: { type: "string", enum: ["field", "class", "trigger", "flow", "object", "validation"] },
    changeType: { type: "string", enum: ["delete", "modify", "rename", "deprecate", "add"] },
    scope: { type: "string", description: "Scope of the change if mentioned" }
  },
  required: ["targetComponent", "componentType", "changeType"]
};

/**
 * Hypothesis Result Schema
 */
export const HypothesisResultSchema = {
  type: "object",
  additionalProperties: false,
  description: "What-if analysis results",
  properties: {
    recommendation: { type: "string", enum: ["proceed", "proceed-with-caution", "not-recommended", "blocked"] },
    riskLevel: { type: "string", enum: ["low", "medium", "high", "critical"] },
    immediateImpacts: {
      type: "array",
      description: "Things that will break immediately",
      items: {
        type: "object",
        properties: {
          component: { type: "string" },
          impact: { type: "string" },
          severity: { type: "string" }
        }
      }
    },
    runtimeRisks: {
      type: "array",
      description: "Potential runtime issues",
      items: {
        type: "object",
        properties: {
          scenario: { type: "string" },
          likelihood: { type: "string" },
          impact: { type: "string" }
        }
      }
    },
    businessImpacts: {
      type: "array",
      description: "Business process impacts",
      items: { type: "string" }
    },
    prerequisites: {
      type: "array",
      description: "Things to do before making the change",
      items: { type: "string" }
    },
    mitigationSteps: {
      type: "array",
      description: "Steps to reduce risk",
      items: {
        type: "object",
        properties: {
          step: { type: "integer" },
          action: { type: "string" },
          reason: { type: "string" }
        }
      }
    }
  },
  required: ["recommendation", "riskLevel", "immediateImpacts", "prerequisites", "mitigationSteps"]
};

// Export all schemas
export default {
  ApexCodeQualitySchema,
  DebtScoreSchema,
  QuickWinsSchema,
  FieldRiskSchema,
  FormulaAnalysisSchema,
  CouplingAnalysisSchema,
  OrphanedAnalysisSchema,
  ActionPlanSchema,
  MigrationPlanSchema,
  PrioritizedDebtSchema,
  BlastRadiusSchema,
  RiskClusterSchema,
  HypothesisParseSchema,
  HypothesisResultSchema
};
