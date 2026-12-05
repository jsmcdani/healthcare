#!/usr/bin/env node
/**
 * Comprehensive Coalescing Test Suite
 *
 * Tests object-level workflow coalescing through the complete pipeline:
 * 1. Object-level analysis and grouping
 * 2. Coalescing recommendations generation
 * 3. Actual API coalescing with full saves (JSON input, prompts, XML output)
 * 4. Results analysis and metrics
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class ComprehensiveCoalescingTester {
  constructor() {
    this.baseUrl = 'http://localhost:3001';
    this.testResults = [];
    this.timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    this.resultsDir = path.join(__dirname, '..', 'test-results', 'coalescing', this.timestamp);
  }

  async runFullCoalescingTest() {
    console.log('🚀 COMPREHENSIVE COALESCING TEST SUITE');
    console.log('='.repeat(60));
    console.log(`Timestamp: ${new Date().toISOString()}`);
    console.log(`Results directory: ${this.resultsDir}`);
    console.log('');

    try {
      // Create results directory
      fs.mkdirSync(this.resultsDir, { recursive: true });

      // Load workflow data
      const workflows = await this.loadWorkflowData();

      // Phase 1: Object-level analysis
      const objectGroups = await this.performObjectLevelAnalysis(workflows);

      // Phase 2: Generate coalescing recommendations
      const recommendations = await this.generateCoalescingRecommendations(objectGroups);

      // Phase 3: Test actual coalescing through API
      const coalescingResults = await this.testCoalescingAPI(objectGroups, recommendations);

      // Phase 4: Analyze and save results
      await this.analyzeAndSaveResults(objectGroups, recommendations, coalescingResults);

      // Generate final report
      this.generateFinalReport();

    } catch (error) {
      console.error('❌ Test suite failed:', error.message);
      this.saveErrorReport(error);
      process.exit(1);
    }
  }

  async loadWorkflowData() {
    console.log('📁 Loading workflow data...');

    const dataFile = path.join(__dirname, '..', 'all-lead-workflows.json');
    if (!fs.existsSync(dataFile)) {
      throw new Error('Workflow data file not found');
    }

    const rawData = JSON.parse(fs.readFileSync(dataFile, 'utf8'));

    // Handle different data structures
    let workflows = rawData;
    if (!Array.isArray(rawData)) {
      // If it's an object with a workflows property
      if (rawData.workflowData && Array.isArray(rawData.workflowData)) {
        workflows = rawData.workflowData;
      } else if (rawData.workflows && Array.isArray(rawData.workflows)) {
        workflows = rawData.workflows;
      } else if (rawData.training && Array.isArray(rawData.training)) {
        workflows = rawData.training;
      } else {
        // Try to extract array from first property
        const keys = Object.keys(rawData);
        if (keys.length > 0 && Array.isArray(rawData[keys[0]])) {
          workflows = rawData[keys[0]];
        } else {
          workflows = [];
        }
      }
    }

    console.log(`✅ Loaded ${workflows.length} workflows`);

    // Filter to active workflows only for coalescing
    const activeWorkflows = workflows.filter(w => w.active !== false);
    console.log(`   Active workflows: ${activeWorkflows.length}`);

    return activeWorkflows;
  }

  async performObjectLevelAnalysis(workflows) {
    console.log('\n📊 Phase 1: Object-Level Analysis');
    console.log('-'.repeat(40));

    // Group workflows by object
    const objectGroups = {};

    workflows.forEach(workflow => {
      const object = workflow.objectApiName || workflow.TableEnumOrId || 'Unknown';
      if (!objectGroups[object]) {
        objectGroups[object] = [];
      }
      objectGroups[object].push(workflow);
    });

    // Analyze each object group
    const analysisResults = {};

    for (const [object, objectWorkflows] of Object.entries(objectGroups)) {
      console.log(`\nAnalyzing ${object}: ${objectWorkflows.length} workflows`);

      const analysis = {
        object,
        workflowCount: objectWorkflows.length,
        workflows: objectWorkflows,
        complexity: this.analyzeGroupComplexity(objectWorkflows),
        commonPatterns: this.findCommonPatterns(objectWorkflows),
        coalescingPotential: this.assessCoalescingPotential(objectWorkflows)
      };

      analysisResults[object] = analysis;

      // Save object-level analysis
      const analysisFile = path.join(this.resultsDir, `analysis-${object.toLowerCase()}.json`);
      fs.writeFileSync(analysisFile, JSON.stringify(analysis, null, 2));

      console.log(`   Complexity: ${analysis.complexity.level}`);
      console.log(`   Common patterns: ${analysis.commonPatterns.length}`);
      console.log(`   Coalescing potential: ${analysis.coalescingPotential.score}/10`);
    }

    return analysisResults;
  }

  analyzeGroupComplexity(workflows) {
    let totalActions = 0;
    let totalCriteria = 0;
    let hasFormulas = false;
    let hasTimeTriggers = false;

    workflows.forEach(workflow => {
      const metadata = workflow.Metadata || workflow.metadata || {};
      const actions = metadata.actions || [];
      const criteria = metadata.criteriaItems || [];

      totalActions += actions.length;
      totalCriteria += criteria.length;

      if (metadata.formula) hasFormulas = true;
      if (metadata.workflowTimeTriggers?.length > 0) hasTimeTriggers = true;
    });

    const avgActions = totalActions / workflows.length;
    const avgCriteria = totalCriteria / workflows.length;

    let level = 'simple';
    if (avgActions > 3 || avgCriteria > 2 || hasFormulas || hasTimeTriggers) {
      level = 'complex';
    } else if (avgActions > 1 || avgCriteria > 0) {
      level = 'moderate';
    }

    return {
      level,
      avgActions: avgActions.toFixed(2),
      avgCriteria: avgCriteria.toFixed(2),
      hasFormulas,
      hasTimeTriggers,
      totalActions,
      totalCriteria
    };
  }

  findCommonPatterns(workflows) {
    const patterns = [];
    const triggerTypes = {};
    const actionTypes = {};
    const fieldUpdates = {};

    workflows.forEach(workflow => {
      const metadata = workflow.Metadata || workflow.metadata || {};

      // Count trigger types
      const trigger = metadata.triggerType || 'onCreateOrTriggeringUpdate';
      triggerTypes[trigger] = (triggerTypes[trigger] || 0) + 1;

      // Count action types
      (metadata.actions || []).forEach(action => {
        const type = action.type || action.name || 'Unknown';
        actionTypes[type] = (actionTypes[type] || 0) + 1;

        // Track field updates
        if (type === 'FieldUpdate' && action.field) {
          fieldUpdates[action.field] = (fieldUpdates[action.field] || 0) + 1;
        }
      });
    });

    // Identify patterns
    if (Object.keys(triggerTypes).length === 1) {
      patterns.push({
        type: 'uniform_trigger',
        description: 'All workflows use the same trigger type',
        value: Object.keys(triggerTypes)[0]
      });
    }

    // Find duplicate field updates
    Object.entries(fieldUpdates).forEach(([field, count]) => {
      if (count > 1) {
        patterns.push({
          type: 'duplicate_field_update',
          description: `Field "${field}" is updated by ${count} workflows`,
          field,
          count
        });
      }
    });

    // Find common action patterns
    Object.entries(actionTypes).forEach(([type, count]) => {
      if (count > workflows.length * 0.5) {
        patterns.push({
          type: 'common_action',
          description: `${type} is used in >50% of workflows`,
          actionType: type,
          percentage: ((count / workflows.length) * 100).toFixed(1)
        });
      }
    });

    return patterns;
  }

  assessCoalescingPotential(workflows) {
    let score = 0;
    const reasons = [];

    // Same object = +3 points
    score += 3;
    reasons.push('All workflows on same object (+3)');

    // Check for similar triggers
    const triggers = [...new Set(workflows.map(w =>
      w.Metadata?.triggerType || w.metadata?.triggerType || 'unknown'
    ))];

    if (triggers.length === 1) {
      score += 2;
      reasons.push('Uniform trigger type (+2)');
    } else if (triggers.length <= 2) {
      score += 1;
      reasons.push('Similar trigger types (+1)');
    }

    // Check for duplicate actions
    const fieldUpdateMap = {};
    let duplicateFields = 0;

    workflows.forEach(workflow => {
      const actions = workflow.Metadata?.actions || workflow.metadata?.actions || [];
      actions.forEach(action => {
        if (action.type === 'FieldUpdate' && action.field) {
          fieldUpdateMap[action.field] = (fieldUpdateMap[action.field] || 0) + 1;
        }
      });
    });

    Object.values(fieldUpdateMap).forEach(count => {
      if (count > 1) duplicateFields++;
    });

    if (duplicateFields > 0) {
      score += Math.min(duplicateFields, 3);
      reasons.push(`${duplicateFields} duplicate field updates (+${Math.min(duplicateFields, 3)})`);
    }

    // Check complexity
    const avgActions = workflows.reduce((sum, w) =>
      sum + (w.Metadata?.actions?.length || w.metadata?.actions?.length || 0), 0
    ) / workflows.length;

    if (avgActions < 2) {
      score += 2;
      reasons.push('Simple workflows easy to consolidate (+2)');
    } else if (avgActions < 4) {
      score += 1;
      reasons.push('Moderate complexity manageable (+1)');
    }

    return {
      score: Math.min(score, 10),
      reasons,
      recommendation: score >= 7 ? 'Highly recommended' :
                     score >= 5 ? 'Recommended' :
                     score >= 3 ? 'Consider' : 'Not recommended'
    };
  }

  async generateCoalescingRecommendations(objectGroups) {
    console.log('\n💡 Phase 2: Generating Coalescing Recommendations');
    console.log('-'.repeat(40));

    const recommendations = [];

    for (const [object, analysis] of Object.entries(objectGroups)) {
      if (analysis.workflowCount < 2) {
        console.log(`   ${object}: Skip - only 1 workflow`);
        continue;
      }

      if (analysis.coalescingPotential.score < 3) {
        console.log(`   ${object}: Skip - low potential (${analysis.coalescingPotential.score}/10)`);
        continue;
      }

      console.log(`\n   ${object}: Generating recommendations...`);

      try {
        // Call the cross-object analysis API
        const response = await this.callAPI('/api/ai/workflow/analyze-cross-object', {
          workflowData: analysis.workflows,
          options: {
            focusObject: object,
            includeOptimizations: true,
            includeCoalescingRecommendations: true
          }
        });

        const recommendation = {
          object,
          workflowCount: analysis.workflowCount,
          coalescingScore: analysis.coalescingPotential.score,
          analysisResponse: response,
          suggestedGroups: this.createCoalescingGroups(analysis),
          priority: this.calculatePriority(analysis)
        };

        recommendations.push(recommendation);

        // Save recommendation
        const recFile = path.join(this.resultsDir, `recommendation-${object.toLowerCase()}.json`);
        fs.writeFileSync(recFile, JSON.stringify(recommendation, null, 2));

        console.log(`      ✅ Generated ${recommendation.suggestedGroups.length} coalescing groups`);
        console.log(`      Priority: ${recommendation.priority}`);

      } catch (error) {
        console.log(`      ❌ Failed to generate recommendations: ${error.message}`);
      }
    }

    return recommendations;
  }

  createCoalescingGroups(analysis) {
    const groups = [];
    const workflows = analysis.workflows;

    // Group by trigger type first
    const triggerGroups = {};
    workflows.forEach(workflow => {
      const trigger = workflow.Metadata?.triggerType || workflow.metadata?.triggerType || 'unknown';
      if (!triggerGroups[trigger]) {
        triggerGroups[trigger] = [];
      }
      triggerGroups[trigger].push(workflow);
    });

    // Create coalescing groups
    Object.entries(triggerGroups).forEach(([trigger, triggerWorkflows]) => {
      if (triggerWorkflows.length >= 2) {
        // Further group by similarity
        const similarityGroups = this.groupBySimilarity(triggerWorkflows);

        similarityGroups.forEach((group, index) => {
          if (group.length >= 2) {
            groups.push({
              groupId: `${analysis.object}_${trigger}_${index}`,
              object: analysis.object,
              trigger,
              workflowCount: group.length,
              workflows: group.map(w => ({
                id: w.Id,
                name: w.Name,
                active: w.active
              })),
              estimatedComplexity: this.estimateGroupComplexity(group),
              consolidationBenefit: this.calculateConsolidationBenefit(group)
            });
          }
        });
      }
    });

    return groups.sort((a, b) => b.consolidationBenefit - a.consolidationBenefit);
  }

  groupBySimilarity(workflows) {
    // Simple similarity grouping based on action types
    const groups = [];
    const used = new Set();

    workflows.forEach(workflow => {
      if (used.has(workflow.Id)) return;

      const group = [workflow];
      used.add(workflow.Id);

      const workflowActions = new Set(
        (workflow.Metadata?.actions || workflow.metadata?.actions || [])
          .map(a => a.type || a.name)
      );

      // Find similar workflows
      workflows.forEach(other => {
        if (used.has(other.Id)) return;

        const otherActions = new Set(
          (other.Metadata?.actions || other.metadata?.actions || [])
            .map(a => a.type || a.name)
        );

        // Calculate similarity
        const intersection = [...workflowActions].filter(x => otherActions.has(x));
        const union = new Set([...workflowActions, ...otherActions]);
        const similarity = union.size > 0 ? intersection.length / union.size : 0;

        if (similarity >= 0.5) {
          group.push(other);
          used.add(other.Id);
        }
      });

      if (group.length >= 2) {
        groups.push(group);
      }
    });

    return groups;
  }

  estimateGroupComplexity(workflows) {
    const totalActions = workflows.reduce((sum, w) =>
      sum + (w.Metadata?.actions?.length || w.metadata?.actions?.length || 0), 0
    );

    const uniqueActions = new Set();
    workflows.forEach(w => {
      (w.Metadata?.actions || w.metadata?.actions || []).forEach(a => {
        uniqueActions.add(a.type || a.name);
      });
    });

    return {
      totalActions,
      uniqueActionTypes: uniqueActions.size,
      level: totalActions > 10 ? 'high' : totalActions > 5 ? 'medium' : 'low'
    };
  }

  calculateConsolidationBenefit(workflows) {
    // Higher benefit for more workflows and more duplicate actions
    const baseScore = workflows.length * 10;

    const actionMap = {};
    workflows.forEach(w => {
      (w.Metadata?.actions || w.metadata?.actions || []).forEach(a => {
        const key = `${a.type}_${a.field || ''}`;
        actionMap[key] = (actionMap[key] || 0) + 1;
      });
    });

    const duplicateScore = Object.values(actionMap)
      .filter(count => count > 1)
      .reduce((sum, count) => sum + (count - 1) * 5, 0);

    return baseScore + duplicateScore;
  }

  calculatePriority(analysis) {
    const score = analysis.coalescingPotential.score;
    const workflowCount = analysis.workflowCount;

    if (score >= 8 && workflowCount >= 5) return 'HIGH';
    if (score >= 6 && workflowCount >= 3) return 'MEDIUM';
    if (score >= 4) return 'LOW';
    return 'MINIMAL';
  }

  async testCoalescingAPI(objectGroups, recommendations) {
    console.log('\n🔧 Phase 3: Testing Coalescing API');
    console.log('-'.repeat(40));

    const results = [];

    for (const recommendation of recommendations) {
      if (recommendation.suggestedGroups.length === 0) continue;

      console.log(`\n   Testing ${recommendation.object} coalescing...`);
      console.log(`   Groups to coalesce: ${recommendation.suggestedGroups.length}`);

      for (const group of recommendation.suggestedGroups.slice(0, 3)) { // Test top 3 groups
        console.log(`\n   Coalescing group: ${group.groupId}`);
        console.log(`   Workflows: ${group.workflowCount}`);

        try {
          // Get the actual workflow data for this group
          const groupWorkflows = objectGroups[recommendation.object].workflows
            .filter(w => group.workflows.some(gw => gw.id === w.Id));

          // Save the input JSON
          const inputFile = path.join(this.resultsDir, `coalesce-input-${group.groupId}.json`);
          fs.writeFileSync(inputFile, JSON.stringify({
            groupId: group.groupId,
            workflows: groupWorkflows
          }, null, 2));

          // Call coalescing API
          const startTime = Date.now();
          const response = await this.callAPI('/api/ai/workflow/coalesce', {
            workflowGroup: groupWorkflows,
            options: {
              groupId: group.groupId,
              optimizationLevel: 'aggressive',
              preserveBusinessLogic: true,
              includeAnalysis: true
            }
          });
          const duration = Date.now() - startTime;

          // Save the prompt that was sent
          const promptFile = path.join(this.resultsDir, `coalesce-prompt-${group.groupId}.txt`);
          if (response.debugInfo?.prompt) {
            fs.writeFileSync(promptFile, response.debugInfo.prompt);
          }

          // Save the LLM response
          const responseFile = path.join(this.resultsDir, `coalesce-response-${group.groupId}.json`);
          fs.writeFileSync(responseFile, JSON.stringify(response, null, 2));

          // Transform to XML if we got coalesced results
          let xmlResult = null;
          if (response.success && response.coalescedGroups) {
            console.log(`      ✅ Coalescing successful - transforming to XML...`);

            try {
              const transformResponse = await this.callAPI('/api/ai/workflow/transform-coalesced', {
                coalescedGroups: response.coalescedGroups,
                options: {
                  generateXML: true,
                  validateXML: true
                }
              });

              if (transformResponse.success && transformResponse.flows) {
                xmlResult = transformResponse.flows;

                // Save each Flow XML
                transformResponse.flows.forEach((flow, index) => {
                  const xmlFile = path.join(this.resultsDir, `coalesce-flow-${group.groupId}-${index}.xml`);
                  fs.writeFileSync(xmlFile, flow.xml || '');
                });

                console.log(`      ✅ Generated ${transformResponse.flows.length} Flow XMLs`);
              }
            } catch (xmlError) {
              console.log(`      ⚠️ XML generation failed: ${xmlError.message}`);
            }
          }

          const result = {
            groupId: group.groupId,
            object: recommendation.object,
            workflowCount: group.workflowCount,
            success: response.success,
            duration,
            coalescedGroups: response.coalescedGroups,
            xmlGenerated: xmlResult !== null,
            xmlCount: xmlResult?.length || 0,
            analysis: response.analysis,
            metrics: {
              originalWorkflows: group.workflowCount,
              consolidatedFlows: response.coalescedGroups?.length || 0,
              reductionRatio: group.workflowCount > 0 ?
                ((group.workflowCount - (response.coalescedGroups?.length || 0)) / group.workflowCount * 100).toFixed(1) : 0
            }
          };

          results.push(result);

          console.log(`      Duration: ${duration}ms`);
          console.log(`      Reduction: ${result.metrics.originalWorkflows} → ${result.metrics.consolidatedFlows} (${result.metrics.reductionRatio}%)`);

        } catch (error) {
          console.log(`      ❌ Coalescing failed: ${error.message}`);

          results.push({
            groupId: group.groupId,
            object: recommendation.object,
            workflowCount: group.workflowCount,
            success: false,
            error: error.message
          });
        }
      }
    }

    return results;
  }

  async analyzeAndSaveResults(objectGroups, recommendations, coalescingResults) {
    console.log('\n📈 Phase 4: Analyzing Results');
    console.log('-'.repeat(40));

    const analysis = {
      timestamp: new Date().toISOString(),
      summary: {
        totalObjects: Object.keys(objectGroups).length,
        totalWorkflows: Object.values(objectGroups).reduce((sum, g) => sum + g.workflowCount, 0),
        objectsWithRecommendations: recommendations.length,
        totalCoalescingGroups: recommendations.reduce((sum, r) => sum + r.suggestedGroups.length, 0),
        testedGroups: coalescingResults.length,
        successfulCoalescing: coalescingResults.filter(r => r.success).length,
        xmlGenerated: coalescingResults.filter(r => r.xmlGenerated).length
      },
      objectBreakdown: {},
      coalescingEfficiency: {},
      topPatterns: []
    };

    // Analyze by object
    Object.entries(objectGroups).forEach(([object, group]) => {
      const objectRec = recommendations.find(r => r.object === object);
      const objectResults = coalescingResults.filter(r => r.object === object);

      analysis.objectBreakdown[object] = {
        workflows: group.workflowCount,
        complexity: group.complexity.level,
        coalescingScore: group.coalescingPotential.score,
        recommendation: group.coalescingPotential.recommendation,
        suggestedGroups: objectRec?.suggestedGroups.length || 0,
        testedGroups: objectResults.length,
        successfulTests: objectResults.filter(r => r.success).length
      };
    });

    // Calculate efficiency metrics
    const successfulResults = coalescingResults.filter(r => r.success);
    if (successfulResults.length > 0) {
      const totalOriginal = successfulResults.reduce((sum, r) => sum + r.workflowCount, 0);
      const totalConsolidated = successfulResults.reduce((sum, r) => sum + (r.coalescedGroups?.length || 0), 0);

      analysis.coalescingEfficiency = {
        originalWorkflows: totalOriginal,
        consolidatedFlows: totalConsolidated,
        reductionCount: totalOriginal - totalConsolidated,
        reductionPercentage: ((totalOriginal - totalConsolidated) / totalOriginal * 100).toFixed(1),
        avgReductionRatio: (totalOriginal / totalConsolidated).toFixed(2)
      };
    }

    // Find top patterns
    const allPatterns = [];
    Object.values(objectGroups).forEach(group => {
      group.commonPatterns.forEach(pattern => {
        allPatterns.push({
          ...pattern,
          object: group.object,
          workflowCount: group.workflowCount
        });
      });
    });

    analysis.topPatterns = allPatterns
      .sort((a, b) => (b.count || 0) - (a.count || 0))
      .slice(0, 10);

    // Save comprehensive analysis
    const analysisFile = path.join(this.resultsDir, 'comprehensive-analysis.json');
    fs.writeFileSync(analysisFile, JSON.stringify(analysis, null, 2));

    // Display summary
    console.log('\n📊 Results Summary:');
    console.log(`   Total objects analyzed: ${analysis.summary.totalObjects}`);
    console.log(`   Total workflows: ${analysis.summary.totalWorkflows}`);
    console.log(`   Objects with recommendations: ${analysis.summary.objectsWithRecommendations}`);
    console.log(`   Coalescing groups tested: ${analysis.summary.testedGroups}`);
    console.log(`   Successful coalescing: ${analysis.summary.successfulCoalescing}`);
    console.log(`   XML Flows generated: ${analysis.summary.xmlGenerated}`);

    if (analysis.coalescingEfficiency.originalWorkflows > 0) {
      console.log('\n   Efficiency Metrics:');
      console.log(`   Workflow reduction: ${analysis.coalescingEfficiency.originalWorkflows} → ${analysis.coalescingEfficiency.consolidatedFlows}`);
      console.log(`   Reduction percentage: ${analysis.coalescingEfficiency.reductionPercentage}%`);
      console.log(`   Average consolidation ratio: ${analysis.coalescingEfficiency.avgReductionRatio}:1`);
    }

    return analysis;
  }

  async callAPI(endpoint, body) {
    const https = await import('https');
    const http = await import('http');
    const url = new URL(this.baseUrl + endpoint);

    return new Promise((resolve, reject) => {
      const client = url.protocol === 'https:' ? https.default : http.default;

      const postData = JSON.stringify(body);

      const options = {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData)
        },
        timeout: 120000 // 2 minute timeout for complex operations
      };

      const req = client.request(options, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try {
            const response = JSON.parse(data);
            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve(response);
            } else {
              reject(new Error(response.error || `API error: ${res.statusCode}`));
            }
          } catch (e) {
            reject(new Error(`Failed to parse response: ${e.message}`));
          }
        });
      });

      req.on('error', reject);
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Request timeout'));
      });

      req.write(postData);
      req.end();
    });
  }

  generateFinalReport() {
    console.log('\n' + '='.repeat(60));
    console.log('🎉 COMPREHENSIVE COALESCING TEST COMPLETE');
    console.log('='.repeat(60));

    // Load the comprehensive analysis
    const analysisFile = path.join(this.resultsDir, 'comprehensive-analysis.json');
    const analysis = JSON.parse(fs.readFileSync(analysisFile, 'utf8'));

    // Generate success metrics
    const successRate = analysis.summary.testedGroups > 0 ?
      (analysis.summary.successfulCoalescing / analysis.summary.testedGroups * 100).toFixed(1) : 0;

    const xmlSuccessRate = analysis.summary.successfulCoalescing > 0 ?
      (analysis.summary.xmlGenerated / analysis.summary.successfulCoalescing * 100).toFixed(1) : 0;

    console.log('\n📊 FINAL METRICS:');
    console.log(`✅ Coalescing Success Rate: ${successRate}%`);
    console.log(`✅ XML Generation Success: ${xmlSuccessRate}%`);
    console.log(`✅ Workflow Reduction: ${analysis.coalescingEfficiency.reductionPercentage || 0}%`);
    console.log(`✅ Test Results Saved: ${this.resultsDir}`);

    // Count saved artifacts
    const files = fs.readdirSync(this.resultsDir);
    const jsonFiles = files.filter(f => f.endsWith('.json')).length;
    const xmlFiles = files.filter(f => f.endsWith('.xml')).length;
    const txtFiles = files.filter(f => f.endsWith('.txt')).length;

    console.log('\n📁 Saved Artifacts:');
    console.log(`   JSON files: ${jsonFiles} (inputs, responses, analysis)`);
    console.log(`   XML files: ${xmlFiles} (generated Flows)`);
    console.log(`   Text files: ${txtFiles} (prompts)`);

    console.log('\n✨ Test suite completed successfully!');
  }

  saveErrorReport(error) {
    const errorReport = {
      timestamp: new Date().toISOString(),
      error: error.message,
      stack: error.stack,
      testResults: this.testResults
    };

    const errorFile = path.join(this.resultsDir, 'error-report.json');
    fs.writeFileSync(errorFile, JSON.stringify(errorReport, null, 2));

    console.log(`\n💾 Error report saved: ${errorFile}`);
  }
}

// Run the test
if (import.meta.url === `file://${process.argv[1]}`) {
  const tester = new ComprehensiveCoalescingTester();
  tester.runFullCoalescingTest().catch(console.error);
}

export default ComprehensiveCoalescingTester;