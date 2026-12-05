/**
 * Metadata View Definitions
 *
 * Views are logical filters over the unified metadata graph.
 * Each view defines which node types, edge types, and filters are allowed.
 *
 * Architecture: DATA Architecture - NEW.md
 * Used by: IntentProcessorService recipes
 */

/**
 * View: Field Impact Analysis
 *
 * Analyzes what metadata references a field (Apex, Flows, Triggers, Workflows).
 * Used for impact analysis when changing or deleting fields.
 */
export const field_impact_view = {
  name: 'field_impact_view',
  description: 'Analyzes impact of field changes on metadata (Apex, Flows, Triggers, Workflows)',

  // Allowed node types in this view
  nodeTypes: ['Field', 'ApexClass', 'Flow', 'Trigger', 'WorkflowRule'],

  // Allowed edge types in this view
  edgeTypes: [
    'REFERENCE',           // Apex references field
    'FLOW_USES',          // Flow uses field
    'WORKFLOW_ACTIONS'    // Workflow field update
  ],

  // Default traversal settings
  maxDepth: 4,
  defaultDirection: 'bidirectional',

  // Default filters
  defaultFilters: {
    excludeInactive: true,    // Exclude inactive flows/triggers/workflows
    excludeManaged: false,    // Include managed package metadata
    minConfidence: 0.5        // Minimum edge confidence score
  },

  // ArangoDB graph name (created by setup script)
  graphName: 'field_impact_graph'
};

/**
 * View: Permissions Exposure
 *
 * Identifies which PermissionSets and Profiles grant access to fields/objects.
 * Used for security audits and compliance.
 */
export const permissions_view = {
  name: 'permissions_view',
  description: 'Analyzes permission exposure for fields and objects',

  nodeTypes: ['PermissionSet', 'Profile', 'Field', 'Object'],

  edgeTypes: [
    'PERMISSION_GRANTS'    // PermissionSet grants access to Field/Object
  ],

  maxDepth: 2,
  defaultDirection: 'inbound',  // Who can access this field?

  defaultFilters: {
    excludeInactive: true,       // Exclude inactive permission sets
    excludeAPIReadonly: true,    // Exclude system/API-readonly fields
    excludeManaged: false
  },

  graphName: 'permissions_graph'
};

/**
 * View: Compliance Risk
 *
 * Identifies PII and sensitive data fields.
 * Used for GDPR, HIPAA, SOC2 compliance analysis.
 */
export const compliance_view = {
  name: 'compliance_view',
  description: 'Identifies PII and sensitive data fields',

  nodeTypes: ['Field', 'Object'],

  edgeTypes: [
    'FIELD_DEPENDS_ON'     // Field dependencies (formulas, etc.)
  ],

  maxDepth: 1,
  defaultDirection: 'outbound',

  defaultFilters: {
    hasPII: true,                // Only fields with PII markers
    hasSensitivePattern: true,   // Fields matching sensitive patterns (SSN, credit card, etc.)
    excludeManaged: true         // Only custom fields (managed packages already compliant)
  },

  // Additional compliance-specific settings
  sensitivePatterns: [
    'ssn', 'social_security', 'tax_id',
    'credit_card', 'cvv', 'card_number',
    'passport', 'drivers_license',
    'medical_record', 'patient_id',
    'salary', 'compensation', 'bank_account'
  ],

  graphName: 'compliance_graph'
};

/**
 * View: Automation Overview
 *
 * Shows all automation for an object (Flows, Triggers, Workflows, Apex).
 * Used for understanding automation complexity and dependencies.
 */
export const automation_view = {
  name: 'automation_view',
  description: 'Shows all automation for an object (Flows, Triggers, Workflows, Apex)',

  nodeTypes: ['Flow', 'Trigger', 'WorkflowRule', 'ApexClass', 'Object', 'Field'],

  edgeTypes: [
    'FLOW_USES',
    'REFERENCE',
    'WORKFLOW_ACTIONS'
  ],

  maxDepth: 3,
  defaultDirection: 'bidirectional',

  defaultFilters: {
    activeOnly: true,      // Only active automations
    excludeManaged: false
  },

  graphName: 'automation_graph'
};

/**
 * MetadataViews Registry
 *
 * Central registry of all available views.
 * Used by IntentProcessorService to resolve view names.
 */
export const MetadataViews = {
  field_impact_view,
  permissions_view,
  compliance_view,
  automation_view
};

/**
 * Get view by name
 *
 * @param {string} viewName - View name (e.g., 'field_impact_view')
 * @returns {Object|null} View definition or null if not found
 */
export function getView(viewName) {
  return MetadataViews[viewName] || null;
}

/**
 * List all available views
 *
 * @returns {Array} Array of view definitions
 */
export function listViews() {
  return Object.values(MetadataViews);
}

/**
 * Validate if a node type is allowed in a view
 *
 * @param {string} viewName - View name
 * @param {string} nodeType - Node type to check
 * @returns {boolean} True if allowed
 */
export function isNodeTypeAllowed(viewName, nodeType) {
  const view = getView(viewName);
  if (!view) return false;
  return view.nodeTypes.includes(nodeType);
}

/**
 * Validate if an edge type is allowed in a view
 *
 * @param {string} viewName - View name
 * @param {string} edgeType - Edge type to check
 * @returns {boolean} True if allowed
 */
export function isEdgeTypeAllowed(viewName, edgeType) {
  const view = getView(viewName);
  if (!view) return false;
  return view.edgeTypes.includes(edgeType);
}

/**
 * Get default filters for a view
 *
 * @param {string} viewName - View name
 * @returns {Object} Default filters
 */
export function getDefaultFilters(viewName) {
  const view = getView(viewName);
  return view?.defaultFilters || {};
}

/**
 * Merge user filters with default filters
 *
 * @param {string} viewName - View name
 * @param {Object} userFilters - User-provided filters
 * @returns {Object} Merged filters (user overrides defaults)
 */
export function mergeFilters(viewName, userFilters = {}) {
  const defaultFilters = getDefaultFilters(viewName);
  return {
    ...defaultFilters,
    ...userFilters
  };
}
