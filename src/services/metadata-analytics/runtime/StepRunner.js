/**
 * StepRunner - Executes individual steps from the step registry
 *
 * Each step category has handler functions that implement the actual logic.
 * Steps are defined in config/steps.json.
 */

import { getConfigLoader } from "./ConfigLoader.js";
import { getRecipeExecutor } from "./RecipeExecutor.js";
import { Logger } from "../../../utils/logger.js";
import { ExecutionModelSchema } from "../../../schemas/ExecutionModelSchema.js";
import TechnicalDebtSchemas from "../../../schemas/TechnicalDebtSchemas.js";
import ApexAnalyzerSchemas from "../../../schemas/ApexAnalyzerSchemas.js";
import ISVSchemas from "../../../schemas/ISVSchemas.js";
import {
  ClaudeInsightSchema,
  ClaudeRecommendationSchema,
  ClaudeRiskAnalysisSchema,
  ClaudeAnswerSchema,
  ClaudeIntentClassificationSchema,
  ClaudeEntityExtractionSchema,
  // Metalligent Intelligence Document schemas
  ArchitecturalInterpretationSchema,
  ArchitecturalObservationSchema,
  ArchitecturalSectionSchema,
  SystemPostureSchema,
  ArchitecturalSummarySchema,
  BehaviorOverviewSchema,
  GovernancePostureSchema,
  DriftIntelligenceSchema,
  FragilityAssessmentSchema,
  OpportunityThemesSchema,
  IntelligenceDocumentSchema,
} from "../schemas/claude-outputs.schema.js";
import os from "os";
import path from "path";
import fs from "fs";

export class StepRunner {
  constructor() {
    this.logger = new Logger("StepRunner");
    this.configLoader = getConfigLoader();
    this.handlers = new Map();
    this.initialized = false;
  }

  /**
   * Initialize step handlers with service context
   */
  async initialize(context) {
    if (this.initialized) return;

    this.registerCacheHandlers(context);
    this.registerHavenHandlers(context);
    this.registerComputeHandlers();
    this.registerFormatHandlers();
    this.registerLLMHandlers(context);
    this.registerAPIHandlers(context);
    this.registerDataHandlers(context); // CBA-001: Data context for deterministic predictions
    this.registerAnalysisHandlers(context);
    this.registerFlowOptimizerHandlers(context);
    this.registerRecipeHandlers(context);
    this.registerISVHandlers(context);
    this.registerDocHandlers(context);

    this.initialized = true;
    this.logger.info(`Initialized ${this.handlers.size} handlers`);
  }

  /**
   * Execute a step by ID with parameters
   */
  async run(stepId, params, context, stepResults) {
    this.logger.info(`StepRunner.run called: ${stepId}`, {
      params: JSON.stringify(params),
    });
    const definition = this.configLoader.getStepDefinition(stepId);
    if (!definition) {
      this.logger.error(`Unknown step: ${stepId}`);
      throw new Error(`Unknown step: ${stepId}`);
    }

    const resolvedParams = this.resolveParams(params, stepResults, context);
    this.logger.info(`StepRunner.run resolvedParams for ${stepId}:`, {
      resolvedParams: JSON.stringify(resolvedParams),
    });
    const handler = this.handlers.get(definition.handler);

    if (!handler) {
      this.logger.error(`No handler for: ${definition.handler}`);
      throw new Error(`No handler for: ${definition.handler}`);
    }

    const startTime = Date.now();
    try {
      this.logger.info(`Calling handler: ${definition.handler}`);
      const result = await handler(resolvedParams, context);
      this.logger.info(`Handler ${definition.handler} returned:`, {
        success: result?.success,
        hasData: !!result,
      });
      this.logger.debug(`${stepId} completed in ${Date.now() - startTime}ms`);
      return result;
    } catch (error) {
      this.logger.error(`${stepId} failed:`, error);
      throw error;
    }
  }

  resolveParams(params, stepResults, context) {
    const resolved = {};
    for (const [key, value] of Object.entries(params)) {
      resolved[key] = this.resolveValue(value, stepResults, context);
    }
    return resolved;
  }

  resolveValue(value, stepResults, context) {
    if (typeof value === "string") {
      // Handle $ references
      if (value.startsWith("$")) {
        return this.resolveReference(value, stepResults, context);
      }
      // Handle {{NOW}} template for current date
      if (value === "{{NOW}}") {
        return new Date().toISOString();
      }
    }
    if (Array.isArray(value)) {
      return value.map((v) => this.resolveValue(v, stepResults, context));
    }
    if (value && typeof value === "object") {
      const resolved = {};
      for (const [k, v] of Object.entries(value)) {
        resolved[k] = this.resolveValue(v, stepResults, context);
      }
      return resolved;
    }
    return value;
  }

  resolveReference(ref, stepResults, context) {
    const path = ref.slice(1);
    if (path === "orgId") return context.orgId;
    if (path === "userId") return context.userId;

    // Handle array index syntax: $stepId[0].property or $stepId[0]
    // Split on . but preserve array indices
    const parts = [];
    let currentPart = "";
    for (let i = 0; i < path.length; i++) {
      const char = path[i];
      if (char === ".") {
        if (currentPart) parts.push(currentPart);
        currentPart = "";
      } else if (char === "[") {
        if (currentPart) parts.push(currentPart);
        currentPart = "";
        // Find closing bracket
        const closeBracket = path.indexOf("]", i);
        if (closeBracket > i) {
          const index = path.slice(i + 1, closeBracket);
          parts.push(parseInt(index, 10));
          i = closeBracket;
        }
      } else {
        currentPart += char;
      }
    }
    if (currentPart) parts.push(currentPart);

    const stepId = parts[0];
    let current = stepResults.get(stepId);

    for (let i = 1; i < parts.length && current !== undefined; i++) {
      current = current?.[parts[i]];
    }
    return current;
  }

  // ═══════════════════════════════════════════════════════════════
  // Handler Registration
  // ═══════════════════════════════════════════════════════════════

  registerCacheHandlers(initContext) {
    this.handlers.set("cache.get", async (params, runtimeContext) => {
      const cache = initContext.cache || runtimeContext?.cache;
      if (cache?.get) {
        const value = await cache.get(params.key);
        // Try to parse JSON if it looks like JSON
        if (
          value &&
          typeof value === "string" &&
          (value.startsWith("{") || value.startsWith("["))
        ) {
          try {
            return JSON.parse(value);
          } catch {
            return value;
          }
        }
        return value;
      }
      return null;
    });

    // Load intents directly from ConfigLoader (not cache)
    this.handlers.set("config.getIntents", async (params, runtimeContext) => {
      const intents = this.configLoader.getIntents();
      return { intents };
    });

    // Load recipes directly from ConfigLoader
    this.handlers.set("config.getRecipes", async (params, runtimeContext) => {
      const recipes = this.configLoader.getRecipes();
      return { recipes };
    });

    this.handlers.set("cache.set", async (params, runtimeContext) => {
      const cache = initContext.cache || runtimeContext?.cache;
      if (cache?.set) {
        // Redis only accepts strings - JSON stringify objects
        const value =
          typeof params.value === "object"
            ? JSON.stringify(params.value)
            : params.value;
        await cache.set(params.key, value, params.ttl || 3600);
        return true;
      }
      return false;
    });

    this.handlers.set("cache.invalidate", async (params, runtimeContext) => {
      const cache = initContext.cache || runtimeContext?.cache;
      if (cache?.invalidate) return await cache.invalidate(params.pattern);
      return 0;
    });
  }

  registerHavenHandlers(initContext) {
    // Note: initContext is only used for orchestrator reference
    // Runtime context (with actual orgId) is passed to handlers as second parameter
    this.handlers.set("haven.query", async (params, runtimeContext) => {
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      let orgId = runtimeContext?.orgId || initContext.orgId;

      // Resolve internal org names (like 'cscsw_full') to Salesforce org IDs (like '00Dcf000002TDjzEAG')
      // Graph collections are always named with Salesforce org IDs
      const graphOrgId = await this.resolveGraphOrgId(orgId, orchestrator);

      if (orchestrator?.arango) {
        // Keep @orgId as a proper bind variable - do NOT string-replace it
        // Only replace collection name placeholders like org_@orgId_collection
        let aql = params.aql;

        // Replace collection name patterns (org_@orgId_xxx) with Salesforce org ID
        aql = aql.replace(/org_@orgId_/g, `org_${graphOrgId}_`);

        // Build bind vars - only include orgId if query uses @orgId
        const bindVars = { ...(params.bindVars || {}) };

        // CRITICAL: Ensure numeric parameters are actually numbers (not strings)
        // ArangoDB's DATE_SUBTRACT returns null if given a string, breaking time filters
        if (bindVars.hoursAgo !== undefined) {
          const originalType = typeof bindVars.hoursAgo;
          bindVars.hoursAgo = parseInt(bindVars.hoursAgo, 10) || 168;
          console.log('[DEBUG haven.query] hoursAgo parameter:', bindVars.hoursAgo, 'originalType:', originalType, 'fixedType:', typeof bindVars.hoursAgo);
        }
        if (bindVars.limit !== undefined) {
          bindVars.limit = parseInt(bindVars.limit, 10) || 100;
        }
        if (aql.includes('cutoffTime')) {
          console.log('[DEBUG haven.query] TIME FILTER AQL detected');
          console.log('[DEBUG haven.query] Full AQL:', aql);
        }
        // Only add orgId to bindVars if the query actually uses @orgId as a bind variable
        // (not just in collection names which were already replaced above)
        if (aql.includes("@orgId")) {
          bindVars.orgId = orgId;
        }

        // CRITICAL: ArangoDB doesn't support bind variables in traversal range (1..@maxDepth)
        // Must interpolate maxDepth directly into the query string
        console.log(
          "[DEBUG haven.query] bindVars before maxDepth check:",
          JSON.stringify(bindVars),
        );
        console.log(
          "[DEBUG haven.query] AQL contains 1..@maxDepth:",
          aql.includes("1..@maxDepth"),
        );
        if (bindVars.maxDepth !== undefined) {
          const depth = Math.min(
            Math.max(parseInt(bindVars.maxDepth, 10) || 2, 1),
            5,
          );
          aql = aql.replace(/1\.\.@maxDepth/g, `1..${depth}`);
          delete bindVars.maxDepth; // Remove from bind vars since we interpolated it
          this.logger.info(`Interpolated traversal depth: 1..${depth}`);
          console.log("[DEBUG haven.query] Interpolated depth:", depth);
        } else {
          console.log("[DEBUG haven.query] maxDepth NOT in bindVars");
        }

        this.logger.info(
          `Executing AQL for org ${orgId}: ${aql.substring(0, 200)}...`,
        );
        this.logger.info(`BindVars: ${JSON.stringify(bindVars)}`);

        try {
          const result = await orchestrator.arango.query(aql, bindVars);
          return result;
        } catch (error) {
          // Extract the actual error message from AppError or ArangoError
          const actualError = error.details?.error || error.message;

          // Gracefully handle missing collections - return empty array
          // This allows recipes to query collections that may not exist in all orgs
          if (
            actualError.includes("collection or view not found") ||
            actualError.includes("collection not found") ||
            error.code === 1203
          ) {
            this.logger.warn(
              `Collection not found (returning empty): ${actualError}`,
            );
            return [];
          }

          this.logger.error(`AQL query failed: ${actualError}`);
          this.logger.error(`Full AQL: ${aql}`);
          this.logger.error(`BindVars: ${JSON.stringify(bindVars)}`);
          throw new Error(`AQL query failed: ${actualError}`);
        }
      }
      throw new Error("ArangoDB not available");
    });

    this.handlers.set("haven.getNode", async (params, runtimeContext) => {
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      if (orchestrator?.arango) {
        return await orchestrator.arango.getDocument(
          params.collection,
          params.key,
        );
      }
      throw new Error("ArangoDB not available");
    });

    /**
     * haven.getCachedStats - Fast lookup of pre-computed dependency stats
     * Returns cached inboundCount, outboundCount, topDependents from node document
     * Use this for instant impact analysis without traversal
     */
    this.handlers.set(
      "haven.getCachedStats",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId = runtimeContext?.orgId || initContext.orgId;

        if (!orchestrator?.arango?.db) {
          throw new Error("ArangoDB not available");
        }

        const db = orchestrator.arango.db;
        const nodeId = params.nodeId || params.targetNodeId;

        if (!nodeId) {
          this.logger.warn("haven.getCachedStats: No nodeId provided");
          return null;
        }

        try {
          // Direct document lookup - O(1) operation
          const query = `
          LET node = DOCUMENT(@nodeId)
          RETURN node ? {
            _id: node._id,
            _key: node._key,
            name: node.name || node.fullName,
            label: node.label,
            type: node.type,
            inboundCount: node.inboundCount || 0,
            outboundCount: node.outboundCount || 0,
            topDependents: node.topDependents || [],
            statsComputedAt: node.statsComputedAt,
            hasCachedStats: node.statsComputedAt != null
          } : null
        `;

          const cursor = await db.query(query, { nodeId });
          const results = await cursor.all();
          const cached = results[0];

          if (cached?.hasCachedStats) {
            this.logger.info(
              `[getCachedStats] Cache HIT for ${nodeId}: ${cached.inboundCount} inbound, ${cached.outboundCount} outbound`,
            );
            return cached;
          } else {
            this.logger.info(
              `[getCachedStats] Cache MISS for ${nodeId} - no pre-computed stats`,
            );
            return null;
          }
        } catch (error) {
          this.logger.warn(
            `[getCachedStats] Lookup failed for ${nodeId}: ${error.message}`,
          );
          return null;
        }
      },
    );

    this.handlers.set("haven.getEdges", async (params, runtimeContext) => {
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      if (orchestrator?.arango) {
        const direction = params.direction || "any";
        const edgeCol = params.edgeCollection || "field_references";
        let aql;
        if (direction === "outbound") {
          aql = `FOR e IN ${edgeCol} FILTER e._from == @nodeId RETURN e`;
        } else if (direction === "inbound") {
          aql = `FOR e IN ${edgeCol} FILTER e._to == @nodeId RETURN e`;
        } else {
          aql = `FOR e IN ${edgeCol} FILTER e._from == @nodeId OR e._to == @nodeId RETURN e`;
        }
        return await orchestrator.arango.query(aql, { nodeId: params.nodeId });
      }
      throw new Error("ArangoDB not available");
    });

    this.handlers.set("haven.traverse", async (params, runtimeContext) => {
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      if (!orchestrator?.arango) {
        throw new Error("ArangoDB not available");
      }

      const dir = (params.direction || "outbound").toUpperCase();
      const min = params.minDepth || 1;
      const max = params.maxDepth || 3;
      const graphName = params.graph || "metadata_graph";
      const edgeCollections = params.edgeCollections;
      const orgId = runtimeContext?.orgId || params.orgId;
      const startNode = params.startNode;

      // Validate startNode
      if (!startNode) {
        this.logger?.warn?.("haven.traverse: No startNode provided");
        return [];
      }

      let aql;
      let bindVars = {};

      // Use edge collections if specified, otherwise use named graph
      if (
        edgeCollections &&
        Array.isArray(edgeCollections) &&
        edgeCollections.length > 0
      ) {
        // Substitute $orgId in edge collection names
        const resolvedCollections = edgeCollections.map((col) =>
          col.replace("$orgId", orgId).replace("@orgId", orgId),
        );

        // Build edge collection list for AQL
        const edgeList = resolvedCollections.join(", ");

        // For edge collection traversal, use DOCUMENT() to resolve the start node
        // since bind variables for start vertex don't work directly
        aql = `FOR v, e, p IN ${min}..${max} ${dir} DOCUMENT(@startNode) ${edgeList} RETURN { vertex: v, edge: e }`;
        bindVars = { startNode };

        this.logger?.info?.(
          `Traversing with edge collections: ${edgeList}, startNode: ${startNode}`,
        );
      } else {
        // Fall back to named graph (can use bind variable directly)
        aql = `FOR v, e, p IN ${min}..${max} ${dir} @startNode GRAPH @graph RETURN { vertex: v, edge: e }`;
        bindVars = { startNode, graph: graphName };
      }

      try {
        this.logger?.info?.(`Executing AQL: ${aql.substring(0, 150)}...`);
        const result = await orchestrator.arango.query(aql, bindVars);
        this.logger?.info?.(
          `Traverse result count: ${Array.isArray(result) ? result.length : "not array"}`,
        );
        return result;
      } catch (error) {
        const message =
          error?.message || error?.response?.body || String(error);
        const graphMissing =
          message.includes("graph not found") ||
          message.includes("graph definition not found");
        const collectionMissing =
          message.includes("collection not found") ||
          message.includes("or view not found");
        const startNotFound =
          message.includes("document not found") ||
          message.includes("start vertex not found");

        if (graphMissing || collectionMissing || startNotFound) {
          this.logger?.warn?.(`Graph traversal skipped: ${message}`);
          return [];
        }

        this.logger?.error?.(`Graph traversal failed: ${message}`);
        throw error;
      }
    });

    this.handlers.set("haven.fieldSprawl", async (params, runtimeContext) => {
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      if (orchestrator?.services?.technicalDebtAnalysis) {
        return await orchestrator.services.technicalDebtAnalysis.analyzeFieldSprawl(
          params.orgId,
          params.objectName,
        );
      }
      return { sprawlScore: 0, fields: [], count: 0 };
    });

    this.handlers.set(
      "haven.orphanedFields",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        if (orchestrator?.services?.technicalDebtAnalysis) {
          return await orchestrator.services.technicalDebtAnalysis.findOrphanedFields(
            params.orgId,
            params.objectName,
          );
        }
        return { count: 0, fields: [] };
      },
    );

    this.handlers.set("haven.highCoupling", async (params, runtimeContext) => {
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      if (orchestrator?.services?.technicalDebtAnalysis) {
        return await orchestrator.services.technicalDebtAnalysis.findHighCoupling(
          params.orgId,
          params.threshold,
        );
      }
      return { maxCoupling: 0, items: [] };
    });

    this.handlers.set("haven.formulaChains", async (params, runtimeContext) => {
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      if (orchestrator?.services?.technicalDebtAnalysis) {
        return await orchestrator.services.technicalDebtAnalysis.analyzeFormulaChains(
          params.orgId,
          params.minDepth,
        );
      }
      return { maxDepth: 0, chains: [] };
    });
  }

  registerComputeHandlers() {
    this.handlers.set("compute.aggregate", async (params) => {
      const { data, groupBy, metrics } = params;
      if (!Array.isArray(data)) return {};

      if (groupBy) {
        const groups = new Map();
        for (const item of data) {
          const key = item[groupBy] || "unknown";
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(item);
        }
        const result = {};
        for (const [key, items] of groups) {
          result[key] = this.computeMetrics(items, metrics);
        }
        return result;
      }
      return this.computeMetrics(data, metrics);
    });

    this.handlers.set("compute.filter", async (params) => {
      const { data, conditions } = params;
      if (!Array.isArray(data)) return [];
      return data.filter((item) => this.matchesConditions(item, conditions));
    });

    this.handlers.set("compute.sort", async (params) => {
      const { data, by, order } = params;
      if (!Array.isArray(data)) return [];
      return [...data].sort((a, b) => {
        const aVal = a[by] || 0;
        const bVal = b[by] || 0;
        return order === "asc" ? aVal - bVal : bVal - aVal;
      });
    });

    this.handlers.set("compute.top", async (params) => {
      const { data, n, by } = params;
      if (!Array.isArray(data)) return [];
      return [...data]
        .sort((a, b) => (b[by] || 0) - (a[by] || 0))
        .slice(0, n || 10);
    });

    this.handlers.set("compute.riskScore", async (params) => {
      const { factors } = params;
      let totalScore = 0,
        totalWeight = 0;
      for (const f of factors) {
        const normalized = Math.min((f.value || 0) / f.max, 1);
        totalScore += normalized * f.weight * 100;
        totalWeight += f.weight;
      }
      const score = totalWeight > 0 ? totalScore / totalWeight : 0;
      const level =
        score < 25
          ? "low"
          : score < 50
            ? "medium"
            : score < 75
              ? "high"
              : "critical";
      return { score: Math.round(score), level, factors };
    });

    this.handlers.set("compute.merge", async (params) => {
      const { sources, strategy, objects } = params;

      // Support "objects" param pattern used by documentation recipes
      // This returns the objects directly without transformation
      if (objects !== undefined) {
        return objects;
      }

      // Original sources/strategy pattern
      if (strategy === "concat") return sources?.flat() || [];
      if (strategy === "object") return Object.assign({}, ...(sources || []));
      return sources || {};
    });

    // Classify data items into categories based on pattern matching rules
    this.handlers.set("compute.classify", async (params) => {
      const { data, rules } = params;
      const results = [];
      const categoryBreakdown = {};

      for (const item of data || []) {
        // Check each item against all rules
        const itemStr = JSON.stringify(item).toLowerCase();
        const matchedCategories = [];

        for (const rule of rules || []) {
          try {
            const regex = new RegExp(rule.pattern, "i");
            if (regex.test(itemStr)) {
              matchedCategories.push({
                category: rule.category,
                frameworks: rule.frameworks || [],
              });
              // Track category counts
              categoryBreakdown[rule.category] =
                (categoryBreakdown[rule.category] || 0) + 1;
            }
          } catch (e) {
            // Invalid regex pattern, skip
          }
        }

        if (matchedCategories.length > 0) {
          results.push({
            ...item,
            classifications: matchedCategories,
          });
        }
      }

      return {
        classified: results,
        categoryBreakdown,
        total: results.length,
      };
    });

    // Build Salesforce execution order model - 6 canonical phases
    this.handlers.set("compute.executionModel", async (params) => {
      const {
        objectName,
        operation,
        triggers,
        flows,
        validationRules,
        apexClasses,
        includeManaged,
      } = params;

      // Salesforce's 6 canonical execution phases
      const phases = [
        {
          id: "before_save",
          name: "Before Save",
          order: 1,
          canModify: true,
          canBlock: true,
          items: [],
        },
        {
          id: "validation",
          name: "Validation",
          order: 2,
          canModify: false,
          canBlock: true,
          items: [],
        },
        {
          id: "after_save",
          name: "After Save",
          order: 3,
          canModify: false,
          canBlock: true,
          items: [],
        },
        {
          id: "automation",
          name: "Automation (Workflow/Process)",
          order: 4,
          canModify: true,
          canBlock: false,
          items: [],
        },
        {
          id: "rollup",
          name: "Rollup & Cross-Object",
          order: 5,
          canModify: true,
          canBlock: false,
          items: [],
        },
        {
          id: "async",
          name: "Async Operations",
          order: 6,
          canModify: false,
          canBlock: false,
          items: [],
        },
      ];

      const warnings = [];
      const fieldModifications = new Map(); // field -> [{ automation, phase, type }]

      // Helper to track field modifications
      const trackFieldModification = (
        field,
        automationName,
        automationType,
        phaseId,
      ) => {
        if (!field) return;
        const key = field.toLowerCase();
        if (!fieldModifications.has(key)) {
          fieldModifications.set(key, []);
        }
        fieldModifications.get(key).push({
          field: field,
          automation: automationName,
          type: automationType,
          phase: phaseId,
        });
      };

      // Process triggers - categorize by timing (field names from ingested data)
      for (const trigger of triggers || []) {
        const item = {
          type: "ApexTrigger",
          name: trigger.name || trigger.fullName,
          apiName: trigger.name,
          isManaged: false,
          fieldsModified: [], // Triggers can modify any field - would need code analysis
        };

        if (
          trigger.usageBeforeInsert ||
          trigger.usageBeforeUpdate ||
          trigger.usageBeforeDelete
        ) {
          phases[0].items.push({ ...item, timing: "before" });
        }
        if (
          trigger.usageAfterInsert ||
          trigger.usageAfterUpdate ||
          trigger.usageAfterDelete ||
          trigger.usageAfterUndelete
        ) {
          phases[2].items.push({ ...item, timing: "after" });
        }
      }

      // Process flows - categorize by type and extract field modifications
      for (const flow of flows || []) {
        // Extract fields modified by this flow
        const flowFieldsModified = [];

        // Check recordUpdates for field assignments
        if (flow.recordUpdates?.inputAssignments) {
          const assignments = Array.isArray(flow.recordUpdates.inputAssignments)
            ? flow.recordUpdates.inputAssignments
            : [flow.recordUpdates.inputAssignments];
          for (const assignment of assignments) {
            if (assignment.field) {
              flowFieldsModified.push(assignment.field);
            }
          }
        }

        // Also check for multiple recordUpdates elements (array case)
        if (Array.isArray(flow.recordUpdates)) {
          for (const update of flow.recordUpdates) {
            if (update.inputAssignments) {
              const assignments = Array.isArray(update.inputAssignments)
                ? update.inputAssignments
                : [update.inputAssignments];
              for (const assignment of assignments) {
                if (assignment.field) {
                  flowFieldsModified.push(assignment.field);
                }
              }
            }
          }
        }

        const item = {
          type: "Flow",
          name: flow.label || flow.name || flow.fullName,
          apiName: flow.name || flow.fullName,
          processType: flow.processType,
          triggerObject: flow.triggerObject,
          isManaged: false,
          fieldsModified: flowFieldsModified,
        };

        // Determine phase and track modifications
        let phaseId = "after_save";
        if (
          flow.processType === "AutoLaunchedFlow" &&
          flow.start?.recordTriggerType === "Create"
        ) {
          phases[0].items.push(item);
          phaseId = "before_save";
        } else if (flow.triggerObject) {
          phases[2].items.push(item);
          phaseId = "after_save";
        } else if (flow.processType === "AutoLaunchedFlow") {
          phases[5].items.push(item);
          phaseId = "async";
        }

        // Track field modifications
        for (const field of flowFieldsModified) {
          trackFieldModification(field, item.name, "Flow", phaseId);
        }
      }

      // Process validation rules (field names from ingested data)
      for (const rule of validationRules || []) {
        phases[1].items.push({
          type: "ValidationRule",
          name: rule.name || rule.fullName,
          apiName: rule.fullName,
          errorMessage: rule.errorMessage,
          isActive: rule.active,
          fieldsModified: [], // Validation rules don't modify fields
        });
      }

      // Note: Workflow Rules are deprecated/EOL (Jan 2025) - not queried

      // Count by type across all phases
      const allItems = phases.flatMap((p) => p.items);
      const triggerCount = allItems.filter(
        (i) => i.type === "ApexTrigger",
      ).length;
      const flowCount = allItems.filter((i) => i.type === "Flow").length;
      const validationCount = allItems.filter(
        (i) => i.type === "ValidationRule",
      ).length;
      const classCount = (apexClasses || []).length;
      const totalCount = allItems.length;

      // Build summary
      const summary = {
        objectName,
        operation: operation || "UPDATE",
        total: totalCount,
        triggers: triggerCount,
        flows: flowCount,
        validations: validationCount,
        classes: classCount,
        beforeSave: phases[0].items.length,
        afterSave: phases[2].items.length,
        rollups: phases[4].items.length,
        async: phases[5].items.length,
        complexity:
          totalCount > 20 ? "High" : totalCount > 10 ? "Medium" : "Low",
      };

      // Check for potential issues
      if (phases[0].items.length > 3) {
        warnings.push({
          severity: "warning",
          type: "performance",
          message: `${phases[0].items.length} before-save automations may cause performance issues`,
        });
      }

      if (phases[2].items.length > 5) {
        warnings.push({
          severity: "warning",
          type: "recursion",
          message: `${phases[2].items.length} after-save automations increase recursion risk`,
        });
      }

      // Detect field conflicts - same field modified by multiple automations
      const fieldConflicts = [];
      for (const [field, modifications] of fieldModifications.entries()) {
        if (modifications.length > 1) {
          // Group by phase to identify cross-phase conflicts (more severe)
          const phases = new Set(modifications.map((m) => m.phase));
          const isCrossPhase = phases.size > 1;

          fieldConflicts.push({
            field: modifications[0].field, // Use original case
            modifiedBy: modifications.map((m) => ({
              name: m.automation,
              type: m.type,
              phase: m.phase,
            })),
            count: modifications.length,
            severity: isCrossPhase ? "high" : "medium",
            isCrossPhase,
          });
        }
      }

      // Add field conflict warnings
      for (const conflict of fieldConflicts) {
        const automationList = conflict.modifiedBy
          .map((m) => `${m.type}: ${m.name}`)
          .join(", ");

        warnings.push({
          severity: conflict.severity === "high" ? "error" : "warning",
          type: "field-conflict",
          field: conflict.field,
          message: `Field "${conflict.field}" modified by ${conflict.count} automations: ${automationList}`,
          details: conflict,
        });
      }

      // Add conflict count to summary
      summary.fieldConflicts = fieldConflicts.length;

      // Detect recursion risks
      const recursionRisks = [];

      // Note: Workflow Rules recursion check removed - Workflow Rules deprecated/EOL (Jan 2025)

      // Risk: After-save flows that update the triggering record
      for (const flow of flows || []) {
        if (flow.triggerObject && flow.recordUpdates) {
          // Check if it updates $Record (the triggering record)
          const updates = Array.isArray(flow.recordUpdates)
            ? flow.recordUpdates
            : [flow.recordUpdates];
          for (const update of updates) {
            if (
              update.inputReference === "$Record" ||
              update.inputReference === "$Record__Prior"
            ) {
              recursionRisks.push({
                type: "flow-self-update",
                severity: "medium",
                automation: flow.fullName || flow.name,
                automationType: "Flow",
                reason: "After-save flow updates the triggering record",
                impact:
                  "Can cause flow to re-trigger itself (Salesforce has built-in protection but still a risk)",
              });
              break;
            }
          }
        }
      }

      // Risk 3: Multiple after-save triggers (no guaranteed order, can conflict)
      const afterTriggers = phases[2].items.filter(
        (i) => i.type === "ApexTrigger",
      );
      if (afterTriggers.length > 1) {
        recursionRisks.push({
          type: "multiple-after-triggers",
          severity: "medium",
          automation: afterTriggers.map((t) => t.name).join(", "),
          automationType: "ApexTrigger",
          count: afterTriggers.length,
          reason: `${afterTriggers.length} after-save triggers with no guaranteed execution order`,
          impact:
            "Triggers may interfere with each other; if one updates records, others may re-fire",
        });
      }

      // Risk 4: High volume of after-save automations (general recursion risk)
      const afterSaveCount = phases[2].items.length + phases[3].items.length;
      if (afterSaveCount > 10) {
        recursionRisks.push({
          type: "high-automation-density",
          severity: "warning",
          count: afterSaveCount,
          reason: `${afterSaveCount} automations run after save`,
          impact:
            "High density increases chance of unintended recursion chains",
        });
      }

      // Risk 5: Field conflict + reevaluate = almost guaranteed recursion
      for (const conflict of fieldConflicts) {
        const hasReevaluate = recursionRisks.some(
          (r) => r.type === "workflow-reevaluate" && r.field === conflict.field,
        );
        if (hasReevaluate) {
          recursionRisks.push({
            type: "conflict-with-reevaluate",
            severity: "critical",
            field: conflict.field,
            reason: `Field "${conflict.field}" has both conflicts AND workflow re-evaluation`,
            impact:
              "HIGH RISK: Multiple automations modify this field, and re-evaluation is enabled",
          });
        }
      }

      summary.recursionRisks = recursionRisks.length;

      // Cross-Object Cascade Detection
      // Find what other objects are touched by automations on this object
      const crossObjectCascade = [];
      const touchedObjects = new Map(); // objectName -> { creates: [], updates: [], deletes: [] }

      for (const flow of flows || []) {
        // Check recordCreates
        if (flow.recordCreates) {
          const creates = Array.isArray(flow.recordCreates)
            ? flow.recordCreates
            : [flow.recordCreates];
          for (const create of creates) {
            if (create.object && create.object !== objectName) {
              if (!touchedObjects.has(create.object)) {
                touchedObjects.set(create.object, {
                  creates: [],
                  updates: [],
                  deletes: [],
                  automations: [],
                });
              }
              touchedObjects.get(create.object).creates.push({
                flow: flow.fullName || flow.name,
                type: "recordCreate",
              });
              touchedObjects
                .get(create.object)
                .automations.push(flow.fullName || flow.name);
            }
          }
        }

        // Check recordUpdates
        if (flow.recordUpdates) {
          const updates = Array.isArray(flow.recordUpdates)
            ? flow.recordUpdates
            : [flow.recordUpdates];
          for (const update of updates) {
            const targetObj =
              update.object ||
              update.inputReference?.replace("$Record", "").replace(".", "");
            if (
              targetObj &&
              targetObj !== objectName &&
              targetObj !== "$Record" &&
              targetObj !== "$Record__Prior"
            ) {
              if (!touchedObjects.has(targetObj)) {
                touchedObjects.set(targetObj, {
                  creates: [],
                  updates: [],
                  deletes: [],
                  automations: [],
                });
              }
              touchedObjects.get(targetObj).updates.push({
                flow: flow.fullName || flow.name,
                type: "recordUpdate",
              });
              touchedObjects
                .get(targetObj)
                .automations.push(flow.fullName || flow.name);
            }
          }
        }

        // Check recordDeletes
        if (flow.recordDeletes) {
          const deletes = Array.isArray(flow.recordDeletes)
            ? flow.recordDeletes
            : [flow.recordDeletes];
          for (const del of deletes) {
            if (del.object && del.object !== objectName) {
              if (!touchedObjects.has(del.object)) {
                touchedObjects.set(del.object, {
                  creates: [],
                  updates: [],
                  deletes: [],
                  automations: [],
                });
              }
              touchedObjects.get(del.object).deletes.push({
                flow: flow.fullName || flow.name,
                type: "recordDelete",
              });
              touchedObjects
                .get(del.object)
                .automations.push(flow.fullName || flow.name);
            }
          }
        }
      }

      // Build cascade array
      for (const [obj, ops] of touchedObjects) {
        crossObjectCascade.push({
          object: obj,
          operations: {
            creates: ops.creates.length,
            updates: ops.updates.length,
            deletes: ops.deletes.length,
          },
          triggeredBy: [...new Set(ops.automations)],
          severity:
            ops.creates.length + ops.updates.length > 3
              ? "high"
              : ops.creates.length + ops.updates.length > 1
                ? "medium"
                : "low",
          reason: `${ops.creates.length} creates, ${ops.updates.length} updates, ${ops.deletes.length} deletes on ${obj}`,
        });
      }

      summary.crossObjectCascade = crossObjectCascade.length;

      return {
        phases,
        summary,
        warnings,
        fieldConflicts,
        recursionRisks,
        crossObjectCascade,
      };
    });

    // Apex summary computation for apex-overview recipe
    this.handlers.set("compute.apexSummary", async (params) => {
      const { classes = [], triggers = [] } = params;

      // Categorize classes
      const categorizedClasses = classes.map((cls) => {
        const name = cls.name || "";
        let category = "Other";
        let complexity = "Low";

        // Determine category based on naming conventions
        if (
          name.endsWith("Test") ||
          name.includes("Test_") ||
          name.startsWith("Test")
        ) {
          category = "Test";
        } else if (name.endsWith("Controller") || name.endsWith("Ctrl")) {
          category = "Controller";
        } else if (name.endsWith("Service") || name.endsWith("Svc")) {
          category = "Service";
        } else if (
          name.endsWith("Handler") ||
          name.endsWith("TriggerHandler")
        ) {
          category = "Handler";
        } else if (name.endsWith("Batch") || name.includes("Batch")) {
          category = "Batch";
        } else if (name.endsWith("Scheduler") || name.endsWith("Schedulable")) {
          category = "Scheduler";
        } else if (
          name.endsWith("Util") ||
          name.endsWith("Utils") ||
          name.endsWith("Helper")
        ) {
          category = "Utility";
        } else if (name.endsWith("DTO") || name.endsWith("Wrapper")) {
          category = "DTO/Wrapper";
        }

        // Determine complexity based on length and methods
        const length = cls.lengthWithoutComments || 0;
        const methodCount = cls.methods?.length || 0;
        if (length > 1000 || methodCount > 20) {
          complexity = "High";
        } else if (length > 300 || methodCount > 10) {
          complexity = "Medium";
        }

        return {
          ...cls,
          category,
          complexity,
        };
      });

      // Group triggers by object
      const triggersByObject = [];
      const triggerMap = new Map();
      for (const trigger of triggers) {
        const objName = trigger.objectName || "Unknown";
        if (!triggerMap.has(objName)) {
          triggerMap.set(objName, []);
        }
        triggerMap.get(objName).push(trigger);
      }
      for (const [object, objTriggers] of triggerMap) {
        triggersByObject.push({
          object,
          triggerCount: objTriggers.length,
          triggers: objTriggers.map(t => t.name),
          risk:
            objTriggers.length > 2
              ? "High"
              : objTriggers.length > 1
                ? "Medium"
                : "Low",
        });
      }

      // Compute summary stats
      const testClasses = categorizedClasses.filter(
        (c) => c.category === "Test",
      ).length;
      const objectsWithTriggers = triggersByObject.length;

      const summary = {
        totalClasses: classes.length,
        totalTriggers: triggers.length,
        testClasses,
        objectsWithTriggers,
        healthScore:
          testClasses > 0 && triggers.length > 0
            ? Math.round(
                (testClasses / Math.max(1, classes.length - testClasses)) * 100,
              )
            : 0,
      };

      // Generate insights
      const insights = [];
      if (summary.healthScore < 50) {
        insights.push(
          `Test coverage appears low - ${testClasses} test classes for ${classes.length - testClasses} production classes`,
        );
      }
      if (objectsWithTriggers > 0) {
        const multiTriggerObjs = triggersByObject.filter(
          (t) => t.triggerCount > 1,
        );
        if (multiTriggerObjs.length > 0) {
          insights.push(
            `${multiTriggerObjs.length} objects have multiple triggers - consider consolidating`,
          );
        }
      }
      if (
        categorizedClasses.filter((c) => c.complexity === "High").length > 0
      ) {
        insights.push(
          `${categorizedClasses.filter((c) => c.complexity === "High").length} classes have high complexity`,
        );
      }

      // Generate recommendations
      const recommendations = [];
      if (summary.healthScore < 30) {
        recommendations.push(
          "Increase test coverage to at least 75% for better deployability",
        );
      }
      const multiTriggerObjects = triggersByObject.filter(
        (t) => t.triggerCount > 1,
      );
      for (const obj of multiTriggerObjects.slice(0, 3)) {
        recommendations.push(
          `Consolidate ${obj.triggerCount} triggers on ${obj.object} into a single trigger handler pattern`,
        );
      }

      return {
        summary,
        classes: categorizedClasses,
        triggers,
        triggersByObject,
        insights,
        recommendations,
      };
    });

    /**
     * Theme Constructor for Architectural Intelligence Documents
     *
     * Synthesizes signals into bounded architectural interpretations.
     * EVERY interpretation includes: basis, temporalQualifier, confidence.
     * NO raw lists, NO inventory enumerations, NO tactical prescriptions.
     *
     * Output format per interpretation:
     * {
     *   interpretation: "Synthesized insight statement",
     *   basis: ["signal1", "signal2"],
     *   temporalQualifier: "recent|persistent|improving|accelerating|stable",
     *   confidence: "high|medium|exploratory"
     * }
     */
    this.handlers.set("compute.themeConstruct", async (params) => {
      const { signals, salienceThreshold = 0.3 } = params;

      // Structured themes with proper schema
      const themes = {
        behavior: [],
        governance: [],
        drift: [],
        fragility: [],
        opportunity: []
      };

      const evidenceRefs = [];
      const facts = [];

      // Helper to determine temporal qualifier from metrics
      const getTemporalQualifier = (v30, v60, v90) => {
        if (v30 === 0 && v60 === 0 && v90 === 0) return 'stable';
        const recentRatio = v30 / Math.max(v90, 1);
        if (recentRatio > 2) return 'accelerating';
        if (recentRatio > 1.2) return 'recent';
        if (v90 > v30 * 2) return 'improving';
        return 'persistent';
      };

      // Helper to determine confidence from signal strength
      const getConfidence = (count, thresholdHigh, thresholdMedium) => {
        if (count >= thresholdHigh) return 'high';
        if (count >= thresholdMedium) return 'medium';
        return 'exploratory';
      };

      // Process each signal source
      for (const signalData of signals || []) {
        if (!signalData) continue;

        const signalType = signalData.signalType || 'unknown';
        const metrics = signalData.metrics || {};

        switch (signalType) {
          case 'behavior': {
            const totalFlows = signalData.flowComplexity?.length || 0;
            const highComplexity = (signalData.flowComplexity || []).filter(f => f.complexityScore > 30);
            const highCoupling = (signalData.couplingMetrics || []).filter(c => c.inboundRefs > 100);
            const denseObjects = (signalData.automationDensity || []).filter(o => o.totalAutomation > 5);

            // Record facts (counts only, no lists)
            facts.push({ category: 'behavior', metric: 'activeFlows', value: totalFlows });
            facts.push({ category: 'behavior', metric: 'highComplexityFlows', value: highComplexity.length });
            facts.push({ category: 'behavior', metric: 'highCouplingFields', value: highCoupling.length });

            // Synthesize behavior interpretation
            if (highComplexity.length > 0 || highCoupling.length > 0 || denseObjects.length > 0) {
              themes.behavior.push({
                interpretation: `System exhibits ${highComplexity.length > 5 ? 'significant' : 'moderate'} automation complexity with ${highCoupling.length} high-coupling fields and ${denseObjects.length} objects with concentrated automation`,
                basis: [
                  highComplexity.length > 0 ? `${highComplexity.length} flows exceed complexity threshold (>30)` : null,
                  highCoupling.length > 0 ? `${highCoupling.length} fields have >100 inbound references` : null,
                  denseObjects.length > 0 ? `${denseObjects.length} objects have 5+ automations` : null
                ].filter(Boolean),
                temporalQualifier: 'persistent',
                confidence: getConfidence(highComplexity.length + highCoupling.length, 15, 5)
              });
              evidenceRefs.push(...highComplexity.slice(0, 3).map(f => `Flow:${f.name}`));
              evidenceRefs.push(...highCoupling.slice(0, 3).map(c => `Field:${c.fieldName}`));
            }

            // Entry point patterns
            const entryPoints = signalData.entryPoints?.[0] || signalData.entryPoints || {};
            if (entryPoints.recordTriggered || entryPoints.scheduled || entryPoints.screenFlows) {
              themes.behavior.push({
                interpretation: `Execution enters primarily through ${entryPoints.recordTriggered > entryPoints.screenFlows ? 'record-triggered automation' : 'user-initiated screen flows'}`,
                basis: [
                  `${entryPoints.recordTriggered || 0} record-triggered flows`,
                  `${entryPoints.screenFlows || 0} screen flows`,
                  `${entryPoints.scheduled || 0} scheduled processes`
                ],
                temporalQualifier: 'stable',
                confidence: 'high'
              });
            }
            break;
          }

          case 'governance': {
            const modifyAllProfiles = (signalData.profiles || []).filter(p => p.hasModifyAll);
            const viewAllProfiles = (signalData.profiles || []).filter(p => p.hasViewAll);
            const apexNoSharing = signalData.apexWithoutSharing?.length || 0;
            const connectedApps = signalData.connectedApps?.length || 0;

            // Record facts
            facts.push({ category: 'governance', metric: 'profilesWithModifyAll', value: modifyAllProfiles.length });
            facts.push({ category: 'governance', metric: 'apexWithoutSharing', value: apexNoSharing });
            facts.push({ category: 'governance', metric: 'connectedApps', value: connectedApps });

            // Synthesize governance interpretation
            if (modifyAllProfiles.length > 0 || apexNoSharing > 10) {
              themes.governance.push({
                interpretation: `Permission model shows ${modifyAllProfiles.length > 3 ? 'elevated' : 'standard'} administrative access patterns with ${apexNoSharing > 10 ? 'significant' : 'some'} Apex classes lacking explicit sharing declarations`,
                basis: [
                  modifyAllProfiles.length > 0 ? `${modifyAllProfiles.length} profiles have ModifyAllData permission` : null,
                  viewAllProfiles.length > 0 ? `${viewAllProfiles.length} profiles have ViewAllData permission` : null,
                  apexNoSharing > 0 ? `${apexNoSharing} Apex classes without explicit sharing model` : null
                ].filter(Boolean),
                temporalQualifier: 'persistent',
                confidence: getConfidence(modifyAllProfiles.length, 5, 2)
              });
              evidenceRefs.push(...modifyAllProfiles.slice(0, 3).map(p => `Profile:${p.name}`));
            }

            // Integration exposure
            if (connectedApps > 0) {
              themes.governance.push({
                interpretation: `${connectedApps} connected apps indicate external integration surface`,
                basis: [`${connectedApps} OAuth/SAML connected applications configured`],
                temporalQualifier: 'stable',
                confidence: 'high'
              });
            }
            break;
          }

          case 'drift': {
            const v30 = metrics.totalChanges30d || 0;
            const v60 = metrics.totalChanges60d || 0;
            const v90 = metrics.totalChanges90d || 0;
            const volatileComponents = signalData.volatileComponents || [];
            const highImpact = signalData.highImpactChanges || [];
            const highlyVolatile = volatileComponents.filter(c => c.classification === 'highly-volatile');

            // Record facts
            facts.push({ category: 'drift', metric: 'changes30d', value: v30 });
            facts.push({ category: 'drift', metric: 'changes60d', value: v60 });
            facts.push({ category: 'drift', metric: 'changes90d', value: v90 });
            facts.push({ category: 'drift', metric: 'volatileComponents', value: volatileComponents.length });

            const temporalQualifier = getTemporalQualifier(v30, v60, v90);

            // Synthesize drift interpretation
            if (v30 > 0 || v60 > 0 || v90 > 0) {
              themes.drift.push({
                interpretation: `Change velocity is ${temporalQualifier === 'accelerating' ? 'accelerating' : temporalQualifier === 'improving' ? 'decreasing' : 'steady'} with ${v30} changes in last 30 days${highlyVolatile.length > 0 ? ` and ${highlyVolatile.length} components showing high volatility` : ''}`,
                basis: [
                  `${v30} metadata changes in 30 days`,
                  `${v60} changes in 60 days`,
                  `${v90} changes in 90 days`,
                  highlyVolatile.length > 0 ? `${highlyVolatile.length} highly volatile components (10+ changes)` : null
                ].filter(Boolean),
                temporalQualifier,
                confidence: getConfidence(v90, 50, 10)
              });
            }

            // High-impact changes
            if (highImpact.length > 0) {
              themes.drift.push({
                interpretation: `${highImpact.length} recent changes have high impact scores, indicating potential downstream effects`,
                basis: [`${highImpact.length} changes with impact score >= 7 in last 30 days`],
                temporalQualifier: 'recent',
                confidence: 'high'
              });
              evidenceRefs.push(...highImpact.slice(0, 3).map(c => `Change:${c.component}`));
            }
            break;
          }

          case 'fragility': {
            const criticalFields = (signalData.highCentralityFields || []).filter(f => f.blastRadiusLevel === 'critical');
            const highFields = (signalData.highCentralityFields || []).filter(f => f.blastRadiusLevel === 'high');
            const orphanedFields = signalData.orphanedComponents?.orphanedFields?.length || 0;
            const orphanedFlows = signalData.orphanedComponents?.orphanedFlows?.length || 0;
            const complexFormulas = signalData.complexFormulas?.length || 0;
            const largeApex = signalData.largeApexClasses?.length || 0;
            const conflictRisk = (signalData.automationConflictRisk || []).filter(o => o.conflictRisk === 'high');

            // Record facts
            facts.push({ category: 'fragility', metric: 'criticalBlastRadius', value: criticalFields.length });
            facts.push({ category: 'fragility', metric: 'highBlastRadius', value: highFields.length });
            facts.push({ category: 'fragility', metric: 'orphanedFields', value: orphanedFields });
            facts.push({ category: 'fragility', metric: 'complexFormulas', value: complexFormulas });

            // Synthesize fragility interpretation
            if (criticalFields.length > 0 || highFields.length > 0) {
              themes.fragility.push({
                interpretation: `${criticalFields.length + highFields.length} fields represent structural fragility points with significant blast radius - changes to these fields would cascade widely`,
                basis: [
                  criticalFields.length > 0 ? `${criticalFields.length} fields with 500+ inbound references (critical)` : null,
                  highFields.length > 0 ? `${highFields.length} fields with 200-500 inbound references (high)` : null
                ].filter(Boolean),
                temporalQualifier: 'persistent',
                confidence: 'high'
              });
              evidenceRefs.push(...criticalFields.slice(0, 3).map(f => `Field:${f.component}`));
            }

            // Automation conflict risk
            if (conflictRisk.length > 0) {
              themes.fragility.push({
                interpretation: `${conflictRisk.length} objects have overlapping automation that may cause execution order conflicts or recursion`,
                basis: [`${conflictRisk.length} objects with 5+ triggered automations on same DML event`],
                temporalQualifier: 'persistent',
                confidence: 'medium'
              });
              evidenceRefs.push(...conflictRisk.slice(0, 3).map(o => `Object:${o.objectName}`));
            }

            // Complexity fragility
            if (complexFormulas > 0 || largeApex > 0) {
              themes.fragility.push({
                interpretation: `Declarative and code complexity creates maintenance fragility in ${complexFormulas + largeApex} components`,
                basis: [
                  complexFormulas > 0 ? `${complexFormulas} formula fields exceed 1000 characters` : null,
                  largeApex > 0 ? `${largeApex} Apex classes exceed 500 lines` : null
                ].filter(Boolean),
                temporalQualifier: 'persistent',
                confidence: getConfidence(complexFormulas + largeApex, 10, 3)
              });
            }

            // Orphaned components become opportunities
            if (orphanedFields > 10 || orphanedFlows > 5) {
              themes.opportunity.push({
                interpretation: `Cleanup opportunity exists in ${orphanedFields} unused custom fields and ${orphanedFlows} inactive flows`,
                basis: [
                  orphanedFields > 0 ? `${orphanedFields} custom fields with zero inbound references` : null,
                  orphanedFlows > 0 ? `${orphanedFlows} flows in non-active state` : null
                ].filter(Boolean),
                temporalQualifier: 'stable',
                confidence: 'exploratory'
              });
            }
            break;
          }
        }
      }

      // Cross-reference themes to identify additional opportunities
      const hasCouplingIssues = themes.behavior.some(t => t.interpretation.includes('coupling'));
      const hasDriftIssues = themes.drift.some(t => t.interpretation.includes('accelerating') || t.interpretation.includes('volatile'));

      if (hasCouplingIssues && hasDriftIssues) {
        themes.opportunity.push({
          interpretation: 'High coupling combined with elevated change velocity suggests stabilization would reduce risk before further development',
          basis: ['Cross-reference: behavior coupling signals + drift velocity signals'],
          temporalQualifier: 'recent',
          confidence: 'medium'
        });
      }

      // Filter by salience (based on confidence level)
      const confidenceWeight = { high: 1.0, medium: 0.6, exploratory: 0.3 };
      const filteredThemes = {};
      for (const [category, categoryThemes] of Object.entries(themes)) {
        filteredThemes[category] = categoryThemes
          .filter(t => (confidenceWeight[t.confidence] || 0.5) >= salienceThreshold)
          .slice(0, 5); // Max 5 interpretations per category
      }

      return {
        themes: filteredThemes,
        facts,
        evidenceRefs: [...new Set(evidenceRefs)],
        signalCounts: {
          behavior: filteredThemes.behavior.length,
          governance: filteredThemes.governance.length,
          drift: filteredThemes.drift.length,
          fragility: filteredThemes.fragility.length,
          opportunity: filteredThemes.opportunity.length
        }
      };
    });
  }

  registerFormatHandlers() {
    this.handlers.set("format.table", async (params) => {
      return { type: "table", columns: params.columns, rows: params.data };
    });

    this.handlers.set("format.summary", async (params) => {
      return { type: "summary", template: params.template, data: params.data };
    });

    this.handlers.set("format.cards", async (params) => {
      const cards = (params.data || []).map((item) => ({
        title: item[params.titleField],
        subtitle: params.subtitleField ? item[params.subtitleField] : undefined,
        metric: params.metricField ? item[params.metricField] : undefined,
        data: item,
      }));
      return { type: "cards", cards };
    });

    this.handlers.set("format.markdown", async (params) => {
      let result = params.template;
      if (typeof params.data === "object") {
        for (const [key, value] of Object.entries(params.data)) {
          result = result.replace(
            new RegExp(`\\{\\{${key}\\}\\}`, "g"),
            String(value),
          );
        }
      }
      return result;
    });

    /**
     * format.graph - Transform recipe data into Cytoscape-compatible graph visualization
     *
     * This is the key handler for AI-centric graph analysis.
     * It takes nodes and edges from recipe steps and formats them for visualization.
     *
     * Input nodes should have: { id, type, label, flags?, metrics? }
     * Input edges should have: { from, to, type, label? }
     *
     * Output conforms to GraphSliceResponse for Cytoscape rendering.
     */
    this.handlers.set("format.graph", async (params) => {
      const {
        nodes = [],
        edges = [],
        centerNode = null,
        layout = "cose",
        nodeStyles = {},
        maxNodes = 50,
      } = params;

      // Normalize and deduplicate nodes
      const nodeMap = new Map();
      for (const node of nodes) {
        if (!node || !node.id) continue;

        const id = String(node.id);
        if (!nodeMap.has(id)) {
          nodeMap.set(id, {
            id,
            type: node.type || this.inferTypeFromId(id),
            label: node.label || node.name || id.split("/").pop(),
            flags: node.flags || [],
            metrics: node.metrics || {},
            isCenter: id === centerNode,
          });
        }
      }

      // Apply maxNodes limit (prioritize center node and high-metric nodes)
      let finalNodes = Array.from(nodeMap.values());
      if (finalNodes.length > maxNodes) {
        // Keep center node, sort rest by importance/degree
        const center = finalNodes.filter((n) => n.isCenter);
        const rest = finalNodes
          .filter((n) => !n.isCenter)
          .sort((a, b) => {
            const aScore =
              (a.metrics?.importanceScore || 0) +
              (a.metrics?.inboundCount || 0);
            const bScore =
              (b.metrics?.importanceScore || 0) +
              (b.metrics?.inboundCount || 0);
            return bScore - aScore;
          })
          .slice(0, maxNodes - center.length);
        finalNodes = [...center, ...rest];
      }

      const finalNodeIds = new Set(finalNodes.map((n) => n.id));

      // Normalize and filter edges
      const edgeSet = new Set();
      const finalEdges = [];
      for (const edge of edges) {
        if (!edge) continue;

        const from = String(edge.from || edge._from || edge.source);
        const to = String(edge.to || edge._to || edge.target);

        // Only include edges where both nodes exist
        if (!finalNodeIds.has(from) || !finalNodeIds.has(to)) continue;

        const edgeId = `${from}->${to}`;
        if (edgeSet.has(edgeId)) continue;
        edgeSet.add(edgeId);

        finalEdges.push({
          id: edgeId,
          from,
          to,
          type: edge.type || edge.edgeType || "REFERENCES",
          label: edge.label || edge.type || edge.edgeType || "",
        });
      }

      // Apply node styling based on type and flags
      const styledNodes = finalNodes.map((node) => {
        const style = nodeStyles[node.type] || {};
        const flagStyles = (node.flags || [])
          .map((f) => nodeStyles[`flag:${f}`] || {})
          .reduce((acc, s) => ({ ...acc, ...s }), {});

        return {
          ...node,
          style: { ...style, ...flagStyles },
        };
      });

      return {
        type: "graph",
        layout,
        nodeCount: styledNodes.length,
        edgeCount: finalEdges.length,
        centerNode,
        nodes: styledNodes,
        edges: finalEdges,
      };
    });
  }

  /**
   * Infer node type from ID pattern
   */
  inferTypeFromId(id) {
    if (id.includes("_fields/")) return "Field";
    if (id.includes("_flows/")) return "Flow";
    if (id.includes("_apex_classes/")) return "ApexClass";
    if (id.includes("_apex_triggers/")) return "ApexTrigger";
    if (id.includes("_validation_rules/")) return "ValidationRule";
    if (id.includes("_reports/")) return "Report";
    if (id.includes("_layouts/")) return "Layout";
    if (id.includes("_profiles/")) return "Profile";
    if (id.includes("_permission_sets/")) return "PermissionSet";
    return "Unknown";
  }

  registerLLMHandlers(initContext) {
    // Helper to summarize large data arrays for LLM to avoid overloading
    // Limits arrays to MAX_ITEMS and adds summary counts
    const MAX_LLM_ITEMS = 25;
    const summarizeDataForLLM = (data) => {
      if (!data || typeof data !== "object") return data;

      const summarized = {};
      for (const [key, value] of Object.entries(data)) {
        if (Array.isArray(value)) {
          // Summarize arrays - keep first N items and add count
          const totalCount = value.length;
          if (totalCount > MAX_LLM_ITEMS) {
            summarized[key] = value.slice(0, MAX_LLM_ITEMS);
            summarized[`${key}Count`] = totalCount;
            summarized[`${key}Truncated`] = true;
          } else {
            summarized[key] = value;
            summarized[`${key}Count`] = totalCount;
          }
        } else if (typeof value === "object" && value !== null) {
          // Recursively summarize nested objects
          summarized[key] = summarizeDataForLLM(value);
        } else {
          summarized[key] = value;
        }
      }
      return summarized;
    };

    // Helper to call LLM through orchestrator with structured output support
    // INCLUDES RECIPE-SCOPED CACHING: Each recipe has its own cache namespace
    const callLLM = async (
      runtimeContext,
      systemPrompt,
      userPrompt,
      temperature = 0.3,
      maxTokens = 2000,
      outputSchema = null,
    ) => {
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      const orgId = runtimeContext?.orgId || initContext.orgId || "system";
      const userId = runtimeContext?.userId || "analytics";
      const cache = initContext.cache || runtimeContext?.cache;
      const recipeId = runtimeContext?.recipeId || "unknown";

      if (!orchestrator)
        throw new Error("Orchestrator not available for LLM calls");

      // Generate RECIPE-SCOPED cache key
      // Format: llm:recipe:{recipeId}:{orgId}:{promptHash}
      const crypto = await import("crypto");
      const promptHash = crypto
        .createHash("sha256")
        .update(systemPrompt || "")
        .update(userPrompt || "")
        .update(String(temperature))
        .update(String(maxTokens))
        .digest("hex")
        .substring(0, 16);
      const cacheKey = `llm:recipe:${recipeId}:${orgId}:${promptHash}`;
      const cacheTTL = 86400; // 24 hours

      // Check cache first
      if (cache) {
        try {
          const cached = cache.getJSON
            ? await cache.getJSON(cacheKey)
            : await cache.get(cacheKey);
          if (cached !== null && cached !== undefined) {
            this.logger.info(`LLM recipe cache HIT: ${cacheKey}`);
            return typeof cached === "string" ? JSON.parse(cached) : cached;
          }
          this.logger.info(`LLM recipe cache MISS: ${cacheKey}`);
        } catch (cacheErr) {
          this.logger.warn(`LLM cache check failed: ${cacheErr.message}`);
        }
      }

      const body = {
        systemPrompt,
        userPrompt,
        temperature,
        maxTokens,
        // CRITICAL: Disable prompt optimizer to prevent JSON corruption
        // The optimizer replaces field names like 'processType' with 'ELEM.PT'
        // which corrupts the JSON data in prompts
        useOptimization: false,
      };

      // Add outputSchema for Claude structured outputs if provided
      if (outputSchema) {
        body.outputSchema = outputSchema;
      }

      const result = await orchestrator.processRequest({
        action: "llm/invoke",
        orgId,
        userId,
        body,
      });

      // Extract response from MCP result
      let responseText =
        result?.result?.response ||
        result?.response ||
        result?.result ||
        result;

      console.log("=== callLLM DEBUG ===");
      console.log("result type:", typeof result);
      console.log("result.result type:", typeof result?.result);
      console.log("responseText type:", typeof responseText);
      console.log(
        "responseText first 200:",
        typeof responseText === "string"
          ? responseText.substring(0, 200)
          : "not-string",
      );

      // Helper to cache and return result
      const cacheAndReturn = async (parsedResult) => {
        if (cache && parsedResult !== null && parsedResult !== undefined) {
          try {
            if (cache.setJSON) {
              await cache.setJSON(cacheKey, parsedResult, cacheTTL);
            } else if (cache.set) {
              await cache.set(cacheKey, JSON.stringify(parsedResult), cacheTTL);
            }
            this.logger.info(`LLM recipe cache SET: ${cacheKey} (TTL: ${cacheTTL}s)`);
          } catch (cacheErr) {
            this.logger.warn(`LLM cache set failed: ${cacheErr.message}`);
          }
        }
        return parsedResult;
      };

      // Already parsed object - cache and return directly
      if (typeof responseText === "object") {
        return await cacheAndReturn(responseText);
      }

      // String response - parse JSON
      if (typeof responseText === "string") {
        let cleanedResponse = responseText
          .replace(/^```json\s*/i, "")
          .replace(/^```\s*/i, "")
          .replace(/\s*```$/i, "")
          .trim();

        // Try direct parse first (structured outputs should be clean JSON)
        try {
          return await cacheAndReturn(JSON.parse(cleanedResponse));
        } catch (e1) {
          // Try extracting JSON object if direct parse fails
          const jsonMatch = cleanedResponse.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            try {
              return await cacheAndReturn(JSON.parse(jsonMatch[0]));
            } catch (e2) {
              console.error(
                "LLM JSON parse failed:",
                e2.message,
                "- response may be truncated (check maxTokens)",
              );
            }
          }
        }
        return await cacheAndReturn(responseText);
      }

      return await cacheAndReturn(result);
    };

    this.handlers.set("llm.classify", async (params, runtimeContext) => {
      return await callLLM(
        runtimeContext,
        `Classify the following input. Context: ${JSON.stringify(params.context)}`,
        params.input,
        0.1,
      );
    });

    // Schema registry for structured outputs
    const schemaRegistry = {
      ExecutionModelSchema: ExecutionModelSchema,
      // Claude output schemas (for impact analysis, recommendations, etc.)
      ClaudeInsightSchema: ClaudeInsightSchema,
      ClaudeRecommendationSchema: ClaudeRecommendationSchema,
      ClaudeRiskAnalysisSchema: ClaudeRiskAnalysisSchema,
      ClaudeAnswerSchema: ClaudeAnswerSchema,
      ClaudeIntentClassificationSchema: ClaudeIntentClassificationSchema,
      ClaudeEntityExtractionSchema: ClaudeEntityExtractionSchema,
      // Technical Debt schemas
      ApexCodeQualitySchema: TechnicalDebtSchemas.ApexCodeQualitySchema,
      DebtScoreSchema: TechnicalDebtSchemas.DebtScoreSchema,
      QuickWinsSchema: TechnicalDebtSchemas.QuickWinsSchema,
      FieldRiskSchema: TechnicalDebtSchemas.FieldRiskSchema,
      FormulaAnalysisSchema: TechnicalDebtSchemas.FormulaAnalysisSchema,
      CouplingAnalysisSchema: TechnicalDebtSchemas.CouplingAnalysisSchema,
      OrphanedAnalysisSchema: TechnicalDebtSchemas.OrphanedAnalysisSchema,
      ActionPlanSchema: TechnicalDebtSchemas.ActionPlanSchema,
      MigrationPlanSchema: TechnicalDebtSchemas.MigrationPlanSchema,
      PrioritizedDebtSchema: TechnicalDebtSchemas.PrioritizedDebtSchema,
      BlastRadiusSchema: TechnicalDebtSchemas.BlastRadiusSchema,
      RiskClusterSchema: TechnicalDebtSchemas.RiskClusterSchema,
      HypothesisParseSchema: TechnicalDebtSchemas.HypothesisParseSchema,
      HypothesisResultSchema: TechnicalDebtSchemas.HypothesisResultSchema,
      // Apex Analyzer schemas
      ApexRisksSchema: ApexAnalyzerSchemas.ApexRisksSchema,
      TriggerOrderSchema: ApexAnalyzerSchemas.TriggerOrderSchema,
      ApexClassAnalysisSchema: ApexAnalyzerSchemas.ApexClassAnalysisSchema,
      ApexDependencySchema: ApexAnalyzerSchemas.ApexDependencySchema,
      ApexTriggerAnalysisSchema: ApexAnalyzerSchemas.ApexTriggerAnalysisSchema,
      TestCoverageSchema: ApexAnalyzerSchemas.TestCoverageSchema,
      // Metalligent Intelligence Document schemas
      ArchitecturalInterpretationSchema: ArchitecturalInterpretationSchema,
      ArchitecturalObservationSchema: ArchitecturalObservationSchema,
      ArchitecturalSectionSchema: ArchitecturalSectionSchema,
      SystemPostureSchema: SystemPostureSchema,
      ArchitecturalSummarySchema: ArchitecturalSummarySchema,
      BehaviorOverviewSchema: BehaviorOverviewSchema,
      GovernancePostureSchema: GovernancePostureSchema,
      DriftIntelligenceSchema: DriftIntelligenceSchema,
      FragilityAssessmentSchema: FragilityAssessmentSchema,
      OpportunityThemesSchema: OpportunityThemesSchema,
      IntelligenceDocumentSchema: IntelligenceDocumentSchema,
      ApexOverviewSchema: ApexAnalyzerSchemas.ApexOverviewSchema,
      // ISV App Builder schemas
      ISVMotifSchema: ISVSchemas.ISVMotifSchema,
      ISVMotifSuggestionsSchema: ISVSchemas.ISVMotifSuggestionsSchema,
      ISVDataMappingSchema: ISVSchemas.ISVDataMappingSchema,
      ISVDataSuggestionsSchema: ISVSchemas.ISVDataSuggestionsSchema,
      ISVIntentsSchema: ISVSchemas.ISVIntentsSchema,
      ISVIntentSuggestionsSchema: ISVSchemas.ISVIntentSuggestionsSchema,
      ISVRecipeSchema: ISVSchemas.ISVRecipeSchema,
      ISVUIConfigSchema: ISVSchemas.ISVUIConfigSchema,
      ISVUIConfigsSchema: ISVSchemas.ISVUIConfigsSchema,
    };

    this.handlers.set("llm.analyze", async (params, runtimeContext) => {
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      let systemPrompt, userPrompt, outputSchema;

      // If service and action provided, use prompt service (proper MCP approach)
      if (params.service && params.action && orchestrator?.promptService) {
        // Build context for prompt template
        // JSON.stringify arrays for simple {{variable}} replacement (not Handlebars)
        const promptContext = { ...params.data };

        // Add counts and JSON-stringified arrays for template rendering
        if (params.data) {
          promptContext.triggerCount = params.data.triggers?.length || 0;
          promptContext.flowCount = params.data.flows?.length || 0;
          promptContext.validationRuleCount =
            params.data.validationRules?.length || 0;
          promptContext.apexClassCount = params.data.apexClasses?.length || 0;
          promptContext.classCount = params.data.classes?.length || 0;

          // JSON.stringify arrays for template - prompt service only does simple replacement
          promptContext.triggersJson = JSON.stringify(
            params.data.triggers || [],
            null,
            2,
          );
          promptContext.flowsJson = JSON.stringify(
            params.data.flows || [],
            null,
            2,
          );
          promptContext.validationRulesJson = JSON.stringify(
            params.data.validationRules || [],
            null,
            2,
          );
          promptContext.apexClassesJson = JSON.stringify(
            params.data.apexClasses || [],
            null,
            2,
          );
          promptContext.classesJson = JSON.stringify(
            params.data.classes || [],
            null,
            2,
          );

          // JSON.stringify object fields for template - dataContext, classDetails, etc.
          // These are passed as objects from recipe steps but templates expect JSON strings
          this.logger.info(
            "LLM.analyze - Adding JSON fields to promptContext",
            {
              hasDataContext: params.data.dataContext !== undefined,
              hasClassDetails: params.data.classDetails !== undefined,
              hasCallsOut: params.data.callsOut !== undefined,
              hasCalledBy: params.data.calledBy !== undefined,
              hasFieldUsage: params.data.fieldUsage !== undefined,
              paramsDataKeys: Object.keys(params.data),
            },
          );

          if (params.data.dataContext !== undefined) {
            promptContext.dataContext = JSON.stringify(
              params.data.dataContext,
              null,
              2,
            );
          }
          if (params.data.classDetails !== undefined) {
            promptContext.classDetailsJson = JSON.stringify(
              params.data.classDetails,
              null,
              2,
            );
          }
          if (params.data.callsOut !== undefined) {
            promptContext.callsOutJson = JSON.stringify(
              params.data.callsOut || [],
              null,
              2,
            );
            promptContext.callsOutCount = (params.data.callsOut || []).length;
          }
          if (params.data.calledBy !== undefined) {
            promptContext.calledByJson = JSON.stringify(
              params.data.calledBy || [],
              null,
              2,
            );
            promptContext.calledByCount = (params.data.calledBy || []).length;
          }
          if (params.data.fieldUsage !== undefined) {
            promptContext.fieldUsageJson = JSON.stringify(
              params.data.fieldUsage || [],
              null,
              2,
            );
            promptContext.fieldUsageCount = (
              params.data.fieldUsage || []
            ).length;
          }

          // Flow-specific fields for FlowOptimizerService prompts
          if (params.data.loopAnalysis !== undefined) {
            promptContext.loopAnalysis = JSON.stringify(
              params.data.loopAnalysis,
              null,
              2,
            );
          }
          if (params.data.dataOperations !== undefined) {
            promptContext.dataOperations = JSON.stringify(
              params.data.dataOperations,
              null,
              2,
            );
          }
          if (params.data.orgContext !== undefined) {
            promptContext.orgContext = JSON.stringify(
              params.data.orgContext,
              null,
              2,
            );
          }
        }

        // Get prompt from prompt service (use 'tasks' for task_ prefixed files)
        const promptResult =
          await orchestrator.promptService.getPromptForService(
            params.service,
            params.action,
            "tasks",
            promptContext,
          );

        systemPrompt =
          promptResult.systemPrompt?.prompt || promptResult.systemPrompt;
        userPrompt = promptResult.prompt;

        // Resolve schema from registry
        if (params.schema && schemaRegistry[params.schema]) {
          outputSchema = schemaRegistry[params.schema];
        }
      } else {
        // Fallback: use raw prompts from params (legacy approach)
        systemPrompt =
          params.systemPrompt ||
          `Analyze the following data and answer: ${params.question}`;

        // Build userPrompt: if explicit userPrompt provided, use it; otherwise combine data + question
        if (params.userPrompt) {
          userPrompt = params.userPrompt;
        } else if (params.data && params.question) {
          // Summarize large arrays to avoid overloading LLM
          const summarizedData = summarizeDataForLLM(params.data);
          userPrompt = `## Data to Analyze\n${JSON.stringify(summarizedData, null, 2)}\n\n## Question\n${params.question}`;
        } else if (params.data) {
          const summarizedData = summarizeDataForLLM(params.data);
          userPrompt = JSON.stringify(summarizedData, null, 2);
        } else {
          userPrompt = params.question || "";
        }

        // Resolve schema from registry (params.schema) or use raw outputSchema
        if (params.schema && schemaRegistry[params.schema]) {
          outputSchema = schemaRegistry[params.schema];
          this.logger.info(`Resolved schema from registry: ${params.schema}`);
        } else {
          outputSchema = params.outputSchema || null;
        }
      }

      const temperature = params.temperature || 0.3;
      const maxTokens = params.maxTokens || 2000;

      const result = await callLLM(
        runtimeContext,
        systemPrompt,
        userPrompt,
        temperature,
        maxTokens,
        outputSchema,
      );

      return result;
    });

    this.handlers.set("llm.recommend", async (params, runtimeContext) => {
      // Resolve schema - default to ClaudeRecommendationSchema for structured output
      let outputSchema = null;
      if (params.schema && schemaRegistry[params.schema]) {
        outputSchema = schemaRegistry[params.schema];
        this.logger.info(`llm.recommend using schema: ${params.schema}`);
      } else {
        // Default to ClaudeRecommendationSchema for structured recommendations
        outputSchema = ClaudeRecommendationSchema;
        this.logger.info(
          "llm.recommend using default ClaudeRecommendationSchema",
        );
      }

      return await callLLM(
        runtimeContext,
        `Generate up to ${params.maxRecommendations || 5} actionable recommendations based on the analysis. Context: ${params.context}. Return structured recommendations with title, description, priority, effort, impact, and category for each.`,
        JSON.stringify(params.data),
        0.5,
        2000,
        outputSchema,
      );
    });

    this.handlers.set("llm.answer", async (params, runtimeContext) => {
      return await callLLM(
        runtimeContext,
        `Answer the question using the provided context.`,
        `Question: ${params.question}\n\nContext: ${JSON.stringify(params.context)}`,
        0.3,
      );
    });

    // Extract structured data from natural language input
    this.handlers.set("llm.extract", async (params, runtimeContext) => {
      const schemaDescription = Object.entries(params.schema)
        .map(
          ([key, def]) =>
            `- ${key} (${def.type}): ${def.description}${def.values ? ` [Options: ${def.values.join(", ")}]` : ""}`,
        )
        .join("\n");

      const result = await callLLM(
        runtimeContext,
        `Extract structured information from the user's input. Return a JSON object with these fields:\n${schemaDescription}\n\nIMPORTANT: Return ONLY valid JSON, no explanation or markdown.`,
        params.input,
        0.1,
      );

      // Parse the LLM response as JSON
      try {
        if (typeof result === "object") return result;
        const jsonMatch = result.match(/\{[\s\S]*\}/);
        if (jsonMatch) return JSON.parse(jsonMatch[0]);
        return { error: "Could not parse extraction", raw: result };
      } catch (e) {
        this.logger.warn("Failed to parse LLM extraction:", e);
        return { error: "Parse failed", raw: result };
      }
    });
  }

  registerAPIHandlers(initContext) {
    this.handlers.set("api.salesforce", async (params, runtimeContext) => {
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      if (orchestrator?.salesforce) {
        return await orchestrator.salesforce.request(
          params.method,
          params.endpoint,
          params.body,
        );
      }
      throw new Error("Salesforce not available");
    });

    this.handlers.set("api.metadata", async (params, runtimeContext) => {
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      if (orchestrator?.salesforce?.metadata) {
        return await orchestrator.salesforce.metadata.read(
          params.type,
          params.names,
        );
      }
      throw new Error("Salesforce metadata API not available");
    });
  }

  /**
   * Register data context handlers for CBA-001 deterministic behavior analysis
   * Fetches real org data (record counts, owner skew, churn) for AI predictions
   */
  registerDataHandlers(initContext) {
    this.handlers.set("data.context", async (params, runtimeContext) => {
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      const orgId = params.orgId || runtimeContext?.orgId || initContext.orgId;
      let objectName = params.objectName;
      const fieldUsage = params.fieldUsage;
      const deriveFromFieldUsage = params.deriveFromFieldUsage;

      // If deriveFromFieldUsage is true and we have field usage data, extract objects
      // Handle deriveFromReferencedObjects - use class's referencedObjects array
      const referencedObjects = params.referencedObjects;
      const deriveFromReferencedObjects = params.deriveFromReferencedObjects;

      if (
        deriveFromReferencedObjects &&
        referencedObjects &&
        Array.isArray(referencedObjects) &&
        referencedObjects.length > 0
      ) {
        // Filter to valid Salesforce object names (exclude primitives like String, Integer, etc.)
        const primitiveTypes = new Set([
          "String",
          "Integer",
          "Boolean",
          "Decimal",
          "Double",
          "Long",
          "Date",
          "DateTime",
          "Time",
          "Blob",
          "Id",
          "Object",
          "List",
          "Set",
          "Map",
        ]);
        const validObjects = referencedObjects.filter(
          (obj) =>
            obj &&
            typeof obj === "string" &&
            !primitiveTypes.has(obj) &&
            obj.match(/^[A-Z]/) &&
            !obj.includes("__"),
        );

        if (validObjects.length > 0) {
          const objectContexts = {};
          const primaryObject = validObjects[0];

          for (const objName of validObjects) {
            try {
              const objContext = await this.fetchObjectDataContext(
                orchestrator,
                orgId,
                objName,
              );
              if (objContext && objContext.available !== false) {
                objectContexts[objName] = objContext;
              }
            } catch (e) {
              this.logger.debug(
                `Failed to get context for ${objName}: ${e.message}`,
              );
            }
          }

          if (Object.keys(objectContexts).length > 0) {
            this.logger.info(
              `Data context derived from referencedObjects for ${params.objectName}:`,
              {
                objects: Object.keys(objectContexts),
                primaryObject,
              },
            );
            return {
              available: true,
              derivedFrom: "referencedObjects",
              primaryObject,
              objects: objectContexts,
              summary: this.summarizeObjectContexts(objectContexts),
            };
          }
        }

        return {
          available: false,
          reason: "No valid Salesforce objects found in referencedObjects",
        };
      }

      // Legacy: Handle deriveFromFieldUsage
      if (
        deriveFromFieldUsage &&
        fieldUsage &&
        Array.isArray(fieldUsage) &&
        fieldUsage.length > 0
      ) {
        // Extract unique object names from field usage (format: "ObjectName.FieldName" or just field names)
        const objectsFromFields = new Set();
        for (const usage of fieldUsage) {
          const field = usage.field || usage;
          if (typeof field === "string" && field.includes(".")) {
            const objName = field.split(".")[0];
            if (objName && !objName.includes("_") && objName.match(/^[A-Z]/)) {
              objectsFromFields.add(objName);
            }
          }
        }

        if (objectsFromFields.size > 0) {
          // Fetch context for each object and combine
          const objectContexts = {};
          const primaryObject = Array.from(objectsFromFields)[0]; // First object is primary

          for (const objName of objectsFromFields) {
            try {
              const objContext = await this.fetchObjectDataContext(
                orchestrator,
                orgId,
                objName,
              );
              if (objContext && objContext.available !== false) {
                objectContexts[objName] = objContext;
              }
            } catch (e) {
              this.logger.debug(
                `Failed to get context for ${objName}: ${e.message}`,
              );
            }
          }

          if (Object.keys(objectContexts).length > 0) {
            this.logger.info(
              `Data context derived from field usage for ${params.objectName}:`,
              {
                objects: Object.keys(objectContexts),
                primaryObject,
              },
            );
            return {
              available: true,
              derivedFrom: "fieldUsage",
              primaryObject,
              objects: objectContexts,
              summary: this.summarizeObjectContexts(objectContexts),
            };
          }
        }

        return {
          available: false,
          reason: "Could not extract object names from field usage",
        };
      }

      if (!objectName || objectName === "Unknown") {
        return { available: false, reason: "No object name provided" };
      }

      // Use FlowOptimizerService's fetchDataContext if available
      const flowOptimizerService = orchestrator?.flowOptimizerService;
      if (flowOptimizerService?.fetchDataContext) {
        try {
          const context = await flowOptimizerService.fetchDataContext(
            orgId,
            objectName,
          );
          if (context && context.available !== false) {
            this.logger.info(`Data context fetched for ${objectName}:`, {
              recordCount: context.recordCount,
              ownerSkew: context.ownerSkew?.skewLevel,
              churn: context.churn?.churnLevel,
            });
            return { available: true, ...context };
          }
          return context; // Return the unavailable reason
        } catch (error) {
          this.logger.warn(
            `Failed to fetch data context for ${objectName}:`,
            error.message,
          );
          return { available: false, reason: error.message, objectName };
        }
      }

      // Fallback: Query Salesforce directly if FlowOptimizerService not available
      const salesforce = orchestrator?.salesforceService;
      if (!salesforce) {
        return { available: false, reason: "Salesforce service unavailable" };
      }

      try {
        const sfContext = { orgId };
        const context = {
          objectName,
          collectedAt: new Date().toISOString(),
          available: true,
        };

        // Get record count
        const countResult = await salesforce.query(
          `SELECT COUNT() FROM ${objectName}`,
          sfContext,
        );
        context.recordCount = countResult?.totalSize || 0;

        // Get owner skew for objects with enough records (threshold lowered to 5k)
        if (context.recordCount >= 5000) {
          try {
            const ownerQuery = `SELECT OwnerId, COUNT(Id) cnt FROM ${objectName} GROUP BY OwnerId ORDER BY COUNT(Id) DESC LIMIT 5`;
            const ownerResult = await salesforce.query(ownerQuery, sfContext);
            if (ownerResult?.records?.length) {
              const topOwner = ownerResult.records[0];
              const maxCount = topOwner.cnt || 0;
              context.ownerSkew = {
                maxOwner: topOwner.OwnerId,
                maxCount,
                skewLevel:
                  maxCount > 10000
                    ? "CRITICAL"
                    : maxCount > 5000
                      ? "HIGH"
                      : "LOW",
                threshold: 10000,
              };
            }
          } catch (e) {
            context.ownerSkew = {
              skewLevel: "NOT_ANALYZED",
              reason: "Owner query failed",
            };
          }

          // Churn analysis
          try {
            const activeQuery = `SELECT COUNT() FROM ${objectName} WHERE LastModifiedDate >= LAST_N_DAYS:90`;
            const activeResult = await salesforce.query(activeQuery, sfContext);
            const activeCount = activeResult?.totalSize || 0;
            const stalePercent = Math.round(
              ((context.recordCount - activeCount) / context.recordCount) * 100,
            );
            context.churn = {
              activeCount,
              staleCount: context.recordCount - activeCount,
              stalePercent,
              churnLevel:
                stalePercent > 80
                  ? "STALE"
                  : stalePercent > 50
                    ? "MIXED"
                    : "ACTIVE",
            };
          } catch (e) {
            context.churn = {
              churnLevel: "NOT_ANALYZED",
              reason: "Churn query failed",
            };
          }
        } else {
          context.ownerSkew = {
            skewLevel: "NOT_ANALYZED",
            reason: `Object below 5k threshold (${context.recordCount} records)`,
          };
          context.churn = {
            churnLevel: "NOT_ANALYZED",
            reason: `Object below 5k threshold (${context.recordCount} records)`,
          };
        }

        this.logger.info(`Data context collected for ${objectName}:`, {
          recordCount: context.recordCount,
          ownerSkew: context.ownerSkew?.skewLevel,
          churn: context.churn?.churnLevel,
        });

        return context;
      } catch (error) {
        this.logger.warn(
          `Failed to fetch data context for ${objectName}:`,
          error.message,
        );
        return { available: false, reason: error.message, objectName };
      }
    });
  }

  /**
   * Helper: Fetch data context for a single object (used by data.context handler)
   */
  async fetchObjectDataContext(orchestrator, orgId, objectName) {
    const salesforce = orchestrator?.salesforceService;
    if (!salesforce) {
      return { available: false, reason: "Salesforce service unavailable" };
    }

    try {
      const sfContext = { orgId };
      const context = {
        objectName,
        collectedAt: new Date().toISOString(),
        available: true,
      };

      // Get record count
      const countResult = await salesforce.query(
        `SELECT COUNT() FROM ${objectName}`,
        sfContext,
      );
      context.recordCount = countResult?.totalSize || 0;

      // Get owner skew and churn for objects with 5k+ records
      if (context.recordCount >= 5000) {
        try {
          const ownerQuery = `SELECT OwnerId, COUNT(Id) cnt FROM ${objectName} GROUP BY OwnerId ORDER BY COUNT(Id) DESC LIMIT 5`;
          const ownerResult = await salesforce.query(ownerQuery, sfContext);
          if (ownerResult?.records?.length) {
            const topOwner = ownerResult.records[0];
            const maxCount = topOwner.cnt || 0;
            context.ownerSkew = {
              maxOwner: topOwner.OwnerId,
              maxCount,
              skewLevel:
                maxCount > 10000
                  ? "CRITICAL"
                  : maxCount > 5000
                    ? "HIGH"
                    : "LOW",
              threshold: 10000,
            };
          }
        } catch (e) {
          context.ownerSkew = {
            skewLevel: "NOT_ANALYZED",
            reason: "Query failed",
          };
        }

        try {
          const activeQuery = `SELECT COUNT() FROM ${objectName} WHERE LastModifiedDate >= LAST_N_DAYS:90`;
          const activeResult = await salesforce.query(activeQuery, sfContext);
          const activeCount = activeResult?.totalSize || 0;
          const stalePercent = Math.round(
            ((context.recordCount - activeCount) / context.recordCount) * 100,
          );
          context.churn = {
            activeCount,
            staleCount: context.recordCount - activeCount,
            stalePercent,
            churnLevel:
              stalePercent > 80
                ? "STALE"
                : stalePercent > 50
                  ? "MIXED"
                  : "ACTIVE",
          };
        } catch (e) {
          context.churn = {
            churnLevel: "NOT_ANALYZED",
            reason: "Query failed",
          };
        }
      } else {
        context.ownerSkew = {
          skewLevel: "NOT_ANALYZED",
          reason: `Below 5k threshold (${context.recordCount})`,
        };
        context.churn = {
          churnLevel: "NOT_ANALYZED",
          reason: `Below 5k threshold (${context.recordCount})`,
        };
      }

      return context;
    } catch (error) {
      return { available: false, reason: error.message, objectName };
    }
  }

  /**
   * Helper: Summarize data contexts from multiple objects
   */
  summarizeObjectContexts(objectContexts) {
    const objects = Object.keys(objectContexts);
    let totalRecords = 0;
    let maxSkew = "LOW";
    let worstChurn = "ACTIVE";
    const skewLevels = { CRITICAL: 3, HIGH: 2, LOW: 1, NOT_ANALYZED: 0 };
    const churnLevels = { STALE: 3, MIXED: 2, ACTIVE: 1, NOT_ANALYZED: 0 };

    for (const ctx of Object.values(objectContexts)) {
      totalRecords += ctx.recordCount || 0;
      const skew = ctx.ownerSkew?.skewLevel || "NOT_ANALYZED";
      const churn = ctx.churn?.churnLevel || "NOT_ANALYZED";
      if ((skewLevels[skew] || 0) > (skewLevels[maxSkew] || 0)) maxSkew = skew;
      if ((churnLevels[churn] || 0) > (churnLevels[worstChurn] || 0))
        worstChurn = churn;
    }

    return {
      objectCount: objects.length,
      totalRecords,
      maxOwnerSkew: maxSkew,
      worstChurnLevel: worstChurn,
      riskLevel:
        maxSkew === "CRITICAL" || worstChurn === "STALE"
          ? "HIGH"
          : maxSkew === "HIGH" || worstChurn === "MIXED"
            ? "MEDIUM"
            : "LOW",
    };
  }

  /**
   * Register advanced analysis handlers for AI reasoning
   */
  registerAnalysisHandlers(initContext) {
    // Search across all metadata types
    this.handlers.set("analysis.search", async (params, runtimeContext) => {
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      const orgId = params.orgId || runtimeContext?.orgId || initContext.orgId;
      const searchTerm = (params.searchTerm || params.term)?.toLowerCase();
      const metadataTypes = params.metadataTypes || [
        "objects",
        "fields",
        "flows",
        "apex_classes",
        "apex_triggers",
        "validation_rules",
        "profiles",
        "permission_sets",
        "reports",
        "layouts",
      ];
      const limit = params.limit || 20;

      if (!orchestrator?.arango) throw new Error("ArangoDB not available");

      const results = [];
      for (const col of metadataTypes) {
        try {
          const aql = `FOR doc IN org_${orgId}_${col}
            FILTER CONTAINS(LOWER(doc.name || ''), @term)
            OR CONTAINS(LOWER(doc.label || ''), @term)
            OR CONTAINS(LOWER(doc.fullName || ''), @term)
            LIMIT @limit
            RETURN {
              collection: '${col}',
              id: doc._key,
              _id: doc._id,
              name: doc.name || doc.fullName,
              label: doc.label,
              type: '${col}',
              objectName: doc.objectName || doc.TableEnumOrId || doc.object
            }`;
          const items = await orchestrator.arango.query(aql, {
            term: searchTerm,
            limit,
          });
          results.push(...items);
        } catch (e) {
          // Collection might not exist, continue
        }
      }

      return { searchTerm, results, count: results.length };
    });

    // Find all references to a specific field
    this.handlers.set(
      "analysis.fieldReferences",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const objectName = params.objectName;
        const fieldName = params.fieldName;
        const fullFieldName = `${objectName}.${fieldName}`;

        if (!orchestrator?.arango) throw new Error("ArangoDB not available");

        const aql = `
        LET fieldKey = CONCAT('${orgId}_', SUBSTITUTE(@field, '.', '_'), '_field')
        FOR v, e IN 1..3 INBOUND CONCAT('metadata_fields/', fieldKey)
          GRAPH 'field_impact_graph'
          RETURN {
            type: SPLIT(v._id, '/')[0],
            name: v.name || v.fullName,
            relationship: e.type || 'references'
          }`;

        try {
          const refs = await orchestrator.arango.query(aql, {
            field: fullFieldName,
          });
          return {
            objectName,
            fieldName,
            fullFieldName,
            references: refs,
            count: refs.length,
          };
        } catch (e) {
          return {
            objectName,
            fieldName,
            fullFieldName,
            references: [],
            count: 0,
            error: e.message,
          };
        }
      },
    );

    // Get automation for a specific object
    this.handlers.set(
      "analysis.objectAutomation",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const objectName = params.objectName || params.object;

        if (!orchestrator?.arango) throw new Error("ArangoDB not available");

        // Note: Workflow Rules are deprecated/EOL (Jan 2025) - no longer queried
        const workflows = [];

        let flows = [];
        try {
          flows = await orchestrator.arango.query(
            `FOR f IN org_${orgId}_flows
           FILTER f.triggerObject == @obj
           RETURN { type: 'Flow', name: f.name || f.fullName, active: f.status == 'Active' }`,
            { obj: objectName },
          );
        } catch (e) {
          /* flows collection might not exist */
        }

        let validationRules = [];
        try {
          validationRules = await orchestrator.arango.query(
            `FOR v IN org_${orgId}_validation_rules
           FILTER v.objectName == @obj OR v.EntityDefinitionId == @obj
           RETURN { type: 'ValidationRule', name: v.name || v.ValidationName, active: v.Active }`,
            { obj: objectName },
          );
        } catch (e) {
          /* validation_rules collection might not exist */
        }

        return {
          objectName,
          workflows,
          flows,
          validationRules,
          total: workflows.length + flows.length + validationRules.length,
        };
      },
    );

    // Compare permission exposure between profiles
    this.handlers.set(
      "analysis.comparePermissions",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const profile1 = params.profile1 || params.profileA;
        const profile2 = params.profile2 || params.profileB;

        if (!orchestrator?.arango) throw new Error("ArangoDB not available");

        const getPerms = async (profile) => {
          return await orchestrator.arango.query(
            `FOR fp IN org_${orgId}_field_permissions
           FILTER fp.ParentId == @profile OR fp.Parent.Name == @profile
           RETURN { field: fp.Field, read: fp.PermissionsRead, edit: fp.PermissionsEdit }`,
            { profile },
          );
        };

        const perms1 = await getPerms(profile1);
        const perms2 = await getPerms(profile2);

        const fields1 = new Set(perms1.map((p) => p.field));
        const fields2 = new Set(perms2.map((p) => p.field));

        const onlyIn1 = [...fields1].filter((f) => !fields2.has(f));
        const onlyIn2 = [...fields2].filter((f) => !fields1.has(f));
        const inBoth = [...fields1].filter((f) => fields2.has(f));

        // Find differences in shared permissions
        const differences = [];
        for (const field of inBoth) {
          const p1 = perms1.find((p) => p.field === field);
          const p2 = perms2.find((p) => p.field === field);
          if (p1.read !== p2.read || p1.edit !== p2.edit) {
            differences.push({ field, profile1: p1, profile2: p2 });
          }
        }

        return {
          profile1: { name: profile1, fieldCount: perms1.length },
          profile2: { name: profile2, fieldCount: perms2.length },
          onlyInProfile1: onlyIn1,
          onlyInProfile2: onlyIn2,
          shared: inBoth.length,
          differences,
        };
      },
    );

    // Summarize org metadata counts
    this.handlers.set("analysis.orgSummary", async (params, runtimeContext) => {
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      const orgId = params.orgId || runtimeContext?.orgId || initContext.orgId;

      if (!orchestrator?.arango) throw new Error("ArangoDB not available");

      const counts = {};
      const collections = [
        ["workflows", "workflow_rules"],
        ["flows", "flows"],
        ["profiles", "profiles"],
        ["permissionSets", "permission_sets"],
        ["objectPermissions", "object_permissions"],
        ["fieldPermissions", "field_permissions"],
        ["validationRules", "validation_rules"],
        ["fields", "metadata_fields"],
      ];

      for (const [key, col] of collections) {
        try {
          const result = await orchestrator.arango.query(
            `RETURN LENGTH(org_${orgId}_${col})`,
          );
          counts[key] = result[0] || 0;
        } catch (e) {
          counts[key] = 0;
        }
      }

      return {
        orgId,
        counts,
        total: Object.values(counts).reduce((a, b) => a + b, 0),
      };
    });

    // Impact analysis for field or automation changes
    // Uses org-specific edge collection for graph traversal
    this.handlers.set(
      "analysis.impactAnalysis",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const targetType = params.targetType; // 'field', 'workflow', 'flow', 'validation_rule'
        const targetName = params.targetName;

        if (!orchestrator?.arango) throw new Error("ArangoDB not available");

        const impact = {
          targetType,
          targetName,
          directDependencies: [],
          indirectDependencies: [],
          riskLevel: "low",
          affectedComponents: 0,
        };

        if (targetType === "field") {
          // Parse field name (Object.Field or just Field)
          let objectName, fieldName;
          if (targetName.includes(".")) {
            [objectName, fieldName] = targetName.split(".");
          } else {
            fieldName = targetName;
            objectName = "Unknown";
          }

          // Case-insensitive lookup for the actual field node ID
          const findFieldAql = `
            FOR f IN org_${orgId}_fields
              FILTER LOWER(f.objectName) == LOWER(@objName) AND LOWER(f.name) == LOWER(@fieldName)
                 OR LOWER(CONCAT(f.objectName, '.', f.name)) == LOWER(@fullField)
              LIMIT 1
              RETURN f._id
          `;
          let fieldNodeId;
          try {
            const fieldLookup = await orchestrator.arango.query(findFieldAql, {
              objName: objectName,
              fieldName: fieldName,
              fullField: targetName
            });
            // Field document IDs use Object.FieldName format (dot separator)
            fieldNodeId = fieldLookup[0] || `org_${orgId}_fields/${objectName}.${fieldName}`;
          } catch (e) {
            // Field document IDs use Object.FieldName format (dot separator)
            fieldNodeId = `org_${orgId}_fields/${objectName}.${fieldName}`;
          }

          // Method 1: Use edge collection directly for INBOUND traversal
          // This finds all metadata that USES this field
          try {
            const edgeAql = `
            FOR e IN org_${orgId}_edges
              FILTER e._to == @fieldNodeId
              RETURN DISTINCT {
                type: e.sourceType,
                name: e.sourceName,
                edgeType: e.edgeType
              }`;
            const edgeResults = await orchestrator.arango.query(edgeAql, {
              fieldNodeId,
            });
            impact.directDependencies.push(...edgeResults);
            this.logger.debug(
              `[impactAnalysis] Found ${edgeResults.length} direct edges to ${fieldNodeId}`,
            );
          } catch (e) {
            this.logger.debug(
              `[impactAnalysis] Edge query failed: ${e.message}`,
            );
          }

          // Method 2: Search in flows for fieldReferences
          try {
            const flowsAql = `
            FOR f IN org_${orgId}_flows
              FILTER @targetName IN f.fieldReferences
              RETURN { type: 'Flow', name: f.fullName || f.name, edgeType: 'USES_FIELD' }`;
            const flowResults = await orchestrator.arango.query(flowsAql, {
              targetName,
            });
            impact.directDependencies.push(...flowResults);
          } catch (e) {}

          // Method 3: Search in validation rules for fieldReferences
          try {
            const vrAql = `
            FOR v IN org_${orgId}_validation_rules
              FILTER @targetName IN v.fieldReferences OR @fieldName IN v.fieldReferences
              RETURN { type: 'ValidationRule', name: v.fullName || v.name, edgeType: 'USES_FIELD' }`;
            const vrResults = await orchestrator.arango.query(vrAql, {
              targetName,
              fieldName,
            });
            impact.directDependencies.push(...vrResults);
          } catch (e) {}

          // Method 4: Search in layouts
          try {
            const layoutAql = `
            FOR l IN org_${orgId}_layouts
              FILTER @fieldName IN l.fieldNames OR @targetName IN l.fieldNames
              RETURN { type: 'Layout', name: l.fullName || l.name, edgeType: 'DISPLAYS' }`;
            const layoutResults = await orchestrator.arango.query(layoutAql, {
              targetName,
              fieldName,
            });
            impact.directDependencies.push(...layoutResults);
          } catch (e) {}

          // Method 5: Search in reports
          try {
            const reportAql = `
            FOR r IN org_${orgId}_reports
              FILTER @fieldName IN r.fieldReferences OR @targetName IN r.fieldReferences
              RETURN { type: 'Report', name: r.fullName || r.name, edgeType: 'DISPLAYS' }`;
            const reportResults = await orchestrator.arango.query(reportAql, {
              targetName,
              fieldName,
            });
            impact.directDependencies.push(...reportResults);
          } catch (e) {}
        } else if (targetType === "workflow") {
          // Find fields this workflow touches
          try {
            const workflow = await orchestrator.arango.query(
              `FOR w IN org_${orgId}_workflow_rules
             FILTER w.name == @name OR w.fullName == @name
             RETURN w`,
              { name: targetName },
            );
            if (workflow.length > 0) {
              const meta = workflow[0].Metadata || {};
              impact.directDependencies = [
                ...(meta.actions || []).map((a) => ({
                  type: "Action",
                  name: a.name,
                })),
                {
                  type: "Object",
                  name: workflow[0].objectName || workflow[0].TableEnumOrId,
                },
              ];
            }
          } catch (e) {}
        }

        // Deduplicate results
        const seen = new Set();
        impact.directDependencies = impact.directDependencies.filter((d) => {
          const key = `${d.type}:${d.name}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });

        impact.affectedComponents =
          impact.directDependencies.length + impact.indirectDependencies.length;
        impact.riskLevel =
          impact.affectedComponents === 0
            ? "low"
            : impact.affectedComponents < 5
              ? "medium"
              : impact.affectedComponents < 15
                ? "high"
                : "critical";

        return impact;
      },
    );

    // Security audit
    this.handlers.set(
      "analysis.securityAudit",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const scope = params.scope || "all";

        if (!orchestrator?.arango) throw new Error("ArangoDB not available");

        const audit = {
          orgId,
          scope,
          findings: [],
          riskScore: 0,
          profileCount: 0,
          permissionSetCount: 0,
        };

        // Count profiles and permission sets
        try {
          const profiles = await orchestrator.arango.query(
            `RETURN LENGTH(org_${orgId}_profiles)`,
          );
          audit.profileCount = profiles[0] || 0;
        } catch (e) {}

        try {
          const permSets = await orchestrator.arango.query(
            `RETURN LENGTH(org_${orgId}_permission_sets)`,
          );
          audit.permissionSetCount = permSets[0] || 0;
        } catch (e) {}

        // Check for overly permissive profiles (Modify All, View All)
        if (scope === "all" || scope === "profiles") {
          try {
            const overpermissive = await orchestrator.arango.query(
              `FOR p IN org_${orgId}_profiles
             FILTER p.PermissionsModifyAllData == true OR p.PermissionsViewAllData == true
             RETURN { name: p.Name, modifyAll: p.PermissionsModifyAllData, viewAll: p.PermissionsViewAllData }`,
            );
            if (overpermissive.length > 0) {
              audit.findings.push({
                severity: "high",
                type: "overpermissive_profile",
                message: `${overpermissive.length} profiles have Modify All or View All permissions`,
                details: overpermissive,
              });
              audit.riskScore += 30;
            }
          } catch (e) {}
        }

        // Check FLS gaps
        if (scope === "all" || scope === "fls") {
          try {
            const sensitiveWithoutFLS = await orchestrator.arango.query(
              `FOR f IN org_${orgId}_metadata_fields
             FILTER f.isSensitive == true
             LET perms = (FOR fp IN org_${orgId}_field_permissions
               FILTER fp.Field == CONCAT(f.objectName, '.', f.fieldName)
               RETURN fp)
             FILTER LENGTH(perms) == 0
             RETURN { field: CONCAT(f.objectName, '.', f.fieldName) }`,
            );
            if (sensitiveWithoutFLS.length > 0) {
              audit.findings.push({
                severity: "medium",
                type: "missing_fls",
                message: `${sensitiveWithoutFLS.length} sensitive fields have no FLS defined`,
                details: sensitiveWithoutFLS.slice(0, 10),
              });
              audit.riskScore += 20;
            }
          } catch (e) {}
        }

        audit.riskLevel =
          audit.riskScore < 20
            ? "low"
            : audit.riskScore < 50
              ? "medium"
              : audit.riskScore < 80
                ? "high"
                : "critical";

        return audit;
      },
    );

    // Technical debt analysis
    this.handlers.set(
      "analysis.technicalDebt",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const includeRecommendations = params.includeRecommendations !== false;

        // Use existing TechnicalDebtAnalysisService if available
        if (orchestrator?.services?.technicalDebtAnalysis) {
          try {
            const result =
              await orchestrator.services.technicalDebtAnalysis.analyze(orgId, {
                includeRecommendations,
              });
            return result;
          } catch (e) {
            this.logger.warn(
              "TechnicalDebtAnalysisService failed, using fallback:",
              e.message,
            );
          }
        }

        // Fallback: basic technical debt analysis
        if (!orchestrator?.arango) throw new Error("ArangoDB not available");

        const debt = {
          orgId,
          score: 0,
          issues: [],
          recommendations: [],
        };

        // Check for inactive workflows
        try {
          const inactive = await orchestrator.arango.query(
            `FOR w IN org_${orgId}_workflow_rules
           FILTER w.active == false
           RETURN w.name`,
          );
          if (inactive.length > 0) {
            debt.issues.push({
              type: "inactive_automation",
              severity: "low",
              count: inactive.length,
              message: `${inactive.length} inactive workflow rules`,
            });
            debt.score += Math.min(inactive.length, 20);
          }
        } catch (e) {}

        // Check for orphaned fields (using haven handler if available)
        try {
          const orphanedHandler = this.handlers.get("haven.orphanedFields");
          if (orphanedHandler) {
            const orphaned = await orphanedHandler({ orgId }, runtimeContext);
            if (orphaned.count > 0) {
              debt.issues.push({
                type: "orphaned_fields",
                severity: "medium",
                count: orphaned.count,
                message: `${orphaned.count} potentially orphaned fields`,
              });
              debt.score += Math.min(orphaned.count, 30);
            }
          }
        } catch (e) {}

        // Check for high coupling
        try {
          const couplingHandler = this.handlers.get("haven.highCoupling");
          if (couplingHandler) {
            const coupling = await couplingHandler(
              { orgId, threshold: 10 },
              runtimeContext,
            );
            if (coupling.items && coupling.items.length > 0) {
              debt.issues.push({
                type: "high_coupling",
                severity: "high",
                count: coupling.items.length,
                message: `${coupling.items.length} highly coupled components (>${coupling.maxCoupling} connections)`,
              });
              debt.score += Math.min(coupling.items.length * 5, 30);
            }
          }
        } catch (e) {}

        debt.level =
          debt.score < 20
            ? "low"
            : debt.score < 50
              ? "moderate"
              : debt.score < 80
                ? "high"
                : "critical";

        if (includeRecommendations) {
          for (const issue of debt.issues) {
            if (issue.type === "inactive_automation") {
              debt.recommendations.push(
                "Review and delete inactive workflow rules to reduce clutter",
              );
            }
            if (issue.type === "orphaned_fields") {
              debt.recommendations.push(
                "Audit orphaned fields and remove those no longer needed",
              );
            }
            if (issue.type === "high_coupling") {
              debt.recommendations.push(
                "Refactor highly coupled components to improve maintainability",
              );
            }
          }
        }

        return debt;
      },
    );

    // Get hotspot fields - fields with highest inbound reference counts
    this.handlers.set(
      "analysis.hotspotFields",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const limit = params.limit || 25;

        if (!orchestrator?.arango) throw new Error("ArangoDB not available");

        try {
          const aql = `
          FOR e IN org_${orgId}_edges
            FILTER CONTAINS(e._to, '_fields/')
            COLLECT target = e._to WITH COUNT INTO refCount
            SORT refCount DESC
            LIMIT @limit
            RETURN {
              nodeId: target,
              refCount: refCount,
              label: SUBSTITUTE(LAST(SPLIT(target, '/')), '_', '.')
            }`;
          const hotspots = await orchestrator.arango.query(aql, { limit });
          return hotspots;
        } catch (e) {
          this.logger.error(`hotspotFields query failed: ${e.message}`);
          return [];
        }
      },
    );

    // Find shared connectors - automations that reference multiple hotspot fields
    this.handlers.set(
      "analysis.sharedConnectors",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const hotspotIds = params.hotspotIds || [];
        const limit = params.limit || 20;

        if (!orchestrator?.arango) throw new Error("ArangoDB not available");
        if (hotspotIds.length === 0) return [];

        try {
          const aql = `
          LET hotspotList = @hotspotIds
          FOR e IN org_${orgId}_edges
            FILTER e._to IN hotspotList
            COLLECT source = e._from INTO targets
            LET targetList = targets[*].e._to
            LET uniqueTargets = UNIQUE(targetList)
            FILTER LENGTH(uniqueTargets) >= 2
            SORT LENGTH(uniqueTargets) DESC
            LIMIT @limit
            RETURN {
              nodeId: source,
              connectedHotspots: uniqueTargets,
              connectionCount: LENGTH(uniqueTargets),
              sourceType: FIRST(targets).e.sourceType,
              sourceName: FIRST(targets).e.sourceName,
              edgeType: FIRST(targets).e.edgeType
            }`;
          const connectors = await orchestrator.arango.query(aql, {
            hotspotIds,
            limit,
          });
          return connectors;
        } catch (e) {
          this.logger.error(`sharedConnectors query failed: ${e.message}`);
          return [];
        }
      },
    );

    // Complete risk cluster graph - returns nodes and edges for visualization
    this.handlers.set(
      "analysis.riskClusterGraph",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const maxNodes = params.maxNodes || 40;

        if (!orchestrator?.arango) throw new Error("ArangoDB not available");

        // Step 1: Get hotspot fields
        const hotspotHandler = this.handlers.get("analysis.hotspotFields");
        const hotspots = await hotspotHandler(
          { orgId, limit: Math.floor(maxNodes * 0.6) },
          runtimeContext,
        );

        if (hotspots.length === 0) {
          return { nodes: [], edges: [], hotspotCount: 0, connectorCount: 0 };
        }

        const hotspotIds = hotspots.map((h) => h.nodeId);

        // Step 2: Find shared connectors
        const connectorHandler = this.handlers.get("analysis.sharedConnectors");
        const connectors = await connectorHandler(
          { orgId, hotspotIds, limit: Math.floor(maxNodes * 0.4) },
          runtimeContext,
        );

        // Step 3: Build nodes
        const nodes = [];

        // Add hotspot nodes
        for (const h of hotspots) {
          nodes.push({
            id: h.nodeId,
            type: "Field",
            label: h.label,
            flags: ["hotspot"],
            metrics: { inboundCount: h.refCount },
          });
        }

        // Add connector nodes
        for (const c of connectors) {
          nodes.push({
            id: c.nodeId,
            type: c.sourceType || this.inferTypeFromId(c.nodeId),
            label: c.sourceName || c.nodeId.split("/").pop(),
            flags: ["connector"],
            metrics: { hotspotConnections: c.connectionCount },
          });
        }

        // Step 4: Build edges from connectors to hotspots
        const edges = [];
        for (const c of connectors) {
          for (const hotspot of c.connectedHotspots) {
            edges.push({
              from: c.nodeId,
              to: hotspot,
              type: c.edgeType || "REFERENCES",
              label: c.edgeType || "REFERENCES",
            });
          }
        }

        return {
          nodes,
          edges,
          hotspotCount: hotspots.length,
          connectorCount: connectors.length,
        };
      },
    );

    // Field impact graph - get nodes and edges for a specific field
    this.handlers.set(
      "analysis.fieldImpactGraph",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const field = params.field || params.targetName;
        const maxNodes = params.maxNodes || 50;

        if (!orchestrator?.arango) throw new Error("ArangoDB not available");
        if (!field) throw new Error("Field parameter required");

        // Parse field name
        let objectName, fieldName;
        if (field.includes(".")) {
          [objectName, fieldName] = field.split(".");
        } else {
          objectName = "Unknown";
          fieldName = field;
        }

        // Case-insensitive lookup for the actual field node ID
        const findFieldAql = `
          FOR f IN org_${orgId}_fields
            FILTER LOWER(f.objectName) == LOWER(@objName) AND LOWER(f.name) == LOWER(@fieldName)
               OR LOWER(CONCAT(f.objectName, '.', f.name)) == LOWER(@fullField)
            LIMIT 1
            RETURN f._id
        `;
        let fieldNodeId;
        try {
          const fieldLookup = await orchestrator.arango.query(findFieldAql, {
            objName: objectName,
            fieldName: fieldName,
            fullField: field
          });
          // Field document IDs use Object.FieldName format (dot separator)
          fieldNodeId = fieldLookup[0] || `org_${orgId}_fields/${objectName}.${fieldName}`;
        } catch (e) {
          // Field document IDs use Object.FieldName format (dot separator)
          fieldNodeId = `org_${orgId}_fields/${objectName}.${fieldName}`;
        }

        const nodes = [];
        const edges = [];

        // Add center node
        nodes.push({
          id: fieldNodeId,
          type: "Field",
          label: field,
          flags: ["center", "hotspot"],
          metrics: { isCenter: true },
        });

        // Get inbound edges (what depends on this field)
        try {
          const inboundAql = `
          FOR e IN org_${orgId}_edges
            FILTER e._to == @fieldNodeId
            LIMIT @limit
            RETURN {
              from: e._from,
              to: e._to,
              edgeType: e.edgeType,
              sourceType: e.sourceType,
              sourceName: e.sourceName
            }`;
          const inboundEdges = await orchestrator.arango.query(inboundAql, {
            fieldNodeId,
            limit: maxNodes,
          });

          for (const e of inboundEdges) {
            // Add source node
            nodes.push({
              id: e.from,
              type: e.sourceType || this.inferTypeFromId(e.from),
              label: e.sourceName || e.from.split("/").pop(),
              flags: ["dependent"],
              metrics: {},
            });

            // Add edge
            edges.push({
              from: e.from,
              to: e.to,
              type: e.edgeType || "REFERENCES",
              label: e.edgeType || "REFERENCES",
            });
          }
        } catch (e) {
          this.logger.error(
            `fieldImpactGraph inbound query failed: ${e.message}`,
          );
        }

        // Get outbound edges (what this field depends on - for formula fields)
        try {
          const outboundAql = `
          FOR e IN org_${orgId}_edges
            FILTER e._from == @fieldNodeId
            LIMIT @limit
            RETURN {
              from: e._from,
              to: e._to,
              edgeType: e.edgeType,
              targetField: e.targetField
            }`;
          const outboundEdges = await orchestrator.arango.query(outboundAql, {
            fieldNodeId,
            limit: 20,
          });

          for (const e of outboundEdges) {
            // Add target node
            nodes.push({
              id: e.to,
              type: "Field",
              label: e.targetField || e.to.split("/").pop().replace("_", "."),
              flags: ["dependency"],
              metrics: {},
            });

            // Add edge
            edges.push({
              from: e.from,
              to: e.to,
              type: e.edgeType || "DEPENDS_ON",
              label: e.edgeType || "DEPENDS_ON",
            });
          }
        } catch (e) {
          this.logger.debug(
            `fieldImpactGraph outbound query failed: ${e.message}`,
          );
        }

        // Count by type for summary
        const byType = {};
        for (const n of nodes) {
          if (n.flags?.includes("dependent")) {
            byType[n.type] = (byType[n.type] || 0) + 1;
          }
        }

        return {
          field,
          fieldNodeId,
          nodes,
          edges,
          directCount: nodes.filter((n) => n.flags?.includes("dependent"))
            .length,
          byType,
          riskLevel:
            nodes.length < 5
              ? "low"
              : nodes.length < 15
                ? "medium"
                : nodes.length < 30
                  ? "high"
                  : "critical",
        };
      },
    );

    // Apex code quality analysis - COMPUTES quality issues from apex_classes
    this.handlers.set(
      "analysis.apexCodeQuality",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;

        if (!orchestrator?.arango) throw new Error("ArangoDB not available");

        // Get apex classes from database
        const aql = `FOR c IN org_${orgId}_apex_classes RETURN c`;
        const apexClasses = await orchestrator.arango.query(aql, {});

        // Use CodeQualityTechnicalDebtAnalyzer to compute issues
        const { CodeQualityTechnicalDebtAnalyzer } =
          await import("../../CodeQualityTechnicalDebtAnalyzer.js");
        const analyzer = new CodeQualityTechnicalDebtAnalyzer();

        const allIssues = [];
        for (const apexClass of apexClasses) {
          const classIssues = analyzer.analyzeApexClass(apexClass);
          allIssues.push(...classIssues);
        }

        // Group by severity
        const bySeverity = {};
        for (const issue of allIssues) {
          const sev = issue.severity || "unknown";
          bySeverity[sev] = (bySeverity[sev] || 0) + 1;
        }

        return {
          issues: allIssues,
          totalIssues: allIssues.length,
          bySeverity,
          classesAnalyzed: apexClasses.length,
        };
      },
    );
  }

  // Helper methods
  /**
   * Register Flow Optimizer handlers - queries JSON data directly from ArangoDB
   * Data schema: fullName, triggerObject, start.triggerType, processType,
   *              decisions, recordLookups, recordCreates, loops, readsFields, writesFields
   */
  registerFlowOptimizerHandlers(initContext) {
    // Get flow summary - overview stats (direct ArangoDB query)
    this.handlers.set(
      "flowOptimizer.summary",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const arango = orchestrator?.arango;

        if (!arango) {
          throw new Error("ArangoDB not available");
        }

        const collectionName = `org_${orgId}_flows`;

        // Query record-triggered flows (Before/After Save)
        const query = `
        LET allFlows = (
          FOR f IN @@collection
          FILTER f.processType == 'AutoLaunchedFlow'
          FILTER f.start.triggerType IN ['RecordBeforeSave', 'RecordAfterSave']
          RETURN f
        )
        LET byObject = (
          FOR f IN allFlows
          COLLECT obj = f.triggerObject INTO flows
          RETURN {
            object: obj,
            beforeSave: LENGTH(FOR fl IN flows[*].f FILTER fl.start.triggerType == 'RecordBeforeSave' RETURN 1),
            afterSave: LENGTH(FOR fl IN flows[*].f FILTER fl.start.triggerType == 'RecordAfterSave' RETURN 1)
          }
        )
        LET coalesceOpps = LENGTH(FOR o IN byObject FILTER o.beforeSave > 1 OR o.afterSave > 1 RETURN 1)
        RETURN {
          totalFlows: LENGTH(allFlows),
          totalObjects: LENGTH(byObject),
          beforeSaveFlows: SUM(FOR o IN byObject RETURN o.beforeSave),
          afterSaveFlows: SUM(FOR o IN byObject RETURN o.afterSave),
          coalesceOpportunities: coalesceOpps,
          objectsWithMultipleFlows: (FOR o IN byObject FILTER o.beforeSave > 1 OR o.afterSave > 1 RETURN o),
          allObjects: byObject
        }
      `;

        const cursor = await arango.db.query(query, {
          "@collection": collectionName,
        });
        const results = await cursor.all();
        const summary = results[0] || { totalFlows: 0, totalObjects: 0 };

        return {
          success: true,
          summary: {
            totalFlows: summary.totalFlows,
            totalObjects: summary.totalObjects,
            beforeSaveFlows: summary.beforeSaveFlows || 0,
            afterSaveFlows: summary.afterSaveFlows || 0,
            coalesceOpportunities: summary.coalesceOpportunities || 0,
            potentialReduction:
              summary.coalesceOpportunities > 0
                ? `${summary.coalesceOpportunities} objects have multiple flows that could be coalesced`
                : "No obvious coalescing opportunities detected",
          },
          objectsWithMultipleFlows: summary.objectsWithMultipleFlows || [],
          allObjects: summary.allObjects || [],
        };
      },
    );

    // Get flows grouped by object (direct ArangoDB query)
    this.handlers.set(
      "flowOptimizer.byObject",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const arango = orchestrator?.arango;

        if (!arango) {
          throw new Error("ArangoDB not available");
        }

        const collectionName = `org_${orgId}_flows`;

        const query = `
        FOR f IN @@collection
        FILTER f.processType == 'AutoLaunchedFlow'
        FILTER f.start.triggerType IN ['RecordBeforeSave', 'RecordAfterSave']
        COLLECT obj = f.triggerObject INTO flows
        LET beforeSave = (FOR fl IN flows[*].f FILTER fl.start.triggerType == 'RecordBeforeSave' RETURN {
          fullName: fl.fullName,
          label: fl.label,
          description: fl.description,
          readsFields: fl.readsFields,
          writesFields: fl.writesFields
        })
        LET afterSave = (FOR fl IN flows[*].f FILTER fl.start.triggerType == 'RecordAfterSave' RETURN {
          fullName: fl.fullName,
          label: fl.label,
          description: fl.description,
          readsFields: fl.readsFields,
          writesFields: fl.writesFields
        })
        SORT LENGTH(beforeSave) + LENGTH(afterSave) DESC
        RETURN {
          object: obj,
          beforeSave: beforeSave,
          afterSave: afterSave,
          totalFlows: LENGTH(beforeSave) + LENGTH(afterSave),
          coalesceOpportunity: LENGTH(beforeSave) > 1 OR LENGTH(afterSave) > 1
        }
      `;

        const cursor = await arango.db.query(query, {
          "@collection": collectionName,
        });
        const objects = await cursor.all();

        return {
          success: true,
          totalFlows: objects.reduce((sum, o) => sum + o.totalFlows, 0),
          objectCount: objects.length,
          objects,
        };
      },
    );

    // Find coalescing opportunities (direct ArangoDB query)
    this.handlers.set(
      "flowOptimizer.coalesceOpportunities",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const arango = orchestrator?.arango;

        if (!arango) {
          throw new Error("ArangoDB not available");
        }

        const collectionName = `org_${orgId}_flows`;

        const query = `
        FOR f IN @@collection
        FILTER f.processType == 'AutoLaunchedFlow'
        FILTER f.start.triggerType IN ['RecordBeforeSave', 'RecordAfterSave']
        COLLECT obj = f.triggerObject, trigType = f.start.triggerType INTO flows
        FILTER LENGTH(flows) >= 2
        LET flowList = (FOR fl IN flows[*].f RETURN fl.fullName)
        LET priority = LENGTH(flows) >= 4 ? 'High' : (LENGTH(flows) >= 3 ? 'Medium' : 'Low')
        SORT LENGTH(flows) DESC
        RETURN {
          object: obj,
          triggerType: trigType,
          flowCount: LENGTH(flows),
          flows: flowList,
          potentialDmlSavings: LENGTH(flows) - 1,
          priority: priority
        }
      `;

        const cursor = await arango.db.query(query, {
          "@collection": collectionName,
        });
        const opportunities = await cursor.all();

        return {
          success: true,
          opportunityCount: opportunities.length,
          totalPotentialReduction: opportunities.reduce(
            (sum, o) => sum + o.potentialDmlSavings,
            0,
          ),
          opportunities,
        };
      },
    );

    // Find undocumented flows (direct ArangoDB query)
    this.handlers.set(
      "flowOptimizer.undocumented",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const arango = orchestrator?.arango;

        if (!arango) {
          throw new Error("ArangoDB not available");
        }

        const collectionName = `org_${orgId}_flows`;

        const query = `
        FOR f IN @@collection
        FILTER f.processType == 'AutoLaunchedFlow'
        FILTER f.start.triggerType IN ['RecordBeforeSave', 'RecordAfterSave']
        FILTER f.description == null OR f.description == '' OR LENGTH(f.description) < 10
        LET elementCount = (
          LENGTH(f.decisions || []) + LENGTH(f.recordLookups || []) +
          LENGTH(f.recordCreates || []) + LENGTH(f.recordUpdates || []) +
          LENGTH(f.loops || []) + LENGTH(f.assignments || []) + LENGTH(f.actionCalls || [])
        )
        LET priority = elementCount > 10 ? 'High' : 'Medium'
        SORT elementCount DESC
        RETURN {
          fullName: f.fullName,
          label: f.label,
          object: f.triggerObject,
          triggerType: f.start.triggerType,
          elementCount: elementCount,
          priority: priority
        }
      `;

        const cursor = await arango.db.query(query, {
          "@collection": collectionName,
        });
        const undocumented = await cursor.all();

        return {
          success: true,
          undocumentedCount: undocumented.length,
          flows: undocumented,
        };
      },
    );

    // Get a single flow by fullName (direct ArangoDB query)
    this.handlers.set(
      "flowOptimizer.getFlow",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const flowName =
          params.flowName || params.fullName || params.flowApiName;
        const arango = orchestrator?.arango;

        if (!arango) {
          throw new Error("ArangoDB not available");
        }

        if (!flowName) {
          throw new Error("flowName is required");
        }

        const collectionName = `org_${orgId}_flows`;

        const query = `
        FOR f IN @@collection
        FILTER f.fullName == @flowName
        LIMIT 1
        RETURN f
      `;

        const cursor = await arango.db.query(query, {
          "@collection": collectionName,
          flowName,
        });
        const results = await cursor.all();

        if (results.length === 0) {
          return { success: false, error: `Flow not found: ${flowName}` };
        }

        return {
          success: true,
          flow: results[0],
        };
      },
    );

    // Analyze flow complexity (direct query, returns JSON for LLM)
    this.handlers.set(
      "flowOptimizer.analyze",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const flowName =
          params.flowName || params.fullName || params.flowApiName;
        const arango = orchestrator?.arango;

        if (!arango) {
          throw new Error("ArangoDB not available");
        }

        if (!flowName) {
          throw new Error("flowName is required");
        }

        const collectionName = `org_${orgId}_flows`;

        const query = `
        FOR f IN @@collection
        FILTER f.fullName == @flowName
        LIMIT 1
        LET elementCount = (
          LENGTH(f.decisions || []) + LENGTH(f.recordLookups || []) +
          LENGTH(f.recordCreates || []) + LENGTH(f.recordUpdates || []) +
          LENGTH(f.loops || []) + LENGTH(f.assignments || []) + LENGTH(f.actionCalls || [])
        )
        LET complexityScore = (
          LENGTH(f.decisions || []) * 3 +
          LENGTH(f.loops || []) * 5 +
          LENGTH(f.recordLookups || []) * 2 +
          LENGTH(f.recordCreates || []) * 2 +
          LENGTH(f.recordUpdates || []) * 2 +
          LENGTH(f.actionCalls || []) * 2
        )
        RETURN {
          fullName: f.fullName,
          label: f.label,
          description: f.description,
          processType: f.processType,
          triggerObject: f.triggerObject,
          triggerType: f.start.triggerType,
          elements: {
            decisions: LENGTH(f.decisions || []),
            loops: LENGTH(f.loops || []),
            recordLookups: LENGTH(f.recordLookups || []),
            recordCreates: LENGTH(f.recordCreates || []),
            recordUpdates: LENGTH(f.recordUpdates || []),
            assignments: LENGTH(f.assignments || []),
            actionCalls: LENGTH(f.actionCalls || []),
            total: elementCount
          },
          complexityScore: complexityScore,
          complexityRating: complexityScore > 30 ? 'High' : (complexityScore > 15 ? 'Medium' : 'Low'),
          readsFields: f.readsFields,
          writesFields: f.writesFields,
          fieldReferences: f.fieldReferences
        }
      `;

        const cursor = await arango.db.query(query, {
          "@collection": collectionName,
          flowName,
        });
        const results = await cursor.all();

        if (results.length === 0) {
          return { success: false, error: `Flow not found: ${flowName}` };
        }

        return {
          success: true,
          analysis: results[0],
        };
      },
    );

    // Get flows for a specific object
    this.handlers.set(
      "flowOptimizer.flowsForObject",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const triggerObject = params.object || params.triggerObject;
        const arango = orchestrator?.arango;

        if (!arango) {
          throw new Error("ArangoDB not available");
        }

        if (!triggerObject) {
          throw new Error("object/triggerObject is required");
        }

        const collectionName = `org_${orgId}_flows`;

        const query = `
        FOR f IN @@collection
        FILTER f.processType == 'AutoLaunchedFlow'
        FILTER f.triggerObject == @triggerObject
        FILTER f.start.triggerType IN ['RecordBeforeSave', 'RecordAfterSave']
        RETURN {
          fullName: f.fullName,
          label: f.label,
          description: f.description,
          triggerType: f.start.triggerType,
          readsFields: f.readsFields,
          writesFields: f.writesFields,
          decisions: f.decisions,
          recordLookups: f.recordLookups,
          recordCreates: f.recordCreates,
          recordUpdates: f.recordUpdates,
          loops: f.loops
        }
      `;

        const cursor = await arango.db.query(query, {
          "@collection": collectionName,
          triggerObject,
        });
        const flows = await cursor.all();

        return {
          success: true,
          object: triggerObject,
          flowCount: flows.length,
          flows,
        };
      },
    );

    // LLM-powered flow analysis and description generation
    this.handlers.set(
      "flowOptimizer.llmAnalyze",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const flowName = params.flowName || params.fullName;
        const arango = orchestrator?.arango;

        if (!arango) {
          throw new Error("ArangoDB not available");
        }
        if (!flowName) {
          throw new Error("flowName is required");
        }

        // Get the flow data
        const collectionName = `org_${orgId}_flows`;
        const query = `
        FOR f IN @@collection
        FILTER f.fullName == @flowName
        LIMIT 1
        RETURN f
      `;

        const cursor = await arango.db.query(query, {
          "@collection": collectionName,
          flowName,
        });
        const results = await cursor.all();

        if (results.length === 0) {
          return { success: false, error: `Flow not found: ${flowName}` };
        }

        const flow = results[0];

        // Build structured analysis
        const analysis = {
          fullName: flow.fullName,
          label: flow.label,
          existingDescription: flow.description,
          processType: flow.processType,
          triggerObject: flow.triggerObject,
          triggerType: flow.start?.triggerType,
          elements: {
            decisions: flow.decisions?.length || 0,
            loops: flow.loops?.length || 0,
            recordLookups: flow.recordLookups?.length || 0,
            recordCreates: flow.recordCreates?.length || 0,
            recordUpdates: flow.recordUpdates?.length || 0,
            assignments: flow.assignments?.length || 0,
            actionCalls: flow.actionCalls?.length || 0,
          },
          readsFields: flow.readsFields || [],
          writesFields: flow.writesFields || [],
          complexityScore:
            (flow.decisions?.length || 0) * 3 +
            (flow.loops?.length || 0) * 5 +
            (flow.recordLookups?.length || 0) * 2 +
            (flow.recordCreates?.length || 0) * 2 +
            (flow.recordUpdates?.length || 0) * 2 +
            (flow.actionCalls?.length || 0) * 2,
        };

        // If orchestrator is available, generate description via LLM
        if (orchestrator) {
          try {
            const systemPrompt =
              "You are a Salesforce automation expert analyzing Flows for technical debt and optimization opportunities. Always respond with valid JSON.";
            const prompt = `Analyze this Salesforce Flow and provide:
1. A concise business description (2-3 sentences)
2. Technical debt concerns (if any)
3. Optimization recommendations (if any)

Flow: ${flow.fullName}
Object: ${flow.triggerObject}
Trigger: ${flow.start?.triggerType}
Elements: ${JSON.stringify(analysis.elements)}
Reads fields: ${(flow.readsFields || []).slice(0, 10).join(", ")}
Writes fields: ${(flow.writesFields || []).slice(0, 10).join(", ")}
Complexity Score: ${analysis.complexityScore} (${analysis.complexityScore > 30 ? "High" : analysis.complexityScore > 15 ? "Medium" : "Low"})

${
  flow.decisions?.length
    ? `Decision logic: ${flow.decisions
        .slice(0, 2)
        .map((d) => d.label || d.name)
        .join(", ")}`
    : ""
}
${
  flow.recordLookups?.length
    ? `Queries: ${flow.recordLookups
        .slice(0, 2)
        .map((l) => l.object || l.label)
        .join(", ")}`
    : ""
}
${
  flow.recordCreates?.length
    ? `Creates: ${flow.recordCreates
        .slice(0, 2)
        .map((c) => c.object || c.label)
        .join(", ")}`
    : ""
}

Respond in JSON format:
{
  "description": "...",
  "techDebt": ["concern1", "concern2"],
  "recommendations": ["rec1", "rec2"],
  "riskLevel": "Low|Medium|High"
}`;

            // Check LLM cache first
            const crypto = await import("crypto");
            const promptHash = crypto
              .createHash("sha256")
              .update(systemPrompt)
              .update(prompt)
              .digest("hex")
              .substring(0, 16);
            const cacheKey = `llm:response:${orgId}:${promptHash}`;
            const cacheTTL = 86400;
            const cache = runtimeContext?.cache;

            let llmAnalysis = null;
            if (cache) {
              try {
                const cached = cache.getJSON
                  ? await cache.getJSON(cacheKey)
                  : await cache.get(cacheKey);
                if (cached !== null && cached !== undefined) {
                  this.logger.info(
                    `flowOptimizer.llmAnalyze cache HIT: ${cacheKey}`,
                  );
                  llmAnalysis =
                    typeof cached === "string" ? JSON.parse(cached) : cached;
                }
              } catch (e) {
                /* ignore cache errors */
              }
            }

            if (!llmAnalysis) {
              // Cache miss - call LLM
              const llmResult = await orchestrator.processRequest({
                action: "llm/invoke",
                orgId,
                userId: "analytics",
                body: {
                  systemPrompt,
                  userPrompt: prompt,
                  temperature: 0.3,
                  maxTokens: 500,
                },
              });

              // Parse LLM response
              llmAnalysis = {};
              try {
                const responseText =
                  llmResult?.result?.response || llmResult?.result || "";
                const jsonMatch = responseText.match(/\{[\s\S]*\}/);
                if (jsonMatch) {
                  llmAnalysis = JSON.parse(jsonMatch[0]);
                }
              } catch (e) {
                llmAnalysis = {
                  description: String(llmResult?.result?.response || llmResult),
                  techDebt: [],
                  recommendations: [],
                };
              }

              // Cache the result
              if (cache && llmAnalysis) {
                try {
                  if (cache.setJSON) {
                    await cache.setJSON(cacheKey, llmAnalysis, cacheTTL);
                  } else if (cache.set) {
                    await cache.set(
                      cacheKey,
                      JSON.stringify(llmAnalysis),
                      cacheTTL,
                    );
                  }
                  this.logger.info(
                    `flowOptimizer.llmAnalyze cache SET: ${cacheKey}`,
                  );
                } catch (e) {
                  /* ignore cache errors */
                }
              }
            }

            analysis.llmGenerated = {
              description:
                llmAnalysis.description || "Unable to generate description",
              techDebt: llmAnalysis.techDebt || [],
              recommendations: llmAnalysis.recommendations || [],
              riskLevel:
                llmAnalysis.riskLevel ||
                (analysis.complexityScore > 30
                  ? "High"
                  : analysis.complexityScore > 15
                    ? "Medium"
                    : "Low"),
            };
          } catch (e) {
            analysis.llmGenerated = {
              error: e.message,
              description: null,
              techDebt: [],
              recommendations: [],
            };
          }
        } else {
          // No LLM - provide rule-based analysis
          const techDebt = [];
          const recommendations = [];

          if (analysis.complexityScore > 30) {
            techDebt.push("High complexity flow - difficult to maintain");
            recommendations.push("Consider breaking into smaller subflows");
          }
          if (analysis.elements.loops > 2) {
            techDebt.push("Multiple loops may impact governor limits");
            recommendations.push("Review loop logic for bulkification");
          }
          if (analysis.elements.recordLookups > 3) {
            techDebt.push("Multiple SOQL queries in flow");
            recommendations.push(
              "Consider combining queries or using Get Records with filters",
            );
          }
          if (!flow.description || flow.description.length < 10) {
            techDebt.push("Flow lacks proper documentation");
            recommendations.push("Add a clear business description");
          }

          analysis.llmGenerated = {
            description: `${flow.start?.triggerType === "RecordBeforeSave" ? "Before-save" : "After-save"} flow on ${flow.triggerObject} with ${Object.values(analysis.elements).reduce((a, b) => a + b, 0)} elements.`,
            techDebt,
            recommendations,
            riskLevel:
              analysis.complexityScore > 30
                ? "High"
                : analysis.complexityScore > 15
                  ? "Medium"
                  : "Low",
            note: "Rule-based analysis (LLM not available)",
          };
        }

        return {
          success: true,
          analysis,
        };
      },
    );

    // Batch analyze multiple flows with LLM
    this.handlers.set(
      "flowOptimizer.batchAnalyze",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const limit = params.limit || 10;
        const arango = orchestrator?.arango;

        if (!arango) {
          throw new Error("ArangoDB not available");
        }

        const collectionName = `org_${orgId}_flows`;

        // Get flows with high complexity or no description (technical debt candidates)
        const query = `
        FOR f IN @@collection
        FILTER f.processType == 'AutoLaunchedFlow'
        FILTER f.start.triggerType IN ['RecordBeforeSave', 'RecordAfterSave']
        LET elementCount = (
          LENGTH(f.decisions || []) + LENGTH(f.recordLookups || []) +
          LENGTH(f.recordCreates || []) + LENGTH(f.recordUpdates || []) +
          LENGTH(f.loops || []) + LENGTH(f.assignments || []) + LENGTH(f.actionCalls || [])
        )
        LET complexityScore = (
          LENGTH(f.decisions || []) * 3 + LENGTH(f.loops || []) * 5 +
          LENGTH(f.recordLookups || []) * 2 + LENGTH(f.recordCreates || []) * 2 +
          LENGTH(f.recordUpdates || []) * 2 + LENGTH(f.actionCalls || []) * 2
        )
        LET needsAttention = complexityScore > 15 OR f.description == null OR LENGTH(f.description) < 10
        FILTER needsAttention
        SORT complexityScore DESC
        LIMIT @limit
        RETURN {
          fullName: f.fullName,
          label: f.label,
          description: f.description,
          triggerObject: f.triggerObject,
          triggerType: f.start.triggerType,
          elementCount: elementCount,
          complexityScore: complexityScore,
          complexityRating: complexityScore > 30 ? 'High' : (complexityScore > 15 ? 'Medium' : 'Low'),
          hasDescription: f.description != null AND LENGTH(f.description) >= 10,
          techDebtIndicators: CONCAT_SEPARATOR(', ',
            complexityScore > 30 ? 'High complexity' : null,
            LENGTH(f.loops || []) > 2 ? 'Multiple loops' : null,
            LENGTH(f.recordLookups || []) > 3 ? 'Many queries' : null,
            f.description == null OR LENGTH(f.description) < 10 ? 'Undocumented' : null
          )
        }
      `;

        const cursor = await arango.db.query(query, {
          "@collection": collectionName,
          limit,
        });
        const flows = await cursor.all();

        // Summarize tech debt
        const highComplexity = flows.filter(
          (f) => f.complexityRating === "High",
        ).length;
        const undocumented = flows.filter((f) => !f.hasDescription).length;

        return {
          success: true,
          summary: {
            analyzed: flows.length,
            highComplexity,
            undocumented,
            totalTechDebtFlows: flows.length,
          },
          flows: flows.map((f) => ({
            ...f,
            techDebtIndicators:
              f.techDebtIndicators?.split(", ").filter(Boolean) || [],
          })),
        };
      },
    );

    // Build prioritized optimization candidates from multiple sources
    this.handlers.set(
      "flowOptimizer.buildOptimizationCandidates",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const arango = orchestrator?.arango;
        const limit = params.limit || 50;

        // Get results from previous steps
        const recordTypeResults = params.recordTypeResults || {
          byFlow: [],
          flowsWithIssues: 0,
        };
        const coalesceResults = params.coalesceResults || { opportunities: [] };
        const undocumentedResults = params.undocumentedResults || { flows: [] };
        const summaryResults = params.summaryResults || { byObject: [] };

        // Build a map of flows to their issues
        const flowIssueMap = new Map();

        // Add RecordTypeId issues (highest priority - deployment risk)
        for (const flowData of recordTypeResults.byFlow || []) {
          const key = flowData.apiName;
          if (!flowIssueMap.has(key)) {
            flowIssueMap.set(key, {
              apiName: key,
              issues: [],
              priorityScore: 0,
              issueTypes: [],
            });
          }
          const entry = flowIssueMap.get(key);
          entry.issues.push({
            type: "recordTypeId",
            severity: "critical",
            count: flowData.issueCount,
            details: flowData.findings,
          });
          entry.issueTypes.push("RecordTypeId");
          entry.priorityScore += flowData.issueCount * 10; // High weight for deployment risk
          entry.recordTypeIssueCount = flowData.issueCount;
        }

        // Add undocumented flows
        for (const flow of undocumentedResults.flows || []) {
          const key = flow.apiName || flow.fullName;
          if (!flowIssueMap.has(key)) {
            flowIssueMap.set(key, {
              apiName: key,
              issues: [],
              priorityScore: 0,
              issueTypes: [],
            });
          }
          const entry = flowIssueMap.get(key);
          entry.issues.push({
            type: "undocumented",
            severity: "medium",
          });
          entry.issueTypes.push("Undocumented");
          entry.priorityScore += 3;
          entry.triggerObject = flow.object || flow.triggerObject;
        }

        // Add coalesce candidates (flows that could be combined)
        for (const opp of coalesceResults.opportunities || []) {
          for (const flowName of opp.flows || []) {
            const key = flowName;
            if (!flowIssueMap.has(key)) {
              flowIssueMap.set(key, {
                apiName: key,
                issues: [],
                priorityScore: 0,
                issueTypes: [],
              });
            }
            const entry = flowIssueMap.get(key);
            if (!entry.issueTypes.includes("Coalesce")) {
              entry.issues.push({
                type: "coalesce",
                severity: "low",
                groupObject: opp.object,
                groupTrigger: opp.triggerType,
                flowsInGroup: opp.flowCount,
              });
              entry.issueTypes.push("Coalesce");
              entry.priorityScore += 2;
              entry.triggerObject = entry.triggerObject || opp.object;
            }
          }
        }

        // Now fetch flow details from DB to enrich candidates
        if (arango) {
          try {
            const collectionName = `org_${orgId}_flows`;
            const apiNames = [...flowIssueMap.keys()];

            if (apiNames.length > 0) {
              const query = `
              FOR f IN @@collection
              FILTER f.fullName IN @apiNames OR f.apiName IN @apiNames
              LET complexityScore = (
                LENGTH(f.decisions || []) * 3 + LENGTH(f.loops || []) * 5 +
                LENGTH(f.recordLookups || []) * 2 + LENGTH(f.recordCreates || []) * 2 +
                LENGTH(f.recordUpdates || []) * 2 + LENGTH(f.actionCalls || []) * 2
              )
              RETURN {
                apiName: f.fullName || f.apiName,
                label: f.label,
                triggerObject: f.triggerObject,
                triggerType: f.start.triggerType,
                complexityScore: complexityScore,
                complexityRating: complexityScore > 30 ? 'High' : (complexityScore > 15 ? 'Medium' : 'Low'),
                elementCount: LENGTH(f.decisions || []) + LENGTH(f.recordLookups || []) + LENGTH(f.recordCreates || []) + LENGTH(f.recordUpdates || []) + LENGTH(f.loops || [])
              }
            `;

              const cursor = await arango.db.query(query, {
                "@collection": collectionName,
                apiNames,
              });
              const flowDetails = await cursor.all();

              // Enrich issue map with flow details
              for (const details of flowDetails) {
                const entry = flowIssueMap.get(details.apiName);
                if (entry) {
                  entry.label = details.label;
                  entry.triggerObject = details.triggerObject;
                  entry.triggerType = details.triggerType;
                  entry.complexityScore = details.complexityScore;
                  entry.complexityRating = details.complexityRating;
                  entry.elementCount = details.elementCount;

                  // Add complexity as issue if high
                  if (
                    details.complexityRating === "High" &&
                    !entry.issueTypes.includes("High Complexity")
                  ) {
                    entry.issues.push({
                      type: "highComplexity",
                      severity: "medium",
                      score: details.complexityScore,
                    });
                    entry.issueTypes.push("High Complexity");
                    entry.priorityScore += 5;
                  }
                }
              }
            }
          } catch (error) {
            this.logger.warn("Failed to enrich flow details:", error);
          }
        }

        // Convert to array and sort by priority
        const candidates = [...flowIssueMap.values()]
          .map((c) => ({
            ...c,
            issueTypes: c.issueTypes.join(", "),
            recommendedAction: this.getRecommendedAction(c),
          }))
          .sort((a, b) => b.priorityScore - a.priorityScore)
          .slice(0, limit);

        // Count high complexity flows
        const highComplexityCount = candidates.filter(
          (c) => c.complexityRating === "High",
        ).length;

        return {
          success: true,
          totalCandidates: candidates.length,
          highComplexityCount,
          candidates,
        };
      },
    );

    this.logger.debug(
      "FlowOptimizer handlers registered (direct ArangoDB queries)",
    );

    // RecordTypeId Optimizer handlers
    this.registerRecordTypeOptimizerHandlers(initContext);
  }

  /**
   * Register RecordTypeId Optimizer handlers
   * Provides portability analysis for hardcoded RecordTypeIds in flows
   */
  registerRecordTypeOptimizerHandlers(initContext) {
    // Scan all flows for hardcoded RecordTypeIds
    this.handlers.set(
      "recordTypeOptimizer.scan",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;

        // Ensure the service is loaded
        if (!orchestrator?.recordTypeIdOptimizer) {
          await orchestrator.initializeService("recordTypeIdOptimizer");
        }

        if (!orchestrator?.recordTypeIdOptimizer) {
          throw new Error("RecordTypeIdOptimizer not available");
        }

        return await orchestrator.recordTypeIdOptimizer.analyzeAllFlows(orgId);
      },
    );

    // Analyze a specific flow for RecordTypeId issues
    this.handlers.set(
      "recordTypeOptimizer.analyze",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const flowXml = params.flowXml;

        if (!orchestrator?.recordTypeIdOptimizer) {
          await orchestrator.initializeService("recordTypeIdOptimizer");
        }

        if (!orchestrator?.recordTypeIdOptimizer) {
          throw new Error("RecordTypeIdOptimizer not available");
        }

        return await orchestrator.recordTypeIdOptimizer.analyzeFlow(
          orgId,
          flowXml,
        );
      },
    );

    // Optimize a flow by transforming hardcoded RecordTypeIds
    this.handlers.set(
      "recordTypeOptimizer.optimize",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const flowXml = params.flowXml;
        const dryRun = params.dryRun !== false; // Default to dry run

        if (!orchestrator?.recordTypeIdOptimizer) {
          await orchestrator.initializeService("recordTypeIdOptimizer");
        }

        if (!orchestrator?.recordTypeIdOptimizer) {
          throw new Error("RecordTypeIdOptimizer not available");
        }

        return await orchestrator.recordTypeIdOptimizer.optimizeFlow(
          orgId,
          flowXml,
          { dryRun },
        );
      },
    );

    this.logger.debug("RecordTypeOptimizer handlers registered");

    // Register advanced flow analysis handlers
    this.registerAdvancedFlowAnalysisHandlers(initContext);
  }

  /**
   * Register Advanced Flow Analysis handlers for tech debt detection
   * - Duplicate Logic Detection
   * - Unused Variable Detection
   * - Loop Optimization Detection
   * - SOQL Query Consolidation Detection
   */
  registerAdvancedFlowAnalysisHandlers(initContext) {
    // ============================================
    // 1. DUPLICATE LOGIC DETECTION
    // Finds flows with similar/identical decision conditions or actions
    // ============================================
    this.handlers.set(
      "flowOptimizer.duplicateLogic",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const arango = orchestrator?.arango;

        if (!arango) {
          return {
            success: false,
            error: "ArangoDB not available",
            duplicates: [],
          };
        }

        const collectionName = `org_${orgId}_flows`;

        // Query to extract decision conditions and actions for comparison
        // Note: arrays can be stored as objects if single element, normalize them
        const query = `
        FOR f IN @@collection
        LET decisionsArray = IS_ARRAY(f.decisions) ? f.decisions : (f.decisions != null ? [f.decisions] : [])
        LET recordUpdatesArray = IS_ARRAY(f.recordUpdates) ? f.recordUpdates : (f.recordUpdates != null ? [f.recordUpdates] : [])
        LET actionCallsArray = IS_ARRAY(f.actionCalls) ? f.actionCalls : (f.actionCalls != null ? [f.actionCalls] : [])

        LET decisionConditions = (
          FOR d IN decisionsArray
          LET rulesArray = IS_ARRAY(d.rules) ? d.rules : (d.rules != null ? [d.rules] : [])
          FOR r IN rulesArray
          LET conditionsArray = IS_ARRAY(r.conditions) ? r.conditions : (r.conditions != null ? [r.conditions] : [])
          FOR c IN conditionsArray
          RETURN {
            field: c.leftValueReference,
            operator: c.operator,
            value: c.rightValue
          }
        )
        LET recordUpdates = (
          FOR u IN recordUpdatesArray
          LET assignmentsArray = IS_ARRAY(u.inputAssignments) ? u.inputAssignments : (u.inputAssignments != null ? [u.inputAssignments] : [])
          RETURN {
            object: u.object,
            fields: (FOR a IN assignmentsArray RETURN a.field)
          }
        )
        LET actionCalls = (
          FOR a IN actionCallsArray
          RETURN {
            actionName: a.actionName,
            actionType: a.actionType
          }
        )
        RETURN {
          apiName: f.fullName || f.apiName,
          label: f.label,
          triggerObject: f.triggerObject,
          triggerType: f.start.triggerType,
          processType: f.processType,
          decisionConditions: decisionConditions,
          recordUpdates: recordUpdates,
          actionCalls: actionCalls,
          conditionHash: MD5(TO_STRING(decisionConditions)),
          updateHash: MD5(TO_STRING(recordUpdates)),
          actionHash: MD5(TO_STRING(actionCalls))
        }
      `;

        try {
          const cursor = await arango.db.query(query, {
            "@collection": collectionName,
          });
          const flows = await cursor.all();

          // Group by similar hashes to find duplicates
          const conditionGroups = {};
          const updateGroups = {};
          const actionGroups = {};

          for (const flow of flows) {
            if (flow.decisionConditions?.length > 0) {
              const key = flow.conditionHash;
              if (!conditionGroups[key]) conditionGroups[key] = [];
              conditionGroups[key].push(flow);
            }
            if (flow.recordUpdates?.length > 0) {
              const key = flow.updateHash;
              if (!updateGroups[key]) updateGroups[key] = [];
              updateGroups[key].push(flow);
            }
            if (flow.actionCalls?.length > 0) {
              const key = flow.actionHash;
              if (!actionGroups[key]) actionGroups[key] = [];
              actionGroups[key].push(flow);
            }
          }

          // Find groups with duplicates (2+ flows with same logic)
          const duplicates = [];

          for (const [hash, group] of Object.entries(conditionGroups)) {
            if (group.length >= 2) {
              duplicates.push({
                type: "decision_conditions",
                severity: "medium",
                flowCount: group.length,
                flows: group.map((f) => ({
                  apiName: f.apiName,
                  label: f.label,
                  triggerObject: f.triggerObject,
                })),
                description: `${group.length} flows share identical decision conditions`,
                recommendation:
                  "Consider consolidating into a single flow with shared entry criteria",
              });
            }
          }

          for (const [hash, group] of Object.entries(updateGroups)) {
            if (group.length >= 2 && group[0].recordUpdates?.length > 0) {
              duplicates.push({
                type: "record_updates",
                severity: "medium",
                flowCount: group.length,
                flows: group.map((f) => ({
                  apiName: f.apiName,
                  label: f.label,
                  triggerObject: f.triggerObject,
                })),
                description: `${group.length} flows perform identical record updates`,
                recommendation: "Consolidate to reduce DML operations",
              });
            }
          }

          for (const [hash, group] of Object.entries(actionGroups)) {
            if (group.length >= 2) {
              duplicates.push({
                type: "action_calls",
                severity: "low",
                flowCount: group.length,
                flows: group.map((f) => ({
                  apiName: f.apiName,
                  label: f.label,
                  triggerObject: f.triggerObject,
                })),
                description: `${group.length} flows call identical actions`,
                recommendation: "Consider sharing action logic via subflows",
              });
            }
          }

          // Sort by severity and flow count
          duplicates.sort((a, b) => {
            const severityOrder = { high: 0, medium: 1, low: 2 };
            if (severityOrder[a.severity] !== severityOrder[b.severity]) {
              return severityOrder[a.severity] - severityOrder[b.severity];
            }
            return b.flowCount - a.flowCount;
          });

          return {
            success: true,
            totalFlowsAnalyzed: flows.length,
            duplicateGroups: duplicates.length,
            duplicates,
            affectedFlows: new Set(
              duplicates.flatMap((d) => d.flows.map((f) => f.apiName)),
            ).size,
          };
        } catch (error) {
          this.logger.error("Failed to detect duplicate logic:", error);
          return { success: false, error: error.message, duplicates: [] };
        }
      },
    );

    // ============================================
    // 2. UNUSED VARIABLE DETECTION
    // Finds variables declared but never referenced
    // ============================================
    this.handlers.set(
      "flowOptimizer.unusedVariables",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const arango = orchestrator?.arango;

        if (!arango) {
          return {
            success: false,
            error: "ArangoDB not available",
            findings: [],
          };
        }

        const collectionName = `org_${orgId}_flows`;

        // Note: arrays can be stored as objects if single element, normalize them
        const query = `
        FOR f IN @@collection
        LET variablesArray = IS_ARRAY(f.variables) ? f.variables : (f.variables != null ? [f.variables] : [])
        LET formulasArray = IS_ARRAY(f.formulas) ? f.formulas : (f.formulas != null ? [f.formulas] : [])
        LET constantsArray = IS_ARRAY(f.constants) ? f.constants : (f.constants != null ? [f.constants] : [])

        LET declaredVars = (
          FOR v IN variablesArray
          RETURN { name: v.name, dataType: v.dataType, isInput: v.isInput, isOutput: v.isOutput }
        )
        LET declaredFormulas = (
          FOR fm IN formulasArray
          RETURN { name: fm.name, dataType: fm.dataType }
        )
        LET declaredConstants = (
          FOR c IN constantsArray
          RETURN { name: c.name, dataType: c.dataType }
        )
        LET allDeclared = UNION(
          (FOR v IN declaredVars RETURN v.name),
          (FOR fm IN declaredFormulas RETURN fm.name),
          (FOR c IN declaredConstants RETURN c.name)
        )
        FILTER LENGTH(allDeclared) > 0
        LET flowJson = TO_STRING(f)
        RETURN {
          apiName: f.fullName || f.apiName,
          label: f.label,
          triggerObject: f.triggerObject,
          processType: f.processType,
          declaredVariables: declaredVars,
          declaredFormulas: declaredFormulas,
          declaredConstants: declaredConstants,
          totalDeclared: LENGTH(allDeclared),
          flowJson: flowJson
        }
      `;

        try {
          const cursor = await arango.db.query(query, {
            "@collection": collectionName,
          });
          const flows = await cursor.all();

          const findings = [];

          for (const flow of flows) {
            const unused = [];
            const allDeclared = [
              ...(flow.declaredVariables || []).map((v) => ({
                ...v,
                type: "variable",
              })),
              ...(flow.declaredFormulas || []).map((f) => ({
                ...f,
                type: "formula",
              })),
              ...(flow.declaredConstants || []).map((c) => ({
                ...c,
                type: "constant",
              })),
            ];

            for (const item of allDeclared) {
              // Skip input/output variables - they're used externally
              if (item.isInput || item.isOutput) continue;

              // Count occurrences in the flow JSON (excluding declaration)
              const pattern = new RegExp(`"${item.name}"`, "g");
              const matches = (flow.flowJson.match(pattern) || []).length;

              // If only found once (the declaration), it's unused
              if (matches <= 1) {
                unused.push({
                  name: item.name,
                  type: item.type,
                  dataType: item.dataType,
                });
              }
            }

            if (unused.length > 0) {
              findings.push({
                apiName: flow.apiName,
                label: flow.label,
                triggerObject: flow.triggerObject,
                unusedCount: unused.length,
                totalDeclared: flow.totalDeclared,
                unusedItems: unused,
                wastePercentage: Math.round(
                  (unused.length / flow.totalDeclared) * 100,
                ),
              });
            }
          }

          // Sort by unused count descending
          findings.sort((a, b) => b.unusedCount - a.unusedCount);

          return {
            success: true,
            totalFlowsAnalyzed: flows.length,
            flowsWithUnused: findings.length,
            totalUnusedItems: findings.reduce(
              (sum, f) => sum + f.unusedCount,
              0,
            ),
            findings,
          };
        } catch (error) {
          this.logger.error("Failed to detect unused variables:", error);
          return { success: false, error: error.message, findings: [] };
        }
      },
    );

    // ============================================
    // 3. LOOP OPTIMIZATION DETECTION
    // Finds loops with DML inside (performance anti-pattern)
    // ============================================
    this.handlers.set(
      "flowOptimizer.loopOptimization",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const arango = orchestrator?.arango;

        if (!arango) {
          return {
            success: false,
            error: "ArangoDB not available",
            findings: [],
          };
        }

        const collectionName = `org_${orgId}_flows`;

        // Note: loops can be object (single) or array (multiple), use TO_ARRAY to normalize
        // Also don't filter by processType - analyze all flows
        const query = `
        FOR f IN @@collection
        LET loopsArray = IS_ARRAY(f.loops) ? f.loops : (f.loops != null ? [f.loops] : [])
        FILTER LENGTH(loopsArray) > 0
        LET loopAnalysis = (
          FOR loop IN loopsArray
          RETURN {
            loopName: loop.name,
            loopLabel: loop.label,
            collectionReference: loop.collectionReference,
            iterationLimit: loop.iterationLimit,
            nextElement: loop.nextValueConnector.targetReference
          }
        )
        LET recordLookupsArray = IS_ARRAY(f.recordLookups) ? f.recordLookups : (f.recordLookups != null ? [f.recordLookups] : [])
        LET recordCreatesArray = IS_ARRAY(f.recordCreates) ? f.recordCreates : (f.recordCreates != null ? [f.recordCreates] : [])
        LET recordUpdatesArray = IS_ARRAY(f.recordUpdates) ? f.recordUpdates : (f.recordUpdates != null ? [f.recordUpdates] : [])
        LET recordDeletesArray = IS_ARRAY(f.recordDeletes) ? f.recordDeletes : (f.recordDeletes != null ? [f.recordDeletes] : [])
        RETURN {
          apiName: f.fullName || f.apiName,
          label: f.label,
          triggerObject: f.triggerObject,
          processType: f.processType,
          loopCount: LENGTH(loopsArray),
          loops: loopAnalysis,
          recordLookups: LENGTH(recordLookupsArray),
          recordCreates: LENGTH(recordCreatesArray),
          recordUpdates: LENGTH(recordUpdatesArray),
          recordDeletes: LENGTH(recordDeletesArray),
          totalDmlElements: LENGTH(recordLookupsArray) + LENGTH(recordCreatesArray) + LENGTH(recordUpdatesArray) + LENGTH(recordDeletesArray)
        }
      `;

        try {
          const cursor = await arango.db.query(query, {
            "@collection": collectionName,
          });
          const flows = await cursor.all();

          const findings = [];

          for (const flow of flows) {
            const issues = [];

            // Check for DML operations that could be inside loops
            if (flow.totalDmlElements > 0 && flow.loopCount > 0) {
              // High risk: DML + Loops = potential governor limit issues
              if (flow.recordCreates > 0) {
                issues.push({
                  type: "create_in_loop_risk",
                  severity: "high",
                  message: `${flow.recordCreates} Record Create elements with ${flow.loopCount} loops - potential bulkification issue`,
                });
              }
              if (flow.recordUpdates > 0) {
                issues.push({
                  type: "update_in_loop_risk",
                  severity: "high",
                  message: `${flow.recordUpdates} Record Update elements with ${flow.loopCount} loops - potential bulkification issue`,
                });
              }
              if (flow.recordLookups > 0) {
                issues.push({
                  type: "query_in_loop_risk",
                  severity: "medium",
                  message: `${flow.recordLookups} Get Records elements with ${flow.loopCount} loops - potential SOQL limit issue`,
                });
              }
            }

            // Check for loops without iteration limits
            for (const loop of flow.loops) {
              if (!loop.iterationLimit) {
                issues.push({
                  type: "unbounded_loop",
                  severity: "medium",
                  loopName: loop.loopName,
                  message: `Loop "${loop.loopLabel || loop.loopName}" has no iteration limit`,
                });
              }
            }

            if (issues.length > 0) {
              findings.push({
                apiName: flow.apiName,
                label: flow.label,
                triggerObject: flow.triggerObject,
                loopCount: flow.loopCount,
                dmlCount: flow.totalDmlElements,
                issueCount: issues.length,
                severity: issues.some((i) => i.severity === "high")
                  ? "high"
                  : "medium",
                issues,
                recommendation:
                  "Move DML operations outside loops using collection variables and bulk operations",
              });
            }
          }

          // Sort by severity then issue count
          findings.sort((a, b) => {
            if (a.severity !== b.severity) {
              return a.severity === "high" ? -1 : 1;
            }
            return b.issueCount - a.issueCount;
          });

          return {
            success: true,
            totalFlowsWithLoops: flows.length,
            flowsWithIssues: findings.length,
            highSeverityCount: findings.filter((f) => f.severity === "high")
              .length,
            findings,
          };
        } catch (error) {
          this.logger.error(
            "Failed to detect loop optimization issues:",
            error,
          );
          return { success: false, error: error.message, findings: [] };
        }
      },
    );

    // ============================================
    // 4. SOQL QUERY CONSOLIDATION DETECTION
    // Finds multiple Get Records on same object that could be combined
    // ============================================
    this.handlers.set(
      "flowOptimizer.soqlConsolidation",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const arango = orchestrator?.arango;

        if (!arango) {
          return {
            success: false,
            error: "ArangoDB not available",
            findings: [],
          };
        }

        const collectionName = `org_${orgId}_flows`;

        // Note: arrays can be stored as objects if single element, normalize them
        const query = `
        FOR f IN @@collection
        LET recordLookupsArray = IS_ARRAY(f.recordLookups) ? f.recordLookups : (f.recordLookups != null ? [f.recordLookups] : [])
        FILTER LENGTH(recordLookupsArray) > 1
        LET lookupsByObject = (
          FOR lookup IN recordLookupsArray
          COLLECT obj = lookup.object INTO lookups
          FILTER LENGTH(lookups) > 1
          RETURN {
            object: obj,
            queryCount: LENGTH(lookups),
            lookups: lookups[*].lookup
          }
        )
        FILTER LENGTH(lookupsByObject) > 0
        RETURN {
          apiName: f.fullName || f.apiName,
          label: f.label,
          triggerObject: f.triggerObject,
          processType: f.processType,
          totalLookups: LENGTH(recordLookupsArray),
          duplicateObjectQueries: lookupsByObject
        }
      `;

        try {
          const cursor = await arango.db.query(query, {
            "@collection": collectionName,
          });
          const flows = await cursor.all();

          const findings = [];

          // Helper to normalize single objects to arrays
          const normalize = (val) =>
            Array.isArray(val) ? val : val != null ? [val] : [];

          for (const flow of flows) {
            const consolidationOpportunities = [];

            for (const objQuery of flow.duplicateObjectQueries) {
              const lookups = normalize(objQuery.lookups);
              consolidationOpportunities.push({
                object: objQuery.object,
                queryCount: objQuery.queryCount,
                queries: lookups.map((l) => {
                  const filters = normalize(l.filters);
                  return {
                    name: l.name,
                    label: l.label,
                    filterLogic: l.filterLogicCondition || "AND",
                    filters: filters.map((f) => ({
                      field: f.field,
                      operator: f.operator,
                      value:
                        f.value?.stringValue ||
                        f.value?.elementReference ||
                        f.value?.numberValue,
                    })),
                  };
                }),
                potentialSavings: objQuery.queryCount - 1,
                recommendation: `Consolidate ${objQuery.queryCount} queries on ${objQuery.object} into 1 query with combined filters`,
              });
            }

            if (consolidationOpportunities.length > 0) {
              const totalPotentialSavings = consolidationOpportunities.reduce(
                (sum, o) => sum + o.potentialSavings,
                0,
              );

              findings.push({
                apiName: flow.apiName,
                label: flow.label,
                triggerObject: flow.triggerObject,
                totalLookups: flow.totalLookups,
                objectsWithDuplicates: consolidationOpportunities.length,
                totalPotentialSavings,
                severity:
                  totalPotentialSavings >= 3
                    ? "high"
                    : totalPotentialSavings >= 2
                      ? "medium"
                      : "low",
                opportunities: consolidationOpportunities,
              });
            }
          }

          // Sort by potential savings
          findings.sort(
            (a, b) => b.totalPotentialSavings - a.totalPotentialSavings,
          );

          return {
            success: true,
            totalFlowsAnalyzed: flows.length,
            flowsWithOpportunities: findings.length,
            totalPotentialQuerySavings: findings.reduce(
              (sum, f) => sum + f.totalPotentialSavings,
              0,
            ),
            findings,
          };
        } catch (error) {
          this.logger.error(
            "Failed to detect SOQL consolidation opportunities:",
            error,
          );
          return { success: false, error: error.message, findings: [] };
        }
      },
    );

    // ============================================
    // Combined Tech Debt Scan - All 4 analyses
    // ============================================
    this.handlers.set(
      "flowOptimizer.fullTechDebtScan",
      async (params, runtimeContext) => {
        const [duplicates, unused, loops, soql] = await Promise.all([
          this.handlers.get("flowOptimizer.duplicateLogic")(
            params,
            runtimeContext,
          ),
          this.handlers.get("flowOptimizer.unusedVariables")(
            params,
            runtimeContext,
          ),
          this.handlers.get("flowOptimizer.loopOptimization")(
            params,
            runtimeContext,
          ),
          this.handlers.get("flowOptimizer.soqlConsolidation")(
            params,
            runtimeContext,
          ),
        ]);

        return {
          success: true,
          summary: {
            duplicateLogicGroups: duplicates.duplicateGroups || 0,
            flowsWithUnusedVars: unused.flowsWithUnused || 0,
            flowsWithLoopIssues: loops.flowsWithIssues || 0,
            flowsWithSoqlOpportunities: soql.flowsWithOpportunities || 0,
            totalIssuesFound:
              (duplicates.duplicateGroups || 0) +
              (unused.flowsWithUnused || 0) +
              (loops.flowsWithIssues || 0) +
              (soql.flowsWithOpportunities || 0),
          },
          duplicateLogic: duplicates,
          unusedVariables: unused,
          loopOptimization: loops,
          soqlConsolidation: soql,
        };
      },
    );

    // ============================================
    // REMEDIATION PLAN GENERATOR (LLM-Powered)
    // Generates detailed fix recommendations for a specific flow
    // ============================================
    this.handlers.set(
      "flowOptimizer.remediateTechDebt",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const flowName = params.flowName || params.fullName;
        const arango = orchestrator?.arango;

        if (!arango) {
          return { success: false, error: "ArangoDB not available" };
        }
        if (!flowName) {
          return { success: false, error: "flowName is required" };
        }

        // Get the flow data
        const collectionName = `org_${orgId}_flows`;
        const query = `
        FOR f IN @@collection
        FILTER f.fullName == @flowName
        LIMIT 1
        RETURN f
      `;

        const cursor = await arango.db.query(query, {
          "@collection": collectionName,
          flowName,
        });
        const results = await cursor.all();

        if (results.length === 0) {
          return { success: false, error: `Flow not found: ${flowName}` };
        }

        const flow = results[0];

        // Normalize arrays (single element stored as object)
        const normalize = (val) =>
          Array.isArray(val) ? val : val != null ? [val] : [];

        const loops = normalize(flow.loops);
        const recordLookups = normalize(flow.recordLookups);
        const recordCreates = normalize(flow.recordCreates);
        const recordUpdates = normalize(flow.recordUpdates);
        const recordDeletes = normalize(flow.recordDeletes);
        const variables = normalize(flow.variables);
        const formulas = normalize(flow.formulas);
        const constants = normalize(flow.constants);
        const decisions = normalize(flow.decisions);
        const actionCalls = normalize(flow.actionCalls);

        // Detect specific issues
        const detectedIssues = [];

        // 1. Loop issues - DML inside loops
        if (loops.length > 0) {
          const dmlCount =
            recordCreates.length + recordUpdates.length + recordDeletes.length;
          if (dmlCount > 0) {
            detectedIssues.push({
              type: "DML_IN_LOOP",
              severity: "HIGH",
              description: `${loops.length} loops with ${dmlCount} DML operations - governor limit risk`,
              details: {
                loopCount: loops.length,
                loops: loops.map((l) => ({
                  name: l.name,
                  label: l.label,
                  hasLimit: !!l.iterationLimit,
                })),
                creates: recordCreates.length,
                updates: recordUpdates.length,
                deletes: recordDeletes.length,
              },
            });
          }

          // Unbounded loops
          const unboundedLoops = loops.filter((l) => !l.iterationLimit);
          if (unboundedLoops.length > 0) {
            detectedIssues.push({
              type: "UNBOUNDED_LOOP",
              severity: "MEDIUM",
              description: `${unboundedLoops.length} loops without iteration limits`,
              details: {
                loops: unboundedLoops.map((l) => l.name),
              },
            });
          }
        }

        // 2. SOQL in loops
        if (loops.length > 0 && recordLookups.length > 0) {
          detectedIssues.push({
            type: "SOQL_IN_LOOP",
            severity: "MEDIUM",
            description: `${recordLookups.length} Get Records with ${loops.length} loops - potential SOQL limit`,
            details: {
              queries: recordLookups.map((l) => ({
                name: l.name,
                object: l.object,
              })),
            },
          });
        }

        // 3. Multiple queries on same object
        const objectQueries = {};
        recordLookups.forEach((l) => {
          const obj = l.object || "Unknown";
          if (!objectQueries[obj]) objectQueries[obj] = [];
          objectQueries[obj].push(l);
        });
        const duplicateObjectQueries = Object.entries(objectQueries).filter(
          ([_, queries]) => queries.length > 1,
        );
        if (duplicateObjectQueries.length > 0) {
          detectedIssues.push({
            type: "DUPLICATE_SOQL",
            severity: "LOW",
            description: `Multiple queries on same object could be consolidated`,
            details: {
              objects: duplicateObjectQueries.map(([obj, queries]) => ({
                object: obj,
                queryCount: queries.length,
                queries: queries.map((q) => q.name),
              })),
            },
          });
        }

        // 4. Unused variables/formulas (quick check via string matching)
        const flowJson = JSON.stringify(flow);
        const unusedItems = [];
        [...variables, ...formulas, ...constants].forEach((item) => {
          if (item.isInput || item.isOutput) return; // Skip I/O vars
          const pattern = new RegExp(`"${item.name}"`, "g");
          const matches = (flowJson.match(pattern) || []).length;
          if (matches <= 1) {
            unusedItems.push({
              name: item.name,
              type: item.dataType || "variable",
            });
          }
        });
        if (unusedItems.length > 0) {
          detectedIssues.push({
            type: "UNUSED_VARIABLES",
            severity: "LOW",
            description: `${unusedItems.length} unused variables/formulas can be removed`,
            details: { items: unusedItems },
          });
        }

        // 5. High complexity
        const complexityScore =
          decisions.length * 3 +
          loops.length * 5 +
          recordLookups.length * 2 +
          recordCreates.length * 2 +
          recordUpdates.length * 2 +
          actionCalls.length * 2;
        if (complexityScore > 30) {
          detectedIssues.push({
            type: "HIGH_COMPLEXITY",
            severity: "MEDIUM",
            description: `Complexity score ${complexityScore} - consider refactoring`,
            details: {
              score: complexityScore,
              breakdown: {
                decisions: decisions.length,
                loops: loops.length,
                queries: recordLookups.length,
                dml: recordCreates.length + recordUpdates.length,
                actions: actionCalls.length,
              },
            },
          });
        }

        // If no issues found
        if (detectedIssues.length === 0) {
          return {
            success: true,
            flowName,
            label: flow.label,
            message: "No significant tech debt issues detected",
            issues: [],
            remediationPlan: null,
          };
        }

        // Generate remediation plan using LLM
        let remediationPlan = null;
        if (orchestrator) {
          try {
            const issuesSummary = detectedIssues
              .map((i) => `- ${i.type} (${i.severity}): ${i.description}`)
              .join("\n");

            const flowStructure = `
Flow: ${flow.fullName}
Label: ${flow.label}
Object: ${flow.triggerObject || "Screen Flow"}
Trigger: ${flow.start?.triggerType || "None"}

Elements:
- Loops: ${loops.length} ${loops.map((l) => l.name).join(", ")}
- Get Records: ${recordLookups.length} ${recordLookups.map((l) => `${l.name}(${l.object})`).join(", ")}
- Create Records: ${recordCreates.length} ${recordCreates.map((c) => c.object).join(", ")}
- Update Records: ${recordUpdates.length}
- Decisions: ${decisions.length}
- Variables: ${variables.length}
- Formulas: ${formulas.length}
`;

            const systemPrompt =
              "You are a Salesforce Flow architecture expert. Respond with valid JSON only - no markdown, no code fences, no explanation text.";
            const prompt = `Analyze these Salesforce Flow tech debt issues and provide a remediation plan.

${flowStructure}

ISSUES:
${issuesSummary}

Respond in JSON format (NO markdown fences):
{
  "summary": "One sentence summary",
  "priority": "HIGH|MEDIUM|LOW",
  "estimatedEffort": "X hours",
  "steps": [
    {"order": 1, "action": "What to do", "details": "How to do it"}
  ],
  "architectureChanges": ["Change 1", "Change 2"],
  "testingNotes": "What to verify",
  "risks": ["Risk 1"]
}

Best practices:
- DML in loops: Collect records in collection variable, single DML after loop
- SOQL in loops: Query before loop, store in collection
- Unused vars: Delete them
- High complexity: Use subflows`;

            // Check LLM cache first
            const crypto = await import("crypto");
            const promptHash = crypto
              .createHash("sha256")
              .update(systemPrompt)
              .update(prompt)
              .digest("hex")
              .substring(0, 16);
            const cacheKey = `llm:response:${orgId}:${promptHash}`;
            const cacheTTL = 86400;
            const cache = runtimeContext?.cache;

            if (cache) {
              try {
                const cached = cache.getJSON
                  ? await cache.getJSON(cacheKey)
                  : await cache.get(cacheKey);
                if (cached !== null && cached !== undefined) {
                  this.logger.info(
                    `flowOptimizer.remediate cache HIT: ${cacheKey}`,
                  );
                  remediationPlan =
                    typeof cached === "string" ? JSON.parse(cached) : cached;
                }
              } catch (e) {
                /* ignore cache errors */
              }
            }

            if (!remediationPlan) {
              // Cache miss - call LLM
              const llmResult = await orchestrator.processRequest({
                action: "llm/invoke",
                orgId,
                userId: "analytics",
                body: {
                  systemPrompt,
                  userPrompt: prompt,
                  temperature: 0.2,
                  maxTokens: 4000,
                },
              });

              // Parse LLM response
              try {
                let responseText =
                  llmResult?.result?.response || llmResult?.result || "";
                // Remove markdown code fences if present
                responseText = responseText
                  .replace(/```json\s*/gi, "")
                  .replace(/```\s*/g, "")
                  .trim();
                const jsonMatch = responseText.match(/\{[\s\S]*\}/);
                if (jsonMatch) {
                  remediationPlan = JSON.parse(jsonMatch[0]);
                } else {
                  remediationPlan = {
                    summary: responseText.substring(0, 200),
                    rawResponse: responseText,
                  };
                }
              } catch (e) {
                remediationPlan = {
                  summary: "LLM response parsing failed",
                  parseError: e.message,
                  rawResponse: String(
                    llmResult?.result?.response || llmResult,
                  ).substring(0, 800),
                };
              }

              // Cache the result
              if (cache && remediationPlan && !remediationPlan.parseError) {
                try {
                  if (cache.setJSON) {
                    await cache.setJSON(cacheKey, remediationPlan, cacheTTL);
                  } else if (cache.set) {
                    await cache.set(
                      cacheKey,
                      JSON.stringify(remediationPlan),
                      cacheTTL,
                    );
                  }
                  this.logger.info(
                    `flowOptimizer.remediate cache SET: ${cacheKey}`,
                  );
                } catch (e) {
                  /* ignore cache errors */
                }
              }
            }
          } catch (e) {
            remediationPlan = { error: e.message };
          }
        } else {
          // Fallback without LLM - basic recommendations
          remediationPlan = {
            summary: `Fix ${detectedIssues.length} tech debt issues in ${flowName}`,
            priority: detectedIssues.some((i) => i.severity === "HIGH")
              ? "HIGH"
              : "MEDIUM",
            steps: detectedIssues.map((issue, idx) => ({
              order: idx + 1,
              action: this.getBasicRemediationAction(issue.type),
              details: issue.description,
            })),
          };
        }

        return {
          success: true,
          flowName,
          label: flow.label,
          triggerObject: flow.triggerObject,
          issues: detectedIssues,
          issueCount: detectedIssues.length,
          highSeverityCount: detectedIssues.filter((i) => i.severity === "HIGH")
            .length,
          remediationPlan,
        };
      },
    );

    this.logger.debug(
      "Advanced Flow Analysis handlers registered (duplicate logic, unused vars, loops, SOQL, remediation)",
    );

    // ============================================
    // Flow Path Analyzer - Graph Building & Path Traversal
    // ============================================

    // Build flow graph from flow document
    this.handlers.set(
      "flowAnalyzer.buildGraph",
      async (params, runtimeContext) => {
        this.logger.info("flowAnalyzer.buildGraph called", {
          params: JSON.stringify(params),
        });
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const flowName = params.flowName;
        const arango = orchestrator?.arango;

        this.logger.info("flowAnalyzer.buildGraph params resolved", {
          orgId,
          flowName,
          hasArango: !!arango,
        });

        if (!arango) {
          this.logger.error("flowAnalyzer.buildGraph: ArangoDB not available");
          return { success: false, error: "ArangoDB not available" };
        }
        if (!flowName) {
          this.logger.error("flowAnalyzer.buildGraph: flowName is required", {
            params,
          });
          return { success: false, error: "flowName is required" };
        }

        try {
          // Import FlowGraphBuilder
          const { FlowGraphBuilder } =
            await import("../../flow-analyzer/FlowGraphBuilder.js");

          // Get flow from ArangoDB
          const db = arango.db || arango;
          const collectionName = `org_${orgId}_flows`;
          const cursor = await db.query(
            `
          FOR f IN ${collectionName}
          FILTER f.fullName == @flowName OR f.label == @flowName
          LIMIT 1
          RETURN f
        `,
            { flowName },
          );

          const flow = await cursor.next();
          if (!flow) {
            return { success: false, error: `Flow '${flowName}' not found` };
          }

          // Build the graph
          const graph = FlowGraphBuilder.build(flow);
          const stats = FlowGraphBuilder.getStats(graph);

          return {
            success: true,
            flowName: graph.flowName,
            label: graph.label,
            triggerObject: graph.triggerObject,
            triggerType: graph.triggerType,
            graph: FlowGraphBuilder.toJSON(graph),
            stats,
            fieldsRead: graph.fieldsRead,
            fieldsWritten: graph.fieldsWritten,
          };
        } catch (error) {
          this.logger.error("Failed to build flow graph:", error);
          return { success: false, error: error.message };
        }
      },
    );

    // Analyze all paths through a flow
    this.handlers.set("flowAnalyzer.paths", async (params, runtimeContext) => {
      this.logger.info("flowAnalyzer.paths called", {
        params: JSON.stringify(params),
      });
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      const orgId = params.orgId || runtimeContext?.orgId || initContext.orgId;
      const flowName = params.flowName;
      const arango = orchestrator?.arango;

      this.logger.info("flowAnalyzer.paths params resolved", {
        orgId,
        flowName,
        hasArango: !!arango,
      });

      if (!arango) {
        this.logger.error("flowAnalyzer.paths: ArangoDB not available");
        return { success: false, error: "ArangoDB not available" };
      }
      if (!flowName) {
        this.logger.error("flowAnalyzer.paths: flowName is required", {
          params,
        });
        return { success: false, error: "flowName is required" };
      }

      try {
        // First build the graph
        const graphResult = await this.handlers.get("flowAnalyzer.buildGraph")(
          { orgId, flowName },
          runtimeContext,
        );

        if (!graphResult.success) {
          return graphResult;
        }

        const { graph, stats } = graphResult;

        // Convert nodes back to Map for traversal
        const nodesMap = new Map(Object.entries(graph.nodes));

        // Find all paths using DFS
        const paths = [];
        const visited = new Set();

        function findPaths(nodeName, currentPath, conditions, visitedInPath) {
          // Prevent infinite loops
          if (visitedInPath.has(nodeName)) {
            paths.push({
              id: `path_${paths.length + 1}`,
              nodes: [...currentPath],
              conditions: [...conditions],
              hasLoop: true,
              loopNode: nodeName,
            });
            return;
          }

          const node = nodesMap.get(nodeName);
          if (!node) {
            // Terminal - reached end
            paths.push({
              id: `path_${paths.length + 1}`,
              nodes: [...currentPath],
              conditions: [...conditions],
              isComplete: true,
            });
            return;
          }

          const newPath = [...currentPath, nodeName];
          const newVisited = new Set(visitedInPath);
          newVisited.add(nodeName);

          // Get outgoing edges
          const outEdges = graph.edges.filter((e) => e.from === nodeName);

          if (outEdges.length === 0) {
            // Terminal node
            paths.push({
              id: `path_${paths.length + 1}`,
              nodes: newPath,
              conditions: [...conditions],
              isComplete: true,
              terminalNode: nodeName,
            });
            return;
          }

          // Explore each outgoing edge
          for (const edge of outEdges) {
            const newConditions = [...conditions];

            if (edge.type === "conditional" && edge.conditions) {
              newConditions.push({
                atNode: nodeName,
                branch: edge.label,
                conditions: edge.conditions,
                mustBe: true,
              });
            } else if (edge.type === "default" && node.type === "decision") {
              // Default branch means all other conditions were false
              newConditions.push({
                atNode: nodeName,
                branch: edge.label || "Default",
                mustBe: "default",
              });
            }

            findPaths(edge.to, newPath, newConditions, newVisited);

            // Limit paths to prevent explosion
            if (paths.length >= 100) {
              return;
            }
          }
        }

        // Start traversal from entry node
        const entryNode = graph.entryNode || "__START__";
        findPaths(entryNode, [], [], new Set());

        // Analyze paths
        const completePaths = paths.filter((p) => p.isComplete);
        const loopPaths = paths.filter((p) => p.hasLoop);

        // Find unreachable nodes
        const reachedNodes = new Set();
        paths.forEach((p) => p.nodes.forEach((n) => reachedNodes.add(n)));
        const unreachableNodes = Array.from(nodesMap.keys()).filter(
          (n) => !reachedNodes.has(n),
        );

        // Calculate complexity
        const cyclomaticComplexity = stats.decisionCount + 1;
        const maxDepth = Math.max(...paths.map((p) => p.nodes.length));

        return {
          success: true,
          flowName: graphResult.flowName,
          label: graphResult.label,
          triggerObject: graphResult.triggerObject,
          analysis: {
            totalPaths: paths.length,
            completePaths: completePaths.length,
            loopPaths: loopPaths.length,
            maxDepth,
            cyclomaticComplexity,
            totalNodes: nodesMap.size,
            totalEdges: graph.edges.length,
            decisionPoints: stats.decisionCount,
            maxBranches: stats.maxBranches,
          },
          paths: paths.slice(0, 20).map((p) => ({
            id: p.id,
            nodes: p.nodes,
            nodeCount: p.nodes.length,
            isComplete: p.isComplete || false,
            hasLoop: p.hasLoop || false,
            conditionCount: p.conditions.length,
            conditions: p.conditions,
          })),
          deadCode: {
            unreachableNodes,
            orphanNodes: stats.orphanNodes,
          },
          hasFaultHandlers: stats.hasFaultHandlers,
          recommendations: this.generatePathRecommendations(
            stats,
            paths,
            unreachableNodes,
          ),
        };
      } catch (error) {
        this.logger.error("Failed to analyze flow paths:", error);
        return { success: false, error: error.message };
      }
    });

    // Simulate flow execution with synthetic or provided test data
    this.handlers.set(
      "flowAnalyzer.simulate",
      async (params, runtimeContext) => {
        this.logger.info("flowAnalyzer.simulate called", {
          params: JSON.stringify(params),
        });
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const flowName = params.flowName;
        const inputRecord = params.inputRecord; // Optional - if not provided, generate synthetic data
        const pathId = params.pathId; // Optional - simulate specific path
        const arango = orchestrator?.arango;

        if (!arango) {
          return { success: false, error: "ArangoDB not available" };
        }
        if (!flowName) {
          return { success: false, error: "flowName is required" };
        }

        try {
          // Import required modules
          const { FlowGraphBuilder } =
            await import("../../flow-analyzer/FlowGraphBuilder.js");
          const { SyntheticDataGenerator } =
            await import("../../flow-analyzer/SyntheticDataGenerator.js");

          // Get flow from ArangoDB
          const db = arango.db || arango;
          const flowCollection = `org_${orgId}_flows`;
          const flowCursor = await db.query(
            `
          FOR f IN ${flowCollection}
          FILTER f.fullName == @flowName OR f.label == @flowName
          LIMIT 1
          RETURN f
        `,
            { flowName },
          );

          const flow = await flowCursor.next();
          if (!flow) {
            return { success: false, error: `Flow '${flowName}' not found` };
          }

          // Build the graph
          const graph = FlowGraphBuilder.build(flow);
          const graphJson = FlowGraphBuilder.toJSON(graph);

          // Get field metadata for the trigger object
          // Fields are stored in per-org collection: org_{orgId}_fields
          const triggerObject = graph.triggerObject;
          let fieldMetadata = new Map();

          this.logger.info("Looking for field metadata", {
            triggerObject,
            orgId,
          });

          try {
            // Query the per-org fields collection which has complete objectName data
            const fieldsCollection = `org_${orgId}_fields`;
            const fieldsCursor = await db.query(
              `
            FOR f IN @@collection
            FILTER f.objectName == @objectName
               OR STARTS_WITH(f.fullName, @objectPrefix)
            RETURN f
          `,
              {
                "@collection": fieldsCollection,
                objectName: triggerObject,
                objectPrefix: `${triggerObject}.`,
              },
            );

            const fields = await fieldsCursor.all();
            this.logger.info("Found fields for trigger object", {
              count: fields.length,
              triggerObject,
            });

            for (const field of fields) {
              // Extract field name from fullName (e.g., "Opportunity.Stage" -> "Stage")
              const fieldName =
                field.name ||
                (field.fullName?.includes(".")
                  ? field.fullName.split(".").pop()
                  : field.fullName) ||
                field.apiName;
              if (fieldName) {
                fieldMetadata.set(fieldName, field);
              }
            }

            if (fields.length === 0) {
              // Check what objects have fields in the per-org collection
              this.logger.warn(
                "No fields found for object. Checking total fields for org...",
              );
              try {
                const countCursor = await db.query(
                  `
                FOR f IN @@collection
                COLLECT objectName = f.objectName WITH COUNT INTO cnt
                SORT cnt DESC
                LIMIT 10
                RETURN { objectName, cnt }
              `,
                  { "@collection": fieldsCollection },
                );
                const objectCounts = await countCursor.all();
                this.logger.info("Fields by object in " + fieldsCollection, {
                  objectCounts,
                });
              } catch (ce) {
                this.logger.error(
                  "Error checking fields collection:",
                  ce.message,
                );
              }
            }
          } catch (e) {
            this.logger.warn("Could not load field metadata:", e.message);
          }

          this.logger.info("Field metadata loaded", {
            fieldCount: fieldMetadata.size,
          });

          // First run path analysis to get all paths
          const pathsResult = await this.handlers.get("flowAnalyzer.paths")(
            { orgId, flowName },
            runtimeContext,
          );

          if (!pathsResult.success) {
            return pathsResult;
          }

          const paths = pathsResult.paths || [];

          // Select path to simulate
          let targetPath = paths[0];
          if (pathId) {
            targetPath = paths.find((p) => p.id === pathId) || paths[0];
          }

          // Generate or use provided input record
          let testRecord = inputRecord;
          let testCase = null;

          if (!testRecord && targetPath) {
            testCase = SyntheticDataGenerator.generateTestCase(
              targetPath,
              fieldMetadata,
              triggerObject,
            );
            testRecord = testCase.inputRecord;
          }

          // Simulate execution
          const simulation = SyntheticDataGenerator.simulateExecution(
            graphJson,
            testRecord || {},
            fieldMetadata,
          );

          // Generate test cases for all paths
          const allTestCases = SyntheticDataGenerator.generateAllTestCases(
            paths,
            fieldMetadata,
            triggerObject,
          );

          return {
            success: true,
            flowName: graph.flowName,
            label: graph.label,
            triggerObject,
            triggerType: graph.triggerType,
            inputRecord: testRecord,
            simulation: {
              path: simulation.path,
              pathLength: simulation.pathLength,
              steps: simulation.steps, // Detailed step-by-step data for debugger
              decisions: simulation.decisions,
              recordsQueried: simulation.recordsQueried,
              recordsCreated: simulation.recordsCreated,
              recordsUpdated: simulation.recordsUpdated,
              recordsDeleted: simulation.recordsDeleted,
              actionsExecuted: simulation.actionsExecuted,
              fieldsRead: simulation.fieldsRead,
              fieldsWritten: simulation.fieldsWritten,
            },
            targetPath: targetPath
              ? {
                  id: targetPath.id,
                  nodes: targetPath.nodes,
                  isComplete: targetPath.isComplete,
                }
              : null,
            testCase: testCase
              ? {
                  id: testCase.id,
                  description: testCase.description,
                  conditionExplanations: testCase.conditionExplanations,
                }
              : null,
            coverage: {
              totalPaths: paths.length,
              simulatedPath: targetPath?.id || "path_1",
              testCasesGenerated: allTestCases.length,
            },
            allTestCases: allTestCases.slice(0, 10).map((tc) => ({
              id: tc.id,
              pathId: tc.pathId,
              description: tc.description,
              inputRecord: tc.inputRecord,
            })),
          };
        } catch (error) {
          this.logger.error("Failed to simulate flow:", error);
          return { success: false, error: error.message };
        }
      },
    );

    // Field Impact Analysis - find all flows that read/write a specific field
    this.handlers.set(
      "flowAnalyzer.fieldImpact",
      async (params, runtimeContext) => {
        this.logger.info("flowAnalyzer.fieldImpact called", {
          params: JSON.stringify(params),
        });
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const fieldName = params.fieldName;
        const arango = orchestrator?.arango;

        if (!arango) {
          return { success: false, error: "ArangoDB not available" };
        }
        if (!fieldName) {
          return { success: false, error: "fieldName is required" };
        }

        try {
          const db = arango.db || arango;
          const flowCollection = `org_${orgId}_flows`;

          // Search for flows that reference this field in readsFields or writesFields
          // Field format could be "Status", "Lead.Status", or "$Record.Status"
          const query = `
          FOR f IN @@collection
          FILTER f.processType == 'AutoLaunchedFlow'
          FILTER f.start.triggerType IN ['RecordBeforeSave', 'RecordAfterSave']
          LET reads = f.readsFields || []
          LET writes = f.writesFields || []
          LET fieldLower = LOWER(@fieldName)
          LET matchesRead = LENGTH(FOR r IN reads FILTER CONTAINS(LOWER(r), fieldLower) RETURN 1) > 0
          LET matchesWrite = LENGTH(FOR w IN writes FILTER CONTAINS(LOWER(w), fieldLower) RETURN 1) > 0
          FILTER matchesRead OR matchesWrite
          RETURN {
            fullName: f.fullName,
            label: f.label,
            triggerObject: f.triggerObject,
            triggerType: f.start.triggerType,
            readsField: matchesRead,
            writesField: matchesWrite,
            usage: matchesRead AND matchesWrite ? 'read/write' : (matchesWrite ? 'write' : 'read'),
            matchedReads: (FOR r IN reads FILTER CONTAINS(LOWER(r), fieldLower) RETURN r),
            matchedWrites: (FOR w IN writes FILTER CONTAINS(LOWER(w), fieldLower) RETURN w)
          }
        `;

          const cursor = await db.query(query, {
            "@collection": flowCollection,
            fieldName: fieldName,
          });
          const flows = await cursor.all();

          // Group by usage type
          const readers = flows.filter((f) => f.usage === "read");
          const writers = flows.filter((f) => f.usage === "write");
          const both = flows.filter((f) => f.usage === "read/write");

          return {
            success: true,
            fieldName,
            totalFlows: flows.length,
            summary: {
              readOnly: readers.length,
              writeOnly: writers.length,
              readWrite: both.length,
            },
            flows,
            byObject: this.groupByObject(flows),
            recommendations: this.generateFieldImpactRecommendations(
              fieldName,
              flows,
            ),
          };
        } catch (error) {
          this.logger.error("Failed to analyze field impact:", error);
          return { success: false, error: error.message };
        }
      },
    );

    // Trigger Order - show execution order for flows on same object
    this.handlers.set(
      "flowAnalyzer.triggerOrder",
      async (params, runtimeContext) => {
        this.logger.info("flowAnalyzer.triggerOrder called", {
          params: JSON.stringify(params),
        });
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const objectName = params.objectName;
        const arango = orchestrator?.arango;

        if (!arango) {
          return { success: false, error: "ArangoDB not available" };
        }
        if (!objectName) {
          return { success: false, error: "objectName is required" };
        }

        try {
          const db = arango.db || arango;
          const flowCollection = `org_${orgId}_flows`;

          // Get all flows for this object, ordered by trigger type
          const query = `
          FOR f IN @@collection
          FILTER f.processType == 'AutoLaunchedFlow'
          FILTER f.start.triggerType IN ['RecordBeforeSave', 'RecordAfterSave']
          FILTER LOWER(f.triggerObject) == LOWER(@objectName)
          LET order = f.start.triggerType == 'RecordBeforeSave' ? 1 : 2
          SORT order, f.fullName
          RETURN {
            fullName: f.fullName,
            label: f.label,
            triggerType: f.start.triggerType,
            triggerCondition: f.start.triggerCondition,
            description: f.description,
            readsFields: f.readsFields || [],
            writesFields: f.writesFields || [],
            hasCondition: f.start.triggerCondition != null
          }
        `;

          const cursor = await db.query(query, {
            "@collection": flowCollection,
            objectName: objectName,
          });
          const flows = await cursor.all();

          const beforeSave = flows.filter(
            (f) => f.triggerType === "RecordBeforeSave",
          );
          const afterSave = flows.filter(
            (f) => f.triggerType === "RecordAfterSave",
          );

          // Build execution order with explanations
          const executionOrder = [];
          let orderNum = 1;

          beforeSave.forEach((f) => {
            executionOrder.push({
              order: orderNum++,
              phase: "Before-Save",
              fullName: f.fullName,
              label: f.label,
              description: f.description,
              hasCondition: f.hasCondition,
              writesFields: f.writesFields,
              note: "Runs before record is saved. Can modify field values.",
            });
          });

          afterSave.forEach((f) => {
            executionOrder.push({
              order: orderNum++,
              phase: "After-Save",
              fullName: f.fullName,
              label: f.label,
              description: f.description,
              hasCondition: f.hasCondition,
              writesFields: f.writesFields,
              note: "Runs after record is committed. Cannot modify triggering record directly.",
            });
          });

          return {
            success: true,
            objectName,
            totalFlows: flows.length,
            summary: {
              beforeSave: beforeSave.length,
              afterSave: afterSave.length,
            },
            executionOrder,
            potentialIssues: this.detectTriggerOrderIssues(
              beforeSave,
              afterSave,
            ),
            recommendations: this.generateTriggerOrderRecommendations(
              objectName,
              beforeSave,
              afterSave,
            ),
          };
        } catch (error) {
          this.logger.error("Failed to analyze trigger order:", error);
          return { success: false, error: error.message };
        }
      },
    );

    // Flow Compare - side-by-side comparison of two flows
    this.handlers.set(
      "flowAnalyzer.compare",
      async (params, runtimeContext) => {
        this.logger.info("flowAnalyzer.compare called", {
          params: JSON.stringify(params),
        });
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const flow1Name = params.flow1;
        const flow2Name = params.flow2;
        const arango = orchestrator?.arango;

        if (!arango) {
          return { success: false, error: "ArangoDB not available" };
        }
        if (!flow1Name || !flow2Name) {
          return {
            success: false,
            error: "Both flow1 and flow2 names are required",
          };
        }

        try {
          const db = arango.db || arango;
          const flowCollection = `org_${orgId}_flows`;

          // Fetch both flows
          const query = `
          FOR f IN @@collection
          FILTER LOWER(f.fullName) IN [@flow1, @flow2]
          RETURN f
        `;

          const cursor = await db.query(query, {
            "@collection": flowCollection,
            flow1: flow1Name.toLowerCase(),
            flow2: flow2Name.toLowerCase(),
          });
          const flows = await cursor.all();

          if (flows.length < 2) {
            const found = flows.map((f) => f.fullName);
            const missing = [flow1Name, flow2Name].filter(
              (n) => !found.some((f) => f.toLowerCase() === n.toLowerCase()),
            );
            return {
              success: false,
              error: `Flow(s) not found: ${missing.join(", ")}`,
            };
          }

          const flowA = flows.find(
            (f) => f.fullName.toLowerCase() === flow1Name.toLowerCase(),
          );
          const flowB = flows.find(
            (f) => f.fullName.toLowerCase() === flow2Name.toLowerCase(),
          );

          // Compare various aspects
          const comparison = {
            flow1: { name: flowA.fullName, label: flowA.label },
            flow2: { name: flowB.fullName, label: flowB.label },
            sameObject: flowA.triggerObject === flowB.triggerObject,
            triggerObject: {
              flow1: flowA.triggerObject,
              flow2: flowB.triggerObject,
            },
            triggerType: {
              flow1: flowA.start?.triggerType,
              flow2: flowB.start?.triggerType,
              same: flowA.start?.triggerType === flowB.start?.triggerType,
            },
            elements: this.compareFlowElements(flowA, flowB),
            fields: this.compareFlowFields(flowA, flowB),
            conditions: this.compareFlowConditions(flowA, flowB),
            similarity: 0,
          };

          // Calculate similarity score
          comparison.similarity = this.calculateFlowSimilarity(comparison);

          return {
            success: true,
            comparison,
            canCoalesce:
              comparison.sameObject &&
              comparison.triggerType.same &&
              comparison.similarity > 0.3,
            recommendations: this.generateCompareRecommendations(comparison),
          };
        } catch (error) {
          this.logger.error("Failed to compare flows:", error);
          return { success: false, error: error.message };
        }
      },
    );

    // Health Scan - bulk tech debt check on all flows
    this.handlers.set(
      "flowAnalyzer.healthScan",
      async (params, runtimeContext) => {
        this.logger.info("flowAnalyzer.healthScan called", {
          params: JSON.stringify(params),
        });
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const arango = orchestrator?.arango;

        if (!arango) {
          return { success: false, error: "ArangoDB not available" };
        }

        try {
          const db = arango.db || arango;
          const flowCollection = `org_${orgId}_flows`;

          // Get all record-triggered flows
          const query = `
          FOR f IN @@collection
          FILTER f.processType == 'AutoLaunchedFlow'
          FILTER f.start.triggerType IN ['RecordBeforeSave', 'RecordAfterSave']
          RETURN {
            fullName: f.fullName,
            label: f.label,
            triggerObject: f.triggerObject,
            triggerType: f.start.triggerType,
            activeVersion: f.activeVersionNumber,
            elements: f.elements || [],
            readsFields: f.readsFields || [],
            writesFields: f.writesFields || [],
            hasCondition: f.start.triggerCondition != null
          }
        `;

          const cursor = await db.query(query, {
            "@collection": flowCollection,
          });
          const flows = await cursor.all();

          // Run health checks on each flow
          const issues = [];
          const healthScores = [];

          for (const flow of flows) {
            const flowIssues = this.analyzeFlowHealth(flow);
            const score = Math.max(0, 100 - flowIssues.length * 15);

            healthScores.push({
              fullName: flow.fullName,
              label: flow.label,
              triggerObject: flow.triggerObject,
              score,
              issueCount: flowIssues.length,
              issues: flowIssues,
            });

            flowIssues.forEach((issue) => {
              issues.push({
                flow: flow.fullName,
                severity: issue.severity,
                category: issue.category,
                message: issue.message,
              });
            });
          }

          // Sort by score (worst first)
          healthScores.sort((a, b) => a.score - b.score);

          // Group issues by severity
          const bySeverity = {
            critical: issues.filter((i) => i.severity === "critical"),
            high: issues.filter((i) => i.severity === "high"),
            medium: issues.filter((i) => i.severity === "medium"),
            low: issues.filter((i) => i.severity === "low"),
          };

          const avgScore =
            healthScores.length > 0
              ? Math.round(
                  healthScores.reduce((sum, h) => sum + h.score, 0) /
                    healthScores.length,
                )
              : 100;

          return {
            success: true,
            totalFlows: flows.length,
            summary: {
              averageHealth: avgScore,
              totalIssues: issues.length,
              critical: bySeverity.critical.length,
              high: bySeverity.high.length,
              medium: bySeverity.medium.length,
              low: bySeverity.low.length,
            },
            worstFlows: healthScores.slice(0, 10),
            issuesByPriority: [
              ...bySeverity.critical,
              ...bySeverity.high,
              ...bySeverity.medium,
              ...bySeverity.low,
            ].slice(0, 20),
            recommendations: this.generateHealthScanRecommendations(
              bySeverity,
              healthScores,
            ),
          };
        } catch (error) {
          this.logger.error("Failed to run health scan:", error);
          return { success: false, error: error.message };
        }
      },
    );

    // Dependency Map - show what a flow affects
    this.handlers.set(
      "flowAnalyzer.dependencyMap",
      async (params, runtimeContext) => {
        this.logger.info("flowAnalyzer.dependencyMap called", {
          params: JSON.stringify(params),
        });
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const orgId =
          params.orgId || runtimeContext?.orgId || initContext.orgId;
        const flowName = params.flowName;
        const arango = orchestrator?.arango;

        if (!arango) {
          return { success: false, error: "ArangoDB not available" };
        }
        if (!flowName) {
          return { success: false, error: "flowName is required" };
        }

        try {
          const db = arango.db || arango;
          const flowCollection = `org_${orgId}_flows`;

          // Fetch the flow
          const query = `
          FOR f IN @@collection
          FILTER LOWER(f.fullName) == LOWER(@flowName)
          RETURN f
        `;

          const cursor = await db.query(query, {
            "@collection": flowCollection,
            flowName: flowName,
          });
          const flows = await cursor.all();

          if (flows.length === 0) {
            return { success: false, error: `Flow not found: ${flowName}` };
          }

          const flow = flows[0];
          const elements = flow.elements || [];

          // Analyze dependencies
          const dependencies = {
            triggerObject: flow.triggerObject,
            objectsRead: new Set(),
            objectsWritten: new Set(),
            fieldsRead: new Set(flow.readsFields || []),
            fieldsWritten: new Set(flow.writesFields || []),
            subflows: [],
            apexActions: [],
            emailAlerts: [],
            externalServices: [],
          };

          // Analyze each element
          for (const element of elements) {
            const type = element.type || element.elementType;

            switch (type) {
              case "recordLookups":
              case "RecordQuery":
                if (element.object)
                  dependencies.objectsRead.add(element.object);
                break;
              case "recordCreates":
              case "RecordCreate":
                if (element.object)
                  dependencies.objectsWritten.add(element.object);
                break;
              case "recordUpdates":
              case "RecordUpdate":
                const updateObj = element.object || element.inputReference;
                if (updateObj && updateObj !== "$Record")
                  dependencies.objectsWritten.add(updateObj);
                if (!updateObj || updateObj === "$Record")
                  dependencies.objectsWritten.add(flow.triggerObject);
                break;
              case "recordDeletes":
              case "RecordDelete":
                if (element.object)
                  dependencies.objectsWritten.add(element.object);
                break;
              case "subflows":
              case "SubFlow":
                dependencies.subflows.push(element.flowName || element.name);
                break;
              case "actionCalls":
              case "InvocableAction":
                if (element.actionType === "apex") {
                  dependencies.apexActions.push(
                    element.actionName || element.name,
                  );
                } else if (element.actionType === "emailAlert") {
                  dependencies.emailAlerts.push(
                    element.actionName || element.name,
                  );
                } else if (element.actionType === "externalService") {
                  dependencies.externalServices.push(
                    element.actionName || element.name,
                  );
                }
                break;
            }
          }

          // Build graph data for visualization
          const nodes = [];
          const edges = [];

          // Center node is the flow
          nodes.push({
            id: "flow",
            label: flow.fullName,
            type: "flow",
            center: true,
          });

          // Trigger object
          nodes.push({
            id: `obj_${flow.triggerObject}`,
            label: flow.triggerObject,
            type: "trigger",
          });
          edges.push({
            from: `obj_${flow.triggerObject}`,
            to: "flow",
            label: "triggers",
          });

          // Objects read
          for (const obj of dependencies.objectsRead) {
            const nodeId = `read_${obj}`;
            nodes.push({ id: nodeId, label: obj, type: "object-read" });
            edges.push({ from: "flow", to: nodeId, label: "reads" });
          }

          // Objects written
          for (const obj of dependencies.objectsWritten) {
            const nodeId = `write_${obj}`;
            if (!nodes.find((n) => n.id === nodeId)) {
              nodes.push({ id: nodeId, label: obj, type: "object-write" });
            }
            edges.push({ from: "flow", to: nodeId, label: "writes" });
          }

          // Subflows
          for (const sf of dependencies.subflows) {
            const nodeId = `subflow_${sf}`;
            nodes.push({ id: nodeId, label: sf, type: "subflow" });
            edges.push({ from: "flow", to: nodeId, label: "calls" });
          }

          // Apex actions
          for (const apex of dependencies.apexActions) {
            const nodeId = `apex_${apex}`;
            nodes.push({ id: nodeId, label: apex, type: "apex" });
            edges.push({ from: "flow", to: nodeId, label: "invokes" });
          }

          return {
            success: true,
            flowName: flow.fullName,
            label: flow.label,
            triggerObject: flow.triggerObject,
            triggerType: flow.start?.triggerType,
            dependencies: {
              objectsRead: Array.from(dependencies.objectsRead),
              objectsWritten: Array.from(dependencies.objectsWritten),
              fieldsRead: Array.from(dependencies.fieldsRead),
              fieldsWritten: Array.from(dependencies.fieldsWritten),
              subflows: dependencies.subflows,
              apexActions: dependencies.apexActions,
              emailAlerts: dependencies.emailAlerts,
              externalServices: dependencies.externalServices,
            },
            graph: { nodes, edges },
            impactSummary: this.generateDependencyImpactSummary(
              flow,
              dependencies,
            ),
          };
        } catch (error) {
          this.logger.error("Failed to build dependency map:", error);
          return { success: false, error: error.message };
        }
      },
    );

    this.logger.debug(
      "Flow Path Analyzer handlers registered (buildGraph, paths, simulate, fieldImpact, triggerOrder, compare, healthScan, dependencyMap)",
    );
  }

  /**
   * Generate recommendations based on path analysis
   */
  generatePathRecommendations(stats, paths, unreachableNodes) {
    const recs = [];

    if (unreachableNodes.length > 0) {
      recs.push(
        `Dead code detected: ${unreachableNodes.length} unreachable elements (${unreachableNodes.slice(0, 3).join(", ")}${unreachableNodes.length > 3 ? "..." : ""})`,
      );
    }

    if (!stats.hasFaultHandlers) {
      recs.push(
        "No fault handlers found - add error handling for DML and callout operations",
      );
    }

    if (stats.maxBranches > 50) {
      recs.push(
        `High complexity: ${stats.maxBranches} possible branch combinations - consider simplifying decision logic`,
      );
    }

    if (paths.filter((p) => p.hasLoop).length > 0) {
      recs.push(
        "Flow contains loops - ensure collection sizes are bounded to prevent governor limits",
      );
    }

    if (stats.decisionCount > 5) {
      recs.push(
        `${stats.decisionCount} decision points - consider using a single decision with multiple outcomes instead of chained decisions`,
      );
    }

    return recs;
  }

  /**
   * Group flows by their trigger object
   */
  groupByObject(flows) {
    const grouped = {};
    for (const flow of flows) {
      const obj = flow.triggerObject || "Unknown";
      if (!grouped[obj]) {
        grouped[obj] = [];
      }
      grouped[obj].push(flow);
    }
    return Object.entries(grouped).map(([object, flows]) => ({
      object,
      count: flows.length,
      flows: flows.map((f) => f.fullName),
    }));
  }

  /**
   * Generate recommendations for field impact analysis
   */
  generateFieldImpactRecommendations(fieldName, flows) {
    const recs = [];
    const writers = flows.filter((f) => f.writesField);
    const readers = flows.filter((f) => f.readsField && !f.writesField);

    if (writers.length > 1) {
      recs.push(
        `⚠️ ${writers.length} flows write to this field - potential for conflicting updates`,
      );
    }

    if (writers.length > 0 && readers.length > 0) {
      recs.push(
        `Field is both read (${readers.length} flows) and written (${writers.length} flows) - verify execution order`,
      );
    }

    if (flows.length === 0) {
      recs.push("No flows reference this field - safe to modify");
    } else if (flows.length > 5) {
      recs.push(
        `High impact: ${flows.length} flows use this field - test thoroughly before changes`,
      );
    }

    return recs;
  }

  /**
   * Detect potential issues with trigger order
   */
  detectTriggerOrderIssues(beforeSave, afterSave) {
    const issues = [];

    // Check for field conflicts between before-save flows
    const beforeWriteFields = new Set();
    for (const flow of beforeSave) {
      for (const field of flow.writesFields || []) {
        if (beforeWriteFields.has(field)) {
          issues.push({
            type: "field_conflict",
            severity: "warning",
            message: `Multiple before-save flows write to ${field} - order determines final value`,
            field,
          });
        }
        beforeWriteFields.add(field);
      }
    }

    // Check if after-save flows might trigger recursion
    for (const flow of afterSave) {
      if ((flow.writesFields || []).length > 0 && !flow.hasCondition) {
        issues.push({
          type: "potential_recursion",
          severity: "info",
          message: `${flow.fullName} updates records without entry conditions - may trigger other flows`,
          flow: flow.fullName,
        });
      }
    }

    // Check for high flow count
    if (beforeSave.length + afterSave.length > 10) {
      issues.push({
        type: "high_flow_count",
        severity: "warning",
        message: `${beforeSave.length + afterSave.length} flows on this object - consider consolidation`,
      });
    }

    return issues;
  }

  /**
   * Generate recommendations for trigger order
   */
  generateTriggerOrderRecommendations(objectName, beforeSave, afterSave) {
    const recs = [];

    if (beforeSave.length > 3) {
      recs.push(
        `Consider coalescing ${beforeSave.length} before-save flows to reduce DML operations`,
      );
    }

    if (afterSave.length > 3) {
      recs.push(
        `Consider coalescing ${afterSave.length} after-save flows to reduce DML operations`,
      );
    }

    const noCondition = [...beforeSave, ...afterSave].filter(
      (f) => !f.hasCondition,
    );
    if (noCondition.length > 0) {
      recs.push(
        `${noCondition.length} flows have no entry conditions - add conditions to improve performance`,
      );
    }

    if (beforeSave.length > 0 && afterSave.length > 0) {
      recs.push(
        "Review if any after-save logic can be moved to before-save to reduce separate DML",
      );
    }

    return recs;
  }

  /**
   * Compare elements between two flows
   */
  compareFlowElements(flowA, flowB) {
    const elementsA = flowA.elements || [];
    const elementsB = flowB.elements || [];

    const typesA = elementsA.map((e) => e.type || e.elementType);
    const typesB = elementsB.map((e) => e.type || e.elementType);

    const typeCountA = {};
    const typeCountB = {};

    typesA.forEach((t) => {
      typeCountA[t] = (typeCountA[t] || 0) + 1;
    });
    typesB.forEach((t) => {
      typeCountB[t] = (typeCountB[t] || 0) + 1;
    });

    const allTypes = new Set([
      ...Object.keys(typeCountA),
      ...Object.keys(typeCountB),
    ]);
    const differences = [];

    for (const type of allTypes) {
      const countA = typeCountA[type] || 0;
      const countB = typeCountB[type] || 0;
      if (countA !== countB) {
        differences.push({
          type,
          flow1Count: countA,
          flow2Count: countB,
          diff: countB - countA,
        });
      }
    }

    return {
      flow1Total: elementsA.length,
      flow2Total: elementsB.length,
      typesInCommon: [...allTypes].filter((t) => typeCountA[t] && typeCountB[t])
        .length,
      differences,
    };
  }

  /**
   * Compare fields between two flows
   */
  compareFlowFields(flowA, flowB) {
    const readsA = new Set(flowA.readsFields || []);
    const readsB = new Set(flowB.readsFields || []);
    const writesA = new Set(flowA.writesFields || []);
    const writesB = new Set(flowB.writesFields || []);

    const commonReads = [...readsA].filter((f) => readsB.has(f));
    const commonWrites = [...writesA].filter((f) => writesB.has(f));
    const onlyInFlow1Reads = [...readsA].filter((f) => !readsB.has(f));
    const onlyInFlow2Reads = [...readsB].filter((f) => !readsA.has(f));
    const onlyInFlow1Writes = [...writesA].filter((f) => !writesB.has(f));
    const onlyInFlow2Writes = [...writesB].filter((f) => !writesA.has(f));

    return {
      commonReads,
      commonWrites,
      onlyInFlow1: { reads: onlyInFlow1Reads, writes: onlyInFlow1Writes },
      onlyInFlow2: { reads: onlyInFlow2Reads, writes: onlyInFlow2Writes },
      overlapScore:
        (commonReads.length + commonWrites.length) /
        Math.max(1, readsA.size + writesA.size + readsB.size + writesB.size),
    };
  }

  /**
   * Compare conditions between two flows
   */
  compareFlowConditions(flowA, flowB) {
    const condA = flowA.start?.triggerCondition;
    const condB = flowB.start?.triggerCondition;

    return {
      flow1HasCondition: !!condA,
      flow2HasCondition: !!condB,
      bothHaveConditions: !!condA && !!condB,
      conditionsSimilar:
        condA && condB && JSON.stringify(condA) === JSON.stringify(condB),
    };
  }

  /**
   * Calculate overall similarity between two flows
   */
  calculateFlowSimilarity(comparison) {
    let score = 0;

    // Same trigger object +30
    if (comparison.sameObject) score += 0.3;

    // Same trigger type +20
    if (comparison.triggerType.same) score += 0.2;

    // Field overlap +25
    score += (comparison.fields.overlapScore || 0) * 0.25;

    // Element type similarity +25
    const elemDiff = comparison.elements.differences.length;
    const elemSimilarity = Math.max(0, 1 - elemDiff * 0.1);
    score += elemSimilarity * 0.25;

    return Math.round(score * 100) / 100;
  }

  /**
   * Generate recommendations for flow comparison
   */
  generateCompareRecommendations(comparison) {
    const recs = [];

    if (comparison.similarity >= 0.7) {
      recs.push(
        "High similarity - these flows are good candidates for coalescing",
      );
    } else if (comparison.similarity >= 0.4) {
      recs.push("Moderate similarity - review for potential consolidation");
    } else {
      recs.push("Low similarity - flows serve different purposes");
    }

    if (comparison.sameObject && comparison.triggerType.same) {
      recs.push("Same object and trigger type - coalescing is feasible");
    }

    if (comparison.fields.commonWrites.length > 0) {
      recs.push(
        `Both flows write to: ${comparison.fields.commonWrites.slice(0, 3).join(", ")} - check for conflicts`,
      );
    }

    if (
      !comparison.conditions.flow1HasCondition ||
      !comparison.conditions.flow2HasCondition
    ) {
      recs.push(
        "Add entry conditions to flows without them for better performance",
      );
    }

    return recs;
  }

  /**
   * Analyze health of a single flow
   */
  analyzeFlowHealth(flow) {
    const issues = [];
    const elements = flow.elements || [];

    // Check for DML in loops
    let inLoop = false;
    for (const elem of elements) {
      const type = elem.type || elem.elementType;
      if (type === "loops" || type === "Loop") {
        inLoop = true;
      }
      if (
        inLoop &&
        [
          "recordCreates",
          "recordUpdates",
          "recordDeletes",
          "RecordCreate",
          "RecordUpdate",
          "RecordDelete",
        ].includes(type)
      ) {
        issues.push({
          severity: "critical",
          category: "DML_IN_LOOP",
          message: `DML operation inside loop in ${flow.fullName}`,
        });
      }
    }

    // Check for no entry condition
    if (!flow.hasCondition) {
      issues.push({
        severity: "medium",
        category: "NO_CONDITION",
        message: `No entry condition on ${flow.fullName} - runs on every record`,
      });
    }

    // Check element count (complexity)
    if (elements.length > 50) {
      issues.push({
        severity: "high",
        category: "HIGH_COMPLEXITY",
        message: `${flow.fullName} has ${elements.length} elements - consider breaking into subflows`,
      });
    } else if (elements.length > 30) {
      issues.push({
        severity: "medium",
        category: "MODERATE_COMPLEXITY",
        message: `${flow.fullName} has ${elements.length} elements - review for optimization`,
      });
    }

    // Check for hardcoded IDs (RecordTypeId pattern)
    for (const elem of elements) {
      const elemStr = JSON.stringify(elem);
      if (/012[A-Za-z0-9]{15}/.test(elemStr)) {
        issues.push({
          severity: "high",
          category: "HARDCODED_ID",
          message: `Hardcoded RecordTypeId found in ${flow.fullName} - breaks deployments`,
        });
        break;
      }
    }

    return issues;
  }

  /**
   * Generate recommendations for health scan
   */
  generateHealthScanRecommendations(bySeverity, healthScores) {
    const recs = [];

    if (bySeverity.critical.length > 0) {
      recs.push(
        `Fix ${bySeverity.critical.length} critical issues first (DML in loops, etc.)`,
      );
    }

    if (bySeverity.high.length > 0) {
      recs.push(
        `Address ${bySeverity.high.length} high priority issues (hardcoded IDs, complexity)`,
      );
    }

    const lowHealthFlows = healthScores.filter((h) => h.score < 50);
    if (lowHealthFlows.length > 0) {
      recs.push(
        `${lowHealthFlows.length} flows need significant attention (health < 50%)`,
      );
    }

    const avgHealth =
      healthScores.length > 0
        ? Math.round(
            healthScores.reduce((sum, h) => sum + h.score, 0) /
              healthScores.length,
          )
        : 100;

    if (avgHealth >= 80) {
      recs.push(
        "Overall flow health is good - focus on incremental improvements",
      );
    } else if (avgHealth >= 60) {
      recs.push("Moderate flow health - prioritize worst-performing flows");
    } else {
      recs.push("Flow health needs attention - create a remediation plan");
    }

    return recs;
  }

  /**
   * Generate impact summary for dependency map
   */
  generateDependencyImpactSummary(flow, dependencies) {
    const summary = [];

    const readCount = dependencies.objectsRead.size;
    const writeCount = dependencies.objectsWritten.size;

    if (writeCount > 0) {
      summary.push(
        `Writes to ${writeCount} object${writeCount > 1 ? "s" : ""}: ${Array.from(dependencies.objectsWritten).join(", ")}`,
      );
    }

    if (readCount > 0) {
      summary.push(
        `Reads from ${readCount} object${readCount > 1 ? "s" : ""}: ${Array.from(dependencies.objectsRead).join(", ")}`,
      );
    }

    if (dependencies.subflows.length > 0) {
      summary.push(`Calls ${dependencies.subflows.length} subflow(s)`);
    }

    if (dependencies.apexActions.length > 0) {
      summary.push(`Invokes ${dependencies.apexActions.length} Apex action(s)`);
    }

    if (dependencies.fieldsWritten.size > 5) {
      summary.push(
        `High field impact: modifies ${dependencies.fieldsWritten.size} fields`,
      );
    }

    return summary;
  }

  /**
   * Get basic remediation action for a tech debt issue type (fallback when LLM unavailable)
   */
  getBasicRemediationAction(issueType) {
    const actions = {
      DML_IN_LOOP:
        "Create collection variable, add records in loop, perform single DML after loop",
      UNBOUNDED_LOOP: "Add iterationLimit to prevent runaway loops",
      SOQL_IN_LOOP:
        "Move Get Records before loop, filter collection in loop instead",
      DUPLICATE_SOQL: "Combine multiple queries into one with OR conditions",
      UNUSED_VARIABLES: "Delete unused variables/formulas from flow",
      HIGH_COMPLEXITY: "Break into subflows or use invocable Apex actions",
    };
    return actions[issueType] || "Review and optimize";
  }

  /**
   * Get recommended action for an optimization candidate based on its issues
   */
  getRecommendedAction(candidate) {
    const issueTypes = candidate.issueTypes || [];

    // Priority order: RecordTypeId > Loop Issues > SOQL > Duplicate > High Complexity > Unused > Undocumented > Coalesce
    if (issueTypes.includes("RecordTypeId")) {
      return "Fix RecordTypeId - Critical deployment risk";
    }
    if (issueTypes.includes("Loop Issues")) {
      return "Fix Loop - DML in loop causes governor limit issues";
    }
    if (issueTypes.includes("SOQL Consolidation")) {
      return "Consolidate queries - Multiple queries on same object";
    }
    if (issueTypes.includes("Duplicate Logic")) {
      return "Consolidate - Identical logic exists in other flows";
    }
    if (issueTypes.includes("High Complexity")) {
      return "Refactor - High complexity, consider breaking into smaller flows";
    }
    if (issueTypes.includes("Unused Variables")) {
      return "Cleanup - Remove unused variables/formulas";
    }
    if (issueTypes.includes("Undocumented")) {
      return "Document - Generate description for maintainability";
    }
    if (issueTypes.includes("Coalesce")) {
      return "Consider coalescing with other flows on same object";
    }
    return "Review for optimization";
  }

  computeMetrics(items, metrics) {
    const result = {};
    for (const [name, operation] of Object.entries(metrics)) {
      const [op, field] = operation.includes(":")
        ? operation.split(":")
        : [operation, null];
      switch (op) {
        case "count":
          result[name] = items.length;
          break;
        case "sum":
          result[name] = items.reduce((a, i) => a + (i[field] || 0), 0);
          break;
        case "avg":
          result[name] =
            items.length > 0
              ? items.reduce((a, i) => a + (i[field] || 0), 0) / items.length
              : 0;
          break;
        case "max":
          result[name] = Math.max(...items.map((i) => i[field] || 0));
          break;
        case "min":
          result[name] = Math.min(...items.map((i) => i[field] || 0));
          break;
        case "countWhere":
          result[name] = items.filter((i) => i[field]).length;
          break;
        case "countDistinct":
          result[name] = new Set(items.map((i) => i[field])).size;
          break;
        case "collect":
          result[name] = items.map((i) => i[field]);
          break;
      }
    }
    return result;
  }

  matchesConditions(item, conditions) {
    if (!conditions || Object.keys(conditions).length === 0) return true;
    if (conditions.and)
      return conditions.and.every((c) => this.matchesConditions(item, c));
    if (conditions.or)
      return conditions.or.some((c) => this.matchesConditions(item, c));

    const { field, op, value } = conditions;
    const itemValue = item[field];
    switch (op) {
      case "==":
        return itemValue === value;
      case "!=":
        return itemValue !== value;
      case ">":
        return itemValue > value;
      case "<":
        return itemValue < value;
      case ">=":
        return itemValue >= value;
      case "<=":
        return itemValue <= value;
      case "in":
        return Array.isArray(value) && value.includes(itemValue);
      case "contains":
        return String(itemValue).includes(value);
      default:
        return true;
    }
  }

  /**
   * Register recipe execution handlers
   * Allows recipes to call other recipes as nested steps
   */
  registerRecipeHandlers(initContext) {
    this.handlers.set("recipe.execute", async (params, runtimeContext) => {
      const { recipeId, input = {} } = params;

      if (!recipeId) {
        throw new Error("recipeId is required for recipe/execute");
      }

      this.logger.info(`Executing nested recipe: ${recipeId}`);

      // Get the recipe from config
      const recipe = this.configLoader.getRecipe(recipeId);
      if (!recipe) {
        throw new Error(`Recipe not found: ${recipeId}`);
      }

      // Get the singleton RecipeExecutor instance
      const recipeExecutor = getRecipeExecutor();

      // Build inputs for nested recipe
      const nestedInputs = {
        ...input,
        orgId: input.orgId || runtimeContext?.orgId || initContext.orgId,
        userId: input.userId || runtimeContext?.userId || initContext.userId,
      };

      // Pass runtime context as third argument (contains orchestrator, cache, llm)
      const result = await recipeExecutor.execute(
        recipeId,
        nestedInputs,
        runtimeContext || initContext,
      );

      this.logger.info(`Nested recipe ${recipeId} completed`, {
        success: result?.success,
      });

      // Return the data from the nested recipe
      return result?.data || result;
    });
  }

  /**
   * Register ISV Developer Platform handlers
   * Provides steps for ISV guide, artifact generation, and app management
   */
  registerISVHandlers(initContext) {
    /**
     * isv/startGuide - Start a new ISV guide session
     */
    this.handlers.set("isv.startGuide", async (params, runtimeContext) => {
      const orchestrator = initContext.orchestrator || runtimeContext?.orchestrator;

      if (!orchestrator?.isvServices?.guideService) {
        throw new Error("ISV Guide Service not available");
      }

      const userId = params.userId || runtimeContext?.userId || "anonymous";
      const organizationId = params.organizationId || runtimeContext?.orgId;

      return await orchestrator.isvServices.guideService.startSession(
        userId,
        organizationId,
        { namespace: params.namespace }
      );
    });

    /**
     * isv/processStep - Process NLS input for current guide step
     */
    this.handlers.set("isv.processStep", async (params, runtimeContext) => {
      const orchestrator = initContext.orchestrator || runtimeContext?.orchestrator;

      if (!orchestrator?.isvServices?.guideService) {
        throw new Error("ISV Guide Service not available");
      }

      const { sessionId, input } = params;

      if (!sessionId || !input) {
        throw new Error("sessionId and input are required");
      }

      return await orchestrator.isvServices.guideService.processStep(sessionId, input);
    });

    /**
     * isv/getSession - Get current guide session state
     */
    this.handlers.set("isv.getSession", async (params, runtimeContext) => {
      const orchestrator = initContext.orchestrator || runtimeContext?.orchestrator;

      if (!orchestrator?.isvServices?.guideService) {
        throw new Error("ISV Guide Service not available");
      }

      return await orchestrator.isvServices.guideService.getSession(params.sessionId);
    });

    /**
     * isv/listApps - List ISV apps for a user
     */
    this.handlers.set("isv.listApps", async (params, runtimeContext) => {
      const orchestrator = initContext.orchestrator || runtimeContext?.orchestrator;

      if (!orchestrator?.isvServices?.registry) {
        throw new Error("ISV Registry not available");
      }

      const apps = await orchestrator.isvServices.registry.listApps({
        userId: params.userId || runtimeContext?.userId,
        namespace: params.namespace,
        status: params.status
      });

      return {
        apps,
        count: apps.length
      };
    });

    /**
     * isv/testQuery - Test a query against app artifacts in sandbox
     */
    this.handlers.set("isv.testQuery", async (params, runtimeContext) => {
      const orchestrator = initContext.orchestrator || runtimeContext?.orchestrator;

      if (!orchestrator?.isvServices?.sandbox) {
        throw new Error("ISV Sandbox not available");
      }

      const { query, appContext } = params;

      if (!query || !appContext) {
        throw new Error("query and appContext are required");
      }

      return await orchestrator.isvServices.sandbox.executeQuery(query, appContext, {
        userId: runtimeContext?.userId,
        useMockData: params.useMockData !== false
      });
    });

    /**
     * isv/validate - Validate app artifacts
     */
    this.handlers.set("isv.validate", async (params, runtimeContext) => {
      const orchestrator = initContext.orchestrator || runtimeContext?.orchestrator;

      if (!orchestrator?.isvServices?.sandbox) {
        throw new Error("ISV Sandbox not available");
      }

      return await orchestrator.isvServices.sandbox.validateApp(params.appContext);
    });

    /**
     * isv/deploy - Deploy app to registry
     */
    this.handlers.set("isv.deploy", async (params, runtimeContext) => {
      const orchestrator = initContext.orchestrator || runtimeContext?.orchestrator;

      if (!orchestrator?.isvServices?.guideService) {
        throw new Error("ISV Guide Service not available");
      }

      return await orchestrator.isvServices.guideService.deploy(params.sessionId);
    });

    /**
     * isv/saveGuideState - Save guide state (internal use by recipes)
     */
    this.handlers.set("isv.saveGuideState", async (params, runtimeContext) => {
      const orchestrator = initContext.orchestrator || runtimeContext?.orchestrator;

      if (!orchestrator?.isvServices?.guideService) {
        throw new Error("ISV Guide Service not available");
      }

      const session = await orchestrator.isvServices.guideService.getSession(params.sessionId);
      session.currentStep = params.step || session.currentStep;

      if (params.motif) session.artifacts.motif = params.motif;
      if (params.dataMapping) session.artifacts.dataMapping = params.dataMapping;
      if (params.intents) session.artifacts.intents = params.intents;
      if (params.recipes) session.artifacts.recipes = params.recipes;

      await orchestrator.isvServices.guideService.persistSession(session);

      return { saved: true, step: session.currentStep };
    });

    /**
     * isv/generateMotif - Generate motif.json from domain NLS
     */
    this.handlers.set("isv.generateMotif", async (params, runtimeContext) => {
      const orchestrator = initContext.orchestrator || runtimeContext?.orchestrator;

      if (!orchestrator?.isvServices?.artifactGenerator) {
        throw new Error("ISV Artifact Generator not available");
      }

      return await orchestrator.isvServices.artifactGenerator.generateMotif(
        params.domainDescription,
        { namespace: params.namespace }
      );
    });

    /**
     * isv/generateIntents - Generate intents.json from questions NLS
     */
    this.handlers.set("isv.generateIntents", async (params, runtimeContext) => {
      const orchestrator = initContext.orchestrator || runtimeContext?.orchestrator;

      if (!orchestrator?.isvServices?.artifactGenerator) {
        throw new Error("ISV Artifact Generator not available");
      }

      return await orchestrator.isvServices.artifactGenerator.generateIntents(
        params.questions,
        {
          motif: params.motif,
          dataMapping: params.dataMapping,
          namespace: params.namespace
        }
      );
    });

    this.logger.info("ISV handlers registered");
  }

  /**
   * Resolve internal org names to Salesforce org IDs for graph collection names.
   * Graph collections are always named with Salesforce org IDs (e.g., org_00Dcf000002TDjzEAG_fields).
   *
   * @param {string} orgId - The org ID from request (may be internal name like 'cscsw_full')
   * @param {object} orchestrator - The orchestrator instance
   * @returns {string} The Salesforce org ID for graph collections
   */
  async resolveGraphOrgId(orgId, orchestrator) {
    // If orgId already looks like a Salesforce org ID (starts with '00D'), use it directly
    if (orgId && orgId.startsWith("00D")) {
      return orgId;
    }

    // Try to resolve from OrgRegistry - find the PRIMARY org (the real Salesforce connection)
    if (orchestrator?.orgRegistry) {
      try {
        const allOrgs = await orchestrator.orgRegistry.getAllOrgsWithPrimary();

        if (allOrgs && allOrgs.length > 0) {
          // Find the org with isPrimary: true - that's the real Salesforce connection
          const primaryOrg = allOrgs.find((org) => org.isPrimary === true);
          if (primaryOrg?.orgId && primaryOrg.orgId.startsWith("00D")) {
            this.logger.info(
              `Resolved graph orgId: ${orgId} -> ${primaryOrg.orgId}`,
            );
            return primaryOrg.orgId;
          }
        }
      } catch (error) {
        this.logger.warn(
          `Failed to resolve graph orgId from registry: ${error.message}`,
        );
      }
    }

    // Return original orgId if resolution fails
    this.logger.warn(
      `Could not resolve Salesforce org ID for '${orgId}', using as-is`,
    );
    return orgId;
  }

  /**
   * Register documentation export handlers
   */
  registerDocHandlers(initContext) {
    // Export directory for generated docs
    const EXPORT_DIR = path.join(os.tmpdir(), "servops-docs");
    try {
      if (!fs.existsSync(EXPORT_DIR)) {
        fs.mkdirSync(EXPORT_DIR, { recursive: true });
      }
    } catch (err) {
      this.logger.warn(`Could not create export dir: ${err.message}`);
    }

    /**
     * doc/generatePDF - Generate PDF from documentation data
     */
    this.handlers.set("doc.generatePDF", async (params, runtimeContext) => {
      const { PDFExporter } = await import(
        "../../metadata-documentation/exporters/PDFExporter.js"
      );
      const exporter = new PDFExporter();

      const timestamp = Date.now();
      const safeTitle = (params.data?.title || "documentation")
        .replace(/[^a-zA-Z0-9]/g, "_")
        .substring(0, 50);
      const filename = params.filename || `${safeTitle}_${timestamp}.pdf`;
      const filepath = path.join(EXPORT_DIR, filename);

      await exporter.export(params.data, filepath);

      return {
        filepath,
        filename,
        downloadUrl: `/api/documentation/download/${filename}`,
      };
    });

    /**
     * doc/generateDocx - Generate Word document from documentation data
     */
    this.handlers.set("doc.generateDocx", async (params, runtimeContext) => {
      const { DocxExporter } = await import(
        "../../metadata-documentation/exporters/DocxExporter.js"
      );
      const exporter = new DocxExporter();

      const timestamp = Date.now();
      const safeTitle = (params.data?.title || "documentation")
        .replace(/[^a-zA-Z0-9]/g, "_")
        .substring(0, 50);
      const filename = params.filename || `${safeTitle}_${timestamp}.docx`;
      const filepath = path.join(EXPORT_DIR, filename);

      await exporter.export(params.data, filepath);

      return {
        filepath,
        filename,
        downloadUrl: `/api/documentation/download/${filename}`,
      };
    });

    /**
     * doc/generateMarkdown - Generate Markdown string from documentation data
     */
    this.handlers.set(
      "doc.generateMarkdown",
      async (params, runtimeContext) => {
        const { MarkdownExporter } = await import(
          "../../metadata-documentation/exporters/MarkdownExporter.js"
        );
        const exporter = new MarkdownExporter();
        return exporter.generate(params.data);
      },
    );

    /**
     * doc/getOrgInfo - Get organization info for documentation header
     * Checks OrgRegistry first (for name from Salesforce), then Haven organizations collection
     */
    this.handlers.set("doc.getOrgInfo", async (params, runtimeContext) => {
      const orchestrator =
        initContext.orchestrator || runtimeContext?.orchestrator;
      const orgId = params.orgId;

      // First try OrgRegistry (has Salesforce org name)
      try {
        if (orchestrator?.orgRegistry) {
          const orgInfo = await orchestrator.orgRegistry.getOrgInfo(orgId);
          if (orgInfo?.name && orgInfo.name !== orgId) {
            return {
              name: orgInfo.name,
              id: orgId,
              instanceUrl: orgInfo.instanceUrl,
              orgType: orgInfo.orgType
            };
          }
        }
      } catch (err) {
        this.logger.warn(`OrgRegistry lookup failed: ${err.message}`);
      }

      // Fall back to Haven organizations collection
      const haven = orchestrator?.havenService;
      if (!haven) {
        return { name: orgId, id: orgId };
      }

      try {
        const result = await haven.query(
          `FOR org IN organizations FILTER org._key == @orgId RETURN org`,
          { orgId },
        );
        const org = result?.[0];
        if (org?.name && org.name !== orgId) {
          return { name: org.name, id: orgId, ...org };
        }
        return { name: orgId, id: orgId };
      } catch (err) {
        this.logger.warn(`Could not fetch org info: ${err.message}`);
        return { name: orgId, id: orgId };
      }
    });

    /**
     * doc/generateAISummary - Generate AI executive summary
     */
    this.handlers.set(
      "doc.generateAISummary",
      async (params, runtimeContext) => {
        const orchestrator =
          initContext.orchestrator || runtimeContext?.orchestrator;
        const cache = initContext.cache || runtimeContext?.cache;
        const { orgId, counts } = params;

        const cacheKey = `doc_summary_${orgId}`;

        // Check cache first
        if (cache) {
          const cached = await cache.get(cacheKey);
          if (cached) return JSON.parse(cached);
        }

        try {
          const systemPrompt =
            "You are a Salesforce architect writing an executive summary of an org's metadata for a customer. Be professional, concise, and highlight key insights.";
          const userPrompt = `Generate a 2-3 paragraph executive summary for this Salesforce org:

Metadata counts:
- ${counts.objects || 0} objects (standard + custom)
- ${counts.fields || 0} custom fields
- ${counts.flows || 0} flows
- ${counts.apexClasses || 0} Apex classes
- ${counts.apexTriggers || 0} Apex triggers
- ${counts.validationRules || 0} validation rules
- ${counts.profiles || 0} profiles
- ${counts.permissionSets || 0} permission sets
- ${counts.reports || 0} reports
- ${counts.dashboards || 0} dashboards

Write a summary that:
1. Describes the overall complexity/size of the org
2. Notes the automation approach (heavy on flows vs code vs declarative)
3. Mentions any notable patterns (high customization, many reports, etc.)`;

          const result = await orchestrator?.processRequest({
            action: "llm/invoke",
            orgId,
            userId: "documentation",
            body: {
              systemPrompt,
              userPrompt,
              temperature: 0.3,
              maxTokens: 500,
            },
          });

          const summary =
            result?.result?.response ||
            result?.response ||
            `This org contains ${counts.objects || 0} objects, ${counts.flows || 0} flows, and ${counts.apexClasses || 0} Apex classes.`;

          // Cache for 24 hours
          if (cache) {
            await cache.set(cacheKey, JSON.stringify(summary), 86400);
          }

          return summary;
        } catch (err) {
          this.logger.error(`AI summary generation failed: ${err.message}`);
          return `This Salesforce org contains ${counts.objects || 0} objects, ${counts.fields || 0} custom fields, ${counts.flows || 0} flows, and ${counts.apexClasses || 0} Apex classes.`;
        }
      },
    );

    this.logger.info("Registered doc handlers");
  }
}

let instance = null;
export function getStepRunner() {
  if (!instance) instance = new StepRunner();
  return instance;
}
