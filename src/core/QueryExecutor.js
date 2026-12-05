// src/core/QueryExecutor.js - Executes AI-generated query instructions against cache

import { Logger } from '../utils/logger.js';

/**
 * QueryExecutor - Executes structured query instructions from AI decisions
 * 
 * This class bridges the gap between AI-generated query instructions
 * and actual cache/database operations.
 */
export class QueryExecutor {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('QueryExecutor');
    this.redisClient = orchestrator.redisClient;
  }

  /**
   * Execute query with cache-first and ArangoDB fallback
   * @param {Object} decision - LLM decision JSON with cacheQuery and fallbackQuery
   * @param {Object} context - Context with orgId
   * @returns {Object} Query results
   */
  async execute(decision, context) {
    const { orgId } = context;

    this.logger.info('🔄 Executing query decision', {
      decisionType: decision.decisionType,
      hasCacheQuery: !!decision.cacheQuery,
      hasFallbackQuery: !!decision.fallbackQuery,
      orgId
    });

    try {
      let result = null;
      let dataSource = null;

      // STEP 1: Try cache query first (if provided)
      if (decision.cacheQuery) {
        this.logger.info('📦 Trying cache query first', decision.cacheQuery);
        result = await this.executeCacheQuery(decision.cacheQuery, orgId);

        if (result !== null && result !== undefined) {
          this.logger.info('✅ Cache hit!', { result });
          dataSource = 'cache';
        } else {
          this.logger.info('❌ Cache miss - will try fallback');
        }
      }

      // STEP 2: If cache failed, try fallback query (ArangoDB)
      if (result === null && decision.fallbackQuery) {
        this.logger.info('🗄️  Executing ArangoDB fallback query', decision.fallbackQuery);
        result = await this.executeFallbackQuery(decision.fallbackQuery, orgId);
        dataSource = 'arangodb';
        this.logger.info('✅ ArangoDB query succeeded', { result });
      }

      // STEP 3: Apply response template
      const response = this.applyTemplate(decision.responseTemplate, { count: result });

      return {
        success: true,
        response,
        dataSource,
        rawResult: result,
        suggestions: decision.suggestions || []
      };

    } catch (error) {
      this.logger.error('❌ Query execution failed', {
        error: error.message,
        stack: error.stack,
        decision
      });

      return {
        success: false,
        response: `Query failed: ${error.message}`,
        error: error.message
      };
    }
  }

  /**
   * Execute cache query (Redis)
   */
  async executeCacheQuery(cacheQuery, orgId) {
    const { redisKey, field, operation } = cacheQuery;

    // Replace {orgId} in key
    const key = redisKey.replace('{orgId}', orgId);

    this.logger.info('📦 Getting from Redis', { key, field });

    // Get from cache
    const cacheService = this.orchestrator.cacheService;
    if (!cacheService) {
      this.logger.warn('⚠️  No cache service available');
      return null;
    }

    const cacheData = await cacheService.get(key);
    if (!cacheData) {
      this.logger.info('❌ Cache key not found', { key });
      return null;
    }

    this.logger.info('✅ Found cache data', { key, hasData: !!cacheData });

    // Extract field
    if (operation === 'get_field' && field) {
      const value = this.getNestedValue(cacheData, field);
      this.logger.info('📊 Extracted field from cache', { field, value });
      return value;
    }

    return cacheData;
  }

  /**
   * Execute fallback query (ArangoDB)
   */
  async executeFallbackQuery(fallbackQuery, orgId) {
    const { type, collection, aql, bindVars } = fallbackQuery;

    if (type !== 'arangodb_query') {
      throw new Error(`Unknown fallback query type: ${type}`);
    }

    this.logger.info('🗄️  Executing ArangoDB query', { collection, aql });

    // Get ArangoDB from orchestrator
    const metadataGraph = this.orchestrator.metadataGraph;
    if (!metadataGraph || !metadataGraph.db) {
      throw new Error('ArangoDB MetadataGraph service not available');
    }

    const db = metadataGraph.db;

    // Build bind vars
    const bindVarValues = {};
    if (bindVars && bindVars.includes('orgId')) {
      bindVarValues.orgId = orgId;
    }

    this.logger.info('🔍 Running AQL query', { aql, bindVars: bindVarValues });

    // Execute query
    const cursor = await db.query(aql, bindVarValues);
    const result = await cursor.next();

    this.logger.info('✅ ArangoDB query result', { result });

    return result;
  }

  /**
   * Main execution entry point
   * @param {Object} aiDecision - The AI's query decision JSON
   * @param {string} orgId - Organization ID for cache key construction
   * @returns {Object} Query results
   */
  async executeQuery(aiDecision, orgId) {
    this.logger.info('Executing AI query decision', {
      decisionType: aiDecision.decisionType,
      cacheToQuery: aiDecision.cacheToQuery,
      orgId
    });

    try {
      const operation = aiDecision.operation;
      let result;

      // Haven Layer operations don't need Redis cache - they call APIs directly
      if (operation.type === 'haven_api_call' || operation.type === 'haven_metadata_query') {
        result = await this.executeHavenOperation(operation, orgId);
      } else {
        // Redis cache operations (existing workflow logic)
        const redisKey = aiDecision.redisKey?.replace('{orgId}', orgId);

        // Get cache data
        const cacheData = await this.getCacheData(redisKey);
        if (!cacheData) {
          return {
            success: false,
            error: 'Cache not found',
            key: redisKey
          };
        }

        // Execute based on operation type

      switch (operation.type) {
        case 'get_fields':
          result = await this.executeGetFields(cacheData, operation);
          break;
          
        case 'process_array':
          result = await this.executeArrayProcessing(cacheData, operation);
          break;
          
        case 'filter_and_analyze':
          result = await this.executeFilterAnalysis(cacheData, operation);
          break;
          
        case 'multi_field':
          result = await this.executeMultiField(cacheData, operation);
          break;
          
        case 'index_lookup':
          result = await this.executeIndexLookup(cacheData, operation);
          break;
          
        case 'cross_object_analysis':
          result = await this.executeCrossObjectAnalysis(cacheData, operation);
          break;

        case 'object_comparison':
          result = await this.executeObjectComparison(cacheData, operation);
          break;

        case 'get_full_rule':
          result = await this.getFullRule(cacheData, operation);
          break;

        case 'return_full_cache':
          result = cacheData;
          break;

        default:
          throw new Error(`Unknown operation type: ${operation.type}`);
      }
      } // Close else block for Redis cache operations

      // Apply response template if provided
      if (aiDecision.responseTemplate) {
        return {
          success: true,
          results: result,
          formattedResponse: this.applyTemplate(aiDecision.responseTemplate, result)
        };
      }

      return {
        success: true,
        results: result
      };

    } catch (error) {
      this.logger.error('Query execution failed', {
        error: error.message,
        decisionType: aiDecision.decisionType
      });
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Get cache data from Redis
   */
  async getCacheData(redisKey) {
    if (!this.redisClient) {
      throw new Error('Redis client not available');
    }

    const data = await this.redisClient.get(redisKey);
    return data ? JSON.parse(data) : null;
  }

  /**
   * Execute simple field retrieval with calculations
   */
  async executeGetFields(cacheData, operation) {
    const result = {};
    
    // Get requested fields
    if (operation.fields) {
      operation.fields.forEach(field => {
        result[field] = this.getNestedValue(cacheData, field);
      });
    }
    
    // Perform calculations
    if (operation.calculations) {
      operation.calculations.forEach(calc => {
        result[calc.field] = this.evaluateFormula(calc.formula, result);
      });
    }
    
    return result;
  }

  /**
   * Execute array processing (groupBy, aggregations, etc.)
   */
  async executeArrayProcessing(cacheData, operation) {
    const source = this.getNestedValue(cacheData, operation.source);
    if (!Array.isArray(source)) {
      throw new Error(`Source ${operation.source} is not an array`);
    }

    const aggregation = operation.aggregation;
    if (!aggregation) return source;

    // Group by field if specified
    const grouped = {};
    if (aggregation.groupBy) {
      source.forEach(item => {
        const key = this.getNestedValue(item, aggregation.groupBy);
        if (!grouped[key]) {
          grouped[key] = [];
        }
        grouped[key].push(item);
      });
    } else {
      grouped['all'] = source;
    }

    // Calculate aggregations
    const results = [];
    for (const [groupKey, items] of Object.entries(grouped)) {
      const groupResult = {
        [aggregation.groupBy || 'group']: groupKey,
        count: items.length
      };

      if (aggregation.calculations) {
        aggregation.calculations.forEach(calc => {
          switch (calc) {
            case 'count':
              groupResult.count = items.length;
              break;
            case 'countActive':
              groupResult.activeCount = items.filter(i => i.active === true).length;
              break;
            case 'countInactive':
              groupResult.inactiveCount = items.filter(i => i.active !== true).length;
              break;
            case 'sumActions':
              groupResult.totalActions = items.reduce((sum, item) => {
                const actions = item.Metadata?.actions?.length || 0;
                return sum + actions;
              }, 0);
              break;
          }
        });
      }

      results.push(groupResult);
    }

    // Sort if specified
    if (aggregation.sort) {
      results.sort((a, b) => {
        const aVal = a[aggregation.sort.by];
        const bVal = b[aggregation.sort.by];
        return aggregation.sort.order === 'desc' ? bVal - aVal : aVal - bVal;
      });
    }

    // Limit if specified
    if (aggregation.limit) {
      return results.slice(0, aggregation.limit);
    }

    return results;
  }

  /**
   * Execute filter and analysis operations
   */
  async executeFilterAnalysis(cacheData, operation) {
    const source = this.getNestedValue(cacheData, operation.source);
    if (!Array.isArray(source)) {
      throw new Error(`Source ${operation.source} is not an array`);
    }

    // Apply filter
    let filtered = source;
    if (operation.filter) {
      filtered = source.filter(item => {
        const value = this.getNestedValue(item, operation.filter.field);
        return this.evaluateCondition(value, operation.filter.operator, operation.filter.value);
      });
    }

    // Analyze if specified
    if (operation.analyze) {
      const analysis = {
        count: filtered.length,
        items: []
      };

      if (operation.analyze.extractFields) {
        analysis.items = filtered.map(item => {
          const extracted = {};
          operation.analyze.extractFields.forEach(field => {
            extracted[field] = this.getNestedValue(item, field);
          });
          return extracted;
        });
      }

      if (operation.analyze.calculateComplexity) {
        analysis.complexityScores = filtered.map(item => ({
          id: item.id,
          name: item.name,
          complexity: this.calculateComplexity(item)
        }));
      }

      return analysis;
    }

    return filtered;
  }

  /**
   * Execute multi-field operations with array operations
   */
  async executeMultiField(cacheData, operation) {
    const result = {};

    // Get basic fields
    if (operation.fields) {
      operation.fields.forEach(field => {
        result[field] = this.getNestedValue(cacheData, field);
      });
    }

    // Execute array operations
    if (operation.arrayOperations) {
      for (const arrayOp of operation.arrayOperations) {
        const source = this.getNestedValue(cacheData, arrayOp.source);
        if (!Array.isArray(source)) continue;

        switch (arrayOp.operation) {
          case 'unique_count':
            const uniqueValues = new Set(source.map(item => 
              this.getNestedValue(item, arrayOp.field)
            ));
            result[arrayOp.resultName] = uniqueValues.size;
            break;

          case 'sum':
            result[arrayOp.resultName] = source.reduce((sum, item) => {
              const value = this.getNestedValue(item, arrayOp.field);
              return sum + (typeof value === 'number' ? value : 0);
            }, 0);
            break;

          case 'average':
            const total = source.reduce((sum, item) => {
              const value = this.getNestedValue(item, arrayOp.field);
              return sum + (typeof value === 'number' ? value : 0);
            }, 0);
            result[arrayOp.resultName] = source.length > 0 ? total / source.length : 0;
            break;
        }
      }
    }

    // Perform calculations
    if (operation.calculations) {
      operation.calculations.forEach(calc => {
        const value = this.evaluateFormula(calc.formula, result);
        result[calc.field] = calc.precision !== undefined ? 
          Math.round(value * Math.pow(10, calc.precision)) / Math.pow(10, calc.precision) :
          value;
      });
    }

    return result;
  }

  /**
   * Execute index-based lookup (requires indexes in cache)
   */
  async executeIndexLookup(cacheData, operation) {
    const { indexType, lookupValue } = operation;
    
    // Check if indexes exist
    if (!cacheData.indexes) {
      throw new Error('Cache does not have indexes for lookup operations');
    }

    let result;
    switch (indexType) {
      case 'byId':
        if (!cacheData.indexes.byId) {
          throw new Error('No byId index available');
        }
        const indexEntry = cacheData.indexes.byId[lookupValue];
        if (indexEntry && typeof indexEntry.arrayIndex === 'number') {
          const rule = cacheData.rules[indexEntry.arrayIndex];
          // Add computed fields for template replacement
          result = this.addComputedFields(rule);
        }
        break;

      case 'byName':
        if (!cacheData.indexes.byName) {
          throw new Error('No byName index available');
        }
        const nameEntries = cacheData.indexes.byName[lookupValue];
        if (nameEntries && nameEntries.length > 0) {
          result = nameEntries.map(entry => 
            cacheData.rules[entry.arrayIndex]
          );
        }
        break;

      case 'byObject':
        if (!cacheData.objectBreakdown) {
          throw new Error('No object breakdown available');
        }
        result = cacheData.objectBreakdown[lookupValue];
        break;

      default:
        throw new Error(`Unknown index type: ${indexType}`);
    }

    return result || null;
  }

  /**
   * Helper: Get nested value from object using dot notation
   */
  getNestedValue(obj, path) {
    if (!path) return obj;
    
    const parts = path.split('.');
    let current = obj;
    
    for (const part of parts) {
      // Handle array notation like actions[0] or actions.length
      if (part.includes('[')) {
        const [arrayName, indexPart] = part.split('[');
        const index = parseInt(indexPart.replace(']', ''));
        current = current[arrayName];
        if (Array.isArray(current) && !isNaN(index)) {
          current = current[index];
        }
      } else if (part === 'length' && Array.isArray(current)) {
        return current.length;
      } else {
        current = current?.[part];
      }
      
      if (current === undefined) return undefined;
    }
    
    return current;
  }

  /**
   * Helper: Evaluate a condition
   */
  evaluateCondition(value, operator, compareValue) {
    switch (operator) {
      case 'equals':
        return value === compareValue;
      case 'notEquals':
        return value !== compareValue;
      case 'contains':
        return String(value).includes(compareValue);
      case 'greaterThan':
        return value > compareValue;
      case 'lessThan':
        return value < compareValue;
      case 'in':
        return Array.isArray(compareValue) && compareValue.includes(value);
      case 'exists':
        return value !== undefined && value !== null;
      default:
        return false;
    }
  }

  /**
   * Helper: Evaluate a formula with variables
   */
  evaluateFormula(formula, variables) {
    // Simple formula evaluation (replace with proper parser if needed)
    let result = formula;
    Object.keys(variables).forEach(key => {
      const value = variables[key] || 0;
      result = result.replace(new RegExp(key, 'g'), value);
    });
    
    try {
      // Safe evaluation for simple math
      return Function('"use strict"; return (' + result + ')')();
    } catch (e) {
      this.logger.warn('Formula evaluation failed', { formula, error: e.message });
      return 0;
    }
  }

  /**
   * Helper: Calculate complexity score for a rule
   */
  calculateComplexity(rule) {
    let score = 0;
    
    // Actions contribute to complexity
    score += (rule.Metadata?.actions?.length || 0) * 2;
    
    // Criteria items add complexity
    score += (rule.Metadata?.criteriaItems?.length || 0);
    
    // Time triggers add significant complexity
    score += (rule.Metadata?.workflowTimeTriggers?.length || 0) * 3;
    
    // Formula-based rules are complex
    if (rule.Metadata?.formula) {
      score += 5;
    }
    
    return score;
  }

  /**
   * Helper: Apply template with variable substitution
   */
  applyTemplate(template, data) {
    let result = template;
    
    // Handle object data
    if (typeof data === 'object' && !Array.isArray(data)) {
      Object.keys(data).forEach(key => {
        const value = data[key];
        // Handle nested objects by converting to string
        const displayValue = typeof value === 'object' ? JSON.stringify(value) : value;
        result = result.replace(new RegExp(`{${key}}`, 'g'), displayValue);
      });
    }
    
    // Handle array results
    if (Array.isArray(data)) {
      result = result.replace('{results}', JSON.stringify(data, null, 2));
    }
    
    return result;
  }

  /**
   * Execute cross-object analysis operations
   */
  async executeCrossObjectAnalysis(cacheData, operation) {
    const objects = operation.objects || [];
    const analysis = operation.analysis || 'summary';
    const filter = operation.filter || 'all'; // 'all', 'active', 'inactive'
    
    const results = {};
    
    // Collect data from each specified object
    for (const objectName of objects) {
      const objectIndex = cacheData.indexes?.byObject?.[objectName];
      if (objectIndex) {
        const rules = objectIndex[filter] || objectIndex.all || [];
        
        results[objectName] = {
          count: rules.length,
          rules: rules,
          // Get full rule details from main rules array
          details: rules.map(r => {
            const rule = cacheData.rules[r.arrayIndex];
            return {
              id: rule.id,
              name: rule.name,
              active: rule.active,
              actionCount: rule.Metadata?.actions?.length || 0,
              triggerType: rule.Metadata?.triggerType,
              hasTimeBasedActions: rule.Metadata?.workflowTimeTriggers?.length > 0
            };
          })
        };
      } else {
        results[objectName] = { count: 0, rules: [], details: [] };
      }
    }
    
    // Perform analysis based on type
    switch (analysis) {
      case 'complexity':
        return this.analyzeComplexity(results);
      case 'comparison':
        return this.compareObjects(results);
      case 'patterns':
        return this.analyzePatterns(results);
      default:
        return results;
    }
  }

  /**
   * Execute object comparison operations
   */
  async executeObjectComparison(cacheData, operation) {
    const objects = operation.objects || [];
    const metrics = operation.metrics || ['count', 'complexity', 'activity'];
    
    const comparison = {};
    
    for (const objectName of objects) {
      const objectIndex = cacheData.indexes?.byObject?.[objectName];
      if (objectIndex) {
        comparison[objectName] = {};
        
        if (metrics.includes('count')) {
          comparison[objectName].totalRules = objectIndex.all?.length || 0;
          comparison[objectName].activeRules = objectIndex.active?.length || 0;
          comparison[objectName].inactiveRules = objectIndex.inactive?.length || 0;
        }
        
        if (metrics.includes('complexity')) {
          const complexityScore = this.calculateObjectComplexity(objectIndex, cacheData);
          comparison[objectName].complexityScore = complexityScore;
          comparison[objectName].complexityLevel = complexityScore > 50 ? 'High' : complexityScore > 20 ? 'Medium' : 'Low';
        }
        
        if (metrics.includes('activity')) {
          comparison[objectName].activityRatio = objectIndex.all?.length > 0 ? 
            (objectIndex.active?.length || 0) / objectIndex.all.length : 0;
        }
      }
    }
    
    return comparison;
  }

  /**
   * Calculate complexity score for an object
   */
  calculateObjectComplexity(objectIndex, cacheData) {
    if (!objectIndex.all?.length) return 0;
    
    let totalComplexity = 0;
    
    objectIndex.all.forEach(ruleRef => {
      const rule = cacheData.rules[ruleRef.arrayIndex];
      if (rule) {
        // Base complexity factors
        const actionCount = rule.Metadata?.actions?.length || 0;
        const criteriaCount = rule.Metadata?.criteriaItems?.length || 0;
        const hasFormula = rule.Metadata?.formula ? 10 : 0;
        const hasTimeBasedActions = rule.Metadata?.workflowTimeTriggers?.length > 0 ? 15 : 0;
        const hasBooleanFilter = rule.Metadata?.booleanFilter ? 5 : 0;
        
        totalComplexity += actionCount + criteriaCount + hasFormula + hasTimeBasedActions + hasBooleanFilter;
      }
    });
    
    return Math.round(totalComplexity / objectIndex.all.length);
  }

  /**
   * Analyze complexity patterns across objects
   */
  analyzeComplexity(results) {
    const analysis = {
      objects: {},
      insights: [],
      recommendations: []
    };
    
    Object.keys(results).forEach(objectName => {
      const data = results[objectName];
      const avgComplexity = data.details.length > 0 ? 
        data.details.reduce((sum, rule) => sum + (rule.actionCount || 0), 0) / data.details.length : 0;
      
      analysis.objects[objectName] = {
        ruleCount: data.count,
        averageComplexity: Math.round(avgComplexity * 100) / 100,
        complexityLevel: avgComplexity > 3 ? 'High' : avgComplexity > 1 ? 'Medium' : 'Low',
        mostComplexRule: data.details.reduce((max, rule) => 
          (rule.actionCount || 0) > (max.actionCount || 0) ? rule : max, data.details[0] || null)
      };
      
      // Generate insights
      if (avgComplexity > 3) {
        analysis.insights.push(`${objectName} has high complexity rules (avg ${Math.round(avgComplexity)} actions per rule)`);
        analysis.recommendations.push(`Consider simplifying ${objectName} workflows or converting to Flow`);
      }
    });
    
    return analysis;
  }

  /**
   * Compare objects for patterns and similarities
   */
  compareObjects(results) {
    const comparison = {
      summary: {},
      patterns: [],
      similarities: []
    };
    
    const objectNames = Object.keys(results);
    
    // Basic comparison
    objectNames.forEach(objectName => {
      const data = results[objectName];
      comparison.summary[objectName] = {
        ruleCount: data.count,
        activePercentage: data.count > 0 ? Math.round((data.details.filter(r => r.active).length / data.count) * 100) : 0,
        avgActions: data.count > 0 ? Math.round(data.details.reduce((sum, r) => sum + (r.actionCount || 0), 0) / data.count) : 0
      };
    });
    
    // Find patterns
    if (objectNames.length > 1) {
      const avgRuleCounts = objectNames.map(obj => results[obj].count);
      const maxRules = Math.max(...avgRuleCounts);
      const minRules = Math.min(...avgRuleCounts);
      
      if (maxRules > minRules * 3) {
        const heaviest = objectNames[avgRuleCounts.indexOf(maxRules)];
        const lightest = objectNames[avgRuleCounts.indexOf(minRules)];
        comparison.patterns.push(`${heaviest} has significantly more workflow rules (${maxRules}) than ${lightest} (${minRules})`);
      }
    }
    
    return comparison;
  }

  /**
   * Analyze patterns across multiple objects
   */
  analyzePatterns(results) {
    const patterns = {
      triggerTypes: {},
      actionTypes: {},
      commonPatterns: [],
      recommendations: []
    };
    
    Object.keys(results).forEach(objectName => {
      const data = results[objectName];
      
      data.details.forEach(rule => {
        // Track trigger types
        const triggerType = rule.triggerType || 'unknown';
        if (!patterns.triggerTypes[triggerType]) {
          patterns.triggerTypes[triggerType] = {};
        }
        if (!patterns.triggerTypes[triggerType][objectName]) {
          patterns.triggerTypes[triggerType][objectName] = 0;
        }
        patterns.triggerTypes[triggerType][objectName]++;
      });
    });
    
    return patterns;
  }

  /**
   * Get full rule details from individual rule cache
   */
  /**
   * Helper: Add computed fields to a rule object
   */
  addComputedFields(rule) {
    if (!rule) return rule;
    
    const computedFields = {
      actionCount: rule.Metadata?.actions?.length || rule.actions?.length || 0,
      criteriaCount: rule.Metadata?.criteriaItems?.length || 0,
      hasFormula: !!rule.Metadata?.formula,
      hasTimeBasedActions: (rule.Metadata?.workflowTimeTriggers?.length || 0) > 0,
      triggerType: rule.Metadata?.triggerType || rule.triggerType || 'unknown'
    };
    
    return {
      ...rule,
      ...computedFields
    };
  }

  async getFullRule(cacheData, operation) {
    // For individual rule cache, the cache data IS the rule
    const rule = cacheData;

    // Calculate common computed fields
    const computedFields = {
      actionCount: rule.Metadata?.actions?.length || rule.actions?.length || 0,
      criteriaCount: rule.Metadata?.criteriaItems?.length || 0,
      hasFormula: !!rule.Metadata?.formula,
      hasTimeBasedActions: (rule.Metadata?.workflowTimeTriggers?.length || 0) > 0,
      triggerType: rule.Metadata?.triggerType || rule.triggerType || 'unknown'
    };

    // If specific fields requested, extract only those
    if (operation.fields && Array.isArray(operation.fields)) {
      const result = {};
      operation.fields.forEach(field => {
        if (rule.hasOwnProperty(field)) {
          result[field] = rule[field];
        } else if (computedFields.hasOwnProperty(field)) {
          result[field] = computedFields[field];
        }
      });

      // Always include computed fields for templates
      Object.assign(result, computedFields);

      return result;
    }

    // Return full rule with all computed fields
    return {
      ...rule,
      ...computedFields
    };
  }

  /**
   * Execute Haven Layer operations (API calls to technical debt analysis)
   * @param {Object} operation - Haven operation definition
   * @param {string} orgId - Organization ID
   * @returns {Object} Haven API results
   */
  async executeHavenOperation(operation, orgId) {
    this.logger.info('Executing Haven operation', {
      type: operation.type,
      endpoint: operation.apiEndpoint || 'metadata_query'
    });

    try {
      if (operation.type === 'haven_api_call') {
        // Direct API call to Haven endpoints
        return await this.executeHavenApiCall(operation, orgId);
      } else if (operation.type === 'haven_metadata_query') {
        // ArangoDB metadata query
        return await this.executeHavenMetadataQuery(operation, orgId);
      }

      throw new Error(`Unknown Haven operation type: ${operation.type}`);
    } catch (error) {
      this.logger.error('Haven operation failed', {
        error: error.message,
        operation: operation.type
      });
      throw error;
    }
  }

  /**
   * Execute Haven API call (technical debt endpoints)
   */
  async executeHavenApiCall(operation, orgId) {
    const { apiEndpoint, params, extractFields } = operation;

    this.logger.info('Calling Haven API', { endpoint: apiEndpoint, params, orgId });

    // Route to appropriate technical debt service method
    let data;
    const techDebtService = this.orchestrator.technicalDebtAnalysisService;

    if (!techDebtService) {
      throw new Error('TechnicalDebtAnalysisService not available');
    }

    // Map API endpoints to service methods
    switch (apiEndpoint) {
      case '/api/technical-debt/haven-status':
        data = await techDebtService.checkHavenLayerStatus(orgId);
        break;

      case '/api/technical-debt/summary':
        data = await techDebtService.analyzeTechnicalDebt(orgId);
        break;

      case '/api/technical-debt/brittle-components':
        data = await techDebtService.findBrittleComponents(orgId, params);
        break;

      case '/api/technical-debt/field-sprawl':
        data = await techDebtService.analyzeFieldSprawl(orgId, params);
        break;

      case '/api/technical-debt/orphaned-fields':
        const maxResults = params?.maxResults || 50;
        data = await techDebtService.findOrphanedFields(orgId, maxResults);
        break;

      case '/api/technical-debt/complex-formulas':
        const minComplexity = params?.minComplexity || 3;
        data = await techDebtService.analyzeComplexFormulas(orgId, minComplexity);
        break;

      case '/api/technical-debt/high-coupling':
        const threshold = params?.threshold || 10;
        data = await techDebtService.findHighCouplingComponents(orgId, threshold);
        break;

      case '/api/technical-debt/circular-dependencies':
        data = await techDebtService.findCircularDependencies(orgId);
        break;

      case '/api/technical-debt/consolidation-opportunities':
        data = await techDebtService.findConsolidationOpportunities(orgId);
        break;

      case '/api/technical-debt/analyze':
        data = await techDebtService.analyzeTechnicalDebt(orgId);
        break;

      default:
        throw new Error(`Unknown Haven API endpoint: ${apiEndpoint}`);
    }

    // Extract specific fields if requested
    if (extractFields && Array.isArray(extractFields)) {
      if (Array.isArray(data)) {
        return data.map(item => {
          const extracted = {};
          extractFields.forEach(field => {
            extracted[field] = this.getNestedValue(item, field);
          });
          return extracted;
        });
      } else if (typeof data === 'object') {
        const extracted = {};
        extractFields.forEach(field => {
          extracted[field] = this.getNestedValue(data, field);
        });
        return extracted;
      }
    }

    return data;
  }

  /**
   * Execute Haven metadata query (ArangoDB)
   */
  async executeHavenMetadataQuery(operation, orgId) {
    const { collection, filters, operation: queryOp } = operation;

    this.logger.info('Executing Haven metadata query', {
      collection,
      filters,
      operation: queryOp
    });

    // Call through orchestrator to Haven Layer service
    const response = await this.orchestrator.processRequest({
      action: 'haven/metadata-query',
      orgId: orgId,
      body: {
        collection,
        filters,
        operation: queryOp
      }
    });

    if (!response.success) {
      throw new Error(`Haven metadata query failed: ${response.error}`);
    }

    return response.data || response.result || response;
  }
}

export default QueryExecutor;