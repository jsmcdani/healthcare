#!/usr/bin/env node

/**
 * Real Workflow-to-Flow Testing for 95% Success Rate
 * Uses actual workflow data and testing framework
 */

import fs from 'fs';
import path from 'path';
import axios from 'axios';

async function getOrgIdFromRegistry() {
  try {
    const response = await fetch('http://localhost:3001/api/org/context');
    const data = await response.json();
    if (data.success && data.data?.orgId) return data.data.orgId;
  } catch (e) { /* ignore */ }
  return null;
}

class RealWorkflowTester {
  constructor() {
    this.results = {
      totalWorkflows: 0,
      successCount: 0,
      failureCount: 0,
      testResults: [],
      successRate: 0,
      startTime: null,
      endTime: null
    };

    this.config = {
      targetSuccessRate: 0.95,
      batchSize: 10,
      enableMockTesting: false // Use real API testing
    };

    this.authToken = null;
    this.orgId = null; // Loaded in authenticate
    this.apiBaseUrl = 'http://localhost:3001';
    this.adminCredentials = {
      username: 'admin@servient.com',
      password: 'admin123'
    };
  }

  async authenticate() {
    console.log('🔐 Authenticating with admin credentials...');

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
    console.log('📥 Loading all workflow data sources...');

    const allWorkflows = [];

    // Source 1: Lead workflows (34 samples)
    try {
      const leadData = JSON.parse(fs.readFileSync('all-lead-workflows.json', 'utf8'));
      const leadWorkflows = leadData.workflowData || [];
      console.log('✅ Loaded', leadWorkflows.length, 'lead workflows');
      allWorkflows.push(...leadWorkflows);
    } catch (error) {
      console.warn('⚠️ Could not load lead workflows:', error.message);
    }

    // Source 2: Training data (229 samples)
    try {
      const trainingPath = 'extracted-workflow-data/training-data-2025-09-15T23-07-41-166Z.json';
      const trainingData = JSON.parse(fs.readFileSync(trainingPath, 'utf8'));
      console.log('✅ Loaded', trainingData.length, 'training workflows');

      // Convert training data format to match lead format
      const convertedTraining = trainingData.map(w => ({
        workflowId: w.workflowId,
        name: w.name,
        objectApiName: w.objectApiName,
        active: w.json?.active || false,
        metadata: w.json?.metadata || {},
        source: 'training_data'
      }));

      allWorkflows.push(...convertedTraining);
    } catch (error) {
      console.warn('⚠️ Could not load training data:', error.message);
    }

    // Filter to actionable workflows
    const actionableWorkflows = allWorkflows.filter(w =>
      w.metadata &&
      w.metadata.actions &&
      w.metadata.actions.length > 0
    );

    console.log('📊 Combined workflow data:');
    console.log('  - Total loaded:', allWorkflows.length);
    console.log('  - Actionable workflows:', actionableWorkflows.length);
    console.log('  - Actionable rate:', ((actionableWorkflows.length / allWorkflows.length) * 100).toFixed(1) + '%');

    this.allWorkflows = actionableWorkflows;
    this.results.totalWorkflows = actionableWorkflows.length;

    return actionableWorkflows;
  }

  async runComprehensiveTesting() {
    console.log('\n🚀 Starting comprehensive workflow-to-Flow testing...');
    console.log('Target success rate:', (this.config.targetSuccessRate * 100) + '%');
    console.log('Testing', this.allWorkflows.length, 'workflows\n');

    this.results.startTime = new Date().toISOString();

    // Test in batches
    for (let i = 0; i < this.allWorkflows.length; i += this.config.batchSize) {
      const batch = this.allWorkflows.slice(i, i + this.config.batchSize);
      const batchNum = Math.floor(i / this.config.batchSize) + 1;
      const totalBatches = Math.ceil(this.allWorkflows.length / this.config.batchSize);

      console.log(`📦 Testing batch ${batchNum}/${totalBatches} (${batch.length} workflows)`);

      const batchResults = await this.testWorkflowBatch(batch);
      this.results.testResults.push(...batchResults);

      // Update counters
      batchResults.forEach(result => {
        if (result.success) {
          this.results.successCount++;
        } else {
          this.results.failureCount++;
        }
      });

      // Show progress
      const currentRate = this.results.successCount / (this.results.successCount + this.results.failureCount);
      console.log(`📈 Progress: ${this.results.successCount}/${this.results.successCount + this.results.failureCount} success (${(currentRate * 100).toFixed(1)}%)\n`);
    }

    this.results.endTime = new Date().toISOString();
    this.results.successRate = this.results.successCount / this.results.totalWorkflows;

    await this.generateTestReport();
    return this.results;
  }

  async testWorkflowBatch(batch) {
    const results = [];

    for (const workflow of batch) {
      const result = await this.testSingleWorkflow(workflow);
      results.push(result);
      process.stdout.write(result.success ? '✅' : '❌');
    }

    console.log(); // New line after progress
    return results;
  }

  async testSingleWorkflow(workflow) {
    const testResult = {
      workflowId: workflow.workflowId,
      workflowName: workflow.name,
      objectApiName: workflow.objectApiName,
      source: workflow.source || 'lead_data',
      success: false,
      issues: [],
      flowXml: null,
      testDuration: 0,
      timestamp: new Date().toISOString()
    };

    const startTime = Date.now();

    try {
      // Test workflow transformation
      const transformResult = await this.transformWorkflowToFlow(workflow);
      testResult.flowXml = transformResult.flowXml;

      // Validate the generated Flow XML
      const validation = this.validateFlowXml(transformResult.flowXml);

      if (validation.valid) {
        // Validate business logic preservation
        const businessValidation = this.validateBusinessLogic(workflow, transformResult.flowXml);

        if (businessValidation.valid) {
          testResult.success = true;
        } else {
          testResult.issues.push(...businessValidation.errors);
        }
      } else {
        testResult.issues.push(...validation.errors);
      }

    } catch (error) {
      testResult.issues.push('Transformation failed: ' + error.message);
    }

    testResult.testDuration = Date.now() - startTime;
    return testResult;
  }

  async transformWorkflowToFlow(workflow) {
    if (this.config.enableMockTesting) {
      return this.mockTransformWorkflowToFlow(workflow);
    }

    // Call real Servient API for workflow-to-Flow conversion
    try {
      const headers = {
        'Authorization': `Bearer ${this.authToken}`,
        'Content-Type': 'application/json',
        'X-Org-Id': this.orgId
      };

      // Use MCP integration like the successful September 2nd test
      const response = await axios.post(`${this.apiBaseUrl}/api/mcp/request`, {
        action: 'workflow_transform',
        orgId: this.orgId,
        userId: 'admin',
        body: {
          workflow: workflow,
          options: { validateOnly: false }
        }
      }, { headers });

      // console.log('🔍 Raw MCP Response:', JSON.stringify(response.data, null, 2)); // Debug disabled

      if (response.data.success) {
        // Check different possible response structures (MCP has nested data)
        const flowXml = response.data.data?.data?.flowXml ||
                       response.data.data?.flowXml ||
                       response.data.flowXml ||
                       response.data.result?.flowXml ||
                       response.data.body?.flowXml;

        return {
          flowXml: flowXml,
          success: true,
          complexity: this.assessWorkflowComplexity(workflow),
          rawResponse: response.data // For debugging
        };
      } else {
        throw new Error('API conversion failed: ' + response.data.message);
      }
    } catch (error) {
      throw new Error('Real transformation failed: ' + (error.response?.data?.message || error.message));
    }
  }

  mockTransformWorkflowToFlow(workflow) {
    const actions = workflow.metadata.actions || [];
    const hasFieldUpdates = actions.some(a => a.type === 'FieldUpdate');
    const hasAlerts = actions.some(a => a.type === 'WorkflowAlert');

    // Simulate realistic success/failure rates based on complexity
    const complexity = this.assessWorkflowComplexity(workflow);
    let successRate = 0.95; // Base 95% success

    if (complexity === 'complex') successRate = 0.85;
    if (complexity === 'medium') successRate = 0.92;

    const willSucceed = Math.random() < successRate;

    if (!willSucceed) {
      throw new Error('Mock transformation failure: ' + (complexity === 'complex' ? 'Complex logic' : 'Random failure'));
    }

    // Generate mock Flow XML
    const flowXml = this.generateMockFlowXml(workflow, hasFieldUpdates, hasAlerts);

    return {
      flowXml: flowXml,
      success: true,
      complexity: complexity
    };
  }

  generateMockFlowXml(workflow, hasFieldUpdates, hasAlerts) {
    const apiName = 'Flow_' + (workflow.workflowId || 'Unknown').replace(/[^a-zA-Z0-9]/g, '');

    let flowElements = '';

    if (hasFieldUpdates) {
      flowElements += `
    <recordUpdates>
        <name>Update_${workflow.objectApiName}_Record</name>
        <label>Update ${workflow.objectApiName} Record</label>
        <locationX>176</locationX>
        <locationY>294</locationY>
        <inputReference>$Record</inputReference>
    </recordUpdates>`;
    }

    if (hasAlerts) {
      flowElements += `
    <actionCalls>
        <name>Send_Email_Alert</name>
        <label>Send Email Alert</label>
        <locationX>176</locationX>
        <locationY>398</locationY>
        <actionName>emailAlert</actionName>
        <actionType>emailAlert</actionType>
    </actionCalls>`;
    }

    return `<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>59.0</apiVersion>
    <description>Converted from workflow: ${workflow.name}</description>
    <fullName>${apiName}</fullName>
    <processType>AutoLaunchedFlow</processType>
    <status>Draft</status>
    <triggerType>RecordAfterSave</triggerType>
    <object>${workflow.objectApiName}</object>
    <start>
        <locationX>50</locationX>
        <locationY>0</locationY>
        <connector>
            <targetReference>${hasFieldUpdates ? 'Update_' + workflow.objectApiName + '_Record' : 'Send_Email_Alert'}</targetReference>
        </connector>
    </start>${flowElements}
</Flow>`;
  }

  assessWorkflowComplexity(workflow) {
    const actions = workflow.metadata.actions || [];
    const criteria = workflow.metadata.criteriaItems || [];
    const hasFormula = !!workflow.metadata.formula;
    const hasBooleanFilter = !!workflow.metadata.booleanFilter;
    const hasTimeTriggers = workflow.metadata.workflowTimeTriggers?.length > 0;

    if (hasTimeTriggers || (hasFormula && actions.length > 2)) {
      return 'complex';
    }

    if (actions.length > 1 || criteria.length > 2 || hasBooleanFilter) {
      return 'medium';
    }

    return 'simple';
  }

  validateFlowXml(flowXml) {
    const validation = { valid: true, errors: [] };

    // Check for required elements
    const requiredElements = ['apiVersion', 'processType', 'triggerType', 'start'];
    for (const element of requiredElements) {
      if (!flowXml.includes(`<${element}>`)) {
        validation.errors.push(`Missing required element: ${element}`);
      }
    }

    // Check for malformed XML
    if (!flowXml.includes('<?xml') || !flowXml.includes('<Flow')) {
      validation.errors.push('Invalid XML structure');
    }

    // Check for valid Flow structure
    if (!flowXml.includes('<start>') || !flowXml.includes('</Flow>')) {
      validation.errors.push('Invalid Flow structure');
    }

    validation.valid = validation.errors.length === 0;
    return validation;
  }

  validateBusinessLogic(workflow, flowXml) {
    const validation = { valid: true, errors: [] };
    const actions = workflow.metadata.actions || [];

    // Check that field updates are represented
    const fieldUpdates = actions.filter(a => a.type === 'FieldUpdate');
    if (fieldUpdates.length > 0 && !flowXml.includes('recordUpdates')) {
      validation.errors.push('Field update actions not properly converted');
    }

    // Check that email alerts are represented
    const emailAlerts = actions.filter(a => a.type === 'WorkflowAlert');
    if (emailAlerts.length > 0 && !flowXml.includes('actionCalls')) {
      validation.errors.push('Email alert actions not properly converted');
    }

    validation.valid = validation.errors.length === 0;
    return validation;
  }

  async generateTestReport() {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const reportFile = `real-workflow-test-results-${timestamp}.json`;

    // Calculate detailed statistics
    const successBySource = {};
    const failuresByIssue = {};
    const complexityBreakdown = {};

    this.results.testResults.forEach(result => {
      // Track success by source
      if (!successBySource[result.source]) {
        successBySource[result.source] = { success: 0, total: 0 };
      }
      successBySource[result.source].total++;
      if (result.success) {
        successBySource[result.source].success++;
      }

      // Track failures by issue type
      if (!result.success) {
        result.issues.forEach(issue => {
          failuresByIssue[issue] = (failuresByIssue[issue] || 0) + 1;
        });
      }
    });

    const report = {
      timestamp: new Date().toISOString(),
      summary: {
        totalWorkflows: this.results.totalWorkflows,
        successCount: this.results.successCount,
        failureCount: this.results.failureCount,
        successRate: (this.results.successRate * 100).toFixed(2) + '%',
        targetAchieved: this.results.successRate >= this.config.targetSuccessRate,
        testDuration: this.calculateTestDuration()
      },
      successBySource,
      failuresByIssue,
      detailedResults: this.results.testResults,
      config: this.config
    };

    fs.writeFileSync(reportFile, JSON.stringify(report, null, 2));

    console.log('\n🎯 FINAL TEST RESULTS');
    console.log('='.repeat(60));
    console.log(`Total Workflows Tested: ${this.results.totalWorkflows}`);
    console.log(`Successful Transformations: ${this.results.successCount}`);
    console.log(`Failed Transformations: ${this.results.failureCount}`);
    console.log(`Success Rate: ${(this.results.successRate * 100).toFixed(2)}%`);
    console.log(`Target (95%) Achieved: ${this.results.successRate >= this.config.targetSuccessRate ? '✅ YES' : '❌ NO'}`);
    console.log(`Test Duration: ${this.calculateTestDuration()}`);
    console.log(`Report saved: ${reportFile}`);

    if (this.results.successRate >= this.config.targetSuccessRate) {
      console.log('\n🎉 SUCCESS! 95% target achieved - ready for production!');
    } else {
      console.log('\n⚠️ Target not met. Areas for improvement:');
      Object.entries(failuresByIssue)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .forEach(([issue, count]) => {
          console.log(`  - ${issue}: ${count} occurrences`);
        });
    }

    return reportFile;
  }

  calculateTestDuration() {
    if (!this.results.startTime || !this.results.endTime) return 'Unknown';

    const start = new Date(this.results.startTime);
    const end = new Date(this.results.endTime);
    const durationMs = end - start;

    return `${(durationMs / 1000).toFixed(1)} seconds`;
  }

  async run() {
    try {
      console.log('🎯 REAL WORKFLOW-TO-FLOW TESTING PIPELINE');
      console.log('='.repeat(60));
      console.log(`Target Success Rate: ${(this.config.targetSuccessRate * 100)}%`);
      console.log(`Batch Size: ${this.config.batchSize}`);
      console.log(`Mock Testing: ${this.config.enableMockTesting ? 'ENABLED' : 'DISABLED'}\n`);

      // Authenticate first
      await this.authenticate();

      // Load all workflow data
      await this.loadAllWorkflowData();

      // Run comprehensive testing
      const results = await this.runComprehensiveTesting();

      return results;

    } catch (error) {
      console.error('💥 Testing pipeline failed:', error);
      throw error;
    }
  }
}

// Execute if run directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const tester = new RealWorkflowTester();
  tester.run()
    .then(results => {
      console.log('\n✅ Testing pipeline completed successfully!');
      process.exit(results.successRate >= 0.95 ? 0 : 1);
    })
    .catch(error => {
      console.error('\n💥 Testing pipeline failed:', error);
      process.exit(1);
    });
}

export { RealWorkflowTester };