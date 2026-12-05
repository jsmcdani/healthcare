// test/quick-prompt-test.js - Quick single prompt test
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

const logger = new Logger('QuickPromptTest');

/**
 * Quick single prompt test - let's test our deployment-focused prompt
 */
class QuickPromptTest {
  constructor() {
    this.orchestrator = null;
    this.conn = null;
  }

  async initialize() {
    console.log('🚀 Initializing Quick Prompt Test...');
    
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
    
    console.log('✅ Quick Prompt Test initialized');
  }

  async testSinglePrompt() {
    console.log('🧪 Testing deployment-focused prompt variation...');
    
    // Get a single workflow rule for testing
    const workflowRule = await this.fetchSingleWorkflow();
    
    if (!workflowRule) {
      console.log('❌ No workflow rule found for testing');
      return;
    }
    
    console.log(`📋 Testing with workflow: ${workflowRule.name}`);
    console.log(`   Object: ${workflowRule.object}`);
    console.log(`   Active: ${workflowRule.active}`);
    console.log(`   Actions: ${workflowRule.actionCounts?.total || 0}`);
    
    // Test our deployment-focused prompt
    const result = await this.runPromptTest(workflowRule);
    
    console.log('\n📊 PROMPT TESTING RESULTS:');
    console.log('='.repeat(50));
    console.log(`✅ XML Generated: ${result.xmlGenerated ? 'Yes' : 'No'}`);
    console.log(`✅ XML Valid: ${result.xmlValid ? 'Yes' : 'No'}`);
    console.log(`📏 XML Length: ${result.xmlLength} characters`);
    console.log(`🎯 Focus: Prompt quality and XML generation (no deployment testing)`);
    
    if (result.xmlGenerated && result.xmlValid) {
      console.log(`🎉 Prompt successfully generated valid Flow XML!`);
    }
    
    if (result.errors?.length > 0) {
      console.log('\n❌ ERRORS:');
      result.errors.forEach(err => console.log(`   - ${err}`));
    }
    
    if (result.warnings?.length > 0) {
      console.log('\n⚠️ WARNINGS:');
      result.warnings.forEach(warn => console.log(`   - ${warn}`));
    }
    
    console.log(`\n⏱️ Generation Time: ${result.generationTime}ms`);
    
    return result;
  }

  async fetchSingleWorkflow() {
    console.log('🔍 Fetching a workflow rule for testing...');
    
    // First get rules without Metadata field (bulk query)
    const rules = await this.conn.tooling.query(`
      SELECT Id, Name, TableEnumOrId, 
             CreatedDate, LastModifiedDate
      FROM WorkflowRule 
      WHERE TableEnumOrId = 'Account'
      ORDER BY LastModifiedDate DESC
      LIMIT 10
    `);
    
    console.log(`🔍 Found ${rules.records.length} Account workflow rules, checking for actions...`);
    
    // Check each rule for actions by fetching metadata individually
    for (const rule of rules.records) {
      try {
        const detailedRule = await this.conn.tooling.query(`
          SELECT Id, Name, TableEnumOrId, 
                 CreatedDate, LastModifiedDate, FullName, Metadata
          FROM WorkflowRule 
          WHERE Id = '${rule.Id}'
        `);
        
        if (detailedRule.records.length > 0) {
          const metadata = detailedRule.records[0].Metadata;
          if (metadata?.workflowActionReferences && Array.isArray(metadata.workflowActionReferences) && metadata.workflowActionReferences.length > 0) {
            console.log(`✅ Found workflow with actions: ${rule.Name} (${metadata.workflowActionReferences.length} actions)`);
            return detailedRule.records[0]; // Return single record, not array
          } else if (metadata?.workflowActionReferences && !Array.isArray(metadata.workflowActionReferences)) {
            console.log(`✅ Found workflow with single action: ${rule.Name}`);
            return detailedRule.records[0]; // Return single record, not array
          }
          console.log(`⚠️ Workflow ${rule.Name} has no actions, checking next...`);
        }
      } catch (error) {
        console.log(`⚠️ Error checking workflow ${rule.Name}: ${error.message}`);
        continue;
      }
    }
    
    if (rules.records.length === 0) {
      return null;
    }
    
    const rule = rules.records[0];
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
    
    return {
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
    };
  }

  async runPromptTest(workflowRule) {
    const startTime = Date.now();
    
    // Our deployment-focused prompt - NOW WITH ACTUAL WORKFLOW DATA
    const systemPrompt = `You are an expert Salesforce Flow developer specializing in deployable Flow XML generation. You receive actual workflow rule JSON data and must convert it to Flow XML that will deploy successfully via Tooling API.`;
    
    const userPrompt = `Convert this Salesforce Workflow Rule to a Flow (XML format) that will deploy successfully via Tooling API.

ACTUAL WORKFLOW RULE DATA (JSON):
${JSON.stringify(workflowRule, null, 2)}

WORKFLOW RULE SUMMARY:
Name: ${workflowRule.name}
Object: ${workflowRule.object}
Active: ${workflowRule.active}
Description: ${workflowRule.description}

TRIGGER ANALYSIS:
Type: ${workflowRule.triggerType}
${workflowRule.formula ? `Formula: ${workflowRule.formula}` : ''}
${workflowRule.criteriaItems.length > 0 ? `
Criteria Items: ${workflowRule.criteriaItems.length}
Boolean Filter: ${workflowRule.booleanFilter || 'AND'}
` : ''}

ACTION ANALYSIS:
Field Updates: ${workflowRule.actionCounts.fieldUpdates}
Email Alerts: ${workflowRule.actionCounts.emailAlerts}
Tasks: ${workflowRule.actionCounts.tasks}
Outbound Messages: ${workflowRule.actionCounts.outboundMessages}
Total Actions: ${workflowRule.actionCounts.total}

IMPORTANT: Use the full JSON data above to create accurate trigger conditions and action mappings.

CRITICAL TOOLING API COMPATIBILITY REQUIREMENTS:

1. SIMPLE STRUCTURE ONLY - Avoid complex nested elements that break Tooling API parsing
2. NO <endpoints> elements - Use simple connectors to terminate flows
3. NO <processMetadataValues> elements - These cause parsing issues
4. Keep <decisions> simple with single rules only
5. Every element MUST have proper <connector><targetReference> if not terminal

DEPLOYMENT-TESTED REQUIREMENTS:
- Use ONLY elements that deploy successfully via Tooling API
- Avoid complex decision trees - use simple conditional logic
- All locationX/locationY coordinates should be simple integers
- Keep the Flow structure minimal and focused
- Status should always be "Draft" for initial deployment

WORKING FLOW STRUCTURE TEMPLATE:
<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>59.0</apiVersion>
    <description>Brief description</description>
    <label>Flow Name</label>
    <processType>AutoLaunchedFlow</processType>
    <start>
        <locationX>50</locationX>
        <locationY>50</locationY>
        <object>OBJECT_NAME</object>
        <recordTriggerType>CreateAndUpdate</recordTriggerType>
        <triggerType>RecordAfterSave</triggerType>
    </start>
    <status>Draft</status>
</Flow>

Generate SIMPLE, DEPLOYABLE Flow XML that prioritizes successful deployment over complex logic:`;

    console.log('🤖 Calling LLM with deployment-focused prompt...');
    console.log('\n📤 SYSTEM PROMPT SENT:');
    console.log('='.repeat(80));
    console.log(systemPrompt);
    console.log('='.repeat(80));
    
    console.log('\n📤 USER PROMPT SENT (first 500 chars):');
    console.log('='.repeat(80));
    console.log(userPrompt.substring(0, 500) + '...');
    console.log('='.repeat(80));
    
    // Call LLM
    const llmService = await this.orchestrator.getService('LLMService');
    const response = await this.orchestrator.processRequest({
      action: 'llm/invoke',
      orgId: 'default',
      userId: 'test-user',
      requestId: `prompt-test-${Date.now()}`,
      body: {
        systemPrompt: systemPrompt,
        userPrompt: userPrompt,
        model: 'claude-3-5-sonnet-20241022',
        maxTokens: 4000,
        provider: 'ANTHROPIC'
      }
    });

    const generationTime = Date.now() - startTime;

    // Extract full response for logging
    let rawResponse = response.success ? (response.result?.response || response.data?.content || response.data) : response.content || response;
    
    console.log('\n📥 LLM RESPONSE RECEIVED:');
    console.log('='.repeat(80));
    console.log(rawResponse);
    console.log('='.repeat(80));

    // Extract XML
    let flowXML = rawResponse;
    flowXML = this.extractCleanXML(flowXML);
    
    console.log('\n📄 CLEANED XML FOR DEPLOYMENT:');
    console.log('='.repeat(80));
    console.log(flowXML);
    console.log('='.repeat(80));
    
    console.log('📝 Generated XML length:', flowXML?.length || 0);
    
    // Validate XML
    const validation = this.validateFlowXML(flowXML);
    
    let deployed = false;
    let flowId = null;
    let deploymentErrors = [];
    
    // NO DEPLOYMENT - Focus on prompt tuning and XML generation quality only
    console.log('✅ Skipping deployment - This is for prompt testing and refinement only');
    
    return {
      success: validation.isValid,
      xmlGenerated: !!flowXML,
      xmlValid: validation.isValid,
      deployed: false, // Always false - no deployment testing
      flowId: null, // Always null - no deployment testing
      xmlLength: flowXML?.length || 0,
      errors: [...validation.errors, ...deploymentErrors],
      warnings: validation.warnings,
      generationTime: generationTime
    };
  }

  extractCleanXML(rawContent) {
    const xmlStart = rawContent.indexOf('<?xml');
    const flowEndPattern = /<\/Flow>/g;
    let lastFlowEnd = -1;
    let match;
    
    while ((match = flowEndPattern.exec(rawContent)) !== null) {
      lastFlowEnd = match.index + match[0].length;
    }
    
    if (xmlStart === -1 || lastFlowEnd === -1) {
      console.log('⚠️ Could not find XML boundaries');
      return rawContent;
    }
    
    return rawContent.substring(xmlStart, lastFlowEnd);
  }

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
      if (!flowXML?.includes(req.element)) {
        errors.push(`Missing required element: ${req.name}`);
      }
    });
    
    // Check for deployment-blocking elements
    if (flowXML?.includes('<endpoints>')) {
      errors.push('Contains <endpoints> element - deployment will fail');
    }
    
    if (flowXML?.includes('<processMetadataValues>')) {
      warnings.push('Contains <processMetadataValues> - may cause deployment issues');
    }
    
    return {
      isValid: errors.length === 0,
      errors,
      warnings
    };
  }
}

// Run the test
const test = new QuickPromptTest();

(async () => {
  try {
    await test.initialize();
    await test.testSinglePrompt();
    console.log('\n🎉 Quick prompt test completed!');
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    console.error(error.stack);
  } finally {
    process.exit(0);
  }
})();