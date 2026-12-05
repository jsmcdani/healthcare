#!/usr/bin/env node

/**
 * Extract Workflow JSON from Cache
 * Extracts all cached workflow rule metadata for training and testing
 * Stores them in organized collections for the AI assistant
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import dotenv from 'dotenv';
import redis from 'redis';
import { Database } from 'arangojs';
import { Logger } from '../src/utils/logger.js';

// Setup paths
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const logger = new Logger('WorkflowCacheExtractor');

class WorkflowCacheExtractor {
  constructor() {
    this.redisClient = null;
    this.arangoDB = null;
    this.extractedWorkflows = [];
    this.stats = {
      totalKeys: 0,
      workflowRulesFound: 0,
      activeRules: 0,
      inactiveRules: 0,
      complexRules: 0,
      simpleRules: 0,
      uniqueObjects: new Set(),
      actionTypes: new Map()
    };
  }

  async initialize() {
    logger.info('Initializing Workflow Cache Extractor');

    // Connect to Redis
    this.redisClient = redis.createClient({
      url: process.env.REDIS_URL || 'redis://localhost:6379',
      password: process.env.REDIS_PASSWORD || 'servient123'
    });

    await this.redisClient.connect();
    logger.info('Connected to Redis');

    // Connect to ArangoDB
    this.arangoDB = new Database({
      url: process.env.ARANGO_URL || 'http://localhost:8529',
      databaseName: process.env.ARANGO_DATABASE || 'servient'
    });

    await this.arangoDB.useBasicAuth(
      process.env.ARANGO_USERNAME || 'root',
      process.env.ARANGO_PASSWORD || 'servient123'
    );

    logger.info('Connected to ArangoDB');

    // Ensure collections exist
    await this.ensureCollections();
  }

  /**
   * Ensure required collections exist
   */
  async ensureCollections() {
    const collections = [
      'workflow_training_data',
      'workflow_test_data',
      'workflow_metadata_catalog'
    ];

    for (const collectionName of collections) {
      const collection = this.arangoDB.collection(collectionName);
      const exists = await collection.exists();

      if (!exists) {
        await this.arangoDB.createCollection(collectionName);
        logger.info(`Created collection: ${collectionName}`);

        // Create indexes
        if (collectionName === 'workflow_training_data' || collectionName === 'workflow_test_data') {
          await collection.createIndex({
            type: 'persistent',
            fields: ['workflowId']
          });
          await collection.createIndex({
            type: 'persistent',
            fields: ['objectApiName']
          });
          await collection.createIndex({
            type: 'persistent',
            fields: ['active']
          });
          await collection.createIndex({
            type: 'persistent',
            fields: ['complexity']
          });
        }
      }
    }
  }

  /**
   * Extract workflow rules from Redis cache
   */
  async extractFromRedisCache() {
    logger.info('Starting extraction from Redis cache...');

    try {
      // Get all keys from Redis
      const keys = await this.redisClient.keys('*');
      this.stats.totalKeys = keys.length;
      logger.info(`Found ${keys.length} total keys in Redis`);

      // Filter for workflow-related keys
      const workflowKeys = keys.filter(key =>
        key.includes('workflow') ||
        key.includes('WorkflowRule') ||
        key.includes('businessService') ||
        key.includes('discovery')
      );

      logger.info(`Found ${workflowKeys.length} workflow-related keys`);

      // Extract workflow data from each key
      for (const key of workflowKeys) {
        try {
          const value = await this.redisClient.get(key);

          if (value) {
            // Try to parse as JSON
            try {
              const data = JSON.parse(value);

              // Check if this is workflow rule data
              if (this.isWorkflowRuleData(data)) {
                await this.processWorkflowData(data, key);
              } else if (Array.isArray(data)) {
                // Check if array contains workflow rules
                for (const item of data) {
                  if (this.isWorkflowRuleData(item)) {
                    await this.processWorkflowData(item, key);
                  }
                }
              } else if (data.rules && Array.isArray(data.rules)) {
                // Handle wrapped rules
                for (const rule of data.rules) {
                  if (this.isWorkflowRuleData(rule)) {
                    await this.processWorkflowData(rule, key);
                  }
                }
              }
            } catch (parseError) {
              // Not JSON, skip
              logger.debug(`Key ${key} is not JSON, skipping`);
            }
          }
        } catch (error) {
          logger.warn(`Error processing key ${key}:`, error.message);
        }
      }

      logger.info(`Extracted ${this.extractedWorkflows.length} workflow rules from cache`);

    } catch (error) {
      logger.error('Error extracting from Redis:', error);
      throw error;
    }
  }

  /**
   * Check if data looks like workflow rule data
   */
  isWorkflowRuleData(data) {
    if (!data || typeof data !== 'object') return false;

    // Check for workflow rule indicators
    const hasWorkflowIndicators =
      data.id && (
        data.triggerType ||
        data.workflowActionReferences !== undefined ||
        data.criteriaItems !== undefined ||
        data.formula !== undefined ||
        (data.metadata && data.metadata.triggerType)
      );

    const hasObjectName = data.objectApiName || data.object || data.TableEnumOrId;

    return hasWorkflowIndicators && hasObjectName;
  }

  /**
   * Process and enrich workflow data
   */
  async processWorkflowData(data, sourceKey) {
    try {
      // Normalize the workflow data structure
      const workflow = {
        // Core identification
        id: data.id || data.Id || `generated_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        name: data.name || data.Name || data.label || 'Unknown Workflow',

        // Object information
        objectApiName: data.objectApiName || data.object || data.TableEnumOrId || 'Unknown',

        // Status
        active: data.active !== undefined ? data.active : (data.metadata?.active || false),

        // Trigger configuration
        triggerType: data.triggerType || data.metadata?.triggerType || 'onCreateOrTriggeringUpdate',

        // Criteria
        criteriaItems: data.criteriaItems || data.metadata?.criteriaItems || [],
        booleanFilter: data.booleanFilter || data.metadata?.booleanFilter || null,
        formula: data.formula || data.metadata?.formula || null,

        // Actions
        workflowActionReferences: data.workflowActionReferences || data.metadata?.workflowActionReferences || data.actions || [],
        workflowTimeTriggers: data.workflowTimeTriggers || data.metadata?.workflowTimeTriggers || [],

        // Action counts
        fieldUpdates: data.fieldUpdates || 0,
        emailAlerts: data.emailAlerts || 0,
        tasks: data.tasks || 0,
        outboundMessages: data.outboundMessages || 0,

        // Metadata
        description: data.description || data.metadata?.description || '',
        createdDate: data.createdDate || data.CreatedDate,
        lastModifiedDate: data.lastModifiedDate || data.LastModifiedDate,

        // Full original data
        fullMetadata: data.metadata || {},
        originalData: data,

        // Extraction metadata
        extractedFrom: sourceKey,
        extractedAt: new Date().toISOString(),

        // Calculated complexity
        complexity: this.calculateComplexity(data)
      };

      // Count action types if available
      if (workflow.workflowActionReferences.length > 0) {
        for (const action of workflow.workflowActionReferences) {
          const actionType = action.type || action.actionType || 'Unknown';
          this.stats.actionTypes.set(actionType, (this.stats.actionTypes.get(actionType) || 0) + 1);
        }
      }

      // Update statistics
      this.stats.workflowRulesFound++;
      if (workflow.active) {
        this.stats.activeRules++;
      } else {
        this.stats.inactiveRules++;
      }

      if (workflow.complexity === 'complex') {
        this.stats.complexRules++;
      } else if (workflow.complexity === 'simple') {
        this.stats.simpleRules++;
      }

      this.stats.uniqueObjects.add(workflow.objectApiName);

      // Add to extracted workflows
      this.extractedWorkflows.push(workflow);

      logger.debug(`Processed workflow: ${workflow.name} (${workflow.objectApiName})`);

    } catch (error) {
      logger.warn(`Error processing workflow data:`, error.message);
    }
  }

  /**
   * Calculate workflow complexity
   */
  calculateComplexity(workflow) {
    let score = 0;

    // Formula complexity
    const formula = workflow.formula || workflow.metadata?.formula;
    if (formula) {
      score += 2;
      score += (formula.match(/AND|OR/g) || []).length;
      if (formula.length > 200) score += 2;
      if (formula.includes('__r.')) score += 1; // Related object reference
    }

    // Criteria complexity
    const criteriaItems = workflow.criteriaItems || workflow.metadata?.criteriaItems || [];
    score += criteriaItems.length;

    // Action complexity
    const actions = workflow.workflowActionReferences || workflow.metadata?.workflowActionReferences || [];
    score += actions.length * 2;

    // Time-based actions
    const timeTriggers = workflow.workflowTimeTriggers || workflow.metadata?.workflowTimeTriggers || [];
    score += timeTriggers.length * 3;

    if (score <= 3) return 'simple';
    if (score <= 8) return 'medium';
    return 'complex';
  }

  /**
   * Store extracted workflows in ArangoDB
   */
  async storeInArangoDB() {
    logger.info('Storing extracted workflows in ArangoDB...');

    if (this.extractedWorkflows.length === 0) {
      logger.warn('No workflows to store');
      return;
    }

    // Split data for training (80%) and testing (20%)
    const shuffled = [...this.extractedWorkflows].sort(() => Math.random() - 0.5);
    const splitIndex = Math.floor(shuffled.length * 0.8);

    const trainingData = shuffled.slice(0, splitIndex);
    const testData = shuffled.slice(splitIndex);

    // Store training data
    const trainingCollection = this.arangoDB.collection('workflow_training_data');
    for (const workflow of trainingData) {
      try {
        await trainingCollection.save({
          ...workflow,
          _key: workflow.id.replace(/[^a-zA-Z0-9]/g, '_'),
          datasetType: 'training'
        });
      } catch (error) {
        if (error.code !== 409) { // Ignore duplicate key errors
          logger.warn(`Error storing training workflow ${workflow.id}:`, error.message);
        }
      }
    }
    logger.info(`Stored ${trainingData.length} workflows in training dataset`);

    // Store test data
    const testCollection = this.arangoDB.collection('workflow_test_data');
    for (const workflow of testData) {
      try {
        await testCollection.save({
          ...workflow,
          _key: workflow.id.replace(/[^a-zA-Z0-9]/g, '_'),
          datasetType: 'test'
        });
      } catch (error) {
        if (error.code !== 409) { // Ignore duplicate key errors
          logger.warn(`Error storing test workflow ${workflow.id}:`, error.message);
        }
      }
    }
    logger.info(`Stored ${testData.length} workflows in test dataset`);

    // Store metadata catalog
    await this.storeMetadataCatalog();
  }

  /**
   * Store metadata catalog for analysis
   */
  async storeMetadataCatalog() {
    const catalogCollection = this.arangoDB.collection('workflow_metadata_catalog');

    const catalog = {
      _key: `catalog_${Date.now()}`,
      extractionDate: new Date().toISOString(),
      statistics: {
        totalWorkflows: this.extractedWorkflows.length,
        activeRules: this.stats.activeRules,
        inactiveRules: this.stats.inactiveRules,
        complexRules: this.stats.complexRules,
        mediumRules: this.extractedWorkflows.filter(w => w.complexity === 'medium').length,
        simpleRules: this.stats.simpleRules,
        uniqueObjects: Array.from(this.stats.uniqueObjects),
        objectCount: this.stats.uniqueObjects.size,
        actionTypesDistribution: Object.fromEntries(this.stats.actionTypes)
      },
      complexityDistribution: {
        simple: this.stats.simpleRules,
        medium: this.extractedWorkflows.filter(w => w.complexity === 'medium').length,
        complex: this.stats.complexRules
      },
      objectDistribution: this.getObjectDistribution(),
      triggerTypeDistribution: this.getTriggerTypeDistribution(),
      sampleWorkflows: this.extractedWorkflows.slice(0, 5).map(w => ({
        id: w.id,
        name: w.name,
        object: w.objectApiName,
        complexity: w.complexity
      }))
    };

    try {
      await catalogCollection.save(catalog);
      logger.info('Stored metadata catalog');
    } catch (error) {
      logger.warn('Error storing catalog:', error.message);
    }
  }

  /**
   * Get object distribution statistics
   */
  getObjectDistribution() {
    const distribution = {};
    for (const workflow of this.extractedWorkflows) {
      const obj = workflow.objectApiName;
      distribution[obj] = (distribution[obj] || 0) + 1;
    }
    return distribution;
  }

  /**
   * Get trigger type distribution
   */
  getTriggerTypeDistribution() {
    const distribution = {};
    for (const workflow of this.extractedWorkflows) {
      const trigger = workflow.triggerType;
      distribution[trigger] = (distribution[trigger] || 0) + 1;
    }
    return distribution;
  }

  /**
   * Export extracted workflows to JSON files
   */
  async exportToFiles() {
    logger.info('Exporting workflows to JSON files...');

    const exportDir = path.join(__dirname, '..', 'workflow-training-data');

    // Create directories
    const dirs = [
      exportDir,
      path.join(exportDir, 'training'),
      path.join(exportDir, 'test'),
      path.join(exportDir, 'by-object'),
      path.join(exportDir, 'by-complexity')
    ];

    for (const dir of dirs) {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }

    // Export all workflows
    const allWorkflowsFile = path.join(exportDir, 'all-workflows.json');
    fs.writeFileSync(allWorkflowsFile, JSON.stringify(this.extractedWorkflows, null, 2));
    logger.info(`Exported all workflows to: ${allWorkflowsFile}`);

    // Export by object
    const objectGroups = {};
    for (const workflow of this.extractedWorkflows) {
      const obj = workflow.objectApiName;
      if (!objectGroups[obj]) {
        objectGroups[obj] = [];
      }
      objectGroups[obj].push(workflow);
    }

    for (const [object, workflows] of Object.entries(objectGroups)) {
      const filename = path.join(exportDir, 'by-object', `${object.replace(/[^a-zA-Z0-9]/g, '_')}.json`);
      fs.writeFileSync(filename, JSON.stringify(workflows, null, 2));
    }
    logger.info(`Exported workflows grouped by ${Object.keys(objectGroups).length} objects`);

    // Export by complexity
    const complexityGroups = {
      simple: this.extractedWorkflows.filter(w => w.complexity === 'simple'),
      medium: this.extractedWorkflows.filter(w => w.complexity === 'medium'),
      complex: this.extractedWorkflows.filter(w => w.complexity === 'complex')
    };

    for (const [complexity, workflows] of Object.entries(complexityGroups)) {
      const filename = path.join(exportDir, 'by-complexity', `${complexity}.json`);
      fs.writeFileSync(filename, JSON.stringify(workflows, null, 2));
    }
    logger.info('Exported workflows grouped by complexity');

    // Export statistics
    const statsFile = path.join(exportDir, 'extraction-stats.json');
    fs.writeFileSync(statsFile, JSON.stringify({
      extractionDate: new Date().toISOString(),
      statistics: this.stats,
      objectDistribution: this.getObjectDistribution(),
      triggerTypeDistribution: this.getTriggerTypeDistribution()
    }, null, 2));
    logger.info(`Exported statistics to: ${statsFile}`);
  }

  /**
   * Display extraction summary
   */
  displaySummary() {
    console.log('\n' + '='.repeat(80));
    console.log('WORKFLOW CACHE EXTRACTION SUMMARY');
    console.log('='.repeat(80));
    console.log(`Total Redis Keys Scanned: ${this.stats.totalKeys}`);
    console.log(`Workflow Rules Found: ${this.stats.workflowRulesFound}`);
    console.log(`  - Active: ${this.stats.activeRules}`);
    console.log(`  - Inactive: ${this.stats.inactiveRules}`);
    console.log('\nComplexity Distribution:');
    console.log(`  - Simple: ${this.stats.simpleRules}`);
    console.log(`  - Medium: ${this.extractedWorkflows.filter(w => w.complexity === 'medium').length}`);
    console.log(`  - Complex: ${this.stats.complexRules}`);
    console.log(`\nUnique Objects: ${this.stats.uniqueObjects.size}`);
    console.log(`Objects: ${Array.from(this.stats.uniqueObjects).join(', ')}`);
    console.log('\nAction Types Found:');
    for (const [type, count] of this.stats.actionTypes.entries()) {
      console.log(`  - ${type}: ${count}`);
    }
    console.log('='.repeat(80));
  }

  /**
   * Clean up connections
   */
  async cleanup() {
    if (this.redisClient) {
      await this.redisClient.quit();
    }
    logger.info('Cleanup completed');
  }

  /**
   * Main execution method
   */
  async execute() {
    try {
      await this.initialize();
      await this.extractFromRedisCache();

      if (this.extractedWorkflows.length > 0) {
        await this.storeInArangoDB();
        await this.exportToFiles();
        this.displaySummary();
      } else {
        logger.warn('No workflows found to process');
      }

    } catch (error) {
      logger.error('Extraction failed:', error);
      throw error;
    } finally {
      await this.cleanup();
    }
  }
}

// CLI execution
if (import.meta.url === `file://${process.argv[1]}`) {
  const extractor = new WorkflowCacheExtractor();

  console.log('Starting Workflow Cache Extraction...\n');

  extractor.execute()
    .then(() => {
      console.log('\n✅ Extraction completed successfully!');
      process.exit(0);
    })
    .catch(error => {
      console.error('\n❌ Extraction failed:', error.message);
      process.exit(1);
    });
}

export default WorkflowCacheExtractor;