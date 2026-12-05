/**
 * Claude Structured Output Schemas
 *
 * These define the JSON Schema sent to Claude API for guaranteed response shape.
 * Uses Claude's native structured output feature (response_format.json_schema).
 *
 * Pattern: Same as IRPlanSchema.js and IntentIRSchema.js
 */

/**
 * Claude Intent Classification Schema
 * Used for Tier 4 LLM-based intent detection
 */
export const ClaudeIntentClassificationSchema = {
  type: "object",
  description: "Intent classification result from LLM",
  properties: {
    intent_id: {
      type: "string",
      description: "The detected intent ID from the registry"
    },
    confidence: {
      type: "number",
      minimum: 0,
      maximum: 1,
      description: "Confidence score 0-1"
    },
    entities: {
      type: "object",
      description: "Extracted entities from the query",
      additionalProperties: true
    },
    reasoning: {
      type: "string",
      description: "Brief explanation of why this intent was chosen"
    }
  },
  required: ["intent_id", "confidence", "entities", "reasoning"]
};

/**
 * Claude Entity Extraction Schema
 */
export const ClaudeEntityExtractionSchema = {
  type: "object",
  description: "Entity extraction result from LLM",
  properties: {
    entities: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: "Entity name matching intent schema"
          },
          value: {
            description: "Extracted value"
          },
          confidence: {
            type: "number",
            minimum: 0,
            maximum: 1
          },
          source: {
            type: "string",
            enum: ["explicit", "inferred", "default"],
            description: "How the entity was determined"
          }
        },
        required: ["name", "value", "confidence", "source"]
      }
    }
  },
  required: ["entities"]
};

/**
 * Claude Insight Schema
 * Used for generating insights from data analysis
 */
export const ClaudeInsightSchema = {
  type: "object",
  description: "Insights generated from data analysis",
  properties: {
    insights: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Short insight title"
          },
          description: {
            type: "string",
            description: "Detailed explanation"
          },
          severity: {
            type: "string",
            enum: ["info", "low", "medium", "high", "critical"]
          },
          category: {
            type: "string",
            description: "Category of insight"
          },
          recommendation: {
            type: "string",
            description: "Suggested action"
          }
        },
        required: ["title", "description", "severity", "category"]
      }
    },
    summary: {
      type: "string",
      description: "Overall summary of findings"
    },
    confidence: {
      type: "number",
      minimum: 0,
      maximum: 1
    }
  },
  required: ["insights", "summary", "confidence"]
};

/**
 * Claude Recommendation Schema
 */
export const ClaudeRecommendationSchema = {
  type: "object",
  description: "Recommendations generated from analysis",
  properties: {
    recommendations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          description: { type: "string" },
          priority: {
            type: "string",
            enum: ["low", "medium", "high", "critical"]
          },
          effort: {
            type: "string",
            enum: ["trivial", "low", "medium", "high"],
            description: "Implementation effort required"
          },
          impact: {
            type: "string",
            enum: ["low", "medium", "high"],
            description: "Business impact if implemented"
          },
          category: { type: "string" },
          steps: {
            type: "array",
            items: { type: "string" },
            description: "Step-by-step implementation guide"
          }
        },
        required: ["title", "description", "priority", "effort", "impact", "category"]
      }
    },
    prioritized_order: {
      type: "array",
      items: { type: "integer" },
      description: "Indices of recommendations in priority order"
    }
  },
  required: ["recommendations", "prioritized_order"]
};

/**
 * Claude Answer Schema
 * Used for complex question answering
 */
export const ClaudeAnswerSchema = {
  type: "object",
  description: "Answer to a complex question",
  properties: {
    answer: {
      type: "string",
      description: "Direct answer to the question"
    },
    confidence: {
      type: "number",
      minimum: 0,
      maximum: 1
    },
    data_used: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: ["cache", "database", "inference"]
          },
          description: { type: "string" }
        },
        required: ["type", "description"]
      },
      description: "Data sources used to form the answer"
    },
    follow_up_questions: {
      type: "array",
      items: { type: "string" },
      description: "Suggested follow-up questions"
    }
  },
  required: ["answer", "confidence", "data_used"]
};

/**
 * Claude Risk Analysis Schema
 */
export const ClaudeRiskAnalysisSchema = {
  type: "object",
  description: "Risk analysis result",
  properties: {
    overall_risk: {
      type: "string",
      enum: ["low", "medium", "high", "critical"]
    },
    risk_score: {
      type: "number",
      minimum: 0,
      maximum: 100
    },
    factors: {
      type: "array",
      items: {
        type: "object",
        properties: {
          factor: { type: "string" },
          contribution: {
            type: "number",
            minimum: 0,
            maximum: 100
          },
          severity: {
            type: "string",
            enum: ["low", "medium", "high", "critical"]
          },
          mitigation: { type: "string" }
        },
        required: ["factor", "contribution", "severity"]
      }
    },
    summary: { type: "string" }
  },
  required: ["overall_risk", "risk_score", "factors", "summary"]
};

/**
 * Claude Technical Debt Advice Schema
 * Used for AI-powered technical debt remediation advice
 */
export const ClaudeTechnicalDebtAdviceSchema = {
  type: "object",
  description: "Technical debt remediation advice",
  properties: {
    rootCause: {
      type: "string",
      description: "Why this component has technical debt (2-3 sentences)"
    },
    antiPattern: {
      type: "string",
      description: "The specific anti-pattern detected"
    },
    risk: {
      type: "string",
      enum: ["low", "medium", "high", "critical"]
    },
    effort: {
      type: "string",
      enum: ["hours", "days", "weeks"]
    },
    steps: {
      type: "array",
      items: {
        type: "object",
        properties: {
          order: { type: "integer", minimum: 1 },
          title: { type: "string" },
          action: { type: "string", description: "Specific action to take" }
        },
        required: ["order", "title", "action"]
      },
      minItems: 1,
      maxItems: 5
    },
    codeExample: {
      type: ["string", "null"],
      description: "Code snippet showing the fix pattern"
    },
    quickWin: {
      type: "string",
      description: "One immediate action to reduce risk"
    }
  },
  required: ["rootCause", "risk", "effort", "steps", "quickWin"]
};

/**
 * Claude Impact Findings Schema
 * Used for change impact analysis findings
 */
export const ClaudeImpactFindingsSchema = {
  type: "object",
  description: "Impact analysis findings from dependency data",
  properties: {
    topFindings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          severity: {
            type: "string",
            enum: ["critical", "high", "medium", "low"]
          },
          message: {
            type: "string",
            description: "Concise finding with specific counts from the data"
          }
        },
        required: ["severity", "message"]
      },
      minItems: 1,
      maxItems: 7,
      description: "3-7 findings based on actual data counts"
    },
    keyPoints: {
      type: "array",
      items: { type: "string" },
      minItems: 1,
      maxItems: 5,
      description: "Summary insights about the impact"
    },
    riskLevel: {
      type: "string",
      enum: ["critical", "high", "medium", "low"]
    },
    recommendation: {
      type: "string",
      description: "Single actionable recommendation"
    }
  },
  required: ["topFindings", "keyPoints", "riskLevel", "recommendation"]
};

/**
 * Architectural Interpretation Schema
 *
 * Enforces AI boundary rules for the Intelligence Document:
 * - Every interpretation MUST include basis (signals used)
 * - Every interpretation MUST include temporal qualifier
 * - Every interpretation MUST include confidence level
 *
 * AI may interpret facts but may NOT:
 * - Create facts or estimate missing data
 * - Prescribe tactical/operational steps
 * - Provide generic best practices
 */
export const ArchitecturalInterpretationSchema = {
  type: "object",
  description: "A bounded AI interpretation with required context. AI may synthesize and prioritize but may NOT create facts or prescribe tactics.",
  properties: {
    interpretation: {
      type: "string",
      description: "The bounded interpretation text - must synthesize from provided signals, no fact creation"
    },
    basis: {
      type: "array",
      items: { type: "string" },
      minItems: 1,
      description: "Signals used to form this interpretation - traceability requirement"
    },
    temporalQualifier: {
      type: "string",
      enum: ["recent", "persistent", "improving", "accelerating", "stable"],
      description: "Temporal context: recent (<30d), persistent (30-90d), improving (trending better), accelerating (trending worse), stable (no change)"
    },
    confidence: {
      type: "string",
      enum: ["high", "medium", "exploratory"],
      description: "Confidence level: high (strong signal correlation), medium (moderate evidence), exploratory (limited data)"
    }
  },
  required: ["interpretation", "basis", "temporalQualifier", "confidence"]
};

/**
 * Architectural Observation Schema
 * Used for key observations in the intelligence summary
 */
export const ArchitecturalObservationSchema = {
  type: "object",
  description: "A single architectural observation with context",
  properties: {
    observation: {
      type: "string",
      description: "The observation text - factual, synthesized from signals"
    },
    category: {
      type: "string",
      enum: ["behavior", "governance", "drift", "fragility", "opportunity"],
      description: "Which architectural domain this observation belongs to"
    },
    significance: {
      type: "string",
      enum: ["high", "medium", "low"],
      description: "Architectural significance of this observation"
    },
    basis: {
      type: "array",
      items: { type: "string" },
      minItems: 1,
      description: "Signal sources for this observation"
    }
  },
  required: ["observation", "category", "significance", "basis"]
};

/**
 * Architectural Section Schema
 * Defines the structure of each section in the Intelligence Document
 */
export const ArchitecturalSectionSchema = {
  type: "object",
  description: "A section of the architectural intelligence document",
  properties: {
    sectionId: {
      type: "string",
      enum: ["summary", "behavior", "governance", "drift", "fragility", "opportunities"],
      description: "Section identifier"
    },
    title: {
      type: "string",
      description: "Section display title"
    },
    observations: {
      type: "array",
      items: { $ref: "#/$defs/ArchitecturalInterpretationSchema" },
      description: "AI-generated interpretations for this section"
    },
    themes: {
      type: "array",
      items: { type: "string" },
      description: "Key themes identified in this section"
    },
    evidenceCount: {
      type: "integer",
      minimum: 0,
      description: "Number of signals/evidence items supporting this section"
    }
  },
  required: ["sectionId", "title", "observations", "themes"]
};

/**
 * System Posture Schema
 * Single-sentence overall assessment for the summary section
 */
export const SystemPostureSchema = {
  type: "object",
  description: "Overall system posture assessment",
  properties: {
    posture: {
      type: "string",
      enum: ["stable", "evolving", "fragile", "transitional", "mature"],
      description: "Single-word system posture classification"
    },
    statement: {
      type: "string",
      description: "Single sentence overall assessment (max 100 chars)"
    },
    confidence: {
      type: "string",
      enum: ["high", "medium", "exploratory"]
    }
  },
  required: ["posture", "statement", "confidence"]
};

/**
 * Architectural Summary Schema
 * Used by llm/analyze for Section 1: Architectural Intelligence Summary
 */
export const ArchitecturalSummarySchema = {
  type: "object",
  description: "Section 1: Rapid system orientation - synthesis only, no recommendations",
  properties: {
    systemPosture: {
      $ref: "#/$defs/SystemPostureSchema",
      description: "Single sentence overall assessment"
    },
    keyObservations: {
      type: "array",
      items: { $ref: "#/$defs/ArchitecturalObservationSchema" },
      minItems: 3,
      maxItems: 5,
      description: "3-5 architectural observations"
    },
    materialChanges: {
      type: "array",
      items: {
        type: "object",
        properties: {
          change: { type: "string" },
          impact: { type: "string", enum: ["high", "medium", "low"] },
          window: { type: "string", enum: ["30d", "60d", "90d"] }
        },
        required: ["change", "impact", "window"]
      },
      description: "Changes since last meaningful review"
    }
  },
  required: ["systemPosture", "keyObservations"]
};

/**
 * Behavior Overview Schema
 * Used by llm/analyze for Section 2: System Behavior Overview
 */
export const BehaviorOverviewSchema = {
  type: "object",
  description: "Section 2: Explain how the system actually behaves",
  properties: {
    entryPointPatterns: {
      type: "array",
      items: {
        type: "object",
        properties: {
          pattern: { type: "string", description: "Execution entry-point pattern description" },
          frequency: { type: "string", enum: ["dominant", "common", "occasional"] },
          basis: { type: "array", items: { type: "string" } }
        },
        required: ["pattern", "frequency", "basis"]
      },
      description: "How execution typically enters this system"
    },
    couplingThemes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          theme: { type: "string" },
          severity: { type: "string", enum: ["high", "medium", "low"] },
          amplificationRisk: { type: "boolean", description: "Does this create cascade/amplification risk?" }
        },
        required: ["theme", "severity"]
      },
      description: "Coupling and amplification themes"
    },
    stabilityClassification: {
      type: "object",
      properties: {
        overall: { type: "string", enum: ["stable", "volatile", "mixed"] },
        stableAreas: { type: "array", items: { type: "string" } },
        volatileAreas: { type: "array", items: { type: "string" } }
      },
      required: ["overall"]
    }
  },
  required: ["entryPointPatterns", "couplingThemes", "stabilityClassification"]
};

/**
 * Governance Posture Schema
 * Used by llm/analyze for Section 3: Governance & Control Posture
 */
export const GovernancePostureSchema = {
  type: "object",
  description: "Section 3: Assess governability - interpretive summary only, no security prescriptions",
  properties: {
    permissionThemes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          theme: { type: "string" },
          concern: { type: "string", enum: ["none", "minor", "moderate", "significant"] }
        },
        required: ["theme", "concern"]
      },
      description: "Permission and access themes"
    },
    ownershipIssues: {
      type: "array",
      items: {
        type: "object",
        properties: {
          issue: { type: "string" },
          scope: { type: "string", enum: ["isolated", "widespread"] }
        },
        required: ["issue", "scope"]
      },
      description: "Ownership clarity issues"
    },
    controlGaps: {
      type: "array",
      items: { type: "string" },
      description: "Control gaps described, not enumerated"
    }
  },
  required: ["permissionThemes", "ownershipIssues", "controlGaps"]
};

/**
 * Drift Intelligence Schema
 * Used by llm/analyze for Section 4: Change & Drift Intelligence
 */
export const DriftIntelligenceSchema = {
  type: "object",
  description: "Section 4: Distinguish healthy evolution from silent erosion",
  properties: {
    driftCategories: {
      type: "array",
      items: {
        type: "object",
        properties: {
          area: { type: "string", description: "What is drifting" },
          classification: { type: "string", enum: ["recent", "persistent", "accelerating"] },
          intentInterpretation: { type: "string", description: "Intent-aware interpretation of drift meaning" },
          urgency: { type: "string", enum: ["immediate", "near-term", "monitor"] }
        },
        required: ["area", "classification", "intentInterpretation", "urgency"]
      }
    },
    overallDriftAssessment: {
      type: "object",
      properties: {
        trajectory: { type: "string", enum: ["improving", "stable", "degrading"] },
        confidence: { type: "string", enum: ["high", "medium", "exploratory"] },
        basis: { type: "array", items: { type: "string" } }
      },
      required: ["trajectory", "confidence", "basis"]
    }
  },
  required: ["driftCategories", "overallDriftAssessment"]
};

/**
 * Fragility Assessment Schema
 * Used by llm/analyze for Section 5: Risk & Fragility Assessment
 */
export const FragilityAssessmentSchema = {
  type: "object",
  description: "Section 5: Architectural failure analysis with explicit uncertainty",
  properties: {
    riskThemes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          theme: { type: "string" },
          riskType: { type: "string", enum: ["structural", "event", "operational"] },
          likelihood: { type: "string", enum: ["high", "medium", "low", "uncertain"] }
        },
        required: ["theme", "riskType"]
      },
      description: "Structural vs event risk themes"
    },
    fragilityAreas: {
      type: "array",
      items: {
        type: "object",
        properties: {
          area: { type: "string" },
          centrality: { type: "string", enum: ["high", "medium"] },
          failureMode: { type: "string", description: "How this could fail" }
        },
        required: ["area", "centrality"]
      },
      description: "High-centrality fragility areas"
    },
    blindSpots: {
      type: "array",
      items: { type: "string" },
      description: "Observability blind spots - areas where we lack visibility"
    },
    uncertainties: {
      type: "array",
      items: { type: "string" },
      description: "Explicit statement of what we don't know"
    }
  },
  required: ["riskThemes", "fragilityAreas"]
};

/**
 * Opportunity Themes Schema
 * Used by llm/analyze for Section 6: Opportunity & Recommendation Themes
 */
export const OpportunityThemesSchema = {
  type: "object",
  description: "Section 6: Guide architectural thinking, not execution. NO TACTICS.",
  properties: {
    consolidateThemes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          theme: { type: "string", description: "Area of consolidation opportunity" },
          rationale: { type: "string", description: "Why consolidation makes sense" },
          confidence: { type: "string", enum: ["high", "medium", "exploratory"] }
        },
        required: ["theme", "rationale", "confidence"]
      },
      description: "Things to consolidate - themes only, no specific steps"
    },
    deferThemes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          theme: { type: "string", description: "Area to defer" },
          reason: { type: "string", description: "Why deferral is appropriate" }
        },
        required: ["theme", "reason"]
      },
      description: "Things to defer"
    },
    doNotTouchThemes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          theme: { type: "string", description: "Area to leave alone" },
          reason: { type: "string", description: "Why not to touch yet" }
        },
        required: ["theme", "reason"]
      },
      description: "Things to not touch yet"
    }
  },
  required: ["consolidateThemes", "deferThemes", "doNotTouchThemes"]
};

/**
 * Intelligence Document Output Schema
 * Complete output structure for the intelligence brief recipe
 */
export const IntelligenceDocumentSchema = {
  type: "object",
  description: "Complete Architectural Intelligence Document output",
  properties: {
    anchorSnapshot: {
      type: "object",
      properties: {
        snapshotId: { type: "string" },
        timestamp: { type: "string" },
        orgId: { type: "string" }
      },
      description: "T₀ anchor point - all facts true as of this snapshot"
    },
    temporalWindows: {
      type: "array",
      items: { type: "integer" },
      description: "Rolling history windows used for context (e.g., [30, 60, 90])"
    },
    sections: {
      type: "object",
      properties: {
        summary: { $ref: "#/$defs/ArchitecturalSummarySchema" },
        behavior: { $ref: "#/$defs/BehaviorOverviewSchema" },
        governance: { $ref: "#/$defs/GovernancePostureSchema" },
        drift: { $ref: "#/$defs/DriftIntelligenceSchema" },
        fragility: { $ref: "#/$defs/FragilityAssessmentSchema" },
        opportunities: { $ref: "#/$defs/OpportunityThemesSchema" }
      },
      required: ["summary", "behavior", "governance", "drift", "fragility", "opportunities"]
    },
    facts: {
      type: "array",
      items: { type: "object" },
      description: "Deterministic, inspectable facts from signals"
    },
    evidenceReferences: {
      type: "array",
      items: { type: "string" },
      description: "Traceability references to source signals"
    },
    generatedAt: {
      type: "string",
      description: "ISO timestamp of document generation"
    }
  },
  required: ["anchorSnapshot", "sections", "generatedAt"]
};
