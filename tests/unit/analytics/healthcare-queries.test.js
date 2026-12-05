import { jest } from '@jest/globals';

/**
 * Tests for HealthcareQueries async parallelization.
 * Verifies that getPatientSummary() and getGraphStats() fire
 * all their independent queries concurrently via Promise.all.
 */

function createMockGraphService() {
  const callLog = [];
  return {
    client: {
      query: jest.fn(async (gremlin) => {
        callLog.push({ gremlin, timestamp: Date.now() });
        // Simulate async work
        await new Promise(r => setTimeout(r, 10));
        if (gremlin.includes('valueMap(true)') && !gremlin.includes('.out(')) {
          return [{ id: 'p1', name: 'Test Patient' }];
        }
        if (gremlin.includes('HAS_ENCOUNTER')) return [{ id: 'e1' }];
        if (gremlin.includes('HAS_DIAGNOSIS')) return [{ id: 'd1' }];
        if (gremlin.includes('PRESCRIBED')) return [{ id: 'm1' }];
        if (gremlin.includes('HAS_ALLERGY')) return [{ id: 'a1' }];
        if (gremlin.includes('g.V().groupCount()')) return [{ Patient: 10, Encounter: 50 }];
        if (gremlin.includes('g.E().groupCount()')) return [{ HAS_ENCOUNTER: 50 }];
        if (gremlin.includes('Encounter')) return [{ earliest: '2020-01-01', latest: '2024-12-31', total: 50 }];
        return [];
      })
    },
    _callLog: callLog
  };
}

let HealthcareQueries;

beforeAll(async () => {
  const mod = await import('../../../src/healthcare/analytics/HealthcareQueries.js');
  HealthcareQueries = mod.HealthcareQueries;
});

describe('HealthcareQueries - Parallel Execution', () => {

  describe('getPatientSummary()', () => {
    test('fires all 5 queries concurrently', async () => {
      const mockGraph = createMockGraphService();
      const queries = new HealthcareQueries(mockGraph);

      await queries.getPatientSummary('patient-123');

      // All 5 queries should have been called
      expect(mockGraph.client.query).toHaveBeenCalledTimes(5);
    });

    test('queries execute in parallel (timestamps cluster together)', async () => {
      const mockGraph = createMockGraphService();
      const queries = new HealthcareQueries(mockGraph);

      await queries.getPatientSummary('patient-123');

      // All calls should start within a tight window (< 5ms spread)
      // since they're fired via Promise.all, not sequentially
      const timestamps = mockGraph._callLog.map(c => c.timestamp);
      const spread = Math.max(...timestamps) - Math.min(...timestamps);
      expect(spread).toBeLessThan(5);
    });

    test('assembles results correctly', async () => {
      const mockGraph = createMockGraphService();
      const queries = new HealthcareQueries(mockGraph);

      const result = await queries.getPatientSummary('patient-123');

      expect(result.patient).toEqual({ id: 'p1', name: 'Test Patient' });
      expect(result.recentEncounters).toEqual([{ id: 'e1' }]);
      expect(result.activeConditions).toEqual([{ id: 'd1' }]);
      expect(result.activeMedications).toEqual([{ id: 'm1' }]);
      expect(result.allergies).toEqual([{ id: 'a1' }]);
    });

    test('propagates query errors', async () => {
      const mockGraph = createMockGraphService();
      mockGraph.client.query.mockRejectedValueOnce(new Error('Connection failed'));
      const queries = new HealthcareQueries(mockGraph);

      await expect(queries.getPatientSummary('patient-123')).rejects.toThrow('Connection failed');
    });

    test('passes correct patientId in all queries', async () => {
      const mockGraph = createMockGraphService();
      const queries = new HealthcareQueries(mockGraph);

      await queries.getPatientSummary('patient-xyz');

      const calls = mockGraph.client.query.mock.calls;
      for (const [gremlin] of calls) {
        expect(gremlin).toContain('patient-xyz');
      }
    });
  });

  describe('getGraphStats()', () => {
    test('fires all 3 queries concurrently', async () => {
      const mockGraph = createMockGraphService();
      const queries = new HealthcareQueries(mockGraph);

      await queries.getGraphStats();

      expect(mockGraph.client.query).toHaveBeenCalledTimes(3);
    });

    test('queries execute in parallel (timestamps cluster together)', async () => {
      const mockGraph = createMockGraphService();
      const queries = new HealthcareQueries(mockGraph);

      await queries.getGraphStats();

      const timestamps = mockGraph._callLog.map(c => c.timestamp);
      const spread = Math.max(...timestamps) - Math.min(...timestamps);
      expect(spread).toBeLessThan(5);
    });

    test('assembles and destructures results correctly', async () => {
      const mockGraph = createMockGraphService();
      const queries = new HealthcareQueries(mockGraph);

      const result = await queries.getGraphStats();

      expect(result.vertices).toEqual({ Patient: 10, Encounter: 50 });
      expect(result.edges).toEqual({ HAS_ENCOUNTER: 50 });
      expect(result.dateRange).toEqual({ earliest: '2020-01-01', latest: '2024-12-31', total: 50 });
    });

    test('propagates query errors', async () => {
      const mockGraph = createMockGraphService();
      mockGraph.client.query.mockRejectedValueOnce(new Error('Timeout'));
      const queries = new HealthcareQueries(mockGraph);

      await expect(queries.getGraphStats()).rejects.toThrow('Timeout');
    });
  });
});
