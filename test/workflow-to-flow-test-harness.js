// test/workflow-to-flow-test-harness.js - Complete test harness for workflow to Flow conversion
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import dotenv from 'dotenv';
import jsforce from 'jsforce';

// Setup paths
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
dotenv.config({ path: path.join(__dirname, '..', '.env') });

// Import services
import { ServientOrchestrator } from '../src/core/ServientOrchestrator.js';
import { Logger } from '../src/utils/logger.js';

const logger = new Logger('WorkflowToFlowTestHarness');

class WorkflowToFlowTestHarness {
  constructor() {
    this.orchestrator = null;
    this.conn = null;
    this.testResults = [];
    this.generatedFlows = [];
  }

  async initialize() {
    logger.info('Initializing Workflow to Flow Test Harness');
    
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
    
    logger.info('Test harness initialized successfully');
  }

  /**
   * Step 1: Fetch real workflow rules from Salesforce
   */
  async fetchWorkflowRules(objectName = 'Account', limit = 5, specificRuleId = null) {
    let rules;
    
    if (specificRuleId) {
      logger.info(`Fetching specific workflow rule: ${specificRuleId}`);
      
      rules = await this.conn.tooling.query(`
        SELECT Id, Name, TableEnumOrId, 
               CreatedDate, LastModifiedDate, FullName, Metadata
        FROM WorkflowRule 
        WHERE Id = '${specificRuleId}'
      `);
      
      if (rules.records.length === 0) {
        throw new Error(`Workflow rule with ID ${specificRuleId} not found`);
      }
      
      logger.info(`Found specific workflow rule: ${rules.records[0].Name}`);
    } else {
      logger.info(`Fetching workflow rules for ${objectName}`);
      
      rules = await this.conn.tooling.query(`
        SELECT Id, Name, TableEnumOrId, 
               CreatedDate, LastModifiedDate, FullName, Metadata
        FROM WorkflowRule 
        WHERE TableEnumOrId = '${objectName}'
        LIMIT ${limit}
      `);
      
      logger.info(`Found ${rules.records.length} workflow rules`);
    }
    
    // Parse and enrich metadata
    const enrichedRules = [];
    for (const rule of rules.records) {
      const metadata = rule.Metadata;
      
      // Count actions
      let fieldUpdates = 0, emailAlerts = 0, tasks = 0, outboundMessages = 0;
      
      if (metadata?.workflowActionReferences) {
        const refs = Array.isArray(metadata.workflowActionReferences) 
          ? metadata.workflowActionReferences 
          : [metadata.workflowActionReferences];
          
        refs.forEach(ref => {
          if (ref.type === 'FieldUpdate') fieldUpdates++;
          else if (ref.type === 'Alert') emailAlerts++;
          else if (ref.type === 'Task') tasks++;
          else if (ref.type === 'OutboundMessage') outboundMessages++;
        });
      }
      
      enrichedRules.push({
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
        actionCounts: {
          fieldUpdates,
          emailAlerts,
          tasks,
          outboundMessages,
          total: fieldUpdates + emailAlerts + tasks + outboundMessages
        },
        fullMetadata: metadata
      });
    }
    
    return enrichedRules;
  }

  /**
   * Extract clean XML from LLM response, removing explanation text
   */
  extractCleanXML(rawContent) {
    // Find the first <?xml declaration and the last </Flow> tag
    const xmlStart = rawContent.indexOf('<?xml');
    const flowEndPattern = /<\/Flow>/g;
    let lastFlowEnd = -1;
    let match;
    
    // Find the last </Flow> tag
    while ((match = flowEndPattern.exec(rawContent)) !== null) {
      lastFlowEnd = match.index + match[0].length;
    }
    
    if (xmlStart === -1 || lastFlowEnd === -1) {
      // If we can't find proper XML boundaries, return the content as-is
      logger.warn('Could not find XML boundaries, returning raw content');
      return rawContent;
    }
    
    const cleanXML = rawContent.substring(xmlStart, lastFlowEnd);
    logger.info(`Extracted clean XML: ${cleanXML.length} characters (from ${rawContent.length})`);
    
    return cleanXML;
  }

  /**
   * Step 2: Generate Flow XML using LLM
   */
  async generateFlowXML(workflowRule) {
    logger.info(`Generating Flow XML for: ${workflowRule.name}`);
    
    const llmService = await this.orchestrator.getService('LLMService');
    if (!llmService) {
      throw new Error('LLM Service not available');
    }
    
    // Create enhanced prompt with deployment lessons learned
    const prompt = `Convert this Salesforce Workflow Rule to a Flow (XML format) that will deploy successfully via Tooling API.

WORKFLOW RULE DETAILS:
Name: ${workflowRule.name}
Object: ${workflowRule.object}
Active: ${workflowRule.active}
Description: ${workflowRule.description}

TRIGGER:
Type: ${workflowRule.triggerType}
${workflowRule.formula ? `Formula: ${workflowRule.formula}` : ''}
${workflowRule.criteriaItems.length > 0 ? `
Criteria:
${JSON.stringify(workflowRule.criteriaItems, null, 2)}
Boolean Filter: ${workflowRule.booleanFilter || 'AND'}
` : ''}

ACTIONS:
Field Updates: ${workflowRule.actionCounts.fieldUpdates}
Email Alerts: ${workflowRule.actionCounts.emailAlerts}
Tasks: ${workflowRule.actionCounts.tasks}
Outbound Messages: ${workflowRule.actionCounts.outboundMessages}

Immediate Actions:
${JSON.stringify(workflowRule.actions.immediate, null, 2)}

Time-Based Actions:
${JSON.stringify(workflowRule.actions.timeBased, null, 2)}

CRITICAL TOOLING API COMPATIBILITY REQUIREMENTS:

1. SIMPLE STRUCTURE ONLY - Avoid complex nested elements that break Tooling API parsing
2. NO <endpoints> elements - Use simple connectors to terminate flows
3. NO <processMetadataValues> elements - These cause parsing issues
4. Keep <decisions> simple with single rules only
5. Every element MUST have proper <connector><targetReference> if not terminal

WORKING FLOW STRUCTURE TEMPLATE:
\`\`\`xml
<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>59.0</apiVersion>
    <description>Brief description</description>
    <label>Flow Name</label>
    <processType>AutoLaunchedFlow</processType>
    <start>
        <locationX>50</locationX>
        <locationY>50</locationY>
        <object>\${workflowRule.object}</object>
        <recordTriggerType>CreateAndUpdate</recordTriggerType>
        <triggerType>RecordAfterSave</triggerType>
    </start>
    <status>Draft</status>
</Flow>
\`\`\`

DEPLOYMENT-TESTED REQUIREMENTS:
- Use ONLY elements that deploy successfully via Tooling API
- Avoid complex decision trees - use simple conditional logic
- All locationX/locationY coordinates should be simple integers
- Keep the Flow structure minimal and focused
- Status should always be "Draft" for initial deployment

Generate SIMPLE, DEPLOYABLE Flow XML that prioritizes successful deployment over complex logic:`;

    // Use orchestrator to call LLM
    const response = await this.orchestrator.processRequest({
      action: 'llm/invoke',
      orgId: 'default',
      userId: 'test-user',
      requestId: `xml-gen-${Date.now()}`,
      body: {
        userPrompt: prompt,
        model: 'claude-3-5-sonnet-20241022',
        maxTokens: 4000,
        provider: 'ANTHROPIC'
      }
    });
    
    // Extract XML from response
    let flowXML = response.success ? (response.result?.response || response.data?.content || response.data) : response.content || response;
    
    // Clean up XML if wrapped in code blocks
    flowXML = flowXML.replace(/```xml\n?/g, '').replace(/```\n?/g, '');
    
    // Extract only the clean XML portion, removing explanation text
    flowXML = this.extractCleanXML(flowXML);
    
    // Ensure it starts with XML declaration
    if (!flowXML.startsWith('<?xml')) {
      flowXML = '<?xml version="1.0" encoding="UTF-8"?>\n' + flowXML;
    }
    
    return {
      workflowRuleId: workflowRule.id,
      workflowRuleName: workflowRule.name,
      flowXML,
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Step 3: Validate the generated XML
   */
  validateFlowXML(flowXML) {
    const errors = [];
    const warnings = [];
    
    // Check for required elements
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
    
    // Check for proper connections
    if (flowXML.includes('<connector>')) {
      const connectorMatches = flowXML.match(/<targetReference>([^<]+)<\/targetReference>/g);
      if (connectorMatches) {
        connectorMatches.forEach(match => {
          const targetName = match.replace(/<\/?targetReference>/g, '');
          // Check if target exists
          if (!flowXML.includes(`<name>${targetName}</name>`)) {
            errors.push(`Invalid connector reference: ${targetName}`);
          }
        });
      }
    }
    
    // Check for AutoLaunchedFlow
    if (!flowXML.includes('<processType>AutoLaunchedFlow</processType>')) {
      warnings.push('Not an AutoLaunchedFlow - may not work as Record-Triggered');
    }
    
    // Check for trigger configuration
    if (!flowXML.includes('<recordTriggerType>')) {
      errors.push('Missing recordTriggerType for Record-Triggered Flow');
    }
    
    return {
      isValid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Step 4: Deploy the Flow to Salesforce using FlowDeploymentService
   */
  async deployFlow(flowXML, workflowRuleName) {
    logger.info(`Deploying Flow for: ${workflowRuleName}`);
    
    // Generate unique name - avoid double underscores (namespace separators)
    const timestamp = new Date().toISOString().replace(/[:.]/g, '').substring(11, 19);
    const cleanName = workflowRuleName.replace(/[^a-zA-Z0-9]/g, '').substring(0, 20); // Limit length
    const flowName = `WF${cleanName}${timestamp}`;
    
    try {
      // Get FlowDeploymentService from orchestrator
      const deploymentService = await this.orchestrator.getService('FlowDeploymentService');
      if (!deploymentService) {
        throw new Error('FlowDeploymentService not available');
      }
      
      // Use our enhanced FlowDeploymentService for deployment
      const deploymentResult = await deploymentService.deployFlowXML({
        sourceOrgId: '00DU7000006cZZBMA2', // Your org ID
        targetOrgId: '00DU7000006cZZBMA2',
        userId: 'test-user',
        flowXML: flowXML,
        flowName: flowName,
        objectName: 'Account', // Could be extracted from workflow rule
        workflowRuleIds: [] // Could include the original workflow rule ID
      });
      
      if (deploymentResult.success) {
        logger.info(`✅ Flow deployed: ${flowName}`);
        logger.info(`   Flow ID: ${deploymentResult.flowId}`);
        
        return {
          success: true,
          flowId: deploymentResult.flowId,
          flowName: flowName,
          status: 'Draft', // Our service deploys in Draft status
          url: `${this.conn.instanceUrl}/builder_platform_interaction/flowBuilder.app?flowId=${deploymentResult.flowId}`
        };
      } else {
        logger.error('❌ Deployment Failed:');
        deploymentResult.errors?.forEach(err => logger.error(`  - ${err}`));
        
        return {
          success: false,
          errors: deploymentResult.errors || ['Unknown deployment error']
        };
      }
      
    } catch (error) {
      logger.error(`Deployment error: ${error.message}`);
      return {
        success: false,
        errors: [error.message]
      };
    }
  }

  /**
   * Step 5: Test the deployed Flow
   */
  async testFlow(flowId, testRecordId) {
    logger.info(`Testing Flow: ${flowId}`);
    
    // This would ideally trigger the flow and verify results
    // For now, we'll just check if the flow exists and is active
    
    const flow = await this.conn.tooling.sobject('Flow').retrieve(flowId);
    
    return {
      flowId,
      status: flow.Status,
      isActive: flow.Status === 'Active',
      canBeTriggered: flow.ProcessType === 'AutoLaunchedFlow' && flow.Status === 'Active'
    };
  }

  /**
   * Run complete test suite
   */
  async runTestSuite(objectName = 'Account', maxRules = 3, specificRuleId = null) {
    logger.info('='.repeat(60));
    logger.info('WORKFLOW TO FLOW CONVERSION TEST SUITE');
    logger.info('='.repeat(60));
    
    try {
      // Step 1: Fetch workflow rules
      const workflowRules = await this.fetchWorkflowRules(objectName, maxRules, specificRuleId);
      
      if (workflowRules.length === 0) {
        logger.warn('No workflow rules found to test');
        return;
      }
      
      logger.info(`\nTesting ${workflowRules.length} workflow rules\n`);
      
      // Process each workflow rule
      for (const rule of workflowRules) {
        logger.info('-'.repeat(50));
        logger.info(`Testing: ${rule.name}`);
        logger.info(`Actions: ${rule.actionCounts.total} (FU:${rule.actionCounts.fieldUpdates}, EA:${rule.actionCounts.emailAlerts}, T:${rule.actionCounts.tasks}, OM:${rule.actionCounts.outboundMessages})`);
        
        const testResult = {
          workflowRule: rule.name,
          workflowRuleId: rule.id,
          actionCount: rule.actionCounts.total
        };
        
        try {
          // Step 2: Generate Flow XML
          const generatedFlow = await this.generateFlowXML(rule);
          testResult.xmlGenerated = true;
          
          // Save generated XML for review
          const xmlFileName = `generated_${rule.name.replace(/[^a-zA-Z0-9]/g, '_')}.xml`;
          const xmlPath = path.join(__dirname, 'generated', xmlFileName);
          
          // Create directory if it doesn't exist
          const dir = path.join(__dirname, 'generated');
          if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir);
          }
          
          fs.writeFileSync(xmlPath, generatedFlow.flowXML);
          logger.info(`XML saved to: ${xmlFileName}`);
          
          // Step 3: Validate XML
          const validation = this.validateFlowXML(generatedFlow.flowXML);
          testResult.isValid = validation.isValid;
          testResult.validationErrors = validation.errors;
          testResult.validationWarnings = validation.warnings;
          
          if (!validation.isValid) {
            logger.error('❌ XML Validation Failed:');
            validation.errors.forEach(err => logger.error(`  - ${err}`));
          } else {
            logger.info('✅ XML Validation Passed');
          }
          
          if (validation.warnings.length > 0) {
            logger.warn('⚠️ Validation Warnings:');
            validation.warnings.forEach(warn => logger.warn(`  - ${warn}`));
          }
          
          // Step 4: Deploy if valid
          if (validation.isValid) {
            const deployResult = await this.deployFlow(generatedFlow.flowXML, rule.name);
            testResult.deployed = deployResult.success;
            testResult.flowId = deployResult.flowId;
            testResult.flowStatus = deployResult.status;
            testResult.flowUrl = deployResult.url;
            
            if (deployResult.success) {
              logger.info(`✅ Deployment Successful!`);
              logger.info(`   Status: ${deployResult.status}`);
              logger.info(`   URL: ${deployResult.url}`);
            } else {
              logger.error('❌ Deployment Failed:');
              deployResult.errors?.forEach(err => logger.error(`  - ${err}`));
              testResult.deploymentErrors = deployResult.errors;
            }
          } else {
            testResult.deployed = false;
            testResult.deploymentSkipped = 'Invalid XML';
          }
          
        } catch (error) {
          logger.error(`Error processing rule: ${error.message}`);
          testResult.error = error.message;
        }
        
        this.testResults.push(testResult);
      }
      
      // Generate summary report
      this.generateReport();
      
    } catch (error) {
      logger.error('Test suite failed:', error);
    }
  }

  /**
   * Generate test report
   */
  generateReport() {
    logger.info('\n' + '='.repeat(60));
    logger.info('TEST RESULTS SUMMARY');
    logger.info('='.repeat(60));
    
    const total = this.testResults.length;
    const xmlGenerated = this.testResults.filter(r => r.xmlGenerated).length;
    const valid = this.testResults.filter(r => r.isValid).length;
    const deployed = this.testResults.filter(r => r.deployed).length;
    const active = this.testResults.filter(r => r.flowStatus === 'Active').length;
    
    logger.info(`Total Workflow Rules Tested: ${total}`);
    logger.info(`XML Generated Successfully: ${xmlGenerated}/${total}`);
    logger.info(`Valid XML: ${valid}/${xmlGenerated}`);
    logger.info(`Successfully Deployed: ${deployed}/${valid}`);
    logger.info(`Activated Flows: ${active}/${deployed}`);
    
    logger.info('\nDetailed Results:');
    this.testResults.forEach((result, index) => {
      logger.info(`\n${index + 1}. ${result.workflowRule}`);
      logger.info(`   Actions: ${result.actionCount}`);
      logger.info(`   XML Generated: ${result.xmlGenerated ? '✅' : '❌'}`);
      logger.info(`   Valid: ${result.isValid ? '✅' : '❌'}`);
      logger.info(`   Deployed: ${result.deployed ? '✅' : '❌'}`);
      if (result.flowStatus) {
        logger.info(`   Status: ${result.flowStatus}`);
      }
      if (result.flowUrl) {
        logger.info(`   URL: ${result.flowUrl}`);
      }
      if (result.validationErrors?.length > 0) {
        logger.info(`   Validation Errors: ${result.validationErrors.join(', ')}`);
      }
      if (result.deploymentErrors?.length > 0) {
        logger.info(`   Deployment Errors: ${result.deploymentErrors.join(', ')}`);
      }
    });
    
    // Save report to file
    const reportPath = path.join(__dirname, 'generated', 'test-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(this.testResults, null, 2));
    logger.info(`\nFull report saved to: test/generated/test-report.json`);
  }
}

// Run the test harness
async function main() {
  const harness = new WorkflowToFlowTestHarness();
  
  try {
    await harness.initialize();
    
    // Check for command line argument for specific rule ID
    const specificRuleId = process.argv[2];
    
    if (specificRuleId) {
      logger.info(`Testing specific workflow rule: ${specificRuleId}`);
      await harness.runTestSuite(null, 1, specificRuleId);
    } else {
      // Run test suite for Account object, testing ONLY 1 rule
      await harness.runTestSuite('Account', 1);
    }
    
  } catch (error) {
    logger.error('Test harness failed:', error);
  } finally {
    process.exit(0);
  }
}

main().catch(console.error);