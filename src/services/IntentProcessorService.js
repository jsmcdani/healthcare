/**
 * Intent Processor Service
 *
 * Processes Intent IR requests using Claude Structured Outputs.
 * Follows the same pattern as EnhancedWorkflowTransformationService.
 *
 * Architecture: DATA Architecture - NEW.md
 * Pattern: Same as IRPlanSchema.js usage in EnhancedWorkflowTransformationService.js
 */

import { Logger } from '../utils/logger.js';
import { IntentIRSchema } from '../schemas/IntentIRSchema.js';
import { MetadataViews, getView, mergeFilters } from '../views/MetadataViews.js';
import { cachedLLMCall } from '../utils/cachedLLM.js';

export class IntentProcessorService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('IntentProcessor');
    this.views = MetadataViews;
  }

  /**
   * Process natural language query into Intent IR
   *
   * @param {string} naturalLanguageQuery - User's natural language request
   * @param {Object} context - User context (orgId, userId, sessionId)
   * @returns {Promise<Object>} Intent IR contract
   *
   * @example
   * const intentIR = await intentProcessor.parseNaturalLanguageToIntent(
   *   "What automations reference Account.Name?",
   *   { orgId: "00D...", userId: "005..." }
   * );
   */
  async parseNaturalLanguageToIntent(naturalLanguageQuery, context = {}) {
    const systemPrompt = `You are an expert at analyzing Salesforce metadata analysis requests.

Your task is to convert natural language queries into structured Intent IR contracts.

Intent IR is a structured representation with these components:
- intent_type: What analysis is needed (impact_analysis, permissions_exposure, compliance_risk, etc.)
- domain: metadata or automation
- view_name: Which graph view to use (field_impact_view, permissions_view, compliance_view, automation_view)
- focus_entities: The starting entities to analyze
- scope: Traversal boundaries (depth, direction, filters)
- constraints: Domain-specific filters
- output: Format preferences

Example queries:
- "What automations reference Account.Name?" → impact_analysis on Field "Account.Name"
- "Who can access SSN__c field?" → permissions_exposure on Field "Account.SSN__c"
- "Show me all PII fields in Patient__c" → compliance_risk on Object "Patient__c"
- "What triggers fire on Lead creation?" → automation_overview on Object "Lead"

Generate a complete, valid Intent IR contract.`;

    const userPrompt = `Natural Language Query: "${naturalLanguageQuery}"

Context:
- Org ID: ${context.orgId || 'Not provided'}
- User ID: ${context.userId || 'Not provided'}
- Session ID: ${context.sessionId || 'Not provided'}

Generate the Intent IR contract for this query.`;

    try {
      // Use cachedLLMCall with recipe-scoped caching for intent processing
      const cache = this.orchestrator?.cache;
      const llmResult = await cachedLLMCall(
        this.orchestrator,
        cache,
        context.orgId,
        systemPrompt,
        userPrompt,
        {
          temperature: 0.1,
          maxTokens: 2048,
          outputSchema: IntentIRSchema, // ✨ Claude Structured Outputs - guaranteed valid Intent IR
          cachePrefix: 'intent-processor:parse',  // Recipe-scoped cache
          cacheTTL: 1800  // 30 min cache for intent parsing
        }
      );

      if (!llmResult) {
        throw new Error('LLM invocation failed: No response');
      }

      // cachedLLMCall returns parsed result directly
      const intentIR = llmResult.data || llmResult;

      this.logger.info('Intent IR generated from natural language', {
        intent_type: intentIR.intent_type,
        domain: intentIR.domain,
        focus_entities_count: intentIR.focus_entities?.length || 0
      });

      return intentIR;

    } catch (error) {
      this.logger.error('Failed to parse natural language to Intent IR', {
        error: error.message,
        query: naturalLanguageQuery
      });
      throw error;
    }
  }

  /**
   * Process Intent IR and execute the appropriate recipe
   *
   * @param {Object} intentIR - Intent IR contract (validated against IntentIRSchema)
   * @param {Object} context - Execution context
   * @returns {Promise<Object>} Structured result
   */
  async processIntent(intentIR, context = {}) {
    const { intent_type, view_name, focus_entities, scope } = intentIR;

    this.logger.info('Processing Intent IR', {
      intent_id: intentIR.intent_id,
      intent_type,
      view_name,
      focus_entities_count: focus_entities?.length || 0
    });

    // Route to appropriate recipe based on intent type
    switch (intent_type) {
      case 'impact_analysis':
        return this.runImpactAnalysisRecipe(intentIR, context);

      case 'permissions_exposure':
        return this.runPermissionsExposureRecipe(intentIR, context);

      case 'compliance_risk':
        return this.runComplianceRiskRecipe(intentIR, context);

      case 'automation_overview':
        return this.runAutomationOverviewRecipe(intentIR, context);

      case 'origin_analysis':
        return this.runOriginAnalysisRecipe(intentIR, context);

      case 'manual_conversion_guide':
        return this.runManualConversionGuideRecipe(intentIR, context);

      case 'flow_conversion':
        return this.runFlowConversionRecipe(intentIR, context);

      default:
        throw new Error(`Unknown intent type: ${intent_type}`);
    }
  }

  /**
   * Recipe: Impact Analysis
   * Finds all metadata that references the focus entities
   */
  async runImpactAnalysisRecipe(intentIR, context) {
    const viewName = intentIR.view_name || 'field_impact_view';
    const view = getView(viewName);

    if (!view) {
      throw new Error(`Unknown view: ${viewName}`);
    }

    this.logger.info('Running Impact Analysis Recipe', {
      intent_id: intentIR.intent_id,
      view: view.name,
      focus_entities: intentIR.focus_entities.length
    });

    const startTime = Date.now();

    // 1. Validate focus entities against view node types
    for (const entity of intentIR.focus_entities) {
      if (!view.nodeTypes.includes(entity.type)) {
        throw new Error(
          `Entity type '${entity.type}' not allowed in view '${view.name}'. ` +
          `Allowed types: ${view.nodeTypes.join(', ')}`
        );
      }
    }

    // 2. Merge filters (user overrides defaults)
    const filters = mergeFilters(viewName, intentIR.scope?.filters);

    // 3. Build start vertices from focus entities
    // For field_impact_view, we traverse from metadata_fields
    // Key format: {orgId}_{Object}.{Field}_field
    const orgId = context.orgId;
    const startVertices = intentIR.focus_entities.map(entity => {
      // Convert entity reference to ArangoDB vertex collection key
      // Example: "Lead.Name" -> "metadata_fields/{orgId}_Lead.Name_field"
      if (entity.type === 'Field') {
        return `metadata_fields/${orgId}_${entity.id}_field`;
      }
      // For other types, adjust collection name based on entity type
      const collectionMap = {
        'ApexClass': 'metadata_code',
        'Flow': 'metadata_flows',
        'Trigger': 'metadata_code',
        'WorkflowRule': 'metadata_flows',
        'Object': 'metadata_objects'
      };
      const collection = collectionMap[entity.type] || 'metadata_fields';
      return `${collection}/${orgId}_${entity.id}`;
    });

    // 4. AQL graph traversal using named graph
    const depth = intentIR.scope.depth || view.maxDepth;
    const direction = this.convertDirection(intentIR.scope.direction);

    // For multiple start vertices, we need to loop over them
    const query = `
      FOR startVertex IN @startVertices
        FOR v, e, p IN 0..@depth
          ${direction} startVertex
          GRAPH @graphName
          OPTIONS {
            bfs: true,
            uniqueVertices: 'global'
          }
          FILTER p.vertices[0] != null
          ${filters.excludeInactive ? 'FILTER v.isActive != false' : ''}
          ${filters.minConfidence ? 'FILTER e == null OR e.confidence == null OR e.confidence >= @minConfidence' : ''}
          RETURN DISTINCT {
            entity: {
              type: v.vertexKind ? CONCAT(UPPER(SUBSTRING(v.vertexKind, 0, 1)), SUBSTRING(v.vertexKind, 1)) : (v.kind || v._type || 'Unknown'),
              id: v._key,
              name: v.name || v.label || v._key,
              collection: SPLIT(v._id, '/')[0]
            },
            depth: LENGTH(p.edges),
            confidence: e ? (e.confidence || e.strength || 1.0) : 1.0,
            impact_type: LENGTH(p.edges) == 1 ? 'direct' : 'indirect',
            relationship: e ? (e.type || e.edgeType || 'REFERENCE') : null,
            category: e ? (e.category || 'unknown') : null,
            path: p.edges[*].type
          }
    `;

    try {
      const arango = this.orchestrator.arango;

      if (!arango || !arango.db) {
        throw new Error('ArangoDB connection not available');
      }

      // Debug logging
      this.logger.info('🔍 Executing AQL query', {
        intent_id: intentIR.intent_id,
        depth,
        direction,
        graphName: view.graphName,
        startVertices,
        minConfidence: filters.minConfidence || 0.5
      });
      this.logger.debug('AQL Query:', { query });

      // Execute graph traversal using direct database connection
      const cursor = await arango.db.query(query, {
        depth,
        startVertices,
        graphName: view.graphName,
        minConfidence: filters.minConfidence || 0.5
      });

      const results = await cursor.all();

      // Filter out the starting vertices (depth 0)
      const filteredResults = results.filter(r => r.depth > 0);

      // Apply maxResults limit if specified
      const maxResults = intentIR.scope?.maxResults || 100;
      const limitedResults = filteredResults.slice(0, maxResults);

      this.logger.info('Impact Analysis Recipe completed', {
        intent_id: intentIR.intent_id,
        total_results: results.length,
        filtered_results: filteredResults.length,
        returned_results: limitedResults.length
      });

      return {
        intent_id: intentIR.intent_id,
        intent_type: 'impact_analysis',
        results: limitedResults,
        metadata: {
          view_used: view.name,
          graph_used: view.graphName,
          execution_time_ms: Date.now() - startTime,
          cache_hit: false,
          result_count: limitedResults.length,
          total_found: filteredResults.length,
          traversal_config: {
            max_depth: depth,
            direction: intentIR.scope.direction,
            filters: filters,
            node_types: view.nodeTypes,
            edge_types: view.edgeTypes,
            start_vertices: startVertices
          }
        }
      };

    } catch (error) {
      this.logger.error('Impact Analysis Recipe failed', {
        intent_id: intentIR.intent_id,
        error: error.message
      });

      // Return empty results on error (graceful degradation)
      return {
        intent_id: intentIR.intent_id,
        intent_type: 'impact_analysis',
        results: [],
        metadata: {
          view_used: view.name,
          execution_time_ms: Date.now() - startTime,
          error: error.message,
          result_count: 0
        }
      };
    }
  }

  /**
   * Convert Intent IR direction to AQL direction keyword
   */
  convertDirection(direction) {
    switch (direction) {
      case 'inbound':
        return 'INBOUND';
      case 'outbound':
        return 'OUTBOUND';
      case 'bidirectional':
      default:
        return 'ANY';
    }
  }

  /**
   * Recipe: Permissions Exposure
   * Finds all permission sets/profiles that grant access to focus entities
   * Uses the org-specific permission graph for traversal
   */
  async runPermissionsExposureRecipe(intentIR, context) {
    const startTime = Date.now();
    const orgId = context.orgId;

    this.logger.info('Running Permissions Exposure Recipe', {
      intent_id: intentIR.intent_id,
      orgId,
      focus_entities: intentIR.focus_entities?.length || 0
    });

    try {
      const arango = this.orchestrator.arango;
      if (!arango || !arango.db) {
        throw new Error('ArangoDB connection not available');
      }

      // Build field names from focus entities (e.g., "Lead.Status")
      const fieldNames = intentIR.focus_entities
        .filter(e => e.type === 'Field')
        .map(e => e.id);

      if (fieldNames.length === 0) {
        return {
          intent_id: intentIR.intent_id,
          intent_type: 'permissions_exposure',
          results: [],
          metadata: {
            view_used: 'permissions_view',
            execution_time_ms: Date.now() - startTime,
            error: 'No field entities provided',
            result_count: 0
          }
        };
      }

      // Query to find all profiles/permission sets that grant access to these fields
      const query = `
        LET fieldPatterns = @fieldNames

        // Find field permissions that match the requested fields
        FOR fp IN org_${orgId}_field_permissions
          FILTER fp.Field IN fieldPatterns

          // Get the parent (profile or permission set)
          LET parentType = SUBSTRING(fp.ParentId, 0, 3)
          LET isProfile = parentType == "00e"
          LET isPermissionSet = parentType == "0PS"

          // Get profile details if parent is a profile
          LET profile = isProfile ? (
            FOR p IN org_${orgId}_profiles
              FILTER p._key == fp.ParentId
              RETURN p
          )[0] : null

          // Get permission set details if parent is a permission set
          LET permSet = isPermissionSet ? (
            FOR ps IN org_${orgId}_permission_sets
              FILTER ps._key == fp.ParentId
              RETURN ps
          )[0] : null

          // Get users assigned to this profile
          LET usersWithProfile = isProfile ? (
            FOR u IN org_${orgId}_users
              FILTER u.ProfileId == fp.ParentId
              RETURN { id: u._key, name: u.Name, username: u.Username, isActive: u.IsActive }
          ) : []

          // Get users assigned to this permission set (via assignment edges)
          LET usersWithPS = isPermissionSet ? (
            FOR edge IN org_${orgId}_e_user_assigned_ps
              FILTER edge._to == CONCAT("org_${orgId}_permission_sets/", fp.ParentId)
              LET userId = SPLIT(edge._from, "/")[1]
              FOR u IN org_${orgId}_users
                FILTER u._key == userId
                RETURN { id: u._key, name: u.Name, username: u.Username, isActive: u.IsActive }
          ) : []

          RETURN {
            field: fp.Field,
            sobjectType: fp.SobjectType,
            permissionsRead: fp.PermissionsRead,
            permissionsEdit: fp.PermissionsEdit,
            grantedBy: {
              type: isProfile ? "Profile" : "PermissionSet",
              id: fp.ParentId,
              name: isProfile ? profile.Name : (permSet.Name || permSet.Label),
              label: isProfile ? profile.Name : permSet.Label
            },
            usersAffected: APPEND(usersWithProfile, usersWithPS),
            userCount: LENGTH(usersWithProfile) + LENGTH(usersWithPS),
            riskLevel: fp.PermissionsEdit ? "high" : (fp.PermissionsRead ? "medium" : "low")
          }
      `;

      this.logger.debug('Executing permissions exposure query', { fieldNames });

      const cursor = await arango.db.query(query, { fieldNames });
      const results = await cursor.all();

      // Aggregate by field for summary
      const byField = {};
      for (const r of results) {
        if (!byField[r.field]) {
          byField[r.field] = {
            field: r.field,
            profiles: [],
            permissionSets: [],
            totalUsers: 0,
            hasEditAccess: false
          };
        }
        if (r.grantedBy.type === 'Profile') {
          byField[r.field].profiles.push(r.grantedBy);
        } else {
          byField[r.field].permissionSets.push(r.grantedBy);
        }
        byField[r.field].totalUsers += r.userCount;
        if (r.permissionsEdit) byField[r.field].hasEditAccess = true;
      }

      return {
        intent_id: intentIR.intent_id,
        intent_type: 'permissions_exposure',
        results,
        summary: Object.values(byField),
        metadata: {
          view_used: 'permissions_view',
          execution_time_ms: Date.now() - startTime,
          cache_hit: false,
          result_count: results.length,
          fields_analyzed: fieldNames.length,
          total_grants: results.length
        }
      };

    } catch (error) {
      this.logger.error('Permissions Exposure Recipe failed', {
        intent_id: intentIR.intent_id,
        error: error.message
      });

      return {
        intent_id: intentIR.intent_id,
        intent_type: 'permissions_exposure',
        results: [],
        metadata: {
          view_used: 'permissions_view',
          execution_time_ms: Date.now() - startTime,
          error: error.message,
          result_count: 0
        }
      };
    }
  }

  /**
   * Recipe: Compliance Risk
   * Analyzes PII/sensitive data exposure across the org
   * Scans for sensitive field patterns and permission exposure
   */
  async runComplianceRiskRecipe(intentIR, context) {
    const startTime = Date.now();
    const orgId = context.orgId;

    this.logger.info('Running Compliance Risk Recipe', {
      intent_id: intentIR.intent_id,
      orgId
    });

    try {
      const arango = this.orchestrator.arango;
      if (!arango || !arango.db) {
        throw new Error('ArangoDB connection not available');
      }

      // Sensitive field patterns from the compliance_view
      const sensitivePatterns = [
        'ssn', 'social_security', 'tax_id', 'taxid',
        'credit_card', 'creditcard', 'cvv', 'card_number',
        'passport', 'drivers_license', 'license_number',
        'medical_record', 'patient_id', 'health',
        'salary', 'compensation', 'bank_account', 'routing',
        'password', 'secret', 'token', 'api_key',
        'dob', 'date_of_birth', 'birthdate', 'birth_date'
      ];

      // Build regex pattern for matching
      const patternRegex = sensitivePatterns.join('|');

      // Query to find fields with sensitive patterns and their permissions exposure
      const query = `
        // Find all fields that match sensitive patterns
        FOR f IN metadata_fields
          FILTER STARTS_WITH(f._key, @orgId)
          LET fieldName = LOWER(f.name)
          LET fullField = f._key

          // Check if field name matches sensitive patterns
          LET isSensitive = (
            REGEX_TEST(fieldName, @patternRegex, true)
          )

          FILTER isSensitive

          // Extract object and field from key (format: orgId_Object.Field_field)
          LET parts = SPLIT(SUBSTITUTE(f._key, CONCAT(@orgId, "_"), ""), ".")
          LET objectName = parts[0]
          LET fieldApiName = SUBSTITUTE(parts[1], "_field", "")
          LET fullApiName = CONCAT(objectName, ".", fieldApiName)

          // Count permission grants for this field
          LET permissionGrants = (
            FOR fp IN org_${orgId}_field_permissions
              FILTER fp.Field == fullApiName
              COLLECT WITH COUNT INTO grantCount
              RETURN grantCount
          )[0]

          // Get who has access
          LET accessors = (
            FOR fp IN org_${orgId}_field_permissions
              FILTER fp.Field == fullApiName AND fp.PermissionsRead == true
              LIMIT 10
              RETURN { parentId: fp.ParentId, canEdit: fp.PermissionsEdit }
          )

          RETURN {
            field: fullApiName,
            fieldName: f.name,
            objectName: objectName,
            dataType: f.type || f.dataType || "unknown",
            sensitivityScore: (
              REGEX_TEST(fieldName, "ssn|social_security|password|credit_card", true) ? 100 :
              REGEX_TEST(fieldName, "salary|bank|medical|health", true) ? 80 :
              REGEX_TEST(fieldName, "dob|birth|passport|license", true) ? 70 :
              50
            ),
            permissionGrants: permissionGrants || 0,
            hasWideAccess: (permissionGrants || 0) > 5,
            sampleAccessors: accessors,
            riskLevel: (
              (permissionGrants || 0) > 10 ? "critical" :
              (permissionGrants || 0) > 5 ? "high" :
              (permissionGrants || 0) > 2 ? "medium" :
              "low"
            ),
            recommendation: (permissionGrants || 0) > 5 ?
              "Review and restrict access to this sensitive field" :
              "Monitor access patterns"
          }
      `;

      const cursor = await arango.db.query(query, {
        orgId: orgId,
        patternRegex
      });
      const results = await cursor.all();

      // Calculate summary statistics
      const summary = {
        totalSensitiveFields: results.length,
        criticalRiskFields: results.filter(r => r.riskLevel === 'critical').length,
        highRiskFields: results.filter(r => r.riskLevel === 'high').length,
        mediumRiskFields: results.filter(r => r.riskLevel === 'medium').length,
        lowRiskFields: results.filter(r => r.riskLevel === 'low').length,
        averageSensitivityScore: results.length > 0
          ? Math.round(results.reduce((sum, r) => sum + r.sensitivityScore, 0) / results.length)
          : 0,
        topRiskFields: results
          .sort((a, b) => b.sensitivityScore - a.sensitivityScore)
          .slice(0, 10)
          .map(r => ({ field: r.field, score: r.sensitivityScore, grants: r.permissionGrants }))
      };

      return {
        intent_id: intentIR.intent_id,
        intent_type: 'compliance_risk',
        results,
        summary,
        metadata: {
          view_used: 'compliance_view',
          execution_time_ms: Date.now() - startTime,
          cache_hit: false,
          result_count: results.length,
          patterns_scanned: sensitivePatterns.length
        }
      };

    } catch (error) {
      this.logger.error('Compliance Risk Recipe failed', {
        intent_id: intentIR.intent_id,
        error: error.message
      });

      return {
        intent_id: intentIR.intent_id,
        intent_type: 'compliance_risk',
        results: [],
        metadata: {
          view_used: 'compliance_view',
          execution_time_ms: Date.now() - startTime,
          error: error.message,
          result_count: 0
        }
      };
    }
  }

  /**
   * Recipe: Automation Overview
   * Lists all automation (flows, triggers, workflows) for an object
   * Provides comprehensive view of all automation touching an object
   */
  async runAutomationOverviewRecipe(intentIR, context) {
    const startTime = Date.now();
    const orgId = context.orgId;

    this.logger.info('Running Automation Overview Recipe', {
      intent_id: intentIR.intent_id,
      orgId
    });

    try {
      const arango = this.orchestrator.arango;
      if (!arango || !arango.db) {
        throw new Error('ArangoDB connection not available');
      }

      // Get target objects from focus entities
      const targetObjects = intentIR.focus_entities
        .filter(e => e.type === 'Object')
        .map(e => e.id);

      // If no objects specified, get all automation
      const objectFilter = targetObjects.length > 0
        ? `FILTER wf.sourceWorkflow.objectApiName IN @targetObjects OR wf.sourceWorkflow.TableEnumOrId IN @targetObjects`
        : '';

      // Query workflow flows (converted/transformable workflows)
      const flowsQuery = `
        FOR wf IN org_${orgId}_workflow_flows
          ${objectFilter}
          RETURN {
            type: "ConvertedFlow",
            id: wf._key,
            name: wf.flowLabel || wf.flowApiName,
            objectName: wf.flowMetadata.objectType || wf.sourceWorkflow.objectApiName,
            processType: wf.flowMetadata.processType,
            triggerType: wf.flowMetadata.triggerType,
            status: "Draft",
            complexity: wf.flowMetadata.stats.complexity,
            elementCount: wf.flowMetadata.stats.totalElements,
            sourceWorkflowId: wf.workflowRuleId,
            sourceWorkflowName: wf.sourceWorkflow.name,
            actions: wf.sourceWorkflow.metadata.actions
          }
      `;

      // Query original workflow rules
      const workflowsQuery = `
        FOR wr IN org_${orgId}_workflow_rules
          ${targetObjects.length > 0 ? `FILTER wr.TableEnumOrId IN @targetObjects` : ''}
          RETURN {
            type: "WorkflowRule",
            id: wr._key,
            name: wr.Name,
            objectName: wr.TableEnumOrId,
            active: wr.Active,
            description: wr.Description,
            triggerType: wr.TriggerType
          }
      `;

      // Query metadata_flows for process builder/flows
      const metadataFlowsQuery = `
        FOR f IN metadata_flows
          FILTER STARTS_WITH(f._key, @orgId)
          ${targetObjects.length > 0 ? `FILTER f.objectName IN @targetObjects OR f.object IN @targetObjects` : ''}
          LIMIT 100
          RETURN {
            type: f.type || "Flow",
            id: f._key,
            name: f.name || f.label,
            objectName: f.objectName || f.object,
            processType: f.processType,
            status: f.status
          }
      `;

      // Execute queries in parallel
      const [flowsCursor, workflowsCursor, metadataFlowsCursor] = await Promise.all([
        arango.db.query(flowsQuery, { targetObjects }),
        arango.db.query(workflowsQuery, { targetObjects }),
        arango.db.query(metadataFlowsQuery, { orgId, targetObjects })
      ]);

      const [convertedFlows, workflowRules, metadataFlows] = await Promise.all([
        flowsCursor.all(),
        workflowsCursor.all(),
        metadataFlowsCursor.all()
      ]);

      // Combine all results
      const allAutomation = [
        ...convertedFlows,
        ...workflowRules,
        ...metadataFlows.filter(f => f.name) // Only include flows with names
      ];

      // Group by object
      const byObject = {};
      for (const auto of allAutomation) {
        const obj = auto.objectName || 'Unknown';
        if (!byObject[obj]) {
          byObject[obj] = { workflows: [], flows: [], triggers: [], total: 0 };
        }
        if (auto.type === 'WorkflowRule') {
          byObject[obj].workflows.push(auto);
        } else {
          byObject[obj].flows.push(auto);
        }
        byObject[obj].total++;
      }

      // Summary statistics
      const summary = {
        totalAutomation: allAutomation.length,
        workflowRules: workflowRules.length,
        convertedFlows: convertedFlows.length,
        metadataFlows: metadataFlows.filter(f => f.name).length,
        objectsCovered: Object.keys(byObject).length,
        byObject: Object.entries(byObject).map(([obj, data]) => ({
          object: obj,
          workflowCount: data.workflows.length,
          flowCount: data.flows.length,
          total: data.total
        })).sort((a, b) => b.total - a.total)
      };

      return {
        intent_id: intentIR.intent_id,
        intent_type: 'automation_overview',
        results: allAutomation,
        summary,
        byObject,
        metadata: {
          view_used: 'automation_view',
          execution_time_ms: Date.now() - startTime,
          cache_hit: false,
          result_count: allAutomation.length,
          objects_filtered: targetObjects.length || 'all'
        }
      };

    } catch (error) {
      this.logger.error('Automation Overview Recipe failed', {
        intent_id: intentIR.intent_id,
        error: error.message
      });

      return {
        intent_id: intentIR.intent_id,
        intent_type: 'automation_overview',
        results: [],
        metadata: {
          view_used: 'automation_view',
          execution_time_ms: Date.now() - startTime,
          error: error.message,
          result_count: 0
        }
      };
    }
  }

  /**
   * Recipe: Origin Analysis
   * Traces back where an automation/notification originated
   * Useful for debugging email alerts, field updates, etc.
   */
  async runOriginAnalysisRecipe(intentIR, context) {
    const startTime = Date.now();
    const orgId = context.orgId;

    this.logger.info('Running Origin Analysis Recipe', {
      intent_id: intentIR.intent_id,
      orgId
    });

    try {
      const arango = this.orchestrator.arango;
      if (!arango || !arango.db) {
        throw new Error('ArangoDB connection not available');
      }

      // Get the target action/field to trace
      const targets = intentIR.focus_entities.map(e => e.id);

      // Search for workflows that contain actions matching the target
      const query = `
        FOR wf IN org_${orgId}_workflow_flows
          LET actions = wf.sourceWorkflow.metadata.actions || []
          LET matchingActions = (
            FOR action IN actions
              FILTER CONTAINS(LOWER(action.name), LOWER(@searchTerm)) OR
                     CONTAINS(LOWER(action.type), LOWER(@searchTerm))
              RETURN action
          )
          FILTER LENGTH(matchingActions) > 0

          RETURN {
            workflowId: wf.workflowRuleId,
            workflowName: wf.sourceWorkflow.name,
            objectName: wf.sourceWorkflow.objectApiName,
            triggerType: wf.sourceWorkflow.triggerType,
            active: wf.sourceWorkflow.active,
            matchingActions: matchingActions,
            flowGenerated: {
              name: wf.flowLabel,
              apiName: wf.flowApiName,
              processType: wf.flowMetadata.processType
            },
            traceInfo: {
              source: "WorkflowRule",
              path: CONCAT(wf.sourceWorkflow.objectApiName, " → ", wf.sourceWorkflow.name, " → Action"),
              depth: 1
            }
          }
      `;

      const searchTerm = targets[0] || '';
      const cursor = await arango.db.query(query, { searchTerm });
      const results = await cursor.all();

      return {
        intent_id: intentIR.intent_id,
        intent_type: 'origin_analysis',
        results,
        summary: {
          matchingWorkflows: results.length,
          searchedFor: targets,
          objectsInvolved: [...new Set(results.map(r => r.objectName))]
        },
        metadata: {
          view_used: 'automation_view',
          execution_time_ms: Date.now() - startTime,
          cache_hit: false,
          result_count: results.length,
          search_terms: targets
        }
      };

    } catch (error) {
      this.logger.error('Origin Analysis Recipe failed', {
        intent_id: intentIR.intent_id,
        error: error.message
      });

      return {
        intent_id: intentIR.intent_id,
        intent_type: 'origin_analysis',
        results: [],
        metadata: {
          execution_time_ms: Date.now() - startTime,
          error: error.message,
          result_count: 0
        }
      };
    }
  }

  /**
   * Recipe: Manual Conversion Guide
   * Generates human-readable step-by-step instructions
   */
  async runManualConversionGuideRecipe(intentIR, context) {
    this.logger.info('Running Manual Conversion Guide Recipe', {
      intent_id: intentIR.intent_id
    });

    // TODO: Implement manual guide generation
    const results = [];

    return {
      intent_id: intentIR.intent_id,
      intent_type: 'manual_conversion_guide',
      results,
      metadata: {
        execution_time_ms: 0,
        result_count: results.length
      }
    };
  }

  /**
   * Recipe: Flow Conversion
   * Delegates to existing workflow transformation service
   */
  async runFlowConversionRecipe(intentIR, context) {
    this.logger.info('Running Flow Conversion Recipe', {
      intent_id: intentIR.intent_id
    });

    // TODO: Integrate with EnhancedWorkflowTransformationService
    const results = [];

    return {
      intent_id: intentIR.intent_id,
      intent_type: 'flow_conversion',
      results,
      metadata: {
        execution_time_ms: 0,
        result_count: results.length
      }
    };
  }
}
