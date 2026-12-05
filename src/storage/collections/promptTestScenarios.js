/**
 * Prompt Test Scenarios Collection
 * 
 * Document store for managing JSON test scenarios used in prompt refinement.
 * Each scenario contains workflow JSON, expected XML output, and test metadata.
 */

import { BaseCollection } from '../BaseCollection.js';

export class PromptTestScenariosCollection extends BaseCollection {
  constructor(database) {
    super(database);
    this.collectionName = 'prompt_test_scenarios';
  }

  /**
   * Collection schema definition for prompt test scenarios
   */
  getCollectionSchema() {
    return {
      // Core scenario identification
      scenarioId: { type: 'string', required: true, indexed: true },
      name: { type: 'string', required: true },
      description: { type: 'string' },
      category: { type: 'string', indexed: true }, // e.g., 'basic', 'complex', 'edge-case'
      priority: { type: 'string', default: 'medium' }, // 'low', 'medium', 'high', 'critical'
      
      // Source data
      workflowJson: { type: 'object', required: true },
      sourceContext: { type: 'string' }, // Where this came from (demo, production, etc.)
      
      // Expected results
      expectedXml: { type: 'string' },
      expectedElements: { type: 'array' }, // Required XML elements
      validationRules: { type: 'array' }, // Specific validation criteria
      
      // Test execution tracking
      testResults: {
        type: 'array',
        default: [],
        schema: {
          timestamp: { type: 'date' },
          promptVersion: { type: 'string' },
          success: { type: 'boolean' },
          generatedXml: { type: 'string' },
          issues: { type: 'array' },
          executionTime: { type: 'number' },
          deploymentTest: {
            attempted: { type: 'boolean', default: false },
            success: { type: 'boolean' },
            errors: { type: 'array' }
          }
        }
      },
      
      // Refinement notes
      knownIssues: { type: 'array', default: [] },
      promptAdjustments: {
        type: 'array',
        default: [],
        schema: {
          timestamp: { type: 'date' },
          change: { type: 'string' },
          reason: { type: 'string' },
          result: { type: 'string' }
        }
      },
      
      // Metadata
      tags: { type: 'array', default: [] },
      status: { 
        type: 'string', 
        default: 'active',
        enum: ['active', 'resolved', 'deprecated', 'blocked']
      },
      
      // Timestamps
      createdAt: { type: 'date', default: () => new Date() },
      updatedAt: { type: 'date', default: () => new Date() },
      lastTestedAt: { type: 'date' }
    };
  }

  /**
   * Get collection indexes for performance
   */
  getIndexes() {
    return [
      { fields: ['scenarioId'], unique: true },
      { fields: ['category', 'priority'] },
      { fields: ['status'] },
      { fields: ['tags'] },
      { fields: ['createdAt'] },
      { fields: ['lastTestedAt'] }
    ];
  }

  /**
   * Create a new test scenario
   */
  async createScenario(scenarioData) {
    const scenario = {
      scenarioId: scenarioData.scenarioId || this.generateScenarioId(scenarioData.name),
      name: scenarioData.name,
      description: scenarioData.description,
      category: scenarioData.category || 'general',
      priority: scenarioData.priority || 'medium',
      workflowJson: scenarioData.workflowJson,
      sourceContext: scenarioData.sourceContext,
      expectedXml: scenarioData.expectedXml,
      expectedElements: scenarioData.expectedElements || [],
      validationRules: scenarioData.validationRules || [],
      tags: scenarioData.tags || [],
      knownIssues: scenarioData.knownIssues || []
    };

    return await this.create(scenario);
  }

  /**
   * Add test result to a scenario
   */
  async addTestResult(scenarioId, testResult) {
    const scenario = await this.findByScenarioId(scenarioId);
    if (!scenario) {
      throw new Error(`Scenario ${scenarioId} not found`);
    }

    const result = {
      timestamp: new Date(),
      promptVersion: testResult.promptVersion || 'unknown',
      success: testResult.success,
      generatedXml: testResult.generatedXml,
      issues: testResult.issues || [],
      executionTime: testResult.executionTime || 0,
      deploymentTest: testResult.deploymentTest || {
        attempted: false,
        success: false,
        errors: []
      }
    };

    await this.updateById(scenario._id, {
      $push: { testResults: result },
      $set: { 
        lastTestedAt: new Date(),
        updatedAt: new Date()
      }
    });

    return result;
  }

  /**
   * Record a prompt adjustment
   */
  async addPromptAdjustment(scenarioId, adjustment) {
    const adjustmentRecord = {
      timestamp: new Date(),
      change: adjustment.change,
      reason: adjustment.reason,
      result: adjustment.result
    };

    await this.updateByScenarioId(scenarioId, {
      $push: { promptAdjustments: adjustmentRecord },
      $set: { updatedAt: new Date() }
    });

    return adjustmentRecord;
  }

  /**
   * Find scenario by ID
   */
  async findByScenarioId(scenarioId) {
    return await this.findOne({ scenarioId });
  }

  /**
   * Update scenario by ID
   */
  async updateByScenarioId(scenarioId, update) {
    return await this.updateOne(
      { scenarioId }, 
      { ...update, $set: { ...update.$set, updatedAt: new Date() } }
    );
  }

  /**
   * Get scenarios by category
   */
  async findByCategory(category) {
    return await this.find({ category });
  }

  /**
   * Get scenarios by status
   */
  async findByStatus(status) {
    return await this.find({ status });
  }

  /**
   * Get scenarios by priority
   */
  async findByPriority(priority) {
    return await this.find({ priority });
  }

  /**
   * Get scenarios that need testing (haven't been tested recently)
   */
  async findScenariosNeedingTest(hoursAgo = 24) {
    const cutoff = new Date(Date.now() - (hoursAgo * 60 * 60 * 1000));
    return await this.find({
      $or: [
        { lastTestedAt: { $lt: cutoff } },
        { lastTestedAt: { $exists: false } }
      ],
      status: 'active'
    });
  }

  /**
   * Get scenarios with recent failures
   */
  async findFailingScenarios(limit = 10) {
    const scenarios = await this.find({
      status: 'active',
      'testResults.0': { $exists: true }
    });

    return scenarios
      .filter(scenario => {
        const latestResult = scenario.testResults[scenario.testResults.length - 1];
        return !latestResult.success;
      })
      .slice(0, limit);
  }

  /**
   * Get success rate statistics
   */
  async getSuccessStats() {
    const scenarios = await this.find({ status: 'active' });
    let totalTests = 0;
    let successfulTests = 0;
    let scenariosWithResults = 0;

    scenarios.forEach(scenario => {
      if (scenario.testResults && scenario.testResults.length > 0) {
        scenariosWithResults++;
        scenario.testResults.forEach(result => {
          totalTests++;
          if (result.success) {
            successfulTests++;
          }
        });
      }
    });

    return {
      totalScenarios: scenarios.length,
      scenariosWithResults,
      totalTests,
      successfulTests,
      overallSuccessRate: totalTests > 0 ? (successfulTests / totalTests * 100).toFixed(1) : 0,
      averageTestsPerScenario: scenariosWithResults > 0 ? (totalTests / scenariosWithResults).toFixed(1) : 0
    };
  }

  /**
   * Generate a unique scenario ID
   */
  generateScenarioId(name) {
    const timestamp = Date.now().toString(36);
    const cleanName = name.toLowerCase().replace(/[^a-z0-9]/g, '_').substring(0, 20);
    return `${cleanName}_${timestamp}`;
  }

  /**
   * Export scenarios for backup or sharing
   */
  async exportScenarios(query = {}) {
    const scenarios = await this.find(query);
    return {
      exportedAt: new Date().toISOString(),
      count: scenarios.length,
      scenarios
    };
  }

  /**
   * Import scenarios from backup
   */
  async importScenarios(exportData, options = {}) {
    const { overwriteExisting = false, updateTimestamps = true } = options;
    const results = { imported: 0, skipped: 0, errors: [] };

    for (const scenarioData of exportData.scenarios) {
      try {
        const existing = await this.findByScenarioId(scenarioData.scenarioId);
        
        if (existing && !overwriteExisting) {
          results.skipped++;
          continue;
        }

        if (updateTimestamps) {
          scenarioData.createdAt = new Date();
          scenarioData.updatedAt = new Date();
        }

        if (existing) {
          await this.updateByScenarioId(scenarioData.scenarioId, { $set: scenarioData });
        } else {
          await this.create(scenarioData);
        }
        
        results.imported++;
      } catch (error) {
        results.errors.push({
          scenarioId: scenarioData.scenarioId,
          error: error.message
        });
      }
    }

    return results;
  }
}