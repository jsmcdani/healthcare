// src/services/FlowDefinitionService.js - Flow Definition Discovery and Storage

import { Logger } from '../utils/logger.js';
import { AppError, ValidationError } from '../utils/errors.js';
import AdmZip from 'adm-zip';
import xml2js from 'xml2js';

/**
 * FlowDefinitionService - Discovers and stores Flow definitions with actual XML
 *
 * Purpose:
 * - Discover all Flow definitions
 * - Fetch actual Flow XML via Metadata API
 * - Scrub PII/credentials from XML for security
 * - Store in ArangoDB for AI analysis
 * - Cache in Redis for performance
 *
 * Storage:
 * - ArangoDB: org_{orgId}_flows
 * - Redis: sf:flows:{orgId}, sf:flows:{orgId}:{flowApiName}
 */
export class FlowDefinitionService {
  constructor(config = {}) {
    this.config = config;
    this.logger = new Logger('FlowDefinitionService');
    this.salesforceService = null;
    this.codeScrubbingService = null;
    this.orchestrator = null;
    this.cache = null;
    this.arango = null;
    this.initialized = false;

    // Cache metadata
    this.cacheMetadata = {
      strategy: 'local-first',
      needsBusinessMetadata: true,
      cacheLevel: 'org-scoped',
      ttl: 43200, // 12 hours - Flow definitions change during deployments only
      description: 'Flow XML metadata changes during deployments only'
    };
  }

  async initialize() {
    this.logger.info('Initializing FlowDefinitionService');
    this.initialized = true;
    this.logger.info('FlowDefinitionService initialized successfully');
  }

  // Dependency injection
  setSalesforceService(salesforceService) {
    this.salesforceService = salesforceService;
  }

  setCodeScrubbingService(codeScrubbingService) {
    this.codeScrubbingService = codeScrubbingService;
  }

  setOrchestrator(orchestrator) {
    this.orchestrator = orchestrator;
    this.cache = orchestrator.cache;
    this.arango = orchestrator.arango;
  }

  /**
   * Discover all Flows for an org using Metadata API retrieve
   */
  async discoverAllFlows(orgId, options = {}) {
    try {
      this.logger.info('Discovering Flows via Metadata API', { orgId });

      // Check org settings for code storage
      const orgSettings = await this.getOrgSettings(orgId);
      if (!orgSettings.codeStorage.enabled) {
        this.logger.info('Code storage disabled for org - fetching metadata only', { orgId });
        return await this.discoverFlowsMetadataOnly(orgId);
      }

      // Step 1: List all Flow metadata using listMetadata (gets API names)
      const { connection } = await this.salesforceService.getIntegrationToken(orgId);

      this.logger.info('Listing Flow metadata...');
      const flowList = await connection.metadata.list([{ type: 'Flow' }], '60.0');

      if (!flowList || flowList.length === 0) {
        this.logger.warn('No Flows found in org', { orgId });
        return [];
      }

      // Normalize to array (single result returns object, not array)
      const flowsArray = Array.isArray(flowList) ? flowList : [flowList];
      this.logger.info(`Found ${flowsArray.length} Flows via metadata list`, { orgId });

      // Step 2: Retrieve Flow XML in batches using Metadata API retrieve
      const flowApiNames = flowsArray.map(f => f.fullName);
      const flowsWithXML = await this.retrieveFlowsXML(orgId, flowApiNames, connection);

      // Step 3: Store in database and cache
      await this.storeFlows(orgId, flowsWithXML);

      return flowsWithXML;

    } catch (error) {
      this.logger.error('Failed to discover Flows:', error);
      throw new AppError('Flow discovery failed', { orgId, error: error.message });
    }
  }

  /**
   * Retrieve Flow XML via Metadata API read (simpler than retrieve)
   * Uses connection.metadata.read('Flow', flowApiNames) which returns JSON with full Flow structure
   */
  async retrieveFlowsXML(orgId, flowApiNames, connection) {
    const flowsWithXML = [];

    // Process in batches of 10 to avoid timeout
    const batchSize = 10;
    for (let i = 0; i < flowApiNames.length; i += batchSize) {
      const batch = flowApiNames.slice(i, i + batchSize);
      this.logger.info(`Reading Flow metadata batch ${Math.floor(i/batchSize) + 1}/${Math.ceil(flowApiNames.length/batchSize)}`, {
        flows: batch
      });

      try {
        // Use metadata.read() - returns Flow objects with full structure
        const flowMetadata = await connection.metadata.read('Flow', batch);

        // Normalize to array (single result returns object, not array)
        const flowsArray = Array.isArray(flowMetadata) ? flowMetadata : [flowMetadata];

        for (const flowData of flowsArray) {
          if (!flowData || !flowData.fullName) {
            continue;
          }

          // Convert the Flow object to XML using xml2js Builder
          const builder = new xml2js.Builder({
            rootName: 'Flow',
            xmldec: { version: '1.0', encoding: 'UTF-8' },
            renderOpts: { pretty: true, indent: '    ', newline: '\n' }
          });

          // Clean the flow data for XML generation (remove $ attributes)
          const cleanFlowData = this.cleanForXML(flowData);
          const flowXML = builder.buildObject(cleanFlowData);

          // Extract Flow elements and dependencies from the generated XML
          const elements = this.parseFlowElements(flowXML);
          const dependencies = this.extractFlowDependencies(flowXML);

          // Extract trigger info from start element
          const startElement = flowData.start || {};
          const triggerType = startElement.triggerType || flowData.triggerType || 'Unknown';
          const triggerObject = startElement.object || null;

          flowsWithXML.push({
            id: flowData.fullName,
            apiName: flowData.fullName,
            processType: flowData.processType || 'Unknown',
            triggerType: triggerType,
            status: flowData.status || 'Active',
            versionNumber: 1,
            description: flowData.description || '',
            runInMode: flowData.runInMode || 'DefaultMode',
            xml: flowXML,
            elements: elements,
            dependencies: dependencies,
            triggerObject: triggerObject,
            // Store raw metadata for analysis
            rawMetadata: flowData
          });

          this.logger.debug(`Read Flow metadata: ${flowData.fullName}`, {
            xmlLength: flowXML.length,
            processType: flowData.processType,
            triggerType: triggerType
          });
        }

      } catch (error) {
        this.logger.error(`Failed to read Flow batch:`, error, { batch });
        // Continue with next batch
      }
    }

    this.logger.info(`Successfully retrieved ${flowsWithXML.length} Flows with XML`, { orgId });
    return flowsWithXML;
  }

  /**
   * Clean object for XML generation - remove jsforce internal properties
   */
  cleanForXML(obj) {
    if (obj === null || obj === undefined) {
      return obj;
    }

    if (Array.isArray(obj)) {
      return obj.map(item => this.cleanForXML(item));
    }

    if (typeof obj === 'object') {
      const cleaned = {};
      for (const [key, value] of Object.entries(obj)) {
        // Skip internal jsforce properties
        if (key === '$' || key === 'fullName') {
          continue;
        }
        cleaned[key] = this.cleanForXML(value);
      }
      return cleaned;
    }

    return obj;
  }

  /**
   * Fetch a single Flow's XML via Metadata API read
   * Used for individual flow analysis (e.g., RecordTypeId optimization)
   */
  async fetchFlowDefinition(orgId, flowApiName) {
    try {
      this.logger.info(`Fetching Flow XML for ${flowApiName}`, { orgId });

      const { connection } = await this.salesforceService.getIntegrationToken(orgId);

      // Use metadata.read() - simpler and returns full Flow structure
      const flowData = await connection.metadata.read('Flow', flowApiName);

      if (!flowData || !flowData.fullName) {
        throw new Error(`Flow not found: ${flowApiName}`);
      }

      // Convert the Flow object to XML using xml2js Builder
      const builder = new xml2js.Builder({
        rootName: 'Flow',
        xmldec: { version: '1.0', encoding: 'UTF-8' },
        renderOpts: { pretty: true, indent: '    ', newline: '\n' }
      });

      // Clean the flow data for XML generation
      const cleanFlowData = this.cleanForXML(flowData);
      const flowXML = builder.buildObject(cleanFlowData);

      // Extract Flow elements and dependencies
      const elements = this.parseFlowElements(flowXML);
      const dependencies = this.extractFlowDependencies(flowXML);

      // Extract trigger info from start element
      const startElement = flowData.start || {};
      const triggerType = startElement.triggerType || flowData.triggerType || 'Unknown';
      const triggerObject = startElement.object || null;

      return {
        id: flowData.fullName,
        apiName: flowData.fullName,
        processType: flowData.processType || 'Unknown',
        triggerType: triggerType,
        status: flowData.status || 'Active',
        versionNumber: 1,
        description: flowData.description || '',
        runInMode: flowData.runInMode || 'DefaultMode',
        xml: flowXML,
        elements: elements,
        dependencies: dependencies,
        triggerObject: triggerObject,
        rawMetadata: flowData
      };

    } catch (error) {
      this.logger.error(`Failed to fetch Flow definition for ${flowApiName}:`, error);
      throw error;
    }
  }

  /**
   * Get a single Flow's XML - first check cache/DB, then retrieve if needed
   */
  async getFlowXML(orgId, flowApiName) {
    try {
      // First check Redis cache
      const cacheKey = `sf:flows:${orgId}:${flowApiName}`;
      const cached = await this.cache?.getJSON(cacheKey);

      if (cached?.xml) {
        this.logger.debug(`Flow XML found in cache: ${flowApiName}`);
        return cached;
      }

      // Check ArangoDB
      if (this.arango) {
        try {
          const query = `
            FOR f IN org_${orgId}_flows
            FILTER f.apiName == @apiName
            RETURN f
          `;
          const cursor = await this.arango.db.query(query, { apiName: flowApiName });
          const results = await cursor.all();

          if (results.length > 0 && results[0].xml) {
            this.logger.debug(`Flow XML found in ArangoDB: ${flowApiName}`);
            return results[0];
          }
        } catch (dbError) {
          this.logger.warn(`ArangoDB lookup failed for ${flowApiName}:`, dbError.message);
        }
      }

      // Not in cache or DB - retrieve from Salesforce
      this.logger.info(`Flow not in cache/DB, retrieving from Salesforce: ${flowApiName}`);
      const flow = await this.fetchFlowDefinition(orgId, flowApiName);

      // Store it for future use
      await this.storeFlow(orgId, flow);

      return flow;

    } catch (error) {
      this.logger.error(`Failed to get Flow XML for ${flowApiName}:`, error);
      throw error;
    }
  }

  /**
   * Store Flows with scrubbing
   */
  async storeFlows(orgId, flows) {
    try {
      this.logger.info(`Storing ${flows.length} Flows`, { orgId });

      for (const flow of flows) {
        await this.storeFlow(orgId, flow);
      }

      // Update cache summary
      const cacheKey = `sf:flows:${orgId}`;
      const summary = flows.map(f => ({
        id: f.id,
        apiName: f.apiName,
        processType: f.processType,
        status: f.status,
        elementCount: f.elements.totalElements
      }));

      await this.cache.setJSON(cacheKey, summary, this.cacheMetadata.ttl);

      this.logger.info(`Successfully stored ${flows.length} Flows`, { orgId });

    } catch (error) {
      this.logger.error('Failed to store Flows:', error);
      // Don't throw - partial storage is acceptable
    }
  }

  /**
   * Store single Flow with scrubbing
   */
  async storeFlow(orgId, flow) {
    try {
      // Scrub the Flow XML for security
      const scrubbingResult = this.codeScrubbingService
        ? this.codeScrubbingService.scrubFlowXML(flow.xml, { flowName: flow.apiName })
        : { scrubbedXML: flow.xml, scrubbed: false, redactions: 0, level: 'NONE' };

      // Create document
      const document = {
        _key: `Flow_${flow.id}`,
        type: 'Flow',

        // Metadata
        id: flow.id,
        apiName: flow.apiName,
        processType: flow.processType,
        triggerType: flow.triggerType,
        status: flow.status,
        versionNumber: flow.versionNumber,
        description: flow.description,
        runInMode: flow.runInMode,
        durableId: flow.durableId,

        // SCRUBBED XML (safe to store)
        xml: scrubbingResult.scrubbedXML,

        // Scrubbing metadata
        scrubbing: {
          level: scrubbingResult.level,
          wasModified: scrubbingResult.scrubbed,
          redactionCount: scrubbingResult.redactions,
          scrubbedAt: new Date().toISOString()
        },

        // Flow structure analysis (safe - no PII)
        elements: flow.elements,

        // Dependencies
        dependencies: flow.dependencies,

        // Audit trail
        ingestedAt: new Date().toISOString(),

        // Hash for change detection (NOT the XML itself)
        originalHash: this.hashCode(flow.xml)
      };

      // Store in ArangoDB
      if (this.arango) {
        await this.arango.saveOrgDocument(orgId, 'flows', document);
      }

      // Store in Redis cache
      const cacheKey = `sf:flows:${orgId}:${flow.apiName}`;
      await this.cache.setJSON(cacheKey, document, this.cacheMetadata.ttl);

      this.logger.debug(`Stored Flow: ${flow.apiName}`, {
        scrubbed: scrubbingResult.scrubbed,
        redactions: scrubbingResult.redactions,
        elements: flow.elements.totalElements
      });

    } catch (error) {
      this.logger.error(`Failed to store Flow ${flow.apiName}:`, error);
      // Don't throw - continue with other flows
    }
  }

  /**
   * Discover metadata only (when code storage is disabled)
   * Uses Metadata API listMetadata instead of FlowDefinitionView
   */
  async discoverFlowsMetadataOnly(orgId) {
    try {
      const { connection } = await this.salesforceService.getIntegrationToken(orgId);

      this.logger.info('Listing Flow metadata (code storage disabled)...');
      const flowList = await connection.metadata.list([{ type: 'Flow' }], '60.0');

      if (!flowList || flowList.length === 0) {
        return [];
      }

      // Normalize to array
      const flowsArray = Array.isArray(flowList) ? flowList : [flowList];

      // Store metadata only (NO XML)
      const metadataRecords = flowsArray.map(f => ({
        _key: `Flow_${f.fullName}`,
        type: 'Flow',
        id: f.id || f.fullName,
        apiName: f.fullName,
        processType: f.type || 'Unknown',
        status: 'Active',  // listMetadata only returns active flows
        lastModifiedDate: f.lastModifiedDate,
        lastModifiedByName: f.lastModifiedByName,
        createdDate: f.createdDate,
        createdByName: f.createdByName,
        codeStorageDisabled: true,
        ingestedAt: new Date().toISOString()
      }));

      // Store metadata in database
      for (const record of metadataRecords) {
        if (this.arango) {
          await this.arango.saveOrgDocument(orgId, 'flows', record);
        }
      }

      this.logger.info(`Stored metadata for ${metadataRecords.length} Flows (code storage disabled)`, { orgId });

      return metadataRecords;

    } catch (error) {
      this.logger.error('Failed to discover Flow metadata:', error);
      throw error;
    }
  }

  /**
   * Get org settings for code storage
   */
  async getOrgSettings(orgId) {
    try {
      const settingsKey = `org:settings:${orgId}`;
      const settings = await this.cache.getJSON(settingsKey);

      return settings || {
        codeStorage: {
          enabled: true, // Default: enabled
          reason: null
        }
      };
    } catch (error) {
      // Default to enabled if can't get settings
      return {
        codeStorage: {
          enabled: true,
          reason: null
        }
      };
    }
  }

  /**
   * Parse Flow elements from XML
   */
  parseFlowElements(xml) {
    const elements = {
      decisions: 0,
      assignments: 0,
      recordCreates: 0,
      recordUpdates: 0,
      recordDeletes: 0,
      recordLookups: 0,
      loops: 0,
      screens: 0,
      actionCalls: 0,
      subflows: 0,
      totalElements: 0
    };

    if (!xml) return elements;

    // Count each element type
    elements.decisions = (xml.match(/<decisions>/g) || []).length;
    elements.assignments = (xml.match(/<assignments>/g) || []).length;
    elements.recordCreates = (xml.match(/<recordCreates>/g) || []).length;
    elements.recordUpdates = (xml.match(/<recordUpdates>/g) || []).length;
    elements.recordDeletes = (xml.match(/<recordDeletes>/g) || []).length;
    elements.recordLookups = (xml.match(/<recordLookups>/g) || []).length;
    elements.loops = (xml.match(/<loops>/g) || []).length;
    elements.screens = (xml.match(/<screens>/g) || []).length;
    elements.actionCalls = (xml.match(/<actionCalls>/g) || []).length;
    elements.subflows = (xml.match(/<subflows>/g) || []).length;

    elements.totalElements =
      elements.decisions +
      elements.assignments +
      elements.recordCreates +
      elements.recordUpdates +
      elements.recordDeletes +
      elements.recordLookups +
      elements.loops +
      elements.screens +
      elements.actionCalls +
      elements.subflows;

    return elements;
  }

  /**
   * Extract Flow dependencies (objects, fields)
   */
  extractFlowDependencies(xml) {
    const dependencies = {
      objects: new Set(),
      fields: new Set(),
      apexClasses: new Set()
    };

    if (!xml) return this.convertSetsToArrays(dependencies);

    // Extract object references
    const objectMatches = xml.matchAll(/<object>([A-Za-z0-9_]+)<\/object>/g);
    for (const match of objectMatches) {
      dependencies.objects.add(match[1]);
    }

    // Extract field references
    const fieldMatches = xml.matchAll(/<field>([A-Za-z0-9_]+)<\/field>/g);
    for (const match of fieldMatches) {
      dependencies.fields.add(match[1]);
    }

    // Extract Apex class invocations
    const apexMatches = xml.matchAll(/<apexClass>([A-Za-z0-9_]+)<\/apexClass>/g);
    for (const match of apexMatches) {
      dependencies.apexClasses.add(match[1]);
    }

    return this.convertSetsToArrays(dependencies);
  }

  /**
   * Convert Set objects to Arrays for storage
   */
  convertSetsToArrays(deps) {
    return {
      objects: Array.from(deps.objects),
      fields: Array.from(deps.fields),
      apexClasses: Array.from(deps.apexClasses)
    };
  }

  /**
   * Hash code for change detection
   */
  hashCode(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32bit integer
    }
    return hash.toString(16);
  }
}
