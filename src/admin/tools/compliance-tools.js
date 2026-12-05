/**
 * Compliance Tools for Claude Admin Agent
 *
 * Wraps local compliance scripts (pre-commit check, service validator, etc.)
 * and provides structured results for the Admin UI/CLI.
 */

import { spawn } from 'child_process';
import path from 'path';

function runNodeScript(scriptRelativePath, args = []) {
  const scriptPath = path.resolve(process.cwd(), scriptRelativePath);
  return new Promise((resolve) => {
    const proc = spawn(process.execPath, [scriptPath, ...args], {
      cwd: process.cwd(),
      env: process.env,
      shell: false
    });

    let stdout = '';
    let stderr = '';

    proc.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    proc.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    proc.on('error', (error) => {
      resolve({ exitCode: -1, stdout, stderr: `${stderr}\n${error.message}`.trim() });
    });

    proc.on('close', (code) => {
      resolve({ exitCode: code ?? 0, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

function buildResult(label, execResult) {
  const passed = execResult.exitCode === 0;
  return {
    tool: label,
    status: passed ? 'passed' : 'failed',
    exitCode: execResult.exitCode,
    stdout: execResult.stdout,
    stderr: execResult.stderr,
    timestamp: new Date().toISOString()
  };
}

export const complianceTools = [
  {
    name: 'run_precommit_check',
    group: 'Compliance Suite',
    description: 'Run scripts/pre-commit-check.js (same as npm run check:compliance)',
    input_schema: {
      type: 'object',
      properties: {}
    },
    handler: async () => {
      const execResult = await runNodeScript('scripts/pre-commit-check.js');
      return buildResult('precommit', execResult);
    }
  },
  {
    name: 'run_service_validation',
    group: 'Compliance Suite',
    description: 'Run scripts/validate-services.js (service exports, AppError usage, conventions)',
    input_schema: {
      type: 'object',
      properties: {}
    },
    handler: async () => {
      const execResult = await runNodeScript('scripts/validate-services.js');
      return buildResult('service-validation', execResult);
    }
  },
  {
    name: 'run_compliance_suite',
    group: 'Compliance Suite',
    description: 'Run the full suite (pre-commit check + service validation)',
    input_schema: {
      type: 'object',
      properties: {
        includeServiceValidation: {
          type: 'boolean',
          default: true,
          description: 'Include scripts/validate-services.js in the run.'
        }
      }
    },
    handler: async (_orchestrator, input = {}) => {
      const results = [];
      const precommitResult = await runNodeScript('scripts/pre-commit-check.js');
      results.push(buildResult('precommit', precommitResult));

      if (input.includeServiceValidation !== false) {
        const serviceResult = await runNodeScript('scripts/validate-services.js');
        results.push(buildResult('service-validation', serviceResult));
      }

      const failed = results.some((r) => r.status !== 'passed');

      return {
        group: 'Compliance Suite',
        success: !failed,
        status: failed ? 'failed' : 'passed',
        results,
        timestamp: new Date().toISOString()
      };
    }
  }
];
