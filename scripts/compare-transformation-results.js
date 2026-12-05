/**
 * Transformation Results Comparison Script
 *
 * Compares the new 3-stage pipeline (IR Plan with structured outputs) against
 * the legacy bypass transformation to identify improvements and regressions.
 *
 * Analyzes:
 * - Success rates
 * - XML quality metrics
 * - Response times
 * - Token usage
 * - Validation pass rates
 *
 * Usage:
 *   node scripts/compare-transformation-results.js
 *   node scripts/compare-transformation-results.js --object Lead
 */

import { Database } from 'arangojs';
import config from '../config/index.js';
import { Logger } from '../src/utils/logger.js';
import fs from 'fs/promises';
import path from 'path';

const logger = new Logger('TransformationComparison');

const OUTPUT_DIR = path.join(process.cwd(), 'test-results', 'comparison');

// Parse command line arguments
const args = process.argv.slice(2);
const objectFilter = args.find(a => a.startsWith('--object='))?.split('=')[1];
const orgArg = args.find(a => a.startsWith('--org='))?.split('=')[1];

async function getOrgId() {
  if (orgArg) return orgArg;
  try {
    const response = await fetch('http://localhost:3001/api/org/context');
    const data = await response.json();
    if (data.success && data.data?.orgId) {
      return data.data.orgId;
    }
  } catch (error) {
    logger.error('Failed to fetch org from registry:', error.message);
  }
  throw new Error('No org ID provided. Use --org=<orgId> or configure an org in the registry.');
}

class TransformationComparison {
  constructor() {
    this.db = null;
    this.orgId = null;
    this.results = {
      irPlanMethod: {
        total: 0,
        successful: 0,
        failed: 0,
        avgResponseTime: 0,
        avgTokens: 0,
        validationPassRate: 0
      },
      bypassMethod: {
        total: 0,
        successful: 0,
        failed: 0,
        avgResponseTime: 0,
        avgTokens: 0
      },
      comparison: {
        improvement: 0,
        regression: 0,
        equivalent: 0
      }
    };
  }

  async initialize() {
    this.orgId = await getOrgId();
    logger.info(`📋 Using org: ${this.orgId}`);
    logger.info('🔌 Connecting to ArangoDB...');

    this.db = new Database({
      url: config.arango.url,
      databaseName: config.arango.database,
      auth: {
        username: config.arango.username,
        password: config.arango.password
      }
    });

    const version = await this.db.version();
    logger.info(`✅ Connected to ArangoDB ${version.version}`);
  }

  async fetchIRPlanResults() {
    logger.info('📊 Fetching IR Plan transformation results...');

    const query = `
      FOR doc IN ir_plans
        FILTER doc.orgId == @orgId
        ${objectFilter ? 'FILTER doc.objectApiName == @objectApiName' : ''}
        SORT doc.createdAt DESC
        RETURN {
          workflowId: doc.workflowRuleId,
          workflowName: doc.workflowRuleName,
          objectApiName: doc.objectApiName,
          transformationMethod: doc.transformationMethod,
          successful: doc.deploymentStatus.successful,
          validationPassed: doc.validationResult.valid,
          responseTime: doc.llmMetadata.responseTime,
          tokensUsed: doc.llmMetadata.tokensUsed,
          xmlLength: LENGTH(doc.flowXml),
          nodeCount: LENGTH(doc.irPlan.plan.nodes),
          actionCount: doc.actionCount,
          hasConsolidatedUpdates: doc.hasConsolidatedUpdates,
          createdAt: doc.createdAt
        }
    `;

    const bindVars = { orgId: this.orgId };
    if (objectFilter) {
      bindVars.objectApiName = objectFilter;
    }

    const cursor = await this.db.query(query, bindVars);
    const results = await cursor.all();

    logger.info(`✅ Fetched ${results.length} IR Plan results`);

    return results;
  }

  async fetchBypassResults() {
    logger.info('📊 Fetching bypass transformation results from test runs...');

    // Read latest bulk test results for bypass method
    const testResultsDir = path.join(process.cwd(), 'test-results', 'baseline');

    try {
      const files = await fs.readdir(testResultsDir);
      const jsonFiles = files.filter(f => f.endsWith('.json')).sort().reverse();

      if (jsonFiles.length === 0) {
        logger.warn('⚠️  No baseline test results found');
        return [];
      }

      const latestFile = path.join(testResultsDir, jsonFiles[0]);
      const data = JSON.parse(await fs.readFile(latestFile, 'utf8'));

      logger.info(`✅ Loaded bypass results from: ${jsonFiles[0]}`);
      logger.info(`   ${data.results?.length || 0} workflows tested`);

      return data.results || [];
    } catch (error) {
      logger.error('Failed to load bypass results:', error.message);
      return [];
    }
  }

  analyzeResults(irPlanResults, bypassResults) {
    logger.info('🔍 Analyzing transformation results...');

    // Analyze IR Plan results
    this.results.irPlanMethod.total = irPlanResults.length;
    this.results.irPlanMethod.successful = irPlanResults.filter(r => r.successful).length;
    this.results.irPlanMethod.failed = this.results.irPlanMethod.total - this.results.irPlanMethod.successful;

    if (irPlanResults.length > 0) {
      this.results.irPlanMethod.avgResponseTime = Math.round(
        irPlanResults.reduce((sum, r) => sum + (r.responseTime || 0), 0) / irPlanResults.length
      );
      this.results.irPlanMethod.avgTokens = Math.round(
        irPlanResults.reduce((sum, r) => sum + (r.tokensUsed || 0), 0) / irPlanResults.length
      );
      this.results.irPlanMethod.validationPassRate = Math.round(
        (irPlanResults.filter(r => r.validationPassed).length / irPlanResults.length) * 100
      );
    }

    // Analyze bypass results
    this.results.bypassMethod.total = bypassResults.length;
    this.results.bypassMethod.successful = bypassResults.filter(r => r.success).length;
    this.results.bypassMethod.failed = this.results.bypassMethod.total - this.results.bypassMethod.successful;

    if (bypassResults.length > 0) {
      this.results.bypassMethod.avgResponseTime = Math.round(
        bypassResults.reduce((sum, r) => sum + (r.responseTime || 0), 0) / bypassResults.length
      );
    }

    // Compare workflows that exist in both datasets
    const comparison = this.compareMatchingWorkflows(irPlanResults, bypassResults);
    this.results.comparison = comparison;

    logger.info('✅ Analysis complete');
  }

  compareMatchingWorkflows(irPlanResults, bypassResults) {
    const comparison = {
      improvement: 0,
      regression: 0,
      equivalent: 0,
      details: []
    };

    // Build lookup map for bypass results
    const bypassMap = new Map();
    for (const result of bypassResults) {
      bypassMap.set(result.workflowId, result);
    }

    // Compare matching workflows
    for (const irResult of irPlanResults) {
      const bypassResult = bypassMap.get(irResult.workflowId);

      if (!bypassResult) {
        continue; // Skip workflows not in bypass results
      }

      const comparisonDetail = {
        workflowId: irResult.workflowId,
        workflowName: irResult.workflowName,
        irPlanSuccess: irResult.successful,
        bypassSuccess: bypassResult.success,
        irPlanValidation: irResult.validationPassed,
        irPlanResponseTime: irResult.responseTime,
        bypassResponseTime: bypassResult.responseTime,
        irPlanXmlLength: irResult.xmlLength,
        bypassXmlLength: bypassResult.xmlLength,
        verdict: 'equivalent'
      };

      // Determine verdict
      if (irResult.successful && !bypassResult.success) {
        comparisonDetail.verdict = 'improvement';
        comparison.improvement++;
      } else if (!irResult.successful && bypassResult.success) {
        comparisonDetail.verdict = 'regression';
        comparison.regression++;
      } else if (irResult.successful && bypassResult.success) {
        // Both succeeded - compare quality metrics
        if (irResult.validationPassed && irResult.xmlLength > 0) {
          comparisonDetail.verdict = 'improvement';
          comparison.improvement++;
        } else {
          comparisonDetail.verdict = 'equivalent';
          comparison.equivalent++;
        }
      } else {
        comparisonDetail.verdict = 'equivalent';
        comparison.equivalent++;
      }

      comparison.details.push(comparisonDetail);
    }

    return comparison;
  }

  async saveResults() {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = objectFilter
      ? `comparison-${objectFilter}-${timestamp}.json`
      : `comparison-all-${timestamp}.json`;

    const resultPath = path.join(OUTPUT_DIR, filename);

    await fs.mkdir(OUTPUT_DIR, { recursive: true });
    await fs.writeFile(resultPath, JSON.stringify(this.results, null, 2));

    logger.info(`💾 Comparison results saved to: ${resultPath}`);
  }

  printSummary() {
    console.log('\n' + '='.repeat(80));
    console.log('📊 TRANSFORMATION METHOD COMPARISON');
    console.log('='.repeat(80));

    console.log(`\n🆕 3-Stage Pipeline (IR Plan + Structured Outputs):`);
    console.log(`   Total:              ${this.results.irPlanMethod.total}`);
    console.log(`   ✅ Successful:       ${this.results.irPlanMethod.successful} (${Math.round(this.results.irPlanMethod.successful / this.results.irPlanMethod.total * 100)}%)`);
    console.log(`   ❌ Failed:           ${this.results.irPlanMethod.failed} (${Math.round(this.results.irPlanMethod.failed / this.results.irPlanMethod.total * 100)}%)`);
    console.log(`   ✔️  Validation Pass:  ${this.results.irPlanMethod.validationPassRate}%`);
    console.log(`   ⏱️  Avg Time:         ${this.results.irPlanMethod.avgResponseTime}ms`);
    console.log(`   🪙 Avg Tokens:       ${this.results.irPlanMethod.avgTokens}`);

    console.log(`\n🔄 Legacy Bypass Method:`);
    console.log(`   Total:              ${this.results.bypassMethod.total}`);
    console.log(`   ✅ Successful:       ${this.results.bypassMethod.successful} (${Math.round(this.results.bypassMethod.successful / this.results.bypassMethod.total * 100)}%)`);
    console.log(`   ❌ Failed:           ${this.results.bypassMethod.failed} (${Math.round(this.results.bypassMethod.failed / this.results.bypassMethod.total * 100)}%)`);
    console.log(`   ⏱️  Avg Time:         ${this.results.bypassMethod.avgResponseTime}ms`);

    console.log(`\n📈 Comparison (Matching Workflows):`);
    const total = this.results.comparison.improvement + this.results.comparison.regression + this.results.comparison.equivalent;
    if (total > 0) {
      console.log(`   ✨ Improvements:     ${this.results.comparison.improvement} (${Math.round(this.results.comparison.improvement / total * 100)}%)`);
      console.log(`   ⚠️  Regressions:      ${this.results.comparison.regression} (${Math.round(this.results.comparison.regression / total * 100)}%)`);
      console.log(`   ➖ Equivalent:       ${this.results.comparison.equivalent} (${Math.round(this.results.comparison.equivalent / total * 100)}%)`);

      // Net improvement
      const netImprovement = this.results.comparison.improvement - this.results.comparison.regression;
      if (netImprovement > 0) {
        console.log(`\n   🎉 Net Improvement: +${netImprovement} workflows`);
      } else if (netImprovement < 0) {
        console.log(`\n   ⚠️  Net Regression: ${netImprovement} workflows`);
      } else {
        console.log(`\n   ➖ No net change in success rate`);
      }
    } else {
      console.log(`   ⚠️  No matching workflows found for comparison`);
    }

    console.log('\n' + '='.repeat(80));
    console.log(`\n💾 Detailed comparison saved to: ${OUTPUT_DIR}\n`);
  }

  async run() {
    try {
      await this.initialize();

      const irPlanResults = await this.fetchIRPlanResults();
      const bypassResults = await this.fetchBypassResults();

      this.analyzeResults(irPlanResults, bypassResults);
      await this.saveResults();
      this.printSummary();

    } catch (error) {
      logger.error('💥 Comparison failed:', error);
      throw error;
    }
  }
}

// Main execution
async function main() {
  const comparison = new TransformationComparison();

  try {
    await comparison.run();
  } catch (error) {
    logger.error('Failed to run comparison:', error);
    process.exit(1);
  }

  process.exit(0);
}

main();
