// orchestrator-test.js - Test ServientOrchestrator with AI services
import { Logger } from './src/utils/logger.js';

const logger = new Logger('OrchestratorTest');

async function testOrchestratorIntegration() {
  try {
    logger.info('🚀 Testing ServientOrchestrator AI services integration');
    
    // Import the orchestrator
    const { ServientOrchestrator } = await import('./src/core/ServientOrchestrator.js');
    
    // Test minimal config for infrastructure services only
    const testConfig = {
      redis: {
        host: 'localhost',
        port: 6379,
        maxRetries: 3
      },
      arango: {
        url: 'http://localhost:8529',
        database: 'servient_test',
        username: 'root',
        password: ''
      },
      prompts: {
        directory: './src/prompts'
      }
    };
    
    logger.info('Creating orchestrator with test config...');
    const orchestrator = new ServientOrchestrator(testConfig);
    
    logger.info('Testing AI services health check before initialization...');
    const preHealth = orchestrator.getAIIntelligenceHealth();
    logger.info('Pre-initialization AI health:', preHealth);
    
    logger.info('Initializing orchestrator (this may take a moment)...');
    
    try {
      // Initialize with timeout to prevent hanging
      const initPromise = orchestrator.initialize();
      const timeoutPromise = new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Initialization timeout')), 30000)
      );
      
      const result = await Promise.race([initPromise, timeoutPromise]);
      logger.info('✅ Orchestrator initialization completed');
      logger.info('Initialization result:', {
        success: result.success,
        servicesCount: result.services?.active?.length || 0,
        mcpHandlers: result.mcpHandlers?.length || 0
      });
      
    } catch (error) {
      if (error.message === 'Initialization timeout') {
        logger.warn('⚠️ Orchestrator initialization timed out (expected without infrastructure)');
      } else {
        logger.warn('⚠️ Orchestrator initialization failed (expected without infrastructure):', error.message);
      }
    }
    
    // Test AI services integration regardless of full initialization
    logger.info('Testing AI services integration...');
    
    // Test 1: AI Intelligence Health
    logger.info('\n📊 Test 1: AI Intelligence Health Check');
    const health = orchestrator.getAIIntelligenceHealth();
    logger.info('AI Intelligence Health:', health);
    
    if (health.overall === 'healthy') {
      logger.info('✅ All AI services are healthy in orchestrator');
    } else {
      logger.info(`ℹ️ AI services health: ${health.overall} (${health.readiness.percentage}% ready)`);
    }
    
    // Test 2: AI Intelligence Metrics
    logger.info('\n📈 Test 2: AI Intelligence Performance Metrics');
    const metrics = orchestrator.getAIIntelligenceMetrics();
    logger.info('AI Intelligence Metrics:', {
      overallStatus: metrics.overallStatus,
      activeServices: Object.keys(metrics.services).length,
      serviceNames: Object.keys(metrics.services)
    });
    
    // Test 3: Service Status
    logger.info('\n📋 Test 3: Service Status Overview');
    const serviceStatus = orchestrator.getServiceStatus();
    logger.info('Service Status:', {
      totalActive: serviceStatus.active.length,
      mcpHandlers: serviceStatus.mcpHandlers.length,
      hasAIServices: serviceStatus.active.some(s => s.name?.includes('intelligence') || s.name?.includes('enhanced'))
    });
    
    // Test 4: Enhanced Prompt Methods (if available)
    logger.info('\n🎯 Test 4: Enhanced Prompt Methods');
    
    try {
      const hasEnhancedMethods = typeof orchestrator.getEnhancedPrompt === 'function' &&
                                typeof orchestrator.buildEnhancedPrompt === 'function' &&
                                typeof orchestrator.getAIOptimizationSuggestions === 'function';
      
      if (hasEnhancedMethods) {
        logger.info('✅ Enhanced prompt methods are available');
        
        // Test optimization suggestions
        const suggestions = await orchestrator.getAIOptimizationSuggestions('test-org-001', 'test-template');
        logger.info('Optimization suggestions test:', {
          hasSuggestions: suggestions.suggestions.length > 0,
          totalSuggestions: suggestions.suggestions.length
        });
        
      } else {
        logger.warn('⚠️ Enhanced prompt methods not available');
      }
      
    } catch (error) {
      logger.warn('Enhanced prompt methods test failed (expected without full infrastructure):', error.message);
    }
    
    // Test 5: Individual Service Access
    logger.info('\n🔍 Test 5: Individual AI Services Access');
    
    const serviceTests = [
      { name: 'contextIntelligenceService', service: orchestrator.contextIntelligenceService },
      { name: 'intelligentCacheService', service: orchestrator.intelligentCacheService },
      { name: 'promptContractValidator', service: orchestrator.promptContractValidator },
      { name: 'promptExecutionTracker', service: orchestrator.promptExecutionTracker },
      { name: 'enhancedPromptService', service: orchestrator.enhancedPromptService }
    ];
    
    let availableServices = 0;
    for (const { name, service } of serviceTests) {
      if (service) {
        logger.info(`✅ ${name} is available`);
        availableServices++;
      } else {
        logger.info(`ℹ️ ${name} is not initialized`);
      }
    }
    
    // Final Assessment
    logger.info('\n🎉 Orchestrator AI Services Integration Test Complete');
    
    const testResults = {
      orchestratorCreated: !!orchestrator,
      aiHealthCheckWorking: !!health,
      aiMetricsWorking: !!metrics,
      enhancedMethodsAvailable: typeof orchestrator.getEnhancedPrompt === 'function',
      availableAIServices: availableServices,
      totalAIServices: 5,
      integrationScore: (availableServices / 5) * 100,
      overallSuccess: availableServices >= 3 // At least 3 AI services should be available
    };
    
    logger.info('Orchestrator integration test results:', testResults);
    
    if (testResults.overallSuccess) {
      logger.info('🎊 SUCCESS: AI services are properly integrated into orchestrator!');
    } else {
      logger.warn('⚠️ PARTIAL: Some AI services may need attention in orchestrator');
    }
    
    return testResults;
    
  } catch (error) {
    logger.error('💥 Orchestrator integration test error:', error);
    return { error: error.message, overallSuccess: false };
  }
}

testOrchestratorIntegration().then(results => {
  process.exit(results.overallSuccess ? 0 : 1);
});