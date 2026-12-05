// Comprehensive logging test - saves complete input/output to files
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { PromptTestingFramework } from './prompt-testing-framework.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

console.log('📝 Starting Logged Prompt Test - Full Input/Output Capture...');

const framework = new PromptTestingFramework();

// Create logs directory
const logsDir = path.join(__dirname, 'logs');
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

(async () => {
  try {
    console.log('📋 Initializing framework...');
    await framework.initialize();
    
    console.log('🔍 Fetching a single workflow for detailed logging...');
    const workflowCategories = await framework.fetchCategorizedWorkflows();
    
    // Find a workflow with actions
    let testWorkflow = null;
    for (const [category, workflows] of Object.entries(workflowCategories)) {
      const workflowWithActions = workflows.find(w => 
        w.actions && 
        (w.actions.immediate?.length > 0 || w.actions.timeBased?.length > 0 || 
         w.fullMetadata?.actions?.length > 0)
      );
      if (workflowWithActions) {
        testWorkflow = workflowWithActions;
        console.log(`✅ Found workflow with actions: ${testWorkflow.name} (${category})`);
        console.log(`   Actions: ${testWorkflow.fullMetadata?.actions?.length || 0} total`);
        break;
      }
    }
    
    if (!testWorkflow) {
      // Use any workflow if none with actions found
      for (const workflows of Object.values(workflowCategories)) {
        if (workflows.length > 0) {
          testWorkflow = workflows[0];
          console.log(`⚠️ No workflows with actions found, using: ${testWorkflow.name}`);
          break;
        }
      }
    }
    
    if (!testWorkflow) {
      console.log('❌ No workflows found for testing');
      return;
    }
    
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const baseFileName = `${testWorkflow.name.replace(/[^a-zA-Z0-9]/g, '_')}_${timestamp}`;
    
    // Test with v2_deployment_focused (our enhanced prompt with JSON data)
    const promptConfig = framework.promptVariations.get('v2_deployment_focused');
    const userPrompt = framework.formatPromptTemplate(promptConfig.userPromptTemplate, testWorkflow);
    
    // Create complete input log
    const inputLog = {
      timestamp: new Date().toISOString(),
      testName: 'Logged Prompt Test',
      workflow: {
        id: testWorkflow.id,
        name: testWorkflow.name,
        object: testWorkflow.object,
        category: testWorkflow.category,
        complexity: testWorkflow.complexity,
        fullData: testWorkflow
      },
      prompt: {
        variation: 'v2_deployment_focused',
        systemPrompt: promptConfig.systemPrompt,
        userPrompt: userPrompt,
        systemPromptLength: promptConfig.systemPrompt.length,
        userPromptLength: userPrompt.length,
        totalPromptLength: promptConfig.systemPrompt.length + userPrompt.length
      },
      llmConfig: {
        model: 'claude-3-5-sonnet-20241022',
        provider: 'ANTHROPIC',
        maxTokens: 4000
      }
    };
    
    console.log('\n📝 LOGGING COMPLETE INPUT DATA...');
    console.log(`   System Prompt Length: ${inputLog.prompt.systemPromptLength} chars`);
    console.log(`   User Prompt Length: ${inputLog.prompt.userPromptLength} chars`);
    console.log(`   Total Input Length: ${inputLog.prompt.totalPromptLength} chars`);
    
    // Save input log
    const inputLogPath = path.join(logsDir, `${baseFileName}_INPUT.json`);
    fs.writeFileSync(inputLogPath, JSON.stringify(inputLog, null, 2));
    console.log(`   📁 Input saved to: ${inputLogPath}`);
    
    // Save readable input files
    const systemPromptPath = path.join(logsDir, `${baseFileName}_SYSTEM_PROMPT.txt`);
    const userPromptPath = path.join(logsDir, `${baseFileName}_USER_PROMPT.txt`);
    const workflowDataPath = path.join(logsDir, `${baseFileName}_WORKFLOW_DATA.json`);
    
    fs.writeFileSync(systemPromptPath, inputLog.prompt.systemPrompt);
    fs.writeFileSync(userPromptPath, inputLog.prompt.userPrompt);
    fs.writeFileSync(workflowDataPath, JSON.stringify(testWorkflow, null, 2));
    
    console.log(`   📁 System prompt: ${systemPromptPath}`);
    console.log(`   📁 User prompt: ${userPromptPath}`);
    console.log(`   📁 Workflow data: ${workflowDataPath}`);
    
    console.log('\n🤖 Calling LLM and logging response...');
    const startTime = Date.now();
    
    // Call LLM
    const response = await framework.orchestrator.processRequest({
      action: 'llm/invoke',
      orgId: 'default',
      userId: 'test-user',
      requestId: `logged-test-${Date.now()}`,
      body: {
        systemPrompt: promptConfig.systemPrompt,
        userPrompt: userPrompt,
        model: 'claude-3-5-sonnet-20241022',
        maxTokens: 4000,
        provider: 'ANTHROPIC'
      }
    });
    
    const duration = Date.now() - startTime;
    
    // Extract response
    let rawResponse = response.success ? (response.result?.response || response.data?.content || response.data) : response.content || response;
    
    console.log(`   ⏱️ LLM Response Time: ${duration}ms`);
    console.log(`   📏 Raw Response Length: ${rawResponse.length} chars`);
    
    // Extract and validate XML
    const flowXML = framework.extractCleanXML(rawResponse);
    const validation = framework.validateFlowXML(flowXML);
    
    console.log(`   📏 Extracted XML Length: ${flowXML?.length || 0} chars`);
    console.log(`   ✅ XML Valid: ${validation.isValid ? 'Yes' : 'No'}`);
    
    // Create complete output log
    const outputLog = {
      timestamp: new Date().toISOString(),
      testName: 'Logged Prompt Test',
      workflow: {
        id: testWorkflow.id,
        name: testWorkflow.name,
        object: testWorkflow.object
      },
      llmResponse: {
        success: response.success,
        duration: duration,
        rawResponse: rawResponse,
        rawResponseLength: rawResponse.length
      },
      extractedXML: {
        xml: flowXML,
        length: flowXML?.length || 0,
        validation: validation
      },
      results: {
        xmlGenerated: !!flowXML,
        xmlValid: validation.isValid,
        errors: validation.errors || [],
        warnings: validation.warnings || []
      }
    };
    
    console.log('\n📝 LOGGING COMPLETE OUTPUT DATA...');
    
    // Save output log
    const outputLogPath = path.join(logsDir, `${baseFileName}_OUTPUT.json`);
    fs.writeFileSync(outputLogPath, JSON.stringify(outputLog, null, 2));
    console.log(`   📁 Output saved to: ${outputLogPath}`);
    
    // Save readable output files
    const rawResponsePath = path.join(logsDir, `${baseFileName}_RAW_RESPONSE.txt`);
    const extractedXMLPath = path.join(logsDir, `${baseFileName}_EXTRACTED_XML.xml`);
    const validationPath = path.join(logsDir, `${baseFileName}_VALIDATION.json`);
    
    fs.writeFileSync(rawResponsePath, rawResponse);
    if (flowXML) {
      fs.writeFileSync(extractedXMLPath, flowXML);
    }
    fs.writeFileSync(validationPath, JSON.stringify(validation, null, 2));
    
    console.log(`   📁 Raw response: ${rawResponsePath}`);
    if (flowXML) {
      console.log(`   📁 Extracted XML: ${extractedXMLPath}`);
    }
    console.log(`   📁 Validation: ${validationPath}`);
    
    // Create summary report
    const summaryReport = {
      timestamp: new Date().toISOString(),
      testName: 'Logged Prompt Test',
      workflow: {
        name: testWorkflow.name,
        object: testWorkflow.object,
        category: testWorkflow.category,
        complexity: testWorkflow.complexity,
        hasActions: (testWorkflow.fullMetadata?.actions?.length || 0) > 0,
        actionCount: testWorkflow.fullMetadata?.actions?.length || 0
      },
      metrics: {
        inputLength: inputLog.prompt.totalPromptLength,
        outputLength: rawResponse.length,
        xmlLength: flowXML?.length || 0,
        generationTime: duration,
        success: validation.isValid
      },
      files: {
        input: inputLogPath,
        output: outputLogPath,
        systemPrompt: systemPromptPath,
        userPrompt: userPromptPath,
        workflowData: workflowDataPath,
        rawResponse: rawResponsePath,
        extractedXML: flowXML ? extractedXMLPath : null,
        validation: validationPath
      }
    };
    
    const summaryPath = path.join(logsDir, `${baseFileName}_SUMMARY.json`);
    fs.writeFileSync(summaryPath, JSON.stringify(summaryReport, null, 2));
    
    console.log('\n📊 FINAL SUMMARY:');
    console.log('='.repeat(60));
    console.log(`🎯 Workflow: ${summaryReport.workflow.name}`);
    console.log(`📋 Object: ${summaryReport.workflow.object}`);
    console.log(`🏷️ Category: ${summaryReport.workflow.category}`);
    console.log(`🔢 Complexity: ${summaryReport.workflow.complexity}`);
    console.log(`⚙️ Has Actions: ${summaryReport.workflow.hasActions ? 'Yes' : 'No'} (${summaryReport.workflow.actionCount})`);
    console.log(`📏 Input Length: ${summaryReport.metrics.inputLength} chars`);
    console.log(`📏 Output Length: ${summaryReport.metrics.outputLength} chars`);
    console.log(`📏 XML Length: ${summaryReport.metrics.xmlLength} chars`);
    console.log(`⏱️ Generation Time: ${summaryReport.metrics.generationTime}ms`);
    console.log(`✅ Success: ${summaryReport.metrics.success ? 'Yes' : 'No'}`);
    console.log(`\n📁 Summary Report: ${summaryPath}`);
    console.log(`📂 All files saved in: ${logsDir}`);
    
    if (validation.errors?.length > 0) {
      console.log('\n❌ VALIDATION ERRORS:');
      validation.errors.forEach(err => console.log(`   - ${err}`));
    }
    
    if (validation.warnings?.length > 0) {
      console.log('\n⚠️ VALIDATION WARNINGS:');
      validation.warnings.forEach(warn => console.log(`   - ${warn}`));
    }
    
    console.log('\n🎉 Complete logging test finished!');
    console.log(`📂 Check ${logsDir} for all input/output files`);
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    console.error(error.stack);
  } finally {
    process.exit(0);
  }
})();