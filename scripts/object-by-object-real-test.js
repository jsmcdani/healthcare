#!/usr/bin/env node
/**
 * REAL Object-by-Object Coalescing Test
 *
 * Tests each Salesforce object separately:
 * 1. Group workflows by object
 * 2. Test each object with ALL its workflows
 * 3. Use REAL MCP workflow_transform endpoint
 * 4. Save all JSON, prompts, XML results
 * 5. Analyze object-level patterns
 */

import fs from 'fs';
import path from 'path';
import http from 'http';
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

class ObjectByObjectRealTest {
  constructor() {
    this.timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    this.resultsDir = path.join(__dirname, '..', 'test-results', 'object-by-object', this.timestamp);
    this.orgId = null; // Loaded in init
    this.apiUrl = 'http://localhost:3001';

    this.results = {
      totalObjects: 0,
      totalWorkflows: 0,
      successCount: 0,
      failureCount: 0,
      objectResults: {},
      startTime: null,
      endTime: null
    };
  }

  async runObjectByObjectTest() {
    // Load org from registry
    this.orgId = process.argv[2] || await getOrgIdFromRegistry();
    if (!this.orgId) {
      throw new Error('No org ID provided. Pass org ID as argument or configure an org in the registry.');
    }

    console.log('🚀 REAL OBJECT-BY-OBJECT COALESCING TEST');
    console.log('='.repeat(60));
    console.log(`📋 Using org: ${this.orgId}`);
    console.log(`Timestamp: ${new Date().toISOString()}`);
    console.log(`Results directory: ${this.resultsDir}`);
    console.log('');

    // Create results directory
    fs.mkdirSync(this.resultsDir, { recursive: true });
    this.results.startTime = new Date();

    try {
      // STEP 1: Load and group workflows by object
      console.log('📁 STEP 1: Loading and grouping workflows by object...');
      const objectGroups = await this.loadAndGroupWorkflows();

      // STEP 2: Test each object separately
      console.log('\n🔧 STEP 2: Testing each object with ALL its workflows...');
      await this.testEachObject(objectGroups);

      // STEP 3: Analyze results
      console.log('\n📊 STEP 3: Analyzing object-level results...');
      await this.analyzeObjectResults();

      this.results.endTime = new Date();
      const duration = (this.results.endTime - this.results.startTime) / 1000;
      console.log(`\n✅ TEST COMPLETE! Duration: ${duration.toFixed(1)}s`);
      console.log(`Results saved to: ${this.resultsDir}`);

    } catch (error) {
      console.error('❌ Test failed:', error.message);
      this.saveError(error);
      process.exit(1);
    }
  }

  async loadAndGroupWorkflows() {
    const dataFile = path.join(__dirname, '..', 'all-lead-workflows.json');
    const rawData = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
    const allWorkflows = rawData.workflowData || rawData.workflows || [];

    console.log(`   ✅ Loaded ${allWorkflows.length} total workflows`);

    // Group by object
    const objectGroups = {};
    allWorkflows.forEach(workflow => {
      const objectName = workflow.objectApiName || workflow.TableEnumOrId || 'Unknown';
      if (!objectGroups[objectName]) {
        objectGroups[objectName] = [];
      }
      objectGroups[objectName].push(workflow);
    });

    // Sort objects by workflow count (descending)
    const sortedObjects = Object.entries(objectGroups)
      .sort(([,a], [,b]) => b.length - a.length)
      .reduce((acc, [key, value]) => {
        acc[key] = value;
        return acc;
      }, {});

    console.log('\n   📊 Objects and workflow counts:');
    Object.entries(sortedObjects).forEach(([object, workflows]) => {
      const activeCount = workflows.filter(w => w.active !== false).length;
      console.log(`      ${object}: ${workflows.length} total (${activeCount} active)`);
    });

    // Save object grouping
    const groupingFile = path.join(this.resultsDir, '01-object-grouping.json');
    fs.writeFileSync(groupingFile, JSON.stringify({
      timestamp: new Date().toISOString(),
      totalWorkflows: allWorkflows.length,
      objectCount: Object.keys(sortedObjects).length,
      objectGroups: Object.fromEntries(
        Object.entries(sortedObjects).map(([obj, workflows]) => [
          obj,
          {
            count: workflows.length,
            activeCount: workflows.filter(w => w.active !== false).length,
            workflowIds: workflows.map(w => w.Id || w.workflowId)
          }
        ])
      )
    }, null, 2));

    this.results.totalObjects = Object.keys(sortedObjects).length;
    this.results.totalWorkflows = allWorkflows.length;

    return sortedObjects;
  }

  async testEachObject(objectGroups) {
    let objectIndex = 0;
    const totalObjects = Object.keys(objectGroups).length;

    for (const [objectName, workflows] of Object.entries(objectGroups)) {
      objectIndex++;
      console.log(`\n[${objectIndex}/${totalObjects}] Testing ${objectName} (${workflows.length} workflows)`);

      const objectResult = {
        objectName,
        totalWorkflows: workflows.length,
        activeWorkflows: workflows.filter(w => w.active !== false).length,
        successCount: 0,
        failureCount: 0,
        workflowResults: [],
        startTime: new Date(),
        endTime: null,
        avgProcessingTime: 0
      };

      // Test active workflows for this object
      const activeWorkflows = workflows.filter(w => w.active !== false);
      console.log(`   Testing ${activeWorkflows.length} active workflows...`);

      const processingTimes = [];

      for (let i = 0; i < activeWorkflows.length; i++) {
        const workflow = activeWorkflows[i];
        console.log(`   [${i + 1}/${activeWorkflows.length}] ${workflow.name || workflow.Name}`);

        try {
          // Create MCP request exactly like the working test
          const mcpRequest = {
            action: 'workflow_transform',
            orgId: this.orgId,
            userId: 'admin',
            body: {
              workflow: workflow,
              options: { validateOnly: false }
            }
          };

          // Save individual workflow input
          const inputFile = path.join(this.resultsDir, `${objectName}_${i + 1}_input.json`);
          fs.writeFileSync(inputFile, JSON.stringify({
            objectName,
            workflowIndex: i + 1,
            workflow,
            mcpRequest
          }, null, 2));

          // Call REAL MCP API
          const startTime = Date.now();
          const response = await this.callMCPAPI(mcpRequest);
          const processingTime = Date.now() - startTime;
          processingTimes.push(processingTime);

          // Save response
          const responseFile = path.join(this.resultsDir, `${objectName}_${i + 1}_response.json`);
          fs.writeFileSync(responseFile, JSON.stringify({
            processingTime: `${processingTime}ms`,
            success: response.success || false,
            response
          }, null, 2));

          // Save XML if generated
          if (response.success && response.data?.data?.flowXml) {
            const xmlFile = path.join(this.resultsDir, `${objectName}_${i + 1}_flow.xml`);
            fs.writeFileSync(xmlFile, response.data.data.flowXml);
          }

          if (response.success) {
            console.log(`      ✅ Success (${processingTime}ms)`);
            objectResult.successCount++;
            this.results.successCount++;
          } else {
            console.log(`      ❌ Failed: ${response.error || 'Unknown error'}`);
            objectResult.failureCount++;
            this.results.failureCount++;
          }

          objectResult.workflowResults.push({
            workflowName: workflow.name || workflow.Name,
            workflowId: workflow.Id || workflow.workflowId,
            success: response.success || false,
            processingTime,
            error: response.success ? null : (response.error || 'Unknown error')
          });

        } catch (error) {
          console.log(`      ❌ Error: ${error.message}`);
          objectResult.failureCount++;
          this.results.failureCount++;

          objectResult.workflowResults.push({
            workflowName: workflow.name || workflow.Name,
            workflowId: workflow.Id || workflow.workflowId,
            success: false,
            processingTime: 0,
            error: error.message
          });
        }
      }

      objectResult.endTime = new Date();
      objectResult.avgProcessingTime = processingTimes.length > 0 ?
        Math.round(processingTimes.reduce((a, b) => a + b, 0) / processingTimes.length) : 0;

      // Save object results
      const objectFile = path.join(this.resultsDir, `${objectName}_summary.json`);
      fs.writeFileSync(objectFile, JSON.stringify(objectResult, null, 2));

      const successRate = objectResult.activeWorkflows > 0 ?
        (objectResult.successCount / objectResult.activeWorkflows * 100).toFixed(1) : 0;

      console.log(`   📊 ${objectName} Summary:`);
      console.log(`      Success Rate: ${successRate}% (${objectResult.successCount}/${objectResult.activeWorkflows})`);
      console.log(`      Avg Processing: ${objectResult.avgProcessingTime}ms`);

      this.results.objectResults[objectName] = objectResult;
    }
  }

  async analyzeObjectResults() {
    const analysis = {
      timestamp: new Date().toISOString(),
      summary: {
        totalObjects: this.results.totalObjects,
        totalWorkflows: this.results.totalWorkflows,
        overallSuccessCount: this.results.successCount,
        overallFailureCount: this.results.failureCount,
        overallSuccessRate: this.results.totalWorkflows > 0 ?
          ((this.results.successCount / this.results.totalWorkflows) * 100).toFixed(1) : 0
      },
      objectBreakdown: {},
      topPerformingObjects: [],
      problemObjects: [],
      processingMetrics: {
        fastestObject: null,
        slowestObject: null,
        avgProcessingTime: 0
      }
    };

    const processingTimes = [];
    const objectPerformance = [];

    // Analyze each object
    Object.entries(this.results.objectResults).forEach(([objectName, result]) => {
      const successRate = result.activeWorkflows > 0 ?
        (result.successCount / result.activeWorkflows * 100) : 0;

      analysis.objectBreakdown[objectName] = {
        workflowCount: result.activeWorkflows,
        successCount: result.successCount,
        failureCount: result.failureCount,
        successRate: parseFloat(successRate.toFixed(1)),
        avgProcessingTime: result.avgProcessingTime
      };

      objectPerformance.push({
        objectName,
        successRate: parseFloat(successRate.toFixed(1)),
        avgProcessingTime: result.avgProcessingTime,
        workflowCount: result.activeWorkflows
      });

      if (result.avgProcessingTime > 0) {
        processingTimes.push(result.avgProcessingTime);
      }
    });

    // Sort by success rate
    objectPerformance.sort((a, b) => b.successRate - a.successRate);

    analysis.topPerformingObjects = objectPerformance
      .filter(obj => obj.successRate >= 80)
      .slice(0, 5);

    analysis.problemObjects = objectPerformance
      .filter(obj => obj.successRate < 80)
      .slice(0, 5);

    // Processing metrics
    if (processingTimes.length > 0) {
      analysis.processingMetrics.avgProcessingTime = Math.round(
        processingTimes.reduce((a, b) => a + b, 0) / processingTimes.length
      );

      const fastestObj = objectPerformance.reduce((min, obj) =>
        obj.avgProcessingTime < min.avgProcessingTime ? obj : min
      );
      const slowestObj = objectPerformance.reduce((max, obj) =>
        obj.avgProcessingTime > max.avgProcessingTime ? obj : max
      );

      analysis.processingMetrics.fastestObject = fastestObj;
      analysis.processingMetrics.slowestObject = slowestObj;
    }

    // Save analysis
    const analysisFile = path.join(this.resultsDir, '99-final-analysis.json');
    fs.writeFileSync(analysisFile, JSON.stringify(analysis, null, 2));

    // Print summary
    console.log('\n📊 FINAL ANALYSIS:');
    console.log(`   Overall Success Rate: ${analysis.summary.overallSuccessRate}%`);
    console.log(`   Total Workflows Tested: ${analysis.summary.totalWorkflows}`);
    console.log(`   Average Processing Time: ${analysis.processingMetrics.avgProcessingTime}ms`);

    if (analysis.topPerformingObjects.length > 0) {
      console.log('\n   🏆 Top Performing Objects:');
      analysis.topPerformingObjects.forEach(obj => {
        console.log(`      ${obj.objectName}: ${obj.successRate}% (${obj.workflowCount} workflows)`);
      });
    }

    if (analysis.problemObjects.length > 0) {
      console.log('\n   ⚠️ Objects Needing Attention:');
      analysis.problemObjects.forEach(obj => {
        console.log(`      ${obj.objectName}: ${obj.successRate}% (${obj.workflowCount} workflows)`);
      });
    }

    return analysis;
  }

  async callMCPAPI(mcpRequest) {
    return new Promise((resolve) => {
      const postData = JSON.stringify(mcpRequest);
      const options = {
        hostname: 'localhost',
        port: 3001,
        path: '/api/mcp/request',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData),
          'X-Org-Id': this.orgId
        },
        timeout: 120000
      };

      const req = http.request(options, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try {
            const response = JSON.parse(data);
            resolve(response);
          } catch (e) {
            resolve({
              success: false,
              error: `Failed to parse response: ${e.message}`
            });
          }
        });
      });

      req.on('error', (err) => {
        resolve({ success: false, error: err.message });
      });

      req.on('timeout', () => {
        req.destroy();
        resolve({ success: false, error: 'Request timeout after 120s' });
      });

      req.write(postData);
      req.end();
    });
  }

  saveError(error) {
    const errorFile = path.join(this.resultsDir, 'error.json');
    fs.writeFileSync(errorFile, JSON.stringify({
      timestamp: new Date().toISOString(),
      message: error.message,
      stack: error.stack
    }, null, 2));
  }
}

// Run the test
if (import.meta.url === `file://${process.argv[1]}`) {
  const tester = new ObjectByObjectRealTest();
  tester.runObjectByObjectTest().catch(console.error);
}

export default ObjectByObjectRealTest;