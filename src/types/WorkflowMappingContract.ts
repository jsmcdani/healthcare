/**
 * TypeScript Types for Workflow-to-Flow Mapping Contract
 *
 * This replaces the 374-line narrative prompt with a type-safe, structured mapping system.
 * Extracted from: src/prompts/service/WorkflowOrchestrationService/task_generate-flow-xml.md
 */

// ============================================================================
// Core Types
// ============================================================================

export type FlowOptimization = 'FAST_FIELD_UPDATES' | 'ACTIONS_AND_RELATED_RECORDS';
export type TriggerType = 'RecordBeforeSave' | 'RecordAfterSave';
export type RecordTriggerType = 'Create' | 'Update' | 'CreateAndUpdate';
export type WorkflowTriggerType = 'onCreateOnly' | 'onAllChanges' | 'onCreateOrTriggeringUpdate';

export type WorkflowActionType =
  | 'FieldUpdate'
  | 'FieldUpdate_Consolidated'
  | 'Task'
  | 'Alert'
  | 'OutboundMessage';

export type FlowNodeType =
  | 'Start'
  | 'Decision'
  | 'Assignment'
  | 'RecordUpdate'
  | 'RecordCreate'
  | 'ActionCall'
  | 'Loop'
  | 'End';

export type FlowValueType =
  | 'stringValue'
  | 'numberValue'
  | 'booleanValue'
  | 'dateValue'
  | 'dateTimeValue'
  | 'elementReference';

export type FieldDataType =
  | 'String'
  | 'Number'
  | 'Boolean'
  | 'Date'
  | 'DateTime'
  | 'Picklist'
  | 'Currency';

// ============================================================================
// Formula Processing Rules
// ============================================================================

export interface FormulaProcessingRules {
  /** Maximum formula length before switching to filters */
  maxFormulaLength: number;

  /** HTML entities that must be decoded */
  htmlEntities: {
    [entity: string]: string;
  };

  /** Field reference conversion rules */
  fieldReferenceConversion: {
    /** Workflow syntax → Flow syntax */
    workflowToFlow: (fieldRef: string) => string;
    /** NEVER use ID-based references */
    forbiddenPatterns: string[];
  };

  /** Boolean conversion rules */
  booleanConversion: {
    TRUE: 'true';
    FALSE: 'false';
    PRIORVALUE: (field: string) => string;
  };
}

export const FORMULA_RULES: FormulaProcessingRules = {
  maxFormulaLength: 3500,

  htmlEntities: {
    '&quot;': '"',
    '&#39;': "'",
    '&lt;': '<',
    '&gt;': '>',
    '&amp;': '&',
    '<br>': '',
    '<br/>': ''
  },

  fieldReferenceConversion: {
    workflowToFlow: (fieldRef: string) => `{!$Record.${fieldRef}}`,
    forbiddenPatterns: ['{!ID:', 'ID:']
  },

  booleanConversion: {
    TRUE: 'true',
    FALSE: 'false',
    PRIORVALUE: (field: string) => `{!$Record__Prior.${field}}`
  }
};

// ============================================================================
// FieldUpdate_Consolidated Rules (CRITICAL)
// ============================================================================

export interface FieldUpdateConsolidatedRules {
  /** How to handle consolidated field updates */
  structure: {
    description: string;
    mapping: string;
    preserveMetadata: string[];
  };

  /** Execution ordering rules */
  ordering: {
    [splitReason: string]: {
      mustExecuteBefore?: string;
      priority: number;
      description: string;
    };
  };

  /** How to merge multiple updates to same field */
  conflictResolution: 'last-writer-wins';
}

export const FIELD_UPDATE_CONSOLIDATED_RULES: FieldUpdateConsolidatedRules = {
  structure: {
    description: 'FieldUpdate_Consolidated combines multiple field updates into a single RecordUpdate element',
    mapping: 'One RecordUpdate node with multiple inputAssignments',
    preserveMetadata: ['splitReason', 'consolidatedFrom']
  },

  ordering: {
    'RecordTypeId_First': {
      mustExecuteBefore: 'After_RecordType',
      priority: 1,
      description: 'RecordTypeId changes must execute before fields dependent on record type'
    },
    'Owner_First': {
      mustExecuteBefore: 'After_Owner',
      priority: 2,
      description: 'OwnerId changes must execute before ownership-dependent fields'
    },
    'After_RecordType': {
      priority: 10,
      description: 'Field updates that depend on record type'
    },
    'After_Owner': {
      priority: 11,
      description: 'Field updates that depend on owner'
    },
    'No_Conflicts': {
      priority: 100,
      description: 'Field updates with no dependencies'
    }
  },

  conflictResolution: 'last-writer-wins'
};

// ============================================================================
// Action Type Mappings
// ============================================================================

export interface ActionTypeMapping {
  /** Workflow action type */
  workflowType: WorkflowActionType;

  /** Flow node type */
  flowNodeType: FlowNodeType;

  /** When this action can execute */
  allowedTiming: TriggerType[];

  /** Special handling rules */
  specialRules?: {
    consolidation?: boolean;
    requiresObject?: boolean;
    requiresInputReference?: boolean;
  };

  /** Required fields for this action type */
  requiredFields?: string[];
}

export const ACTION_TYPE_MAPPINGS: ActionTypeMapping[] = [
  {
    workflowType: 'FieldUpdate',
    flowNodeType: 'RecordUpdate',
    allowedTiming: ['RecordBeforeSave', 'RecordAfterSave'],
    specialRules: {
      consolidation: true,
      requiresInputReference: true
    }
  },
  {
    workflowType: 'FieldUpdate_Consolidated',
    flowNodeType: 'RecordUpdate',
    allowedTiming: ['RecordBeforeSave', 'RecordAfterSave'],
    specialRules: {
      consolidation: false, // Already consolidated
      requiresInputReference: true
    }
  },
  {
    workflowType: 'Task',
    flowNodeType: 'RecordCreate',
    allowedTiming: ['RecordAfterSave'],
    specialRules: {
      requiresObject: true
    },
    requiredFields: ['Subject', 'Status', 'Priority', 'OwnerId', 'ActivityDate']
  },
  {
    workflowType: 'Alert',
    flowNodeType: 'ActionCall',
    allowedTiming: ['RecordAfterSave'],
    specialRules: {}
  },
  {
    workflowType: 'OutboundMessage',
    flowNodeType: 'ActionCall',
    allowedTiming: ['RecordAfterSave'],
    specialRules: {}
  }
];

// ============================================================================
// Reference Resolution Rules
// ============================================================================

export interface ReferenceResolutionRules {
  /** How to resolve field references based on context */
  sameObject: string;
  relatedObject: (relationshipName: string) => string;

  /** Known cross-object patterns */
  crossObjectExamples: {
    [pattern: string]: string;
  };
}

export const REFERENCE_RESOLUTION: ReferenceResolutionRules = {
  sameObject: '$Record',
  relatedObject: (relationshipName: string) => `$Record.${relationshipName}Id`,

  crossObjectExamples: {
    'EmailMessage_updates_Case': '$Record.CaseId',
    'EmailMessage_updates_Case_fields': '$Record.CaseId',
    'Opportunity_updates_Account': '$Record.AccountId',
    'Lead_updates_Lead': '$Record'
  }
};

// ============================================================================
// Time-Based Action Rules
// ============================================================================

export interface TimeBasedActionRules {
  /** Helper fields needed for time-based workflows */
  helperFields: {
    cleanupDate: string;
    cleanupRequired: string;
  };

  /** Time unit conversions to days */
  timeConversion: {
    Minutes: (value: number) => number;
    Hours: (value: number) => number;
    Days: (value: number) => number;
  };

  /** How to generate scheduled paths */
  scheduledPathGeneration: {
    offsetUnits: ('Minutes' | 'Hours' | 'Days')[];
    timeSource: 'RecordTriggerEvent';
  };
}

export const TIME_BASED_RULES: TimeBasedActionRules = {
  helperFields: {
    cleanupDate: 'Cleanup_Date__c',
    cleanupRequired: 'Cleanup_Required__c'
  },

  timeConversion: {
    Minutes: (value: number) => value / 1440,
    Hours: (value: number) => value / 24,
    Days: (value: number) => value
  },

  scheduledPathGeneration: {
    offsetUnits: ['Minutes', 'Hours', 'Days'],
    timeSource: 'RecordTriggerEvent'
  }
};

// ============================================================================
// Trigger Timing Selection Rules
// ============================================================================

export interface TriggerTimingRules {
  /** Determine if before-save or after-save based on actions */
  determineOptimization: (actions: WorkflowActionType[]) => FlowOptimization;

  /** Map optimization to trigger timing */
  optimizationToTiming: {
    [key in FlowOptimization]: TriggerType;
  };

  /** Actions that force after-save */
  forceAfterSave: WorkflowActionType[];
}

export const TRIGGER_TIMING_RULES: TriggerTimingRules = {
  determineOptimization: (actions: WorkflowActionType[]) => {
    const hasAfterSaveAction = actions.some(a =>
      a === 'Task' || a === 'Alert' || a === 'OutboundMessage'
    );
    return hasAfterSaveAction ? 'ACTIONS_AND_RELATED_RECORDS' : 'FAST_FIELD_UPDATES';
  },

  optimizationToTiming: {
    'FAST_FIELD_UPDATES': 'RecordBeforeSave',
    'ACTIONS_AND_RELATED_RECORDS': 'RecordAfterSave'
  },

  forceAfterSave: ['Task', 'Alert', 'OutboundMessage']
};

// ============================================================================
// XML Element Ordering Rules
// ============================================================================

export interface ElementOrderingRules {
  /** Flow root element children order */
  flowChildren: string[];

  /** Assignment element children order */
  assignmentChildren: string[];

  /** RecordUpdate element children order */
  recordUpdateChildren: string[];

  /** RecordCreate element children order */
  recordCreateChildren: string[];

  /** ActionCall element children order */
  actionCallChildren: string[];

  /** Start element children order (STRICT) */
  startChildren: string[];
}

export const XML_ELEMENT_ORDERING: ElementOrderingRules = {
  flowChildren: [
    'apiVersion',
    'description',
    'label',
    'processType',
    'formulas',      // optional
    'variables',     // optional
    'assignments',   // action elements (any order among themselves)
    'recordUpdates',
    'recordCreates',
    'actionCalls',
    'decisions',
    'start',         // MUST come after all referenced elements
    'status'
  ],

  assignmentChildren: [
    'name',
    'label',
    'locationX',
    'locationY',
    'assignmentItems', // multiple
    'connector'        // optional
  ],

  recordUpdateChildren: [
    'name',
    'label',
    'inputAssignments', // multiple
    'locationX',
    'locationY',
    'inputReference',
    'connector'         // optional
  ],

  recordCreateChildren: [
    'name',
    'label',
    'locationX',
    'locationY',
    'inputAssignments', // multiple
    'object',
    'storeOutputAutomatically',
    'connector'         // optional
  ],

  actionCallChildren: [
    'name',
    'label',
    'locationX',
    'locationY',
    'actionName',
    'actionType',
    'flowTransactionModel',
    'inputParameters',  // optional, multiple
    'connector'         // optional
  ],

  startChildren: [
    'locationX',                              // REQUIRED first
    'locationY',                              // REQUIRED second
    'connector',                              // optional (only if immediate element exists)
    'doesRequireRecordChangedToMeetCriteria', // optional
    'filterFormula',                          // OR filters (choose one)
    'filterLogic',
    'filters',
    'object',
    'recordTriggerType',
    'triggerType',
    'scheduledPaths'                          // optional, multiple
  ]
};

// ============================================================================
// Workflow Trigger Type Mapping
// ============================================================================

export const WORKFLOW_TRIGGER_MAPPING: {
  [key in WorkflowTriggerType]: RecordTriggerType;
} = {
  'onCreateOnly': 'Create',
  'onAllChanges': 'CreateAndUpdate',
  'onCreateOrTriggeringUpdate': 'CreateAndUpdate'
};

// ============================================================================
// Task Field Mappings (Special Case)
// ============================================================================

export interface TaskFieldMapping {
  field: string;
  required: boolean;
  defaultValue?: string;
  valueSource: 'literal' | 'workflow' | 'record' | 'formula';
  formulaIfMissing?: string;
}

export const TASK_FIELD_MAPPINGS: TaskFieldMapping[] = [
  {
    field: 'Subject',
    required: true,
    valueSource: 'workflow' // From workflow task action
  },
  {
    field: 'Status',
    required: true,
    valueSource: 'workflow',
    defaultValue: 'Not Started'
  },
  {
    field: 'Priority',
    required: true,
    valueSource: 'workflow',
    defaultValue: 'Normal'
  },
  {
    field: 'OwnerId',
    required: true,
    valueSource: 'record',
    formulaIfMissing: '$Record.OwnerId'
  },
  {
    field: 'ActivityDate',
    required: true,
    valueSource: 'formula',
    formulaIfMissing: 'TODAY()'
  },
  {
    field: 'WhoId', // For Lead/Contact
    required: false,
    valueSource: 'record',
    formulaIfMissing: '$Record.Id'
  },
  {
    field: 'WhatId', // For other objects
    required: false,
    valueSource: 'record',
    formulaIfMissing: '$Record.Id'
  },
  {
    field: 'Description',
    required: false,
    valueSource: 'workflow'
  }
];

// ============================================================================
// Email Alert Action Name Format
// ============================================================================

export interface EmailAlertRules {
  /** Format: ObjectApiName.AlertDeveloperName */
  actionNameFormat: (objectApiName: string, alertDeveloperName: string) => string;

  /** Action type is always 'emailAlert' */
  actionType: 'emailAlert';

  /** Transaction model */
  flowTransactionModel: 'CurrentTransaction';

  /** Required input parameters */
  inputParameters: {
    name: 'recordId';
    value: '$Record.Id';
  }[];
}

export const EMAIL_ALERT_RULES: EmailAlertRules = {
  actionNameFormat: (objectApiName, alertDeveloperName) =>
    `${objectApiName}.${alertDeveloperName}`,
  actionType: 'emailAlert',
  flowTransactionModel: 'CurrentTransaction',
  inputParameters: [
    {
      name: 'recordId',
      value: '$Record.Id'
    }
  ]
};

// ============================================================================
// Description Format Rules
// ============================================================================

export interface DescriptionFormatRules {
  /** Maximum total length */
  maxLength: number;

  /** Must use CDATA wrapper */
  useCDATA: true;

  /** Line format */
  lines: {
    line1: (workflowName: string) => string;
    line2?: (description: string) => string;
    line3: (formula: string) => string;
  };
}

export const DESCRIPTION_FORMAT: DescriptionFormatRules = {
  maxLength: 255,
  useCDATA: true,
  lines: {
    line1: (workflowName) => `Migrated from the ${workflowName} workflow rule.`,
    line2: (description) => description,
    line3: (formula) => formula
  }
};

// ============================================================================
// Complete Mapping Contract
// ============================================================================

export interface WorkflowToFlowMappingContract {
  version: string;
  formulaRules: FormulaProcessingRules;
  fieldUpdateConsolidated: FieldUpdateConsolidatedRules;
  actionTypeMappings: ActionTypeMapping[];
  referenceResolution: ReferenceResolutionRules;
  timeBasedRules: TimeBasedActionRules;
  triggerTimingRules: TriggerTimingRules;
  xmlElementOrdering: ElementOrderingRules;
  workflowTriggerMapping: typeof WORKFLOW_TRIGGER_MAPPING;
  taskFieldMappings: TaskFieldMapping[];
  emailAlertRules: EmailAlertRules;
  descriptionFormat: DescriptionFormatRules;
}

export const MAPPING_CONTRACT: WorkflowToFlowMappingContract = {
  version: '1.0.0',
  formulaRules: FORMULA_RULES,
  fieldUpdateConsolidated: FIELD_UPDATE_CONSOLIDATED_RULES,
  actionTypeMappings: ACTION_TYPE_MAPPINGS,
  referenceResolution: REFERENCE_RESOLUTION,
  timeBasedRules: TIME_BASED_RULES,
  triggerTimingRules: TRIGGER_TIMING_RULES,
  xmlElementOrdering: XML_ELEMENT_ORDERING,
  workflowTriggerMapping: WORKFLOW_TRIGGER_MAPPING,
  taskFieldMappings: TASK_FIELD_MAPPINGS,
  emailAlertRules: EMAIL_ALERT_RULES,
  descriptionFormat: DESCRIPTION_FORMAT
};
