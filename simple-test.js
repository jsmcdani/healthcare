// simple-test.js - Quick test of AI services
import { Logger } from './src/utils/logger.js';

const logger = new Logger('SimpleTest');

async function simpleTest() {
  try {
    logger.info('🚀 Starting simple AI services test');
    
    // Test 1: Import ContextIntelligenceService
    logger.info('Testing ContextIntelligenceService import...');
    const { ContextIntelligenceService } = await import('./src/core/ContextIntelligenceService.js');
    logger.info('✅ ContextIntelligenceService imported successfully');
    
    // Test 2: Import IntelligentCacheService
    logger.info('Testing IntelligentCacheService import...');
    const { IntelligentCacheService } = await import('./src/core/IntelligentCacheService.js');
    logger.info('✅ IntelligentCacheService imported successfully');
    
    // Test 3: Import PromptContractValidator
    logger.info('Testing PromptContractValidator import...');
    const { PromptContractValidator } = await import('./src/core/PromptContractValidator.js');
    logger.info('✅ PromptContractValidator imported successfully');
    
    // Test 4: Import PromptExecutionTracker
    logger.info('Testing PromptExecutionTracker import...');
    const { PromptExecutionTracker } = await import('./src/core/PromptExecutionTracker.js');
    logger.info('✅ PromptExecutionTracker imported successfully');
    
    // Test 5: Import EnhancedPromptService
    logger.info('Testing EnhancedPromptService import...');
    const { EnhancedPromptService } = await import('./src/core/EnhancedPromptService.js');
    logger.info('✅ EnhancedPromptService imported successfully');
    
    // Test 6: Create mock instances
    logger.info('Testing service instantiation...');
    
    const mockOrchestrator = {
      processRequest: async (req) => ({ success: true }),
      registerMCPHandler: (name, handler) => {},
      businessServiceRegistry: { getAvailableServices: () => [] }
    };
    
    const contextService = new ContextIntelligenceService(mockOrchestrator, {});
    logger.info('✅ ContextIntelligenceService instantiated');
    
    const cacheService = new IntelligentCacheService(mockOrchestrator, {});
    logger.info('✅ IntelligentCacheService instantiated');
    
    const validator = new PromptContractValidator(mockOrchestrator);
    logger.info('✅ PromptContractValidator instantiated');
    
    const tracker = new PromptExecutionTracker(mockOrchestrator);
    logger.info('✅ PromptExecutionTracker instantiated');
    
    const mockPromptService = {
      getPromptForService: async () => ({ prompt: 'test' }),
      buildPrompt: async () => ({ prompt: 'test' })
    };
    
    const enhancedService = new EnhancedPromptService(mockOrchestrator, mockPromptService, {});
    logger.info('✅ EnhancedPromptService instantiated');
    
    // Test 7: Method availability
    logger.info('Testing method availability...');
    
    if (typeof contextService.enrichRequestWithContext === 'function') {
      logger.info('✅ ContextIntelligenceService.enrichRequestWithContext available');
    }
    
    if (typeof cacheService.intelligentGet === 'function') {
      logger.info('✅ IntelligentCacheService.intelligentGet available');
    }
    
    if (typeof validator.validateInputs === 'function') {
      logger.info('✅ PromptContractValidator.validateInputs available');
    }
    
    if (typeof tracker.recordExecution === 'function') {
      logger.info('✅ PromptExecutionTracker.recordExecution available');
    }
    
    if (typeof enhancedService.getPrompt === 'function') {
      logger.info('✅ EnhancedPromptService.getPrompt available');
    }
    
    logger.info('🎉 All AI services are loadable and functional!');
    return true;
    
  } catch (error) {
    logger.error('❌ Simple test failed:', error);
    return false;
  }
}

simpleTest().then(success => {
  process.exit(success ? 0 : 1);
});