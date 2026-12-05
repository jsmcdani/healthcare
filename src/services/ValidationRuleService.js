// src/services/ValidationRuleService.js - Validation Rule Discovery and Storage

import { Logger } from '../utils/logger.js';
import { AppError, ValidationError } from '../utils/errors.js';

/**
 * ValidationRuleService - Discovers and stores Validation Rules with actual formulas
 *
 * Purpose:
 * - Discover all Validation Rules
 * - Fetch actual formulas via Salesforce API
 * - Scrub PII/credentials from formulas for security
 * - Store in ArangoDB for AI analysis
 * - Cache in Redis for performance
 *
 * Storage:
 * - ArangoDB: org_{orgId}_validation_rules
 * - Redis: sf:validation_rules:{orgId}, sf:validation_rules:{orgId}:{ruleId}
 */
export class ValidationRuleService {
  constructor(config = {}) {
    this.config = config;
    this.logger = new Logger('ValidationRuleService');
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
      ttl: 43200, // 12 hours - validation rules change during deployments only
      description: 'Validation rule formulas change during deployments only'
    };
  }

  async initialize() {
    this.logger.info('Initializing ValidationRuleService');
    this.initialized = true;
    this.logger.info('ValidationRuleService initialized successfully');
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
   * Discover all Validation Rules for an org
   */
  async discoverAllValidationRules(orgId, options = {}) {
    try {
      this.logger.info('Discovering Validation Rules', { orgId });

      // Check org settings for code storage
      const orgSettings = await this.getOrgSettings(orgId);
      if (!orgSettings.codeStorage.enabled) {
        this.logger.info('Code storage disabled for org - fetching metadata only', { orgId });
        return await this.discoverValidationRulesMetadataOnly(orgId);
      }

      // Query ValidationRule via Tooling API
      const query = `
        SELECT Id, ValidationName, EntityDefinition.QualifiedApiName,
               Active, Description, ErrorDisplayField, ErrorMessage,
               CreatedDate, LastModifiedDate, CreatedBy.Name, LastModifiedBy.Name
        FROM ValidationRule
        WHERE NamespacePrefix = null
        ORDER BY EntityDefinition.QualifiedApiName, ValidationName
      `;

      const salesforceContext = { orgId };
      const result = await this.salesforceService.toolingQuery(query, salesforceContext);

      if (!result || !result.records) {
        this.logger.warn('No Validation Rules found', { orgId });
        return [];
      }

      this.logger.info(`Found ${result.records.length} Validation Rules`, { orgId });

      // Fetch formulas for each validation rule
      const rulesWithFormulas = [];
      for (const rule of result.records) {
        try {
          const ruleWithFormula = await this.fetchValidationRuleFormula(orgId, rule);
          rulesWithFormulas.push(ruleWithFormula);
        } catch (error) {
          this.logger.error(`Failed to fetch formula for ${rule.ValidationName}:`, error);
          // Continue with other rules
        }
      }

      // Store in database and cache
      await this.storeValidationRules(orgId, rulesWithFormulas);

      return rulesWithFormulas;

    } catch (error) {
      this.logger.error('Failed to discover Validation Rules:', error);
      throw new AppError('Validation Rule discovery failed', { orgId, error: error.message });
    }
  }

  /**
   * Fetch Validation Rule formula via Tooling API
   */
  async fetchValidationRuleFormula(orgId, rule) {
    try {
      // Query ValidationRule with Metadata to get formula
      const query = `
        SELECT Id, ValidationName, Metadata
        FROM ValidationRule
        WHERE Id = '${rule.Id}'
      `;

      const salesforceContext = { orgId };
      const result = await this.salesforceService.toolingQuery(query, salesforceContext);

      if (!result || !result.records || result.records.length === 0) {
        throw new Error(`No Validation Rule found with Id: ${rule.Id}`);
      }

      const ruleDetails = result.records[0];
      const metadata = ruleDetails.Metadata || {};

      // Extract formula from metadata
      const errorConditionFormula = metadata.errorConditionFormula || '';

      // Parse field references
      const referencedFields = this.parseFieldReferences(errorConditionFormula);
      const complexity = this.analyzeFormulaComplexity(errorConditionFormula);

      return {
        id: rule.Id,
        validationName: rule.ValidationName,
        objectType: rule.EntityDefinition?.QualifiedApiName,
        active: rule.Active,
        description: rule.Description,
        errorDisplayField: rule.ErrorDisplayField,
        errorMessage: rule.ErrorMessage,
        errorConditionFormula: errorConditionFormula, // ACTUAL FORMULA
        referencedFields: referencedFields,
        complexity: complexity,
        createdDate: rule.CreatedDate,
        lastModifiedDate: rule.LastModifiedDate,
        createdBy: rule.CreatedBy?.Name,
        lastModifiedBy: rule.LastModifiedBy?.Name
      };

    } catch (error) {
      this.logger.error(`Failed to fetch validation rule formula for ${rule.ValidationName}:`, error);
      throw error;
    }
  }

  /**
   * Store Validation Rules with scrubbing
   */
  async storeValidationRules(orgId, rules) {
    try {
      this.logger.info(`Storing ${rules.length} Validation Rules`, { orgId });

      for (const rule of rules) {
        await this.storeValidationRule(orgId, rule);
      }

      // Update cache summary
      const cacheKey = `sf:validation_rules:${orgId}`;
      const summary = rules.map(r => ({
        id: r.id,
        validationName: r.validationName,
        objectType: r.objectType,
        active: r.active,
        complexity: r.complexity.level
      }));

      await this.cache.setJSON(cacheKey, summary, this.cacheMetadata.ttl);

      this.logger.info(`Successfully stored ${rules.length} Validation Rules`, { orgId });

    } catch (error) {
      this.logger.error('Failed to store Validation Rules:', error);
      // Don't throw - partial storage is acceptable
    }
  }

  /**
   * Store single Validation Rule with scrubbing
   */
  async storeValidationRule(orgId, rule) {
    try {
      // Scrub the formula for security
      const scrubbingResult = this.codeScrubbingService
        ? this.codeScrubbingService.scrubFormula(rule.errorConditionFormula, { ruleName: rule.validationName })
        : { scrubbedFormula: rule.errorConditionFormula, scrubbed: false, redactions: 0, level: 'NONE' };

      // Create document
      const document = {
        _key: `ValidationRule_${rule.id}`,
        type: 'ValidationRule',

        // Metadata
        id: rule.id,
        validationName: rule.validationName,
        objectType: rule.objectType,
        active: rule.active,
        description: rule.description,
        errorDisplayField: rule.errorDisplayField,
        errorMessage: rule.errorMessage,

        // SCRUBBED FORMULA (safe to store)
        errorConditionFormula: scrubbingResult.scrubbedFormula,

        // Scrubbing metadata
        scrubbing: {
          level: scrubbingResult.level,
          wasModified: scrubbingResult.scrubbed,
          redactionCount: scrubbingResult.redactions,
          scrubbedAt: new Date().toISOString()
        },

        // Formula analysis (safe - no PII)
        referencedFields: rule.referencedFields,
        complexity: rule.complexity,

        // Audit trail
        createdDate: rule.createdDate,
        lastModifiedDate: rule.lastModifiedDate,
        createdBy: rule.createdBy,
        lastModifiedBy: rule.lastModifiedBy,
        ingestedAt: new Date().toISOString(),

        // Hash for change detection (NOT the formula itself)
        originalHash: this.hashCode(rule.errorConditionFormula)
      };

      // Store in ArangoDB
      if (this.arango) {
        await this.arango.saveOrgDocument(orgId, 'validation_rules', document);
      }

      // Store in Redis cache
      const cacheKey = `sf:validation_rules:${orgId}:${rule.id}`;
      await this.cache.setJSON(cacheKey, document, this.cacheMetadata.ttl);

      this.logger.debug(`Stored Validation Rule: ${rule.validationName}`, {
        scrubbed: scrubbingResult.scrubbed,
        redactions: scrubbingResult.redactions,
        complexity: rule.complexity.level
      });

    } catch (error) {
      this.logger.error(`Failed to store Validation Rule ${rule.validationName}:`, error);
      // Don't throw - continue with other rules
    }
  }

  /**
   * Discover metadata only (when code storage is disabled)
   */
  async discoverValidationRulesMetadataOnly(orgId) {
    try {
      const query = `
        SELECT Id, ValidationName, EntityDefinition.QualifiedApiName,
               Active, Description, ErrorDisplayField, ErrorMessage,
               CreatedDate, LastModifiedDate
        FROM ValidationRule
        WHERE NamespacePrefix = null
        ORDER BY EntityDefinition.QualifiedApiName, ValidationName
      `;

      const salesforceContext = { orgId };
      const result = await this.salesforceService.toolingQuery(query, salesforceContext);

      if (!result || !result.records) {
        return [];
      }

      // Store metadata only (NO FORMULAS)
      const metadataRecords = result.records.map(r => ({
        _key: `ValidationRule_${r.Id}`,
        type: 'ValidationRule',
        id: r.Id,
        validationName: r.ValidationName,
        objectType: r.EntityDefinition?.QualifiedApiName,
        active: r.Active,
        description: r.Description,
        errorDisplayField: r.ErrorDisplayField,
        errorMessage: r.ErrorMessage,
        codeStorageDisabled: true,
        ingestedAt: new Date().toISOString()
      }));

      // Store metadata in database
      for (const record of metadataRecords) {
        if (this.arango) {
          await this.arango.saveOrgDocument(orgId, 'validation_rules', record);
        }
      }

      this.logger.info(`Stored metadata for ${metadataRecords.length} Validation Rules (code storage disabled)`, { orgId });

      return metadataRecords;

    } catch (error) {
      this.logger.error('Failed to discover Validation Rule metadata:', error);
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
   * Parse field references from formula
   */
  parseFieldReferences(formula) {
    const fields = new Set();

    if (!formula) return [];

    // Pattern 1: Direct field references (FieldName__c, FieldName)
    const fieldPattern = /\b([A-Z][A-Za-z0-9_]*(?:__c)?)\b/g;
    let match;
    while ((match = fieldPattern.exec(formula)) !== null) {
      const fieldName = match[1];
      // Filter out common functions/keywords
      if (!this.isFormulaKeyword(fieldName)) {
        fields.add(fieldName);
      }
    }

    // Pattern 2: Cross-object references (Account.Name, Contact.Email)
    const crossObjPattern = /\b([A-Z][A-Za-z0-9_]*)\\.([A-Z][A-Za-z0-9_]*(?:__c)?)\b/g;
    while ((match = crossObjPattern.exec(formula)) !== null) {
      fields.add(`${match[1]}.${match[2]}`);
    }

    return Array.from(fields);
  }

  /**
   * Check if token is a formula keyword/function
   */
  isFormulaKeyword(token) {
    const keywords = [
      'AND', 'OR', 'NOT', 'IF', 'ISBLANK', 'ISNULL', 'ISNUMBER', 'ISCHANGED',
      'CONTAINS', 'BEGINS', 'TEXT', 'VALUE', 'DATE', 'DATEVALUE', 'TODAY',
      'NOW', 'YEAR', 'MONTH', 'DAY', 'MOD', 'ROUND', 'FLOOR', 'CEILING',
      'ABS', 'SQRT', 'LN', 'LOG', 'EXP', 'MAX', 'MIN', 'CASE', 'PRIORVALUE',
      'ISPICKVAL', 'TRUE', 'FALSE', 'BLANKVALUE', 'NULLVALUE', 'BR', 'IMAGE',
      'HYPERLINK', 'INCLUDE', 'VLOOKUP', 'GETRECORDIDS', 'REGEX'
    ];

    return keywords.includes(token.toUpperCase());
  }

  /**
   * Analyze formula complexity
   */
  analyzeFormulaComplexity(formula) {
    if (!formula) {
      return { level: 'empty', score: 0, factors: [] };
    }

    let score = 0;
    const factors = [];

    // Count logical operators
    const andCount = (formula.match(/\bAND\b/gi) || []).length;
    const orCount = (formula.match(/\bOR\b/gi) || []).length;
    score += (andCount + orCount) * 2;
    if (andCount + orCount > 0) {
      factors.push(`${andCount + orCount} logical operators`);
    }

    // Count nested functions
    const nestedDepth = this.getNestedDepth(formula);
    score += nestedDepth * 3;
    if (nestedDepth > 1) {
      factors.push(`${nestedDepth} levels of nesting`);
    }

    // Count field references
    const fieldCount = this.parseFieldReferences(formula).length;
    score += fieldCount;
    if (fieldCount > 0) {
      factors.push(`${fieldCount} field references`);
    }

    // Determine complexity level
    let level = 'simple';
    if (score > 20) level = 'very_complex';
    else if (score > 10) level = 'complex';
    else if (score > 5) level = 'moderate';

    return { level, score, factors };
  }

  /**
   * Get maximum nesting depth of formula
   */
  getNestedDepth(formula) {
    let maxDepth = 0;
    let currentDepth = 0;

    for (let i = 0; i < formula.length; i++) {
      if (formula[i] === '(') {
        currentDepth++;
        if (currentDepth > maxDepth) {
          maxDepth = currentDepth;
        }
      } else if (formula[i] === ')') {
        currentDepth--;
      }
    }

    return maxDepth;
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
