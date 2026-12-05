#!/usr/bin/env node
/**
 * REAL Object-Level Coalescing Test
 *
 * Test 1: Send ALL Lead workflows to get recommendations
 *         Save: JSON input, prompts, recommendations
 *
 * Test 2: Take recommendations and run coalesce service
 *         Save: prompts, XML outputs
 *
 * Analyze everything for correctness
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import http from 'http';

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

class RealObjectCoalescingTest {
  constructor() {
    this.baseUrl = 'http://localhost:3001';
    this.timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    this.resultsDir = path.join(__dirname, '..', 'test-results', 'real-coalescing', this.timestamp);
    this.orgId = null; // Loaded in init
  }

  async runFullTest() {
    // Load org from registry
    this.orgId = process.argv[2] || await getOrgIdFromRegistry();
    if (!this.orgId) {
      throw new Error('No org ID provided. Pass org ID as argument or configure an org in the registry.');
    }

    console.log('🚀 REAL OBJECT-LEVEL COALESCING TEST');
    console.log('='.repeat(60));
    console.log(`📋 Using org: ${this.orgId}`);
    console.log(`Timestamp: ${new Date().toISOString()}`);
    console.log(`Results directory: ${this.resultsDir}`);
    console.log('');

    // Create results directory
    fs.mkdirSync(this.resultsDir, { recursive: true });

    try {
      // PHASE 1: Load ALL Lead workflows
      console.log('📁 PHASE 1: Loading ALL Lead workflows...');
      const leadWorkflows = await this.loadLeadWorkflows();

      // PHASE 2: Get recommendations for ALL Lead workflows
      console.log('\n💡 PHASE 2: Getting recommendations for ALL Lead workflows...');
      const recommendations = await this.getRecommendations(leadWorkflows);

      // PHASE 3: Run coalesce service with recommendations
      console.log('\n🔧 PHASE 3: Running coalesce service...');
      const coalescingResults = await this.runCoalesceService(recommendations, leadWorkflows);

      // PHASE 4: Analyze results
      console.log('\n📊 PHASE 4: Analyzing results...');
      await this.analyzeResults(recommendations, coalescingResults);

      console.log('\n✅ TEST COMPLETE! Check results in:', this.resultsDir);

    } catch (error) {
      console.error('❌ Test failed:', error.message);
      this.saveError(error);
      process.exit(1);
    }
  }

  async loadLeadWorkflows() {
    const dataFile = path.join(__dirname, '..', 'all-lead-workflows.json');
    const rawData = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
    const leadWorkflows = (rawData.workflowData || rawData.workflows || [])
      .filter(w => w.objectApiName === 'Lead');

    console.log(`   ✅ Loaded ${leadWorkflows.length} Lead workflows`);

    // Save all Lead workflows
    const inputFile = path.join(this.resultsDir, '01-all-lead-workflows-input.json');
    fs.writeFileSync(inputFile, JSON.stringify({
      objectName: 'Lead',
      workflowCount: leadWorkflows.length,
      workflows: leadWorkflows
    }, null, 2));
    console.log(`   💾 Saved input: ${path.basename(inputFile)}`);

    return leadWorkflows;
  }

  async getRecommendations(workflows) {
    console.log(`   📤 Sending ${workflows.length} workflows to recommendations API...`);

    const requestData = {
      orgId: this.orgId,
      analysisResults: {
        workflowData: workflows,
        objectAnalysis: {
          Lead: {
            workflowCount: workflows.length,
            activeCount: workflows.filter(w => w.active).length
          }
        }
      },
      options: {
        includeCoalescingRecommendations: true,
        optimizationLevel: 'aggressive'
      }
    };

    // Save request
    const requestFile = path.join(this.resultsDir, '02-recommendations-request.json');
    fs.writeFileSync(requestFile, JSON.stringify(requestData, null, 2));
    console.log(`   💾 Saved request: ${path.basename(requestFile)}`);

    // Call API
    const startTime = Date.now();
    const response = await this.callAPI('/api/ai/workflow/generate-recommendations', requestData);
    const duration = Date.now() - startTime;

    // Save response
    const responseFile = path.join(this.resultsDir, '03-recommendations-response.json');
    fs.writeFileSync(responseFile, JSON.stringify({
      duration: `${duration}ms`,
      success: response.success || false,
      response
    }, null, 2));
    console.log(`   💾 Saved response: ${path.basename(responseFile)}`);
    console.log(`   ⏱️ Duration: ${duration}ms`);

    if (response.success && response.data) {
      console.log(`   ✅ Got recommendations: ${response.data.recommendations?.length || 0} items`);
      return response.data;
    } else {
      console.log(`   ⚠️ Recommendations failed: ${response.error || 'Unknown error'}`);
      return null;
    }
  }

  async runCoalesceService(recommendations, workflows) {
    if (!recommendations) {
      console.log('   ⚠️ No recommendations to process');
      return null;
    }

    // Group workflows for coalescing (first 10 for testing)
    const testGroup = workflows.slice(0, 10);
    console.log(`   📤 Coalescing ${testGroup.length} workflows...`);

    const coalescingRequest = {
      orgId: this.orgId,
      workflowGroup: testGroup,
      options: {
        groupId: 'lead-coalesce-test',
        optimizationLevel: 'moderate',
        preserveBusinessLogic: true,
        recommendations: recommendations.recommendations
      }
    };

    // Save coalescing request
    const coalescingRequestFile = path.join(this.resultsDir, '04-coalescing-request.json');
    fs.writeFileSync(coalescingRequestFile, JSON.stringify(coalescingRequest, null, 2));
    console.log(`   💾 Saved coalescing request: ${path.basename(coalescingRequestFile)}`);

    // Call coalescing API
    const startTime = Date.now();
    const response = await this.callAPI('/api/ai/workflow/coalesce', coalescingRequest);
    const duration = Date.now() - startTime;

    // Save coalescing response
    const coalescingResponseFile = path.join(this.resultsDir, '05-coalescing-response.json');
    fs.writeFileSync(coalescingResponseFile, JSON.stringify({
      duration: `${duration}ms`,
      success: response.success || false,
      response
    }, null, 2));
    console.log(`   💾 Saved coalescing response: ${path.basename(coalescingResponseFile)}`);
    console.log(`   ⏱️ Duration: ${duration}ms`);

    // If we got coalesced groups, try to transform to XML
    if (response.success && response.data?.coalescedGroups) {
      console.log(`   🔄 Transforming to XML...`);
      await this.transformToXML(response.data.coalescedGroups);
    }

    return response;
  }

  async transformToXML(coalescedGroups) {
    const transformRequest = {
      orgId: this.orgId,
      coalescedGroups: coalescedGroups,
      options: {
        generateXML: true,
        validateXML: true
      }
    };

    // Save transform request
    const transformRequestFile = path.join(this.resultsDir, '06-transform-request.json');
    fs.writeFileSync(transformRequestFile, JSON.stringify(transformRequest, null, 2));

    // Call transform API
    const response = await this.callAPI('/api/ai/workflow/transform-coalesced', transformRequest);

    // Save transform response
    const transformResponseFile = path.join(this.resultsDir, '07-transform-response.json');
    fs.writeFileSync(transformResponseFile, JSON.stringify(response, null, 2));

    // Save individual XML files if generated
    if (response.success && response.data?.flows) {
      response.data.flows.forEach((flow, index) => {
        if (flow.xml) {
          const xmlFile = path.join(this.resultsDir, `08-flow-${index + 1}.xml`);
          fs.writeFileSync(xmlFile, flow.xml);
          console.log(`   💾 Saved XML: ${path.basename(xmlFile)}`);
        }
      });
    }

    return response;
  }

  async analyzeResults(recommendations, coalescingResults) {
    const analysis = {
      timestamp: new Date().toISOString(),
      summary: {
        recommendationsReceived: !!recommendations,
        recommendationCount: recommendations?.recommendations?.length || 0,
        coalescingAttempted: !!coalescingResults,
        coalescingSuccess: coalescingResults?.success || false
      },
      recommendations: {
        types: this.analyzeRecommendationTypes(recommendations),
        priorities: this.analyzeRecommendationPriorities(recommendations)
      },
      coalescing: {
        inputWorkflows: coalescingResults?.response?.inputCount || 0,
        outputGroups: coalescingResults?.response?.data?.coalescedGroups?.length || 0,
        reductionRatio: 'N/A'
      },
      errors: []
    };

    // Calculate reduction ratio if possible
    if (analysis.coalescing.inputWorkflows > 0 && analysis.coalescing.outputGroups > 0) {
      const ratio = ((analysis.coalescing.inputWorkflows - analysis.coalescing.outputGroups) /
                     analysis.coalescing.inputWorkflows * 100).toFixed(1);
      analysis.coalescing.reductionRatio = `${ratio}%`;
    }

    // Check for errors
    if (!recommendations) {
      analysis.errors.push('Failed to get recommendations');
    }
    if (coalescingResults && !coalescingResults.success) {
      analysis.errors.push(`Coalescing failed: ${coalescingResults.response?.error || 'Unknown error'}`);
    }

    // Save analysis
    const analysisFile = path.join(this.resultsDir, '09-analysis-results.json');
    fs.writeFileSync(analysisFile, JSON.stringify(analysis, null, 2));

    // Print summary
    console.log('\n📊 ANALYSIS SUMMARY:');
    console.log(`   Recommendations: ${analysis.summary.recommendationCount}`);
    console.log(`   Coalescing Success: ${analysis.summary.coalescingSuccess}`);
    console.log(`   Workflow Reduction: ${analysis.coalescing.reductionRatio}`);
    if (analysis.errors.length > 0) {
      console.log(`   ⚠️ Errors: ${analysis.errors.join(', ')}`);
    }

    return analysis;
  }

  analyzeRecommendationTypes(recommendations) {
    if (!recommendations?.recommendations) return {};

    const types = {};
    recommendations.recommendations.forEach(rec => {
      const type = rec.category || rec.type || 'unknown';
      types[type] = (types[type] || 0) + 1;
    });
    return types;
  }

  analyzeRecommendationPriorities(recommendations) {
    if (!recommendations?.recommendations) return {};

    const priorities = {};
    recommendations.recommendations.forEach(rec => {
      const priority = rec.priority || 'unknown';
      priorities[priority] = (priorities[priority] || 0) + 1;
    });
    return priorities;
  }

  async callAPI(endpoint, body) {
    return new Promise((resolve) => {
      const postData = JSON.stringify(body);
      const options = {
        hostname: 'localhost',
        port: 3001,
        path: endpoint,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData),
          'x-org-id': this.orgId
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
              error: `Failed to parse response: ${e.message}`,
              rawResponse: data.substring(0, 1000)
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
  const tester = new RealObjectCoalescingTest();
  tester.runFullTest().catch(console.error);
}

export default RealObjectCoalescingTest;