/**
 * Testing Tools for Claude Service Builder Agent
 *
 * Tools for testing and validating services
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';

const execAsync = promisify(exec);

export const testingTools = [
  {
    name: 'test_service',
    description: 'Test a service by running its test file and validating integration with orchestrator. Checks unit tests, orchestrator integration, and health status.',
    input_schema: {
      type: 'object',
      properties: {
        serviceName: {
          type: 'string',
          description: 'Name of the service to test'
        },
        runHealthCheck: {
          type: 'boolean',
          description: 'Whether to run health check via API (requires server to be running)',
          default: true
        }
      },
      required: ['serviceName']
    },
    handler: async (orchestrator, input) => {
      const { serviceName, runHealthCheck = true } = input;

      try {
        // Check if service exists
        const servicePath = path.join(process.cwd(), 'src/services', `${serviceName}.js`);
        try {
          await fs.access(servicePath);
        } catch {
          throw new Error(`Service not found: ${serviceName}`);
        }

        // Check if test file exists
        const testPath = path.join(process.cwd(), 'tests', `${serviceName}.test.js`);
        let testExists = false;
        let testResults = null;

        try {
          await fs.access(testPath);
          testExists = true;

          // Run tests
          try {
            const { stdout, stderr } = await execAsync(
              `npm test -- ${testPath}`,
              { timeout: 60000 }
            );

            testResults = {
              passed: !stderr.includes('FAIL') && stdout.includes('PASS'),
              output: stdout.substring(0, 1000)
            };
          } catch (error) {
            testResults = {
              passed: false,
              output: error.stdout || error.message,
              error: error.stderr || 'Test execution failed'
            };
          }
        } catch {
          testExists = false;
        }

        // Check orchestrator integration
        const orchestratorPath = path.join(process.cwd(), 'src/core/ServientOrchestrator.js');
        const orchestratorCode = await fs.readFile(orchestratorPath, 'utf-8');
        const propertyName = serviceName.charAt(0).toLowerCase() + serviceName.slice(1);

        const integration = {
          propertyDeclared: orchestratorCode.includes(`this.${propertyName}`),
          inServiceArray: orchestratorCode.includes(`'${propertyName}'`),
          hasInitCase: orchestratorCode.includes(`case '${propertyName}':`)
        };

        // Health check (if server is running)
        let healthCheck = null;
        if (runHealthCheck && orchestrator) {
          try {
            const stats = orchestrator[propertyName]?.getStats?.();
            healthCheck = {
              available: !!stats,
              stats
            };
          } catch (error) {
            healthCheck = {
              available: false,
              message: 'Service not initialized or server not running'
            };
          }
        }

        // Determine overall status
        const allChecks = {
          serviceExists: true,
          testsExist: testExists,
          testsPassed: testResults?.passed || false,
          propertyDeclared: integration.propertyDeclared,
          inServiceArray: integration.inServiceArray,
          hasInitCase: integration.hasInitCase,
          healthCheckPassed: healthCheck?.available || false
        };

        const allGood = Object.values(allChecks).every(v => v === true);

        // Build action items
        const actionItems = [];
        if (!testExists) actionItems.push('Create test file');
        if (testExists && !testResults?.passed) actionItems.push('Fix failing tests');
        if (!integration.propertyDeclared || !integration.inServiceArray || !integration.hasInitCase) {
          actionItems.push('Complete orchestrator integration');
        }
        if (runHealthCheck && !healthCheck?.available) {
          actionItems.push('Start platform: npm run dev');
        }

        return {
          success: true,
          serviceName,
          file: `src/services/${serviceName}.js`,
          checks: allChecks,
          tests: testExists ? {
            file: `tests/${serviceName}.test.js`,
            passed: testResults?.passed,
            output: testResults?.output
          } : null,
          integration,
          healthCheck,
          status: allGood ? 'ready' : 'needs-attention',
          actionItems
        };

      } catch (error) {
        throw new Error(`Failed to test service: ${error.message}`);
      }
    }
  },

  {
    name: 'validate_service_code',
    description: 'Validate service code quality, patterns, and best practices. Checks for defensive programming, error handling, and Haven Layer usage.',
    input_schema: {
      type: 'object',
      properties: {
        serviceName: {
          type: 'string',
          description: 'Name of the service to validate'
        }
      },
      required: ['serviceName']
    },
    handler: async (orchestrator, input) => {
      const { serviceName } = input;

      try {
        const servicePath = path.join(process.cwd(), 'src/services', `${serviceName}.js`);
        const code = await fs.readFile(servicePath, 'utf-8');

        // Validation checks
        const validations = {
          hasProcessMethod: /async process\(/.test(code),
          hasErrorHandling: /try\s*{[\s\S]*catch/.test(code),
          usesDefensiveProgramming: /\?\.|\/\/.*default/.test(code),
          hasLogging: /this\.logger\.(info|debug|error|warn)/.test(code),
          returnsStructuredResults: /return\s*{[\s\S]*success:/.test(code),
          hasDocumentation: /\/\*\*[\s\S]*\*\//.test(code),
          usesHavenLayer: /this\.orchestrator\.metadataGraph/.test(code),
          usesLLM: /this\.orchestrator\.processRequest/.test(code) || /llm\/invoke/.test(code)
        };

        // Code quality metrics
        const metrics = {
          lines: code.split('\n').length,
          methods: (code.match(/async \w+\(/g) || []).length,
          comments: (code.match(/\/\//g) || []).length,
          todos: (code.match(/TODO/g) || []).length
        };

        // Issues found
        const issues = [];
        if (!validations.hasProcessMethod) issues.push('Missing process() method');
        if (!validations.hasErrorHandling) issues.push('Missing try/catch error handling');
        if (!validations.usesDefensiveProgramming) issues.push('Should use optional chaining (?.) and defaults');
        if (!validations.hasLogging) issues.push('Missing logging statements');
        if (!validations.returnsStructuredResults) issues.push('Should return { success: true/false, ... }');

        // Recommendations
        const recommendations = [];
        if (!validations.hasDocumentation) {
          recommendations.push('Add JSDoc comments to methods');
        }
        if (validations.usesHavenLayer && !code.includes('generateVertexKey')) {
          recommendations.push('Use metadataGraph.generateVertexKey() for Haven Layer queries');
        }
        if (metrics.todos > 0) {
          recommendations.push(`Complete ${metrics.todos} TODO items`);
        }

        const score = (Object.values(validations).filter(v => v).length / Object.keys(validations).length) * 100;

        return {
          success: true,
          serviceName,
          score: Math.round(score),
          grade: score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'F',
          validations,
          metrics,
          issues,
          recommendations,
          status: issues.length === 0 ? 'excellent' : issues.length <= 2 ? 'good' : 'needs-improvement'
        };

      } catch (error) {
        if (error.code === 'ENOENT') {
          return {
            success: false,
            error: `Service ${serviceName} not found`
          };
        }
        throw new Error(`Failed to validate service: ${error.message}`);
      }
    }
  }
];
