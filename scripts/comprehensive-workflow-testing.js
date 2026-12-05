#!/usr/bin/env node

/**
 * Comprehensive Workflow Testing Framework
 * Tests all JSON workflow data and refines prompts based on results
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class ComprehensiveWorkflowTester {
  constructor() {
    this.testResults = [];
    this.promptVersions = new Map();
    this.successRates = new Map();
    this.errorPatterns = new Map();

    // Test configuration
    this.config = {
      targetSuccessRate: 0.95, // 95% success rate
      batchSize: 10, // Test workflows in batches
      maxRetries: 3,
      timeoutMs: 30000,

      // Quality thresholds
      xmlValidationRequired: true,
      deploymentTestRequired: true,
      businessLogicValidationRequired: true
    };
  }

  /**
   * Load all workflow JSON data from database and files
   */
  async loadWorkflowData() {
    console.log('📥 Loading workflow data from all sources...');

    const sources = [
      './all-lead-workflows.json',
      './lead-interest-coalesce.json',
      './test_result.json'
    ];

    this.allWorkflows = [];

    for (const source of sources) {
      try {
        const filePath = path.join(__dirname, '..', source);
        if (fs.existsSync(filePath)) {
          const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));

          // Extract workflows based on file structure
          if (data.workflowData) {
            this.allWorkflows.push(...data.workflowData);
          } else if (data.workflowGroup) {
            this.allWorkflows.push(...data.workflowGroup);
          } else if (data.success && data.data && data.data.rules) {
            this.allWorkflows.push(...data.data.rules);
          }
        }
      } catch (error) {
        console.warn(`⚠️ Could not load ${source}:`, error.message);
      }
    }

    // Remove duplicates based on workflow ID
    const uniqueWorkflows = new Map();
    this.allWorkflows.forEach(wf => {
      const id = wf.id || wf.workflowId || wf._key;
      if (id && !uniqueWorkflows.has(id)) {
        uniqueWorkflows.set(id, wf);
      }
    });

    this.allWorkflows = Array.from(uniqueWorkflows.values());
    console.log(`✅ Loaded ${this.allWorkflows.length} unique workflows for testing`);

    return this.allWorkflows;
  }

  /**
   * Categorize workflows by complexity for targeted testing
   */
  categorizeWorkflows() {
    console.log('🔍 Categorizing workflows by complexity...');

    this.categories = {
      simple: [],
      medium: [],
      complex: [],
      unknown: []
    };

    this.allWorkflows.forEach(workflow => {
      const complexity = this.assessComplexity(workflow);
      this.categories[complexity].push(workflow);
    });

    console.log('📊 Workflow categorization:');
    Object.entries(this.categories).forEach(([category, workflows]) => {
      console.log(`  ${category}: ${workflows.length} workflows`);
    });

    return this.categories;
  }

  /**
   * Assess workflow complexity for targeted testing
   */
  assessComplexity(workflow) {
    const metadata = workflow.metadata || workflow.Metadata || {};
    const actions = metadata.actions || [];
    const criteriaItems = metadata.criteriaItems || [];

    // Complex indicators
    const hasFormula = !!metadata.formula;
    const hasMultipleActions = actions.length > 2;
    const hasTimeDependentActions = metadata.workflowTimeTriggers?.length > 0;
    const hasComplexCriteria = criteriaItems.length > 3;
    const hasBooleanFilter = !!metadata.booleanFilter;

    if (hasTimeDependentActions || (hasFormula && hasMultipleActions)) {
      return 'complex';
    }

    if (hasMultipleActions || hasComplexCriteria || hasBooleanFilter) {
      return 'medium';
    }

    if (actions.length > 0 && criteriaItems.length > 0) {
      return 'simple';
    }

    return 'unknown';
  }

  /**
   * Run comprehensive test suite on all workflows
   */
  async runComprehensiveTests() {
    console.log('🚀 Starting comprehensive workflow testing...');

    const startTime = Date.now();
    const totalWorkflows = this.allWorkflows.length;
    let successCount = 0;
    let failureCount = 0;

    // Test in batches for performance
    for (let i = 0; i < totalWorkflows; i += this.config.batchSize) {
      const batch = this.allWorkflows.slice(i, i + this.config.batchSize);
      console.log(`\n📦 Testing batch ${Math.floor(i/this.config.batchSize) + 1} (${batch.length} workflows)`);

      const batchResults = await this.testWorkflowBatch(batch);

      batchResults.forEach(result => {
        this.testResults.push(result);
        if (result.success) {
          successCount++;
        } else {
          failureCount++;
        }
      });

      // Calculate current success rate
      const currentRate = successCount / (successCount + failureCount);
      console.log(`📈 Current success rate: ${(currentRate * 100).toFixed(1)}% (${successCount}/${successCount + failureCount})`);

      // Early optimization if success rate is too low
      if ((successCount + failureCount) >= 50 && currentRate < 0.70) {
        console.log('⚡ Success rate below 70% - triggering prompt optimization...');
        await this.optimizePrompts();
      }
    }

    const finalSuccessRate = successCount / totalWorkflows;
    const duration = Date.now() - startTime;

    console.log('\n🎯 FINAL TEST RESULTS');
    console.log('='.repeat(50));
    console.log(`Total Workflows Tested: ${totalWorkflows}`);
    console.log(`Successful Transformations: ${successCount}`);
    console.log(`Failed Transformations: ${failureCount}`);
    console.log(`Success Rate: ${(finalSuccessRate * 100).toFixed(2)}%`);
    console.log(`Duration: ${(duration / 1000).toFixed(1)} seconds`);
    console.log(`Target Met: ${finalSuccessRate >= this.config.targetSuccessRate ? '✅ YES' : '❌ NO'}`);

    // Save detailed results
    await this.saveTestResults();

    return {
      totalWorkflows,
      successCount,
      failureCount,
      successRate: finalSuccessRate,
      targetMet: finalSuccessRate >= this.config.targetSuccessRate,
      duration
    };
  }

  /**
   * Test a batch of workflows
   */
  async testWorkflowBatch(workflowBatch) {
    const batchResults = [];

    for (const workflow of workflowBatch) {
      try {
        console.log(`  🔧 Testing: ${workflow.name || workflow.id}`);

        const result = await this.testSingleWorkflow(workflow);
        batchResults.push(result);

        // Progress indicator
        process.stdout.write(result.success ? '✅' : '❌');

      } catch (error) {
        console.error(`\n💥 Batch test error for ${workflow.id}:`, error.message);
        batchResults.push({
          workflowId: workflow.id,
          success: false,
          error: error.message,
          category: 'batch_error'
        });
      }
    }

    console.log(); // New line after progress indicators
    return batchResults;
  }

  /**
   * Test a single workflow transformation
   */
  async testSingleWorkflow(workflow) {
    const testResult = {
      workflowId: workflow.id || workflow.workflowId,
      workflowName: workflow.name,
      objectApiName: workflow.objectApiName,
      complexity: this.assessComplexity(workflow),
      timestamp: new Date().toISOString(),
      success: false,
      issues: [],
      validations: {},
      flowXml: null,
      deploymentResult: null
    };

    try {
      // Step 1: Transform workflow to Flow XML
      const transformResult = await this.transformWorkflowToFlow(workflow);
      testResult.flowXml = transformResult.flowXml;
      testResult.transformDuration = transformResult.duration;

      // Step 2: Validate XML structure
      const xmlValidation = this.validateFlowXml(transformResult.flowXml);
      testResult.validations.xml = xmlValidation;

      if (!xmlValidation.valid) {
        testResult.issues.push(...xmlValidation.errors);
        return testResult;
      }

      // Step 3: Validate business logic
      const businessValidation = this.validateBusinessLogic(workflow, transformResult.flowXml);
      testResult.validations.businessLogic = businessValidation;

      if (!businessValidation.valid) {
        testResult.issues.push(...businessValidation.errors);
        return testResult;
      }

      // Step 4: Test deployment (if enabled)
      if (this.config.deploymentTestRequired) {
        const deploymentResult = await this.testFlowDeployment(transformResult.flowXml);
        testResult.deploymentResult = deploymentResult;

        if (!deploymentResult.success) {
          testResult.issues.push(...deploymentResult.errors);
          return testResult;
        }
      }

      testResult.success = true;
      return testResult;

    } catch (error) {
      testResult.issues.push(`Transformation error: ${error.message}`);
      testResult.error = error.message;
      return testResult;
    }
  }

  /**
   * Transform workflow to Flow XML using current prompts
   */
  async transformWorkflowToFlow(workflow) {
    const startTime = Date.now();

    // This would call the actual transformation service
    // For now, simulate the transformation
    const mockFlowXml = `<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>59.0</apiVersion>
    <description>Converted from workflow: ${workflow.name}</description>
    <processType>AutoLaunchedFlow</processType>
    <triggerType>RecordAfterSave</triggerType>
    <object>${workflow.objectApiName}</object>
    <!-- Generated XML for ${workflow.id} -->
</Flow>`;

    return {
      flowXml: mockFlowXml,
      duration: Date.now() - startTime
    };
  }

  /**
   * Validate Flow XML structure and syntax
   */
  validateFlowXml(flowXml) {
    const validation = { valid: true, errors: [], warnings: [] };

    try {
      // Check for required elements
      const requiredElements = [
        'apiVersion', 'processType', 'triggerType'
      ];

      requiredElements.forEach(element => {
        if (!flowXml.includes(`<${element}>`)) {
          validation.errors.push(`Missing required element: ${element}`);
        }
      });

      // Check for malformed XML
      if (!flowXml.includes('<?xml') || !flowXml.includes('<Flow')) {
        validation.errors.push('Invalid XML structure');
      }

      // Check for problematic elements (from demo hacks)
      const problematicPatterns = [
        /<recordUpdates>[\s\S]*?<filterLogic>/,
        /<recordUpdates>[\s\S]*?<filters>/,
        /<recordUpdates>[\s\S]*?<object>/
      ];

      problematicPatterns.forEach((pattern, index) => {
        if (pattern.test(flowXml)) {
          validation.errors.push(`Problematic recordUpdate pattern detected: ${index + 1}`);
        }
      });

      validation.valid = validation.errors.length === 0;

    } catch (error) {
      validation.valid = false;
      validation.errors.push(`XML validation error: ${error.message}`);
    }

    return validation;
  }

  /**
   * Validate business logic preservation
   */
  validateBusinessLogic(originalWorkflow, flowXml) {
    const validation = { valid: true, errors: [], warnings: [] };

    const metadata = originalWorkflow.metadata || {};
    const actions = metadata.actions || [];
    const criteria = metadata.criteriaItems || [];

    // Check that all actions are represented
    actions.forEach(action => {
      if (action.type === 'FieldUpdate' && !flowXml.includes('recordUpdates')) {
        validation.errors.push(`Field update action not found in Flow: ${action.name}`);
      }
      if (action.type === 'WorkflowAlert' && !flowXml.includes('actionCalls')) {
        validation.errors.push(`Email alert action not found in Flow: ${action.name}`);
      }
    });

    // Check criteria preservation (basic check)
    if (criteria.length > 0 && !flowXml.includes('filters')) {
      validation.warnings.push('Original criteria may not be properly represented');
    }

    validation.valid = validation.errors.length === 0;
    return validation;
  }

  /**
   * Test Flow deployment to Salesforce (simulation)
   */
  async testFlowDeployment(flowXml) {
    // This would use the actual FlowDeploymentService
    // For now, simulate deployment testing

    return new Promise((resolve) => {
      setTimeout(() => {
        resolve({
          success: Math.random() > 0.1, // 90% success rate simulation
          errors: [],
          warnings: [],
          deploymentId: `deploy_${Date.now()}`
        });
      }, 1000);
    });
  }

  /**
   * Optimize prompts based on test results
   */
  async optimizePrompts() {
    console.log('\n🧠 Analyzing test results for prompt optimization...');

    // Analyze failure patterns
    const failureAnalysis = this.analyzeFailurePatterns();

    // Generate prompt improvements
    const promptImprovements = this.generatePromptImprovements(failureAnalysis);

    console.log('🔧 Prompt optimization suggestions:');
    promptImprovements.forEach((improvement, index) => {
      console.log(`  ${index + 1}. ${improvement}`);
    });

    // This would update the actual prompt files
    // For now, log the suggestions

    return promptImprovements;
  }

  /**
   * Analyze failure patterns to identify prompt issues
   */
  analyzeFailurePatterns() {
    const failures = this.testResults.filter(r => !r.success);
    const patterns = new Map();

    failures.forEach(failure => {
      failure.issues.forEach(issue => {
        const count = patterns.get(issue) || 0;
        patterns.set(issue, count + 1);
      });
    });

    return Array.from(patterns.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10); // Top 10 issues
  }

  /**
   * Generate prompt improvements based on failure analysis
   */
  generatePromptImprovements(failureAnalysis) {
    const improvements = [];

    failureAnalysis.forEach(([issue, count]) => {
      if (issue.includes('recordUpdate')) {
        improvements.push('Improve recordUpdates XML generation - avoid filter/filterLogic elements');
      }
      if (issue.includes('Missing required element')) {
        improvements.push('Ensure all required Flow elements are always included');
      }
      if (issue.includes('business logic')) {
        improvements.push('Better preserve original workflow criteria in Flow conditions');
      }
      if (issue.includes('deployment')) {
        improvements.push('Enhance XML syntax validation before deployment');
      }
    });

    return [...new Set(improvements)]; // Remove duplicates
  }

  /**
   * Save comprehensive test results
   */
  async saveTestResults() {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const resultsFile = `comprehensive-test-results-${timestamp}.json`;

    const resultsData = {
      timestamp: new Date().toISOString(),
      config: this.config,
      summary: {
        totalWorkflows: this.allWorkflows.length,
        successCount: this.testResults.filter(r => r.success).length,
        failureCount: this.testResults.filter(r => !r.success).length,
        successRate: this.testResults.filter(r => r.success).length / this.testResults.length
      },
      categories: Object.entries(this.categories).map(([category, workflows]) => ({
        category,
        count: workflows.length,
        successRate: this.calculateCategorySuccessRate(category)
      })),
      detailedResults: this.testResults,
      failureAnalysis: this.analyzeFailurePatterns(),
      promptOptimizations: this.generatePromptImprovements(this.analyzeFailurePatterns())
    };

    fs.writeFileSync(resultsFile, JSON.stringify(resultsData, null, 2));
    console.log(`💾 Test results saved to: ${resultsFile}`);

    return resultsFile;
  }

  /**
   * Calculate success rate for a specific category
   */
  calculateCategorySuccessRate(category) {
    const categoryWorkflows = this.categories[category];
    if (categoryWorkflows.length === 0) return 0;

    const categoryResults = this.testResults.filter(r =>
      categoryWorkflows.some(w => (w.id || w.workflowId) === r.workflowId)
    );

    const successful = categoryResults.filter(r => r.success).length;
    return successful / categoryResults.length;
  }

  /**
   * Main execution method
   */
  async run() {
    try {
      console.log('🎯 COMPREHENSIVE WORKFLOW TESTING FRAMEWORK');
      console.log('='.repeat(50));
      console.log(`Target Success Rate: ${(this.config.targetSuccessRate * 100)}%`);
      console.log(`Batch Size: ${this.config.batchSize}`);
      console.log(`Timeout: ${this.config.timeoutMs}ms\n`);

      // Load and categorize workflows
      await this.loadWorkflowData();
      this.categorizeWorkflows();

      // Run comprehensive tests
      const results = await this.runComprehensiveTests();

      // Final assessment
      if (results.targetMet) {
        console.log('\n🎉 SUCCESS! Target success rate achieved.');
      } else {
        console.log('\n⚠️ Target success rate not met. Prompt optimization needed.');
        await this.optimizePrompts();
      }

      return results;

    } catch (error) {
      console.error('💥 Testing framework error:', error);
      throw error;
    }
  }
}

// Execute if run directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const tester = new ComprehensiveWorkflowTester();
  tester.run().catch(console.error);
}

export { ComprehensiveWorkflowTester };