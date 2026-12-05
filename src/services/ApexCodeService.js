// src/services/ApexCodeService.js - Apex Class/Trigger Discovery and Storage

import { Logger } from '../utils/logger.js';
import { AppError, ValidationError } from '../utils/errors.js';

/**
 * ApexCodeService - Discovers and stores Apex classes and triggers with actual code
 *
 * Purpose:
 * - Discover all Apex classes and triggers
 * - Fetch actual code bodies via Tooling API
 * - Scrub PII/credentials from code for security
 * - Store in ArangoDB for AI analysis
 * - Cache in Redis for performance
 *
 * Storage:
 * - ArangoDB: org_{orgId}_apex_classes, org_{orgId}_apex_triggers
 * - Redis: sf:apex:{orgId}, sf:apex:{orgId}:{classId}
 */
export class ApexCodeService {
  constructor(config = {}) {
    this.config = config;
    this.logger = new Logger('ApexCodeService');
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
      ttl: 43200, // 12 hours - code changes less frequently
      description: 'Apex code metadata changes during deployments only'
    };
  }

  async initialize() {
    this.logger.info('Initializing ApexCodeService');
    this.initialized = true;
    this.logger.info('ApexCodeService initialized successfully');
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
   * Discover all Apex classes for an org
   */
  async discoverAllApexClasses(orgId, options = {}) {
    try {
      this.logger.info('Discovering Apex classes', { orgId });

      // Check org settings for code storage
      const orgSettings = await this.getOrgSettings(orgId);
      if (!orgSettings.codeStorage.enabled) {
        this.logger.info('Code storage disabled for org - fetching metadata only', { orgId });
        return await this.discoverApexClassesMetadataOnly(orgId);
      }

      // Query ApexClass via Tooling API
      const query = `
        SELECT Id, Name, ApiVersion, Status, IsValid, LengthWithoutComments,
               CreatedDate, LastModifiedDate, CreatedBy.Name, LastModifiedBy.Name
        FROM ApexClass
        WHERE NamespacePrefix = null
        ORDER BY Name
      `;

      const salesforceContext = { orgId };
      const result = await this.salesforceService.toolingQuery(query, salesforceContext);

      if (!result || !result.records) {
        this.logger.warn('No Apex classes found', { orgId });
        return [];
      }

      this.logger.info(`Found ${result.records.length} Apex classes`, { orgId });

      // Fetch code bodies for each class
      const classesWithCode = [];
      for (const apexClass of result.records) {
        try {
          const classWithCode = await this.fetchApexClassBody(orgId, apexClass);
          classesWithCode.push(classWithCode);
        } catch (error) {
          this.logger.error(`Failed to fetch body for ${apexClass.Name}:`, error);
          // Continue with other classes
        }
      }

      // Store in database and cache
      await this.storeApexClasses(orgId, classesWithCode);

      return classesWithCode;

    } catch (error) {
      this.logger.error('Failed to discover Apex classes:', error);
      throw new AppError('Apex class discovery failed', { orgId, error: error.message });
    }
  }

  /**
   * Fetch Apex class body via Tooling API
   */
  async fetchApexClassBody(orgId, apexClass) {
    try {
      // Query ApexClass with Body field via Tooling API
      // Note: Body field only available in single-record queries
      const query = `
        SELECT Id, Name, Body, ApiVersion, Status, IsValid, LengthWithoutComments,
               Metadata, CreatedDate, LastModifiedDate
        FROM ApexClass
        WHERE Id = '${apexClass.Id}'
      `;

      const salesforceContext = { orgId };
      const result = await this.salesforceService.toolingQuery(query, salesforceContext);

      if (!result || !result.records || result.records.length === 0) {
        throw new Error(`No Apex class found with Id: ${apexClass.Id}`);
      }

      const classDetails = result.records[0];

      return {
        id: classDetails.Id,
        name: classDetails.Name,
        apiVersion: classDetails.ApiVersion,
        status: classDetails.Status,
        isValid: classDetails.IsValid,
        lengthWithoutComments: classDetails.LengthWithoutComments,
        body: classDetails.Body || '', // Actual code
        metadata: classDetails.Metadata || {},
        createdDate: apexClass.CreatedDate,
        lastModifiedDate: apexClass.LastModifiedDate,
        createdBy: apexClass.CreatedBy?.Name,
        lastModifiedBy: apexClass.LastModifiedBy?.Name
      };

    } catch (error) {
      this.logger.error(`Failed to fetch Apex class body for ${apexClass.Name}:`, error);
      throw error;
    }
  }

  /**
   * Store Apex classes with scrubbing
   */
  async storeApexClasses(orgId, apexClasses) {
    try {
      this.logger.info(`Storing ${apexClasses.length} Apex classes`, { orgId });

      for (const apexClass of apexClasses) {
        await this.storeApexClass(orgId, apexClass);
      }

      // Update cache summary
      const cacheKey = `sf:apex:${orgId}`;
      const summary = apexClasses.map(c => ({
        id: c.id,
        name: c.name,
        status: c.status,
        lineCount: c.body.split('\n').length
      }));

      await this.cache.setJSON(cacheKey, summary, this.cacheMetadata.ttl);

      this.logger.info(`Successfully stored ${apexClasses.length} Apex classes`, { orgId });

    } catch (error) {
      this.logger.error('Failed to store Apex classes:', error);
      // Don't throw - partial storage is acceptable
    }
  }

  /**
   * Store single Apex class with scrubbing
   */
  async storeApexClass(orgId, apexClass) {
    try {
      // Scrub the code for security
      const scrubbingResult = this.codeScrubbingService
        ? this.codeScrubbingService.scrubApexCode(apexClass.body, { className: apexClass.name })
        : { scrubbedCode: apexClass.body, scrubbed: false, redactions: 0, level: 'NONE' };

      // Parse code structure (safe - no PII)
      const methods = this.parseMethodSignatures(scrubbingResult.scrubbedCode);
      const dependencies = this.parseDependencies(scrubbingResult.scrubbedCode);
      const referencedObjects = this.parseObjectReferences(scrubbingResult.scrubbedCode);
      const referencedFields = this.parseFieldReferences(scrubbingResult.scrubbedCode);

      // Create document
      const document = {
        _key: `ApexClass_${apexClass.id}`,
        type: 'ApexClass',

        // Metadata
        id: apexClass.id,
        name: apexClass.name,
        apiVersion: apexClass.apiVersion,
        status: apexClass.status,
        isValid: apexClass.isValid,

        // SCRUBBED CODE (safe to store)
        body: scrubbingResult.scrubbedCode,

        // Scrubbing metadata
        scrubbing: {
          level: scrubbingResult.level,
          wasModified: scrubbingResult.scrubbed,
          redactionCount: scrubbingResult.redactions,
          scrubbedAt: new Date().toISOString()
        },

        // Code analysis (safe - no PII)
        lineCount: scrubbingResult.scrubbedCode.split('\n').length,
        lengthWithoutComments: apexClass.lengthWithoutComments,
        methods: methods,
        methodCount: methods.length,

        // Dependencies
        dependencies: dependencies,
        referencedObjects: referencedObjects,
        referencedFields: referencedFields,

        // Audit trail
        createdDate: apexClass.createdDate,
        lastModifiedDate: apexClass.lastModifiedDate,
        createdBy: apexClass.createdBy,
        lastModifiedBy: apexClass.lastModifiedBy,
        ingestedAt: new Date().toISOString(),

        // Hash for change detection (NOT the code itself)
        originalHash: this.hashCode(apexClass.body)
      };

      // Store in ArangoDB
      if (this.arango) {
        await this.arango.saveOrgDocument(orgId, 'apex_classes', document);
      }

      // Store in Redis cache
      const cacheKey = `sf:apex:${orgId}:${apexClass.id}`;
      await this.cache.setJSON(cacheKey, document, this.cacheMetadata.ttl);

      this.logger.debug(`Stored Apex class: ${apexClass.name}`, {
        scrubbed: scrubbingResult.scrubbed,
        redactions: scrubbingResult.redactions,
        methods: methods.length
      });

    } catch (error) {
      this.logger.error(`Failed to store Apex class ${apexClass.name}:`, error);
      // Don't throw - continue with other classes
    }
  }

  /**
   * Discover metadata only (when code storage is disabled)
   */
  async discoverApexClassesMetadataOnly(orgId) {
    try {
      const query = `
        SELECT Id, Name, ApiVersion, Status, IsValid, LengthWithoutComments,
               CreatedDate, LastModifiedDate
        FROM ApexClass
        WHERE NamespacePrefix = null
        ORDER BY Name
      `;

      const salesforceContext = { orgId };
      const result = await this.salesforceService.toolingQuery(query, salesforceContext);

      if (!result || !result.records) {
        return [];
      }

      // Store metadata only (NO CODE)
      const metadataRecords = result.records.map(c => ({
        _key: `ApexClass_${c.Id}`,
        type: 'ApexClass',
        id: c.Id,
        name: c.Name,
        apiVersion: c.ApiVersion,
        status: c.Status,
        isValid: c.IsValid,
        lineCount: Math.ceil(c.LengthWithoutComments / 50), // Estimate
        codeStorageDisabled: true,
        ingestedAt: new Date().toISOString()
      }));

      // Store metadata in database
      for (const record of metadataRecords) {
        if (this.arango) {
          await this.arango.saveOrgDocument(orgId, 'apex_classes', record);
        }
      }

      this.logger.info(`Stored metadata for ${metadataRecords.length} Apex classes (code storage disabled)`, { orgId });

      return metadataRecords;

    } catch (error) {
      this.logger.error('Failed to discover Apex metadata:', error);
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
   * Parse method signatures from code
   */
  parseMethodSignatures(code) {
    const methods = [];

    // Pattern: public/private/protected/global void/String/etc methodName(...)
    const methodPattern = /(public|private|protected|global)\s+(static\s+)?(void|String|Integer|Boolean|[A-Z]\w*)\s+(\w+)\s*\(/g;

    let match;
    while ((match = methodPattern.exec(code)) !== null) {
      methods.push({
        visibility: match[1],
        isStatic: !!match[2],
        returnType: match[3],
        name: match[4]
      });
    }

    return methods;
  }

  /**
   * Parse dependencies (other Apex classes referenced)
   */
  parseDependencies(code) {
    const dependencies = new Set();

    // Pattern: new ClassName(...) or ClassName.method(...)
    const classPattern = /\b([A-Z][A-Za-z0-9_]+)\s*[.(]/g;

    let match;
    while ((match = classPattern.exec(code)) !== null) {
      const className = match[1];
      // Filter out common types
      if (!['String', 'Integer', 'Boolean', 'Date', 'DateTime', 'Decimal', 'System', 'Test', 'Database'].includes(className)) {
        dependencies.add(className);
      }
    }

    return Array.from(dependencies);
  }

  /**
   * Parse object references (SObject types)
   */
  parseObjectReferences(code) {
    const objects = new Set();

    // Pattern: FROM ObjectName, SELECT ... FROM ObjectName, List<ObjectName>
    const objectPattern = /(?:FROM|List<|Map<[^,]+,)\s*([A-Z][A-Za-z0-9_]+)(?:__c)?/g;

    let match;
    while ((match = objectPattern.exec(code)) !== null) {
      objects.add(match[1]);
    }

    return Array.from(objects);
  }

  /**
   * Parse field references (Object.Field__c)
   */
  parseFieldReferences(code) {
    const fields = new Set();

    // Pattern: ObjectName.FieldName or ObjectName.Field__c
    const fieldPattern = /\b([A-Z][A-Za-z0-9_]+)\.([A-Za-z][A-Za-z0-9_]+(?:__c)?)\b/g;

    let match;
    while ((match = fieldPattern.exec(code)) !== null) {
      fields.add(`${match[1]}.${match[2]}`);
    }

    return Array.from(fields);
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

  /**
   * Discover all Apex triggers and store to org_{orgId}_apex_triggers
   */
  async discoverAllApexTriggers(orgId, options = {}) {
    try {
      this.logger.info('Discovering Apex triggers', { orgId });

      const query = `
        SELECT Id, Name, ApiVersion, Status, IsValid, LengthWithoutComments,
               TableEnumOrId, UsageBeforeInsert, UsageAfterInsert,
               UsageBeforeUpdate, UsageAfterUpdate, UsageBeforeDelete, UsageAfterDelete,
               UsageAfterUndelete, CreatedDate, LastModifiedDate
        FROM ApexTrigger
        WHERE NamespacePrefix = null
        ORDER BY Name
      `;

      const salesforceContext = { orgId };
      const result = await this.salesforceService.toolingQuery(query, salesforceContext);

      if (!result || !result.records) {
        this.logger.warn('No Apex triggers found', { orgId });
        return [];
      }

      this.logger.info(`Found ${result.records.length} Apex triggers`, { orgId });

      // Store triggers to ArangoDB org_{orgId}_apex_triggers collection
      const triggerRecords = result.records.map(t => ({
        _key: `ApexTrigger_${t.Id}`,
        type: 'ApexTrigger',
        id: t.Id,
        name: t.Name,
        Name: t.Name,  // Also store as Name for recipe compatibility
        apiVersion: t.ApiVersion,
        ApiVersion: t.ApiVersion,
        status: t.Status,
        Status: t.Status,
        isValid: t.IsValid,
        IsValid: t.IsValid,
        lengthWithoutComments: t.LengthWithoutComments,
        LengthWithoutComments: t.LengthWithoutComments,
        tableName: t.TableEnumOrId,
        TableEnumOrId: t.TableEnumOrId,
        usageBeforeInsert: t.UsageBeforeInsert,
        UsageBeforeInsert: t.UsageBeforeInsert,
        usageAfterInsert: t.UsageAfterInsert,
        UsageAfterInsert: t.UsageAfterInsert,
        usageBeforeUpdate: t.UsageBeforeUpdate,
        UsageBeforeUpdate: t.UsageBeforeUpdate,
        usageAfterUpdate: t.UsageAfterUpdate,
        UsageAfterUpdate: t.UsageAfterUpdate,
        usageBeforeDelete: t.UsageBeforeDelete,
        UsageBeforeDelete: t.UsageBeforeDelete,
        usageAfterDelete: t.UsageAfterDelete,
        UsageAfterDelete: t.UsageAfterDelete,
        usageAfterUndelete: t.UsageAfterUndelete,
        UsageAfterUndelete: t.UsageAfterUndelete,
        createdDate: t.CreatedDate,
        CreatedDate: t.CreatedDate,
        lastModifiedDate: t.LastModifiedDate,
        LastModifiedDate: t.LastModifiedDate,
        ingestedAt: new Date().toISOString()
      }));

      // Store in ArangoDB
      if (this.arango) {
        for (const record of triggerRecords) {
          try {
            await this.arango.saveOrgDocument(orgId, 'apex_triggers', record);
          } catch (saveError) {
            // Skip duplicates, log other errors
            if (saveError.errorNum !== 1210) {
              this.logger.debug(`Failed to save trigger ${record.name}:`, saveError.message);
            }
          }
        }
        this.logger.info(`Stored ${triggerRecords.length} Apex triggers to org_${orgId}_apex_triggers`);
      }

      return triggerRecords;

    } catch (error) {
      this.logger.error('Failed to discover Apex triggers:', error);
      throw new AppError('Apex trigger discovery failed', { orgId, error: error.message });
    }
  }

  /**
   * Discover code coverage for all Apex classes and triggers
   * Uses ApexCodeCoverageAggregate from Tooling API
   */
  async discoverCodeCoverage(orgId, options = {}) {
    try {
      this.logger.info('Discovering Apex code coverage', { orgId });

      // Query ApexCodeCoverageAggregate via Tooling API
      const query = `
        SELECT Id, ApexClassOrTriggerId, ApexClassOrTrigger.Name,
               NumLinesCovered, NumLinesUncovered, Coverage
        FROM ApexCodeCoverageAggregate
        ORDER BY ApexClassOrTrigger.Name
      `;

      const salesforceContext = { orgId };
      const result = await this.salesforceService.toolingQuery(query, salesforceContext);

      if (!result || !result.records) {
        this.logger.warn('No code coverage data found', { orgId });
        return [];
      }

      this.logger.info(`Found code coverage for ${result.records.length} classes/triggers`, { orgId });

      // Transform and store coverage records
      const coverageRecords = result.records.map(cov => {
        const linesCovered = cov.NumLinesCovered || 0;
        const linesUncovered = cov.NumLinesUncovered || 0;
        const totalLines = linesCovered + linesUncovered;
        const percentCovered = totalLines > 0 ? Math.round((linesCovered / totalLines) * 100) : 0;

        return {
          _key: `Coverage_${cov.ApexClassOrTriggerId}`,
          type: 'ApexCodeCoverage',
          id: cov.Id,
          apexClassOrTriggerId: cov.ApexClassOrTriggerId,
          apexClassOrTriggerName: cov.ApexClassOrTrigger?.Name || 'Unknown',
          ApexClassOrTrigger: {
            Name: cov.ApexClassOrTrigger?.Name || 'Unknown'
          },
          NumLinesCovered: linesCovered,
          NumLinesUncovered: linesUncovered,
          totalLines: totalLines,
          PercentCovered: percentCovered,
          coverageData: cov.Coverage,
          ingestedAt: new Date().toISOString()
        };
      });

      // Store in ArangoDB org_{orgId}_code_coverage collection
      if (this.arango) {
        for (const record of coverageRecords) {
          try {
            await this.arango.saveOrgDocument(orgId, 'code_coverage', record);
          } catch (saveError) {
            if (saveError.errorNum !== 1210) { // Skip duplicates
              this.logger.debug(`Failed to save coverage for ${record.apexClassOrTriggerName}:`, saveError.message);
            }
          }
        }
        this.logger.info(`Stored code coverage for ${coverageRecords.length} classes/triggers to org_${orgId}_code_coverage`);
      }

      // Cache summary
      const cacheKey = `sf:apex:coverage:${orgId}`;
      const summary = {
        totalClasses: coverageRecords.length,
        avgCoverage: coverageRecords.length > 0
          ? Math.round(coverageRecords.reduce((sum, r) => sum + r.PercentCovered, 0) / coverageRecords.length)
          : 0,
        belowThreshold: coverageRecords.filter(r => r.PercentCovered < 75).length,
        ingestedAt: new Date().toISOString()
      };
      await this.cache.setJSON(cacheKey, summary, this.cacheMetadata.ttl);

      return coverageRecords;

    } catch (error) {
      this.logger.error('Failed to discover code coverage:', error);
      throw new AppError('Code coverage discovery failed', { orgId, error: error.message });
    }
  }
}
