/**
 * FlowCollector - Collects Flow metadata via Metadata API
 * Extracts categorized field references for typed graph edges
 *
 * RECURSIVELY TRAVERSES entire flow object to find ALL field references
 */
import { MetadataAPICollector } from '../base/MetadataAPICollector.js';

export class FlowCollector extends MetadataAPICollector {
  get name() { return 'FlowCollector'; }
  get metadataType() { return 'Flow'; }
  get collectionName() { return 'flows'; }

  async transform(items) {
    return items.map(flow => {
      const { triggerObject, readsFields, writesFields } = this.extractFieldRefs(flow);
      return {
        fullName: flow.fullName,
        name: flow.fullName,
        label: flow.label,
        description: flow.description,
        processType: flow.processType,
        triggerType: flow.triggerType,
        status: flow.status,
        start: flow.start,
        variables: flow.variables,
        formulas: flow.formulas,
        recordLookups: flow.recordLookups,
        recordCreates: flow.recordCreates,
        recordUpdates: flow.recordUpdates,
        recordDeletes: flow.recordDeletes,
        assignments: flow.assignments,
        decisions: flow.decisions,
        loops: flow.loops,
        screens: flow.screens,
        subflows: flow.subflows,
        actionCalls: flow.actionCalls,
        triggerObject,
        readsFields,
        writesFields,
        fieldReferences: [...new Set([...readsFields, ...writesFields])]
      };
    });
  }

  /**
   * Extract ALL field references by recursively traversing the entire flow object
   */
  extractFieldRefs(flow) {
    const reads = new Set();
    const writes = new Set();
    const triggerObject = flow.start?.object;

    // Keys that indicate a WRITE operation
    const writeKeys = new Set(['inputAssignments', 'assignmentItems']);

    // Keys that indicate a field reference
    const fieldKeys = new Set(['field', 'fieldApiName', 'queriedFields', 'sortField']);

    // Keys whose string values may contain $Record.Field references
    const expressionKeys = new Set(['expression', 'formula', 'value', 'defaultValue', 'leftValueReference', 'rightValue']);

    /**
     * Recursively traverse the object and extract field references
     */
    const traverse = (node, context = {}) => {
      if (node === null || node === undefined) return;

      // Handle arrays
      if (Array.isArray(node)) {
        node.forEach(item => traverse(item, context));
        return;
      }

      // Handle objects
      if (typeof node === 'object') {
        // Update context if we find an object reference
        const newContext = { ...context };
        if (node.object) {
          newContext.currentObject = node.object;
        }

        // Check if we're in a write context
        const isWriteContext = context.isWrite || false;

        for (const [key, value] of Object.entries(node)) {
          // Track if we're entering a write context
          const enteringWriteContext = writeKeys.has(key);

          // Handle field keys directly
          if (fieldKeys.has(key)) {
            if (typeof value === 'string') {
              this.addFieldRef(value, newContext.currentObject || triggerObject,
                isWriteContext || enteringWriteContext ? writes : reads);
            } else if (Array.isArray(value)) {
              value.forEach(f => {
                if (typeof f === 'string') {
                  this.addFieldRef(f, newContext.currentObject || triggerObject,
                    isWriteContext || enteringWriteContext ? writes : reads);
                }
              });
            }
          }

          // Handle expression keys - extract $Record.Field patterns
          if (expressionKeys.has(key) && typeof value === 'string') {
            this.extractRecordRefs(value, triggerObject, reads);
          }

          // Handle filters specially (always reads)
          if (key === 'filters' && Array.isArray(value)) {
            value.forEach(filter => {
              if (filter.field) {
                this.addFieldRef(filter.field, newContext.currentObject || triggerObject, reads);
              }
            });
          }

          // Recurse into nested structures
          traverse(value, {
            ...newContext,
            isWrite: isWriteContext || enteringWriteContext
          });
        }
        return;
      }

      // Handle strings - look for $Record.Field patterns
      if (typeof node === 'string') {
        this.extractRecordRefs(node, triggerObject, reads);
      }
    };

    // ENTRY CRITERIA - explicitly handle start element filters first
    // These are the trigger conditions that determine when the flow runs
    if (flow.start?.filters) {
      const filters = Array.isArray(flow.start.filters) ? flow.start.filters : [flow.start.filters];
      for (const filter of filters) {
        if (filter.field) {
          this.addFieldRef(filter.field, triggerObject, reads);
        }
      }
    }

    // Start traversal from root for everything else
    traverse(flow);

    // Always include trigger object Id
    if (triggerObject) {
      reads.add(`${triggerObject}.Id`);
    }

    return {
      triggerObject,
      readsFields: [...reads],
      writesFields: [...writes]
    };
  }

  /**
   * Add a field reference with proper Object.Field format
   */
  addFieldRef(field, defaultObject, targetSet) {
    if (!field || typeof field !== 'string') return;

    // Skip system/meta fields
    if (field.startsWith('$')) return;

    const fullRef = field.includes('.') ? field : `${defaultObject}.${field}`;
    targetSet.add(fullRef);
  }

  /**
   * Extract $Record.FieldName patterns from a string
   */
  extractRecordRefs(str, triggerObject, targetSet) {
    if (!str || typeof str !== 'string') return;

    const pattern = /\$Record\.([A-Za-z_][A-Za-z0-9_]*(?:__c|__r)?)/g;
    let match;
    while ((match = pattern.exec(str)) !== null) {
      if (triggerObject) {
        targetSet.add(`${triggerObject}.${match[1]}`);
      }
    }
  }
}
