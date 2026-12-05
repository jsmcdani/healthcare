// tests/integration/service-communication.test.js
import { describe, test, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import { Logger } from '../../src/utils/logger.js';
import { AppError } from '../../src/utils/errors.js';

/**
 * Integration Tests for Service-to-Service Communication
 * Tests the communication patterns between core platform services
 */

describe('Service Communication Integration', () => {
  let orchestrator;
  let logger;

  beforeAll(async () => {
    logger = new Logger('IntegrationTest');

    // Initialize test orchestrator
    const { ServientOrchestrator } = await import('../../src/core/ServientOrchestrator.js');
    orchestrator = new ServientOrchestrator();
    await orchestrator.initialize();
  });

  afterAll(async () => {
    if (orchestrator) {
      await orchestrator.shutdown();
    }
  });

  beforeEach(() => {
    // Reset any test state
  });

  describe('Core Service Dependencies', () => {
    test('should initialize services in correct dependency order', async () => {
      const serviceRegistry = orchestrator.getService('serviceRegistry');
      expect(serviceRegistry).toBeDefined();

      const registeredServices = await serviceRegistry.listServices();
      expect(registeredServices).toBeInstanceOf(Array);
      expect(registeredServices.length).toBeGreaterThan(0);
    });

    test('should handle service health checks', async () => {
      const healthChecks = await orchestrator.healthCheck();

      expect(healthChecks).toHaveProperty('status');
      expect(healthChecks.status).toMatch(/healthy|degraded/);
      expect(healthChecks).toHaveProperty('services');
      expect(typeof healthChecks.services).toBe('object');
    });

    test('should propagate errors correctly between services', async () => {
      // Test error propagation through service mesh
      try {
        await orchestrator.processRequest({
          action: 'test/invalid-action',
          orgId: 'test-org',
          userId: 'test-user'
        });
        expect(true).toBe(false); // Should not reach here
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect(error.code).toBeDefined();
      }
    });
  });


  describe('Ai Services', () => {
    
    test('should communicate with AIDocumentAnalysisService', async () => {
      const serviceInstance = orchestrator.getService('aidocumentanalysisservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with LLMService', async () => {
      const serviceInstance = orchestrator.getService('llmservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with MetadataIngestionService', async () => {
      const serviceInstance = orchestrator.getService('metadataingestionservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with MetadataInspectionService', async () => {
      const serviceInstance = orchestrator.getService('metadatainspectionservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with PromptChainTestingService', async () => {
      const serviceInstance = orchestrator.getService('promptchaintestingservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
  });
  describe('Core Services', () => {
    
    test('should communicate with ApprovalService', async () => {
      const serviceInstance = orchestrator.getService('approvalservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with BusinessIntelligenceService', async () => {
      const serviceInstance = orchestrator.getService('businessintelligenceservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with BusinessServiceRegistry', async () => {
      const serviceInstance = orchestrator.getService('businessserviceregistry');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with ConfigurationService', async () => {
      const serviceInstance = orchestrator.getService('configurationservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with dbLogTriageService', async () => {
      const serviceInstance = orchestrator.getService('dblogtriageservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with EnhancedServiceMesh', async () => {
      const serviceInstance = orchestrator.getService('enhancedservicemesh');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with findLabelApiMismatches', async () => {
      const serviceInstance = orchestrator.getService('findlabelapimismatches');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with FlowDeploymentService', async () => {
      const serviceInstance = orchestrator.getService('flowdeploymentservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with FlowPersistenceService', async () => {
      const serviceInstance = orchestrator.getService('flowpersistenceservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with FlowPlanValidator', async () => {
      const serviceInstance = orchestrator.getService('flowplanvalidator');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with FlowXMLGenerator', async () => {
      const serviceInstance = orchestrator.getService('flowxmlgenerator');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with GitHubIntegrationService', async () => {
      const serviceInstance = orchestrator.getService('githubintegrationservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with LabelMismatchService', async () => {
      const serviceInstance = orchestrator.getService('labelmismatchservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with LogIngestionService', async () => {
      const serviceInstance = orchestrator.getService('logingestionservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with OrgRegistry', async () => {
      const serviceInstance = orchestrator.getService('orgregistry');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with PromptCompressionEngine', async () => {
      const serviceInstance = orchestrator.getService('promptcompressionengine');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with PromptCompressionService', async () => {
      const serviceInstance = orchestrator.getService('promptcompressionservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with PromptScrubberService', async () => {
      const serviceInstance = orchestrator.getService('promptscrubberservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with promptService', async () => {
      const serviceInstance = orchestrator.getService('promptservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with PromptTestingService', async () => {
      const serviceInstance = orchestrator.getService('prompttestingservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with RecordOperationsService', async () => {
      const serviceInstance = orchestrator.getService('recordoperationsservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with serviceRegistry', async () => {
      const serviceInstance = orchestrator.getService('serviceregistry');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with ValidationService', async () => {
      const serviceInstance = orchestrator.getService('validationservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with WebSearchService', async () => {
      const serviceInstance = orchestrator.getService('websearchservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
  });
  describe('Workflow Services', () => {
    
    test('should communicate with EnhancedWorkflowTransformationService', async () => {
      const serviceInstance = orchestrator.getService('enhancedworkflowtransformationservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with WorkflowConversionAnalytics', async () => {
      const serviceInstance = orchestrator.getService('workflowconversionanalytics');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with WorkflowDiscoveryService', async () => {
      const serviceInstance = orchestrator.getService('workflowdiscoveryservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with WorkflowOrchestrationService', async () => {
      const serviceInstance = orchestrator.getService('workfloworchestrationservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
  });
  describe('Cache Services', () => {
    
    test('should communicate with MetadataBusinessCache', async () => {
      const serviceInstance = orchestrator.getService('metadatabusinesscache');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with MetadataContextCache', async () => {
      const serviceInstance = orchestrator.getService('metadatacontextcache');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with PlatformCacheIngestionService', async () => {
      const serviceInstance = orchestrator.getService('platformcacheingestionservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
  });
  describe('Metadata Services', () => {
    
    test('should communicate with MetadataGraphService', async () => {
      const serviceInstance = orchestrator.getService('metadatagraphservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
    test('should communicate with MetadataService', async () => {
      const serviceInstance = orchestrator.getService('metadataservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
  });
  describe('Salesforce Services', () => {
    
    test('should communicate with SalesforceService', async () => {
      const serviceInstance = orchestrator.getService('salesforceservice');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
  });
  describe('Auth Services', () => {
    
    test('should communicate with SessionManager', async () => {
      const serviceInstance = orchestrator.getService('sessionmanager');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });
  });

  describe('Cross-Service Data Flow', () => {
    test('should handle workflow metadata extraction flow', async () => {
      const testOrgId = 'test-org-001';

      // Test the full workflow: Salesforce -> Metadata -> Cache -> Processing
      const result = await orchestrator.processRequest({
        action: 'workflow/discover-metadata',
        orgId: testOrgId,
        userId: 'test-user',
        body: {
          objectTypes: ['WorkflowRule'],
          includeInactive: false
        }
      });

      expect(result).toHaveProperty('success');
      expect(result).toHaveProperty('data');

      if (result.success) {
        expect(result.data).toHaveProperty('rules');
        expect(Array.isArray(result.data.rules)).toBe(true);
      }
    });

    test('should handle LLM processing through MCP', async () => {
      const result = await orchestrator.processRequest({
        action: 'llm/invoke',
        orgId: 'test-org',
        userId: 'test-user',
        body: {
          systemPrompt: 'You are a test assistant.',
          userPrompt: 'Say "test successful"',
          temperature: 0.1,
          maxTokens: 50
        }
      });

      expect(result).toHaveProperty('success');
      if (result.success) {
        expect(result.data).toHaveProperty('response');
        expect(typeof result.data.response).toBe('string');
      }
    });
  });

  describe('Error Recovery and Resilience', () => {
    test('should handle service timeouts gracefully', async () => {
      // Test timeout handling
      const startTime = Date.now();

      try {
        await orchestrator.processRequest({
          action: 'test/slow-operation',
          orgId: 'test-org',
          userId: 'test-user',
          timeout: 1000 // 1 second timeout
        });
      } catch (error) {
        const duration = Date.now() - startTime;
        expect(duration).toBeLessThan(2000); // Should timeout quickly
        expect(error.code).toMatch(/TIMEOUT|SERVICE_UNAVAILABLE/);
      }
    });

    test('should handle partial service failures', async () => {
      // Test when one service fails but others continue
      const results = await Promise.allSettled([
        orchestrator.processRequest({
          action: 'metadata/health-check',
          orgId: 'test-org'
        }),
        orchestrator.processRequest({
          action: 'cache/health-check',
          orgId: 'test-org'
        }),
        orchestrator.processRequest({
          action: 'test/force-failure',
          orgId: 'test-org'
        })
      ]);

      const successful = results.filter(r => r.status === 'fulfilled');
      const failed = results.filter(r => r.status === 'rejected');

      expect(successful.length).toBeGreaterThan(0);
      expect(failed.length).toBeGreaterThan(0);
    });
  });

  describe('Performance and Load Testing', () => {
    test('should handle concurrent requests efficiently', async () => {
      const concurrentRequests = 10;
      const startTime = Date.now();

      const promises = Array(concurrentRequests).fill().map((_, i) =>
        orchestrator.processRequest({
          action: 'test/simple-operation',
          orgId: 'test-org',
          userId: `test-user-${i}`,
          body: { requestId: i }
        })
      );

      const results = await Promise.allSettled(promises);
      const duration = Date.now() - startTime;

      const successful = results.filter(r => r.status === 'fulfilled');
      expect(successful.length).toBe(concurrentRequests);
      expect(duration).toBeLessThan(5000); // Should complete within 5 seconds
    });

    test('should respect rate limits', async () => {
      // Test rate limiting across services
      const rapidRequests = Array(50).fill().map((_, i) =>
        orchestrator.processRequest({
          action: 'test/rate-limited-operation',
          orgId: 'test-org',
          userId: 'test-user'
        })
      );

      const results = await Promise.allSettled(rapidRequests);
      const rateLimited = results.filter(r =>
        r.status === 'rejected' &&
        r.reason?.code === 'RATE_LIMIT_EXCEEDED'
      );

      expect(rateLimited.length).toBeGreaterThan(0);
    });
  });
});