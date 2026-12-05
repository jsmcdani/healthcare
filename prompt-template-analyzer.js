#!/usr/bin/env node

/**
 * Prompt Template Analyzer
 * 
 * Analyzes the current Flow XML generation prompt template and compares it
 * against test results to identify specific improvement opportunities.
 */

import { readFileSync, writeFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

class PromptTemplateAnalyzer {
  constructor() {
    this.promptTemplatePath = path.join(__dirname, 'src/prompts/service/WorkflowOrchestrationService/task_generate-flow-xml.md');
    this.testResultsPath = path.join(__dirname, 'flow-testing-results');
  }

  analyze() {
    console.log('🔍 ANALYZING FLOW XML GENERATION PROMPT TEMPLATE');
    console.log('=' .repeat(60));
    
    // Load current prompt template
    const currentTemplate = this.loadPromptTemplate();
    
    // Analyze template structure
    const templateAnalysis = this.analyzeTemplate(currentTemplate);
    
    // Load test results if available
    const testResults = this.loadTestResults();
    
    // Generate improvement suggestions
    const suggestions = this.generateImprovementSuggestions(templateAnalysis, testResults);
    
    this.generateAnalysisReport(templateAnalysis, testResults, suggestions);
  }

  loadPromptTemplate() {
    try {
      return readFileSync(this.promptTemplatePath, 'utf8');
    } catch (error) {
      console.error('❌ Could not load prompt template:', error.message);
      return null;
    }
  }

  analyzeTemplate(template) {
    if (!template) return null;
    
    const analysis = {
      structure: {},
      mappings: {},
      coverage: {},
      issues: []
    };
    
    // Analyze XML structure coverage
    analysis.structure.hasApiVersion = template.includes('<apiVersion>');
    analysis.structure.hasProcessType = template.includes('<processType>');
    analysis.structure.hasRecordUpdates = template.includes('<recordUpdates>');
    analysis.structure.hasFilters = template.includes('<filters>');
    analysis.structure.hasStart = template.includes('<start>');
    analysis.structure.hasInputAssignments = template.includes('<inputAssignments>');
    
    // Analyze field mapping instructions
    analysis.mappings.hasFieldMapping = template.includes('[USE actions[0].field FROM JSON]');
    analysis.mappings.hasValueMapping = template.includes('[USE actions[0].literalValue FROM JSON]');
    analysis.mappings.hasCriteriaMapping = template.includes('[USE criteriaItems[0].field FROM JSON]');
    analysis.mappings.hasObjectMapping = template.includes('[USE TableEnumOrId FROM JSON]');
    
    // Check for multiple action support
    analysis.coverage.supportsMultipleActions = template.includes('actions[1]') || template.includes('forEach') || template.includes('multiple');
    analysis.coverage.supportsMultipleCriteria = template.includes('criteriaItems[1]') || template.includes('filterLogic');
    analysis.coverage.supportsFormulas = template.includes('formula') || template.includes('Formula');
    analysis.coverage.supportsDateFunctions = template.includes('TODAY()') || template.includes('NOW()');
    
    // Identify potential issues
    if (!analysis.coverage.supportsMultipleActions) {
      analysis.issues.push('Template only handles single action - no support for multiple field updates');
    }
    
    if (!analysis.coverage.supportsMultipleCriteria) {
      analysis.issues.push('Template may not handle multiple criteria properly');
    }
    
    if (!analysis.coverage.supportsFormulas) {
      analysis.issues.push('Template lacks formula field support');
    }
    
    return analysis;
  }

  loadTestResults() {
    try {
      const reportPath = path.join(this.testResultsPath, 'test_report.json');
      return JSON.parse(readFileSync(reportPath, 'utf8'));
    } catch (error) {
      console.log('ℹ️  No test results found. Run test-flow-generation.js first.');
      return null;
    }
  }

  generateImprovementSuggestions(templateAnalysis, testResults) {
    const suggestions = [];
    
    if (!templateAnalysis) {
      suggestions.push({
        priority: 'HIGH',
        category: 'Template Access',
        issue: 'Cannot analyze template - file not accessible',
        solution: 'Verify prompt template path and permissions'
      });
      return suggestions;
    }
    
    // Template structure suggestions
    if (!templateAnalysis.coverage.supportsMultipleActions) {
      suggestions.push({
        priority: 'HIGH',
        category: 'Multiple Actions',
        issue: 'Template only handles single action',
        solution: 'Add loop structure or multiple recordUpdates elements for actions[0], actions[1], etc.',
        templateFix: `
<!-- Add this pattern for multiple actions -->
{{#each actions}}
<recordUpdates>
  <name>Update_Record_{{@index}}</name>
  <label>Update {{field}}</label>
  <inputAssignments>
    <field>{{field}}</field>
    <value>
      <stringValue>{{literalValue}}</stringValue>
    </value>
  </inputAssignments>
  <inputReference>$Record</inputReference>
</recordUpdates>
{{/each}}`
      });
    }
    
    if (!templateAnalysis.coverage.supportsMultipleCriteria) {
      suggestions.push({
        priority: 'HIGH', 
        category: 'Multiple Criteria',
        issue: 'Template may not handle multiple criteria',
        solution: 'Add support for multiple filters with proper filterLogic',
        templateFix: `
<filterLogic>{{#if criteriaItems.length > 1}}and{{else}}1{{/if}}</filterLogic>
{{#each criteriaItems}}
<filters>
  <field>{{field}}</field>
  <operator>{{operation}}</operator>
  <value>
    <stringValue>{{value}}</stringValue>
  </value>
</filters>
{{/each}}`
      });
    }
    
    // Test result based suggestions
    if (testResults) {
      const failurePatterns = this.analyzeFailurePatterns(testResults);
      
      failurePatterns.forEach(pattern => {
        suggestions.push({
          priority: pattern.frequency > 2 ? 'HIGH' : 'MEDIUM',
          category: 'Test Failures',
          issue: pattern.issue,
          solution: pattern.solution,
          frequency: pattern.frequency
        });
      });
    }
    
    return suggestions;
  }

  analyzeFailurePatterns(testResults) {
    const patterns = [];
    const issueFrequency = {};
    
    // Count issue frequency
    testResults.results?.forEach(result => {
      result.issues?.forEach(issue => {
        issueFrequency[issue] = (issueFrequency[issue] || 0) + 1;
      });
    });
    
    // Convert to patterns with solutions
    Object.entries(issueFrequency).forEach(([issue, frequency]) => {
      let solution = 'Review and adjust prompt template';
      
      if (issue.includes('Missing recordUpdates')) {
        solution = 'Ensure <recordUpdates> element is always generated with proper structure';
      } else if (issue.includes('Missing field update')) {
        solution = 'Fix field mapping from workflow actions to Flow inputAssignments';
      } else if (issue.includes('Missing trigger criteria')) {
        solution = 'Improve criteria mapping from workflow criteriaItems to Flow filters';
      } else if (issue.includes('criteria found')) {
        solution = 'Add support for multiple criteria with proper iteration';
      }
      
      patterns.push({
        issue,
        frequency,
        solution
      });
    });
    
    return patterns.sort((a, b) => b.frequency - a.frequency);
  }

  generateAnalysisReport(templateAnalysis, testResults, suggestions) {
    console.log('\\n📋 PROMPT TEMPLATE ANALYSIS RESULTS\\n');
    
    if (templateAnalysis) {
      console.log('🏗️  TEMPLATE STRUCTURE:');
      Object.entries(templateAnalysis.structure).forEach(([key, value]) => {
        console.log(`   ${value ? '✅' : '❌'} ${key}: ${value}`);
      });
      
      console.log('\\n🗺️  FIELD MAPPINGS:');
      Object.entries(templateAnalysis.mappings).forEach(([key, value]) => {
        console.log(`   ${value ? '✅' : '❌'} ${key}: ${value}`);
      });
      
      console.log('\\n📊 FEATURE COVERAGE:');
      Object.entries(templateAnalysis.coverage).forEach(([key, value]) => {
        console.log(`   ${value ? '✅' : '❌'} ${key}: ${value}`);
      });
      
      if (templateAnalysis.issues.length > 0) {
        console.log('\\n⚠️  IDENTIFIED ISSUES:');
        templateAnalysis.issues.forEach(issue => {
          console.log(`   • ${issue}`);
        });
      }
    }
    
    if (testResults) {
      console.log('\\n🧪 TEST RESULTS SUMMARY:');
      console.log(`   Total Tests: ${testResults.summary.totalTests}`);
      console.log(`   Success Rate: ${testResults.summary.successRate}%`);
      console.log(`   Failed Tests: ${testResults.summary.failedTests}`);
    }
    
    console.log('\\n💡 IMPROVEMENT SUGGESTIONS:');
    console.log('=' .repeat(50));
    
    suggestions.forEach((suggestion, index) => {
      console.log(`\\n${index + 1}. [${suggestion.priority}] ${suggestion.category}`);
      console.log(`   Issue: ${suggestion.issue}`);
      console.log(`   Solution: ${suggestion.solution}`);
      
      if (suggestion.frequency) {
        console.log(`   Frequency: ${suggestion.frequency} occurrences`);
      }
      
      if (suggestion.templateFix) {
        console.log(`   Template Fix:${suggestion.templateFix}`);
      }
    });
    
    // Save detailed analysis
    const analysisReport = {
      templateAnalysis,
      testResults: testResults ? testResults.summary : null,
      suggestions,
      timestamp: new Date().toISOString()
    };
    
    const reportPath = path.join(this.testResultsPath || '.', 'prompt_analysis.json');
    try {
      writeFileSync(reportPath, JSON.stringify(analysisReport, null, 2));
      console.log(`\\n📁 Detailed analysis saved to: ${reportPath}`);
    } catch (error) {
      console.log(`\\n⚠️  Could not save analysis: ${error.message}`);
    }
    
    console.log('\\n🎯 NEXT STEPS:');
    console.log('1. Address HIGH priority suggestions first');
    console.log('2. Update prompt template with suggested fixes');
    console.log('3. Run test-flow-generation.js to validate improvements');
    console.log('4. Iterate until success rate is above 90%');
  }
}

// CLI execution
if (import.meta.url === `file://${process.argv[1]}`) {
  const analyzer = new PromptTemplateAnalyzer();
  analyzer.analyze();
}

export { PromptTemplateAnalyzer };