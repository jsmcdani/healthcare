/**
 * TypeScript Types for Flow IR (Intermediate Representation) Plans
 *
 * Auto-generated from IRPlanSchema.js
 * This provides full type safety for workflow-to-flow transformations.
 */

// ============================================================================
// Core IR Plan Structure
// ============================================================================

export interface IRPlan {
  /** The complete Flow IR plan */
  plan: FlowPlan;

  /** Log of transformation decisions (for debugging) */
  decisionLog: DecisionLogEntry[];

  /** Validation checklist (all must be true) */
  checklist: ValidationChecklist;
}

// ============================================================================
// Flow Plan
// ============================================================================

export interface FlowPlan {
  /** Flow API name (alphanumeric + underscore, starts with letter, max 80 chars) */
  name: string;

  /** Human-readable Flow label */
  label: string;

  /** Salesforce API version (e.g., '59.0', '60.0') */
  apiVersion: string;

  /** Flow process type */
  processType: 'RecordTriggeredFlow' | 'AutoLaunchedFlow' | 'Workflow';

  /** Optimization strategy */
  optimization: 'FAST_FIELD_UPDATES' | 'ACTIONS_AND_RELATED_RECORDS';

  /** Record trigger configuration */
  recordTrigger: RecordTrigger;

  /** Flow variables (optional) */
  variables?: FlowVariable[];

  /** Flow elements */
  nodes: FlowNode[];

  /** Connections between elements */
  connectors: FlowConnector[];

  /** Time-based workflow actions (scheduled paths) */
  scheduledPaths?: ScheduledPath[];
}

// ============================================================================
// Record Trigger
// ============================================================================

export interface RecordTrigger {
  /** Salesforce object API name */
  object: string;

  /** When the Flow triggers */
  triggerType: 'onCreate' | 'onCreateOrUpdate';

  /** Execution timing relative to record save */
  triggerTiming: 'beforeSave' | 'afterSave';

  /** Create, update, or both */
  recordTriggerType?: 'create' | 'update' | 'createAndUpdate';
}

// ============================================================================
// Flow Variables
// ============================================================================

export interface FlowVariable {
  /** Variable name */
  name: string;

  /** Variable data type */
  dataType: 'String' | 'Number' | 'Boolean' | 'Date' | 'DateTime' | 'Picklist' | 'Currency' | 'SObject';

  /** Whether this is an input variable */
  isInput?: boolean;

  /** Whether this is an output variable */
  isOutput?: boolean;

  /** SObject type if dataType is SObject */
  objectType?: string;

  /** Default value (optional) */
  value?: FlowValue;
}

// ============================================================================
// Flow Nodes (Elements)
// ============================================================================

export type FlowNode =
  | StartNode
  | DecisionNode
  | AssignmentNode
  | RecordUpdateNode
  | RecordCreateNode
  | RecordLookupNode
  | ActionCallNode
  | LoopNode
  | SubflowNode
  | EndNode;

export interface BaseNode {
  /** Element type */
  type: 'Start' | 'Decision' | 'Assignment' | 'RecordUpdate' | 'RecordCreate' | 'RecordLookup' | 'ActionCall' | 'Loop' | 'Subflow' | 'End';

  /** Element API name (unique) */
  name: string;

  /** Element label shown in Flow Builder */
  label: string;

  /** X coordinate in Flow Builder canvas */
  locationX?: number;

  /** Y coordinate in Flow Builder canvas */
  locationY?: number;
}

export interface StartNode extends BaseNode {
  type: 'Start';
}

export interface DecisionNode extends BaseNode {
  type: 'Decision';

  /** Decision rules */
  rules: DecisionRule[];

  /** Label for default connector */
  defaultConnectorLabel?: string;
}

export interface AssignmentNode extends BaseNode {
  type: 'Assignment';

  /** Assignments */
  assignmentItems: AssignmentItem[];
}

export interface RecordUpdateNode extends BaseNode {
  type: 'RecordUpdate';

  /** SObject type */
  object?: string;

  /** Record reference to update */
  inputReference?: string;

  /** Field assignments */
  inputAssignments: InputAssignment[];
}

export interface RecordCreateNode extends BaseNode {
  type: 'RecordCreate';

  /** SObject type */
  object: string;

  /** Field assignments */
  inputAssignments: InputAssignment[];

  /** Whether to store output */
  storeOutputAutomatically?: boolean;
}

export interface RecordLookupNode extends BaseNode {
  type: 'RecordLookup';

  /** SObject type */
  object: string;

  /** Fields to query */
  queriedFields?: string[];

  /** Filter logic */
  filterLogic?: string;

  /** Query filters */
  filters?: QueryFilter[];

  /** Variable to store result */
  outputReference?: string;
}

export interface ActionCallNode extends BaseNode {
  type: 'ActionCall';

  /** Action type */
  actionType: 'emailAlert' | 'emailSimple' | 'chatterPost' | 'apex';

  /** Email alert name or apex class */
  actionName: string;

  /** Transaction model */
  flowTransactionModel?: 'CurrentTransaction' | 'Automatic';

  /** Action input parameters */
  inputParameters?: ActionInputParameter[];
}

export interface LoopNode extends BaseNode {
  type: 'Loop';
  // Loop-specific properties would go here
}

export interface SubflowNode extends BaseNode {
  type: 'Subflow';
  // Subflow-specific properties would go here
}

export interface EndNode extends BaseNode {
  type: 'End';
}

// ============================================================================
// Decision Rules and Conditions
// ============================================================================

export interface DecisionRule {
  /** Rule API name */
  name: string;

  /** Rule label */
  label: string;

  /** How to combine conditions */
  conditionLogic: 'and' | 'or' | 'custom';

  /** Conditions for this rule */
  conditions: Condition[];
}

export interface Condition {
  /** Left side of comparison */
  leftValueReference: string;

  /** Comparison operator */
  operator:
    | 'EqualTo'
    | 'NotEqualTo'
    | 'GreaterThan'
    | 'LessThan'
    | 'GreaterThanOrEqualTo'
    | 'LessThanOrEqualTo'
    | 'StartsWith'
    | 'EndsWith'
    | 'Contains'
    | 'IsNull'
    | 'IsChanged'
    | 'WasSelected';

  /** Right side value */
  rightValue?: FlowValue;
}

// ============================================================================
// Assignments and Input Assignments
// ============================================================================

export interface AssignmentItem {
  /** Target variable/field */
  assignToReference: string;

  /** Assignment operator */
  operator: 'Assign' | 'Add' | 'Subtract' | 'AddItem';

  /** Value to assign */
  value: FlowValue;
}

export interface InputAssignment {
  /** Field API name (without object prefix) */
  field: string;

  /** Value to assign */
  value: FlowValue;
}

// ============================================================================
// Flow Values (Literals and References)
// ============================================================================

export interface FlowValue {
  stringValue?: string;
  numberValue?: number;
  booleanValue?: boolean;
  dateValue?: string;
  dateTimeValue?: string;
  elementReference?: string;
}

// ============================================================================
// Query Filters
// ============================================================================

export interface QueryFilter {
  field: string;
  operator: string;
  value?: FlowValue;
}

// ============================================================================
// Action Input Parameters
// ============================================================================

export interface ActionInputParameter {
  name: string;
  value: FlowValue;
}

// ============================================================================
// Flow Connectors
// ============================================================================

export interface FlowConnector {
  /** Source element name */
  from: string;

  /** Target element name */
  to: string;

  /** Optional: Rule name for conditional connection */
  condition?: string;
}

// ============================================================================
// Scheduled Paths (Time-Based Actions)
// ============================================================================

export interface ScheduledPath {
  /** Scheduled path name */
  name: string;

  /** Scheduled path label */
  label: string;

  /** Time offset */
  offset: {
    /** Time offset value */
    value: number;

    /** Time unit */
    unit: 'MINUTE' | 'HOUR' | 'DAY';
  };

  /** Date/datetime field to calculate from */
  baseField: string;

  /** Decision element name that gates entry */
  entryCriteriaRef?: string;

  /** Actions to execute on this schedule */
  actions?: string[];
}

// ============================================================================
// Decision Log
// ============================================================================

export interface DecisionLogEntry {
  /** Mapping rule applied */
  rule: string;

  /** Input data that triggered this rule */
  input?: string;

  /** Decision made */
  decision: string;

  /** Explanation of why this decision was made */
  rationale: string;
}

// ============================================================================
// Validation Checklist
// ============================================================================

export interface ValidationChecklist {
  /** Every Decision node has a defaultConnector */
  hasDefaultConnectorForEveryDecision: boolean;

  /** Every node is reachable from Start */
  noOrphanElements: boolean;

  /** Every non-End node has an outgoing connector */
  noDeadEnds: boolean;

  /** Every RecordUpdate has at least one field assignment */
  everyRecordUpdateHasFields: boolean;

  /** Every RecordUpdate has inputReference or whereClause */
  everyRecordUpdateHasTargetRefOrWhere: boolean;

  /** All time-based actions mapped to scheduledPaths */
  scheduledPathsCoverAllTimeBasedActions: boolean;

  /** No Screen or Wait elements in record-triggered flow */
  noScreenElementsInRecordTriggeredFlow: boolean;

  /** Optimization choice follows selection rules */
  beforeVsAfterChoiceValid: boolean;

  /** All email alerts exist in org */
  everyReferencedEmailAlertExistsInCatalog: boolean;

  /** All $Record references and variables are valid */
  everyResourceRefResolved: boolean;

  /** All node names follow naming pattern and are unique */
  namesValidAndUnique: boolean;
}

// ============================================================================
// Helper Types for Workflow Input
// ============================================================================

export interface WorkflowRule {
  id: string;
  name: string;
  objectApiName: string;
  active: boolean;
  description?: string;
  formula?: string;
  criteriaItems?: any[];
  actions?: WorkflowAction[];
  workflowTimeTriggers?: WorkflowTimeTrigger[];
  triggerType?: string;
}

export interface WorkflowAction {
  name: string;
  type: 'FieldUpdate' | 'FieldUpdate_Consolidated' | 'Task' | 'Alert' | 'OutboundMessage';

  // FieldUpdate properties
  field?: string;
  literalValue?: any;
  formula?: string;
  fieldUpdates?: FieldUpdateItem[]; // For FieldUpdate_Consolidated
  splitReason?: string;              // For FieldUpdate_Consolidated
  consolidatedFrom?: string[];       // For FieldUpdate_Consolidated

  // Task properties
  subject?: string;
  status?: string;
  priority?: string;
  assignedTo?: string;
  description?: string;

  // Alert properties
  template?: string;
  recipients?: string[];

  // OutboundMessage properties
  endpointUrl?: string;
  fields?: string[];
}

export interface FieldUpdateItem {
  field: string;
  literalValue?: any;
  formula?: string;
  reevaluateOnChange?: boolean;
}

export interface WorkflowTimeTrigger {
  timeLength: number;
  workflowTimeTriggerUnit: 'Minutes' | 'Hours' | 'Days';
  offsetFromField?: string;
  actions: WorkflowAction[];
}

// ============================================================================
// Transformation Result
// ============================================================================

export interface TransformationResult {
  success: boolean;
  irPlan: IRPlan;
  flowXml: string;
  flowApiName: string;
  workflowRuleName: string;
  metadata?: {
    transformationMethod: 'ir-plan-structured-outputs';
    validationPassed: boolean;
    optimizationUsed: string;
    timestamp: string;
  };
}
