/**
 * SyntheticDataGenerator - Generate test records that trigger specific flow paths
 *
 * Uses field metadata from ArangoDB to generate realistic test data
 * that satisfies the conditions required for each execution path.
 */

export class SyntheticDataGenerator {
  /**
   * Generate a test record that will trigger a specific path
   * @param {Object} path - Path object with conditions
   * @param {Map|Object} fieldMetadata - Field metadata keyed by field API name
   * @param {string} triggerObject - The object type (e.g., 'Lead')
   * @returns {Object} Test case with input record
   */
  static generateTestCase(path, fieldMetadata, triggerObject) {
    const record = {};
    const fieldsMeta = fieldMetadata instanceof Map ? fieldMetadata : new Map(Object.entries(fieldMetadata || {}));
    const conditionExplanations = [];

    // Process each condition in the path
    for (const evalCondition of (path.conditions || [])) {
      const conditions = evalCondition.conditions || [evalCondition];

      for (const cond of conditions) {
        const fieldRef = this.parseFieldReference(cond.leftValueReference || cond.leftValue || cond.field);
        if (!fieldRef) continue;

        const fieldName = fieldRef.replace('$Record.', '').replace(`${triggerObject}.`, '');
        const meta = fieldsMeta.get(fieldName) || fieldsMeta.get(`${triggerObject}.${fieldName}`) || {};

        const mustBe = evalCondition.mustBe !== false; // Default to true
        const value = mustBe
          ? this.generateSatisfyingValue(cond, meta)
          : this.generateViolatingValue(cond, meta);

        record[fieldName] = value;
        conditionExplanations.push({
          field: fieldName,
          operator: cond.operator,
          expectedValue: cond.rightValue?.stringValue || cond.rightValue?.numberValue || cond.rightValue || cond.value,
          generatedValue: value,
          mustBe,
          atNode: evalCondition.atNode
        });
      }
    }

    // Fill required fields not covered by conditions
    // Required fields have isNillable: false in Salesforce metadata
    for (const [fieldName, meta] of fieldsMeta.entries()) {
      const simpleFieldName = fieldName.includes('.') ? fieldName.split('.').pop() : fieldName;
      const isRequired = meta.required || (meta.isNillable === false && !['Id', 'IsDeleted', 'CreatedDate', 'LastModifiedDate', 'CreatedById', 'LastModifiedById', 'SystemModstamp'].includes(simpleFieldName));
      if (isRequired && record[simpleFieldName] === undefined) {
        record[simpleFieldName] = this.generateDefaultValue(meta);
      }
    }

    return {
      id: `tc_${path.id || 'unknown'}`,
      pathId: path.id,
      triggerObject,
      inputRecord: record,
      expectedPath: path.nodes || [],
      conditionExplanations,
      description: this.generateDescription(path, conditionExplanations)
    };
  }

  /**
   * Generate test cases for all paths
   */
  static generateAllTestCases(paths, fieldMetadata, triggerObject) {
    return paths.map(path => this.generateTestCase(path, fieldMetadata, triggerObject));
  }

  /**
   * Parse a field reference like '$Record.Status' or 'Lead.Status'
   */
  static parseFieldReference(ref) {
    if (!ref) return null;
    if (typeof ref !== 'string') return null;

    // Handle various formats
    if (ref.startsWith('$Record.')) return ref.substring(8);
    if (ref.includes('.')) return ref.split('.').pop();
    return ref;
  }

  /**
   * Generate a value that satisfies a condition
   */
  static generateSatisfyingValue(condition, fieldMeta) {
    const operator = condition.operator;
    const rightValue = this.extractRightValue(condition);

    switch (operator) {
      case 'EqualTo':
        return rightValue;

      case 'NotEqualTo':
        return this.pickDifferentValue(rightValue, fieldMeta);

      case 'GreaterThan':
        if (typeof rightValue === 'number') return rightValue + 1;
        return rightValue;

      case 'GreaterThanOrEqualTo':
        return rightValue;

      case 'LessThan':
        if (typeof rightValue === 'number') return rightValue - 1;
        return rightValue;

      case 'LessThanOrEqualTo':
        return rightValue;

      case 'IsNull':
        return null;

      case 'IsBlank':
        return '';

      case 'Contains':
        return `prefix_${rightValue}_suffix`;

      case 'StartsWith':
        return `${rightValue}_rest`;

      case 'EndsWith':
        return `start_${rightValue}`;

      case 'IsChanged':
        // For IsChanged, we need to return a different value than default
        return this.generateDefaultValue(fieldMeta, true);

      case 'WasSet':
        return this.generateDefaultValue(fieldMeta);

      default:
        return rightValue || this.generateDefaultValue(fieldMeta);
    }
  }

  /**
   * Generate a value that violates a condition
   */
  static generateViolatingValue(condition, fieldMeta) {
    const operator = condition.operator;
    const rightValue = this.extractRightValue(condition);

    switch (operator) {
      case 'EqualTo':
        return this.pickDifferentValue(rightValue, fieldMeta);

      case 'NotEqualTo':
        return rightValue;

      case 'GreaterThan':
        if (typeof rightValue === 'number') return rightValue - 1;
        return rightValue;

      case 'GreaterThanOrEqualTo':
        if (typeof rightValue === 'number') return rightValue - 1;
        return null;

      case 'LessThan':
        if (typeof rightValue === 'number') return rightValue + 1;
        return rightValue;

      case 'LessThanOrEqualTo':
        if (typeof rightValue === 'number') return rightValue + 1;
        return rightValue;

      case 'IsNull':
        return this.generateDefaultValue(fieldMeta) || 'not_null';

      case 'IsBlank':
        return 'not_blank';

      case 'Contains':
        return 'no_match_here';

      case 'StartsWith':
        return 'different_start';

      case 'EndsWith':
        return 'different_end';

      case 'IsChanged':
        // For IsChanged false, return same as would be default/unchanged
        return null;

      default:
        return this.pickDifferentValue(rightValue, fieldMeta);
    }
  }

  /**
   * Extract the right value from a condition
   */
  static extractRightValue(condition) {
    const rv = condition.rightValue;
    if (rv === null || rv === undefined) return condition.value;
    if (typeof rv === 'object') {
      return rv.stringValue ?? rv.numberValue ?? rv.booleanValue ?? rv.dateValue ?? rv.dateTimeValue ?? rv;
    }
    return rv;
  }

  /**
   * Normalize dataType to handle both lowercase DB values and PascalCase
   */
  static normalizeType(type) {
    if (!type) return 'Text';
    const lowerType = type.toLowerCase();
    const typeMap = {
      'string': 'Text',
      'textarea': 'TextArea',
      'longtextarea': 'LongTextArea',
      'boolean': 'Boolean',
      'checkbox': 'Boolean',
      'picklist': 'Picklist',
      'multipicklist': 'MultiselectPicklist',
      'double': 'Number',
      'integer': 'Integer',
      'currency': 'Currency',
      'percent': 'Percent',
      'date': 'Date',
      'datetime': 'DateTime',
      'time': 'DateTime',
      'email': 'Email',
      'phone': 'Phone',
      'url': 'Url',
      'reference': 'Lookup',
      'id': 'Reference',
      'address': 'Text',
      'location': 'Text',
      'encryptedstring': 'Text',
      'base64': 'Text',
      'combobox': 'Picklist',
      'long': 'Number'
    };
    return typeMap[lowerType] || type;
  }

  /**
   * Pick a different value than the excluded one
   */
  static pickDifferentValue(excludeValue, fieldMeta) {
    const type = this.normalizeType(fieldMeta?.dataType || fieldMeta?.type);
    const picklistValues = fieldMeta?.picklistValues || fieldMeta?.valueSet?.valueSetDefinition?.value || [];

    if (type === 'Picklist' && picklistValues.length > 0) {
      const values = picklistValues.map(v => v.fullName || v.value || v);
      const different = values.find(v => v !== excludeValue);
      return different || values[0];
    }

    if (type === 'Boolean' || typeof excludeValue === 'boolean') {
      return !excludeValue;
    }

    if (typeof excludeValue === 'number') {
      return excludeValue + 100;
    }

    if (typeof excludeValue === 'string') {
      return `not_${excludeValue}`;
    }

    return 'different_value';
  }

  /**
   * Generate a default value based on field metadata
   */
  static generateDefaultValue(fieldMeta, forceChange = false) {
    const type = this.normalizeType(fieldMeta?.dataType || fieldMeta?.type);
    const picklistValues = fieldMeta?.picklistValues || fieldMeta?.valueSet?.valueSetDefinition?.value || [];

    switch (type) {
      case 'Text':
      case 'TextArea':
      case 'LongTextArea':
      case 'String':
        return forceChange ? 'Changed Value' : 'Test Value';

      case 'Number':
      case 'Integer':
      case 'Double':
      case 'Currency':
      case 'Percent':
        return forceChange ? 999 : 100;

      case 'Boolean':
      case 'Checkbox':
        return forceChange ? true : false;

      case 'Date':
        return new Date().toISOString().split('T')[0];

      case 'DateTime':
        return new Date().toISOString();

      case 'Picklist':
        if (picklistValues.length > 0) {
          const idx = forceChange ? 1 : 0;
          const val = picklistValues[idx % picklistValues.length];
          return val.fullName || val.value || val;
        }
        return 'Default';

      case 'MultiselectPicklist':
        if (picklistValues.length > 0) {
          const val = picklistValues[0];
          return val.fullName || val.value || val;
        }
        return 'Default';

      case 'Email':
        return 'test@example.com';

      case 'Phone':
        return '555-1234';

      case 'Url':
        return 'https://example.com';

      case 'Lookup':
      case 'MasterDetail':
      case 'Reference':
        // Generate a fake ID format
        return '001000000000001';

      default:
        return forceChange ? 'Changed' : 'Default';
    }
  }

  /**
   * Generate a human-readable description for the test case
   */
  static generateDescription(path, conditionExplanations) {
    if (conditionExplanations.length === 0) {
      return `Default path through flow (${path.nodes?.length || 0} nodes)`;
    }

    const conditions = conditionExplanations
      .filter(c => c.mustBe)
      .map(c => `${c.field} ${c.operator} ${c.expectedValue}`)
      .join(', ');

    const negConditions = conditionExplanations
      .filter(c => !c.mustBe)
      .map(c => `NOT(${c.field} ${c.operator} ${c.expectedValue})`)
      .join(', ');

    let desc = '';
    if (conditions) desc += `When: ${conditions}`;
    if (negConditions) desc += (desc ? '; ' : '') + `Unless: ${negConditions}`;

    return desc || `Path with ${path.nodes?.length || 0} nodes`;
  }

  /**
   * Simulate execution of a flow with given input data
   * Returns both summary and detailed step-by-step data
   */
  static simulateExecution(graph, inputRecord, fieldMetadata) {
    const execution = {
      inputRecord,
      path: [],
      steps: [], // Detailed step-by-step data for interactive debugger
      decisions: [],
      recordsQueried: 0,
      recordsCreated: 0,
      recordsUpdated: 0,
      recordsDeleted: 0,
      actionsExecuted: [],
      fieldsRead: new Set(),
      fieldsWritten: new Set()
    };

    const nodes = graph.nodes instanceof Map ? graph.nodes : new Map(Object.entries(graph.nodes || {}));
    const edges = graph.edges || [];
    const visited = new Set();
    let stepNumber = 0;

    // Start from entry node
    let currentNode = graph.startElement || graph.entryNode;

    while (currentNode && !visited.has(currentNode)) {
      visited.add(currentNode);
      execution.path.push(currentNode);
      stepNumber++;

      const node = nodes.get(currentNode);
      if (!node) break;

      // Track field access
      (node.fieldsRead || []).forEach(f => execution.fieldsRead.add(f));
      (node.fieldsWritten || []).forEach(f => execution.fieldsWritten.add(f));

      // Build step detail for interactive debugger
      const stepDetail = {
        stepNumber,
        elementName: currentNode,
        elementType: node.type,
        label: node.label || node.name || currentNode,
        description: this.getStepDescription(node, inputRecord),
        fieldsRead: node.fieldsRead || [],
        fieldsWritten: node.fieldsWritten || [],
        config: this.getStepConfig(node),
        nextElement: null,
        decision: null
      };

      // Process based on node type
      switch (node.type) {
        case 'decision':
          // Evaluate conditions to determine which branch to take
          const decisionResult = this.evaluateDecisionDetailed(node, inputRecord);
          execution.decisions.push({
            node: currentNode,
            outcome: decisionResult.outcome,
            reason: decisionResult.reason
          });
          stepDetail.decision = {
            outcome: decisionResult.outcome,
            reason: decisionResult.reason,
            evaluatedConditions: decisionResult.evaluatedConditions,
            allRules: decisionResult.allRules
          };
          stepDetail.nextElement = decisionResult.nextNode;
          execution.steps.push(stepDetail);
          currentNode = decisionResult.nextNode;
          continue;

        case 'recordLookup':
          execution.recordsQueried++;
          stepDetail.operation = {
            type: 'query',
            object: node.config?.object || node.object,
            filters: node.config?.filterConditions || node.filters || []
          };
          break;

        case 'recordCreate':
          execution.recordsCreated++;
          stepDetail.operation = {
            type: 'create',
            object: node.config?.object || node.object,
            fieldAssignments: node.config?.inputAssignments || []
          };
          break;

        case 'recordUpdate':
          execution.recordsUpdated++;
          stepDetail.operation = {
            type: 'update',
            object: node.config?.object || node.object || graph.triggerObject || '$Record',
            fieldAssignments: node.config?.inputAssignments || []
          };
          break;

        case 'recordDelete':
          execution.recordsDeleted++;
          stepDetail.operation = {
            type: 'delete',
            object: node.config?.object || node.object || graph.triggerObject || '$Record'
          };
          break;

        case 'assignment':
          stepDetail.operation = {
            type: 'assignment',
            assignments: node.config?.assignmentItems || []
          };
          break;

        case 'actionCall':
        case 'action':
          execution.actionsExecuted.push(node.label || node.name || currentNode);
          stepDetail.operation = {
            type: 'action',
            actionName: node.config?.actionName || node.actionName,
            actionType: node.config?.actionType || node.actionType
          };
          break;

        case 'loop':
          // For simulation, we'll just follow the no-more-values path
          const loopEdge = edges.find(e => e.from === currentNode && e.type === 'loop-end');
          stepDetail.operation = {
            type: 'loop',
            collectionReference: node.config?.collectionReference,
            iteratorVariable: node.config?.iterationVariable || 'currentItem'
          };
          if (loopEdge) {
            stepDetail.nextElement = loopEdge.to;
            stepDetail.loopSkipped = true;
            stepDetail.loopReason = 'Collection empty or simulation skipping loop body';
            execution.steps.push(stepDetail);
            currentNode = loopEdge.to;
            continue;
          }
          break;

        case 'start':
          stepDetail.operation = {
            type: 'trigger',
            triggerType: node.config?.triggerType || graph.triggerType,
            object: node.config?.object || graph.triggerObject,
            recordTriggerType: node.config?.recordTriggerType
          };
          break;
      }

      // Follow default connector
      const nextEdge = edges.find(e => e.from === currentNode && (e.type === 'default' || e.type === 'connector'));
      stepDetail.nextElement = nextEdge?.to || null;
      execution.steps.push(stepDetail);
      currentNode = nextEdge?.to || null;
    }

    return {
      ...execution,
      fieldsRead: Array.from(execution.fieldsRead),
      fieldsWritten: Array.from(execution.fieldsWritten),
      pathLength: execution.path.length,
      success: true
    };
  }

  /**
   * Get a human-readable description for a step
   */
  static getStepDescription(node, inputRecord) {
    const type = node.type;
    const label = node.label || node.name;

    switch (type) {
      case 'start':
        return `Flow triggered by record ${node.config?.recordTriggerType || 'change'}`;
      case 'decision':
        return `Evaluating conditions to determine path`;
      case 'assignment':
        const assignCount = node.config?.assignmentItems?.length || 0;
        return `Setting ${assignCount} variable${assignCount !== 1 ? 's' : ''}`;
      case 'recordLookup':
        return `Querying ${node.config?.object || 'records'}`;
      case 'recordCreate':
        return `Creating new ${node.config?.object || 'record'}`;
      case 'recordUpdate':
        return `Updating ${node.config?.object || 'record'}`;
      case 'recordDelete':
        return `Deleting ${node.config?.object || 'record'}`;
      case 'loop':
        return `Iterating over collection`;
      case 'actionCall':
      case 'action':
        return `Executing action: ${node.config?.actionName || label}`;
      default:
        return label || type;
    }
  }

  /**
   * Get simplified config for display
   */
  static getStepConfig(node) {
    const config = node.config || {};
    return {
      object: config.object,
      filterConditions: config.filterConditions,
      inputAssignments: config.inputAssignments,
      assignmentItems: config.assignmentItems,
      actionName: config.actionName,
      collectionReference: config.collectionReference
    };
  }

  /**
   * Evaluate a decision node with detailed condition breakdown
   */
  static evaluateDecisionDetailed(node, inputRecord) {
    const rules = node.rules || node.config?.rules || [];
    const allRules = [];
    let matchedRule = null;

    for (const rule of rules) {
      const conditions = rule.conditions || [];
      let allConditionsMet = true;
      const evaluatedConditions = [];

      for (const cond of conditions) {
        const fieldRef = this.parseFieldReference(cond.leftValueReference || cond.leftValue);
        const fieldValue = inputRecord[fieldRef];
        const rightValue = this.extractRightValue(cond);
        const operator = cond.operator;
        const result = this.evaluateCondition(fieldValue, operator, rightValue);

        evaluatedConditions.push({
          field: fieldRef,
          fieldValue: fieldValue,
          operator: operator,
          expectedValue: rightValue,
          result: result,
          expression: `${fieldRef} (${JSON.stringify(fieldValue)}) ${operator} ${JSON.stringify(rightValue)} = ${result}`
        });

        if (!result) {
          allConditionsMet = false;
        }
      }

      const ruleResult = {
        ruleName: rule.name || rule.label,
        conditions: evaluatedConditions,
        matched: allConditionsMet,
        nextNode: rule.connector?.targetReference
      };
      allRules.push(ruleResult);

      if (allConditionsMet && !matchedRule) {
        matchedRule = ruleResult;
      }
    }

    if (matchedRule) {
      return {
        outcome: matchedRule.ruleName,
        reason: matchedRule.conditions.map(c => c.expression).join(' AND '),
        evaluatedConditions: matchedRule.conditions,
        allRules: allRules,
        nextNode: matchedRule.nextNode
      };
    }

    // No rules matched, use default
    return {
      outcome: 'default',
      reason: 'No conditions matched - taking default path',
      evaluatedConditions: [],
      allRules: allRules,
      nextNode: node.defaultConnector?.targetReference || node.config?.defaultConnector?.targetReference
    };
  }

  /**
   * Evaluate a decision node to determine which branch to take
   */
  static evaluateDecision(node, inputRecord) {
    const rules = node.rules || node.config?.rules || [];

    for (const rule of rules) {
      const conditions = rule.conditions || [];
      let allConditionsMet = true;
      let reasons = [];

      for (const cond of conditions) {
        const fieldRef = this.parseFieldReference(cond.leftValueReference || cond.leftValue);
        const fieldValue = inputRecord[fieldRef];
        const rightValue = this.extractRightValue(cond);
        const operator = cond.operator;

        const result = this.evaluateCondition(fieldValue, operator, rightValue);
        reasons.push(`${fieldRef} (${fieldValue}) ${operator} ${rightValue} = ${result}`);

        if (!result) {
          allConditionsMet = false;
          break;
        }
      }

      if (allConditionsMet) {
        return {
          outcome: rule.name || rule.label || 'matched',
          reason: reasons.join('; '),
          nextNode: rule.connector?.targetReference
        };
      }
    }

    // No rules matched, use default
    return {
      outcome: 'default',
      reason: 'No conditions matched',
      nextNode: node.defaultConnector?.targetReference || node.config?.defaultConnector?.targetReference
    };
  }

  /**
   * Evaluate a single condition
   */
  static evaluateCondition(leftValue, operator, rightValue) {
    switch (operator) {
      case 'EqualTo':
        return leftValue == rightValue;
      case 'NotEqualTo':
        return leftValue != rightValue;
      case 'GreaterThan':
        return leftValue > rightValue;
      case 'GreaterThanOrEqualTo':
        return leftValue >= rightValue;
      case 'LessThan':
        return leftValue < rightValue;
      case 'LessThanOrEqualTo':
        return leftValue <= rightValue;
      case 'IsNull':
        return leftValue === null || leftValue === undefined;
      case 'IsBlank':
        return !leftValue || leftValue === '';
      case 'Contains':
        return String(leftValue || '').includes(String(rightValue || ''));
      case 'StartsWith':
        return String(leftValue || '').startsWith(String(rightValue || ''));
      case 'EndsWith':
        return String(leftValue || '').endsWith(String(rightValue || ''));
      default:
        return true;
    }
  }
}
