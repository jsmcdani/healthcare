#!/usr/bin/env node

/**
 * Deep QA Analysis of All 149 Test Results
 * - JSON to XML conversion quality
 * - Schema correctness
 * - Missing areas and malformed XML
 * - Error analysis
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class DeepQAAnalysis {
  constructor() {
    this.testResults = [];
    this.successfulTests = [];
    this.failedTests = [];
    this.analysis = {
      schemaIssues: [],
      xmlMalformed: [],
      missingElements: [],
      conversionIssues: [],
      errorPatterns: {},
      qualityMetrics: {
        totalTests: 0,
        validXML: 0,
        completeConversions: 0,
        schemaCompliant: 0
      }
    };
  }

  async loadAllTestResults() {
    console.log('📥 Loading all 149 test results for deep analysis...');

    const testDir = path.join(__dirname, '..', 'test-results', 'individual-tests');
    const files = fs.readdirSync(testDir).filter(f => f.endsWith('.json'));

    console.log(`Found ${files.length} test result files`);

    for (const file of files) {
      try {
        const filePath = path.join(testDir, file);
        const content = JSON.parse(fs.readFileSync(filePath, 'utf8'));

        // Skip test files that aren't workflow tests
        if (content.name && content.name.includes('Workflow_Test_')) {
          this.testResults.push({
            filename: file,
            ...content
          });
        }
      } catch (error) {
        console.warn(`⚠️ Failed to load ${file}: ${error.message}`);
      }
    }

    // Separate successful and failed tests
    this.successfulTests = this.testResults.filter(t => t.success === true);
    this.failedTests = this.testResults.filter(t => t.success === false);

    console.log(`✅ Loaded ${this.testResults.length} workflow test results`);
    console.log(`   - Successful: ${this.successfulTests.length}`);
    console.log(`   - Failed: ${this.failedTests.length}`);

    this.analysis.qualityMetrics.totalTests = this.testResults.length;
  }

  analyzeXMLSchema(xmlContent, workflowName) {
    const issues = [];

    if (!xmlContent || typeof xmlContent !== 'string') {
      issues.push('No XML content generated');
      return issues;
    }

    // Check XML declaration
    if (!xmlContent.includes('<?xml version="1.0" encoding="UTF-8"?>')) {
      issues.push('Missing or incorrect XML declaration');
    }

    // Check Flow namespace
    if (!xmlContent.includes('<Flow xmlns="http://soap.sforce.com/2006/04/metadata">')) {
      issues.push('Missing or incorrect Flow namespace');
    }

    // Check required Flow elements
    const requiredElements = [
      'apiVersion',
      'status',
      'processType',
      'label'
    ];

    for (const element of requiredElements) {
      if (!xmlContent.includes(`<${element}>`)) {
        issues.push(`Missing required element: ${element}`);
      }
    }

    // Check for proper XML structure
    const openTags = (xmlContent.match(/<[^\/][^>]*>/g) || []).length;
    const closeTags = (xmlContent.match(/<\/[^>]*>/g) || []).length;

    if (openTags !== closeTags) {
      issues.push('Mismatched open/close XML tags');
    }

    // Check for malformed tags
    if (xmlContent.includes('<>') || xmlContent.includes('</>')) {
      issues.push('Contains empty or malformed XML tags');
    }

    return issues;
  }

  analyzeWorkflowConversion(workflowJson, xmlContent, workflowName) {
    const issues = [];

    if (!workflowJson || !workflowJson.metadata) {
      issues.push('Missing workflow metadata for conversion analysis');
      return issues;
    }

    const metadata = workflowJson.metadata;
    const actions = metadata.actions || [];
    const criteriaItems = metadata.criteriaItems || [];

    // Check if criteria converted to filters
    if (criteriaItems.length > 0) {
      if (!xmlContent.includes('<filters>')) {
        issues.push('Workflow criteria not converted to Flow filters');
      } else {
        // Check if all criteria fields are preserved
        for (const criteria of criteriaItems) {
          if (criteria.field && !xmlContent.includes(criteria.field.split('.')[1])) {
            issues.push(`Criteria field '${criteria.field}' not found in Flow XML`);
          }
        }
      }
    }

    // Check if actions converted properly
    for (const action of actions) {
      if (action.type === 'FieldUpdate') {
        if (!xmlContent.includes('<recordUpdates>')) {
          issues.push(`FieldUpdate action '${action.name}' not converted to recordUpdates`);
        }
      } else if (action.type === 'WorkflowAlert' || action.type === 'EmailAlert') {
        if (!xmlContent.includes('<actionCalls>')) {
          issues.push(`Email alert action '${action.name}' not converted to actionCalls`);
        }
      } else if (action.type === 'Task') {
        if (!xmlContent.includes('<recordCreates>')) {
          issues.push(`Task action '${action.name}' not converted to recordCreates`);
        }
      }
    }

    // Check for time-dependent actions
    if (metadata.workflowTimeTriggers && metadata.workflowTimeTriggers.length > 0) {
      if (!xmlContent.includes('triggerType="Scheduled"')) {
        issues.push('Time-dependent workflow not converted to scheduled Flow');
      }
    }

    return issues;
  }

  analyzeFailureReasons() {
    console.log('\n🔍 Analyzing failure patterns...');

    const errorPatterns = {};

    for (const failedTest of this.failedTests) {
      const issues = failedTest.issues || [];

      for (const issue of issues) {
        // Extract error types
        if (issue.includes('Request failed with status code 500')) {
          errorPatterns['500_server_error'] = (errorPatterns['500_server_error'] || 0) + 1;
        } else if (issue.includes('timeout')) {
          errorPatterns['timeout_error'] = (errorPatterns['timeout_error'] || 0) + 1;
        } else if (issue.includes('No Flow XML generated')) {
          errorPatterns['no_xml_generated'] = (errorPatterns['no_xml_generated'] || 0) + 1;
        } else if (issue.includes('Transformation failed')) {
          errorPatterns['transformation_failed'] = (errorPatterns['transformation_failed'] || 0) + 1;
        } else {
          errorPatterns['other'] = (errorPatterns['other'] || 0) + 1;
        }
      }
    }

    this.analysis.errorPatterns = errorPatterns;

    console.log('Error pattern analysis:');
    for (const [pattern, count] of Object.entries(errorPatterns)) {
      console.log(`  ${pattern}: ${count} occurrences`);
    }
  }

  analyzeSuccessfulConversions() {
    console.log('\n✅ Analyzing successful conversions for quality...');

    let validXMLCount = 0;
    let schemaCompliantCount = 0;
    let completeConversionsCount = 0;

    for (const test of this.successfulTests) {
      const xmlContent = test.xmlGenerated;
      const workflowJson = test.workflowJson;
      const workflowName = test.name || 'Unknown';

      // Analyze XML schema compliance
      const schemaIssues = this.analyzeXMLSchema(xmlContent, workflowName);
      if (schemaIssues.length === 0) {
        validXMLCount++;
        schemaCompliantCount++;
      } else {
        this.analysis.schemaIssues.push({
          workflowName,
          filename: test.filename,
          issues: schemaIssues
        });
      }

      // Analyze conversion completeness
      const conversionIssues = this.analyzeWorkflowConversion(workflowJson, xmlContent, workflowName);
      if (conversionIssues.length === 0) {
        completeConversionsCount++;
      } else {
        this.analysis.conversionIssues.push({
          workflowName,
          filename: test.filename,
          issues: conversionIssues
        });
      }

      // Check for basic XML validity
      if (xmlContent && xmlContent.includes('<Flow') && xmlContent.includes('</Flow>')) {
        // Basic XML structure check passed
      } else {
        this.analysis.xmlMalformed.push({
          workflowName,
          filename: test.filename,
          issue: 'Malformed or incomplete XML structure'
        });
      }
    }

    this.analysis.qualityMetrics.validXML = validXMLCount;
    this.analysis.qualityMetrics.schemaCompliant = schemaCompliantCount;
    this.analysis.qualityMetrics.completeConversions = completeConversionsCount;

    console.log(`XML Quality Metrics:`);
    console.log(`  Valid XML: ${validXMLCount}/${this.successfulTests.length} (${(validXMLCount/this.successfulTests.length*100).toFixed(1)}%)`);
    console.log(`  Schema Compliant: ${schemaCompliantCount}/${this.successfulTests.length} (${(schemaCompliantCount/this.successfulTests.length*100).toFixed(1)}%)`);
    console.log(`  Complete Conversions: ${completeConversionsCount}/${this.successfulTests.length} (${(completeConversionsCount/this.successfulTests.length*100).toFixed(1)}%)`);
  }

  analyzeSpecificFailures() {
    console.log('\n❌ Detailed analysis of failed tests...');

    for (const failedTest of this.failedTests) {
      console.log(`\n📋 Failed Test: ${failedTest.description || failedTest.name}`);
      console.log(`   File: ${failedTest.filename}`);
      console.log(`   Issues: ${(failedTest.issues || []).join(', ')}`);

      if (failedTest.xmlGenerated) {
        console.log(`   XML Generated: ${failedTest.xmlGenerated.length} characters`);

        // Analyze the generated XML even for failed tests
        const schemaIssues = this.analyzeXMLSchema(failedTest.xmlGenerated, failedTest.name);
        if (schemaIssues.length > 0) {
          console.log(`   XML Issues: ${schemaIssues.join(', ')}`);
        }
      } else {
        console.log(`   XML Generated: None`);
      }

      if (failedTest.workflowJson && failedTest.workflowJson.metadata) {
        const metadata = failedTest.workflowJson.metadata;
        console.log(`   Workflow Complexity: ${metadata.actions?.length || 0} actions, ${metadata.criteriaItems?.length || 0} criteria`);
        console.log(`   Object: ${failedTest.workflowJson.objectApiName || 'Unknown'}`);
      }
    }
  }

  generateQAReport() {
    const report = {
      summary: {
        totalTests: this.analysis.qualityMetrics.totalTests,
        successfulTests: this.successfulTests.length,
        failedTests: this.failedTests.length,
        successRate: (this.successfulTests.length / this.analysis.qualityMetrics.totalTests * 100).toFixed(2) + '%'
      },
      qualityMetrics: {
        validXMLRate: (this.analysis.qualityMetrics.validXML / this.successfulTests.length * 100).toFixed(2) + '%',
        schemaComplianceRate: (this.analysis.qualityMetrics.schemaCompliant / this.successfulTests.length * 100).toFixed(2) + '%',
        completeConversionRate: (this.analysis.qualityMetrics.completeConversions / this.successfulTests.length * 100).toFixed(2) + '%'
      },
      issues: {
        schemaIssuesCount: this.analysis.schemaIssues.length,
        conversionIssuesCount: this.analysis.conversionIssues.length,
        malformedXMLCount: this.analysis.xmlMalformed.length
      },
      errorPatterns: this.analysis.errorPatterns,
      detailedIssues: {
        schemaIssues: this.analysis.schemaIssues,
        conversionIssues: this.analysis.conversionIssues,
        xmlMalformed: this.analysis.xmlMalformed
      }
    };

    // Save detailed report
    const reportPath = path.join(__dirname, '..', 'test-results', `deep-qa-analysis-${Date.now()}.json`);
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

    return { report, reportPath };
  }

  async run() {
    console.log('🔍 DEEP QA ANALYSIS OF WORKFLOW TRANSFORMATION RESULTS');
    console.log('='.repeat(80));

    await this.loadAllTestResults();
    this.analyzeFailureReasons();
    this.analyzeSuccessfulConversions();
    this.analyzeSpecificFailures();

    const { report, reportPath } = this.generateQAReport();

    console.log('\n' + '='.repeat(80));
    console.log('📊 QA ANALYSIS SUMMARY');
    console.log('='.repeat(80));
    console.log(`📈 Success Rate: ${report.summary.successRate}`);
    console.log(`🔧 Valid XML Rate: ${report.qualityMetrics.validXMLRate}`);
    console.log(`📋 Schema Compliance: ${report.qualityMetrics.schemaComplianceRate}`);
    console.log(`✅ Complete Conversions: ${report.qualityMetrics.completeConversionRate}`);
    console.log(`⚠️ Schema Issues: ${report.issues.schemaIssuesCount} workflows`);
    console.log(`🔄 Conversion Issues: ${report.issues.conversionIssuesCount} workflows`);
    console.log(`❌ Malformed XML: ${report.issues.malformedXMLCount} workflows`);
    console.log('='.repeat(80));
    console.log(`📄 Detailed report saved: ${reportPath}`);

    return report;
  }
}

const analyzer = new DeepQAAnalysis();
analyzer.run().catch(console.error);