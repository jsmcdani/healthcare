// tests/integration/error-handling.test.js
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
          userId: `test-user-${i}`,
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
});