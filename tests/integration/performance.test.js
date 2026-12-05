// tests/integration/performance.test.js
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
          userId: `test-user-${i}`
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
          orgId: `test-org-${i % 3}`, // Vary org IDs
          userId: `test-user-${i}`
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
          userId: `test-user-${i}`,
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
      const cacheKey = `test-performance-${Date.now()}`;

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
});