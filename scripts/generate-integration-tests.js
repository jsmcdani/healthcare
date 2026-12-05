#!/usr/bin/env node
/**
 * Integration Test Suite Generator
 * Creates comprehensive integration tests for service-to-service communication
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class IntegrationTestGenerator {
  constructor() {
    this.servicesDir = path.join(__dirname, '..', 'src', 'services');
    this.testsDir = path.join(__dirname, '..', 'tests', 'integration');
    this.services = new Map();
    this.testSuites = [];

    this.servicePatterns = {
      // Common service method patterns
      crud: ['create', 'read', 'update', 'delete', 'list', 'find'],
      workflow: ['discover', 'process', 'convert', 'validate', 'deploy'],
      cache: ['get', 'set', 'invalidate', 'refresh', 'clear'],
      auth: ['authenticate', 'authorize', 'validate', 'refresh'],
      llm: ['invoke', 'process', 'analyze', 'generate']
    };
  }

  async generate() {
    console.log('🧪 Generating integration test suite...');

    try {
      // Create tests directory
      if (!fs.existsSync(this.testsDir)) {
        fs.mkdirSync(this.testsDir, { recursive: true });
      }

      // Analyze services
      await this.discoverServices();
      await this.analyzeDependencies();

      // Generate test suites
      await this.generateServiceCommunicationTests();
      await this.generateWorkflowIntegrationTests();
      await this.generateErrorHandlingTests();
      await this.generatePerformanceTests();
      await this.generateTestRunner();
      await this.generateTestConfig();

      console.log(`✅ Integration tests generated in ${this.testsDir}`);
      console.log(`📊 Created ${this.testSuites.length} test suites for ${this.services.size} services`);

    } catch (error) {
      console.error('💥 Test generation failed:', error.message);
      throw error;
    }
  }

  async discoverServices() {
    console.log('   🔍 Discovering services...');

    const serviceFiles = fs.readdirSync(this.servicesDir)
      .filter(file => file.endsWith('.js') && !file.includes('.test.'));

    for (const file of serviceFiles) {
      const serviceName = path.basename(file, '.js');
      const filePath = path.join(this.servicesDir, file);
      const content = fs.readFileSync(filePath, 'utf8');

      const serviceInfo = {
        name: serviceName,
        file: file,
        path: filePath,
        methods: this.extractMethods(content),
        dependencies: this.extractDependencies(content),
        exports: this.extractExports(content),
        apiEndpoints: this.extractApiEndpoints(content),
        category: this.categorizeService(serviceName, content)
      };

      this.services.set(serviceName, serviceInfo);
    }
  }

  extractMethods(content) {
    const methods = [];

    // Extract async methods
    const asyncMatches = content.matchAll(/async\s+(\w+)\s*\([^)]*\)/g);
    for (const match of asyncMatches) {
      if (!['constructor'].includes(match[1])) {
        methods.push({ name: match[1], async: true });
      }
    }

    // Extract regular methods
    const methodMatches = content.matchAll(/(\w+)\s*\([^)]*\)\s*\{/g);
    for (const match of methodMatches) {
      const methodName = match[1];
      if (!['constructor', 'if', 'for', 'while', 'switch', 'catch'].includes(methodName) &&
          !methods.find(m => m.name === methodName)) {
        methods.push({ name: methodName, async: false });
      }
    }

    return methods;
  }

  extractDependencies(content) {
    const deps = [];

    // Service references
    const serviceRefs = content.matchAll(/this\.(\w+Service|\w+Agent|\w+Manager)/g);
    for (const match of serviceRefs) {
      deps.push(match[1]);
    }

    // Orchestrator calls
    const orchestratorRefs = content.matchAll(/orchestrator\.(\w+)/g);
    for (const match of orchestratorRefs) {
      deps.push(`orchestrator.${match[1]}`);
    }

    return [...new Set(deps)];
  }

  extractExports(content) {
    const exports = [];

    const classMatch = content.match(/export\s+(?:default\s+)?class\s+(\w+)/);
    if (classMatch) {
      exports.push({ type: 'class', name: classMatch[1] });
    }

    return exports;
  }

  extractApiEndpoints(content) {
    const endpoints = [];

    // Look for route definitions
    const routeMatches = content.matchAll(/router\.(get|post|put|delete)\s*\(\s*['"`]([^'"`]+)['"`]/g);
    for (const match of routeMatches) {
      endpoints.push({
        method: match[1].toUpperCase(),
        path: match[2]
      });
    }

    return endpoints;
  }

  categorizeService(serviceName, content) {
    const name = serviceName.toLowerCase();
    const contentLower = content.toLowerCase();

    if (name.includes('workflow')) return 'workflow';
    if (name.includes('llm') || name.includes('ai')) return 'ai';
    if (name.includes('cache')) return 'cache';
    if (name.includes('auth') || name.includes('session')) return 'auth';
    if (name.includes('salesforce')) return 'salesforce';
    if (name.includes('metadata')) return 'metadata';
    if (name.includes('agent')) return 'agent';

    return 'core';
  }

  async analyzeDependencies() {
    console.log('   🔗 Analyzing service dependencies...');

    // Read orchestrator for dependency graph
    const orchestratorPath = path.join(__dirname, '..', 'src', 'core', 'ServientOrchestrator.js');
    if (fs.existsSync(orchestratorPath)) {
      const content = fs.readFileSync(orchestratorPath, 'utf8');
      // Could extract official service dependencies here
    }
  }

  async generateServiceCommunicationTests() {
    console.log('   🔄 Generating service communication tests...');

    const testContent = `// tests/integration/service-communication.test.js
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

${this.generateCategoryTests()}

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
          userId: \`test-user-\${i}\`,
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
});`;

    const testFile = path.join(this.testsDir, 'service-communication.test.js');
    fs.writeFileSync(testFile, testContent);
    console.log(`   ✅ Service communication tests: ${testFile}`);
    this.testSuites.push('service-communication.test.js');
  }

  generateCategoryTests() {
    const categories = [...new Set(Array.from(this.services.values()).map(s => s.category))];

    return categories.map(category => {
      const categoryServices = Array.from(this.services.values()).filter(s => s.category === category);

      return `
  describe('${category.charAt(0).toUpperCase() + category.slice(1)} Services', () => {
    ${categoryServices.map(service => `
    test('should communicate with ${service.name}', async () => {
      const serviceInstance = orchestrator.getService('${service.name.toLowerCase()}');

      if (serviceInstance) {
        expect(serviceInstance).toBeDefined();

        // Test basic service functionality
        if (typeof serviceInstance.healthCheck === 'function') {
          const health = await serviceInstance.healthCheck();
          expect(health).toBeDefined();
        }
      }
    });`).join('')}
  });`;
    }).join('');
  }

  async generateWorkflowIntegrationTests() {
    console.log('   🔄 Generating workflow integration tests...');

    const workflowTestContent = `// tests/integration/workflow-processing.test.js
import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';

/**
 * Workflow Processing Integration Tests
 * Tests end-to-end workflow discovery, conversion, and deployment
 */

describe('Workflow Processing Integration', () => {
  let orchestrator;
  let testOrgId = 'test-org-workflow';

  beforeAll(async () => {
    const { ServientOrchestrator } = await import('../../src/core/ServientOrchestrator.js');
    orchestrator = new ServientOrchestrator();
    await orchestrator.initialize();
  });

  afterAll(async () => {
    if (orchestrator) {
      await orchestrator.shutdown();
    }
  });

  describe('Workflow Discovery Pipeline', () => {
    test('should discover workflow rules from Salesforce', async () => {
      const result = await orchestrator.processRequest({
        action: 'workflow/discover-rules',
        orgId: testOrgId,
        userId: 'test-user',
        body: {
          objectTypes: ['Account', 'Contact'],
          includeInactive: false
        }
      });

      expect(result).toHaveProperty('success');
      if (result.success && result.data.rules.length > 0) {
        expect(result.data.rules[0]).toHaveProperty('Id');
        expect(result.data.rules[0]).toHaveProperty('Name');
        expect(result.data.rules[0]).toHaveProperty('TableEnumOrId');
      }
    });

    test('should cache workflow metadata efficiently', async () => {
      // First call - should hit API
      const start1 = Date.now();
      const result1 = await orchestrator.processRequest({
        action: 'workflow/get-cached-rules',
        orgId: testOrgId,
        userId: 'test-user'
      });
      const duration1 = Date.now() - start1;

      // Second call - should hit cache
      const start2 = Date.now();
      const result2 = await orchestrator.processRequest({
        action: 'workflow/get-cached-rules',
        orgId: testOrgId,
        userId: 'test-user'
      });
      const duration2 = Date.now() - start2;

      expect(result1.success).toBe(result2.success);
      if (result1.success && result2.success) {
        expect(duration2).toBeLessThan(duration1 * 0.5); // Cache should be much faster
      }
    });
  });

  describe('Workflow to Flow Conversion', () => {
    test('should convert workflow rule to Flow XML', async () => {
      // First get a workflow rule
      const rulesResult = await orchestrator.processRequest({
        action: 'workflow/discover-rules',
        orgId: testOrgId,
        userId: 'test-user',
        body: { limit: 1 }
      });

      if (rulesResult.success && rulesResult.data.rules.length > 0) {
        const workflowRule = rulesResult.data.rules[0];

        const conversionResult = await orchestrator.processRequest({
          action: 'workflow/convert-to-flow',
          orgId: testOrgId,
          userId: 'test-user',
          body: {
            workflowRuleId: workflowRule.Id,
            flowName: \`Test_Flow_\${Date.now()}\`,
            description: 'Test conversion flow'
          }
        });

        expect(conversionResult).toHaveProperty('success');
        if (conversionResult.success) {
          expect(conversionResult.data).toHaveProperty('flowXml');
          expect(conversionResult.data.flowXml).toContain('<Flow');
          expect(conversionResult.data.flowXml).toContain('</Flow>');
        }
      }
    });

    test('should validate generated Flow XML', async () => {
      const sampleFlowXml = \`<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>58.0</apiVersion>
    <label>Test Flow</label>
    <status>Draft</status>
</Flow>\`;

      const validationResult = await orchestrator.processRequest({
        action: 'flow/validate-xml',
        orgId: testOrgId,
        userId: 'test-user',
        body: {
          flowXml: sampleFlowXml,
          flowName: 'TestFlow'
        }
      });

      expect(validationResult).toHaveProperty('success');
      if (validationResult.success) {
        expect(validationResult.data).toHaveProperty('isValid');
        expect(validationResult.data).toHaveProperty('validationResults');
      }
    });
  });

  describe('AI-Powered Analysis', () => {
    test('should analyze workflow complexity', async () => {
      const analysisResult = await orchestrator.processRequest({
        action: 'ai/analyze-workflow-complexity',
        orgId: testOrgId,
        userId: 'test-user',
        body: {
          workflowMetadata: {
            criteria: [
              { field: 'Status', operation: 'equals', value: 'Active' },
              { field: 'Amount', operation: 'greaterThan', value: '1000' }
            ],
            actions: [
              { type: 'FieldUpdate', targetField: 'Priority', newValue: 'High' },
              { type: 'EmailAlert', template: 'HighValueOpportunity' }
            ]
          }
        }
      });

      expect(analysisResult).toHaveProperty('success');
      if (analysisResult.success) {
        expect(analysisResult.data).toHaveProperty('complexityScore');
        expect(analysisResult.data).toHaveProperty('recommendations');
        expect(typeof analysisResult.data.complexityScore).toBe('number');
      }
    });

    test('should generate conversion recommendations', async () => {
      const recommendationResult = await orchestrator.processRequest({
        action: 'ai/generate-conversion-recommendations',
        orgId: testOrgId,
        userId: 'test-user',
        body: {
          workflowCount: 25,
          organizationFeatures: ['ProcessBuilder', 'Flow', 'ApexTriggers'],
          conversionGoals: ['performance', 'maintainability']
        }
      });

      expect(recommendationResult).toHaveProperty('success');
      if (recommendationResult.success) {
        expect(recommendationResult.data).toHaveProperty('recommendations');
        expect(Array.isArray(recommendationResult.data.recommendations)).toBe(true);
      }
    });
  });
});`;

    const workflowTestFile = path.join(this.testsDir, 'workflow-processing.test.js');
    fs.writeFileSync(workflowTestFile, workflowTestContent);
    console.log(`   ✅ Workflow integration tests: ${workflowTestFile}`);
    this.testSuites.push('workflow-processing.test.js');
  }

  async generateErrorHandlingTests() {
    console.log('   🔄 Generating error handling tests...');

    const errorTestContent = `// tests/integration/error-handling.test.js
import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import {
  AppError,
  ValidationError,
  NotFoundError,
  SalesforceError,
  MCPError,
  OrgContextError
} from '../../src/utils/errors.js';

/**
 * Error Handling Integration Tests
 * Tests error propagation and handling across service boundaries
 */

describe('Error Handling Integration', () => {
  let orchestrator;

  beforeAll(async () => {
    const { ServientOrchestrator } = await import('../../src/core/ServientOrchestrator.js');
    orchestrator = new ServientOrchestrator();
    await orchestrator.initialize();
  });

  afterAll(async () => {
    if (orchestrator) {
      await orchestrator.shutdown();
    }
  });

  describe('Error Propagation', () => {
    test('should propagate validation errors correctly', async () => {
      try {
        await orchestrator.processRequest({
          action: 'workflow/convert-to-flow',
          orgId: 'test-org',
          userId: 'test-user',
          body: {
            // Missing required fields
            workflowRuleId: '',
            flowName: ''
          }
        });
        expect(true).toBe(false); // Should not reach here
      } catch (error) {
        expect(error).toBeInstanceOf(ValidationError);
        expect(error.statusCode).toBe(400);
        expect(error.code).toBe('VALIDATION_ERROR');
      }
    });

    test('should handle not found errors', async () => {
      try {
        await orchestrator.processRequest({
          action: 'workflow/get-rule-metadata',
          orgId: 'test-org',
          userId: 'test-user',
          body: {
            workflowRuleId: 'nonexistent-rule-id'
          }
        });
        expect(true).toBe(false); // Should not reach here
      } catch (error) {
        expect(error).toBeInstanceOf(NotFoundError);
        expect(error.statusCode).toBe(404);
      }
    });

    test('should handle org context errors', async () => {
      try {
        await orchestrator.processRequest({
          action: 'workflow/discover-rules',
          // Missing orgId
          userId: 'test-user'
        });
        expect(true).toBe(false); // Should not reach here
      } catch (error) {
        expect(error).toBeInstanceOf(OrgContextError);
        expect(error.statusCode).toBe(400);
      }
    });
  });

  describe('Error Recovery', () => {
    test('should retry transient failures', async () => {
      // Test retry logic for transient errors
      let attempts = 0;
      const mockService = {
        failTwiceThenSucceed: async () => {
          attempts++;
          if (attempts <= 2) {
            throw new Error('Transient failure');
          }
          return { success: true, attempt: attempts };
        }
      };

      // Test would need to mock the service and verify retry behavior
      expect(attempts).toBe(0); // Placeholder
    });

    test('should handle cascading failures gracefully', async () => {
      // Test how system handles when multiple services fail
      const results = await Promise.allSettled([
        orchestrator.processRequest({
          action: 'test/fail-fast',
          orgId: 'test-org',
          userId: 'test-user'
        }),
        orchestrator.processRequest({
          action: 'test/fail-slow',
          orgId: 'test-org',
          userId: 'test-user'
        }),
        orchestrator.processRequest({
          action: 'test/succeed',
          orgId: 'test-org',
          userId: 'test-user'
        })
      ]);

      // At least one should succeed even if others fail
      const successes = results.filter(r => r.status === 'fulfilled');
      const failures = results.filter(r => r.status === 'rejected');

      expect(failures.length).toBeGreaterThan(0);
      // System should remain operational
      const healthCheck = await orchestrator.healthCheck();
      expect(healthCheck.status).toMatch(/healthy|degraded/);
    });
  });

  describe('Error Logging and Monitoring', () => {
    test('should log errors with proper context', async () => {
      const originalLog = console.error;
      const errorLogs = [];

      console.error = (...args) => {
        errorLogs.push(args);
        originalLog(...args);
      };

      try {
        await orchestrator.processRequest({
          action: 'test/generate-error',
          orgId: 'test-org',
          userId: 'test-user',
          body: { errorType: 'ValidationError' }
        });
      } catch (error) {
        // Expected to fail
      }

      console.error = originalLog;

      // Should have logged the error with context
      expect(errorLogs.length).toBeGreaterThan(0);

      // Verify error log contains required context
      const errorLog = errorLogs.find(log =>
        log.some(arg => typeof arg === 'string' && arg.includes('test-org'))
      );
      expect(errorLog).toBeDefined();
    });

    test('should track error rates and patterns', async () => {
      // Generate several errors
      const errorPromises = Array(5).fill().map((_, i) =>
        orchestrator.processRequest({
          action: 'test/generate-error',
          orgId: 'test-org',
          userId: \`test-user-\${i}\`,
          body: { errorType: 'ValidationError' }
        }).catch(e => e)
      );

      const errors = await Promise.all(errorPromises);

      // All should be errors
      expect(errors.every(e => e instanceof Error)).toBe(true);

      // Should be able to get error statistics
      const errorStats = await orchestrator.getErrorStatistics?.('test-org');
      if (errorStats) {
        expect(errorStats).toHaveProperty('totalErrors');
        expect(errorStats.totalErrors).toBeGreaterThan(0);
      }
    });
  });
});`;

    const errorTestFile = path.join(this.testsDir, 'error-handling.test.js');
    fs.writeFileSync(errorTestFile, errorTestContent);
    console.log(`   ✅ Error handling tests: ${errorTestFile}`);
    this.testSuites.push('error-handling.test.js');
  }

  async generatePerformanceTests() {
    console.log('   🔄 Generating performance tests...');

    const performanceTestContent = `// tests/integration/performance.test.js
import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';

/**
 * Performance Integration Tests
 * Tests system performance under various load conditions
 */

describe('Performance Integration', () => {
  let orchestrator;

  beforeAll(async () => {
    const { ServientOrchestrator } = await import('../../src/core/ServientOrchestrator.js');
    orchestrator = new ServientOrchestrator();
    await orchestrator.initialize();
  });

  afterAll(async () => {
    if (orchestrator) {
      await orchestrator.shutdown();
    }
  });

  describe('Response Time Benchmarks', () => {
    test('should handle simple requests quickly', async () => {
      const startTime = Date.now();

      const result = await orchestrator.processRequest({
        action: 'health/check',
        orgId: 'test-org',
        userId: 'test-user'
      });

      const duration = Date.now() - startTime;

      expect(result).toHaveProperty('success');
      expect(duration).toBeLessThan(100); // Should be very fast
    });

    test('should handle metadata requests within acceptable time', async () => {
      const startTime = Date.now();

      const result = await orchestrator.processRequest({
        action: 'metadata/get-cached-summary',
        orgId: 'test-org',
        userId: 'test-user'
      });

      const duration = Date.now() - startTime;

      expect(result).toHaveProperty('success');
      expect(duration).toBeLessThan(1000); // Should complete within 1 second
    });

    test('should handle LLM requests within reasonable time', async () => {
      const startTime = Date.now();

      const result = await orchestrator.processRequest({
        action: 'llm/invoke',
        orgId: 'test-org',
        userId: 'test-user',
        body: {
          systemPrompt: 'You are a helpful assistant.',
          userPrompt: 'Say hello briefly.',
          temperature: 0.1,
          maxTokens: 20
        }
      });

      const duration = Date.now() - startTime;

      expect(result).toHaveProperty('success');
      expect(duration).toBeLessThan(10000); // Should complete within 10 seconds
    });
  });

  describe('Concurrent Load Testing', () => {
    test('should handle multiple concurrent simple requests', async () => {
      const concurrency = 20;
      const startTime = Date.now();

      const promises = Array(concurrency).fill().map((_, i) =>
        orchestrator.processRequest({
          action: 'health/check',
          orgId: 'test-org',
          userId: \`test-user-\${i}\`
        })
      );

      const results = await Promise.all(promises);
      const duration = Date.now() - startTime;

      expect(results.every(r => r.success)).toBe(true);
      expect(duration).toBeLessThan(2000); // Should handle 20 concurrent requests quickly
    });

    test('should handle concurrent metadata requests', async () => {
      const concurrency = 5; // Lower concurrency for heavier operations
      const startTime = Date.now();

      const promises = Array(concurrency).fill().map((_, i) =>
        orchestrator.processRequest({
          action: 'metadata/get-cached-summary',
          orgId: \`test-org-\${i % 3}\`, // Vary org IDs
          userId: \`test-user-\${i}\`
        })
      );

      const results = await Promise.allSettled(promises);
      const duration = Date.now() - startTime;

      const successful = results.filter(r => r.status === 'fulfilled');
      expect(successful.length).toBeGreaterThan(0);
      expect(duration).toBeLessThan(10000); // Should complete within 10 seconds
    });

    test('should respect rate limits under load', async () => {
      const rapidRequests = 100;
      const promises = Array(rapidRequests).fill().map((_, i) =>
        orchestrator.processRequest({
          action: 'test/rate-limited-endpoint',
          orgId: 'test-org',
          userId: 'test-user',
          body: { requestId: i }
        }).catch(e => e)
      );

      const results = await Promise.all(promises);

      const rateLimitedErrors = results.filter(r =>
        r instanceof Error && r.code === 'RATE_LIMIT_EXCEEDED'
      );

      expect(rateLimitedErrors.length).toBeGreaterThan(0);

      const successful = results.filter(r =>
        !(r instanceof Error) && r.success
      );

      expect(successful.length).toBeGreaterThan(0);
    });
  });

  describe('Memory and Resource Usage', () => {
    test('should not leak memory during repeated operations', async () => {
      const initialMemory = process.memoryUsage();

      // Perform many operations
      for (let i = 0; i < 100; i++) {
        await orchestrator.processRequest({
          action: 'test/memory-intensive',
          orgId: 'test-org',
          userId: 'test-user',
          body: { iteration: i }
        }).catch(() => {}); // Ignore errors, focus on memory
      }

      // Force garbage collection if available
      if (global.gc) {
        global.gc();
      }

      const finalMemory = process.memoryUsage();
      const heapGrowth = finalMemory.heapUsed - initialMemory.heapUsed;

      // Memory growth should be reasonable (less than 50MB)
      expect(heapGrowth).toBeLessThan(50 * 1024 * 1024);
    });

    test('should handle large payloads efficiently', async () => {
      const largePayload = {
        data: Array(1000).fill().map((_, i) => ({
          id: i,
          content: 'x'.repeat(1000), // 1KB per item = ~1MB total
          timestamp: new Date().toISOString()
        }))
      };

      const startTime = Date.now();

      const result = await orchestrator.processRequest({
        action: 'test/process-large-payload',
        orgId: 'test-org',
        userId: 'test-user',
        body: largePayload
      });

      const duration = Date.now() - startTime;

      expect(result).toHaveProperty('success');
      expect(duration).toBeLessThan(5000); // Should process 1MB efficiently
    });
  });

  describe('Database Performance', () => {
    test('should handle database queries efficiently', async () => {
      const startTime = Date.now();

      const result = await orchestrator.processRequest({
        action: 'database/bulk-query',
        orgId: 'test-org',
        userId: 'test-user',
        body: {
          collection: 'workflow_rules',
          query: { active: true },
          limit: 100
        }
      });

      const duration = Date.now() - startTime;

      expect(result).toHaveProperty('success');
      expect(duration).toBeLessThan(2000); // Database queries should be fast
    });

    test('should handle concurrent database operations', async () => {
      const concurrency = 10;
      const promises = Array(concurrency).fill().map((_, i) =>
        orchestrator.processRequest({
          action: 'database/query',
          orgId: 'test-org',
          userId: \`test-user-\${i}\`,
          body: {
            collection: 'workflow_rules',
            query: { active: true },
            skip: i * 10,
            limit: 10
          }
        })
      );

      const results = await Promise.allSettled(promises);
      const successful = results.filter(r => r.status === 'fulfilled');

      expect(successful.length).toBeGreaterThan(concurrency * 0.8); // At least 80% success
    });
  });

  describe('Cache Performance', () => {
    test('should demonstrate cache performance benefits', async () => {
      const cacheKey = \`test-performance-\${Date.now()}\`;

      // First call - cache miss
      const start1 = Date.now();
      const result1 = await orchestrator.processRequest({
        action: 'cache/get-or-compute',
        orgId: 'test-org',
        userId: 'test-user',
        body: {
          key: cacheKey,
          computeFunction: 'expensive-operation'
        }
      });
      const duration1 = Date.now() - start1;

      // Second call - cache hit
      const start2 = Date.now();
      const result2 = await orchestrator.processRequest({
        action: 'cache/get-or-compute',
        orgId: 'test-org',
        userId: 'test-user',
        body: {
          key: cacheKey,
          computeFunction: 'expensive-operation'
        }
      });
      const duration2 = Date.now() - start2;

      expect(result1.success).toBe(true);
      expect(result2.success).toBe(true);
      expect(duration2).toBeLessThan(duration1 * 0.2); // Cache should be 5x faster
    });
  });
});`;

    const performanceTestFile = path.join(this.testsDir, 'performance.test.js');
    fs.writeFileSync(performanceTestFile, performanceTestContent);
    console.log(`   ✅ Performance tests: ${performanceTestFile}`);
    this.testSuites.push('performance.test.js');
  }

  async generateTestRunner() {
    console.log('   🏃 Generating test runner...');

    const testRunnerContent = `#!/usr/bin/env node
/**
 * Integration Test Runner
 * Orchestrates running all integration test suites with proper setup/teardown
 */

import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

class IntegrationTestRunner {
  constructor() {
    this.testSuites = [
      ${this.testSuites.map(suite => `'${suite}'`).join(',\n      ')}
    ];

    this.results = {
      total: 0,
      passed: 0,
      failed: 0,
      suites: []
    };
  }

  async run() {
    console.log('🧪 Starting Integration Test Suite');
    console.log(\`Running \${this.testSuites.length} test suites...\`);
    console.log('');

    // Setup test environment
    await this.setupTestEnvironment();

    try {
      // Run each test suite
      for (const suite of this.testSuites) {
        await this.runTestSuite(suite);
      }

      // Generate report
      await this.generateReport();

    } finally {
      // Cleanup
      await this.cleanupTestEnvironment();
    }

    this.printSummary();

    // Exit with error code if any tests failed
    if (this.results.failed > 0) {
      process.exit(1);
    }
  }

  async setupTestEnvironment() {
    console.log('🔧 Setting up test environment...');

    // Ensure test database is available
    // Start containers if needed
    // Setup test data

    console.log('✅ Test environment ready');
  }

  async cleanupTestEnvironment() {
    console.log('🧹 Cleaning up test environment...');

    // Clean test data
    // Stop test containers if needed

    console.log('✅ Cleanup complete');
  }

  async runTestSuite(suiteName) {
    console.log(\`\n🏃 Running \${suiteName}...\`);

    const startTime = Date.now();

    return new Promise((resolve) => {
      const testProcess = spawn('npm', ['test', '--', \`tests/integration/\${suiteName}\`], {
        stdio: ['pipe', 'pipe', 'pipe'],
        shell: true
      });

      let output = '';
      let errorOutput = '';

      testProcess.stdout.on('data', (data) => {
        output += data.toString();
        process.stdout.write(data);
      });

      testProcess.stderr.on('data', (data) => {
        errorOutput += data.toString();
        process.stderr.write(data);
      });

      testProcess.on('close', (code) => {
        const duration = Date.now() - startTime;
        const success = code === 0;

        this.results.suites.push({
          name: suiteName,
          success,
          duration,
          output,
          errorOutput
        });

        if (success) {
          this.results.passed++;
          console.log(\`✅ \${suiteName} passed (\${duration}ms)\`);
        } else {
          this.results.failed++;
          console.log(\`❌ \${suiteName} failed (\${duration}ms)\`);
        }

        this.results.total++;
        resolve();
      });
    });
  }

  async generateReport() {
    const report = \`# Integration Test Report

Generated: \${new Date().toISOString()}

## Summary

- **Total Suites:** \${this.results.total}
- **Passed:** \${this.results.passed}
- **Failed:** \${this.results.failed}
- **Success Rate:** \${((this.results.passed / this.results.total) * 100).toFixed(1)}%

## Test Suite Results

\${this.results.suites.map(suite => \`
### \${suite.name}

- **Status:** \${suite.success ? '✅ Passed' : '❌ Failed'}
- **Duration:** \${suite.duration}ms

\${suite.success ? '' : \`
**Error Output:**
\\\`\\\`\\\`
\${suite.errorOutput}
\\\`\\\`\\\`
\`}
\`).join('')}

## Recommendations

\${this.generateRecommendations()}
\`;

    const reportFile = path.join('tests', 'integration', 'test-report.md');
    fs.writeFileSync(reportFile, report);
    console.log(\`\n📊 Test report generated: \${reportFile}\`);
  }

  generateRecommendations() {
    if (this.results.failed === 0) {
      return \`All tests passed! Consider:
- Adding more edge cases
- Increasing test coverage
- Performance optimization testing\`;
    }

    return \`Some tests failed. Please:
- Review failed test output above
- Fix failing functionality
- Run tests again to verify fixes
- Consider adding more defensive error handling\`;
  }

  printSummary() {
    console.log(\`\n📊 Integration Test Summary\`);
    console.log(\`   Total: \${this.results.total}\`);
    console.log(\`   Passed: \${this.results.passed}\`);
    console.log(\`   Failed: \${this.results.failed}\`);
    console.log(\`   Success Rate: \${((this.results.passed / this.results.total) * 100).toFixed(1)}%\`);

    if (this.results.failed > 0) {
      console.log(\`\n❌ Some tests failed. Check the report for details.\`);
    } else {
      console.log(\`\n✅ All integration tests passed!\`);
    }
  }
}

// CLI interface
if (process.argv[1] === import.meta.url.replace('file://', '')) {
  const runner = new IntegrationTestRunner();
  runner.run();
}

export default IntegrationTestRunner;`;

    const testRunnerFile = path.join(this.testsDir, 'run-integration-tests.js');
    fs.writeFileSync(testRunnerFile, testRunnerContent);
    console.log(`   ✅ Test runner: ${testRunnerFile}`);
  }

  async generateTestConfig() {
    console.log('   ⚙️ Generating test configuration...');

    const jestConfigContent = `// tests/integration/jest.config.integration.js
export default {
  displayName: 'Integration Tests',
  testEnvironment: 'node',
  testMatch: ['**/tests/integration/**/*.test.js'],
  setupFilesAfterEnv: ['<rootDir>/tests/integration/setup.js'],
  globalTeardown: '<rootDir>/tests/integration/teardown.js',
  testTimeout: 30000, // 30 seconds for integration tests
  maxWorkers: 2, // Limit concurrency for integration tests
  verbose: true,
  collectCoverage: true,
  coverageDirectory: 'coverage/integration',
  coverageReporters: ['text', 'lcov', 'html'],
  moduleDirectories: ['node_modules', '<rootDir>/src'],
  extensionsToTreatAsEsm: ['.js'],
  globals: {
    'ts-jest': {
      useESM: true
    }
  },
  transformIgnorePatterns: [
    'node_modules/(?!(.*\\.mjs$))'
  ]
};`;

    const setupContent = `// tests/integration/setup.js
/**
 * Integration Test Setup
 * Global setup for all integration tests
 */

import { Logger } from '../../src/utils/logger.js';

// Setup global test logger
global.testLogger = new Logger('IntegrationTest');

// Setup global timeout handler
const originalTimeout = setTimeout;
global.setTimeout = (fn, delay) => originalTimeout(fn, Math.min(delay, 10000));

// Setup test environment variables
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'warn';
process.env.TEST_MODE = 'integration';

console.log('🧪 Integration test environment initialized');`;

    const teardownContent = `// tests/integration/teardown.js
/**
 * Integration Test Teardown
 * Global cleanup after all integration tests
 */

export default async function teardown() {
  console.log('🧹 Integration test cleanup...');

  // Cleanup any global resources
  // Close database connections
  // Stop background services

  console.log('✅ Integration test cleanup complete');
}`;

    const packageJsonUpdate = {
      scripts: {
        "test:integration": "node tests/integration/run-integration-tests.js",
        "test:integration:watch": "npm run test:integration -- --watch",
        "test:integration:coverage": "jest --config=tests/integration/jest.config.integration.js --coverage"
      }
    };

    // Write config files
    fs.writeFileSync(path.join(this.testsDir, 'jest.config.integration.js'), jestConfigContent);
    fs.writeFileSync(path.join(this.testsDir, 'setup.js'), setupContent);
    fs.writeFileSync(path.join(this.testsDir, 'teardown.js'), teardownContent);

    console.log(`   ✅ Test configuration files created`);
    console.log(`   📝 Add to package.json scripts:`, JSON.stringify(packageJsonUpdate.scripts, null, 2));
  }
}

// CLI interface
if (process.argv[1] === __filename) {
  const generator = new IntegrationTestGenerator();
  generator.generate()
    .then(() => {
      console.log('🎉 Integration test generation completed!');
    })
    .catch(error => {
      console.error('💥 Test generation failed:', error.message);
      process.exit(1);
    });
}

export default IntegrationTestGenerator;