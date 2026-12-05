/**
 * Intent IR JSON Schema for Metadata Analysis and Flow Conversion
 *
 * This schema defines the exact structure for Intent Intermediate Representation (IR)
 * that Claude generates when analyzing metadata, permissions, compliance, or automation.
 *
 * Used with Claude Structured Outputs to guarantee 100% valid Intent IR contracts.
 *
 * Architecture: DATA Architecture - NEW.md
 * Pattern: Same as IRPlanSchema.js for workflow-to-flow transformations
 */

export const IntentIRSchema = {
  type: "object",
  description: "Complete Intent IR contract for metadata analysis, permissions exposure, compliance risk, or automation overview",
  properties: {
    intent_id: {
      type: "string",
      description: "Unique identifier for this intent (UUID v4 format)",
      pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"
    },
    intent_type: {
      type: "string",
      enum: [
        "impact_analysis",
        "origin_analysis",
        "permissions_exposure",
        "compliance_risk",
        "automation_overview",
        "manual_conversion_guide",
        "flow_conversion"
      ],
      description: "Type of analysis being requested"
    },
    domain: {
      type: "string",
      enum: ["metadata", "automation"],
      description: "Primary domain for this analysis"
    },
    view_name: {
      type: "string",
      enum: [
        "field_impact_view",
        "permissions_view",
        "compliance_view",
        "automation_view"
      ],
      description: "Optional: Named view to filter graph traversal"
    },
    focus_entities: {
      type: "array",
      description: "Primary entities to analyze (starting points for graph traversal)",
      minItems: 1,
      items: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: [
              "Field",
              "Object",
              "ApexClass",
              "Trigger",
              "Flow",
              "WorkflowRule",
              "EmailAlert",
              "Report",
              "PermissionSet",
              "Profile",
              "Package",
              "MetadataSnippet"
            ],
            description: "Metadata type of focus entity"
          },
          id: {
            type: "string",
            description: "Unique identifier (Salesforce ID or composite key)"
          },
          name: {
            type: "string",
            description: "Human-readable name (e.g., 'Account.Name', 'Lead_Assignment_Flow')"
          },
          orgId: {
            type: "string",
            description: "Organization ID (18-char Salesforce format)",
            pattern: "^[a-zA-Z0-9]{15,18}$"
          }
        },
        required: ["type", "id", "name"]
      }
    },
    scope: {
      type: "object",
      description: "Traversal scope and boundary conditions",
      properties: {
        depth: {
          type: "integer",
          description: "Maximum traversal depth (0-4 hops, default: 4)",
          minimum: 0,
          maximum: 4,
          default: 4
        },
        direction: {
          type: "string",
          enum: ["inbound", "outbound", "bidirectional"],
          description: "Traversal direction from focus entities",
          default: "bidirectional"
        },
        filters: {
          type: "object",
          description: "Optional filters to apply during traversal",
          properties: {
            excludeInactive: {
              type: "boolean",
              description: "Exclude inactive metadata (flows, triggers, workflows)",
              default: true
            },
            excludeManaged: {
              type: "boolean",
              description: "Exclude managed package metadata",
              default: false
            },
            excludeAPIReadonly: {
              type: "boolean",
              description: "Exclude API-readonly fields (permissions view)",
              default: true
            },
            includeNodeTypes: {
              type: "array",
              description: "Limit to specific node types (overrides view defaults)",
              items: { type: "string" }
            },
            includeEdgeTypes: {
              type: "array",
              description: "Limit to specific edge types (overrides view defaults)",
              items: { type: "string" }
            },
            minConfidence: {
              type: "number",
              description: "Minimum edge confidence score (0.0-1.0)",
              minimum: 0.0,
              maximum: 1.0,
              default: 0.5
            }
          }
        },
        maxResults: {
          type: "integer",
          description: "Maximum number of results to return (default: 100)",
          minimum: 1,
          maximum: 1000,
          default: 100
        }
      },
      required: ["depth", "direction"]
    },
    constraints: {
      type: "object",
      description: "Optional domain-specific constraints",
      properties: {
        compliance: {
          type: "object",
          description: "Compliance-specific constraints",
          properties: {
            hasPII: {
              type: "boolean",
              description: "Filter for PII fields only"
            },
            hasSensitivePattern: {
              type: "boolean",
              description: "Filter for fields matching sensitive patterns (SSN, credit card, etc.)"
            },
            packageRiskScore: {
              type: "number",
              description: "Minimum package risk score threshold",
              minimum: 0.0,
              maximum: 1.0
            }
          }
        },
        permissions: {
          type: "object",
          description: "Permission-specific constraints",
          properties: {
            accessLevel: {
              type: "array",
              description: "Filter by access level (read, write, delete)",
              items: {
                type: "string",
                enum: ["read", "write", "delete"]
              }
            },
            sourceProfile: {
              type: "string",
              description: "Filter by source profile name"
            },
            packageVsCustom: {
              type: "string",
              enum: ["package", "custom", "both"],
              description: "Filter by package vs custom metadata"
            }
          }
        },
        automation: {
          type: "object",
          description: "Automation-specific constraints",
          properties: {
            activeOnly: {
              type: "boolean",
              description: "Only include active automations",
              default: true
            },
            triggerType: {
              type: "array",
              description: "Filter by trigger type",
              items: {
                type: "string",
                enum: ["onCreate", "onUpdate", "onDelete", "onCreateOrUpdate", "beforeSave", "afterSave"]
              }
            }
          }
        }
      }
    },
    output: {
      type: "object",
      description: "Output format preferences",
      properties: {
        format: {
          type: "string",
          enum: ["json", "graph", "table", "tree", "markdown"],
          description: "Primary output format",
          default: "json"
        },
        groupBy: {
          type: "string",
          enum: ["type", "package", "profile", "confidence", "depth"],
          description: "How to group results"
        },
        includeMetadata: {
          type: "boolean",
          description: "Include execution metadata (timing, cache hits, etc.)",
          default: true
        },
        includeConfidence: {
          type: "boolean",
          description: "Include confidence scores for each result",
          default: true
        },
        includeExplanations: {
          type: "boolean",
          description: "Include AI-generated explanations for findings",
          default: false
        },
        visualizationType: {
          type: "string",
          enum: ["force-directed", "hierarchical", "radial", "sankey"],
          description: "Graph visualization type (if format='graph')"
        }
      }
    },
    auxiliary: {
      type: "object",
      description: "Additional context data (session, user profile, etc.)",
      properties: {
        userId: {
          type: "string",
          description: "User ID making the request"
        },
        sessionId: {
          type: "string",
          description: "Session ID for context tracking"
        },
        userProfile: {
          type: "object",
          description: "User profile preferences",
          properties: {
            skillLevel: {
              type: "string",
              enum: ["beginner", "intermediate", "expert"],
              description: "User skill level for explanation depth"
            },
            explanationDepth: {
              type: "string",
              enum: ["minimal", "standard", "detailed"],
              description: "Preferred explanation depth"
            },
            riskTolerance: {
              type: "string",
              enum: ["conservative", "moderate", "aggressive"],
              description: "Risk tolerance for recommendations"
            }
          }
        },
        sessionContext: {
          type: "object",
          description: "Current session working set",
          properties: {
            currentFocusEntities: {
              type: "array",
              description: "Entities in current session focus",
              items: { type: "string" }
            },
            lastViewUsed: {
              type: "string",
              description: "Last view name used in session"
            },
            recentIntents: {
              type: "array",
              description: "Recent intent types in this session",
              items: { type: "string" }
            }
          }
        },
        previousResults: {
          type: "array",
          description: "Previous query results to refine against",
          items: {
            type: "object",
            properties: {
              intent_id: { type: "string" },
              timestamp: { type: "string", format: "date-time" },
              resultCount: { type: "integer" }
            }
          }
        }
      }
    }
  },
  required: ["intent_id", "intent_type", "domain", "focus_entities", "scope"]
};

/**
 * Helper: Example Intent IR for field impact analysis
 * Demonstrates a complete, minimal valid Intent IR
 */
export const MinimalIntentIRExample = {
  intent_id: "550e8400-e29b-41d4-a716-446655440000",
  intent_type: "impact_analysis",
  domain: "metadata",
  view_name: "field_impact_view",
  focus_entities: [
    {
      type: "Field",
      id: "Account.Name",
      name: "Account Name",
      orgId: "${orgId}"
    }
  ],
  scope: {
    depth: 3,
    direction: "bidirectional",
    filters: {
      excludeInactive: true,
      excludeManaged: false,
      minConfidence: 0.7
    },
    maxResults: 50
  },
  output: {
    format: "json",
    groupBy: "type",
    includeMetadata: true,
    includeConfidence: true
  }
};

/**
 * Helper: Example Intent IR for permissions exposure analysis
 */
export const PermissionsExposureExample = {
  intent_id: "660e8400-e29b-41d4-a716-446655440001",
  intent_type: "permissions_exposure",
  domain: "metadata",
  view_name: "permissions_view",
  focus_entities: [
    {
      type: "Field",
      id: "Account.SSN__c",
      name: "Account SSN (Custom)",
      orgId: "${orgId}"
    }
  ],
  scope: {
    depth: 2,
    direction: "inbound",
    filters: {
      excludeInactive: true,
      excludeAPIReadonly: true
    },
    maxResults: 100
  },
  constraints: {
    permissions: {
      accessLevel: ["read", "write"],
      packageVsCustom: "both"
    }
  },
  output: {
    format: "table",
    groupBy: "profile",
    includeMetadata: false,
    includeConfidence: false
  }
};

/**
 * Helper: Example Intent IR for compliance risk analysis
 */
export const ComplianceRiskExample = {
  intent_id: "770e8400-e29b-41d4-a716-446655440002",
  intent_type: "compliance_risk",
  domain: "metadata",
  view_name: "compliance_view",
  focus_entities: [
    {
      type: "Object",
      id: "Patient__c",
      name: "Patient (Custom Object)",
      orgId: "${orgId}"
    }
  ],
  scope: {
    depth: 1,
    direction: "outbound",
    filters: {
      excludeManaged: true
    },
    maxResults: 200
  },
  constraints: {
    compliance: {
      hasPII: true,
      hasSensitivePattern: true,
      packageRiskScore: 0.6
    }
  },
  output: {
    format: "markdown",
    groupBy: "confidence",
    includeMetadata: true,
    includeConfidence: true,
    includeExplanations: true
  },
  auxiliary: {
    userId: "005U7000001234567",
    userProfile: {
      skillLevel: "intermediate",
      explanationDepth: "detailed",
      riskTolerance: "conservative"
    }
  }
};

/**
 * Helper: Example Intent IR for automation overview
 */
export const AutomationOverviewExample = {
  intent_id: "880e8400-e29b-41d4-a716-446655440003",
  intent_type: "automation_overview",
  domain: "automation",
  view_name: "automation_view",
  focus_entities: [
    {
      type: "Object",
      id: "Lead",
      name: "Lead (Standard Object)",
      orgId: "${orgId}"
    }
  ],
  scope: {
    depth: 2,
    direction: "bidirectional",
    filters: {
      excludeInactive: false,
      includeNodeTypes: ["Flow", "Trigger", "WorkflowRule", "ApexClass"]
    },
    maxResults: 150
  },
  constraints: {
    automation: {
      activeOnly: false,
      triggerType: ["onCreate", "onUpdate", "onCreateOrUpdate"]
    }
  },
  output: {
    format: "graph",
    groupBy: "type",
    includeMetadata: true,
    includeExplanations: true,
    visualizationType: "force-directed"
  }
};
