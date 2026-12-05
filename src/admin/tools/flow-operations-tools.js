/**
 * Flow Operations Tools for Claude Admin Agent
 *
 * Manage and analyze Salesforce Flows, Workflows, and automation
 */

export const flowOperationsTools = [
  {
    name: 'list_org_flows',
    description: 'List all flows for an organization, with optional filtering by status, type, or object.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID'
        },
        status: {
          type: 'string',
          enum: ['Active', 'Inactive', 'Draft', 'Obsolete', 'all'],
          description: 'Filter by flow status',
          default: 'all'
        },
        processType: {
          type: 'string',
          enum: ['AutoLaunchedFlow', 'Flow', 'Workflow', 'CustomEvent', 'InvocableProcess', 'all'],
          description: 'Filter by process type',
          default: 'all'
        },
        triggerObject: {
          type: 'string',
          description: 'Filter by trigger object (e.g., "Lead", "Account")'
        },
        limit: {
          type: 'number',
          description: 'Maximum flows to return',
          default: 100
        }
      },
      required: ['orgId']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const flowCollection = `org_${input.orgId}_flows`;
        const col = db.collection(flowCollection);
        const exists = await col.exists();

        if (!exists) {
          return {
            success: false,
            error: `Flow collection not found: ${flowCollection}`,
            suggestion: 'Run metadata ingestion to populate flows'
          };
        }

        // Build query
        let filters = [];
        let bindVars = {};

        if (input.status && input.status !== 'all') {
          filters.push('f.status == @status');
          bindVars.status = input.status;
        }

        if (input.processType && input.processType !== 'all') {
          filters.push('f.processType == @processType');
          bindVars.processType = input.processType;
        }

        if (input.triggerObject) {
          filters.push('f.triggerObject == @triggerObject');
          bindVars.triggerObject = input.triggerObject;
        }

        const filterClause = filters.length > 0 ? `FILTER ${filters.join(' AND ')}` : '';
        const limit = Math.min(input.limit || 100, 500);

        const query = `
          FOR f IN ${flowCollection}
            ${filterClause}
            SORT f.fullName ASC
            LIMIT ${limit}
            RETURN {
              id: f._key,
              fullName: f.fullName,
              label: f.label || f.fullName,
              status: f.status,
              processType: f.processType,
              triggerObject: f.triggerObject || f.start?.object,
              triggerType: f.start?.triggerType,
              apiVersion: f.apiVersion,
              lastModified: f.lastModifiedDate
            }
        `;

        const cursor = await db.query(query, bindVars);
        const flows = await cursor.all();

        // Get summary stats
        const summaryQuery = `
          FOR f IN ${flowCollection}
            COLLECT status = f.status, processType = f.processType WITH COUNT INTO count
            RETURN { status, processType, count }
        `;
        const summaryCursor = await db.query(summaryQuery);
        const summary = await summaryCursor.all();

        // Group summary by status
        const byStatus = {};
        const byType = {};
        for (const item of summary) {
          byStatus[item.status] = (byStatus[item.status] || 0) + item.count;
          byType[item.processType] = (byType[item.processType] || 0) + item.count;
        }

        return {
          success: true,
          orgId: input.orgId,
          flowCount: flows.length,
          flows: flows,
          summary: {
            byStatus: byStatus,
            byType: byType
          }
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'get_flow_details',
    description: 'Get detailed information about a specific flow including elements, variables, and structure.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID'
        },
        flowName: {
          type: 'string',
          description: 'Flow full name or API name'
        },
        includeElements: {
          type: 'boolean',
          description: 'Include flow element details',
          default: true
        }
      },
      required: ['orgId', 'flowName']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const flowCollection = `org_${input.orgId}_flows`;

        const query = `
          FOR f IN ${flowCollection}
            FILTER f.fullName == @flowName OR f._key == @flowName OR f.label == @flowName
            LIMIT 1
            RETURN f
        `;

        const cursor = await db.query(query, { flowName: input.flowName });
        const flows = await cursor.all();

        if (flows.length === 0) {
          return {
            success: false,
            error: `Flow not found: ${input.flowName}`
          };
        }

        const flow = flows[0];

        // Build response
        const details = {
          id: flow._key,
          fullName: flow.fullName,
          label: flow.label,
          description: flow.description,
          status: flow.status,
          processType: flow.processType,
          apiVersion: flow.apiVersion,
          runInMode: flow.runInMode,
          start: flow.start,
          lastModified: flow.lastModifiedDate
        };

        if (input.includeElements) {
          // Count elements by type
          const elementTypes = {};

          const elementFields = [
            'recordCreates', 'recordUpdates', 'recordDeletes', 'recordLookups',
            'decisions', 'loops', 'assignments', 'screens', 'subflows',
            'actionCalls', 'apexPluginCalls', 'waits', 'collectionProcessors'
          ];

          for (const field of elementFields) {
            if (flow[field]) {
              const elements = Array.isArray(flow[field]) ? flow[field] : [flow[field]];
              elementTypes[field] = elements.length;
            }
          }

          details.elements = {
            summary: elementTypes,
            totalElements: Object.values(elementTypes).reduce((a, b) => a + b, 0)
          };

          // Variables
          if (flow.variables) {
            const vars = Array.isArray(flow.variables) ? flow.variables : [flow.variables];
            details.variables = vars.map(v => ({
              name: v.name,
              dataType: v.dataType,
              isInput: v.isInput,
              isOutput: v.isOutput
            }));
          }

          // Formulas
          if (flow.formulas) {
            const formulas = Array.isArray(flow.formulas) ? flow.formulas : [flow.formulas];
            details.formulas = formulas.map(f => ({
              name: f.name,
              dataType: f.dataType
            }));
          }
        }

        return {
          success: true,
          flow: details
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'get_execution_order',
    description: 'Analyze the Salesforce order of execution for an object, showing when triggers, flows, workflows, and validation rules fire.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID'
        },
        objectName: {
          type: 'string',
          description: 'Salesforce object (e.g., "Lead", "Account", "Opportunity")'
        },
        operation: {
          type: 'string',
          enum: ['INSERT', 'UPDATE', 'DELETE', 'UNDELETE'],
          description: 'DML operation to analyze',
          default: 'UPDATE'
        }
      },
      required: ['orgId', 'objectName']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const execution = {
          objectName: input.objectName,
          operation: input.operation,
          phases: []
        };

        // 1. Before-save Record-Triggered Flows
        const beforeFlowsQuery = `
          FOR f IN org_${input.orgId}_flows
            FILTER f.triggerObject == @objectName
            FILTER f.status == 'Active'
            FILTER f.start.triggerType == 'RecordBeforeSave'
            RETURN { name: f.fullName, label: f.label, triggerType: f.start.triggerType }
        `;
        try {
          const cursor = await db.query(beforeFlowsQuery, { objectName: input.objectName });
          const beforeFlows = await cursor.all();
          if (beforeFlows.length > 0) {
            execution.phases.push({
              order: 1,
              phase: 'Before-Save Record-Triggered Flows',
              items: beforeFlows
            });
          }
        } catch (e) { /* Collection might not exist */ }

        // 2. Validation Rules
        const validationQuery = `
          FOR v IN org_${input.orgId}_validation_rules
            FILTER v.objectName == @objectName
            FILTER v.active == true
            RETURN { name: v.fullName, errorConditionFormula: v.errorConditionFormula }
        `;
        try {
          const cursor = await db.query(validationQuery, { objectName: input.objectName });
          const validations = await cursor.all();
          if (validations.length > 0) {
            execution.phases.push({
              order: 2,
              phase: 'Validation Rules',
              items: validations
            });
          }
        } catch (e) { /* Collection might not exist */ }

        // 3. Before Triggers
        const beforeTriggerQuery = `
          FOR t IN org_${input.orgId}_apex_triggers
            FILTER t.objectName == @objectName
            FILTER t.status == 'Active'
            FILTER CONTAINS(t.events, 'before')
            RETURN { name: t.name, events: t.events }
        `;
        try {
          const cursor = await db.query(beforeTriggerQuery, { objectName: input.objectName });
          const beforeTriggers = await cursor.all();
          if (beforeTriggers.length > 0) {
            execution.phases.push({
              order: 3,
              phase: 'Before Triggers',
              items: beforeTriggers
            });
          }
        } catch (e) { /* Collection might not exist */ }

        // 4. After Triggers
        const afterTriggerQuery = `
          FOR t IN org_${input.orgId}_apex_triggers
            FILTER t.objectName == @objectName
            FILTER t.status == 'Active'
            FILTER CONTAINS(t.events, 'after')
            RETURN { name: t.name, events: t.events }
        `;
        try {
          const cursor = await db.query(afterTriggerQuery, { objectName: input.objectName });
          const afterTriggers = await cursor.all();
          if (afterTriggers.length > 0) {
            execution.phases.push({
              order: 4,
              phase: 'After Triggers',
              items: afterTriggers
            });
          }
        } catch (e) { /* Collection might not exist */ }

        // 5. After-save Record-Triggered Flows
        const afterFlowsQuery = `
          FOR f IN org_${input.orgId}_flows
            FILTER f.triggerObject == @objectName
            FILTER f.status == 'Active'
            FILTER f.start.triggerType IN ['RecordAfterSave', 'RecordAfterSave']
            RETURN { name: f.fullName, label: f.label, triggerType: f.start.triggerType }
        `;
        try {
          const cursor = await db.query(afterFlowsQuery, { objectName: input.objectName });
          const afterFlows = await cursor.all();
          if (afterFlows.length > 0) {
            execution.phases.push({
              order: 5,
              phase: 'After-Save Record-Triggered Flows',
              items: afterFlows
            });
          }
        } catch (e) { /* Collection might not exist */ }

        // 6. Workflow Rules (legacy)
        const workflowQuery = `
          FOR w IN org_${input.orgId}_workflows
            FILTER w.objectName == @objectName OR CONTAINS(w.fullName, @objectName)
            FILTER w.active == true
            RETURN { name: w.fullName, triggerType: w.triggerType }
        `;
        try {
          const cursor = await db.query(workflowQuery, { objectName: input.objectName });
          const workflows = await cursor.all();
          if (workflows.length > 0) {
            execution.phases.push({
              order: 6,
              phase: 'Workflow Rules (Legacy)',
              items: workflows
            });
          }
        } catch (e) { /* Collection might not exist */ }

        // Sort phases by order
        execution.phases.sort((a, b) => a.order - b.order);

        // Summary
        execution.summary = {
          totalAutomations: execution.phases.reduce((sum, p) => sum + p.items.length, 0),
          phaseCount: execution.phases.length,
          warning: execution.phases.length > 4 ? 'Complex execution - review for conflicts' : null
        };

        return {
          success: true,
          execution: execution
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'find_flow_dependencies',
    description: 'Find all dependencies for a flow - what objects, fields, and other flows it references.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID'
        },
        flowName: {
          type: 'string',
          description: 'Flow name to analyze'
        }
      },
      required: ['orgId', 'flowName']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const edgeCollection = `org_${input.orgId}_edges`;
        const flowCollection = `org_${input.orgId}_flows`;

        // First find the flow
        const flowQuery = `
          FOR f IN ${flowCollection}
            FILTER f.fullName == @flowName OR f._key == @flowName
            LIMIT 1
            RETURN f
        `;

        const flowCursor = await db.query(flowQuery, { flowName: input.flowName });
        const flows = await flowCursor.all();

        if (flows.length === 0) {
          return { success: false, error: `Flow not found: ${input.flowName}` };
        }

        const flow = flows[0];
        const flowId = `${flowCollection}/${flow._key}`;

        const dependencies = {
          flowName: input.flowName,
          objects: [],
          fields: [],
          subflows: [],
          apexClasses: [],
          other: []
        };

        // Find outgoing edges from this flow
        try {
          const edgeQuery = `
            FOR e IN ${edgeCollection}
              FILTER e._from == @flowId
              RETURN { to: e._to, edgeType: e.edgeType }
          `;

          const edgeCursor = await db.query(edgeQuery, { flowId: flowId });
          const edges = await edgeCursor.all();

          for (const edge of edges) {
            const target = edge.to;

            if (target.includes('_objects/')) {
              dependencies.objects.push({
                name: target.split('/').pop(),
                relationship: edge.edgeType
              });
            } else if (target.includes('_fields/')) {
              dependencies.fields.push({
                name: target.split('/').pop(),
                relationship: edge.edgeType
              });
            } else if (target.includes('_flows/')) {
              dependencies.subflows.push({
                name: target.split('/').pop(),
                relationship: edge.edgeType
              });
            } else if (target.includes('_apex_classes/')) {
              dependencies.apexClasses.push({
                name: target.split('/').pop(),
                relationship: edge.edgeType
              });
            } else {
              dependencies.other.push({
                target: target,
                relationship: edge.edgeType
              });
            }
          }
        } catch (e) {
          // Edge collection might not exist
        }

        // Also extract from flow structure itself
        if (flow.recordLookups) {
          const lookups = Array.isArray(flow.recordLookups) ? flow.recordLookups : [flow.recordLookups];
          for (const lookup of lookups) {
            if (lookup.object && !dependencies.objects.find(o => o.name === lookup.object)) {
              dependencies.objects.push({ name: lookup.object, relationship: 'QUERIES' });
            }
          }
        }

        if (flow.recordCreates) {
          const creates = Array.isArray(flow.recordCreates) ? flow.recordCreates : [flow.recordCreates];
          for (const create of creates) {
            if (create.object && !dependencies.objects.find(o => o.name === create.object)) {
              dependencies.objects.push({ name: create.object, relationship: 'CREATES' });
            }
          }
        }

        if (flow.recordUpdates) {
          const updates = Array.isArray(flow.recordUpdates) ? flow.recordUpdates : [flow.recordUpdates];
          for (const update of updates) {
            if (update.object && !dependencies.objects.find(o => o.name === update.object)) {
              dependencies.objects.push({ name: update.object, relationship: 'UPDATES' });
            }
          }
        }

        return {
          success: true,
          dependencies: dependencies,
          summary: {
            objectCount: dependencies.objects.length,
            fieldCount: dependencies.fields.length,
            subflowCount: dependencies.subflows.length,
            apexCount: dependencies.apexClasses.length
          }
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'list_workflow_rules',
    description: 'List legacy workflow rules for an organization with action summaries.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID'
        },
        objectName: {
          type: 'string',
          description: 'Filter by object name'
        },
        activeOnly: {
          type: 'boolean',
          description: 'Only show active workflow rules',
          default: true
        },
        limit: {
          type: 'number',
          description: 'Maximum rules to return',
          default: 100
        }
      },
      required: ['orgId']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const workflowCollection = `org_${input.orgId}_workflows`;
        const col = db.collection(workflowCollection);
        const exists = await col.exists();

        if (!exists) {
          return {
            success: false,
            error: `Workflow collection not found: ${workflowCollection}`,
            suggestion: 'Run metadata ingestion to populate workflows'
          };
        }

        let filters = [];
        let bindVars = {};

        if (input.activeOnly) {
          filters.push('w.active == true');
        }

        if (input.objectName) {
          filters.push('(w.objectName == @objectName OR CONTAINS(w.fullName, @objectName))');
          bindVars.objectName = input.objectName;
        }

        const filterClause = filters.length > 0 ? `FILTER ${filters.join(' AND ')}` : '';
        const limit = Math.min(input.limit || 100, 500);

        const query = `
          FOR w IN ${workflowCollection}
            ${filterClause}
            SORT w.fullName ASC
            LIMIT ${limit}
            RETURN {
              id: w._key,
              fullName: w.fullName,
              objectName: w.objectName,
              active: w.active,
              triggerType: w.triggerType,
              description: w.description,
              actions: {
                fieldUpdates: LENGTH(w.fieldUpdates || []),
                alerts: LENGTH(w.alerts || []),
                tasks: LENGTH(w.tasks || []),
                outboundMessages: LENGTH(w.outboundMessages || [])
              }
            }
        `;

        const cursor = await db.query(query, bindVars);
        const workflows = await cursor.all();

        // Get by-object summary
        const byObject = {};
        for (const wf of workflows) {
          const obj = wf.objectName || 'Unknown';
          if (!byObject[obj]) byObject[obj] = 0;
          byObject[obj]++;
        }

        return {
          success: true,
          orgId: input.orgId,
          workflowCount: workflows.length,
          workflows: workflows,
          summary: {
            byObject: byObject
          }
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'compare_flows',
    description: 'Compare two flows to identify differences in structure, elements, and configuration.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID'
        },
        flowName1: {
          type: 'string',
          description: 'First flow name'
        },
        flowName2: {
          type: 'string',
          description: 'Second flow name'
        }
      },
      required: ['orgId', 'flowName1', 'flowName2']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const flowCollection = `org_${input.orgId}_flows`;

        // Get both flows
        const query = `
          FOR f IN ${flowCollection}
            FILTER f.fullName IN [@flow1, @flow2]
            RETURN f
        `;

        const cursor = await db.query(query, {
          flow1: input.flowName1,
          flow2: input.flowName2
        });
        const flows = await cursor.all();

        if (flows.length < 2) {
          const found = flows.map(f => f.fullName);
          const missing = [input.flowName1, input.flowName2].filter(n => !found.includes(n));
          return {
            success: false,
            error: `Flow(s) not found: ${missing.join(', ')}`
          };
        }

        const flow1 = flows.find(f => f.fullName === input.flowName1);
        const flow2 = flows.find(f => f.fullName === input.flowName2);

        // Compare key attributes
        const comparison = {
          flow1: input.flowName1,
          flow2: input.flowName2,
          differences: [],
          similarities: []
        };

        // Compare basic properties
        const compareProps = ['processType', 'status', 'apiVersion', 'runInMode'];
        for (const prop of compareProps) {
          if (flow1[prop] === flow2[prop]) {
            comparison.similarities.push({ property: prop, value: flow1[prop] });
          } else {
            comparison.differences.push({
              property: prop,
              flow1Value: flow1[prop],
              flow2Value: flow2[prop]
            });
          }
        }

        // Compare element counts
        const elementFields = [
          'recordCreates', 'recordUpdates', 'recordDeletes', 'recordLookups',
          'decisions', 'loops', 'assignments', 'screens', 'subflows', 'actionCalls'
        ];

        for (const field of elementFields) {
          const count1 = flow1[field] ? (Array.isArray(flow1[field]) ? flow1[field].length : 1) : 0;
          const count2 = flow2[field] ? (Array.isArray(flow2[field]) ? flow2[field].length : 1) : 0;

          if (count1 !== count2) {
            comparison.differences.push({
              property: `${field} count`,
              flow1Value: count1,
              flow2Value: count2
            });
          }
        }

        // Compare trigger configuration
        if (flow1.start?.triggerType !== flow2.start?.triggerType) {
          comparison.differences.push({
            property: 'triggerType',
            flow1Value: flow1.start?.triggerType,
            flow2Value: flow2.start?.triggerType
          });
        }

        if (flow1.triggerObject !== flow2.triggerObject) {
          comparison.differences.push({
            property: 'triggerObject',
            flow1Value: flow1.triggerObject || flow1.start?.object,
            flow2Value: flow2.triggerObject || flow2.start?.object
          });
        }

        return {
          success: true,
          comparison: comparison,
          summary: {
            totalDifferences: comparison.differences.length,
            totalSimilarities: comparison.similarities.length,
            verdict: comparison.differences.length === 0 ? 'identical' :
                     comparison.differences.length <= 3 ? 'similar' : 'different'
          }
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  }
];

export default flowOperationsTools;
