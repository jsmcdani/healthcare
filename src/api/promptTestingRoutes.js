/**
 * Prompt Testing API Routes
 * 
 * REST API endpoints for managing prompt refinement scenarios
 */

import express from 'express';
import { asyncHandler } from './middleware/error-handler.js';
import { AppError } from '../utils/errors.js';

const router = express.Router();

/**
 * @route POST /api/prompt-testing/scenarios
 * @desc Create a new test scenario
 */
router.post('/scenarios', asyncHandler(async (req, res) => {
  const { promptTestingService } = req.services;
  
  if (!promptTestingService) {
    throw new AppError('Prompt testing service not available', 503);
  }

  const {
    name,
    description,
    category = 'demo',
    priority = 'medium',
    workflowJson,
    expectedElements = [],
    validationRules = [],
    tags = []
  } = req.body;

  if (!name || !workflowJson) {
    throw new AppError('Name and workflowJson are required', 400);
  }

  const scenario = await promptTestingService.createScenario({
    name,
    description,
    category,
    priority,
    workflowJson,
    sourceContext: 'api-creation',
    expectedElements,
    validationRules,
    tags
  });

  res.status(201).json({
    success: true,
    data: scenario
  });
}));

/**
 * @route POST /api/prompt-testing/scenarios/from-demo
 * @desc Create scenario from demo JSON (simplified)
 */
router.post('/scenarios/from-demo', asyncHandler(async (req, res) => {
  const { promptTestingService } = req.services;
  
  const { name, workflowJson, expectedElements, validationRules } = req.body;
  
  if (!name || !workflowJson) {
    throw new AppError('Name and workflowJson are required', 400);
  }

  const scenario = await promptTestingService.createFromDemoJson(
    name,
    workflowJson,
    expectedElements,
    validationRules
  );

  res.status(201).json({
    success: true,
    data: scenario,
    message: `Demo scenario "${name}" created successfully`
  });
}));

/**
 * @route GET /api/prompt-testing/scenarios
 * @desc Get all scenarios (with optional filtering)
 */
router.get('/scenarios', asyncHandler(async (req, res) => {
  const { promptTestingService } = req.services;
  const { category, status, priority } = req.query;
  
  let scenarios;
  
  if (category) {
    scenarios = await promptTestingService.getScenariosByCategory(category);
  } else {
    scenarios = await promptTestingService.getAllScenarios();
  }
  
  // Apply additional filters
  if (status) {
    scenarios = scenarios.filter(s => s.status === status);
  }
  if (priority) {
    scenarios = scenarios.filter(s => s.priority === priority);
  }

  res.json({
    success: true,
    data: scenarios,
    count: scenarios.length
  });
}));

/**
 * @route GET /api/prompt-testing/scenarios/:scenarioId
 * @desc Get specific scenario by ID
 */
router.get('/scenarios/:scenarioId', asyncHandler(async (req, res) => {
  const { promptTestingService } = req.services;
  const { scenarioId } = req.params;
  
  const scenario = await promptTestingService.scenarios.findByScenarioId(scenarioId);
  
  if (!scenario) {
    throw new AppError(`Scenario ${scenarioId} not found`, 404);
  }

  res.json({
    success: true,
    data: scenario
  });
}));

/**
 * @route POST /api/prompt-testing/scenarios/:scenarioId/test
 * @desc Test a specific scenario
 */
router.post('/scenarios/:scenarioId/test', asyncHandler(async (req, res) => {
  const { promptTestingService } = req.services;
  const { scenarioId } = req.params;
  const { attemptDeployment = false } = req.body;
  
  const result = await promptTestingService.testScenario(scenarioId, {
    attemptDeployment
  });

  res.json({
    success: true,
    data: {
      scenarioId,
      testResult: result,
      message: result.success ? 'Test passed!' : 'Test failed - see issues for details'
    }
  });
}));

/**
 * @route POST /api/prompt-testing/scenarios/:scenarioId/expected-xml
 * @desc Update expected XML for a scenario
 */
router.post('/scenarios/:scenarioId/expected-xml', asyncHandler(async (req, res) => {
  const { promptTestingService } = req.services;
  const { scenarioId } = req.params;
  const { expectedXml } = req.body;
  
  if (!expectedXml) {
    throw new AppError('expectedXml is required', 400);
  }

  await promptTestingService.updateExpectedXml(scenarioId, expectedXml);

  res.json({
    success: true,
    message: `Expected XML updated for scenario ${scenarioId}`
  });
}));

/**
 * @route POST /api/prompt-testing/scenarios/:scenarioId/prompt-adjustment
 * @desc Record a prompt adjustment made for this scenario
 */
router.post('/scenarios/:scenarioId/prompt-adjustment', asyncHandler(async (req, res) => {
  const { promptTestingService } = req.services;
  const { scenarioId } = req.params;
  const { change, reason, result } = req.body;
  
  if (!change || !reason) {
    throw new AppError('change and reason are required', 400);
  }

  await promptTestingService.recordPromptAdjustment(scenarioId, {
    change,
    reason,
    result: result || 'pending'
  });

  res.json({
    success: true,
    message: `Prompt adjustment recorded for scenario ${scenarioId}`
  });
}));

/**
 * @route POST /api/prompt-testing/run-all-tests
 * @desc Run tests on all active scenarios
 */
router.post('/run-all-tests', asyncHandler(async (req, res) => {
  const { promptTestingService } = req.services;
  const { attemptDeployment = false } = req.body;
  
  const results = await promptTestingService.runAllTests({
    attemptDeployment
  });

  res.json({
    success: true,
    data: results,
    message: `Tested ${results.totalTests} scenarios - ${results.passed} passed, ${results.failed} failed`
  });
}));

/**
 * @route GET /api/prompt-testing/stats
 * @desc Get success statistics and overview
 */
router.get('/stats', asyncHandler(async (req, res) => {
  const { promptTestingService } = req.services;
  
  const stats = await promptTestingService.getSuccessStats();
  const failingScenarios = await promptTestingService.getFailingScenarios(5);
  const needingTest = await promptTestingService.getScenariosNeedingTest();

  res.json({
    success: true,
    data: {
      stats,
      failingScenarios: failingScenarios.map(s => ({
        scenarioId: s.scenarioId,
        name: s.name,
        category: s.category,
        lastTestedAt: s.lastTestedAt
      })),
      scenariosNeedingTest: needingTest.length,
      summary: {
        overallHealth: stats.overallSuccessRate > 80 ? 'Good' : 
                     stats.overallSuccessRate > 60 ? 'Fair' : 'Poor',
        recommendedAction: stats.overallSuccessRate < 80 ? 
                          'Focus on prompt refinement' : 
                          'Continue monitoring'
      }
    }
  });
}));

/**
 * @route GET /api/prompt-testing/scenarios/:scenarioId/latest-xml
 * @desc Get the latest generated XML for a scenario
 */
router.get('/scenarios/:scenarioId/latest-xml', asyncHandler(async (req, res) => {
  const { promptTestingService } = req.services;
  const { scenarioId } = req.params;
  
  const scenario = await promptTestingService.scenarios.findByScenarioId(scenarioId);
  
  if (!scenario) {
    throw new AppError(`Scenario ${scenarioId} not found`, 404);
  }

  const latestResult = scenario.testResults && scenario.testResults.length > 0 
    ? scenario.testResults[scenario.testResults.length - 1]
    : null;

  if (!latestResult || !latestResult.generatedXml) {
    throw new AppError(`No generated XML found for scenario ${scenarioId}. Run a test first.`, 404);
  }

  res.json({
    success: true,
    data: {
      scenarioId,
      scenarioName: scenario.name,
      generatedXml: latestResult.generatedXml,
      testTimestamp: latestResult.timestamp,
      testSuccess: latestResult.success,
      issues: latestResult.issues || []
    }
  });
}));

/**
 * @route GET /api/prompt-testing/scenarios/:scenarioId/xml-history
 * @desc Get XML generation history for a scenario
 */
router.get('/scenarios/:scenarioId/xml-history', asyncHandler(async (req, res) => {
  const { promptTestingService } = req.services;
  const { scenarioId } = req.params;
  const { limit = 10 } = req.query;
  
  const scenario = await promptTestingService.scenarios.findByScenarioId(scenarioId);
  
  if (!scenario) {
    throw new AppError(`Scenario ${scenarioId} not found`, 404);
  }

  const history = (scenario.testResults || [])
    .slice(-parseInt(limit))
    .map(result => ({
      timestamp: result.timestamp,
      success: result.success,
      executionTime: result.executionTime,
      issueCount: result.issues ? result.issues.length : 0,
      hasXml: !!result.generatedXml,
      xmlLength: result.generatedXml ? result.generatedXml.length : 0
    }));

  res.json({
    success: true,
    data: {
      scenarioId,
      scenarioName: scenario.name,
      totalTests: scenario.testResults ? scenario.testResults.length : 0,
      history
    }
  });
}));

export { router as promptTestingRoutes };