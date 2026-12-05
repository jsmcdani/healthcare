/**
 * Prompt Testing Service
 * 
 * Service for managing prompt refinement scenarios, testing, and XML generation storage
 */

import { BaseService } from './BaseService.js';
import { PromptTestScenariosCollection } from '../storage/collections/promptTestScenarios.js';
import { AppError } from '../utils/errors.js';

export class PromptTestingService extends BaseService {
  constructor() {
    super('PromptTestingService');
    this.scenarios = null;
  }

  async initialize(dependencies = {}) {
    await super.initialize(dependencies);
    
    if (!this.storage) {
      throw new AppError('Storage service required for PromptTestingService', 500, 'MISSING_DEPENDENCY');
    }

    // Initialize collection
    this.scenarios = new PromptTestScenariosCollection(this.storage.database);
    await this.scenarios.ensureCollection();
    
    this.logger.info('PromptTestingService initialized successfully');
  }

  /**
   * Create a new test scenario from JSON
   */
  async createScenario(scenarioData) {
    this.logger.info(`Creating new test scenario: ${scenarioData.name}`);
    
    const scenario = await this.scenarios.createScenario({
      name: scenarioData.name,
      description: scenarioData.description,
      category: scenarioData.category || 'demo',
      priority: scenarioData.priority || 'medium',
      workflowJson: scenarioData.workflowJson,
      sourceContext: scenarioData.sourceContext || 'manual-entry',
      expectedXml: scenarioData.expectedXml,
      expectedElements: scenarioData.expectedElements || [
        'recordUpdates', 'inputAssignments', 'filters', 'start', 'apiVersion'
      ],
      validationRules: scenarioData.validationRules || [],
      tags: scenarioData.tags || [],
      knownIssues: scenarioData.knownIssues || []
    });

    this.logger.info(`Created scenario: ${scenario.scenarioId}`);
    return scenario;
  }

  /**
   * Test a scenario and store results
   */
  async testScenario(scenarioId, options = {}) {
    const { saveGenerated = true, attemptDeployment = false } = options;
    
    this.logger.info(`Testing scenario: ${scenarioId}`);
    
    const scenario = await this.scenarios.findByScenarioId(scenarioId);
    if (!scenario) {
      throw new AppError(`Scenario ${scenarioId} not found`, 404);
    }

    const startTime = Date.now();
    const testResult = {
      success: false,
      generatedXml: null,
      issues: [],
      executionTime: 0,
      deploymentTest: {
        attempted: false,
        success: false,
        errors: []
      }
    };

    try {
      // Generate XML using current prompt template
      const xmlResult = await this.generateXmlFromScenario(scenario);
      testResult.generatedXml = xmlResult.xml;
      testResult.success = xmlResult.success;
      
      if (!xmlResult.success) {
        testResult.issues.push('XML generation failed: ' + (xmlResult.error || 'Unknown error'));
      } else {
        // Validate generated XML
        const validationResults = this.validateGeneratedXml(testResult.generatedXml, scenario);
        testResult.success = validationResults.every(v => v.passed);
        testResult.issues = validationResults.filter(v => !v.passed).map(v => v.message);
        
        // Attempt deployment if requested
        if (attemptDeployment && testResult.success) {
          const deploymentResult = await this.testDeployment(testResult.generatedXml, scenario);
          testResult.deploymentTest = deploymentResult;
          if (!deploymentResult.success) {
            testResult.success = false;
            testResult.issues.push(...deploymentResult.errors);
          }
        }
      }
      
    } catch (error) {
      testResult.issues.push('Test execution error: ' + error.message);
      this.logger.error('Test execution failed:', error);
    }
    
    testResult.executionTime = Date.now() - startTime;
    
    // Store test result
    await this.scenarios.addTestResult(scenarioId, testResult);
    
    this.logger.info(`Test completed for ${scenarioId}: ${testResult.success ? 'PASS' : 'FAIL'}`);
    return testResult;
  }

  /**
   * Generate XML from scenario using orchestrator
   */
  async generateXmlFromScenario(scenario) {
    try {
      if (!this.orchestrator) {
        throw new Error('Orchestrator not available');
      }

      const response = await this.orchestrator.processRequest({
        action: 'llm/invoke',
        data: {
          service: 'workflow-conversion',
          operation: 'generate-flow-xml',
          input: { workflowData: scenario.workflowJson }
        }
      });

      if (response.success && response.data) {
        return {
          success: true,
          xml: response.data
        };
      } else {
        return {
          success: false,
          error: response.error || 'Unknown generation error'
        };
      }
    } catch (error) {
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Validate generated XML against scenario requirements
   */
  validateGeneratedXml(xml, scenario) {
    const results = [];
    
    // Check for expected elements
    for (const element of scenario.expectedElements) {
      const passed = xml.includes(`<${element}`) || xml.includes(`<${element}>`);
      results.push({
        type: 'element_check',
        rule: `Has ${element} element`,
        passed,
        message: passed ? `✅ Contains ${element}` : `❌ Missing ${element} element`
      });
    }
    
    // Apply custom validation rules
    for (const rule of scenario.validationRules) {
      const validationResult = this.applyValidationRule(xml, rule);
      results.push(validationResult);
    }
    
    // Basic XML structure check
    const hasValidStructure = xml.includes('<?xml') && xml.includes('<Flow') && xml.includes('</Flow>');
    results.push({
      type: 'structure_check',
      rule: 'Valid XML structure',
      passed: hasValidStructure,
      message: hasValidStructure ? '✅ Valid XML structure' : '❌ Invalid XML structure'
    });
    
    return results;
  }

  /**
   * Apply individual validation rule
   */
  applyValidationRule(xml, rule) {
    switch (rule.check) {
      case 'hasFieldUpdate':
        const hasField = xml.includes(`<field>${rule.field}</field>`);
        const hasValue = rule.value ? xml.includes(`<stringValue>${rule.value}</stringValue>`) : true;
        return {
          type: 'field_update',
          rule: `Field update: ${rule.field} = ${rule.value || 'any'}`,
          passed: hasField && hasValue,
          message: (hasField && hasValue) ? 
            `✅ Field update for ${rule.field}` : 
            `❌ Missing field update for ${rule.field}${rule.value ? ` with value ${rule.value}` : ''}`
        };
        
      case 'hasTriggerCriteria':
        const hasCriteriaField = xml.includes(`<field>${rule.field}</field>`);
        const hasCriteriaOperator = xml.includes(`<operator>${rule.operator}</operator>`);
        const hasCriteriaValue = rule.value ? xml.includes(`<stringValue>${rule.value}</stringValue>`) : true;
        return {
          type: 'trigger_criteria',
          rule: `Trigger criteria: ${rule.field} ${rule.operator} ${rule.value || ''}`,
          passed: hasCriteriaField && hasCriteriaOperator && hasCriteriaValue,
          message: (hasCriteriaField && hasCriteriaOperator && hasCriteriaValue) ?
            `✅ Trigger criteria for ${rule.field}` :
            `❌ Missing trigger criteria for ${rule.field}`
        };
        
      case 'hasCorrectObject':
        return {
          type: 'object_check', 
          rule: `Correct object: ${rule.object}`,
          passed: xml.includes(`<object>${rule.object}</object>`),
          message: xml.includes(`<object>${rule.object}</object>`) ?
            `✅ Correct object ${rule.object}` :
            `❌ Missing or incorrect object reference`
        };
        
      default:
        return {
          type: 'unknown',
          rule: `Unknown rule: ${rule.check}`,
          passed: false,
          message: `❌ Unknown validation rule: ${rule.check}`
        };
    }
  }

  /**
   * Test deployment of generated XML (if FlowDeploymentService available)
   */
  async testDeployment(xml, scenario) {
    const deploymentTest = {
      attempted: true,
      success: false,
      errors: []
    };

    try {
      if (this.flowDeploymentService) {
        // Attempt actual deployment test
        // This would require a sandbox org for testing
        deploymentTest.errors.push('Deployment testing not yet implemented');
      } else {
        // Basic XML parsing test
        try {
          // Simple XML validation
          if (!xml.includes('<Flow') || !xml.includes('</Flow>')) {
            deploymentTest.errors.push('Invalid Flow XML structure');
          } else {
            deploymentTest.success = true;
          }
        } catch (error) {
          deploymentTest.errors.push('XML parsing error: ' + error.message);
        }
      }
    } catch (error) {
      deploymentTest.errors.push('Deployment test error: ' + error.message);
    }

    return deploymentTest;
  }

  /**
   * Record a prompt adjustment made for a scenario
   */
  async recordPromptAdjustment(scenarioId, adjustment) {
    await this.scenarios.addPromptAdjustment(scenarioId, adjustment);
    this.logger.info(`Recorded prompt adjustment for ${scenarioId}: ${adjustment.change}`);
  }

  /**
   * Get all scenarios
   */
  async getAllScenarios() {
    return await this.scenarios.find({});
  }

  /**
   * Get scenarios by category
   */
  async getScenariosByCategory(category) {
    return await this.scenarios.findByCategory(category);
  }

  /**
   * Get scenarios that need testing
   */
  async getScenariosNeedingTest(hoursAgo = 24) {
    return await this.scenarios.findScenariosNeedingTest(hoursAgo);
  }

  /**
   * Get failing scenarios
   */
  async getFailingScenarios(limit = 10) {
    return await this.scenarios.findFailingScenarios(limit);
  }

  /**
   * Get success statistics
   */
  async getSuccessStats() {
    return await this.scenarios.getSuccessStats();
  }

  /**
   * Run tests on all scenarios
   */
  async runAllTests(options = {}) {
    const scenarios = await this.scenarios.find({ status: 'active' });
    const results = [];
    
    this.logger.info(`Running tests on ${scenarios.length} scenarios`);
    
    for (const scenario of scenarios) {
      const result = await this.testScenario(scenario.scenarioId, options);
      results.push({
        scenarioId: scenario.scenarioId,
        name: scenario.name,
        ...result
      });
    }
    
    // Generate summary
    const summary = {
      totalTests: results.length,
      passed: results.filter(r => r.success).length,
      failed: results.filter(r => !r.success).length,
      results
    };
    
    this.logger.info(`Test run complete: ${summary.passed}/${summary.totalTests} passed`);
    return summary;
  }

  /**
   * Create scenario from demo JSON
   */
  async createFromDemoJson(name, workflowJson, expectedElements = [], validationRules = []) {
    return await this.createScenario({
      name,
      description: `Demo scenario: ${name}`,
      category: 'demo',
      priority: 'high',
      workflowJson,
      sourceContext: 'demo-refinement',
      expectedElements: expectedElements.length > 0 ? expectedElements : [
        'recordUpdates', 'inputAssignments', 'filters', 'start', 'apiVersion'
      ],
      validationRules,
      tags: ['demo', 'refinement']
    });
  }

  /**
   * Update scenario with expected XML after manual review
   */
  async updateExpectedXml(scenarioId, expectedXml) {
    await this.scenarios.updateByScenarioId(scenarioId, {
      $set: { expectedXml, updatedAt: new Date() }
    });
    this.logger.info(`Updated expected XML for scenario: ${scenarioId}`);
  }
}