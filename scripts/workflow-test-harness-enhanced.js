#!/usr/bin/env node
/**
 * Enhanced Workflow Test Harness for AI Assistant Tuning
 * Uses extracted workflow data for testing and training the workflow rules AI assistant
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import axios from 'axios';
import { Database } from 'arangojs';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';

const DB_CONFIG = {
  url: process.env.ARANGODB_URL || 'http://localhost:8529',
  username: process.env.ARANGODB_USERNAME || 'root',
  password: process.env.ARANGODB_PASSWORD || 'servient123',
  database: process.env.ARANGODB_DATABASE || 'servient'
};

const ADMIN_CREDENTIALS = {
  username: 'admin@servient.com',
  password: 'admin123'
};

class WorkflowTestHarness {
  constructor() {
    this.authToken = null;
    this.db = null;
    this.testResults = [];
    this.outputDir = path.join(__dirname, '..', 'test-results');
  }

  async initialize() {
    console.log('🚀 Initializing Enhanced Workflow Test Harness...');

    // Create output directory
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }

    // Connect to ArangoDB
    this.db = new Database({
      url: DB_CONFIG.url,
      databaseName: DB_CONFIG.database
    });
    await this.db.useBasicAuth(DB_CONFIG.username, DB_CONFIG.password);

    // Authenticate with API
    await this.authenticate();

    console.log('✅ Test harness initialized');
  }

  async authenticate() {
    console.log('🔐 Authenticating with admin credentials...');

    try {
      const response = await axios.post(`${API_BASE_URL}/api/auth/login`, ADMIN_CREDENTIALS);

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

  async getWorkflowSamples(options = {}) {
    console.log('📊 Getting workflow samples from database...');

    const {
      maxSamples = 30,
      activeOnly = true,
      objectTypes = [],
      randomize = true
    } = options;

    try {
      const collection = this.db.collection('workflow_training_data');

      // Build query conditions
      let conditions = [];
      if (activeOnly) {
        conditions.push('doc.active == true');
      }
      if (objectTypes.length > 0) {
        conditions.push(`doc.objectApiName IN ${JSON.stringify(objectTypes)}`);
      }

      const whereClause = conditions.length > 0 ? `FILTER ${conditions.join(' AND ')}` : '';
      const limitClause = randomize ?
        `SORT RAND() LIMIT ${maxSamples}` :
        `LIMIT ${maxSamples}`;

      const query = `
        FOR doc IN workflow_training_data
        ${whereClause}
        ${limitClause}
        RETURN doc
      `;

      const cursor = await this.db.query(query);
      const samples = await cursor.all();

      console.log(`   ✅ Retrieved ${samples.length} workflow samples`);
      console.log(`   📋 Active workflows: ${samples.filter(s => s.active).length}`);
      console.log(`   📂 Object types: ${[...new Set(samples.map(s => s.objectApiName))].join(', ')}`);

      return samples;

    } catch (error) {
      console.error('❌ Failed to get workflow samples:', error.message);
      throw error;
    }
  }

  async testWorkflowConversion(workflowData, options = {}) {
    console.log(`🔄 Testing conversion for workflow: ${workflowData.name}`);

    const {
      promptType = 'enhanced_conversion',
      modelConfig = { temperature: 0.1, maxTokens: 4000 },
      validateOutput = true
    } = options;

    const headers = {
      'Authorization': `Bearer ${this.authToken}`,
      'Content-Type': 'application/json'
    };

    try {
      // Test the AI assistant conversion
      const conversionRequest = {
        workflowJSON: workflowData.metadata,
        promptType,
        modelConfig,
        options: {
          includeValidation: validateOutput,
          includeExplanation: true,
          optimizeForFlow: true
        }
      };

      const startTime = Date.now();

      // Call the workflow conversion API
      const response = await axios.post(`${API_BASE_URL}/api/workflows/convert`, conversionRequest, { headers });

      const endTime = Date.now();
      const processingTime = endTime - startTime;

      const testResult = {
        workflowId: workflowData.workflowId,
        workflowName: workflowData.name,
        objectApiName: workflowData.objectApiName,
        active: workflowData.active,
        testTimestamp: new Date().toISOString(),
        processingTime,
        success: response.data.success,
        promptType,
        modelConfig,
        request: {
          inputSize: JSON.stringify(workflowData.metadata).length,
          hasMetadata: !!workflowData.metadata?.Metadata
        },
        response: {
          outputSize: JSON.stringify(response.data).length,
          hasFlowXML: !!(response.data.flowXML || response.data.data?.flowXML),
          hasValidation: !!(response.data.validation || response.data.data?.validation),
          hasExplanation: !!(response.data.explanation || response.data.data?.explanation)
        }
      };

      if (response.data.success) {
        console.log(`   ✅ Conversion successful (${processingTime}ms)`);
        testResult.flowXML = response.data.flowXML || response.data.data?.flowXML;
        testResult.validation = response.data.validation || response.data.data?.validation;
        testResult.explanation = response.data.explanation || response.data.data?.explanation;
      } else {
        console.log(`   ❌ Conversion failed: ${response.data.error?.message || 'Unknown error'}`);
        testResult.error = response.data.error;
      }

      return testResult;

    } catch (error) {
      console.log(`   ❌ Test failed: ${error.message}`);

      return {
        workflowId: workflowData.workflowId,
        workflowName: workflowData.name,
        objectApiName: workflowData.objectApiName,
        active: workflowData.active,
        testTimestamp: new Date().toISOString(),
        success: false,
        error: {
          message: error.message,
          status: error.response?.status,
          data: error.response?.data
        }
      };
    }
  }

  async runTestSuite(options = {}) {
    console.log('🧪 Running Enhanced Workflow Test Suite...');

    const {
      maxSamples = 30,
      activeOnly = true,
      objectTypes = [],
      promptTypes = ['enhanced_conversion'],
      saveResults = true,
      batchSize = 5
    } = options;

    try {
      // Get workflow samples
      const samples = await this.getWorkflowSamples({ maxSamples, activeOnly, objectTypes });

      if (samples.length === 0) {
        console.log('⚠️ No workflow samples found matching criteria');
        return;
      }

      console.log(`📋 Testing ${samples.length} workflows with ${promptTypes.length} prompt type(s)`);
      console.log('');

      let totalTests = 0;
      let successfulTests = 0;

      // Process in batches to avoid overwhelming the API
      for (let i = 0; i < samples.length; i += batchSize) {
        const batch = samples.slice(i, i + batchSize);
        console.log(`🔄 Processing batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(samples.length / batchSize)} (${batch.length} workflows)`);

        for (const sample of batch) {
          for (const promptType of promptTypes) {
            const testResult = await this.testWorkflowConversion(sample, { promptType });
            this.testResults.push(testResult);

            totalTests++;
            if (testResult.success) successfulTests++;

            // Store result in database for analysis
            if (saveResults) {
              await this.storeTestResult(testResult);
            }
          }
        }

        // Brief pause between batches
        if (i + batchSize < samples.length) {
          console.log('   ⏳ Pausing between batches...');
          await new Promise(resolve => setTimeout(resolve, 2000));
        }
      }

      console.log('');
      console.log('📊 Test Suite Summary:');
      console.log(`   Total tests: ${totalTests}`);
      console.log(`   Successful: ${successfulTests}`);
      console.log(`   Failed: ${totalTests - successfulTests}`);
      console.log(`   Success rate: ${((successfulTests / totalTests) * 100).toFixed(1)}%`);

      // Generate detailed analysis
      const analysis = this.analyzeResults();
      console.log('');
      console.log('📈 Analysis Summary:');
      console.log(`   Average processing time: ${analysis.avgProcessingTime}ms`);
      console.log(`   Object types tested: ${analysis.objectTypes.length}`);
      console.log(`   Most successful object type: ${analysis.bestObjectType}`);

      if (saveResults) {
        await this.saveTestReport(analysis);
      }

      return {
        totalTests,
        successfulTests,
        successRate: (successfulTests / totalTests) * 100,
        analysis,
        results: this.testResults
      };

    } catch (error) {
      console.error('💥 Test suite failed:', error.message);
      throw error;
    }
  }

  async storeTestResult(testResult) {
    try {
      const collection = this.db.collection('workflow_conversion_history');
      await collection.save({
        _key: `test_${testResult.workflowId}_${Date.now()}`,
        ...testResult
      });
    } catch (error) {
      console.warn('⚠️ Failed to store test result:', error.message);
    }
  }

  analyzeResults() {
    const successful = this.testResults.filter(r => r.success);
    const failed = this.testResults.filter(r => !r.success);

    const processingTimes = successful.map(r => r.processingTime).filter(t => t);
    const avgProcessingTime = processingTimes.length > 0 ?
      Math.round(processingTimes.reduce((a, b) => a + b, 0) / processingTimes.length) : 0;

    const objectTypes = [...new Set(this.testResults.map(r => r.objectApiName))];

    // Find most successful object type
    const objectStats = {};
    this.testResults.forEach(r => {
      if (!objectStats[r.objectApiName]) {
        objectStats[r.objectApiName] = { total: 0, successful: 0 };
      }
      objectStats[r.objectApiName].total++;
      if (r.success) objectStats[r.objectApiName].successful++;
    });

    const bestObjectType = Object.entries(objectStats)
      .map(([type, stats]) => ({ type, rate: stats.successful / stats.total }))
      .sort((a, b) => b.rate - a.rate)[0]?.type || 'None';

    return {
      totalTests: this.testResults.length,
      successful: successful.length,
      failed: failed.length,
      successRate: (successful.length / this.testResults.length) * 100,
      avgProcessingTime,
      objectTypes,
      bestObjectType,
      objectStats,
      commonErrors: this.getCommonErrors()
    };
  }

  getCommonErrors() {
    const errors = this.testResults
      .filter(r => !r.success && r.error)
      .map(r => r.error.message)
      .reduce((acc, msg) => {
        acc[msg] = (acc[msg] || 0) + 1;
        return acc;
      }, {});

    return Object.entries(errors)
      .sort(([,a], [,b]) => b - a)
      .slice(0, 5)
      .map(([msg, count]) => ({ message: msg, count }));
  }

  async saveTestReport(analysis) {
    console.log('📁 Saving test report...');

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

    const report = {
      testRun: {
        timestamp: new Date().toISOString(),
        totalTests: analysis.totalTests,
        successRate: analysis.successRate,
        avgProcessingTime: analysis.avgProcessingTime
      },
      analysis,
      results: this.testResults
    };

    // Save detailed report
    const reportFile = path.join(this.outputDir, `test-report-${timestamp}.json`);
    fs.writeFileSync(reportFile, JSON.stringify(report, null, 2));
    console.log(`✅ Test report saved: ${reportFile}`);

    // Save CSV for analysis
    const csvData = this.testResults.map(r => ({
      workflowId: r.workflowId,
      name: r.workflowName,
      objectType: r.objectApiName,
      active: r.active,
      success: r.success,
      processingTime: r.processingTime,
      promptType: r.promptType,
      errorMessage: r.error?.message || ''
    }));

    const csvContent = [
      Object.keys(csvData[0]).join(','),
      ...csvData.map(row => Object.values(row).map(v =>
        typeof v === 'string' && v.includes(',') ? `"${v}"` : v
      ).join(','))
    ].join('\n');

    const csvFile = path.join(this.outputDir, `test-results-${timestamp}.csv`);
    fs.writeFileSync(csvFile, csvContent);
    console.log(`✅ CSV results saved: ${csvFile}`);

    return { reportFile, csvFile };
  }
}

// CLI interface
if (process.argv[1] === __filename) {
  const harness = new WorkflowTestHarness();

  const options = {
    maxSamples: parseInt(process.argv[2]) || 30,
    activeOnly: true,
    promptTypes: ['enhanced_conversion'],
    saveResults: true,
    batchSize: 5
  };

  console.log(`🧪 Running test suite with ${options.maxSamples} samples...`);

  harness.initialize()
    .then(() => harness.runTestSuite(options))
    .then((results) => {
      console.log('');
      console.log('🎉 Test Suite Completed Successfully!');
      console.log(`📊 Final Results: ${results.successfulTests}/${results.totalTests} successful (${results.successRate.toFixed(1)}%)`);
    })
    .catch((error) => {
      console.error('💥 Test suite failed:', error.message);
      process.exit(1);
    });
}

export default WorkflowTestHarness;