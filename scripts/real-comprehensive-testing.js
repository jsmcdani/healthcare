#!/usr/bin/env node

/**
 * REAL Comprehensive Workflow Testing - 95% Success Rate Goal
 *
 * This script:
 * 1. Uses the actual running Servient orchestrator
 * 2. Tests all 234 workflows via MCP workflow_transform
 * 3. Stores ALL results in database
 * 4. Takes 43+ minutes to complete properly
 * 5. Provides real-time progress and saves to DB after each test
 */

import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function getOrgIdFromRegistry() {
  try {
    const response = await fetch('http://localhost:3001/api/org/context');
    const data = await response.json();
    if (data.success && data.data?.orgId) return data.data.orgId;
  } catch (e) { /* ignore */ }
  return null;
}

class RealComprehensiveTester {
  constructor() {
    this.results = {
      totalWorkflows: 0,
      successCount: 0,
      failureCount: 0,
      testResults: [],
      successRate: 0,
      startTime: null,
      endTime: null,
      estimatedCompletion: null
    };

    this.config = {
      targetSuccessRate: 0.95,
      batchSize: 5, // Conservative batch size for DB writes
      saveToDatabase: true,
      realTimeProgress: true
    };

    this.authToken = null;
    this.orgId = null; // Loaded in authenticate
    this.apiBaseUrl = 'http://localhost:3001';
    this.adminCredentials = {
      username: 'admin@servient.com',
      password: 'admin123'
    };

    this.allWorkflows = [];
    this.currentBatch = 0;
    this.totalBatches = 0;
  }

  async authenticate() {
    console.log('🔐 Authenticating with Servient server...');

    // Load org from registry
    this.orgId = process.argv[2] || await getOrgIdFromRegistry();
    if (!this.orgId) {
      throw new Error('No org ID provided. Pass org ID as argument or configure an org in the registry.');
    }
    console.log(`📋 Using org: ${this.orgId}`);

    try {
      const response = await axios.post(`${this.apiBaseUrl}/api/auth/login`, this.adminCredentials);

      if (response.data.success && response.data.token) {
        this.authToken = response.data.token;
        console.log('✅ Authentication successful');
      } else {
        throw new Error('Authentication failed: No token received');
      }
    } catch (error) {
      console.error('❌ Authentication failed:', error.response?.data || error.message);
      throw error;
    }
  }

  async loadAllWorkflowData() {
    console.log('📥 Loading complete workflow dataset...');

    const allWorkflows = [];

    // Source 1: Lead workflows (38 samples)
    try {
      const leadData = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'all-lead-workflows.json'), 'utf8'));
      const leadWorkflows = leadData.workflowData || [];
      console.log(`✅ Loaded ${leadWorkflows.length} lead workflows`);
      allWorkflows.push(...leadWorkflows);
    } catch (error) {
      console.warn('⚠️ Could not load lead workflows:', error.message);
    }

    // Source 2: Training data (229 samples)
    try {
      const trainingPath = path.join(__dirname, '..', 'extracted-workflow-data', 'training-data-2025-09-15T23-07-41-166Z.json');
      const trainingData = JSON.parse(fs.readFileSync(trainingPath, 'utf8'));
      console.log(`✅ Loaded ${trainingData.length} training workflows`);
      allWorkflows.push(...trainingData.map(item => item.json || item));
    } catch (error) {
      console.warn('⚠️ Could not load training workflows:', error.message);
    }

    // Filter for actionable workflows (active ones)
    this.allWorkflows = allWorkflows.filter(workflow => {
      return workflow && workflow.active === true && workflow.metadata;
    });

    console.log(`📊 Combined workflow data:`);
    console.log(`  - Total loaded: ${allWorkflows.length}`);
    console.log(`  - Actionable workflows: ${this.allWorkflows.length}`);
    console.log(`  - Actionable rate: ${(this.allWorkflows.length / allWorkflows.length * 100).toFixed(1)}%`);

    this.results.totalWorkflows = this.allWorkflows.length;
    this.totalBatches = Math.ceil(this.allWorkflows.length / this.config.batchSize);

    return this.allWorkflows;
  }

  async transformWorkflowToFlow(workflow) {
    const headers = {
      'Authorization': `Bearer ${this.authToken}`,
      'Content-Type': 'application/json',
      'X-Org-Id': this.orgId
    };

    const requestPayload = {
      action: 'workflow_transform',
      orgId: this.orgId,
      userId: 'admin',
      body: {
        workflow: workflow,
        options: { validateOnly: false }
      }
    };

    try {
      // Use MCP integration like the successful September 2nd test
      const response = await axios.post(`${this.apiBaseUrl}/api/mcp/request`, requestPayload, { headers });

      if (response.data.success) {
        // Check for nested response structure
        const flowXml = response.data.data?.data?.flowXml ||
                       response.data.data?.flowXml ||
                       response.data.flowXml;

        return {
          flowXml: flowXml,
          success: true,
          complexity: this.assessWorkflowComplexity(workflow),
          duration: response.data.duration || 0,
          transformationData: response.data.data?.data || response.data.data,
          promptSent: response.data.data?.promptSent || response.data.promptSent || 'MCP_INTERNAL_PROMPT',
          llmResponse: response.data.data?.llmResponse || response.data.llmResponse || flowXml
        };
      } else {
        throw new Error('MCP transformation failed: ' + response.data.message);
      }
    } catch (error) {
      throw new Error('Transformation failed: ' + (error.response?.data?.message || error.message));
    }
  }

  assessWorkflowComplexity(workflow) {
    const actions = workflow.metadata?.actions || [];
    const criteriaItems = workflow.metadata?.criteriaItems || [];
    const hasFormula = !!workflow.metadata?.formula;
    const hasBooleanFilter = !!workflow.metadata?.booleanFilter;

    if (actions.length > 3 || hasFormula || hasBooleanFilter) return 'complex';
    if (actions.length > 1 || criteriaItems.length > 2) return 'medium';
    return 'simple';
  }

  async testSingleWorkflow(workflow, index) {
    const testResult = {
      workflowId: workflow.id || workflow.workflowId,
      workflowName: workflow.name,
      objectApiName: workflow.objectApiName,
      complexity: this.assessWorkflowComplexity(workflow),
      success: false,
      issues: [],
      flowXml: null,
      validationResults: null,
      testDuration: 0,
      timestamp: new Date().toISOString(),
      workflowJson: workflow,
      promptSent: null
    };

    const startTime = Date.now();

    try {
      console.log(`    🔄 [${index + 1}/${this.results.totalWorkflows}] Testing: ${workflow.name}`);

      // Transform workflow to Flow
      const transformResult = await this.transformWorkflowToFlow(workflow);
      testResult.flowXml = transformResult.flowXml;
      testResult.transformationData = transformResult.transformationData;
      testResult.promptSent = transformResult.promptSent || 'MCP_INTERNAL_PROMPT';

      // Validate the generated Flow XML
      const validation = this.validateFlowXml(transformResult.flowXml);
      testResult.validationResults = validation;

      if (validation.valid) {
        // Validate business logic preservation
        const businessValidation = this.validateBusinessLogic(workflow, transformResult.flowXml);

        if (businessValidation.valid) {
          testResult.success = true;
          console.log(`    ✅ SUCCESS: ${workflow.name}`);
        } else {
          testResult.issues.push(...businessValidation.errors);
          console.log(`    ❌ BUSINESS LOGIC FAIL: ${workflow.name}`);
        }
      } else {
        testResult.issues.push(...validation.errors);
        console.log(`    ❌ XML VALIDATION FAIL: ${workflow.name}`);
      }

    } catch (error) {
      testResult.issues.push('Transformation failed: ' + error.message);
      console.log(`    ❌ TRANSFORM FAIL: ${workflow.name} - ${error.message}`);
    }

    testResult.testDuration = Date.now() - startTime;
    return testResult;
  }

  validateFlowXml(flowXml) {
    if (!flowXml || typeof flowXml !== 'string') {
      return { valid: false, errors: ['No Flow XML generated'] };
    }

    const errors = [];

    // Check for basic XML structure
    if (!flowXml.includes('<?xml')) {
      errors.push('Missing XML declaration');
    }

    if (!flowXml.includes('<Flow xmlns=')) {
      errors.push('Missing Flow namespace declaration');
    }

    // Check for required Flow elements
    const requiredElements = ['apiVersion', 'status', 'processType'];
    for (const element of requiredElements) {
      if (!flowXml.includes(`<${element}>`)) {
        errors.push(`Missing required element: ${element}`);
      }
    }

    return {
      valid: errors.length === 0,
      errors: errors
    };
  }

  validateBusinessLogic(workflow, flowXml) {
    // Simplified business logic validation
    const errors = [];

    // Check if criteria are preserved
    const criteriaItems = workflow.metadata?.criteriaItems || [];
    if (criteriaItems.length > 0 && !flowXml.includes('<filters>')) {
      errors.push('Workflow criteria not preserved in Flow filters');
    }

    // Check if actions are preserved (both FieldUpdate and Alert types)
    const actions = workflow.metadata?.actions || [];
    if (actions.length > 0) {
      const hasRecordUpdates = flowXml.includes('<recordUpdates>');
      const hasActionCalls = flowXml.includes('<actionCalls>');

      if (!hasRecordUpdates && !hasActionCalls) {
        errors.push('Workflow actions not preserved in Flow elements');
      }
    }

    return {
      valid: errors.length === 0,
      errors: errors
    };
  }

  async saveResultsToDatabase(batchResults) {
    if (!this.config.saveToDatabase) return;

    try {
      const headers = {
        'Authorization': `Bearer ${this.authToken}`,
        'Content-Type': 'application/json'
      };

      // Save batch results to prompt testing scenarios for tracking
      for (const result of batchResults) {
        await axios.post(`${this.apiBaseUrl}/api/prompt-testing/scenarios`, {
          name: `Workflow_Test_${result.workflowId}`,
          description: `Comprehensive test for workflow: ${result.workflowName}`,
          category: 'comprehensive-testing',
          priority: result.complexity === 'complex' ? 'high' : 'medium',
          workflowJson: result.workflowJson,
          promptSent: result.promptSent || 'N/A',
          xmlGenerated: result.flowXml || '',
          success: result.success,
          issues: result.issues || [],
          testDuration: result.testDuration,
          timestamp: result.timestamp
        }, { headers });
      }

      console.log(`    📝 Saved ${batchResults.length} results to database`);

    } catch (error) {
      console.warn(`    ⚠️ Failed to save to database: ${error.message}`);
    }
  }

  async runComprehensiveTesting() {
    console.log('\n🚀 Starting REAL comprehensive workflow-to-Flow testing...');
    console.log(`🎯 Target success rate: ${(this.config.targetSuccessRate * 100)}%`);
    console.log(`📊 Testing ${this.allWorkflows.length} workflows in ${this.totalBatches} batches`);
    console.log(`⏱️ Estimated duration: ${Math.ceil(this.allWorkflows.length * 11 / 60)} minutes\n`);

    this.results.startTime = new Date().toISOString();

    // Test in batches
    for (let i = 0; i < this.allWorkflows.length; i += this.config.batchSize) {
      const batch = this.allWorkflows.slice(i, i + this.config.batchSize);
      this.currentBatch = Math.floor(i / this.config.batchSize) + 1;

      console.log(`📦 Testing batch ${this.currentBatch}/${this.totalBatches} (${batch.length} workflows)`);
      const batchStartTime = Date.now();

      const batchResults = [];
      for (let j = 0; j < batch.length; j++) {
        const workflow = batch[j];
        const testResult = await this.testSingleWorkflow(workflow, i + j);
        batchResults.push(testResult);

        if (testResult.success) {
          this.results.successCount++;
        } else {
          this.results.failureCount++;
        }
      }

      // Save batch results to database
      await this.saveResultsToDatabase(batchResults);
      this.results.testResults.push(...batchResults);

      // Calculate and display progress
      const batchDuration = (Date.now() - batchStartTime) / 1000;
      const currentSuccessRate = this.results.successCount / (this.results.successCount + this.results.failureCount);
      const remainingWorkflows = this.allWorkflows.length - (i + batch.length);
      const estimatedRemainingTime = Math.ceil(remainingWorkflows * 11 / 60);

      console.log(`📈 Batch ${this.currentBatch} completed in ${batchDuration.toFixed(1)}s`);
      console.log(`📊 Progress: ${this.results.successCount}/${this.results.successCount + this.results.failureCount} success (${(currentSuccessRate * 100).toFixed(1)}%)`);
      console.log(`⏱️ Estimated time remaining: ${estimatedRemainingTime} minutes\n`);

      // Small delay between batches to avoid overwhelming the system
      await new Promise(resolve => setTimeout(resolve, 1000));
    }

    this.results.endTime = new Date().toISOString();
    this.results.successRate = this.results.successCount / this.results.totalWorkflows;

    return this.results;
  }

  generateFinalReport() {
    const report = {
      testSummary: {
        totalWorkflows: this.results.totalWorkflows,
        successCount: this.results.successCount,
        failureCount: this.results.failureCount,
        successRate: this.results.successRate,
        targetMet: this.results.successRate >= this.config.targetSuccessRate
      },
      timing: {
        startTime: this.results.startTime,
        endTime: this.results.endTime,
        duration: new Date(this.results.endTime) - new Date(this.results.startTime)
      },
      complexityBreakdown: {},
      failureAnalysis: {
        commonIssues: [],
        failedWorkflows: this.results.testResults.filter(r => !r.success)
      }
    };

    // Analyze by complexity
    for (const result of this.results.testResults) {
      if (!report.complexityBreakdown[result.complexity]) {
        report.complexityBreakdown[result.complexity] = { total: 0, success: 0 };
      }
      report.complexityBreakdown[result.complexity].total++;
      if (result.success) {
        report.complexityBreakdown[result.complexity].success++;
      }
    }

    return report;
  }

  async run() {
    try {
      console.log('🎯 REAL COMPREHENSIVE WORKFLOW-TO-FLOW TESTING');
      console.log('='.repeat(80));
      console.log(`Target Success Rate: ${(this.config.targetSuccessRate * 100)}%`);
      console.log(`Database Storage: ${this.config.saveToDatabase ? 'ENABLED' : 'DISABLED'}`);
      console.log(`Real-time Progress: ${this.config.realTimeProgress ? 'ENABLED' : 'DISABLED'}`);
      console.log('='.repeat(80));

      // Authenticate first
      await this.authenticate();

      // Load all workflow data
      await this.loadAllWorkflowData();

      // Run comprehensive testing
      const results = await this.runComprehensiveTesting();

      // Generate final report
      const report = this.generateFinalReport();

      console.log('\n' + '='.repeat(80));
      console.log('🎉 TESTING COMPLETED!');
      console.log('='.repeat(80));
      console.log(`✅ Total Workflows: ${report.testSummary.totalWorkflows}`);
      console.log(`✅ Successful: ${report.testSummary.successCount}`);
      console.log(`❌ Failed: ${report.testSummary.failureCount}`);
      console.log(`📈 Success Rate: ${(report.testSummary.successRate * 100).toFixed(2)}%`);
      console.log(`🎯 Target Met: ${report.testSummary.targetMet ? 'YES ✅' : 'NO ❌'}`);
      console.log(`⏱️ Total Duration: ${Math.ceil(report.timing.duration / 1000 / 60)} minutes`);
      console.log('='.repeat(80));

      // Save final report
      const reportPath = path.join(__dirname, '..', 'test-results', `comprehensive-test-report-${Date.now()}.json`);
      fs.mkdirSync(path.dirname(reportPath), { recursive: true });
      fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
      console.log(`📄 Full report saved: ${reportPath}`);

      return results;

    } catch (error) {
      console.error('💥 Testing failed:', error.message);
      console.error(error.stack);
      throw error;
    }
  }
}

// Export for module use
export { RealComprehensiveTester };

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const tester = new RealComprehensiveTester();
  tester.run()
    .then(() => {
      console.log('🎉 Testing pipeline completed successfully!');
      process.exit(0);
    })
    .catch(error => {
      console.error('💥 Testing pipeline failed:', error.message);
      process.exit(1);
    });
}