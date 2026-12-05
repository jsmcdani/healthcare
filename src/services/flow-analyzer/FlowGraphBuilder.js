/**
 * FlowGraphBuilder - Parses Salesforce Flow JSON into a directed graph structure
 *
 * Converts flow definitions from ArangoDB into a traversable graph with:
 * - Nodes for each flow element (decisions, loops, assignments, DML, etc.)
 * - Edges for connectors (default, conditional, fault, loop)
 * - Conditions extracted from decision rules
 */

export class FlowGraphBuilder {

  /**
   * Normalize single-element values to arrays
   * Salesforce XML→JSON stores single items as objects, not arrays
   */
  static normalize(val) {
    return Array.isArray(val) ? val : (val != null ? [val] : []);
  }

  /**
   * Build a FlowGraph from a raw flow document
   * @param {Object} flowDoc - Flow document from ArangoDB
   * @returns {FlowGraph}
   */
  static build(flowDoc) {
    const graph = {
      flowName: flowDoc.fullName,
      label: flowDoc.label,
      triggerObject: flowDoc.triggerObject || flowDoc.start?.object,
      triggerType: flowDoc.start?.triggerType || flowDoc.triggerType,
      processType: flowDoc.processType,
      entryNode: null,
      nodes: new Map(),
      edges: [],
      fieldsRead: new Set(),
      fieldsWritten: new Set()
    };

    // 1. Build start node
    if (flowDoc.start) {
      const startNode = this.buildStartNode(flowDoc.start);
      graph.nodes.set('__START__', startNode);
      graph.entryNode = '__START__';

      // Edge from start to first element
      if (flowDoc.start.connector?.targetReference) {
        graph.edges.push({
          from: '__START__',
          to: flowDoc.start.connector.targetReference,
          type: 'default',
          label: 'Entry'
        });
      }

      // Scheduled path connector
      if (flowDoc.start.scheduledPaths) {
        this.normalize(flowDoc.start.scheduledPaths).forEach(sp => {
          if (sp.connector?.targetReference) {
            graph.edges.push({
              from: '__START__',
              to: sp.connector.targetReference,
              type: 'scheduled',
              label: sp.label || 'Scheduled Path'
            });
          }
        });
      }
    }

    // 2. Build nodes for each element type
    this.buildDecisionNodes(flowDoc, graph);
    this.buildLoopNodes(flowDoc, graph);
    this.buildAssignmentNodes(flowDoc, graph);
    this.buildRecordLookupNodes(flowDoc, graph);
    this.buildRecordCreateNodes(flowDoc, graph);
    this.buildRecordUpdateNodes(flowDoc, graph);
    this.buildRecordDeleteNodes(flowDoc, graph);
    this.buildActionCallNodes(flowDoc, graph);
    this.buildScreenNodes(flowDoc, graph);
    this.buildWaitNodes(flowDoc, graph);

    // 3. Identify terminal nodes (no outgoing edges)
    this.identifyTerminalNodes(graph);

    // 4. Collect all fields read/written
    this.collectFieldReferences(flowDoc, graph);

    // 5. Convert Sets to Arrays for serialization
    graph.fieldsRead = Array.from(graph.fieldsRead);
    graph.fieldsWritten = Array.from(graph.fieldsWritten);

    return graph;
  }

  /**
   * Build the start node
   */
  static buildStartNode(start) {
    return {
      name: '__START__',
      type: 'start',
      label: 'Flow Start',
      config: {
        triggerType: start.triggerType,
        object: start.object,
        recordTriggerType: start.recordTriggerType, // Create, Update, CreateOrUpdate, Delete
        filterLogic: start.filterLogic,
        filters: this.normalize(start.filters)
      },
      conditions: this.parseEntryConditions(start),
      fieldsRead: [],
      fieldsWritten: []
    };
  }

  /**
   * Parse entry conditions from start element
   */
  static parseEntryConditions(start) {
    const conditions = [];
    const filters = this.normalize(start.filters);

    filters.forEach(filter => {
      conditions.push({
        leftValue: filter.field,
        operator: filter.operator,
        rightValue: filter.value?.stringValue || filter.value?.numberValue ||
                   filter.value?.booleanValue || filter.value?.elementReference,
        logicType: start.filterLogic || 'and'
      });
    });

    return conditions;
  }

  /**
   * Build decision nodes with rules and conditions
   */
  static buildDecisionNodes(flowDoc, graph) {
    const decisions = this.normalize(flowDoc.decisions);

    decisions.forEach(decision => {
      const rules = this.normalize(decision.rules);

      const node = {
        name: decision.name,
        type: 'decision',
        label: decision.label || decision.name,
        config: {
          defaultConnector: decision.defaultConnector?.targetReference,
          defaultLabel: decision.defaultConnectorLabel || 'Default'
        },
        rules: rules.map(rule => ({
          name: rule.name,
          label: rule.label || rule.name,
          conditionLogic: rule.conditionLogic || 'and',
          conditions: this.parseConditions(rule.conditions),
          connector: rule.connector?.targetReference
        })),
        fieldsRead: this.extractFieldsFromConditions(rules),
        fieldsWritten: []
      };

      graph.nodes.set(decision.name, node);

      // Edges for each rule
      rules.forEach(rule => {
        if (rule.connector?.targetReference) {
          graph.edges.push({
            from: decision.name,
            to: rule.connector.targetReference,
            type: 'conditional',
            label: rule.label || rule.name,
            conditions: this.parseConditions(rule.conditions),
            conditionLogic: rule.conditionLogic || 'and'
          });
        }
      });

      // Default edge
      if (decision.defaultConnector?.targetReference) {
        graph.edges.push({
          from: decision.name,
          to: decision.defaultConnector.targetReference,
          type: 'default',
          label: decision.defaultConnectorLabel || 'Default Outcome'
        });
      }
    });
  }

  /**
   * Parse conditions from a rule
   */
  static parseConditions(conditions) {
    const parsed = [];
    const condList = this.normalize(conditions);

    condList.forEach(cond => {
      parsed.push({
        leftValue: cond.leftValueReference,
        operator: cond.operator,
        rightValue: this.extractValue(cond.rightValue),
        rightValueType: this.getValueType(cond.rightValue)
      });
    });

    return parsed;
  }

  /**
   * Extract value from Salesforce's value wrapper
   */
  static extractValue(valueObj) {
    if (!valueObj) return null;
    return valueObj.stringValue ?? valueObj.numberValue ??
           valueObj.booleanValue ?? valueObj.dateValue ??
           valueObj.dateTimeValue ?? valueObj.elementReference ?? null;
  }

  /**
   * Get the type of value
   */
  static getValueType(valueObj) {
    if (!valueObj) return 'null';
    if (valueObj.stringValue !== undefined) return 'string';
    if (valueObj.numberValue !== undefined) return 'number';
    if (valueObj.booleanValue !== undefined) return 'boolean';
    if (valueObj.dateValue !== undefined) return 'date';
    if (valueObj.dateTimeValue !== undefined) return 'datetime';
    if (valueObj.elementReference !== undefined) return 'reference';
    return 'unknown';
  }

  /**
   * Extract fields referenced in conditions
   */
  static extractFieldsFromConditions(rules) {
    const fields = new Set();
    const ruleList = this.normalize(rules);

    ruleList.forEach(rule => {
      const conditions = this.normalize(rule.conditions);
      conditions.forEach(cond => {
        if (cond.leftValueReference) {
          fields.add(cond.leftValueReference);
        }
        if (cond.rightValue?.elementReference) {
          fields.add(cond.rightValue.elementReference);
        }
      });
    });

    return Array.from(fields);
  }

  /**
   * Build loop nodes
   */
  static buildLoopNodes(flowDoc, graph) {
    const loops = this.normalize(flowDoc.loops);

    loops.forEach(loop => {
      const node = {
        name: loop.name,
        type: 'loop',
        label: loop.label || loop.name,
        config: {
          collectionReference: loop.collectionReference,
          iterationOrder: loop.iterationOrder || 'Asc',
          assignNextValueToReference: loop.assignNextValueToReference,
          nextValueConnector: loop.nextValueConnector?.targetReference,
          noMoreValuesConnector: loop.noMoreValuesConnector?.targetReference
        },
        fieldsRead: loop.collectionReference ? [loop.collectionReference] : [],
        fieldsWritten: []
      };

      graph.nodes.set(loop.name, node);

      // Loop body edge (next value)
      if (loop.nextValueConnector?.targetReference) {
        graph.edges.push({
          from: loop.name,
          to: loop.nextValueConnector.targetReference,
          type: 'loop-next',
          label: 'For Each Item'
        });
      }

      // Loop complete edge (no more values)
      if (loop.noMoreValuesConnector?.targetReference) {
        graph.edges.push({
          from: loop.name,
          to: loop.noMoreValuesConnector.targetReference,
          type: 'loop-end',
          label: 'After Last Item'
        });
      }
    });
  }

  /**
   * Build assignment nodes
   */
  static buildAssignmentNodes(flowDoc, graph) {
    const assignments = this.normalize(flowDoc.assignments);

    assignments.forEach(assignment => {
      const assignmentItems = this.normalize(assignment.assignmentItems);

      const node = {
        name: assignment.name,
        type: 'assignment',
        label: assignment.label || assignment.name,
        config: {
          assignmentItems: assignmentItems.map(item => ({
            assignToReference: item.assignToReference,
            operator: item.operator,
            value: this.extractValue(item.value)
          }))
        },
        fieldsRead: this.extractFieldsFromAssignments(assignmentItems, 'read'),
        fieldsWritten: this.extractFieldsFromAssignments(assignmentItems, 'write')
      };

      graph.nodes.set(assignment.name, node);
      this.addDefaultEdge(assignment, graph);
    });
  }

  /**
   * Extract fields from assignment items
   */
  static extractFieldsFromAssignments(items, mode) {
    const fields = new Set();
    const itemList = this.normalize(items);

    itemList.forEach(item => {
      if (mode === 'write' && item.assignToReference) {
        fields.add(item.assignToReference);
      }
      if (mode === 'read' && item.value?.elementReference) {
        fields.add(item.value.elementReference);
      }
    });

    return Array.from(fields);
  }

  /**
   * Build record lookup (Get Records) nodes
   */
  static buildRecordLookupNodes(flowDoc, graph) {
    const lookups = this.normalize(flowDoc.recordLookups);

    lookups.forEach(lookup => {
      const filters = this.normalize(lookup.filters);
      const outputAssignments = this.normalize(lookup.outputAssignments);

      const node = {
        name: lookup.name,
        type: 'recordLookup',
        label: lookup.label || lookup.name,
        config: {
          object: lookup.object,
          filterLogic: lookup.filterLogic,
          filters: filters.map(f => ({
            field: f.field,
            operator: f.operator,
            value: this.extractValue(f.value)
          })),
          getFirstRecordOnly: lookup.getFirstRecordOnly,
          storeOutputAutomatically: lookup.storeOutputAutomatically,
          outputReference: lookup.outputReference,
          queriedFields: this.normalize(lookup.queriedFields)
        },
        fieldsRead: filters.map(f => `${lookup.object}.${f.field}`),
        fieldsWritten: []
      };

      graph.nodes.set(lookup.name, node);
      this.addDefaultEdge(lookup, graph);
      this.addFaultEdge(lookup, graph);
    });
  }

  /**
   * Build record create nodes
   */
  static buildRecordCreateNodes(flowDoc, graph) {
    const creates = this.normalize(flowDoc.recordCreates);

    creates.forEach(create => {
      const inputAssignments = this.normalize(create.inputAssignments);

      const node = {
        name: create.name,
        type: 'recordCreate',
        label: create.label || create.name,
        config: {
          object: create.object,
          inputReference: create.inputReference,
          inputAssignments: inputAssignments.map(a => ({
            field: a.field,
            value: this.extractValue(a.value)
          })),
          storeOutputAutomatically: create.storeOutputAutomatically,
          assignRecordIdToReference: create.assignRecordIdToReference
        },
        fieldsRead: this.extractFieldsFromInputAssignments(inputAssignments),
        fieldsWritten: inputAssignments.map(a => `${create.object}.${a.field}`)
      };

      graph.nodes.set(create.name, node);
      this.addDefaultEdge(create, graph);
      this.addFaultEdge(create, graph);
    });
  }

  /**
   * Build record update nodes
   */
  static buildRecordUpdateNodes(flowDoc, graph) {
    const updates = this.normalize(flowDoc.recordUpdates);

    updates.forEach(update => {
      const inputAssignments = this.normalize(update.inputAssignments);
      const filters = this.normalize(update.filters);

      const node = {
        name: update.name,
        type: 'recordUpdate',
        label: update.label || update.name,
        config: {
          object: update.object,
          inputReference: update.inputReference,
          inputAssignments: inputAssignments.map(a => ({
            field: a.field,
            value: this.extractValue(a.value)
          })),
          filters: filters.map(f => ({
            field: f.field,
            operator: f.operator,
            value: this.extractValue(f.value)
          })),
          filterLogic: update.filterLogic
        },
        fieldsRead: this.extractFieldsFromInputAssignments(inputAssignments),
        fieldsWritten: inputAssignments.map(a => update.object ? `${update.object}.${a.field}` : a.field)
      };

      graph.nodes.set(update.name, node);
      this.addDefaultEdge(update, graph);
      this.addFaultEdge(update, graph);
    });
  }

  /**
   * Build record delete nodes
   */
  static buildRecordDeleteNodes(flowDoc, graph) {
    const deletes = this.normalize(flowDoc.recordDeletes);

    deletes.forEach(del => {
      const filters = this.normalize(del.filters);

      const node = {
        name: del.name,
        type: 'recordDelete',
        label: del.label || del.name,
        config: {
          object: del.object,
          inputReference: del.inputReference,
          filters: filters.map(f => ({
            field: f.field,
            operator: f.operator,
            value: this.extractValue(f.value)
          })),
          filterLogic: del.filterLogic
        },
        fieldsRead: filters.map(f => `${del.object}.${f.field}`),
        fieldsWritten: []
      };

      graph.nodes.set(del.name, node);
      this.addDefaultEdge(del, graph);
      this.addFaultEdge(del, graph);
    });
  }

  /**
   * Build action call nodes (Apex, Email Alerts, etc.)
   */
  static buildActionCallNodes(flowDoc, graph) {
    const actions = this.normalize(flowDoc.actionCalls);

    actions.forEach(action => {
      const inputParams = this.normalize(action.inputParameters);
      const outputParams = this.normalize(action.outputParameters);

      const node = {
        name: action.name,
        type: 'actionCall',
        label: action.label || action.name,
        config: {
          actionType: action.actionType,
          actionName: action.actionName,
          inputParameters: inputParams.map(p => ({
            name: p.name,
            value: this.extractValue(p.value)
          })),
          outputParameters: outputParams.map(p => ({
            name: p.name,
            assignToReference: p.assignToReference
          }))
        },
        fieldsRead: this.extractFieldsFromInputParams(inputParams),
        fieldsWritten: outputParams.map(p => p.assignToReference).filter(Boolean)
      };

      graph.nodes.set(action.name, node);
      this.addDefaultEdge(action, graph);
      this.addFaultEdge(action, graph);
    });
  }

  /**
   * Build screen nodes (for Screen Flows - informational only in v1)
   */
  static buildScreenNodes(flowDoc, graph) {
    const screens = this.normalize(flowDoc.screens);

    screens.forEach(screen => {
      const node = {
        name: screen.name,
        type: 'screen',
        label: screen.label || screen.name,
        config: {
          showHeader: screen.showHeader,
          showFooter: screen.showFooter,
          fields: this.normalize(screen.fields).map(f => f.name)
        },
        fieldsRead: [],
        fieldsWritten: []
      };

      graph.nodes.set(screen.name, node);
      this.addDefaultEdge(screen, graph);
    });
  }

  /**
   * Build wait nodes (for scheduled/async flows)
   */
  static buildWaitNodes(flowDoc, graph) {
    const waits = this.normalize(flowDoc.waits);

    waits.forEach(wait => {
      const waitEvents = this.normalize(wait.waitEvents);

      const node = {
        name: wait.name,
        type: 'wait',
        label: wait.label || wait.name,
        config: {
          waitEvents: waitEvents.map(e => ({
            name: e.name,
            eventType: e.eventType,
            connector: e.connector?.targetReference
          })),
          defaultConnector: wait.defaultConnector?.targetReference
        },
        fieldsRead: [],
        fieldsWritten: []
      };

      graph.nodes.set(wait.name, node);

      // Edges for each wait event
      waitEvents.forEach(event => {
        if (event.connector?.targetReference) {
          graph.edges.push({
            from: wait.name,
            to: event.connector.targetReference,
            type: 'wait-event',
            label: event.name
          });
        }
      });

      // Default wait edge
      if (wait.defaultConnector?.targetReference) {
        graph.edges.push({
          from: wait.name,
          to: wait.defaultConnector.targetReference,
          type: 'default',
          label: 'Default'
        });
      }
    });
  }

  /**
   * Helper to add default connector edge
   */
  static addDefaultEdge(element, graph) {
    if (element.connector?.targetReference) {
      graph.edges.push({
        from: element.name,
        to: element.connector.targetReference,
        type: 'default',
        label: 'Next'
      });
    }
  }

  /**
   * Helper to add fault connector edge
   */
  static addFaultEdge(element, graph) {
    if (element.faultConnector?.targetReference) {
      graph.edges.push({
        from: element.name,
        to: element.faultConnector.targetReference,
        type: 'fault',
        label: 'Fault'
      });
    }
  }

  /**
   * Extract fields from input parameters
   */
  static extractFieldsFromInputParams(params) {
    const fields = new Set();
    const paramList = this.normalize(params);

    paramList.forEach(param => {
      if (param.value?.elementReference) {
        fields.add(param.value.elementReference);
      }
    });

    return Array.from(fields);
  }

  /**
   * Extract fields from input assignments
   */
  static extractFieldsFromInputAssignments(assignments) {
    const fields = new Set();
    const assignList = this.normalize(assignments);

    assignList.forEach(assign => {
      if (assign.value?.elementReference) {
        fields.add(assign.value.elementReference);
      }
    });

    return Array.from(fields);
  }

  /**
   * Identify terminal nodes (nodes with no outgoing edges)
   */
  static identifyTerminalNodes(graph) {
    const nodesWithOutgoing = new Set(graph.edges.map(e => e.from));

    graph.nodes.forEach((node, name) => {
      if (!nodesWithOutgoing.has(name)) {
        node.isTerminal = true;
      }
    });
  }

  /**
   * Collect all field references from flow document
   */
  static collectFieldReferences(flowDoc, graph) {
    // Add from readsFields/writesFields if available
    if (flowDoc.readsFields) {
      this.normalize(flowDoc.readsFields).forEach(f => graph.fieldsRead.add(f));
    }
    if (flowDoc.writesFields) {
      this.normalize(flowDoc.writesFields).forEach(f => graph.fieldsWritten.add(f));
    }

    // Also collect from nodes
    graph.nodes.forEach(node => {
      (node.fieldsRead || []).forEach(f => graph.fieldsRead.add(f));
      (node.fieldsWritten || []).forEach(f => graph.fieldsWritten.add(f));
    });
  }

  /**
   * Get graph statistics
   */
  static getStats(graph) {
    const nodesByType = {};
    graph.nodes.forEach(node => {
      nodesByType[node.type] = (nodesByType[node.type] || 0) + 1;
    });

    const edgesByType = {};
    graph.edges.forEach(edge => {
      edgesByType[edge.type] = (edgesByType[edge.type] || 0) + 1;
    });

    const terminalNodes = Array.from(graph.nodes.values())
      .filter(n => n.isTerminal)
      .map(n => n.name);

    // Find nodes with no incoming edges (except start)
    const nodesWithIncoming = new Set(graph.edges.map(e => e.to));
    const orphanNodes = Array.from(graph.nodes.keys())
      .filter(name => name !== '__START__' && !nodesWithIncoming.has(name));

    return {
      totalNodes: graph.nodes.size,
      totalEdges: graph.edges.length,
      nodesByType,
      edgesByType,
      terminalNodes,
      orphanNodes,
      hasFaultHandlers: edgesByType.fault > 0,
      hasLoops: nodesByType.loop > 0,
      decisionCount: nodesByType.decision || 0,
      maxBranches: this.calculateMaxBranches(graph)
    };
  }

  /**
   * Calculate maximum number of branches (for complexity)
   */
  static calculateMaxBranches(graph) {
    let max = 1;
    graph.nodes.forEach(node => {
      if (node.type === 'decision') {
        const branches = (node.rules?.length || 0) + 1; // +1 for default
        max *= branches;
      }
    });
    return max;
  }

  /**
   * Serialize graph to JSON-safe object
   */
  static toJSON(graph) {
    return {
      ...graph,
      nodes: Object.fromEntries(graph.nodes),
      fieldsRead: graph.fieldsRead,
      fieldsWritten: graph.fieldsWritten
    };
  }
}

export default FlowGraphBuilder;
