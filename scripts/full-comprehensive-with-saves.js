#!/usr/bin/env node

/**
 * Full comprehensive test - ALL 149 workflows with ALL database saves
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

class FullComprehensiveWithSaves {
  constructor() {
    this.authToken = null;
    this.orgId = null; // Loaded in authenticate
    this.apiBaseUrl = 'http://localhost:3001';
    this.allWorkflows = [];
    this.results = {
      totalWorkflows: 0,
      successCount: 0,
      failureCount: 0,
      savedCount: 0
    };
  }

  async authenticate() {
    console.log('🔐 Authenticating...');

    // Load org from registry
    this.orgId = process.argv[2] || await getOrgIdFromRegistry();
    if (!this.orgId) {
      throw new Error('No org ID provided. Pass org ID as argument or configure an org in the registry.');
    }
    console.log(`📋 Using org: ${this.orgId}`);

    const response = await axios.post(`${this.apiBaseUrl}/api/auth/login`, {
      username: 'admin@servient.com',
      password: 'admin123'
    });
    this.authToken = response.data.token;
    console.log('✅ Authentication successful');
  }

  async loadWorkflows() {
    console.log('📥 Loading all workflow data...');
    const allWorkflows = [];

    // Load lead workflows
    try {
      const leadData = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'all-lead-workflows.json'), 'utf8'));
      allWorkflows.push(...(leadData.workflowData || []));
      console.log(`✅ Loaded ${leadData.workflowData?.length || 0} lead workflows`);
    } catch (error) {
      console.warn('⚠️ Could not load lead workflows');
    }

    // Load training data
    try {
      const trainingPath = path.join(__dirname, '..', 'extracted-workflow-data', 'training-data-2025-09-15T23-07-41-166Z.json');
      const trainingData = JSON.parse(fs.readFileSync(trainingPath, 'utf8'));
      allWorkflows.push(...trainingData.map(item => item.json || item));
      console.log(`✅ Loaded ${trainingData.length} training workflows`);
    } catch (error) {
      console.warn('⚠️ Could not load training workflows');
    }

    // Filter active workflows
    this.allWorkflows = allWorkflows.filter(workflow => {
      return workflow && workflow.active === true && workflow.metadata;
    });

    this.results.totalWorkflows = this.allWorkflows.length;
    console.log(`📊 Total actionable workflows: ${this.results.totalWorkflows}`);
  }

  async transformWorkflow(workflow) {
    const headers = {
      'Authorization': `Bearer ${this.authToken}`,
      'Content-Type': 'application/json',
      'X-Org-Id': this.orgId
    };

    const response = await axios.post(`${this.apiBaseUrl}/api/mcp/request`, {
      action: 'workflow_transform',
      orgId: this.orgId,
      userId: 'admin',
      body: {
        workflow: workflow,
        options: { validateOnly: false }
      }
    }, { headers });

    const flowXml = response.data.data?.data?.flowXml || response.data.data?.flowXml;
    const promptSent = response.data.data?.promptSent || 'MCP_INTERNAL_PROMPT';

    return {
      flowXml,
      promptSent,
      success: !!flowXml
    };
  }

  async saveToDatabase(workflow, transformResult, testDuration, success, issues = []) {
    try {
      const response = await axios.post(`${this.apiBaseUrl}/api/prompt-testing/scenarios`, {
        name: `Workflow_Test_${workflow.workflowId || workflow.id}`,
        description: `Comprehensive test for workflow: ${workflow.name}`,
        category: 'comprehensive-testing',
        priority: 'medium',
        workflowJson: workflow,
        promptSent: transformResult.promptSent,
        xmlGenerated: transformResult.flowXml || '',
        success: success,
        issues: issues,
        testDuration: testDuration,
        timestamp: new Date().toISOString()
      });

      this.results.savedCount++;
      return response.data.data.filename;
    } catch (error) {
      console.warn(`    ⚠️ Failed to save ${workflow.name}: ${error.message}`);
      return null;
    }
  }

  async testSingleWorkflow(workflow, index) {
    const startTime = Date.now();
    let transformResult = { flowXml: null, promptSent: 'N/A', success: false };
    let success = false;
    let issues = [];

    try {
      console.log(`🔄 [${index + 1}/${this.results.totalWorkflows}] Testing: ${workflow.name}`);

      transformResult = await this.transformWorkflow(workflow);

      if (transformResult.flowXml) {
        success = true;
        this.results.successCount++;
        console.log(`    ✅ SUCCESS`);
      } else {
        issues.push('No Flow XML generated');
        this.results.failureCount++;
        console.log(`    ❌ FAILED: No XML generated`);
      }
    } catch (error) {
      issues.push(`Transformation failed: ${error.message}`);
      this.results.failureCount++;
      console.log(`    ❌ FAILED: ${error.message}`);
    }

    const testDuration = Date.now() - startTime;

    // Save to database
    const filename = await this.saveToDatabase(workflow, transformResult, testDuration, success, issues);
    if (filename) {
      console.log(`    📝 Saved: ${filename}`);
    }

    return { success, issues, testDuration };
  }

  async runAllTests() {
    console.log('\\n🚀 Starting full comprehensive testing with saves...');
    console.log(`📊 Testing ${this.results.totalWorkflows} workflows`);
    console.log(`⏱️ Estimated duration: ${Math.ceil(this.results.totalWorkflows * 10 / 60)} minutes\\n`);

    for (let i = 0; i < this.allWorkflows.length; i++) {
      const workflow = this.allWorkflows[i];
      await this.testSingleWorkflow(workflow, i);

      // Progress update every 10 workflows
      if ((i + 1) % 10 === 0) {
        const successRate = (this.results.successCount / (i + 1)) * 100;
        console.log(`\\n📈 Progress: ${i + 1}/${this.results.totalWorkflows} (${successRate.toFixed(1)}% success)`);
        console.log(`📝 Database saves: ${this.results.savedCount}/${i + 1}\\n`);
      }
    }

    const finalSuccessRate = (this.results.successCount / this.results.totalWorkflows) * 100;

    console.log('\\n' + '='.repeat(80));
    console.log('🎉 COMPREHENSIVE TESTING COMPLETED!');
    console.log('='.repeat(80));
    console.log(`✅ Total Workflows: ${this.results.totalWorkflows}`);
    console.log(`✅ Successful: ${this.results.successCount}`);
    console.log(`❌ Failed: ${this.results.failureCount}`);
    console.log(`📝 Saved to Database: ${this.results.savedCount}`);
    console.log(`📈 Success Rate: ${finalSuccessRate.toFixed(2)}%`);
    console.log(`🎯 Target Met (95%): ${finalSuccessRate >= 95 ? 'YES ✅' : 'NO ❌'}`);
    console.log('='.repeat(80));
  }

  async run() {
    await this.authenticate();
    await this.loadWorkflows();
    await this.runAllTests();
  }
}

const tester = new FullComprehensiveWithSaves();
tester.run().catch(console.error);