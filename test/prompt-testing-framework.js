// test/prompt-testing-framework.js - Comprehensive Prompt Template Testing Framework
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import dotenv from 'dotenv';

// Setup paths
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
dotenv.config({ path: path.join(__dirname, '..', '.env') });

// Import services
import { ServientOrchestrator } from '../src/core/ServientOrchestrator.js';
import { Logger } from '../src/utils/logger.js';
import jsforce from 'jsforce';

const logger = new Logger('PromptTestingFramework');

/**
 * Comprehensive Prompt Template Testing Framework
 * 
 * Features:
 * 1. Test harness expansion for multiple workflow types/complexity
 * 2. A/B testing of prompt variations
 * 3. Edge case discovery and refinement
 * 4. Performance optimization tracking
 * 5. Interactive refinement pattern preparation
 */
class PromptTestingFramework {
  constructor() {
    this.orchestrator = null;
    this.conn = null;
    this.testResults = [];
    this.promptVariations = new Map();
    this.performanceMetrics = new Map();
    this.edgeCaseRegistry = new Map();
    
    // Test configuration
    this.testConfig = {
      batchSize: 5,
      maxComplexityLevel: 5,
      promptVariations: ['v1_original', 'v2_deployment_focused', 'v3_optimized'],
      workflowTypes: ['simple', 'medium', 'complex', 'edge_case'],
      objectTypes: ['Account', 'Contact', 'Opportunity', 'Case', 'Custom__c']
    };
  }

  async initialize() {
    logger.info('Initializing Comprehensive Prompt Testing Framework');
    
    // Initialize orchestrator for services
    const config = {
      arango: {
        url: process.env.ARANGODB_URL || 'http://localhost:8529',
        username: process.env.ARANGODB_USERNAME || 'root',
        password: process.env.ARANGODB_PASSWORD,
        database: process.env.ARANGODB_DATABASE || 'servient'
      },
      redis: {
        url: process.env.REDIS_URL || 'redis://localhost:6379',
        password: process.env.REDIS_PASSWORD
      }
    };
    
    this.orchestrator = new ServientOrchestrator(config);
    await this.orchestrator.initialize();
    
    // Connect to Salesforce
    this.conn = new jsforce.Connection({
      loginUrl: process.env.SALESFORCE_LOGIN_URL || 'https://login.salesforce.com',
      version: '59.0'
    });
    
    await this.conn.login(
      process.env.SALESFORCE_USERNAME,
      process.env.SALESFORCE_PASSWORD + (process.env.SALESFORCE_SECURITY_TOKEN || '')
    );
    
    // Load prompt variations
    await this.loadPromptVariations();
    
    logger.info('Comprehensive Prompt Testing Framework initialized successfully');
  }

  /**
   * Load different prompt variations for A/B testing
   */
  async loadPromptVariations() {
    logger.info('Loading prompt variations for A/B testing');
    
    // V1: Original prompt (baseline)
    this.promptVariations.set('v1_original', {
      name: 'Original Baseline',
      description: 'Original prompt without deployment refinements',
      systemPrompt: `You are an expert Salesforce Flow developer. Generate Flow XML based on workflow analysis.`,
      userPromptTemplate: `Convert this Salesforce Workflow Rule to a Flow (XML format).

WORKFLOW RULE DETAILS:
Name: {workflowName}
Object: {objectName}
Active: {active}
Description: {description}

TRIGGER:
Type: {triggerType}
{criteria}

ACTIONS:
{actions}

Generate complete Flow XML metadata files with proper action mappings.`
    });

    // V2: Deployment-focused (current refined version with action conversion)
    this.promptVariations.set('v2_deployment_focused', {
      name: 'Deployment Focused Enhanced',
      description: 'Enhanced deployment-focused with comprehensive JSON data, action conversion, and processType requirements',
      systemPrompt: `You are an expert Salesforce Flow developer specializing in deployable Flow XML generation. You receive actual workflow rule JSON data and must convert it to Flow XML that will deploy successfully via Tooling API.

CRITICAL REQUIREMENTS:
1. MANDATORY: Include processType element: <processType>AutoLaunchedFlow</processType>
2. MANDATORY: Convert ALL actions from fullMetadata.actions[] array 
3. Action Type Mapping: FieldUpdate → <assignments>, Alert → <actionCalls>, Task → <actionCalls>
4. VERIFY: Count of Flow action elements = Count of workflow JSON actions

NEVER USE THESE DEPLOYMENT-BREAKING ELEMENTS:
❌ NEVER use <endpoints> - use <terminals> or simple screen elements instead
❌ NEVER use <processMetadataValues> - causes Tooling API parsing failures
❌ NEVER use complex nested structures - keep it simple and flat`,
      userPromptTemplate: `Convert this Salesforce Workflow Rule to Flow XML that will deploy successfully via Tooling API.

ACTUAL WORKFLOW RULE DATA (JSON):
{workflowJSON}

CRITICAL WORKFLOW ACTION CONVERSION REQUIREMENTS:

🚨 MANDATORY: Convert ALL Actions from Workflow JSON

When you receive workflow JSON data with fullMetadata.actions[], you MUST convert EVERY action:

Action Type Mapping:
- "type": "FieldUpdate" → Use <assignments> elements with field assignments
- "type": "Alert" → Use <actionCalls> with emailSimple actionType  
- "type": "Task" → Use <actionCalls> with task creation
- "type": "OutboundMessage" → Use <actionCalls> with HTTP callout

🚨 MANDATORY: Include processType Element

ALWAYS include processType in your Flow XML:
<processType>AutoLaunchedFlow</processType>

🚫 CRITICAL: WHAT NOT TO DO (DEPLOYMENT FAILURES):

❌ DO NOT use <endpoints> elements - ALWAYS use <terminals> instead
❌ DO NOT use <processMetadataValues> - causes Tooling API errors
❌ DO NOT create complex nested structures - keep Flow flat and simple
❌ DO NOT use multiple rules in decisions unless absolutely necessary
❌ DO NOT leave any element without proper <connector> references

✅ WHAT TO DO INSTEAD:

✓ USE <terminals> for Flow termination points (NOT endpoints)
✓ USE simple, flat structure with sequential connections
✓ USE single rules in decisions for simplicity
✓ USE proper <connector><targetReference> on every non-terminal element
✓ USE <screens> or <terminals> to end the Flow gracefully

DEPLOYMENT-TESTED REQUIREMENTS:
- Use ONLY elements that deploy successfully via Tooling API
- Avoid complex decision trees - use simple conditional logic
- All locationX/locationY coordinates should be simple integers
- Keep the Flow structure minimal and focused
- Status should always be "Draft" for initial deployment

Instructions:
1. FIRST: Check fullMetadata.actions[] in the workflow JSON and count all actions
2. MANDATORY: Convert EVERY action from the JSON to corresponding Flow elements
3. Create the complete Flow XML structure with required processType
4. Convert all workflow conditions to Flow decision logic  
5. Map ALL field updates to assignment elements (not just criteria)
6. Convert ALL email alerts to email action calls
7. Add proper coordinates for visual layout
8. Ensure all references are valid and properly named
9. Connect all action elements in sequence after the decision
10. VERIFY: Count of Flow action elements = Count of workflow JSON actions

CORRECT FLOW TERMINATION (use this pattern):
<terminals>
    <name>End_Flow</name>
    <label>End Flow</label>
    <locationX>176</locationX>
    <locationY>788</locationY>
</terminals>

NEVER use <endpoints> - ALWAYS use <terminals> as shown above!

Generate SIMPLE, DEPLOYABLE Flow XML that prioritizes successful deployment over complex logic:`
    });

    // V3: Optimized (experimental optimization)
    this.promptVariations.set('v3_optimized', {
      name: 'Performance Optimized',
      description: 'Experimental optimization focusing on generation speed and accuracy',
      systemPrompt: `You are a Salesforce Flow expert optimized for rapid, accurate Flow XML generation via Tooling API deployment.`,
      userPromptTemplate: `TASK: Convert Workflow Rule → Deployable Flow XML

INPUT:
- Workflow: {workflowName} ({objectName})
- Status: {active}
- Purpose: {description}
- Trigger: {triggerType}
- Criteria: {criteria}
- Actions: {actions}

OUTPUT REQUIREMENTS:
✅ Tooling API compatible (NO endpoints, processMetadataValues, complex nesting)
✅ Simple structure (decisions → single rules, screens for termination)
✅ Proper connectors (every element connects properly)
✅ Draft status, integer coordinates
✅ Functional equivalence to original workflow

GENERATE: Complete Flow XML following deployment-tested patterns.`
    });

    logger.info(`Loaded ${this.promptVariations.size} prompt variations for testing`);
  }

  /**
   * Fetch workflow rules categorized by complexity
   */
  async fetchCategorizedWorkflows() {
    logger.info('Fetching and categorizing workflow rules by complexity');
    
    const workflowCategories = {
      simple: [],
      medium: [], 
      complex: [],
      edge_case: []
    };

    // Query workflow rules without metadata first (bulk query)
    const rules = await this.conn.tooling.query(`
      SELECT Id, Name, TableEnumOrId, 
             CreatedDate, LastModifiedDate
      FROM WorkflowRule 
      WHERE TableEnumOrId IN ('Account', 'Contact', 'Opportunity', 'Case')
      LIMIT 50
    `);

    // Categorize workflows by complexity - fetch metadata individually
    for (const rule of rules.records) {
      try {
        // Fetch metadata for each rule individually
        const detailedRule = await this.conn.tooling.query(`
          SELECT Id, Name, TableEnumOrId, 
                 CreatedDate, LastModifiedDate, FullName, Metadata
          FROM WorkflowRule 
          WHERE Id = '${rule.Id}'
        `);
        
        const metadata = detailedRule.records[0]?.Metadata;
        const complexity = this.calculateWorkflowComplexity(metadata);
        const category = this.getComplexityCategory(complexity);
        
        const enrichedRule = {
          id: rule.Id,
          name: rule.Name,
          object: rule.TableEnumOrId,
          active: metadata?.active || false,
          description: metadata?.description || '',
          triggerType: metadata?.triggerType || 'onCreateOrTriggeringUpdate',
          formula: metadata?.formula || null,
          criteriaItems: metadata?.criteriaItems || [],
          booleanFilter: metadata?.booleanFilter || null,
          actions: {
            immediate: metadata?.workflowActionReferences || [],
            timeBased: metadata?.workflowTimeTriggers || []
          },
          complexity: complexity,
          category: category,
          fullMetadata: metadata
        };

        workflowCategories[category].push(enrichedRule);
      } catch (error) {
        logger.warn(`Failed to fetch metadata for workflow ${rule.Name}:`, error.message);
        // Add as simple category with basic data if metadata fetch fails
        const enrichedRule = {
          id: rule.Id,
          name: rule.Name,
          object: rule.TableEnumOrId,
          active: false,
          description: '',
          triggerType: 'onCreateOrTriggeringUpdate',
          formula: null,
          criteriaItems: [],
          booleanFilter: null,
          actions: {
            immediate: [],
            timeBased: []
          },
          complexity: 1,
          category: 'simple',
          fullMetadata: null
        };
        workflowCategories.simple.push(enrichedRule);
      }
    }

    logger.info(`Categorized workflows:`, {
      simple: workflowCategories.simple.length,
      medium: workflowCategories.medium.length,
      complex: workflowCategories.complex.length,
      edge_case: workflowCategories.edge_case.length
    });

    return workflowCategories;
  }

  /**
   * Calculate workflow complexity score
   */
  calculateWorkflowComplexity(metadata) {
    let complexityScore = 0;
    
    // Base complexity
    complexityScore += 1;
    
    // Criteria complexity
    if (metadata?.criteriaItems) {
      const criteria = Array.isArray(metadata.criteriaItems) ? metadata.criteriaItems : [metadata.criteriaItems];
      complexityScore += criteria.length * 0.5;
      
      // Boolean filter complexity
      if (metadata.booleanFilter && metadata.booleanFilter !== 'AND') {
        complexityScore += 1;
      }
    }
    
    // Formula complexity
    if (metadata?.formula) {
      complexityScore += 2;
    }
    
    // Action complexity
    if (metadata?.workflowActionReferences) {
      const actions = Array.isArray(metadata.workflowActionReferences) ? metadata.workflowActionReferences : [metadata.workflowActionReferences];
      complexityScore += actions.length * 0.8;
    }
    
    // Time-based actions
    if (metadata?.workflowTimeTriggers) {
      const timeTriggers = Array.isArray(metadata.workflowTimeTriggers) ? metadata.workflowTimeTriggers : [metadata.workflowTimeTriggers];
      complexityScore += timeTriggers.length * 1.5;
    }
    
    return Math.round(complexityScore * 10) / 10; // Round to 1 decimal
  }

  /**
   * Get complexity category from score
   */
  getComplexityCategory(score) {
    if (score <= 2) return 'simple';
    if (score <= 4) return 'medium';
    if (score <= 6) return 'complex';
    return 'edge_case';
  }

  /**
   * Run A/B testing across prompt variations
   */
  async runABTesting(workflowCategories) {
    logger.info('Starting A/B testing across prompt variations');
    
    const abTestResults = [];
    
    for (const [category, workflows] of Object.entries(workflowCategories)) {
      if (workflows.length === 0) continue;
      
      logger.info(`Testing category: ${category} (${workflows.length} workflows)`);
      
      // Test each workflow against all prompt variations
      for (const workflow of workflows.slice(0, this.testConfig.batchSize)) {
        const workflowTestResult = {
          workflowId: workflow.id,
          workflowName: workflow.name,
          category: category,
          complexity: workflow.complexity,
          promptResults: {}
        };

        // Test each prompt variation
        for (const [promptId, promptConfig] of this.promptVariations) {
          logger.info(`Testing ${promptId} on ${workflow.name}`);
          
          const startTime = Date.now();
          
          try {
            // Generate Flow XML using this prompt variation
            const result = await this.testPromptVariation(workflow, promptConfig);
            const duration = Date.now() - startTime;
            
            workflowTestResult.promptResults[promptId] = {
              success: result.success,
              xmlGenerated: result.xmlGenerated,
              xmlValid: result.xmlValid,
              deployed: result.deployed,
              flowId: result.flowId,
              errors: result.errors || [],
              warnings: result.warnings || [],
              generationTime: duration,
              xmlLength: result.xmlContent?.length || 0,
              promptConfig: {
                name: promptConfig.name,
                description: promptConfig.description
              }
            };
            
          } catch (error) {
            workflowTestResult.promptResults[promptId] = {
              success: false,
              error: error.message,
              generationTime: Date.now() - startTime
            };
          }
        }
        
        abTestResults.push(workflowTestResult);
      }
    }
    
    return abTestResults;
  }

  /**
   * Test a specific prompt variation against a workflow
   */
  async testPromptVariation(workflow, promptConfig) {
    // Format the prompt using the template
    const userPrompt = this.formatPromptTemplate(promptConfig.userPromptTemplate, workflow);
    
    // Call LLM with this prompt variation
    const llmService = await this.orchestrator.getService('LLMService');
    const response = await this.orchestrator.processRequest({
      action: 'llm/invoke',
      orgId: 'default',
      userId: 'test-user',
      requestId: `prompt-test-${Date.now()}`,
      body: {
        systemPrompt: promptConfig.systemPrompt,
        userPrompt: userPrompt,
        model: 'claude-3-5-sonnet-20241022',
        maxTokens: 4000,
        provider: 'ANTHROPIC'
      }
    });

    // Extract and clean XML
    let flowXML = response.success ? (response.result?.response || response.data?.content || response.data) : response.content || response;
    flowXML = this.extractCleanXML(flowXML);
    
    // Validate XML
    const validation = this.validateFlowXML(flowXML);
    
    let deployed = false;
    let flowId = null;
    let deploymentErrors = [];
    
    // NO DEPLOYMENT - Focus on prompt testing and XML quality only
    console.log('✅ Skipping deployment - Focus on prompt quality and XML generation');
    
    return {
      success: validation.isValid,
      xmlGenerated: !!flowXML,
      xmlValid: validation.isValid,
      deployed: false, // Always false - no deployment testing
      flowId: null, // Always null - no deployment testing 
      xmlContent: flowXML,
      errors: [...validation.errors, ...deploymentErrors],
      warnings: validation.warnings
    };
  }

  /**
   * Format prompt template with workflow data
   */
  formatPromptTemplate(template, workflow) {
    let formattedPrompt = template;
    
    // Replace template variables
    const replacements = {
      '{workflowJSON}': JSON.stringify(workflow, null, 2),
      '{workflowName}': workflow.name,
      '{objectName}': workflow.object,
      '{active}': workflow.active.toString(),
      '{description}': workflow.description || 'No description provided',
      '{triggerType}': workflow.triggerType,
      '{criteria}': this.formatCriteria(workflow.criteriaItems, workflow.booleanFilter),
      '{actions}': this.formatActions(workflow.actions)
    };
    
    for (const [placeholder, value] of Object.entries(replacements)) {
      formattedPrompt = formattedPrompt.replace(new RegExp(placeholder.replace(/[{}]/g, '\\$&'), 'g'), value);
    }
    
    return formattedPrompt;
  }

  /**
   * Format criteria for prompt template
   */
  formatCriteria(criteriaItems, booleanFilter) {
    if (!criteriaItems || criteriaItems.length === 0) {
      return 'No specific criteria defined';
    }
    
    const criteria = Array.isArray(criteriaItems) ? criteriaItems : [criteriaItems];
    const formatted = criteria.map((item, index) => 
      `${index + 1}. ${item.field} ${item.operation} "${item.value}"`
    ).join('\n');
    
    if (booleanFilter && booleanFilter !== 'AND') {
      return `${formatted}\nBoolean Filter: ${booleanFilter}`;
    }
    
    return formatted;
  }

  /**
   * Format actions for prompt template  
   */
  formatActions(actions) {
    const immediate = actions.immediate || [];
    const timeBased = actions.timeBased || [];
    
    let formatted = '';
    
    if (immediate.length > 0) {
      formatted += 'Immediate Actions:\n';
      immediate.forEach((action, index) => {
        formatted += `${index + 1}. ${action.type}: ${action.name || 'Unnamed'}\n`;
      });
    }
    
    if (timeBased.length > 0) {
      formatted += 'Time-Based Actions:\n';
      timeBased.forEach((action, index) => {
        formatted += `${index + 1}. ${action.type}: ${action.name || 'Unnamed'}\n`;
      });
    }
    
    if (formatted === '') {
      formatted = 'No actions defined';
    }
    
    return formatted;
  }

  /**
   * Extract clean XML from LLM response
   */
  extractCleanXML(rawContent) {
    const xmlStart = rawContent.indexOf('<?xml');
    const flowEndPattern = /<\/Flow>/g;
    let lastFlowEnd = -1;
    let match;
    
    while ((match = flowEndPattern.exec(rawContent)) !== null) {
      lastFlowEnd = match.index + match[0].length;
    }
    
    if (xmlStart === -1 || lastFlowEnd === -1) {
      logger.warn('Could not find XML boundaries, returning raw content');
      return rawContent;
    }
    
    return rawContent.substring(xmlStart, lastFlowEnd);
  }

  /**
   * Validate Flow XML structure
   */
  validateFlowXML(flowXML) {
    const errors = [];
    const warnings = [];
    
    const requiredElements = [
      { element: '<Flow xmlns=', name: 'Flow namespace' },
      { element: '<apiVersion>', name: 'API Version' },
      { element: '<label>', name: 'Label' },
      { element: '<processType>', name: 'Process Type' },
      { element: '<status>', name: 'Status' },
      { element: '<start>', name: 'Start Element' }
    ];
    
    requiredElements.forEach(req => {
      if (!flowXML.includes(req.element)) {
        errors.push(`Missing required element: ${req.name}`);
      }
    });
    
    // Check for deployment-blocking elements
    if (flowXML.includes('<endpoints>')) {
      errors.push('Contains <endpoints> element - deployment will fail');
    }
    
    if (flowXML.includes('<processMetadataValues>')) {
      warnings.push('Contains <processMetadataValues> - may cause deployment issues');
    }
    
    return {
      isValid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Analyze A/B test results and generate insights
   */
  analyzeABTestResults(abTestResults) {
    logger.info('Analyzing A/B test results for prompt optimization insights');
    
    const analysis = {
      overallStats: {},
      promptPerformance: {},
      categoryPerformance: {},
      complexityAnalysis: {},
      recommendations: []
    };

    // Calculate overall statistics
    const totalTests = abTestResults.length;
    const totalPromptTests = totalTests * this.promptVariations.size;
    
    analysis.overallStats = {
      totalWorkflowsTested: totalTests,
      totalPromptVariationTests: totalPromptTests,
      testDate: new Date().toISOString()
    };

    // Analyze prompt performance
    for (const [promptId] of this.promptVariations) {
      const promptStats = {
        successRate: 0,
        avgGenerationTime: 0,
        deploymentRate: 0,
        avgXmlLength: 0,
        errorTypes: {},
        categoryBreakdown: {}
      };

      let successCount = 0;
      let deploymentCount = 0;
      let totalTime = 0;
      let totalXmlLength = 0;
      let testCount = 0;

      abTestResults.forEach(workflowResult => {
        const result = workflowResult.promptResults[promptId];
        if (result) {
          testCount++;
          if (result.success) successCount++;
          if (result.deployed) deploymentCount++;
          totalTime += result.generationTime || 0;
          totalXmlLength += result.xmlLength || 0;

          // Track errors
          if (result.errors) {
            result.errors.forEach(error => {
              promptStats.errorTypes[error] = (promptStats.errorTypes[error] || 0) + 1;
            });
          }

          // Category breakdown
          const category = workflowResult.category;
          if (!promptStats.categoryBreakdown[category]) {
            promptStats.categoryBreakdown[category] = { tests: 0, successes: 0 };
          }
          promptStats.categoryBreakdown[category].tests++;
          if (result.success) promptStats.categoryBreakdown[category].successes++;
        }
      });

      if (testCount > 0) {
        promptStats.successRate = (successCount / testCount * 100).toFixed(1);
        promptStats.deploymentRate = (deploymentCount / testCount * 100).toFixed(1);
        promptStats.avgGenerationTime = Math.round(totalTime / testCount);
        promptStats.avgXmlLength = Math.round(totalXmlLength / testCount);
      }

      analysis.promptPerformance[promptId] = promptStats;
    }

    // Generate recommendations
    this.generateOptimizationRecommendations(analysis);

    return analysis;
  }

  /**
   * Generate optimization recommendations based on analysis
   */
  generateOptimizationRecommendations(analysis) {
    const recommendations = [];
    
    // Find best performing prompt
    let bestPrompt = null;
    let bestSuccessRate = 0;
    
    for (const [promptId, stats] of Object.entries(analysis.promptPerformance)) {
      const successRate = parseFloat(stats.successRate);
      if (successRate > bestSuccessRate) {
        bestSuccessRate = successRate;
        bestPrompt = promptId;
      }
    }

    if (bestPrompt) {
      recommendations.push({
        type: 'best_performer',
        message: `Prompt variation '${bestPrompt}' achieved highest success rate of ${bestSuccessRate}%`,
        action: 'Consider using this as the primary prompt template'
      });
    }

    // Check for performance gaps
    const performanceGap = Math.max(...Object.values(analysis.promptPerformance).map(p => parseFloat(p.successRate))) - 
                          Math.min(...Object.values(analysis.promptPerformance).map(p => parseFloat(p.successRate)));
    
    if (performanceGap > 20) {
      recommendations.push({
        type: 'large_performance_gap',
        message: `Large performance gap detected (${performanceGap.toFixed(1)}%)`,
        action: 'Investigate why certain prompts perform significantly better'
      });
    }

    // Common error patterns
    const allErrors = {};
    for (const stats of Object.values(analysis.promptPerformance)) {
      for (const [error, count] of Object.entries(stats.errorTypes)) {
        allErrors[error] = (allErrors[error] || 0) + count;
      }
    }

    const commonErrors = Object.entries(allErrors)
      .filter(([error, count]) => count >= 2)
      .sort(([,a], [,b]) => b - a);

    if (commonErrors.length > 0) {
      recommendations.push({
        type: 'common_errors',
        message: `Most common errors: ${commonErrors.slice(0, 3).map(([error]) => error).join(', ')}`,
        action: 'Focus prompt refinements on addressing these recurring issues'
      });
    }

    analysis.recommendations = recommendations;
  }

  /**
   * Run the complete testing suite
   */
  async runComprehensiveTest() {
    logger.info('🚀 Starting Comprehensive Prompt Template Testing');
    
    try {
      // Step 1: Fetch and categorize workflows
      const workflowCategories = await this.fetchCategorizedWorkflows();
      
      // Step 2: Run A/B testing
      const abTestResults = await this.runABTesting(workflowCategories);
      
      // Step 3: Analyze results
      const analysis = this.analyzeABTestResults(abTestResults);
      
      // Step 4: Generate comprehensive report
      await this.generateComprehensiveReport(analysis, abTestResults);
      
      logger.info('✅ Comprehensive Prompt Template Testing completed successfully');
      
      return {
        success: true,
        analysis,
        rawResults: abTestResults
      };
      
    } catch (error) {
      logger.error('❌ Comprehensive testing failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Generate comprehensive test report
   */
  async generateComprehensiveReport(analysis, rawResults) {
    const reportPath = path.join(__dirname, 'generated', 'comprehensive-prompt-test-report.json');
    const summaryPath = path.join(__dirname, 'generated', 'prompt-optimization-summary.md');
    
    // Ensure directory exists
    const dir = path.join(__dirname, 'generated');
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    // Save detailed JSON report
    const detailedReport = {
      analysis,
      rawResults,
      metadata: {
        testDate: new Date().toISOString(),
        frameworkVersion: '1.0.0',
        testConfig: this.testConfig
      }
    };
    
    fs.writeFileSync(reportPath, JSON.stringify(detailedReport, null, 2));

    // Generate markdown summary
    const summary = this.generateMarkdownSummary(analysis);
    fs.writeFileSync(summaryPath, summary);

    logger.info(`📊 Comprehensive report saved to: ${reportPath}`);
    logger.info(`📋 Optimization summary saved to: ${summaryPath}`);
  }

  /**
   * Generate markdown summary report
   */
  generateMarkdownSummary(analysis) {
    const date = new Date().toISOString().split('T')[0];
    
    return `# Comprehensive Prompt Template Testing Report
    
## Test Summary - ${date}

### Overall Statistics
- **Total Workflows Tested**: ${analysis.overallStats.totalWorkflowsTested}
- **Total Prompt Variation Tests**: ${analysis.overallStats.totalPromptVariationTests}
- **Test Date**: ${analysis.overallStats.testDate}

### Prompt Performance Comparison

| Prompt Variation | Success Rate | Deployment Rate | Avg Generation Time | Avg XML Length |
|------------------|--------------|-----------------|-------------------|----------------|
${Object.entries(analysis.promptPerformance).map(([promptId, stats]) => 
  `| ${promptId} | ${stats.successRate}% | ${stats.deploymentRate}% | ${stats.avgGenerationTime}ms | ${stats.avgXmlLength} chars |`
).join('\n')}

### Key Recommendations

${analysis.recommendations.map((rec, index) => 
  `${index + 1}. **${rec.type.replace('_', ' ').toUpperCase()}**: ${rec.message}
   - *Action*: ${rec.action}`
).join('\n\n')}

### Next Steps
1. **Implement Best Practices**: Apply insights from top-performing prompt variations
2. **Address Common Issues**: Focus on fixing recurring error patterns
3. **Expand Testing**: Test additional workflow types and edge cases
4. **Continuous Optimization**: Set up automated testing pipeline for ongoing refinement

---
*Generated by Servient Comprehensive Prompt Testing Framework*`;
  }
}

// Export the framework
export { PromptTestingFramework };

// Run framework if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const framework = new PromptTestingFramework();
  
  (async () => {
    try {
      await framework.initialize();
      const results = await framework.runComprehensiveTest();
      
      if (results.success) {
        console.log('🎉 Comprehensive Prompt Testing completed successfully!');
        console.log('📊 Check generated/ directory for detailed reports');
      } else {
        console.error('❌ Testing failed:', results.error);
      }
    } catch (error) {
      console.error('💥 Framework error:', error);
    } finally {
      process.exit(0);
    }
  })();
}