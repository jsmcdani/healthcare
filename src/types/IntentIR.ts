/**
 * Intent IR TypeScript Interfaces
 *
 * Manual TypeScript definitions for Intent Intermediate Representation (IR).
 * These types are manually maintained (not auto-generated from JSON Schema).
 *
 * Companion to: src/schemas/IntentIRSchema.js
 * Architecture: DATA Architecture - NEW.md
 */

export type IntentType =
  | "impact_analysis"
  | "origin_analysis"
  | "permissions_exposure"
  | "compliance_risk"
  | "automation_overview"
  | "manual_conversion_guide"
  | "flow_conversion";

export type DomainType = "metadata" | "automation";

export type ViewName =
  | "field_impact_view"
  | "permissions_view"
  | "compliance_view"
  | "automation_view";

export type MetadataType =
  | "Field"
  | "Object"
  | "ApexClass"
  | "Trigger"
  | "Flow"
  | "WorkflowRule"
  | "EmailAlert"
  | "Report"
  | "PermissionSet"
  | "Profile"
  | "Package"
  | "MetadataSnippet";

export type TraversalDirection = "inbound" | "outbound" | "bidirectional";

export type OutputFormat = "json" | "graph" | "table" | "tree" | "markdown";

export type GroupByOption = "type" | "package" | "profile" | "confidence" | "depth";

export type VisualizationType = "force-directed" | "hierarchical" | "radial" | "sankey";

export type SkillLevel = "beginner" | "intermediate" | "expert";

export type ExplanationDepth = "minimal" | "standard" | "detailed";

export type RiskTolerance = "conservative" | "moderate" | "aggressive";

export type AccessLevel = "read" | "write" | "delete";

export type PackageFilter = "package" | "custom" | "both";

export type TriggerType =
  | "onCreate"
  | "onUpdate"
  | "onDelete"
  | "onCreateOrUpdate"
  | "beforeSave"
  | "afterSave";

/**
 * Core Intent IR Interface
 */
export interface IntentIR {
  intent_id: string;
  intent_type: IntentType;
  domain: DomainType;
  view_name?: ViewName;
  focus_entities: FocusEntity[];
  scope: IntentScope;
  constraints?: IntentConstraints;
  output?: IntentOutput;
  auxiliary?: IntentAuxiliary;
}

/**
 * Focus Entity - Starting point for analysis
 */
export interface FocusEntity {
  type: MetadataType;
  id: string;
  name: string;
  orgId?: string;
}

/**
 * Intent Scope - Traversal boundaries
 */
export interface IntentScope {
  depth: number;
  direction: TraversalDirection;
  filters?: ScopeFilters;
  maxResults?: number;
}

/**
 * Scope Filters - Apply during traversal
 */
export interface ScopeFilters {
  excludeInactive?: boolean;
  excludeManaged?: boolean;
  excludeAPIReadonly?: boolean;
  includeNodeTypes?: string[];
  includeEdgeTypes?: string[];
  minConfidence?: number;
}

/**
 * Intent Constraints - Domain-specific filters
 */
export interface IntentConstraints {
  compliance?: ComplianceConstraints;
  permissions?: PermissionConstraints;
  automation?: AutomationConstraints;
}

/**
 * Compliance Constraints
 */
export interface ComplianceConstraints {
  hasPII?: boolean;
  hasSensitivePattern?: boolean;
  packageRiskScore?: number;
}

/**
 * Permission Constraints
 */
export interface PermissionConstraints {
  accessLevel?: AccessLevel[];
  sourceProfile?: string;
  packageVsCustom?: PackageFilter;
}

/**
 * Automation Constraints
 */
export interface AutomationConstraints {
  activeOnly?: boolean;
  triggerType?: TriggerType[];
}

/**
 * Intent Output - Format preferences
 */
export interface IntentOutput {
  format?: OutputFormat;
  groupBy?: GroupByOption;
  includeMetadata?: boolean;
  includeConfidence?: boolean;
  includeExplanations?: boolean;
  visualizationType?: VisualizationType;
}

/**
 * Intent Auxiliary - Additional context
 */
export interface IntentAuxiliary {
  userId?: string;
  sessionId?: string;
  userProfile?: UserProfile;
  sessionContext?: SessionContext;
  previousResults?: PreviousResult[];
}

/**
 * User Profile - Persistent preferences
 */
export interface UserProfile {
  skillLevel?: SkillLevel;
  explanationDepth?: ExplanationDepth;
  riskTolerance?: RiskTolerance;
}

/**
 * Session Context - Working memory
 */
export interface SessionContext {
  currentFocusEntities?: string[];
  lastViewUsed?: string;
  recentIntents?: string[];
}

/**
 * Previous Result - For refinement
 */
export interface PreviousResult {
  intent_id: string;
  timestamp: string;
  resultCount: number;
}

/**
 * Intent IR Result - What recipes return
 */
export interface IntentIRResult {
  intent_id: string;
  intent_type: IntentType;
  results: any[]; // Graph traversal results (schema varies by intent type)
  metadata: ResultMetadata;
}

/**
 * Result Metadata - Execution details
 */
export interface ResultMetadata {
  view_used?: string;
  execution_time_ms: number;
  cache_hit?: boolean;
  result_count: number;
  traversal_depth_reached?: number;
  confidence_range?: {
    min: number;
    max: number;
    average: number;
  };
}

/**
 * Recipe-Specific Result Types
 */

/**
 * Impact Analysis Result
 */
export interface ImpactAnalysisResult extends IntentIRResult {
  results: ImpactNode[];
}

export interface ImpactNode {
  entity: FocusEntity;
  depth: number;
  confidence: number;
  impact_type: "direct" | "indirect";
  relationship: string;
  category: "apex" | "flow" | "trigger" | "workflow" | "permission" | "ui";
}

/**
 * Permissions Exposure Result
 */
export interface PermissionsExposureResult extends IntentIRResult {
  results: PermissionGrant[];
}

export interface PermissionGrant {
  permissionSet: string;
  profile?: string;
  accessLevel: AccessLevel;
  isManaged: boolean;
  userCount?: number;
  confidence: number;
}

/**
 * Compliance Risk Result
 */
export interface ComplianceRiskResult extends IntentIRResult {
  results: ComplianceRisk[];
}

export interface ComplianceRisk {
  entity: FocusEntity;
  riskScore: number;
  hasPII: boolean;
  sensitivePatterns: string[];
  exposureLevel: "low" | "medium" | "high" | "critical";
  recommendations: string[];
}

/**
 * Automation Overview Result
 */
export interface AutomationOverviewResult extends IntentIRResult {
  results: AutomationItem[];
}

export interface AutomationItem {
  entity: FocusEntity;
  automationType: "Flow" | "Trigger" | "WorkflowRule" | "ApexClass";
  isActive: boolean;
  triggerType?: TriggerType;
  lastModified?: string;
  complexity?: "low" | "medium" | "high";
  dependencies: FocusEntity[];
}
