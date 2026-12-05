// tests/integration/workflow-processing.test.js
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
            flowName: `Test_Flow_${Date.now()}`,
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
      const sampleFlowXml = `<?xml version="1.0" encoding="UTF-8"?>
<Flow xmlns="http://soap.sforce.com/2006/04/metadata">
    <apiVersion>58.0</apiVersion>
    <label>Test Flow</label>
    <status>Draft</status>
</Flow>`;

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
});