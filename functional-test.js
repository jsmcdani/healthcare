// functional-test.js - Test actual AI service functionality
import { Logger } from './src/utils/logger.js';
import { ContextIntelligenceService } from './src/core/ContextIntelligenceService.js';
import { IntelligentCacheService } from './src/core/IntelligentCacheService.js';
import { PromptContractValidator } from './src/core/PromptContractValidator.js';
import { PromptExecutionTracker } from './src/core/PromptExecutionTracker.js';
import { EnhancedPromptService } from './src/core/EnhancedPromptService.js';

const logger = new Logger('FunctionalTest');

async function functionalTest() {
  try {
    logger.info('🧪 Starting functional AI services test');
    
    // Create mock orchestrator and dependencies
    const mockOrchestrator = {
      processRequest: async (req) => {
        // Mock AI analysis response
        if (req.action === 'ai/analyze_context_relevance') {
          return {
            relevant_contexts: ['workflows', 'salesforce'],
            irrelevant_contexts: ['metadata', 'flows'],
            confidence: 0.85,
            reasoning: 'Mock AI analysis',
            token_savings_percent: 45
          };
        }
        return { success: true };
      },
      registerMCPHandler: (name, handler) => {
        logger.debug(`Registered MCP handler: ${name}`);
      }
    };
    
    const mockBusinessRegistry = {
      getAvailableServices: () => [
        { name: 'SalesforceService', getOrgCapabilities: async () => ({ apiVersion: '59.0' }) },
        { name: 'WorkflowService', getActiveWorkflowSummary: async () => ({ totalActive: 5 }) }
      ],
      getCachedServiceMetadata: async () => null,
      cacheServiceMetadata: async () => {}
    };
    
    // Test 1: ContextIntelligenceService functionality
    logger.info('\n🧠 Test 1: ContextIntelligenceService');
    const contextService = new ContextIntelligenceService(mockOrchestrator, mockBusinessRegistry);
    
    const testRequest = {
      action: 'workflow/analyze',
      orgId: 'test-org-001',
      body: {
        workflowType: 'fieldUpdate',
        targetObject: 'Account'
      }
    };
    
    const enrichedRequest = await contextService.enrichRequestWithContext(testRequest);
    logger.info('✅ Context enrichment completed');
    logger.info('Token savings:', enrichedRequest.contextMetadata?.tokenSavingsPercent || 0, '%');
    
    const contextMetrics = contextService.getPerformanceMetrics();
    logger.info('Context metrics:', contextMetrics);
    
    // Test 2: IntelligentCacheService functionality
    logger.info('\n💾 Test 2: IntelligentCacheService');
    
    // Create a mock cache that follows the org-partitioned pattern
    const mockCache = {
      cache: new Map(),
      async get(key) {
        return this.cache.get(key) || null;
      },
      async set(key, value, ttl) {
        this.cache.set(key, value);
        // Simulate TTL by removing after delay (for testing)
        if (ttl && ttl < 60000) { // Only for short TTLs in tests
          setTimeout(() => this.cache.delete(key), ttl);
        }
        return true;
      }
    };
    
    const cacheService = new IntelligentCacheService(mockCache, mockOrchestrator);
    
    const testOrgId = 'test-org-001';
    const testKey = 'functional-test-cache';
    const testData = { 
      template: 'test-template',
      generated: new Date().toISOString(),
      complex: { nested: { data: 'value' } }
    };
    const testContext = { templateName: 'functional-test', action: 'cache-test' };
    
    // Test intelligent cache SET
    const setResult = await cacheService.intelligentSet(testOrgId, testKey, testData, testContext);
    if (setResult) {
      logger.info('✅ Intelligent cache SET successful');
    } else {
      logger.warn('⚠️ Intelligent cache SET failed');
    }
    
    // Test intelligent cache GET with generator (should hit cache now)
    const cachedData = await cacheService.intelligentGet(testOrgId, testKey, testContext, async () => {
      logger.warn('Generator called when cache should hit - this should not happen!');
      return testData;
    });
    
    if (cachedData && cachedData.template === 'test-template') {
      logger.info('✅ Intelligent cache GET successful (cache hit)');
    } else {
      logger.warn('⚠️ Cache GET did not return expected data');
    }
    
    // Test cache miss with generator
    const testKey2 = 'functional-test-cache-2';
    const cachedData2 = await cacheService.intelligentGet(testOrgId, testKey2, testContext, async () => {
      logger.info('Cache miss - generating data for new key');
      return { ...testData, key: 'generated' };
    });
    
    if (cachedData2 && cachedData2.key === 'generated') {
      logger.info('✅ Cache miss with generator successful');
    }
    
    const cacheMetrics = cacheService.getPerformanceMetrics();
    logger.info('Cache metrics:', cacheMetrics);
    
    // Test 3: PromptContractValidator functionality
    logger.info('\n📋 Test 3: PromptContractValidator');
    const validator = new PromptContractValidator(mockOrchestrator);
    
    // Test input validation
    const validInputs = {
      workflowData: [{ Id: 'test123', Name: 'Test Workflow', TableEnumOrId: 'Account' }],
      orgCapabilities: { apiVersion: '59.0', features: ['workflows'] }
    };
    
    const validationResult = await validator.validateInputs('task_generate-flow-xml', validInputs);
    logger.info('✅ Contract validation completed');
    logger.info('Validation result:', validationResult);
    
    // Test invalid inputs
    const invalidInputs = {
      workflowData: 'invalid-string-instead-of-array'
    };
    
    const invalidValidation = await validator.validateInputs('task_generate-flow-xml', invalidInputs);
    logger.info('✅ Invalid input validation completed');
    logger.info('Invalid validation result:', invalidValidation);
    
    // Test 4: PromptExecutionTracker functionality
    logger.info('\n📊 Test 4: PromptExecutionTracker');
    const tracker = new PromptExecutionTracker(mockOrchestrator);
    
    // Record successful execution
    const successExecution = {
      success: true,
      executionTimeMs: 150,
      context: { templateName: 'functional-test', orgId: testOrgId },
      tokensSaved: 45,
      cacheHit: false
    };
    
    await tracker.recordExecution('functional-test-template', successExecution);
    logger.info('✅ Execution tracking recorded');
    
    // Record failed execution
    const failedExecution = {
      success: false,
      executionTimeMs: 300,
      context: { templateName: 'functional-test', orgId: testOrgId },
      error: 'Mock test error',
      tokensSaved: 0,
      cacheHit: false
    };
    
    await tracker.recordExecution('functional-test-template', failedExecution);
    logger.info('✅ Failed execution tracking recorded');
    
    const trackerMetrics = tracker.getPerformanceMetrics();
    logger.info('Tracker metrics:', trackerMetrics);
    
    // Test 5: EnhancedPromptService functionality
    logger.info('\n🎯 Test 5: EnhancedPromptService');
    
    const mockPromptService = {
      getPromptForService: async (serviceName, action, promptType, context) => {
        return {
          systemPrompt: { prompt: 'System prompt test' },
          prompt: `Enhanced prompt for ${serviceName}/${action}`,
          type: promptType,
          serviceName,
          action,
          context
        };
      },
      buildPrompt: async (serviceName, promptType, variables) => {
        return {
          prompt: `Built prompt for ${serviceName} (${promptType})`,
          serviceName,
          promptType,
          variables,
          timestamp: new Date().toISOString()
        };
      },
      buildPromptWithMacros: async (template, context) => template.replace(/\{\{(\w+)\}\}/g, (match, key) => context[key] || match)
    };
    
    const enhancedService = new EnhancedPromptService(mockOrchestrator, mockPromptService, mockBusinessRegistry);
    await enhancedService.initialize();
    
    // Test enhanced prompt getting
    const enhancedPrompt = await enhancedService.getPrompt('workflow-service/analyze', {
      orgId: testOrgId,
      workflowType: 'fieldUpdate'
    });
    
    logger.info('✅ Enhanced prompt service test completed');
    logger.info('Enhanced prompt result:', {
      hasPrompt: !!enhancedPrompt.prompt,
      hasEnhancementMetadata: !!enhancedPrompt.enhancementMetadata
    });
    
    const enhancedMetrics = enhancedService.getPerformanceMetrics();
    logger.info('Enhanced service metrics:', enhancedMetrics);
    
    // Test enhanced prompt building
    const builtPrompt = await enhancedService.buildPrompt('test-service', 'controller', {
      orgId: testOrgId,
      action: 'test-action'
    });
    
    logger.info('✅ Enhanced prompt building test completed');
    
    // Final assessment
    logger.info('\n🎉 Functional AI Services Test Complete');
    
    const results = {
      contextIntelligenceWorking: !!enrichedRequest.contextMetadata,
      intelligentCacheWorking: !!cachedData,
      contractValidationWorking: validationResult.valid !== undefined,
      executionTrackingWorking: trackerMetrics.totalExecutions > 0,
      enhancedPromptWorking: !!enhancedPrompt.prompt,
      allServicesWorking: true
    };
    
    results.allServicesWorking = Object.values(results).every(v => v === true);
    
    logger.info('Functional test results:', results);
    
    if (results.allServicesWorking) {
      logger.info('🎊 SUCCESS: All AI services are functionally working!');
    } else {
      logger.warn('⚠️ Some AI services have functional issues');
    }
    
    return results;
    
  } catch (error) {
    logger.error('💥 Functional test error:', error);
    return { error: error.message, allServicesWorking: false };
  }
}

functionalTest().then(results => {
  process.exit(results.allServicesWorking ? 0 : 1);
});