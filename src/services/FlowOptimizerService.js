/**
 * FlowOptimizerService - LLM-powered Record-Triggered Flow optimization
 *
 * Provides:
 * - Flow analysis with complexity/debt scoring
 * - Documentation generation for undocumented flows
 * - Coalescing analysis for multiple flows on same object
 * - Manual conversion planning with step-by-step instructions
 * - Flow transformation and deployment
 *
 * Uses Claude Structured Outputs for guaranteed valid JSON responses.
 */

import { Logger } from "../utils/logger.js";
import { AppError } from "../utils/errors.js";
import { cachedLLMCall } from "../utils/cachedLLM.js";
import {
  FlowAnalysisSchema,
  FlowDescriptionSchema,
  FlowCoalesceAnalysisSchema,
  FlowConversionPlanSchema,
} from "../schemas/FlowAnalysisSchema.js";

export class FlowOptimizerService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger("FlowOptimizerService");
    this.promptService = orchestrator?.promptService;
    this.llmService = orchestrator?.llmService;
    this.cache = orchestrator?.cache;
    this.arango = orchestrator?.arango;
    this.initialized = false;
  }

  async initialize() {
    this.logger.info("Initializing FlowOptimizerService");
    this.initialized = true;
  }

  /**
   * Get all Record-Triggered Flows for an org, grouped by object
   */
  async getFlowsByObject(orgId) {
    try {
      this.logger.info("Getting flows by object", { orgId });

      // Query ArangoDB for flows
      const collectionName = `org_${orgId}_flows`;

      if (!this.arango) {
        throw new AppError("ArangoDB not available", 500);
      }

      const query = `
        FOR flow IN @@collection
        FILTER flow.processType == 'AutoLaunchedFlow'
        FILTER flow.triggerType IN ['RecordBeforeSave', 'RecordAfterSave']
        RETURN flow
      `;

      const flows = await this.arango.query(query, {
        "@collection": collectionName,
      });

      // Group by trigger object
      const byObject = {};
      for (const flow of flows) {
        const object = this.extractTriggerObject(flow);
        if (!byObject[object]) {
          byObject[object] = {
            object,
            beforeSave: [],
            afterSave: [],
          };
        }

        if (flow.triggerType === "RecordBeforeSave") {
          byObject[object].beforeSave.push(flow);
        } else {
          byObject[object].afterSave.push(flow);
        }
      }

      // Convert to array with counts
      const result = Object.values(byObject).map((group) => ({
        ...group,
        totalFlows: group.beforeSave.length + group.afterSave.length,
        coalesceOpportunity:
          group.beforeSave.length > 1 || group.afterSave.length > 1,
      }));

      // Sort by total flows descending
      result.sort((a, b) => b.totalFlows - a.totalFlows);

      return {
        success: true,
        totalFlows: flows.length,
        objectCount: result.length,
        objects: result,
      };
    } catch (error) {
      this.logger.error("Failed to get flows by object:", error);
      throw new AppError(`Failed to get flows: ${error.message}`, 500);
    }
  }

  /**
   * Analyze a single flow for complexity, technical debt, and optimization opportunities
   */
  async analyzeFlow(orgId, flowApiName) {
    try {
      this.logger.info("Analyzing flow", { orgId, flowApiName });

      // Get flow from database
      const flow = await this.getFlow(orgId, flowApiName);
      if (!flow) {
        throw new AppError(`Flow not found: ${flowApiName}`, 404);
      }

      const triggerObject = this.extractTriggerObject(flow);

      // Fetch data context for deterministic analysis
      const dataContext = await this.fetchDataContext(orgId, triggerObject);

      // Build prompt context
      const context = {
        flowApiName: flow.apiName,
        triggerObject,
        triggerType: flow.triggerType,
        flowXml: flow.xml || "",
        elementSummary: JSON.stringify(flow.elements || {}, null, 2),
        dataContext: JSON.stringify(dataContext, null, 2),
      };

      // Get analysis prompt
      const promptResult = await this.promptService.getPromptForService(
        "FlowOptimizerService",
        "analyze-flow",
        "default",
        context,
      );

      // Invoke LLM with structured output (cached)
      const analysis = await cachedLLMCall(
        this.orchestrator,
        this.cache,
        orgId,
        promptResult.systemPrompt?.prompt || promptResult.systemPrompt,
        promptResult.userPrompt,
        {
          temperature: 0.1,
          maxTokens: 4000,
          outputSchema: FlowAnalysisSchema,
        },
      );

      // Store analysis in database
      await this.storeAnalysis(orgId, flowApiName, analysis);

      return {
        success: true,
        flowApiName,
        analysis,
      };
    } catch (error) {
      this.logger.error("Flow analysis failed:", error);
      throw new AppError(`Flow analysis failed: ${error.message}`, 500);
    }
  }

  /**
   * Generate documentation for an undocumented flow
   */
  async describeFlow(orgId, flowApiName) {
    try {
      this.logger.info("Generating flow description", { orgId, flowApiName });

      // Get flow from database
      const flow = await this.getFlow(orgId, flowApiName);
      if (!flow) {
        throw new AppError(`Flow not found: ${flowApiName}`, 404);
      }

      // Build prompt context
      const context = {
        flowApiName: flow.apiName,
        triggerObject: this.extractTriggerObject(flow),
        triggerType: flow.triggerType,
        currentDescription: flow.description || "No description provided",
        flowXml: flow.xml || "",
        elements: JSON.stringify(this.extractElements(flow.xml), null, 2),
      };

      // Get description prompt
      const promptResult = await this.promptService.getPromptForService(
        "FlowOptimizerService",
        "describe-flow",
        "default",
        context,
      );

      // Invoke LLM with structured output (cached)
      const description = await cachedLLMCall(
        this.orchestrator,
        this.cache,
        orgId,
        promptResult.systemPrompt?.prompt || promptResult.systemPrompt,
        promptResult.userPrompt,
        {
          temperature: 0.2,
          maxTokens: 4000,
          outputSchema: FlowDescriptionSchema,
        },
      );

      // Store description
      await this.storeDescription(orgId, flowApiName, description);

      return {
        success: true,
        flowApiName,
        description,
      };
    } catch (error) {
      this.logger.error("Flow description generation failed:", error);
      throw new AppError(
        `Description generation failed: ${error.message}`,
        500,
      );
    }
  }

  /**
   * Analyze coalescing opportunities for flows on an object
   */
  async analyzeCoalesceOpportunities(orgId, triggerObject, triggerType) {
    try {
      this.logger.info("Analyzing coalesce opportunities", {
        orgId,
        triggerObject,
        triggerType,
      });

      // Get flows for this object and trigger type
      const flows = await this.getFlowsForObject(
        orgId,
        triggerObject,
        triggerType,
      );

      if (flows.length < 2) {
        return {
          success: true,
          coalesceOpportunity: false,
          reason: `Only ${flows.length} flow(s) on ${triggerObject} ${triggerType} - coalescing requires 2+`,
          flows: flows.map((f) => f.apiName),
        };
      }

      // Analyze field usage across flows
      const fieldUsage = this.analyzeFieldUsage(flows);

      // Build prompt context
      const context = {
        triggerObject,
        triggerType,
        flowCount: flows.length,
        flows: JSON.stringify(
          flows.map((f) => ({
            apiName: f.apiName,
            description: f.description || "No description",
            elements: f.elements,
            xml: f.xml?.substring(0, 5000), // Truncate for prompt size
          })),
          null,
          2,
        ),
        fieldUsage: JSON.stringify(fieldUsage, null, 2),
      };

      // Get coalesce prompt
      const promptResult = await this.promptService.getPromptForService(
        "FlowOptimizerService",
        "coalesce-flows",
        "default",
        context,
      );

      // Invoke LLM with structured output (cached)
      const analysis = await cachedLLMCall(
        this.orchestrator,
        this.cache,
        orgId,
        promptResult.systemPrompt?.prompt || promptResult.systemPrompt,
        promptResult.userPrompt,
        {
          temperature: 0.1,
          maxTokens: 6000,
          outputSchema: FlowCoalesceAnalysisSchema,
        },
      );

      // Store analysis
      await this.storeCoalesceAnalysis(
        orgId,
        triggerObject,
        triggerType,
        analysis,
      );

      return {
        success: true,
        coalesceOpportunity: true,
        triggerObject,
        triggerType,
        flowCount: flows.length,
        analysis,
      };
    } catch (error) {
      this.logger.error("Coalesce analysis failed:", error);
      throw new AppError(`Coalesce analysis failed: ${error.message}`, 500);
    }
  }

  /**
   * Create a manual conversion/optimization plan for a flow
   */
  async createConversionPlan(orgId, flowApiName, planType, goals = []) {
    try {
      this.logger.info("Creating conversion plan", {
        orgId,
        flowApiName,
        planType,
      });

      // Validate plan type
      const validTypes = [
        "optimization",
        "refactoring",
        "documentation",
        "coalescing",
        "migration",
      ];
      if (!validTypes.includes(planType)) {
        throw new AppError(
          `Invalid plan type: ${planType}. Valid: ${validTypes.join(", ")}`,
          400,
        );
      }

      // Get flow and its analysis
      const flow = await this.getFlow(orgId, flowApiName);
      if (!flow) {
        throw new AppError(`Flow not found: ${flowApiName}`, 404);
      }

      // Get existing analysis or create one
      let analysis = await this.getStoredAnalysis(orgId, flowApiName);
      if (!analysis) {
        const analysisResult = await this.analyzeFlow(orgId, flowApiName);
        analysis = analysisResult.analysis;
      }

      // Build prompt context
      const context = {
        flowApiName: flow.apiName,
        planType,
        triggerObject: this.extractTriggerObject(flow),
        triggerType: flow.triggerType,
        flowXml: flow.xml || "",
        issues: JSON.stringify(analysis?.technicalDebt?.issues || [], null, 2),
        goals:
          goals.length > 0
            ? goals.join("\n- ")
            : "Improve overall flow quality based on analysis",
      };

      // Get plan prompt
      const promptResult = await this.promptService.getPromptForService(
        "FlowOptimizerService",
        "plan-conversion",
        "default",
        context,
      );

      // Invoke LLM with structured output (cached)
      const plan = await cachedLLMCall(
        this.orchestrator,
        this.cache,
        orgId,
        promptResult.systemPrompt?.prompt || promptResult.systemPrompt,
        promptResult.userPrompt,
        {
          temperature: 0.2,
          maxTokens: 6000,
          outputSchema: FlowConversionPlanSchema,
        },
      );

      // Store plan
      await this.storeConversionPlan(orgId, flowApiName, plan);

      return {
        success: true,
        flowApiName,
        planType,
        plan,
      };
    } catch (error) {
      this.logger.error("Conversion plan creation failed:", error);
      throw new AppError(`Plan creation failed: ${error.message}`, 500);
    }
  }

  /**
   * Get flow summary statistics for an org
   */
  async getFlowSummary(orgId) {
    try {
      const byObject = await this.getFlowsByObject(orgId);

      // Calculate summary stats
      let totalBeforeSave = 0;
      let totalAfterSave = 0;
      let coalesceOpportunities = 0;
      const objectsWithMultiple = [];

      for (const obj of byObject.objects) {
        totalBeforeSave += obj.beforeSave.length;
        totalAfterSave += obj.afterSave.length;

        if (obj.coalesceOpportunity) {
          coalesceOpportunities++;
          objectsWithMultiple.push({
            object: obj.object,
            beforeSave: obj.beforeSave.length,
            afterSave: obj.afterSave.length,
          });
        }
      }

      return {
        success: true,
        summary: {
          totalFlows: byObject.totalFlows,
          totalObjects: byObject.objectCount,
          beforeSaveFlows: totalBeforeSave,
          afterSaveFlows: totalAfterSave,
          coalesceOpportunities,
          potentialReduction:
            coalesceOpportunities > 0
              ? `${coalesceOpportunities} objects have multiple flows that could be coalesced`
              : "No obvious coalescing opportunities detected",
        },
        objectsWithMultipleFlows: objectsWithMultiple,
        allObjects: byObject.objects,
      };
    } catch (error) {
      this.logger.error("Failed to get flow summary:", error);
      throw new AppError(`Summary failed: ${error.message}`, 500);
    }
  }

  /**
   * Find all coalescing opportunities across the org
   */
  async findAllCoalesceOpportunities(orgId) {
    try {
      const byObject = await this.getFlowsByObject(orgId);
      const opportunities = [];

      for (const obj of byObject.objects) {
        // Check before-save flows
        if (obj.beforeSave.length >= 2) {
          opportunities.push({
            object: obj.object,
            triggerType: "RecordBeforeSave",
            flowCount: obj.beforeSave.length,
            flows: obj.beforeSave.map((f) => f.apiName),
            potentialDmlSavings: obj.beforeSave.length - 1,
            priority:
              obj.beforeSave.length >= 4
                ? "High"
                : obj.beforeSave.length >= 3
                  ? "Medium"
                  : "Low",
          });
        }

        // Check after-save flows
        if (obj.afterSave.length >= 2) {
          opportunities.push({
            object: obj.object,
            triggerType: "RecordAfterSave",
            flowCount: obj.afterSave.length,
            flows: obj.afterSave.map((f) => f.apiName),
            potentialDmlSavings: obj.afterSave.length - 1,
            priority:
              obj.afterSave.length >= 4
                ? "High"
                : obj.afterSave.length >= 3
                  ? "Medium"
                  : "Low",
          });
        }
      }

      // Sort by priority and flow count
      opportunities.sort((a, b) => {
        const priorityOrder = { High: 0, Medium: 1, Low: 2 };
        if (priorityOrder[a.priority] !== priorityOrder[b.priority]) {
          return priorityOrder[a.priority] - priorityOrder[b.priority];
        }
        return b.flowCount - a.flowCount;
      });

      return {
        success: true,
        opportunityCount: opportunities.length,
        totalPotentialReduction: opportunities.reduce(
          (sum, o) => sum + o.potentialDmlSavings,
          0,
        ),
        opportunities,
      };
    } catch (error) {
      this.logger.error("Failed to find coalesce opportunities:", error);
      throw new AppError(`Failed to find opportunities: ${error.message}`, 500);
    }
  }

  /**
   * Find flows that need documentation
   */
  async findUndocumentedFlows(orgId) {
    try {
      const byObject = await this.getFlowsByObject(orgId);
      const undocumented = [];

      for (const obj of byObject.objects) {
        for (const flow of [...obj.beforeSave, ...obj.afterSave]) {
          const hasDescription =
            flow.description && flow.description.trim().length > 10;
          if (!hasDescription) {
            undocumented.push({
              apiName: flow.apiName,
              object: obj.object,
              triggerType: flow.triggerType,
              elementCount: flow.elements?.totalElements || 0,
              priority:
                (flow.elements?.totalElements || 0) > 10 ? "High" : "Medium",
            });
          }
        }
      }

      // Sort by priority and element count
      undocumented.sort((a, b) => {
        if (a.priority !== b.priority) {
          return a.priority === "High" ? -1 : 1;
        }
        return b.elementCount - a.elementCount;
      });

      return {
        success: true,
        undocumentedCount: undocumented.length,
        flows: undocumented,
      };
    } catch (error) {
      this.logger.error("Failed to find undocumented flows:", error);
      throw new AppError(
        `Failed to find undocumented flows: ${error.message}`,
        500,
      );
    }
  }

  // ============ Helper Methods ============

  /**
   * Get a single flow from database
   */
  async getFlow(orgId, flowApiName) {
    const collectionName = `org_${orgId}_flows`;
    const query = `
      FOR flow IN @@collection
      FILTER flow.apiName == @apiName
      LIMIT 1
      RETURN flow
    `;

    const result = await this.arango.query(query, {
      "@collection": collectionName,
      apiName: flowApiName,
    });

    return result[0] || null;
  }

  /**
   * Get flows for a specific object and trigger type
   */
  async getFlowsForObject(orgId, triggerObject, triggerType) {
    const collectionName = `org_${orgId}_flows`;

    // Build filter for trigger object from XML
    const query = `
      FOR flow IN @@collection
      FILTER flow.processType == 'AutoLaunchedFlow'
      FILTER flow.triggerType == @triggerType
      FILTER CONTAINS(flow.xml, '<object>${triggerObject}</object>') OR
             CONTAINS(flow.xml, '<object>' + @triggerObject + '</object>')
      RETURN flow
    `;

    return await this.arango.query(query, {
      "@collection": collectionName,
      triggerType,
      triggerObject,
    });
  }

  /**
   * Extract trigger object from flow
   */
  extractTriggerObject(flow) {
    if (!flow.xml) return "Unknown";

    const match = flow.xml.match(/<object>([^<]+)<\/object>/);
    return match ? match[1] : "Unknown";
  }

  /**
   * Extract elements from flow XML
   */
  extractElements(xml) {
    if (!xml) return [];

    const elements = [];
    const elementTypes = [
      "decisions",
      "assignments",
      "recordCreates",
      "recordUpdates",
      "recordDeletes",
      "recordLookups",
      "loops",
      "actionCalls",
      "screens",
    ];

    for (const type of elementTypes) {
      const regex = new RegExp(`<${type}>([\\s\\S]*?)<\\/${type}>`, "g");
      let match;
      while ((match = regex.exec(xml)) !== null) {
        const nameMatch = match[1].match(/<name>([^<]+)<\/name>/);
        const labelMatch = match[1].match(/<label>([^<]+)<\/label>/);
        elements.push({
          type,
          name: nameMatch ? nameMatch[1] : "Unknown",
          label: labelMatch ? labelMatch[1] : "",
        });
      }
    }

    return elements;
  }

  /**
   * Analyze field usage across multiple flows
   */
  analyzeFieldUsage(flows) {
    const fieldUsage = {};

    for (const flow of flows) {
      if (!flow.xml) continue;

      // Extract field references
      const fieldRefs = flow.xml.matchAll(/<field>([^<]+)<\/field>/g);
      for (const match of fieldRefs) {
        const field = match[1];
        if (!fieldUsage[field]) {
          fieldUsage[field] = { flows: [], updateCount: 0 };
        }
        if (!fieldUsage[field].flows.includes(flow.apiName)) {
          fieldUsage[field].flows.push(flow.apiName);
        }
      }

      // Check for field updates
      const updateMatches = flow.xml.matchAll(
        /<inputAssignments>[\s\S]*?<field>([^<]+)<\/field>[\s\S]*?<\/inputAssignments>/g,
      );
      for (const match of updateMatches) {
        const field = match[1];
        if (fieldUsage[field]) {
          fieldUsage[field].updateCount++;
        }
      }
    }

    return fieldUsage;
  }

  /**
   * Extract response from LLM result
   */
  extractLLMResponse(result) {
    if (result?.content) return result.content;
    if (result?.response) return result.response;
    if (result?.data) return result.data;
    return result;
  }

  /**
   * Store analysis in database
   */
  async storeAnalysis(orgId, flowApiName, analysis) {
    const doc = {
      _key: `analysis_${flowApiName}`,
      flowApiName,
      analysis,
      analyzedAt: new Date().toISOString(),
    };

    await this.arango.saveOrgDocument(orgId, "flow_analyses", doc);
  }

  /**
   * Get stored analysis
   */
  async getStoredAnalysis(orgId, flowApiName) {
    try {
      const collectionName = `org_${orgId}_flow_analyses`;
      const query = `
        FOR doc IN @@collection
        FILTER doc.flowApiName == @flowApiName
        SORT doc.analyzedAt DESC
        LIMIT 1
        RETURN doc.analysis
      `;

      const result = await this.arango.query(query, {
        "@collection": collectionName,
        flowApiName,
      });

      return result[0] || null;
    } catch {
      return null;
    }
  }

  /**
   * Store flow description
   */
  async storeDescription(orgId, flowApiName, description) {
    const doc = {
      _key: `desc_${flowApiName}`,
      flowApiName,
      description,
      generatedAt: new Date().toISOString(),
    };

    await this.arango.saveOrgDocument(orgId, "flow_descriptions", doc);
  }

  /**
   * Store coalesce analysis
   */
  async storeCoalesceAnalysis(orgId, triggerObject, triggerType, analysis) {
    const doc = {
      _key: `coalesce_${triggerObject}_${triggerType}`,
      triggerObject,
      triggerType,
      analysis,
      analyzedAt: new Date().toISOString(),
    };

    await this.arango.saveOrgDocument(orgId, "flow_coalesce_analyses", doc);
  }

  /**
   * Store conversion plan
   */
  async storeConversionPlan(orgId, flowApiName, plan) {
    const doc = {
      _key: `plan_${flowApiName}_${Date.now()}`,
      flowApiName,
      plan,
      createdAt: new Date().toISOString(),
    };

    await this.arango.saveOrgDocument(orgId, "flow_conversion_plans", doc);
  }

  /**
   * Fetch data context for deterministic analysis
   * Checks Redis cache first, queries Salesforce if not cached, stores with 1hr TTL
   */
  async fetchDataContext(orgId, objectName) {
    if (objectName === "Unknown") {
      return { available: false, reason: "Unknown object" };
    }

    const cacheKey = `data_context:${orgId}:${objectName}`;

    // Check Redis cache first
    if (this.cache) {
      try {
        const cached = await this.cache.get(cacheKey);
        if (cached) {
          this.logger.debug("Data context cache hit", { objectName });
          return JSON.parse(cached);
        }
      } catch (e) {
        this.logger.debug("Cache read failed", { error: e.message });
      }
    }

    // Not in cache - query Salesforce
    const salesforce = this.orchestrator?.salesforceService;
    if (!salesforce) {
      return { available: false, reason: "Salesforce service unavailable" };
    }

    const sfContext = { orgId };
    const context = { objectName, collectedAt: new Date().toISOString() };

    try {
      // Get record count
      const countResult = await salesforce.query(
        `SELECT COUNT() FROM ${objectName}`,
        sfContext,
      );
      context.recordCount = countResult?.totalSize || 0;

      // Analyze objects with 5k+ records for meaningful data context (CBA-001)
      // Lowered from 50k to 5k to enable deterministic predictions on more orgs
      if (context.recordCount < 5000) {
        context.ownerSkew = {
          skewLevel: "NOT_ANALYZED",
          reason: `Object below 5k threshold (${context.recordCount} records)`,
        };
        context.churn = {
          churnLevel: "NOT_ANALYZED",
          reason: `Object below 5k threshold (${context.recordCount} records)`,
        };
      } else {
        // Owner skew detection
        const ownerQuery = `SELECT OwnerId, COUNT(Id) cnt FROM ${objectName} GROUP BY OwnerId ORDER BY COUNT(Id) DESC LIMIT 5`;
        const ownerResult = await salesforce.query(ownerQuery, sfContext);
        if (ownerResult?.records?.length) {
          const topOwner = ownerResult.records[0];
          const maxCount = topOwner.cnt || 0;
          context.ownerSkew = {
            maxOwner: topOwner.OwnerId,
            maxCount,
            skewLevel:
              maxCount > 10000 ? "CRITICAL" : maxCount > 5000 ? "HIGH" : "LOW",
            threshold: 10000,
          };
        }

        // Churn analysis (active vs stale)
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
      }

      // Store in Redis cache (4 hour TTL)
      if (this.cache) {
        try {
          await this.cache.set(cacheKey, JSON.stringify(context), "EX", 14400); // 4 hour TTL
          this.logger.debug("Data context cached", { objectName });
        } catch (e) {
          this.logger.debug("Cache write failed", { error: e.message });
        }
      }

      // Store in ArangoDB for persistence
      if (this.arango) {
        try {
          await this.arango.saveOrgDocument(orgId, "data_context", {
            _key: `context_${objectName}`,
            ...context,
          });
        } catch (e) {
          // Ignore duplicate key errors
        }
      }

      return context;
    } catch (error) {
      this.logger.warn("Failed to fetch data context", {
        objectName,
        error: error.message,
      });
      return { available: false, error: error.message, objectName };
    }
  }
}

export default FlowOptimizerService;
