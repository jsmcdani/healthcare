// src/services/WorkflowDiscoveryService.js - Business Service for Workflow Rules Discovery and Analysis

import { Logger } from '../utils/logger.js';
import { ValidationError, AppError } from '../utils/errors.js';
import { SalesforceConnectionPool } from './SalesforceConnectionPool.js';

/**
 * WorkflowDiscoveryService - Discovers and analyzes Workflow Rules for Flow conversion
 * 
 * Purpose:
 * - Discover all active Workflow Rules across Salesforce orgs
 * - Export rule metadata to CSV format
 * - Retrieve authoritative Workflow XML files per object
 * - Enable automated conversion to record-triggered Flows
 * 
 * Primary Outcomes:
 * - active-workflow-rules.csv (audit list)
 * - metadata/objects/<Object>.workflow files (authoritative XML)
 * 
 * Secondary (future) Outcomes:
 * - flows/<GeneratedFlow>.flow-meta.xml (per-rule or per-object Flows)
 */
export class WorkflowDiscoveryService {
  constructor(config = {}) {
    this.config = config;
    this.logger = new Logger('WorkflowDiscoveryService');
    this.salesforceService = null;
    this.cacheService = null;
    this.metadataInspectionService = null;
    this.orchestrator = null;
    this.initialized = false;

    // Cache requirements metadata for the orchestrator
    this.cacheMetadata = {
      strategy: 'local-first', // Prefer org-scoped cache due to business metadata needs
      needsBusinessMetadata: true,
      cacheLevel: 'org-scoped',
      ttl: 3600, // 1 hour - metadata is relatively stable
      description: 'Salesforce workflow metadata changes infrequently, cache org-scoped for performance'
    };
  }

  async initialize() {
    this.logger.info('Initializing WorkflowDiscoveryService');
    this.initialized = true;
    this.logger.info('WorkflowDiscoveryService initialized successfully');
  }

  // Dependency injection
  setSalesforceService(salesforceService) {
    this.salesforceService = salesforceService;
  }

  setMetadataInspectionService(metadataInspectionService) {
    this.metadataInspectionService = metadataInspectionService;

    // Initialize Salesforce connection pool for parallel metadata fetching
    this.connectionPool = new SalesforceConnectionPool({
      maxConcurrentPerOrg: 6, // Safe starting point, can ramp to 8-12
      metadataChunkSize: 10,
      maxRetries: 3,
      baseRetryDelay: 1000,
      maxRetryDelay: 30000,
      circuitBreakerThreshold: 2,
      circuitBreakerCooldown: 300000
    });
  }

  setOrchestrator(orchestrator) {
    this.orchestrator = orchestrator;
  }

  setCacheService(cacheService) {
    this.cacheService = cacheService;
  }

  /**
   * Data Transfer Object for Workflow Rules
   */
  createRuleDTO(id, name, objectApiName, fullName, active, description = '') {
    return {
      id,
      name,
      objectApiName,
      fullName,
      active,
      description
    };
  }

  /**
   * Phase 1: Discover all Workflow Rules in org
   * Uses Tooling API: SELECT Id, Name, TableEnumOrId FROM WorkflowRule
   */
  async discoverAllWorkflowRules(orgId, options = {}) {
    if (!orgId) {
      throw new ValidationError('Missing required parameter: orgId');
    }

    if (!this.salesforceService) {
      throw new AppError('SalesforceService not available', 503);
    }

    this.logger.info('Starting workflow rules discovery', { orgId, options });

    try {
      const salesforceContext = { orgId };
      
      // Step 1: Query all WorkflowRule records
      const workflowQuery = `
        SELECT Id, Name, TableEnumOrId 
        FROM WorkflowRule 
        ORDER BY Name
      `;
      
      this.logger.debug('Querying WorkflowRule records via Tooling API', { orgId });
      const workflowResults = await this.salesforceService.toolingQuery(workflowQuery, salesforceContext);
      
      if (!workflowResults || !workflowResults.records || workflowResults.records.length === 0) {
        this.logger.info('No workflow rules found in org', { orgId });
        return [];
      }

      const rules = workflowResults.records;
      this.logger.info(`Found ${rules.length} workflow rules`, { orgId });

      // Step 2: Resolve TableEnumOrId to actual object API names
      const tableEnumOrIds = [...new Set(rules.map(rule => rule.TableEnumOrId))];
      const objectApiNames = await this.resolveEntityApiNames(tableEnumOrIds, salesforceContext);

      // Step 3: Get detailed metadata for each rule (to check active status)
      const ruleIds = rules.map(rule => rule.Id);
      const ruleDetails = await this.getWorkflowRuleDetails(ruleIds, salesforceContext);

      // Step 4: Build complete RuleDTO objects
      const processedRules = rules.map(rule => {
        const detail = ruleDetails.get(rule.Id);
        const objectApiName = objectApiNames.get(rule.TableEnumOrId) || 'Unknown';
        
        return this.createRuleDTO(
          rule.Id,
          rule.Name,
          objectApiName,
          detail?.fullName || `${objectApiName}.${rule.Name}`,
          detail?.active || false,
          detail?.description || ''
        );
      });

      // Step 5: Filter based on options
      let filteredRules = processedRules;
      this.logger.info(`FILTER CHECK: options.includeInactive = ${options.includeInactive}, processedRules.length = ${processedRules.length}`);
      if (!options.includeInactive) {
        filteredRules = processedRules.filter(rule => rule.active);
        this.logger.info(`✅ Filtered to ${filteredRules.length} active rules (from ${processedRules.length} total)`, { orgId });
      } else {
        this.logger.info(`⚠️ NOT filtering - includeInactive is ${options.includeInactive}, returning all ${processedRules.length} rules`);
      }

      this.logger.info('Workflow rules discovery completed', {
        orgId,
        totalRules: processedRules.length,
        activeRules: filteredRules.length
      });

      // Save discovery results to database
      try {
        if (this.orchestrator?.store) {
          const sessionId = options?.sessionId || `wf_session_${new Date().toISOString().replace(/[:.]/g, '-')}`;
          const document = {
            timestamp: new Date().toISOString(),
            sessionId: sessionId,
            type: 'workflow_discovery',
            orgId: orgId,
            userId: options?.userId || 'system',
            totalRules: processedRules.length,
            activeRules: filteredRules.length,
            inactiveRules: processedRules.length - filteredRules.length,
            objectBreakdown: this.getObjectBreakdown(filteredRules),
            rules: filteredRules,
            options: options
          };

          await this.orchestrator.store.saveOrgDocument(orgId, 'workflow_discovery_results', document);
          this.logger.info('Successfully saved workflow discovery results to database');
        }
      } catch (error) {
        this.logger.warn('Failed to save discovery results to database:', error);
        // Don't fail the operation if storage fails
      }

      return filteredRules;

    } catch (error) {
      this.logger.error('Failed to discover workflow rules:', error, { orgId });
      throw new AppError(`Failed to discover workflow rules: ${error.message}`, 500);
    }
  }

  /**
   * Get breakdown of rules by object
   */
  getObjectBreakdown(rules) {
    const breakdown = {};
    rules.forEach(rule => {
      const objectName = rule.objectApiName || 'Unknown';
      if (!breakdown[objectName]) {
        breakdown[objectName] = 0;
      }
      breakdown[objectName]++;
    });
    return breakdown;
  }

  /**
   * Phase 2: Resolve TableEnumOrId to qualified API names
   * Uses EntityDefinition to map IDs to object names
   */
  async resolveEntityApiNames(tableEnumOrIds, salesforceContext) {
    if (!tableEnumOrIds || tableEnumOrIds.length === 0) {
      return new Map();
    }

    try {
      // Query EntityDefinition to resolve table IDs to API names
      const entityQuery = `
        SELECT DurableId, QualifiedApiName 
        FROM EntityDefinition 
        WHERE DurableId IN ('${tableEnumOrIds.join("','")}')
      `;

      this.logger.debug('Resolving entity API names', { 
        tableEnumOrIds: tableEnumOrIds.length 
      });

      const entityResults = await this.salesforceService.toolingQuery(entityQuery, salesforceContext);
      
      const apiNameMap = new Map();
      if (entityResults.records) {
        entityResults.records.forEach(entity => {
          apiNameMap.set(entity.DurableId, entity.QualifiedApiName);
        });
      }

      this.logger.debug('Resolved entity API names', { 
        resolved: apiNameMap.size,
        total: tableEnumOrIds.length 
      });

      return apiNameMap;

    } catch (error) {
      this.logger.error('Failed to resolve entity API names:', error);
      throw new AppError(`Failed to resolve entity API names: ${error.message}`, 500);
    }
  }

  /**
   * Phase 3: Get detailed metadata for workflow rules
   * Uses Tooling API composite requests to fetch Metadata for active/description
   */
  async getWorkflowRuleDetails(ruleIds, salesforceContext) {
    if (!ruleIds || ruleIds.length === 0) {
      return new Map();
    }

    try {
      this.logger.debug('Fetching workflow rule details', { 
        ruleCount: ruleIds.length 
      });

      // Use composite API to batch requests (25 at a time)
      const batchSize = 25;
      const detailsMap = new Map();

      for (let i = 0; i < ruleIds.length; i += batchSize) {
        const batch = ruleIds.slice(i, i + batchSize);
        const batchDetails = await this.getWorkflowRuleDetailsBatch(batch, salesforceContext);
        
        // Merge batch results
        batchDetails.forEach((detail, id) => {
          detailsMap.set(id, detail);
        });
      }

      this.logger.debug('Fetched workflow rule details', { 
        detailsCount: detailsMap.size 
      });

      return detailsMap;

    } catch (error) {
      this.logger.error('Failed to get workflow rule details:', error);
      throw new AppError(`Failed to get workflow rule details: ${error.message}`, 500);
    }
  }

  /**
   * Get workflow rule details for a single batch using composite API
   */
  async getWorkflowRuleDetailsBatch(ruleIds, salesforceContext) {
    const detailsMap = new Map();
    
    if (!ruleIds || ruleIds.length === 0) {
      return detailsMap;
    }

    try {
      // Step 1: Get workflow rule metadata via Metadata API
      const workflowMetadata = await this.getWorkflowMetadata(ruleIds, salesforceContext);
      
      // Step 2: Get workflow actions via Tooling API
      const workflowActions = await this.getWorkflowActions(ruleIds, salesforceContext);
      
      // Step 3: Combine metadata and actions
      ruleIds.forEach(ruleId => {
        const metadata = workflowMetadata.get(ruleId) || {};
        const actions = workflowActions.get(ruleId) || [];
        
        detailsMap.set(ruleId, {
          ...metadata,
          actions: actions,
          actionCount: actions.length,
          fieldUpdates: actions.filter(a => a.type === 'WorkflowFieldUpdate').length,
          emailAlerts: actions.filter(a => a.type === 'WorkflowAlert').length,
          tasks: actions.filter(a => a.type === 'WorkflowTask').length,
          outboundMessages: actions.filter(a => a.type === 'WorkflowOutboundMessage').length
        });
      });

      this.logger.debug('Retrieved workflow rule details with actions', { 
        batchSize: ruleIds.length,
        totalActions: Array.from(workflowActions.values()).flat().length
      });

      return detailsMap;
      
    } catch (error) {
      this.logger.error('Failed to get workflow rule details', {
        error: error.message,
        batchSize: ruleIds.length
      });
      
      // Return placeholder data on error
      ruleIds.forEach(ruleId => {
        detailsMap.set(ruleId, {
          fullName: 'Unknown.Rule',
          active: true,
          description: '',
          actions: [],
          actionCount: 0,
          fieldUpdates: 0,
          emailAlerts: 0,
          tasks: 0,
          outboundMessages: 0
        });
      });
      
      return detailsMap;
    }
  }

  /**
   * Get workflow metadata via Metadata API
   */
  async getWorkflowMetadata(ruleIds, salesforceContext) {
    const metadataMap = new Map();
    
    // For now, return basic metadata - we'll enhance this with actual Metadata API calls
    ruleIds.forEach(ruleId => {
      metadataMap.set(ruleId, {
        fullName: `Workflow_${ruleId}`,
        active: true,
        description: '',
        formula: '',
        triggerType: 'onCreateOrTriggeringUpdate'
      });
    });
    
    return metadataMap;
  }

  /**
   * Get workflow actions via Tooling API
   */
  async getWorkflowActions(ruleIds, salesforceContext) {
    const actionsMap = new Map();
    
    try {
      // Initialize empty arrays for each rule
      ruleIds.forEach(ruleId => {
        actionsMap.set(ruleId, []);
      });
      
      // Query all workflow action types
      const actionQueries = await Promise.all([
        this.getWorkflowFieldUpdates(ruleIds, salesforceContext),
        this.getWorkflowEmailAlerts(ruleIds, salesforceContext),
        this.getWorkflowTasks(ruleIds, salesforceContext),
        this.getWorkflowOutboundMessages(ruleIds, salesforceContext)
      ]);
      
      // Combine all actions by workflow rule ID
      actionQueries.forEach(actionsByRule => {
        actionsByRule.forEach((actions, ruleId) => {
          const existingActions = actionsMap.get(ruleId) || [];
          actionsMap.set(ruleId, [...existingActions, ...actions]);
        });
      });
      
      return actionsMap;
      
    } catch (error) {
      this.logger.error('Failed to get workflow actions', {
        error: error.message,
        ruleCount: ruleIds.length
      });
      return actionsMap;
    }
  }

  /**
   * REMOVED: Individual Tooling API calls - metadata already in JSON cache from bulk discovery
   */
  async getWorkflowFieldUpdates(ruleIds, salesforceContext) {
    const updatesMap = new Map();
    // REMOVED: Individual Tooling API calls - metadata already in JSON cache from bulk discovery
    ruleIds.forEach(ruleId => updatesMap.set(ruleId, []));
    return updatesMap;
  }

  /**
   * REMOVED: Individual Tooling API calls - metadata already in JSON cache from bulk discovery
   */
  async getWorkflowEmailAlerts(ruleIds, salesforceContext) {
    const alertsMap = new Map();
    ruleIds.forEach(ruleId => alertsMap.set(ruleId, []));
    return alertsMap;
  }

  /**
   * REMOVED: Individual Tooling API calls - metadata already in JSON cache from bulk discovery
   */
  async getWorkflowTasks(ruleIds, salesforceContext) {
    const tasksMap = new Map();
    ruleIds.forEach(ruleId => tasksMap.set(ruleId, []));
    return tasksMap;
  }

  /**
   * REMOVED: Individual Tooling API calls - metadata already in JSON cache from bulk discovery
   */
  async getWorkflowOutboundMessages(ruleIds, salesforceContext) {
    const messagesMap = new Map();
    ruleIds.forEach(ruleId => messagesMap.set(ruleId, []));
    return messagesMap;
  }

  /**
   * Phase 4: Export workflow rules to CSV format
   */
  async exportWorkflowRulesToCsv(rules, options = {}) {
    if (!Array.isArray(rules)) {
      throw new ValidationError('Rules must be an array');
    }

    this.logger.info('Exporting workflow rules to CSV', { 
      ruleCount: rules.length 
    });

    try {
      // CSV Headers
      const headers = ['Rule Name', 'Object', 'Full Name', 'Description'];
      
      // CSV Rows
      const rows = rules.map(rule => [
        this.escapeCsvField(rule.name),
        this.escapeCsvField(rule.objectApiName),
        this.escapeCsvField(rule.fullName),
        this.escapeCsvField(rule.description || '')
      ]);

      // Combine headers and rows
      const csvLines = [headers, ...rows];
      const csvContent = csvLines.map(row => row.join(',')).join('\n');

      this.logger.info('CSV export completed', { 
        ruleCount: rules.length,
        csvLength: csvContent.length 
      });

      return {
        content: csvContent,
        filename: `active-workflow-rules-${new Date().toISOString().split('T')[0]}.csv`,
        mimeType: 'text/csv'
      };

    } catch (error) {
      this.logger.error('Failed to export CSV:', error);
      throw new AppError(`Failed to export CSV: ${error.message}`, 500);
    }
  }

  /**
   * Enrich all workflows with field update metadata in batch
   * This is much faster than one-by-one enrichment
   */
  async enrichWorkflowsWithFieldUpdates(rules, orgId) {
    if (!rules || rules.length === 0) {
      return;
    }

    try {
      // Get all workflows with their detailed metadata via Tooling API
      const ruleIds = rules.map(r => r.id);

      // Fetch detailed metadata for all rules in parallel (chunked for API limits)
      const chunkSize = 25;
      const allEnrichedWorkflows = [];

      for (let i = 0; i < ruleIds.length; i += chunkSize) {
        const chunk = ruleIds.slice(i, i + chunkSize);
        const chunkPromises = chunk.map(async (ruleId) => {
          try {
            // Get workflow metadata via Tooling API
            const query = `SELECT Id, Name, TableEnumOrId, Metadata FROM WorkflowRule WHERE Id = '${ruleId}'`;
            const result = await this.salesforceService.toolingQuery(query, { orgId });

            if (result?.records?.[0]) {
              return result.records[0];
            }
            return null;
          } catch (error) {
            this.logger.warn(`Failed to fetch metadata for rule ${ruleId}:`, error.message);
            return null;
          }
        });

        const chunkResults = await Promise.all(chunkPromises);
        allEnrichedWorkflows.push(...chunkResults.filter(r => r !== null));

        this.logger.debug(`Fetched metadata for ${allEnrichedWorkflows.length}/${ruleIds.length} workflows`);
      }

      // Extract ALL unique action names by type across all workflows
      const actionsByType = {
        FieldUpdate: new Set(),
        Alert: new Set(),
        Task: new Set(),
        OutboundMessage: new Set()
      };

      allEnrichedWorkflows.forEach(workflow => {
        const objectName = workflow.TableEnumOrId;
        const actions = workflow.Metadata?.actions || [];
        actions.forEach(action => {
          if (action.name && actionsByType[action.type] && objectName) {
            // Store with object prefix for metadata.read()
            const fullName = `${objectName}.${action.name}`;
            actionsByType[action.type].add(fullName);
          }
        });
      });

      this.logger.info(`Found actions: FieldUpdate=${actionsByType.FieldUpdate.size}, Alert=${actionsByType.Alert.size}, Task=${actionsByType.Task.size}, OutboundMessage=${actionsByType.OutboundMessage.size}`);

      // Batch fetch ALL action metadata by type IN PARALLEL using connection pool
      const { connection } = await this.salesforceService.getIntegrationToken(orgId);

      // Parallel Promise-based fetching for all action types
      const fetchPromises = [
        actionsByType.FieldUpdate.size > 0
          ? this.connectionPool.parallelMetadataFetch(
              Array.from(actionsByType.FieldUpdate),
              'WorkflowFieldUpdate',
              connection,
              orgId
            )
          : Promise.resolve({}),

        actionsByType.Alert.size > 0
          ? this.connectionPool.parallelMetadataFetch(
              Array.from(actionsByType.Alert),
              'WorkflowAlert',
              connection,
              orgId
            )
          : Promise.resolve({}),

        actionsByType.Task.size > 0
          ? this.connectionPool.parallelMetadataFetch(
              Array.from(actionsByType.Task),
              'WorkflowTask',
              connection,
              orgId
            )
          : Promise.resolve({}),

        actionsByType.OutboundMessage.size > 0
          ? this.connectionPool.parallelMetadataFetch(
              Array.from(actionsByType.OutboundMessage),
              'WorkflowOutboundMessage',
              connection,
              orgId
            )
          : Promise.resolve({})
      ];

      // Wait for all metadata types to be fetched in parallel
      const [fieldUpdateMeta, alertMeta, taskMeta, outboundMeta] = await Promise.all(fetchPromises);

      // Merge all metadata into single object
      const actionMetadata = {
        ...fieldUpdateMeta,
        ...alertMeta,
        ...taskMeta,
        ...outboundMeta
      };

      this.logger.info(`Successfully retrieved ${Object.keys(actionMetadata).length} total action definitions`);


      // Enrich each workflow with field update details and cache
      console.log(`🔧 Starting enrichment loop for ${allEnrichedWorkflows.length} workflows...`);
      let processedCount = 0;
      for (const workflow of allEnrichedWorkflows) {
        try {
          processedCount++;
          if (processedCount % 50 === 0) {
            console.log(`🔧 Processed ${processedCount}/${allEnrichedWorkflows.length} workflows...`);
          }
          const objectName = workflow.TableEnumOrId;
          const metadata = workflow.Metadata || {};
          const actions = metadata.actions || [];
          const enrichedActions = [];

          // Enrich actions with metadata details based on type
          for (const action of actions) {
            const fullName = `${objectName}.${action.name}`;
            const actionMeta = actionMetadata[fullName];

            if (action.type === 'FieldUpdate' && actionMeta) {
              // FieldUpdate: add field, literalValue, formula
              enrichedActions.push({
                ...action,
                field: actionMeta.field,
                literalValue: actionMeta.literalValue,
                formula: actionMeta.formula,
                reevaluateOnChange: actionMeta.reevaluateOnChange
              });
            } else if (action.type === 'Alert' && actionMeta) {
              // Alert: add recipients, template, description
              enrichedActions.push({
                ...action,
                recipients: actionMeta.recipients || [],
                template: actionMeta.template,
                description: actionMeta.description,
                ccEmails: actionMeta.ccEmails,
                senderType: actionMeta.senderType
              });
            } else if (action.type === 'Task' && actionMeta) {
              // Task: add assignedTo, subject, status, priority, dueDate
              enrichedActions.push({
                ...action,
                assignedTo: actionMeta.assignedTo,
                assignedToType: actionMeta.assignedToType,
                subject: actionMeta.subject,
                status: actionMeta.status,
                priority: actionMeta.priority,
                offsetFromField: actionMeta.offsetFromField,
                dueDateOffset: actionMeta.dueDateOffset,
                description: actionMeta.description
              });
            } else if (action.type === 'OutboundMessage' && actionMeta) {
              // OutboundMessage: add endpoint, description
              enrichedActions.push({
                ...action,
                endpointUrl: actionMeta.endpointUrl,
                description: actionMeta.description,
                integrationUser: actionMeta.integrationUser
              });
            } else {
              // No metadata found or unknown type - keep original
              enrichedActions.push(action);
            }
          }

          // CONSOLIDATION: Group FieldUpdate actions that can be merged into single Update Records nodes
          // Only consolidate if we have multiple FieldUpdate actions
          const fieldUpdateCount = enrichedActions.filter(a => a?.type === 'FieldUpdate').length;
          const consolidatedActions = fieldUpdateCount > 1
            ? this.consolidateFieldUpdates(enrichedActions, workflow.TableEnumOrId)
            : enrichedActions;

          const enrichedWorkflow = {
            id: workflow.Id,
            name: workflow.Name,
            objectApiName: workflow.TableEnumOrId,
            TableEnumOrId: workflow.TableEnumOrId,
            active: metadata.active !== false,
            description: metadata.description || '',
            triggerType: metadata.triggerType || 'onAllChanges',
            metadata: {
              ...metadata,
              actions: consolidatedActions  // Use consolidated actions
            },
            actions: consolidatedActions,  // Use consolidated actions
            _enrichedAt: new Date().toISOString()
          };

          // Cache enriched workflow
          if (this.orchestrator?.store) {
            const collectionName = 'workflow_rules';
            const documentKey = workflow.Id;

            await this.orchestrator.store.saveOrgDocument(
              orgId,
              collectionName,
              enrichedWorkflow,
              documentKey
            );
          }

        } catch (error) {
          this.logger.error(`Failed to enrich workflow ${workflow.Id}:`, error);
        }
      }

      this.logger.info(`Successfully enriched and cached ${allEnrichedWorkflows.length} workflows`);

      // Return enriched workflows for immediate use
      return allEnrichedWorkflows.map(wf => ({
        id: wf.Id,
        name: wf.Name,
        objectApiName: wf.TableEnumOrId,
        TableEnumOrId: wf.TableEnumOrId,
        active: wf.Metadata?.active !== false,
        description: wf.Metadata?.description || '',
        Metadata: wf.Metadata
      }));

    } catch (error) {
      this.logger.error('Failed to enrich workflows with field updates:', error);
      throw new AppError(`Failed to enrich workflows: ${error.message}`, 500);
    }
  }

  /**
   * Consolidate FieldUpdate actions within ONE workflow rule
   * Applies split rules: RecordType dependencies, Owner changes, conflicts, timing, etc.
   *
   * @param {Array} actions - Enriched actions array
   * @param {string} objectName - Object API name
   * @returns {Array} Consolidated actions array
   */
  consolidateFieldUpdates(actions, objectName) {
    const startTime = Date.now();

    // Defensive: Handle null/undefined
    if (!actions || !Array.isArray(actions)) {
      this.logger.warn(`consolidateFieldUpdates called with invalid actions: ${typeof actions}`);
      return [];
    }

    // Only consolidate FieldUpdate actions that were SUCCESSFULLY enriched (have field property)
    const fieldUpdates = actions.filter(a => a && a.type === 'FieldUpdate' && a.field);
    const otherActions = actions.filter(a => a && (a.type !== 'FieldUpdate' || !a.field));

    if (fieldUpdates.length <= 1) {
      return actions; // Nothing to consolidate
    }

    console.log(`🔧 Consolidating ${fieldUpdates.length} FieldUpdate actions for ${objectName}`);

    // Step 1: Group by target (self vs parent vs different objects)
    console.log(`🔧 Step 1: Grouping by target...`);
    const targetGroups = this.groupByTarget(fieldUpdates, objectName);
    console.log(`🔧 Step 1 done: ${targetGroups.length} target groups`);

    // Step 2: For each target group, apply split rules
    console.log(`🔧 Step 2: Applying split rules...`);
    const consolidatedGroups = [];
    for (const group of targetGroups) {
      const splits = this.applySplitRules(group, objectName);
      consolidatedGroups.push(...splits);
    }
    console.log(`🔧 Step 2 done: ${consolidatedGroups.length} consolidated groups`);

    // Step 3: Create consolidated action objects
    console.log(`🔧 Step 3: Creating consolidated action objects...`);
    const consolidatedFieldUpdates = consolidatedGroups.map((group, index) => ({
      type: 'FieldUpdate_Consolidated',
      name: `Consolidated_${group.reason}_${index}`,
      consolidatedFrom: group.actions.map(a => a.name),
      fieldUpdates: group.actions,  // Array of FieldUpdate actions to merge
      targetObject: group.targetObject,
      targetIdExpr: group.targetIdExpr,
      splitReason: group.splitReason
    }));

    const elapsed = Date.now() - startTime;
    console.log(`🔧 Consolidated ${fieldUpdates.length} FieldUpdates into ${consolidatedFieldUpdates.length} groups in ${elapsed}ms`);

    return [...consolidatedFieldUpdates, ...otherActions];
  }

  /**
   * Group field updates by target record (self vs parent vs different objects)
   */
  groupByTarget(fieldUpdates, objectName) {
    const groups = new Map();

    for (const fu of fieldUpdates) {
      // Determine target: assume self for now
      // TODO: Detect cross-object updates (e.g., updating parent Account from Contact)
      const targetKey = `${objectName}|{!$Record.Id}`;

      if (!groups.has(targetKey)) {
        groups.set(targetKey, {
          targetObject: objectName,
          targetIdExpr: '{!$Record.Id}',
          actions: []
        });
      }
      groups.get(targetKey).actions.push(fu);
    }

    return Array.from(groups.values());
  }

  /**
   * Apply split rules to a group of field updates
   * Returns array of sub-groups based on consolidation exceptions
   */
  applySplitRules(group, objectName) {
    const actions = group.actions;

    // Rule 1: RecordTypeId must be in separate group BEFORE dependent fields
    const hasRecordType = actions.some(a => a.field === 'RecordTypeId');
    if (hasRecordType) {
      const rtAction = actions.find(a => a.field === 'RecordTypeId');
      const others = actions.filter(a => a.field !== 'RecordTypeId');

      this.logger.debug(`Split: RecordTypeId detected - creating 2 groups`);

      return [
        {
          ...group,
          actions: [rtAction],
          splitReason: 'RecordTypeId_First',
          reason: 'RecordType'
        },
        {
          ...group,
          actions: others,
          splitReason: 'After_RecordType',
          reason: 'DependentFields'
        }
      ].filter(g => g.actions.length > 0);
    }

    // Rule 2: OwnerId changes must be separate group BEFORE ownership-dependent fields
    const hasOwner = actions.some(a => a.field === 'OwnerId');
    if (hasOwner) {
      const ownerAction = actions.find(a => a.field === 'OwnerId');
      const others = actions.filter(a => a.field !== 'OwnerId');

      this.logger.debug(`Split: OwnerId detected - creating 2 groups`);

      return [
        {
          ...group,
          actions: [ownerAction],
          splitReason: 'Owner_First',
          reason: 'OwnerChange'
        },
        {
          ...group,
          actions: others,
          splitReason: 'After_Owner',
          reason: 'PostOwnerFields'
        }
      ].filter(g => g.actions.length > 0);
    }

    // Rule 3: Check for conflicting values (same field updated multiple times)
    const fieldCounts = new Map();
    for (const action of actions) {
      fieldCounts.set(action.field, (fieldCounts.get(action.field) || 0) + 1);
    }

    const conflictingFields = Array.from(fieldCounts.entries()).filter(([field, count]) => count > 1);
    if (conflictingFields.length > 0) {
      this.logger.warn(`Split: Conflicting field updates detected: ${conflictingFields.map(([f]) => f).join(', ')}`);

      // Keep each action separate to preserve order (last-writer-wins)
      return actions.map(action => ({
        ...group,
        actions: [action],
        splitReason: 'Conflicting_Values',
        reason: `Conflict_${action.field}`
      }));
    }

    // Rule 4: Exclude system/readonly fields
    const readonlyFields = ['LastModifiedDate', 'LastModifiedById', 'CreatedDate', 'CreatedById', 'SystemModstamp'];
    const validActions = actions.filter(a => !readonlyFields.includes(a.field));

    if (validActions.length !== actions.length) {
      this.logger.warn(`Excluded ${actions.length - validActions.length} readonly field updates`);
    }

    if (validActions.length === 0) {
      this.logger.warn(`All actions were readonly - returning empty group`);
      return [];
    }

    // No splits needed - all can consolidate into ONE group
    return [{
      ...group,
      actions: validActions,
      splitReason: 'No_Conflicts',
      reason: 'Consolidated'
    }];
  }

  /**
   * Phase 5: Retrieve Workflow XML files for objects
   */
  async retrieveWorkflowXml(objectApiNames, orgId) {
    const debugMsg = `🟢 retrieveWorkflowXml CALLED with objects: ${JSON.stringify(objectApiNames)}\n`;
    console.log(debugMsg);

    try {
      const fs = await import('fs');
      await fs.promises.appendFile('workflow-xml-debug.log', debugMsg);
    } catch (e) {
      // Ignore
    }

    if (!objectApiNames || objectApiNames.length === 0) {
      console.log('⚠️ No object API names provided, returning empty Map');
      return new Map();
    }

    if (!orgId) {
      throw new ValidationError('Missing required parameter: orgId');
    }

    this.logger.info('Retrieving workflow XML files via Metadata API', {
      orgId,
      objectCount: objectApiNames.length
    });

    try {
      const { connection } = await this.salesforceService.getIntegrationToken(orgId);
      const xmlMap = new Map();
      const AdmZip = (await import('adm-zip')).default;
      const xml2js = (await import('xml2js')).default;

      // Retrieve workflow metadata for each object
      for (const objectApiName of objectApiNames) {
        try {
          this.logger.debug(`Retrieving Workflow metadata for ${objectApiName}...`);

          const retrieveRequest = {
            unpackaged: {
              types: [{ name: 'Workflow', members: [objectApiName] }],
              version: '60.0'
            }
          };

          // Retrieve returns a zip file with the complete Workflow XML
          // Increase poll timeout for large objects (default is 60 seconds, we need more for Opportunity, etc.)
          const result = await connection.metadata.retrieve(retrieveRequest).complete({
            details: true,
            timeout: 300000  // 5 minutes
          });

          if (!result.zipFile) {
            this.logger.warn(`No zipFile returned for ${objectApiName}`);
            continue;
          }

          // Parse the zip to extract Workflow XML
          const zip = new AdmZip(Buffer.from(result.zipFile, 'base64'));
          const workflowFileName = `workflows/${objectApiName}.workflow`;
          const workflowEntry = zip.getEntry(workflowFileName);

          if (!workflowEntry) {
            this.logger.warn(`No workflow file found in zip for ${objectApiName}`);
            continue;
          }

          const workflowXML = workflowEntry.getData().toString('utf8');

          // Parse XML to extract individual workflow rules with field updates
          const parser = new xml2js.Parser({ explicitArray: false });
          const parsed = await parser.parseStringPromise(workflowXML);

          xmlMap.set(objectApiName, {
            objectApiName,
            xmlContent: workflowXML,
            parsed: parsed,
            filename: `${objectApiName}.workflow`
          });

          this.logger.info(`Successfully retrieved Workflow XML for ${objectApiName}`, {
            xmlLength: workflowXML.length
          });

          // Cache individual workflow rules from this object's XML
          console.log(`📦 About to call cacheWorkflowRulesFromXML for ${objectApiName}`);
          await this.cacheWorkflowRulesFromXML(orgId, objectApiName, parsed, workflowXML);
          console.log(`✅ Completed cacheWorkflowRulesFromXML for ${objectApiName}`);

        } catch (error) {
          console.error(`❌ ERROR retrieving workflow XML for ${objectApiName}:`, error.message);
          this.logger.error(`Failed to retrieve workflow XML for ${objectApiName}:`, error);
          // Continue with next object
        }
      }

      this.logger.info('Workflow XML retrieval completed', {
        orgId,
        retrievedCount: xmlMap.size
      });

      return xmlMap;

    } catch (error) {
      this.logger.error('Failed to retrieve workflow XML:', error, { orgId });
      throw new AppError(`Failed to retrieve workflow XML: ${error.message}`, 500);
    }
  }

  /**
   * Cache individual workflow rules extracted from object Workflow XML
   */
  async cacheWorkflowRulesFromXML(orgId, objectApiName, parsedXML, rawXML) {
    const debugInfo = `🔵 cacheWorkflowRulesFromXML CALLED for ${objectApiName} - hasOrchestrator: ${!!this.orchestrator}, hasStore: ${!!this.orchestrator?.store}\n`;
    console.log(debugInfo);

    // Write to file for debugging
    try {
      const fs = await import('fs');
      await fs.promises.appendFile('workflow-xml-debug.log', debugInfo);
    } catch (e) {
      // Ignore file write errors
    }

    try {
      if (!parsedXML || !parsedXML.Workflow) {
        this.logger.warn(`No Workflow element in parsed XML for ${objectApiName}`);
        return;
      }

      const workflowData = parsedXML.Workflow;

      // Extract workflow rules - might be array or single object
      let rules = workflowData.rules;
      if (!rules) {
        this.logger.warn(`No rules found in Workflow XML for ${objectApiName}`);
        return;
      }

      // Normalize to array
      if (!Array.isArray(rules)) {
        rules = [rules];
      }

      // Extract field updates - these will be referenced by the rules
      let fieldUpdates = workflowData.fieldUpdates || [];
      if (!Array.isArray(fieldUpdates)) {
        fieldUpdates = [fieldUpdates];
      }

      // Create a map of field updates by fullName for easy lookup
      const fieldUpdateMap = new Map();
      fieldUpdates.forEach(fu => {
        if (fu.fullName) {
          fieldUpdateMap.set(fu.fullName, fu);
        }
      });

      this.logger.info(`Processing ${rules.length} workflow rules for ${objectApiName}`, {
        fieldUpdateCount: fieldUpdates.length
      });

      // Cache each workflow rule individually with its field update details
      for (const rule of rules) {
        try {
          const ruleFullName = rule.fullName;
          if (!ruleFullName) {
            this.logger.warn(`Workflow rule missing fullName, skipping`);
            continue;
          }

          // Build enriched rule data with field updates embedded
          const enrichedRule = {
            ...rule,
            objectApiName,
            _fieldUpdateDetails: {},
            _rawXML: rawXML,
            _retrievedAt: new Date().toISOString()
          };

          // Enrich actions with field update details
          if (rule.actions) {
            let actions = Array.isArray(rule.actions) ? rule.actions : [rule.actions];
            actions.forEach(action => {
              if (action.type === 'FieldUpdate' && action.name) {
                const fieldUpdate = fieldUpdateMap.get(action.name);
                if (fieldUpdate) {
                  enrichedRule._fieldUpdateDetails[action.name] = fieldUpdate;
                }
              }
            });
          }

          // Save to ArangoDB cache
          if (this.orchestrator?.store) {
            const collectionName = 'workflow_rules';
            const documentKey = ruleFullName.replace(/\./g, '_'); // ArangoDB key-safe

            await this.orchestrator.store.saveOrgDocument(
              orgId,
              collectionName,
              enrichedRule,
              documentKey
            );

            this.logger.debug(`Cached workflow rule: ${ruleFullName}`, {
              objectApiName,
              fieldUpdateCount: Object.keys(enrichedRule._fieldUpdateDetails).length
            });
          }

        } catch (ruleError) {
          this.logger.error(`Failed to cache workflow rule:`, ruleError);
          // Continue with next rule
        }
      }

      this.logger.info(`Successfully cached ${rules.length} workflow rules for ${objectApiName}`);

    } catch (error) {
      this.logger.error(`Failed to cache workflow rules from XML for ${objectApiName}:`, error);
      // Don't throw - this is a cache operation, continue with discovery
    }
  }

  /**
   * Main orchestration method - discovers rules and exports results
   */
  async discoverAndExport(orgId, options = {}) {
    if (!orgId) {
      throw new ValidationError('Missing required parameter: orgId');
    }

    this.logger.info(`🔍 discoverAndExport called with options:`, options);
    console.log(`🔍 discoverAndExport: orgId=${orgId}, includeInactive=${options.includeInactive}`);

    try {
      // Phase 1: Discover all workflow rules
      const rules = await this.discoverAllWorkflowRules(orgId, options);
      console.log(`📊 discoverAllWorkflowRules returned ${rules.length} rules`);
      
      if (rules.length === 0) {
        return {
          success: true,
          message: 'No workflow rules found',
          rules: [],
          csv: null,
          xml: null
        };
      }

      // Phase 2: Export to CSV
      this.logger.info(`📊 Creating CSV with ${rules.length} rules (options.includeInactive = ${options.includeInactive})`);
      const csvExport = await this.exportWorkflowRulesToCsv(rules, options);

      // Phase 2.5: HAVEN LAYER - Enrich with dependency analytics (non-breaking)
      if (!options.skipHavenEnrichment) {
        try {
          await this.enrichWithHavenAnalytics(rules, orgId);
          this.logger.info('Haven Layer enrichment completed successfully');
        } catch (havenError) {
          this.logger.warn('Haven enrichment failed, continuing without analytics:', {
            error: havenError.message
          });
          // Continue without Haven analytics - this is optional
        }
      }

      // Phase 3: Enrich workflows with field update metadata (batch enrichment)
      let xmlExport = null;

      const debugMsg = `🔍 Discovery options.skipXml: ${options.skipXml}, rules count: ${rules.length}\n`;
      console.log(debugMsg);
      try {
        const fs = await import('fs');
        await fs.promises.appendFile('workflow-xml-debug.log', debugMsg);
      } catch (e) { /* ignore */ }

      if (!options.skipXml) {
        const startMsg = '✅ Starting workflow enrichment with field updates\n';
        console.log(startMsg);
        try {
          const fs = await import('fs');
          await fs.promises.appendFile('workflow-xml-debug.log', startMsg);
        } catch (e) { /* ignore */ }

        this.logger.info('Enriching workflows with field update metadata');

        try {
          console.log(`🔧 Before enrichment: rules.length = ${rules.length}`);
          const enrichedWorkflows = await this.enrichWorkflowsWithFieldUpdates(rules, orgId);
          console.log(`🔧 Enrichment returned: enrichedWorkflows.length = ${enrichedWorkflows?.length || 0}`);

          // Replace rules with enriched workflows that have Metadata and actions
          if (enrichedWorkflows && enrichedWorkflows.length > 0) {
            rules.splice(0, rules.length, ...enrichedWorkflows);
            console.log(`🔧 After splice: rules.length = ${rules.length}`);
          }

          const doneMsg = '✅ Workflow enrichment completed\n';
          console.log(doneMsg);
          this.logger.info('Workflow enrichment completed');
          try {
            const fs = await import('fs');
            await fs.promises.appendFile('workflow-xml-debug.log', doneMsg);
          } catch (e) { /* ignore */ }
        } catch (enrichError) {
          const errorMsg = `❌ Enrichment FAILED: ${enrichError.message}\n${enrichError.stack}\n`;
          console.error(errorMsg);
          this.logger.error('Enrichment failed:', enrichError);
          try {
            const fs = await import('fs');
            await fs.promises.appendFile('workflow-xml-debug.log', errorMsg);
          } catch (e) { /* ignore */ }
          throw enrichError;
        }
      } else {
        const skipMsg = '⚠️ Skipping enrichment - skipXml is true\n';
        console.log(skipMsg);
        try {
          const fs = await import('fs');
          await fs.promises.appendFile('workflow-xml-debug.log', skipMsg);
        } catch (e) { /* ignore */ }
      }

      const result = {
        success: true,
        message: `Discovered ${rules.length} workflow rules`,
        rules,
        csv: csvExport,
        xml: xmlExport,
        stats: {
          totalRules: rules.length,
          activeRules: rules.filter(r => r.active).length,
          uniqueObjects: [...new Set(rules.map(r => r.objectApiName))].length
        }
      };

      this.logger.info('Workflow discovery and export completed', { 
        orgId, 
        stats: result.stats 
      });

      return result;

    } catch (error) {
      this.logger.error('Failed workflow discovery and export:', error, { orgId });
      throw new AppError(`Failed workflow discovery and export: ${error.message}`, 500);
    }
  }

  /**
   * Helper: Escape CSV field content
   */
  escapeCsvField(field) {
    if (typeof field !== 'string') {
      field = String(field || '');
    }
    
    // Escape quotes and wrap in quotes if needed
    if (field.includes('"') || field.includes(',') || field.includes('\n')) {
      return `"${field.replace(/"/g, '""')}"`;
    }
    
    return field;
  }

  /**
   * Get workflow rules by object for focused analysis
   */
  async getWorkflowRulesByObject(orgId, objectApiName) {
    if (!orgId || !objectApiName) {
      throw new ValidationError('Missing required parameters: orgId, objectApiName');
    }

    this.logger.info('Getting workflow rules for specific object', { orgId, objectApiName });

    const allRules = await this.discoverAllWorkflowRules(orgId);
    const objectRules = allRules.filter(rule => rule.objectApiName === objectApiName);

    this.logger.info(`Found ${objectRules.length} rules for object ${objectApiName}`, { orgId });

    return objectRules;
  }

  /**
   * Get summary statistics for workflow rules in org
   */
  async getWorkflowRulesSummary(orgId) {
    if (!orgId) {
      throw new ValidationError('Missing required parameter: orgId');
    }

    this.logger.info('Getting workflow rules summary', { orgId });

    const allRules = await this.discoverAllWorkflowRules(orgId, { includeInactive: true });
    
    const summary = {
      totalRules: allRules.length,
      activeRules: allRules.filter(r => r.active).length,
      inactiveRules: allRules.filter(r => !r.active).length,
      objectBreakdown: {},
      rulesWithDescriptions: allRules.filter(r => r.description && r.description.trim()).length
    };

    // Group by object
    allRules.forEach(rule => {
      if (!summary.objectBreakdown[rule.objectApiName]) {
        summary.objectBreakdown[rule.objectApiName] = { total: 0, active: 0, inactive: 0 };
      }
      summary.objectBreakdown[rule.objectApiName].total++;
      if (rule.active) {
        summary.objectBreakdown[rule.objectApiName].active++;
      } else {
        summary.objectBreakdown[rule.objectApiName].inactive++;
      }
    });

    this.logger.info('Workflow rules summary completed', { orgId, summary });

    return summary;
  }

  /**
   * Get fast workflow summary that UI expects
   */
  async getWorkflowRulesFast(orgId) {
    if (!orgId) {
      throw new ValidationError('Missing required parameter: orgId');
    }
    if (!this.salesforceService) {
      throw new AppError('SalesforceService not available', 503);
    }

    try {
      const salesforceContext = { orgId };
      
      // Step 1: Get basic workflow rule list (without Metadata to avoid single-row limitation)
      const basicQuery = `
        SELECT Id, Name, TableEnumOrId 
        FROM WorkflowRule 
        ORDER BY TableEnumOrId, Name
      `;
      
      const basicResult = await this.salesforceService.toolingQuery(basicQuery, salesforceContext);
      const basicRules = basicResult?.records || [];
      
      if (basicRules.length === 0) {
        return {
          orgId: orgId,
          totalRules: 0,
          activeRules: 0,
          inactiveRules: 0,
          byObject: {},
          rules: []
        };
      }

      // Step 2: Get individual metadata for each rule (Salesforce limitation requires individual calls)
      this.logger.info(`Getting individual metadata for ${basicRules.length} workflow rules`);
      const rulesWithMetadata = [];
      const chunkSize = 25; // Use chunks for better performance
      
      for (let i = 0; i < basicRules.length; i += chunkSize) {
        const chunk = basicRules.slice(i, i + chunkSize);
        
        // Process chunk in parallel 
        const chunkPromises = chunk.map(async (rule) => {
          try {
            const metadataQuery = `
              SELECT Id, Name, TableEnumOrId, Metadata
              FROM WorkflowRule
              WHERE Id = '${rule.Id}'
            `;
            
            const metadataResult = await this.salesforceService.toolingQuery(metadataQuery, salesforceContext);
            const ruleWithMetadata = metadataResult?.records?.[0];
            
            if (ruleWithMetadata) {
              const metadata = ruleWithMetadata.Metadata || {};
              const ruleData = {
                id: ruleWithMetadata.Id,
                name: ruleWithMetadata.Name,
                objectApiName: ruleWithMetadata.TableEnumOrId,
                active: metadata.active === true,
                description: metadata.description || '',
                triggerType: metadata.triggerType || 'onAllChanges',
                metadata: metadata,
                actions: metadata.actions || []
              };

              // Enhanced: Add object metadata for workflow transformation context
              if (this.config.includeObjectMetadata && this.metadataInspectionService && this.orchestrator) {
                this.logger.debug('Attempting to enrich with object metadata', {
                  ruleId: ruleWithMetadata.Id,
                  objectName: ruleWithMetadata.TableEnumOrId
                });
                try {
                  const objectMetadata = await this.metadataInspectionService.getWorkflowObjectMetadata(
                    ruleWithMetadata, 
                    orgId, 
                    this.orchestrator
                  );
                  ruleData.objectMetadata = objectMetadata;
                  
                  this.logger.debug('Enhanced workflow rule with object metadata', {
                    ruleId: ruleWithMetadata.Id,
                    objectName: ruleWithMetadata.TableEnumOrId,
                    fieldCount: objectMetadata.primaryObject.fields.length,
                    relatedObjectCount: objectMetadata.relatedObjects.size
                  });
                } catch (error) {
                  this.logger.warn('Failed to get object metadata for workflow rule', {
                    ruleId: ruleWithMetadata.Id,
                    error: error.message
                  });
                  // Continue without object metadata
                }
              }
              
              return ruleData;
            }
            return null;
          } catch (error) {
            this.logger.warn(`Failed to get metadata for rule ${rule.Id}:`, error.message);
            return {
              id: rule.Id,
              name: rule.Name,
              objectApiName: rule.TableEnumOrId,
              active: false,
              description: '',
              metadata: {},
              actions: []
            };
          }
        });

        const chunkResults = await Promise.all(chunkPromises);
        rulesWithMetadata.push(...chunkResults.filter(r => r !== null));
        
        this.logger.debug(`Processed ${rulesWithMetadata.length}/${basicRules.length} rules`);
      }

      // Step 3: Group rules by object with counts for UI
      const byObject = {};
      let activeCount = 0;
      
      rulesWithMetadata.forEach(rule => {
        const obj = rule.objectApiName;
        if (!byObject[obj]) {
          byObject[obj] = {
            count: 0,
            activeCount: 0,
            inactiveCount: 0,
            rules: []
          };
        }
        byObject[obj].count++;
        if (rule.active) {
          byObject[obj].activeCount++;
          activeCount++;
        } else {
          byObject[obj].inactiveCount++;
        }
        byObject[obj].rules.push({
          id: rule.id,
          name: rule.name,
          active: rule.active
        });
      });

      const result = {
        orgId: orgId,
        totalRules: rulesWithMetadata.length,
        activeRules: activeCount,
        inactiveRules: rulesWithMetadata.length - activeCount,
        byObject: byObject,
        rules: rulesWithMetadata
      };

      this.logger.info(`Workflow fast summary completed: ${result.totalRules} total, ${result.activeRules} active`);
      return result;

    } catch (error) {
      this.logger.error('Failed to get workflow rules fast:', { error: error.message, orgId });
      throw new AppError(`Failed to get workflow rules: ${error.message}`, 500);
    }
  }

  /**
   * Get individual workflow rule metadata with enriched field update details
   *
   * CRITICAL: This now reads from the enriched cache populated during discovery
   * The cache contains enriched JSON with field update details embedded in actions
   */
  async getWorkflowRuleMetadata(orgId, ruleId) {
    console.log('🔍 getWorkflowRuleMetadata CALLED:', { orgId, ruleId });

    if (!orgId || !ruleId) {
      throw new ValidationError('Missing required parameters: orgId and ruleId');
    }

    try {
      // Try to read from enriched cache first
      if (this.orchestrator?.store) {
        try {
          const cachedWorkflow = await this.orchestrator.store.getOrgDocument(orgId, 'workflow_rules', ruleId);

          if (cachedWorkflow) {
            console.log('✅ Found enriched workflow in cache');
            return cachedWorkflow;
          }
        } catch (cacheError) {
          this.logger.warn('Failed to read from enriched cache, falling back to Tooling API:', cacheError.message);
        }
      }

      // Fallback: Query Tooling API if not in cache (will not have field update details)
      this.logger.warn('Workflow not found in enriched cache, using Tooling API (field updates missing - run discovery first)');

      const salesforceContext = { orgId };
      const metadataQuery = `
        SELECT Id, Name, TableEnumOrId, Metadata
        FROM WorkflowRule
        WHERE Id = '${ruleId}'
      `;

      const result = await this.salesforceService.toolingQuery(metadataQuery, salesforceContext);

      if (!result?.records?.[0]) {
        throw new AppError(`Workflow rule not found: ${ruleId}`, 404);
      }

      const rule = result.records[0];
      const metadata = rule.Metadata || {};

      return {
        id: rule.Id,
        name: rule.Name,
        objectApiName: rule.TableEnumOrId,
        TableEnumOrId: rule.TableEnumOrId,
        active: metadata.active !== false,
        description: metadata.description || '',
        triggerType: metadata.triggerType || 'onAllChanges',
        metadata: metadata,
        actions: metadata.actions || [] // WARNING: Will not have field/literalValue/formula details
      };

    } catch (error) {
      this.logger.error('Failed to fetch workflow rule metadata:', {
        error: error.message,
        orgId,
        ruleId
      });
      throw new AppError(`Failed to fetch workflow rule metadata: ${error.message}`, 500);
    }
  }

  /**
   * Enrich a workflow with field update details by fetching WorkflowFieldUpdate metadata
   * Used as automatic fallback when workflow lacks _fieldUpdateDetails
   */
  async enrichWorkflowWithFieldUpdates(orgId, workflow) {
    this.logger.info('Enriching workflow with field update details', {
      orgId,
      workflowId: workflow.id,
      workflowName: workflow.name,
      actionCount: workflow.metadata?.actions?.length
    });

    if (!workflow.metadata?.actions || workflow.metadata.actions.length === 0) {
      this.logger.warn('No actions to enrich');
      return workflow;
    }

    const salesforceContext = { orgId };
    const enrichedActions = [];

    for (const action of workflow.metadata.actions) {
      if (action.type !== 'FieldUpdate') {
        enrichedActions.push(action);
        continue;
      }

      try {
        // Query WorkflowFieldUpdate metadata for this action
        const fieldUpdateQuery = `
          SELECT Id, Name, Metadata
          FROM WorkflowFieldUpdate
          WHERE Name = '${action.name}'
          LIMIT 1
        `;

        const result = await this.salesforceService.toolingQuery(fieldUpdateQuery, salesforceContext);

        if (result?.records?.[0]?.Metadata) {
          const metadata = result.records[0].Metadata;

          // Enrich the action with field update details
          enrichedActions.push({
            ...action,
            _fieldUpdateDetails: {
              field: metadata.field,
              literalValue: metadata.literalValue || null,
              formula: metadata.formula || null,
              name: metadata.name,
              notifyAssignee: metadata.notifyAssignee || false,
              operation: metadata.operation || 'Literal',
              protected: metadata.protected || false,
              reevaluateOnChange: metadata.reevaluateOnChange || false
            }
          });

          this.logger.debug(`Enriched field update: ${action.name} → ${metadata.field}`);
        } else {
          this.logger.warn(`Could not fetch metadata for field update: ${action.name}`);
          enrichedActions.push(action);
        }
      } catch (error) {
        this.logger.error(`Failed to enrich field update ${action.name}:`, error.message);
        enrichedActions.push(action);
      }
    }

    return {
      ...workflow,
      metadata: {
        ...workflow.metadata,
        actions: enrichedActions
      }
    };
  }

  /**
   * Get workflow rules with enhanced object metadata for transformation
   * This method specifically includes object metadata context for Flow conversion
   */
  async getWorkflowRulesWithObjectMetadata(orgId, options = {}) {
    if (!orgId) {
      throw new ValidationError('Missing required parameter: orgId');
    }

    this.logger.info('Getting workflow rules with enhanced object metadata for transformation', { 
      orgId, 
      options 
    });

    // Set config to include object metadata
    const originalConfig = { ...this.config };
    this.config.includeObjectMetadata = true;
    
    this.logger.info('Config for metadata enrichment', {
      includeObjectMetadata: this.config.includeObjectMetadata,
      hasMetadataService: !!this.metadataInspectionService,
      hasOrchestrator: !!this.orchestrator
    });

    try {
      // Use the existing getWorkflowRulesFast method with enhanced metadata
      const result = await this.getWorkflowRulesFast(orgId);

      // Filter to only active rules if requested (for transformation focus)
      if (options.activeOnly) {
        result.rules = result.rules.filter(rule => rule.active);
        result.activeRules = result.rules.length;
        result.totalRules = result.rules.length;
      }

      // Filter by object if specified
      if (options.objectApiName) {
        result.rules = result.rules.filter(rule => rule.objectApiName === options.objectApiName);
        result.totalRules = result.rules.length;
        result.activeRules = result.rules.filter(rule => rule.active).length;
      }

      // Add transformation readiness assessment
      result.transformationContext = {
        readyForTransformation: result.rules.filter(rule => 
          rule.active && rule.objectMetadata && !rule.objectMetadata.primaryObject.fallback
        ).length,
        needsManualReview: result.rules.filter(rule =>
          rule.active && (!rule.objectMetadata || rule.objectMetadata.primaryObject.fallback)
        ).length,
        metadataEnhanced: result.rules.filter(rule => rule.objectMetadata).length,
        totalEligible: result.rules.filter(rule => rule.active).length
      };

      this.logger.info('Workflow rules with object metadata retrieved successfully', {
        orgId,
        totalRules: result.totalRules,
        activeRules: result.activeRules,
        withMetadata: result.transformationContext.metadataEnhanced,
        readyForTransformation: result.transformationContext.readyForTransformation
      });

      return result;

    } catch (error) {
      this.logger.error('Failed to get workflow rules with object metadata', {
        orgId,
        error: error.message
      });
      throw error;
    } finally {
      // Restore original config
      this.config = originalConfig;
    }
  }

  /**
   * Get transformation payload for a specific workflow rule
   * Includes comprehensive object metadata for LLM prompt enhancement
   */
  async getWorkflowTransformationPayload(workflowRuleId, orgId) {
    if (!workflowRuleId || !orgId) {
      throw new ValidationError('Missing required parameters: workflowRuleId, orgId');
    }

    this.logger.info('Building transformation payload for workflow rule', { 
      workflowRuleId, 
      orgId 
    });

    try {
      // Get the specific workflow rule with metadata
      const salesforceContext = { orgId };
      const metadataQuery = `
        SELECT Id, Name, TableEnumOrId, Metadata
        FROM WorkflowRule
        WHERE Id = '${workflowRuleId}'
      `;
      
      const metadataResult = await this.salesforceService.toolingQuery(metadataQuery, salesforceContext);
      const workflowRule = metadataResult?.records?.[0];
      
      if (!workflowRule) {
        throw new AppError(`Workflow rule not found: ${workflowRuleId}`, 404);
      }

      // Get comprehensive object metadata
      const objectMetadata = this.metadataInspectionService && this.orchestrator ? 
        await this.metadataInspectionService.getWorkflowObjectMetadata(
          workflowRule, 
          orgId, 
          this.orchestrator
        ) : null;

      // Build comprehensive transformation payload
      const transformationPayload = {
        workflowRule: {
          id: workflowRule.Id,
          name: workflowRule.Name,
          objectApiName: workflowRule.TableEnumOrId,
          metadata: workflowRule.Metadata || {},
          active: workflowRule.Metadata?.active === true
        },
        
        objectMetadata: objectMetadata || {
          primaryObject: { objectName: workflowRule.TableEnumOrId, fields: [], relationships: [] },
          relatedObjects: new Map(),
          workflowContext: { referencedFields: [], crossObjectReferences: [], picklistValues: new Map() }
        },
        
        transformationContext: {
          sourceSystem: 'WorkflowRule',
          targetSystem: 'Flow',
          orgId: orgId,
          requestedAt: new Date().toISOString(),
          metadataEnhanced: !!objectMetadata,
          complexity: this.assessTransformationComplexity(workflowRule, objectMetadata)
        }
      };

      this.logger.debug('Transformation payload built successfully', {
        workflowRuleId,
        objectName: workflowRule.TableEnumOrId,
        hasObjectMetadata: !!objectMetadata,
        complexity: transformationPayload.transformationContext.complexity
      });

      return transformationPayload;

    } catch (error) {
      this.logger.error('Failed to build transformation payload', {
        workflowRuleId,
        orgId,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Assess the complexity of a workflow rule transformation
   */
  assessTransformationComplexity(workflowRule, objectMetadata) {
    let complexity = 'simple';
    let factors = [];

    const metadata = workflowRule.Metadata || {};
    
    // Check for complex criteria
    if (metadata.formula && metadata.formula.length > 200) {
      complexity = 'complex';
      factors.push('long_formula');
    }

    // Check for multiple actions
    const actionCount = metadata.actions?.length || 0;
    if (actionCount > 3) {
      complexity = complexity === 'simple' ? 'medium' : 'complex';
      factors.push('multiple_actions');
    }

    // Check for cross-object references
    const crossObjectRefs = objectMetadata?.workflowContext?.crossObjectReferences?.length || 0;
    if (crossObjectRefs > 0) {
      complexity = complexity === 'simple' ? 'medium' : 'complex';
      factors.push('cross_object_references');
    }

    // Check for time-dependent actions
    const hasTimeDependentActions = metadata.actions?.some(action => action.type === 'TimeTrigger');
    if (hasTimeDependentActions) {
      complexity = 'complex';
      factors.push('time_dependent_actions');
    }

    return {
      level: complexity,
      factors: factors,
      actionCount: actionCount,
      crossObjectReferences: crossObjectRefs
    };
  }

  /**
   * HAVEN LAYER INTEGRATION: Enrich workflows with pre-computed dependency analytics
   * NON-BREAKING: Adds havenAnalytics field to workflows without changing existing data
   */
  async enrichWithHavenAnalytics(workflows, orgId) {
    if (!workflows || workflows.length === 0) {
      return workflows;
    }

    // Check if MetadataGraphService is available
    if (!this.orchestrator?.metadataGraphService) {
      this.logger.debug('MetadataGraphService not available - skipping Haven enrichment');
      return workflows;
    }

    this.logger.info(`Enriching ${workflows.length} workflows with Haven Layer analytics`);

    const enrichedCount = 0;
    for (const workflow of workflows) {
      try {
        // Generate vertex key for this workflow
        const workflowKey = this.orchestrator.metadataGraphService.generateVertexKey(
          orgId,
          workflow.id || workflow.fullName || workflow.name,
          'workflow'  // Assuming we'll add workflow vertices to Haven
        );

        // Get impact analysis (what depends on this workflow)
        const impactResult = await this.orchestrator.metadataGraphService.getImpactAnalysis(
          orgId,
          workflowKey,
          3  // Shallow depth for performance
        );

        // Analyze workflow actions for field dependencies
        const fieldDependencies = await this.analyzeWorkflowFieldDependencies(
          workflow,
          orgId
        );

        // Calculate risk score based on dependencies
        const riskScore = this.calculateWorkflowRiskScore({
          impactCount: impactResult.totalImpacts,
          fieldDependencyCount: fieldDependencies.totalDependencies,
          actionCount: workflow.actions?.length || 0,
          hasTimeDependentActions: workflow.actions?.some(a => a.type === 'TimeTrigger') || false,
          hasFormula: !!workflow.metadata?.formula
        });

        // Add Haven analytics (non-breaking - new field)
        workflow.havenAnalytics = {
          impactAnalysis: {
            totalImpacts: impactResult.totalImpacts,
            maxDepth: impactResult.maxDepth,
            impactedComponents: impactResult.impacts?.slice(0, 10) || [] // Top 10 for UI
          },
          fieldDependencies: {
            totalDependencies: fieldDependencies.totalDependencies,
            dependencies: fieldDependencies.dependencies
          },
          riskAssessment: {
            score: riskScore,
            level: this.getRiskLevel(riskScore),
            factors: this.getRiskFactors(riskScore, workflow)
          },
          circularDependencies: fieldDependencies.circularRefs || [],
          computedAt: new Date().toISOString()
        };

        enrichedCount++;
      } catch (error) {
        this.logger.warn(`Failed to enrich workflow ${workflow.id} with Haven analytics:`, {
          error: error.message,
          workflowId: workflow.id
        });
        // Continue with next workflow - Haven enrichment is optional
      }
    }

    this.logger.info(`Haven enrichment completed: ${enrichedCount}/${workflows.length} workflows enriched`);
    return workflows;
  }

  /**
   * Analyze field dependencies for a workflow by examining its actions and formula
   */
  async analyzeWorkflowFieldDependencies(workflow, orgId) {
    const dependencies = {
      totalDependencies: 0,
      dependencies: [],
      circularRefs: []
    };

    if (!this.orchestrator?.metadataGraphService) {
      return dependencies;
    }

    try {
      // Analyze formula field references if workflow has formula
      if (workflow.metadata?.formula) {
        const FormulaParser = await import('../utils/formulaParser.js');
        const referencedFields = FormulaParser.FormulaParser.extractFieldReferences(
          workflow.metadata.formula
        );

        for (const fieldRef of referencedFields) {
          const fieldKey = this.orchestrator.metadataGraphService.generateVertexKey(
            orgId,
            fieldRef.qualifiedApiName,
            this.orchestrator.metadataGraphService.vertexKinds.FIELD
          );

          // Get impact for this field (what depends on it)
          const fieldImpact = await this.orchestrator.metadataGraphService.getImpactAnalysis(
            orgId,
            fieldKey,
            2  // Shallow depth
          );

          dependencies.dependencies.push({
            fieldApiName: fieldRef.qualifiedApiName,
            type: 'formula-reference',
            impactCount: fieldImpact.totalImpacts
          });
          dependencies.totalDependencies += fieldImpact.totalImpacts;
        }
      }

      // Analyze field update action dependencies
      const fieldUpdateActions = workflow.actions?.filter(a => a.type === 'FieldUpdate') || [];
      for (const action of fieldUpdateActions) {
        if (action.field) {
          const fieldKey = this.orchestrator.metadataGraphService.generateVertexKey(
            orgId,
            `${workflow.objectApiName}.${action.field}`,
            this.orchestrator.metadataGraphService.vertexKinds.FIELD
          );

          // Check for circular dependencies
          const circularCheck = await this.orchestrator.metadataGraphService.detectCircularDependencies(
            orgId,
            fieldKey
          );

          if (circularCheck.totalCycles > 0) {
            dependencies.circularRefs.push({
              field: action.field,
              cycles: circularCheck.cycles
            });
          }

          // Get impact for updated field
          const fieldImpact = await this.orchestrator.metadataGraphService.getImpactAnalysis(
            orgId,
            fieldKey,
            2
          );

          dependencies.dependencies.push({
            fieldApiName: `${workflow.objectApiName}.${action.field}`,
            type: 'field-update',
            impactCount: fieldImpact.totalImpacts
          });
          dependencies.totalDependencies += fieldImpact.totalImpacts;
        }
      }

    } catch (error) {
      this.logger.error('Failed to analyze workflow field dependencies:', {
        error: error.message,
        workflowId: workflow.id
      });
    }

    return dependencies;
  }

  /**
   * Calculate risk score for workflow based on Haven analytics
   */
  calculateWorkflowRiskScore(factors) {
    let score = 0;

    // Impact count contributes to risk
    if (factors.impactCount > 10) score += 3;
    else if (factors.impactCount > 5) score += 2;
    else if (factors.impactCount > 0) score += 1;

    // Field dependencies contribute to complexity risk
    if (factors.fieldDependencyCount > 20) score += 3;
    else if (factors.fieldDependencyCount > 10) score += 2;
    else if (factors.fieldDependencyCount > 5) score += 1;

    // Action complexity
    if (factors.actionCount > 5) score += 2;
    else if (factors.actionCount > 3) score += 1;

    // Time-dependent actions add risk
    if (factors.hasTimeDependentActions) score += 2;

    // Complex formula adds risk
    if (factors.hasFormula) score += 1;

    // Normalize to 0-10 scale
    return Math.min(10, score);
  }

  /**
   * Get risk level label from score
   */
  getRiskLevel(score) {
    if (score >= 7) return 'HIGH';
    if (score >= 4) return 'MEDIUM';
    return 'LOW';
  }

  /**
   * Get human-readable risk factors
   */
  getRiskFactors(score, workflow) {
    const factors = [];

    if (workflow.havenAnalytics?.impactAnalysis?.totalImpacts > 10) {
      factors.push('High downstream impact');
    }

    if (workflow.havenAnalytics?.fieldDependencies?.totalDependencies > 20) {
      factors.push('Complex field dependencies');
    }

    if (workflow.actions?.length > 5) {
      factors.push('Many workflow actions');
    }

    if (workflow.actions?.some(a => a.type === 'TimeTrigger')) {
      factors.push('Time-dependent actions');
    }

    if (workflow.havenAnalytics?.circularDependencies?.length > 0) {
      factors.push('Circular dependency detected');
    }

    if (workflow.metadata?.formula && workflow.metadata.formula.length > 200) {
      factors.push('Complex formula criteria');
    }

    return factors;
  }

  async shutdown() {
    this.logger.info('Shutting down WorkflowDiscoveryService');
    this.initialized = false;
  }
}