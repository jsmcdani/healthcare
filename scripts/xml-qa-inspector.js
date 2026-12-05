#!/usr/bin/env node

/**
 * XML Quality Inspector - Detailed examination of generated XML
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class XMLQualityInspector {
  constructor() {
    this.sampleAnalysis = {
      successful: [],
      failed: [],
      xmlIssues: [],
      schemaProblems: []
    };
  }

  analyzeXMLContent(xmlContent, testName) {
    const analysis = {
      testName,
      hasXML: !!xmlContent,
      xmlLength: xmlContent ? xmlContent.length : 0,
      hasDeclaration: false,
      hasNamespace: false,
      hasRequiredElements: {},
      structureIssues: [],
      conversionQuality: 'unknown'
    };

    if (!xmlContent) {
      analysis.structureIssues.push('No XML content');
      return analysis;
    }

    // Check XML declaration
    analysis.hasDeclaration = xmlContent.includes('<?xml version="1.0" encoding="UTF-8"?>');

    // Check Flow namespace
    analysis.hasNamespace = xmlContent.includes('xmlns="http://soap.sforce.com/2006/04/metadata"');

    // Check required elements
    const requiredElements = ['apiVersion', 'status', 'processType', 'label'];
    for (const element of requiredElements) {
      analysis.hasRequiredElements[element] = xmlContent.includes(`<${element}>`);
    }

    // Check structure
    if (xmlContent.includes('<Flow')) {
      if (xmlContent.includes('</Flow>')) {
        analysis.conversionQuality = 'complete';
      } else {
        analysis.conversionQuality = 'incomplete';
        analysis.structureIssues.push('Missing closing Flow tag');
      }
    } else {
      analysis.conversionQuality = 'malformed';
      analysis.structureIssues.push('No Flow tag found');
    }

    // Check for specific Flow elements
    const flowElements = ['start', 'recordUpdates', 'actionCalls', 'decisions', 'filters'];
    analysis.flowElements = {};
    for (const element of flowElements) {
      analysis.flowElements[element] = xmlContent.includes(`<${element}>`);
    }

    return analysis;
  }

  async examineTestSamples() {
    console.log('🔍 Examining XML quality in test samples...');

    const testDir = path.join(__dirname, '..', 'test-results', 'individual-tests');
    const files = fs.readdirSync(testDir)
      .filter(f => f.endsWith('.json') && f.includes('Workflow_Test_'))
      .slice(0, 10); // First 10 workflow tests

    console.log(`Examining ${files.length} sample test files...`);

    for (const file of files) {
      try {
        const filePath = path.join(testDir, file);
        const content = JSON.parse(fs.readFileSync(filePath, 'utf8'));

        console.log(`\n📋 Test: ${content.description || content.name}`);
        console.log(`   File: ${file}`);
        console.log(`   Success: ${content.success}`);

        if (content.success) {
          const xmlAnalysis = this.analyzeXMLContent(content.xmlGenerated, content.name);
          this.sampleAnalysis.successful.push(xmlAnalysis);

          console.log(`   XML Length: ${xmlAnalysis.xmlLength} characters`);
          console.log(`   Has Declaration: ${xmlAnalysis.hasDeclaration}`);
          console.log(`   Has Namespace: ${xmlAnalysis.hasNamespace}`);
          console.log(`   Quality: ${xmlAnalysis.conversionQuality}`);

          if (xmlAnalysis.structureIssues.length > 0) {
            console.log(`   Issues: ${xmlAnalysis.structureIssues.join(', ')}`);
            this.sampleAnalysis.xmlIssues.push({
              test: content.name,
              issues: xmlAnalysis.structureIssues
            });
          }

          // Show sample of XML
          if (content.xmlGenerated) {
            const xmlSample = content.xmlGenerated.substring(0, 200) + '...';
            console.log(`   XML Sample: ${xmlSample}`);
          }

        } else {
          console.log(`   Failure Reason: ${(content.issues || []).join(', ')}`);
          this.sampleAnalysis.failed.push({
            test: content.name,
            issues: content.issues || []
          });
        }

      } catch (error) {
        console.warn(`⚠️ Failed to analyze ${file}: ${error.message}`);
      }
    }
  }

  async analyzeSpecificFailures() {
    console.log('\n❌ Detailed examination of all 5 failed tests...');

    const testDir = path.join(__dirname, '..', 'test-results', 'individual-tests');
    const files = fs.readdirSync(testDir).filter(f => f.endsWith('.json'));

    const failedTests = [];

    for (const file of files) {
      try {
        const filePath = path.join(testDir, file);
        const content = JSON.parse(fs.readFileSync(filePath, 'utf8'));

        if (content.name && content.name.includes('Workflow_Test_') && !content.success) {
          failedTests.push({ file, content });
        }
      } catch (error) {
        // Skip invalid files
      }
    }

    console.log(`Found ${failedTests.length} failed tests to analyze in detail:`);

    for (const { file, content } of failedTests) {
      console.log(`\n💥 Failed Test Analysis:`);
      console.log(`   Workflow: ${content.description}`);
      console.log(`   File: ${file}`);
      console.log(`   Issues: ${(content.issues || []).join(', ')}`);

      if (content.workflowJson) {
        console.log(`   Object: ${content.workflowJson.objectApiName}`);
        console.log(`   Active: ${content.workflowJson.active}`);

        if (content.workflowJson.metadata) {
          const meta = content.workflowJson.metadata;
          console.log(`   Actions: ${meta.actions?.length || 0}`);
          console.log(`   Criteria: ${meta.criteriaItems?.length || 0}`);
          console.log(`   Trigger: ${meta.triggerType}`);

          if (meta.actions && meta.actions.length > 0) {
            console.log(`   Action Types: ${meta.actions.map(a => a.type).join(', ')}`);
          }
        }
      }

      if (content.promptSent && content.promptSent !== 'MCP_INTERNAL_PROMPT') {
        console.log(`   Prompt Length: ${content.promptSent.length} characters`);
      }

      console.log(`   Test Duration: ${content.testDuration}ms`);
    }
  }

  generateDetailedReport() {
    const report = {
      timestamp: new Date().toISOString(),
      sampleAnalysis: this.sampleAnalysis,
      summary: {
        samplesExamined: this.sampleAnalysis.successful.length + this.sampleAnalysis.failed.length,
        successfulSamples: this.sampleAnalysis.successful.length,
        failedSamples: this.sampleAnalysis.failed.length,
        xmlIssuesFound: this.sampleAnalysis.xmlIssues.length
      },
      recommendations: []
    };

    // Generate recommendations
    if (this.sampleAnalysis.xmlIssues.length > 0) {
      report.recommendations.push('XML structure validation needs improvement');
    }

    if (this.sampleAnalysis.failed.length > 0) {
      report.recommendations.push('Investigation needed for 500 server errors on Purchase workflows');
    }

    const reportPath = path.join(__dirname, '..', 'test-results', `xml-qa-detailed-${Date.now()}.json`);
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

    return { report, reportPath };
  }

  async run() {
    console.log('🔧 XML QUALITY INSPECTOR - DETAILED ANALYSIS');
    console.log('='.repeat(60));

    await this.examineTestSamples();
    await this.analyzeSpecificFailures();

    const { report, reportPath } = this.generateDetailedReport();

    console.log('\n' + '='.repeat(60));
    console.log('📊 XML QUALITY SUMMARY');
    console.log('='.repeat(60));
    console.log(`Samples Examined: ${report.summary.samplesExamined}`);
    console.log(`Successful: ${report.summary.successfulSamples}`);
    console.log(`Failed: ${report.summary.failedSamples}`);
    console.log(`XML Issues Found: ${report.summary.xmlIssuesFound}`);
    console.log(`Recommendations: ${report.recommendations.length}`);
    console.log('='.repeat(60));
    console.log(`📄 Detailed report saved: ${reportPath}`);

    return report;
  }
}

const inspector = new XMLQualityInspector();
inspector.run().catch(console.error);