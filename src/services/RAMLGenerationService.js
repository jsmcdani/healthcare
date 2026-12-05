/**
 * RAML Generation Service
 * AI-powered service to generate valid RAML specifications for MuleSoft Salesforce integrations
 * Follows MuleSoft's API-led connectivity patterns: System, Process, and Experience APIs
 */

import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import * as raml from 'raml-1-parser';
import * as amf from '@api-modeling/amf-client-js';
import yaml from 'js-yaml';

export class RAMLGenerationService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('RAMLGenerationService');
    this.promptService = orchestrator?.promptService;
    this.db = orchestrator?.arango?.db;
    this.cache = orchestrator?.cache;

    // Multi-layer caching architecture
    this.cacheConfig = {
      templates: { ttl: 86400 },      // 24 hours for RAML templates
      generated: { ttl: 3600 },       // 1 hour for generated RAML
      sessions: { ttl: 7200 },        // 2 hours for session cache
      apiResponses: { ttl: 300 }      // 5 minutes for API responses
    };

    // RAML 1.0 specification rules for validation
    this.ramlSpec = {
      version: '1.0',
      requiredRoot: ['title'],
      recommendedRoot: ['version', 'baseUri', 'mediaType', 'protocols'],
      validMethods: ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'],
      builtInTypes: ['string', 'number', 'integer', 'boolean', 'date-only', 'datetime',
                     'datetime-only', 'file', 'array', 'object', 'union'],
      securitySchemes: ['OAuth 1.0', 'OAuth 2.0', 'Basic Authentication', 'Digest Authentication',
                        'Pass Through', 'x-custom']
    };

    // MuleSoft API patterns
    this.apiPatterns = {
      system: {
        name: 'System API',
        description: 'Direct access to systems of record (Salesforce, databases)',
        characteristics: ['CRUD operations', 'Direct object mapping', 'Minimal business logic']
      },
      process: {
        name: 'Process API',
        description: 'Orchestrates system APIs and implements business logic',
        characteristics: ['Composition of system APIs', 'Business rules', 'Data transformation']
      },
      experience: {
        name: 'Experience API',
        description: 'Tailored for specific consumers (mobile, web, partners)',
        characteristics: ['Consumer-specific formats', 'Aggregated data', 'Simplified interfaces']
      }
    };
  }

  async initialize() {
    this.logger.info('Initializing RAML Generation Service');

    // Ensure database collections exist
    if (this.db) {
      try {
        const collections = [
          'raml_specifications',
          'raml_templates',
          'raml_sessions',
          'raml_validations'
        ];

        for (const collection of collections) {
          try {
            await this.db.collection(collection).create();
            this.logger.info(`Created collection: ${collection}`);
          } catch (error) {
            if (error.code === 409) {
              this.logger.debug(`Collection ${collection} already exists`);
            } else {
              throw error;
            }
          }
        }
      } catch (error) {
        this.logger.error('Failed to initialize database collections', error);
      }
    }
  }

  /**
   * Generate RAML specification using AI
   * @param {Object} requirements - Integration requirements
   * @param {Object} options - Generation options
   * @returns {Object} Generated RAML and metadata
   */
  async generateRAML(requirements, options = {}) {
    this.logger.info('Generating RAML specification', {
      integrationType: requirements.integrationType,
      apiPattern: requirements.apiPattern,
      sessionId: options.sessionId
    });

    try {
      // Check session cache first
      if (options.sessionId) {
        const cached = await this.getSessionCache(options.sessionId, requirements);
        if (cached) {
          this.logger.info('Returning cached RAML from session');
          return cached;
        }
      }

      // Generate cache key for standard caching
      const cacheKey = this.generateCacheKey(requirements);

      // Check generated RAML cache
      const cachedRAML = await this.getCachedRAML(cacheKey);
      if (cachedRAML && options.useCache !== false) {
        this.logger.info('Returning cached RAML');
        return {
          ...cachedRAML,
          fromCache: true
        };
      }

      // Prepare context with RAML spec and patterns
      const context = {
        ramlSpec: this.ramlSpec,
        apiPattern: this.apiPatterns[requirements.apiPattern] || this.apiPatterns.system,
        requirements: requirements
      };

      // Get appropriate prompt template
      const promptResult = await this.promptService.getPromptForService(
        'RAMLGenerationService',
        `generate-${requirements.apiPattern || 'system'}-api`,
        'tasks',
        {
          requirements: JSON.stringify(requirements, null, 2),
          ramlSpec: JSON.stringify(this.ramlSpec, null, 2),
          apiPattern: JSON.stringify(context.apiPattern, null, 2)
        }
      );

      // Generate RAML using AI
      const generationResult = await this.orchestrator.processRequest({
        action: 'llm/invoke',
        orgId: options.orgId || 'system',
        userId: options.userId || 'system',
        body: {
          systemPrompt: promptResult.systemPrompt,
          userPrompt: promptResult.userPrompt || promptResult.prompt,
          temperature: 0.2,
          maxTokens: 8000
        }
      });

      // Parse and validate generated RAML
      const ramlContent = this.extractRAMLContent(generationResult);
      const validation = await this.validateRAML(ramlContent);

      const result = {
        raml: ramlContent,
        validation: validation,
        metadata: {
          apiPattern: requirements.apiPattern,
          integrationType: requirements.integrationType,
          generatedAt: new Date().toISOString(),
          sessionId: options.sessionId || `raml_${Date.now()}`
        }
      };

      // Cache the result
      await this.cacheRAML(result, cacheKey, options.sessionId);

      // Save to database
      await this.saveRAMLToDB(result, options);

      return result;

    } catch (error) {
      this.logger.error('Failed to generate RAML', error);
      throw new AppError('RAML generation failed: ' + error.message, 500);
    }
  }

  /**
   * Validate RAML against specification using proper RAML parser
   * @param {string} ramlContent - RAML content to validate
   * @returns {Object} Validation result
   */
  async validateRAML(ramlContent) {
    const issues = [];
    const warnings = [];

    try {
      // First, basic header validation
      if (!ramlContent.startsWith('#%RAML 1.0')) {
        issues.push('Missing or incorrect RAML version header');
      }

      // Use RAML parser for proper validation
      try {
        // Parse RAML content
        const api = await raml.loadApiSync(ramlContent, {
          rejectOnErrors: false
        });

        // Check for parsing errors
        if (api.errors && api.errors.length > 0) {
          for (const error of api.errors) {
            if (error.isWarning) {
              warnings.push(`Line ${error.line}: ${error.message}`);
            } else {
              issues.push(`Line ${error.line}: ${error.message}`);
            }
          }
        }

        // Validate required fields
        if (api.title) {
          // Title is present
        } else {
          issues.push('Missing required field: title');
        }

        if (!api.baseUri) {
          warnings.push('Missing recommended field: baseUri');
        }

        if (!api.version) {
          warnings.push('Missing recommended field: version');
        }

        // Check for resources
        if (!api.resources || api.resources.length === 0) {
          warnings.push('No resource definitions found');
        }

        // Validate security schemes
        if (api.securitySchemes && api.securitySchemes.length > 0) {
          for (const scheme of api.securitySchemes) {
            if (!scheme.name || !scheme.type) {
              issues.push(`Invalid security scheme: missing name or type`);
            }
          }
        }

        // Validate data types
        if (api.types && api.types.length > 0) {
          for (const type of api.types) {
            if (this.ramlSpec.builtInTypes.includes(type.name)) {
              issues.push(`Cannot use reserved type name: ${type.name}`);
            }
          }
        }

        return {
          valid: issues.length === 0,
          issues: issues,
          warnings: warnings,
          score: issues.length === 0 ? (warnings.length === 0 ? 100 : Math.max(60, 100 - warnings.length * 5)) : 0,
          parsedApi: api
        };

      } catch (parseError) {
        // Fallback to basic validation
        this.logger.warn('RAML parser failed, using basic validation', parseError);
        return await this.basicValidation(ramlContent);
      }

    } catch (error) {
      this.logger.error('RAML validation failed', error);
      return {
        valid: false,
        issues: ['Failed to validate RAML: ' + error.message],
        warnings: [],
        score: 0
      };
    }
  }

  /**
   * Basic RAML validation fallback
   * @private
   */
  async basicValidation(ramlContent) {
    const issues = [];
    const warnings = [];

    try {
      // Parse as YAML to check structure
      const yamlContent = yaml.load(ramlContent);

      if (!yamlContent.title) {
        issues.push('Missing required field: title');
      }

      if (!yamlContent.baseUri) {
        warnings.push('Missing recommended field: baseUri');
      }

      if (!yamlContent.version) {
        warnings.push('Missing recommended field: version');
      }

      // Check for resources (keys starting with '/')
      const hasResources = Object.keys(yamlContent).some(key => key.startsWith('/'));
      if (!hasResources) {
        warnings.push('No resource definitions found');
      }

      return {
        valid: issues.length === 0,
        issues: issues,
        warnings: warnings,
        score: issues.length === 0 ? (warnings.length === 0 ? 100 : 80) : 0
      };

    } catch (yamlError) {
      return {
        valid: false,
        issues: ['Invalid YAML structure: ' + yamlError.message],
        warnings: [],
        score: 0
      };
    }
  }

  /**
   * Refine RAML based on validation feedback
   * @param {string} ramlContent - Current RAML content
   * @param {Object} validation - Validation results
   * @param {Object} options - Refinement options
   * @returns {Object} Refined RAML
   */
  async refineRAML(ramlContent, validation, options = {}) {
    this.logger.info('Refining RAML based on validation feedback');

    try {
      // Get refinement prompt
      const promptResult = await this.promptService.getPromptForService(
        'RAMLGenerationService',
        'refine-raml',
        'auto',
        {
          currentRAML: ramlContent,
          validationIssues: JSON.stringify(validation.issues, null, 2),
          validationWarnings: JSON.stringify(validation.warnings, null, 2)
        }
      );

      // Use AI to refine
      const refinementResult = await this.orchestrator.processRequest({
        action: 'llm/invoke',
        orgId: options.orgId || 'system',
        userId: options.userId || 'system',
        body: {
          systemPrompt: promptResult.systemPrompt,
          userPrompt: promptResult.userPrompt || promptResult.prompt,
          temperature: 0.1,
          maxTokens: 8000
        }
      });

      const refinedRAML = this.extractRAMLContent(refinementResult);
      const newValidation = await this.validateRAML(refinedRAML);

      return {
        raml: refinedRAML,
        validation: newValidation,
        improvements: this.compareValidations(validation, newValidation)
      };

    } catch (error) {
      this.logger.error('Failed to refine RAML', error);
      throw new AppError('RAML refinement failed: ' + error.message, 500);
    }
  }

  /**
   * Generate Salesforce-specific RAML
   * @param {Object} sfObjects - Salesforce objects to integrate
   * @param {Object} options - Generation options
   * @returns {Object} Generated RAML
   */
  async generateSalesforceRAML(sfObjects, options = {}) {
    this.logger.info('Generating Salesforce-specific RAML', {
      objects: sfObjects.map(o => o.name),
      apiPattern: options.apiPattern || 'system'
    });

    const requirements = {
      integrationType: 'salesforce',
      apiPattern: options.apiPattern || 'system',
      objects: sfObjects,
      operations: options.operations || ['create', 'read', 'update', 'delete'],
      authentication: options.authentication || 'OAuth 2.0',
      baseUri: options.baseUri || 'https://api.salesforce.com'
    };

    return await this.generateRAML(requirements, options);
  }

  // ========== Helper Methods ==========

  extractRAMLContent(aiResponse) {
    const response = aiResponse.response || aiResponse.data || aiResponse;

    // Extract RAML content from AI response
    if (typeof response === 'string') {
      // Look for RAML content in code blocks
      const ramlMatch = response.match(/```(?:raml|yaml)?\n([\s\S]*?)```/);
      if (ramlMatch) {
        return ramlMatch[1].trim();
      }

      // Check if entire response is RAML
      if (response.includes('#%RAML')) {
        return response.trim();
      }
    }

    // Try to extract from JSON response
    if (response.raml) {
      return response.raml;
    }

    return response.toString();
  }

  generateCacheKey(requirements) {
    const key = `${requirements.integrationType}_${requirements.apiPattern}_${JSON.stringify(requirements)}`;
    return Buffer.from(key).toString('base64').substring(0, 50);
  }

  async getCachedRAML(cacheKey) {
    if (!this.cache) return null;

    try {
      const cached = await this.cache.get(`raml:${cacheKey}`);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (error) {
      this.logger.error('Cache retrieval failed', error);
    }

    return null;
  }

  async cacheRAML(result, cacheKey, sessionId) {
    if (!this.cache) return;

    try {
      // Cache in Redis
      await this.cache.setEx(
        `raml:${cacheKey}`,
        this.cacheConfig.generated.ttl,
        JSON.stringify(result)
      );

      // Cache in session if provided
      if (sessionId) {
        await this.cache.setEx(
          `raml:session:${sessionId}`,
          this.cacheConfig.sessions.ttl,
          JSON.stringify(result)
        );
      }

      this.logger.debug('RAML cached successfully');
    } catch (error) {
      this.logger.error('Failed to cache RAML', error);
    }
  }

  async getSessionCache(sessionId, requirements) {
    if (!this.cache) return null;

    try {
      const cached = await this.cache.get(`raml:session:${sessionId}`);
      if (cached) {
        const data = JSON.parse(cached);
        // Verify requirements match
        if (JSON.stringify(data.metadata.requirements) === JSON.stringify(requirements)) {
          return data;
        }
      }
    } catch (error) {
      this.logger.error('Session cache retrieval failed', error);
    }

    return null;
  }

  async saveRAMLToDB(result, options) {
    if (!this.db) return;

    try {
      const collection = this.db.collection('raml_specifications');
      await collection.save({
        ...result,
        orgId: options.orgId || 'system',
        userId: options.userId || 'system',
        createdAt: new Date().toISOString()
      });

      this.logger.debug('RAML saved to database');
    } catch (error) {
      this.logger.error('Failed to save RAML to database', error);
    }
  }

  compareValidations(oldValidation, newValidation) {
    return {
      issuesFixed: oldValidation.issues.filter(i => !newValidation.issues.includes(i)),
      warningsFixed: oldValidation.warnings.filter(w => !newValidation.warnings.includes(w)),
      scoreImprovement: newValidation.score - oldValidation.score,
      nowValid: !oldValidation.valid && newValidation.valid
    };
  }
}

export default RAMLGenerationService;