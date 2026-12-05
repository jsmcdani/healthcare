/**
 * ArangoDB Schema for IR Plan Storage
 *
 * This collection stores Intermediate Representation (IR) plans for workflow transformations,
 * enabling analysis, comparison, and debugging of the transformation pipeline.
 */

export const IR_PLAN_COLLECTION = 'ir_plans';

/**
 * Document Schema for IR Plans
 */
export const IR_PLAN_SCHEMA = {
  // ============================================================================
  // Primary Keys
  // ============================================================================

  /** ArangoDB document key: workflow_{workflowId}_{timestamp} */
  _key: 'string',

  /** Organization ID (for multi-tenant partitioning) */
  orgId: 'string',

  /** Workflow Rule ID from Salesforce */
  workflowRuleId: 'string',

  /** Workflow Rule Name */
  workflowRuleName: 'string',

  /** Original workflow JSON input (Stage 0 - complete input data) */
  workflowJson: 'object',

  // ============================================================================
  // Core IR Plan Data
  // ============================================================================

  /** The complete IR Plan (from LLM with structured outputs) */
  irPlan: {
    /** Flow plan structure */
    plan: {
      name: 'string',
      label: 'string',
      apiVersion: 'string',
      processType: 'string',
      optimization: 'string',
      recordTrigger: 'object',
      variables: 'array',
      nodes: 'array',
      connectors: 'array',
      scheduledPaths: 'array'
    },

    /** Decision log (transformation reasoning) */
    decisionLog: 'array',

    /** Validation checklist */
    checklist: 'object'
  },

  // ============================================================================
  // Generated XML
  // ============================================================================

  /** Generated Flow XML from IR Plan */
  flowXml: 'string',

  /** Flow API Name */
  flowApiName: 'string',

  // ============================================================================
  // Transformation Metadata
  // ============================================================================

  /** Transformation method used */
  transformationMethod: 'string', // '3-stage-structured-outputs' | 'bypass-legacy'

  /** Validation result from FlowPlanValidator */
  validationResult: {
    valid: 'boolean',
    violations: 'array',
    patches: 'array',
    requiresLLMCorrection: 'boolean'
  },

  /** LLM metadata */
  llmMetadata: {
    model: 'string',
    temperature: 'number',
    maxTokens: 'number',
    tokensUsed: 'number',
    responseTime: 'number', // milliseconds
    cacheHit: 'boolean'     // grammar compilation cache
  },

  // ============================================================================
  // Comparison Data (A/B Testing)
  // ============================================================================

  /** Bypass transformation result (for comparison) */
  bypassResult: {
    flowXml: 'string',
    method: 'string',
    tokensUsed: 'number',
    responseTime: 'number'
  },

  /** Differences between IR Plan XML and Bypass XML */
  comparisonAnalysis: {
    xmlLengthDiff: 'number',
    elementCountDiff: 'object',
    deploymentTestPassed: 'boolean',
    preferredMethod: 'string' // 'ir-plan' | 'bypass' | 'equivalent'
  },

  // ============================================================================
  // Workflow Metadata (for queries)
  // ============================================================================

  /** Workflow object type */
  objectApiName: 'string',

  /** Workflow trigger type */
  triggerType: 'string',

  /** Action types in workflow */
  actionTypes: 'array', // ['FieldUpdate', 'Task', 'Alert', etc.]

  /** Action count */
  actionCount: 'number',

  /** Has time-based actions */
  hasTimeTriggers: 'boolean',

  /** Has FieldUpdate_Consolidated */
  hasConsolidatedUpdates: 'boolean',

  // ============================================================================
  // Status Tracking
  // ============================================================================

  /** Deployment status */
  deploymentStatus: {
    attempted: 'boolean',
    successful: 'boolean',
    errorMessage: 'string',
    deploymentId: 'string',
    deployedAt: 'string' // ISO timestamp
  },

  /** Testing status */
  testingStatus: {
    tested: 'boolean',
    testsPassed: 'boolean',
    testResults: 'object'
  },

  // ============================================================================
  // Timestamps
  // ============================================================================

  /** When this transformation was created */
  createdAt: 'string', // ISO timestamp

  /** When this document was last updated */
  updatedAt: 'string', // ISO timestamp

  /** Transformation pipeline version */
  pipelineVersion: 'string' // '1.0.0'
};

/**
 * Collection Indexes for Performance
 */
export const IR_PLAN_INDEXES = [
  {
    type: 'persistent',
    fields: ['orgId', 'workflowRuleId'],
    unique: false,
    name: 'idx_org_workflow'
  },
  {
    type: 'persistent',
    fields: ['orgId', 'objectApiName'],
    unique: false,
    name: 'idx_org_object'
  },
  {
    type: 'persistent',
    fields: ['transformationMethod'],
    unique: false,
    name: 'idx_transformation_method'
  },
  {
    type: 'persistent',
    fields: ['deploymentStatus.successful'],
    unique: false,
    name: 'idx_deployment_success'
  },
  {
    type: 'persistent',
    fields: ['createdAt'],
    unique: false,
    name: 'idx_created_at'
  },
  {
    type: 'persistent',
    fields: ['hasConsolidatedUpdates'],
    unique: false,
    name: 'idx_consolidated_updates'
  }
];

/**
 * Helper function to generate document key
 */
export function generateIRPlanKey(workflowId, timestamp = Date.now()) {
  return `workflow_${workflowId}_${timestamp}`;
}

/**
 * Helper function to create IR Plan document
 */
export function createIRPlanDocument(data) {
  const timestamp = new Date().toISOString();

  return {
    _key: generateIRPlanKey(data.workflowRuleId, Date.now()),
    orgId: data.orgId,
    workflowRuleId: data.workflowRuleId,
    workflowRuleName: data.workflowRuleName,

    // Stage 0: Original workflow input (complete JSON)
    workflowJson: data.workflowJson,

    // Core IR Plan
    irPlan: data.irPlan,
    flowXml: data.flowXml,
    flowApiName: data.flowApiName,

    // Transformation metadata
    transformationMethod: data.transformationMethod || '3-stage-structured-outputs',
    validationResult: data.validationResult || { valid: true, violations: [] },
    llmMetadata: data.llmMetadata || {},

    // Comparison data (optional)
    bypassResult: data.bypassResult || null,
    comparisonAnalysis: data.comparisonAnalysis || null,

    // Workflow metadata
    objectApiName: data.objectApiName,
    triggerType: data.triggerType,
    actionTypes: data.actionTypes || [],
    actionCount: data.actionCount || 0,
    hasTimeTriggers: data.hasTimeTriggers || false,
    hasConsolidatedUpdates: data.hasConsolidatedUpdates || false,

    // Status tracking
    deploymentStatus: data.deploymentStatus || {
      attempted: false,
      successful: false,
      errorMessage: null,
      deploymentId: null,
      deployedAt: null
    },
    testingStatus: data.testingStatus || {
      tested: false,
      testsPassed: false,
      testResults: null
    },

    // Timestamps
    createdAt: timestamp,
    updatedAt: timestamp,
    pipelineVersion: '1.0.0'
  };
}

/**
 * Query helpers for common operations
 */
export const IR_PLAN_QUERIES = {
  /**
   * Get all IR plans for an org
   */
  getByOrg: (orgId) => `
    FOR doc IN org_${orgId}_${IR_PLAN_COLLECTION}
      FILTER doc.orgId == @orgId
      SORT doc.createdAt DESC
  `,

  /**
   * Get IR plan for specific workflow
   */
  getByWorkflow: (orgId, workflowId) => `
    FOR doc IN org_${orgId}_${IR_PLAN_COLLECTION}
      FILTER doc.orgId == @orgId
      FILTER doc.workflowRuleId == @workflowId
      SORT doc.createdAt DESC
      LIMIT 1
      RETURN doc
  `,

  /**
   * Get all IR plans by object type
   */
  getByObject: (orgId, objectApiName) => `
    FOR doc IN org_${orgId}_${IR_PLAN_COLLECTION}
      FILTER doc.orgId == @orgId
      FILTER doc.objectApiName == @objectApiName
      SORT doc.createdAt DESC
      RETURN doc
  `,

  /**
   * Get IR plans with failed deployments
   */
  getFailedDeployments: (orgId) => `
    FOR doc IN org_${orgId}_${IR_PLAN_COLLECTION}
      FILTER doc.orgId == @orgId
      FILTER doc.deploymentStatus.attempted == true
      FILTER doc.deploymentStatus.successful == false
      SORT doc.createdAt DESC
      RETURN doc
  `,

  /**
   * Get IR plans with successful deployments
   */
  getSuccessfulDeployments: (orgId) => `
    FOR doc IN org_${orgId}_${IR_PLAN_COLLECTION}
      FILTER doc.orgId == @orgId
      FILTER doc.deploymentStatus.successful == true
      SORT doc.createdAt DESC
      RETURN doc
  `,

  /**
   * Get comparison data (both methods tested)
   */
  getComparisons: (orgId) => `
    FOR doc IN org_${orgId}_${IR_PLAN_COLLECTION}
      FILTER doc.orgId == @orgId
      FILTER doc.bypassResult != null
      SORT doc.createdAt DESC
      RETURN doc
  `,

  /**
   * Get statistics by transformation method
   */
  getMethodStats: (orgId) => `
    FOR doc IN org_${orgId}_${IR_PLAN_COLLECTION}
      FILTER doc.orgId == @orgId
      COLLECT method = doc.transformationMethod
      AGGREGATE count = LENGTH(1),
                successCount = SUM(doc.deploymentStatus.successful ? 1 : 0),
                avgTokens = AVG(doc.llmMetadata.tokensUsed),
                avgResponseTime = AVG(doc.llmMetadata.responseTime)
      RETURN {
        method,
        count,
        successRate: successCount / count,
        avgTokens,
        avgResponseTime
      }
  `,

  /**
   * Get workflows with FieldUpdate_Consolidated
   */
  getConsolidatedWorkflows: (orgId) => `
    FOR doc IN org_${orgId}_${IR_PLAN_COLLECTION}
      FILTER doc.orgId == @orgId
      FILTER doc.hasConsolidatedUpdates == true
      SORT doc.createdAt DESC
      RETURN doc
  `
};
