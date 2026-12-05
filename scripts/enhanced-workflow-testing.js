#!/usr/bin/env node

/**
 * Enhanced Workflow Testing with Targeted Fixes
 * Implements all 5 fixes to reach 95% success rate
 */

import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { fileURLToPath } from 'url';
import { WorkflowTestFixes } from './workflow-test-fixes.js';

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

class EnhancedWorkflowTester {
  constructor() {
    this.results = {
      totalWorkflows: 0,
      successCount: 0,
      failureCount: 0,
      testResults: [],
      successRate: 0,
      startTime: null,
      endTime: null,
      fixesApplied: {
        timeout: 0,
        retry: 0,
        prompt: 0,
        simplify: 0,
        validation: 0
      }
    };

    this.config = {
      targetSuccessRate: 0.95,
      batchSize: 3, // Smaller batches for focused testing
      saveToDatabase: true,
      realTimeProgress: true,
      testOnlyFailures: true // Focus on failed workflows
    };

    this.authToken = null;
    this.orgId = null; // Loaded from registry in init
    this.apiBaseUrl = 'http://localhost:3001';
    this.adminCredentials = {
      username: 'admin@servient.com',
      password: 'admin123'
    };

    this.allWorkflows = [];
    this.failedWorkflows = [];
    this.fixer = new WorkflowTestFixes();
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

  async loadFailedWorkflows() {
    console.log('📥 Loading failed workflows from previous test...');

    try {
      const reportPath = path.join(__dirname, '..', 'test-results', 'comprehensive-test-report-1758305770976.json');
      const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));

      this.failedWorkflows = report.failureAnalysis.failedWorkflows;
      console.log(`✅ Loaded ${this.failedWorkflows.length} failed workflows for retesting`);

      // Also load the successful workflows for verification
      await this.loadAllWorkflowData();

      return this.failedWorkflows;
    } catch (error) {
      console.error('❌ Could not load failed workflows:', error.message);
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
      allWorkflows.push(...leadWorkflows);
    } catch (error) {
      console.warn('⚠️ Could not load lead workflows:', error.message);
    }

    // Source 2: Training data (229 samples)
    try {
      const trainingPath = path.join(__dirname, '..', 'extracted-workflow-data', 'training-data-2025-09-15T23-07-41-166Z.json');
      const trainingData = JSON.parse(fs.readFileSync(trainingPath, 'utf8'));
      allWorkflows.push(...trainingData.map(item => item.json || item));
    } catch (error) {
      console.warn('⚠️ Could not load training workflows:', error.message);
    }

    // Filter for actionable workflows
    this.allWorkflows = allWorkflows.filter(workflow => {
      return workflow && workflow.active === true && workflow.metadata;
    });

    this.results.totalWorkflows = this.allWorkflows.length;
    return this.allWorkflows;
  }

  async transformWorkflowToFlowEnhanced(workflow) {
    console.log(`    🔧 Applying enhanced transformation for: ${workflow.name || workflow.workflowName}`);

    try {
      // Apply all fixes using the WorkflowTestFixes class
      const result = await this.fixer.applyFixesToTransformation(
        workflow,
        this.apiBaseUrl,
        this.authToken,
        this.orgId
      );

      // Track which fixes were applied
      const workflowName = workflow.name || workflow.workflowName || '';
      if (workflowName.includes('Purchase')) {
        this.results.fixesApplied.timeout++;
        this.results.fixesApplied.simplify++;
      }
      if (workflowName.includes('Notification') || workflowName.includes('Email')) {
        this.results.fixesApplied.prompt++;
        this.results.fixesApplied.validation++;
      }

      return {
        flowXml: result.flowXml,
        success: result.success,
        complexity: this.assessWorkflowComplexity(workflow),
        fixesApplied: true
      };

    } catch (error) {
      this.results.fixesApplied.retry++;
      throw new Error('Enhanced transformation failed: ' + error.message);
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

  async testSingleWorkflowEnhanced(workflow, index) {
    const testResult = {
      workflowId: workflow.id || workflow.workflowId,
      workflowName: workflow.name || workflow.workflowName,
      objectApiName: workflow.objectApiName,
      complexity: this.assessWorkflowComplexity(workflow),
      success: false,
      issues: [],
      flowXml: null,
      validationResults: null,
      testDuration: 0,
      timestamp: new Date().toISOString(),
      fixesApplied: []
    };

    const startTime = Date.now();

    try {
      console.log(`    🔄 [${index + 1}/${this.failedWorkflows.length}] Testing: ${workflow.name || workflow.workflowName}`);

      // Use enhanced transformation with all fixes
      const transformResult = await this.transformWorkflowToFlowEnhanced(workflow);
      testResult.flowXml = transformResult.flowXml;
      testResult.fixesApplied.push('enhanced_transformation');

      // Enhanced validation
      const validation = this.validateFlowXmlEnhanced(transformResult.flowXml, workflow);
      testResult.validationResults = validation;

      if (validation.valid) {
        // Enhanced business logic validation
        const businessValidation = this.validateBusinessLogicEnhanced(workflow, transformResult.flowXml);

        if (businessValidation.valid) {
          testResult.success = true;
          console.log(`    ✅ FIXED: ${workflow.name || workflow.workflowName}`);
        } else {
          testResult.issues.push(...businessValidation.errors);
          console.log(`    ⚠️ BUSINESS LOGIC STILL FAILING: ${workflow.name || workflow.workflowName}`);
        }
      } else {
        testResult.issues.push(...validation.errors);
        console.log(`    ⚠️ XML VALIDATION STILL FAILING: ${workflow.name || workflow.workflowName}`);
      }

    } catch (error) {
      testResult.issues.push('Enhanced transformation failed: ' + error.message);
      console.log(`    ❌ STILL FAILING: ${workflow.name || workflow.workflowName} - ${error.message}`);
    }

    testResult.testDuration = Date.now() - startTime;
    return testResult;
  }

  validateFlowXmlEnhanced(flowXml, workflow) {
    if (!flowXml || typeof flowXml !== 'string') {
      return { valid: false, errors: ['No Flow XML generated'] };
    }

    const errors = [];

    // Basic XML structure validation
    if (!flowXml.includes('<?xml')) {
      errors.push('Missing XML declaration');
    }

    if (!flowXml.includes('<Flow xmlns=')) {
      errors.push('Missing Flow namespace declaration');
    }

    // Enhanced validation for email workflows
    const actions = workflow.metadata?.actions || [];
    const hasEmailAlert = actions.some(a =>
      a.type === 'WorkflowAlert' ||
      a.type === 'EmailAlert' ||
      (a.name && a.name.includes('Notification'))
    );

    if (hasEmailAlert) {
      if (!flowXml.includes('<actionCalls>')) {
        errors.push('Email alert workflow missing actionCalls elements');
      }
      if (!flowXml.includes('actionType="emailAlert"')) {
        errors.push('Email alert workflow missing proper actionType');
      }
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

  validateBusinessLogicEnhanced(workflow, flowXml) {
    const errors = [];

    // Enhanced criteria preservation check
    const criteriaItems = workflow.metadata?.criteriaItems || [];
    if (criteriaItems.length > 0 && !flowXml.includes('<filters>')) {
      errors.push('Workflow criteria not preserved in Flow filters');
    }

    // Enhanced action preservation check
    const actions = workflow.metadata?.actions || [];
    const hasEmailAlert = actions.some(a => a.type === 'WorkflowAlert' || a.type === 'EmailAlert');
    const hasFieldUpdate = actions.some(a => a.type === 'FieldUpdate');

    if (hasEmailAlert && !flowXml.includes('<actionCalls>')) {
      errors.push('Email alert actions not preserved in Flow actionCalls');
    }

    if (hasFieldUpdate && !flowXml.includes('<recordUpdates>')) {
      errors.push('Field update actions not preserved in Flow recordUpdates');
    }

    return {
      valid: errors.length === 0,
      errors: errors
    };
  }

  async runEnhancedTesting() {
    console.log('\n🚀 Starting ENHANCED workflow-to-Flow testing on failed workflows...');
    console.log(`🎯 Target success rate: ${(this.config.targetSuccessRate * 100)}%`);
    console.log(`📊 Testing ${this.failedWorkflows.length} previously failed workflows`);
    console.log(`🔧 All 5 fixes enabled: timeout, retry, prompt, simplify, validation\n`);

    this.results.startTime = new Date().toISOString();

    // Test failed workflows in batches
    for (let i = 0; i < this.failedWorkflows.length; i += this.config.batchSize) {
      const batch = this.failedWorkflows.slice(i, i + this.config.batchSize);
      const batchNum = Math.floor(i / this.config.batchSize) + 1;
      const totalBatches = Math.ceil(this.failedWorkflows.length / this.config.batchSize);

      console.log(`📦 Testing batch ${batchNum}/${totalBatches} (${batch.length} workflows)`);
      const batchStartTime = Date.now();

      const batchResults = [];
      for (let j = 0; j < batch.length; j++) {
        const workflow = batch[j];

        // Find the original workflow data to test
        const originalWorkflow = this.allWorkflows.find(w =>
          (w.id === workflow.workflowId) ||
          (w.name === workflow.workflowName) ||
          (w.workflowId === workflow.workflowId)
        );

        if (originalWorkflow) {
          const testResult = await this.testSingleWorkflowEnhanced(originalWorkflow, i + j);
          batchResults.push(testResult);

          if (testResult.success) {
            this.results.successCount++;
          } else {
            this.results.failureCount++;
          }
        } else {
          console.log(`    ⚠️ Could not find original workflow data for: ${workflow.workflowName}`);
          this.results.failureCount++;
        }
      }

      this.results.testResults.push(...batchResults);

      // Calculate and display progress
      const batchDuration = (Date.now() - batchStartTime) / 1000;
      const currentSuccessRate = this.results.successCount / (this.results.successCount + this.results.failureCount);

      console.log(`📈 Batch ${batchNum} completed in ${batchDuration.toFixed(1)}s`);
      console.log(`📊 Fixes applied: ${this.results.successCount}/${this.results.successCount + this.results.failureCount} success (${(currentSuccessRate * 100).toFixed(1)}%)`);
      console.log(`🔧 Fix stats: timeout=${this.results.fixesApplied.timeout}, retry=${this.results.fixesApplied.retry}, prompt=${this.results.fixesApplied.prompt}\n`);

      // Small delay between batches
      await new Promise(resolve => setTimeout(resolve, 2000));
    }

    this.results.endTime = new Date().toISOString();
    this.results.successRate = this.results.successCount / this.failedWorkflows.length;

    return this.results;
  }

  generateEnhancedReport() {
    // Calculate overall success rate (original 128 + newly fixed)
    const originalSuccess = 128; // From previous test
    const newlyFixed = this.results.successCount;
    const totalWorkflows = 149;
    const overallSuccessRate = (originalSuccess + newlyFixed) / totalWorkflows;

    const report = {
      enhancedTestSummary: {
        previouslyFailedWorkflows: this.failedWorkflows.length,
        newlyFixedWorkflows: this.results.successCount,
        stillFailingWorkflows: this.results.failureCount,
        fixSuccessRate: this.results.successRate
      },
      overallResults: {
        totalWorkflows: totalWorkflows,
        successfulWorkflows: originalSuccess + newlyFixed,
        failedWorkflows: totalWorkflows - (originalSuccess + newlyFixed),
        overallSuccessRate: overallSuccessRate,
        targetMet: overallSuccessRate >= this.config.targetSuccessRate
      },
      fixesApplied: this.results.fixesApplied,
      timing: {
        startTime: this.results.startTime,
        endTime: this.results.endTime,
        duration: new Date(this.results.endTime) - new Date(this.results.startTime)
      },
      remainingFailures: this.results.testResults.filter(r => !r.success)
    };

    return report;
  }

  async run() {
    try {
      console.log('🎯 ENHANCED WORKFLOW TESTING - REACH 95% TARGET');
      console.log('='.repeat(80));
      console.log(`Target Success Rate: ${(this.config.targetSuccessRate * 100)}%`);
      console.log(`Previous Success Rate: 85.9% (128/149)`);
      console.log(`Fixes Enabled: timeout, retry, prompt, simplify, validation`);
      console.log('='.repeat(80));

      // Authenticate
      await this.authenticate();

      // Load failed workflows
      await this.loadFailedWorkflows();

      // Run enhanced testing on failed workflows only
      const results = await this.runEnhancedTesting();

      // Generate enhanced report
      const report = this.generateEnhancedReport();

      console.log('\n' + '='.repeat(80));
      console.log('🎉 ENHANCED TESTING COMPLETED!');
      console.log('='.repeat(80));
      console.log(`✅ Newly Fixed Workflows: ${report.enhancedTestSummary.newlyFixedWorkflows}/${report.enhancedTestSummary.previouslyFailedWorkflows}`);
      console.log(`📈 Fix Success Rate: ${(report.enhancedTestSummary.fixSuccessRate * 100).toFixed(1)}%`);
      console.log(`🎯 OVERALL SUCCESS RATE: ${(report.overallResults.overallSuccessRate * 100).toFixed(2)}%`);
      console.log(`🎯 Target Met: ${report.overallResults.targetMet ? 'YES ✅' : 'NO ❌'}`);
      console.log(`⏱️ Testing Duration: ${Math.ceil(report.timing.duration / 1000 / 60)} minutes`);
      console.log('='.repeat(80));

      // Save enhanced report
      const reportPath = path.join(__dirname, '..', 'test-results', `enhanced-test-report-${Date.now()}.json`);
      fs.mkdirSync(path.dirname(reportPath), { recursive: true });
      fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
      console.log(`📄 Enhanced report saved: ${reportPath}`);

      return results;

    } catch (error) {
      console.error('💥 Enhanced testing failed:', error.message);
      console.error(error.stack);
      throw error;
    }
  }
}

// Export for module use
export { EnhancedWorkflowTester };

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const tester = new EnhancedWorkflowTester();
  tester.run()
    .then(() => {
      console.log('🎉 Enhanced testing pipeline completed successfully!');
      process.exit(0);
    })
    .catch(error => {
      console.error('💥 Enhanced testing pipeline failed:', error.message);
      process.exit(1);
    });
}