/**
 * Policy Engine Tools for Healthcare Admin Agent
 *
 * Manage healthcare-specific policy rules for HIPAA compliance
 */

export const policyEngineTools = [
  {
    name: 'list_policies',
    description: 'List all healthcare policies with their rules and status.',
    input_schema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: ['PHI_ACCESS', 'DATA_EXPORT', 'CLINICAL_HOURS', 'APPROVAL_REQUIRED', 'ALL'],
          description: 'Filter by policy category',
          default: 'ALL'
        },
        status: {
          type: 'string',
          enum: ['active', 'inactive', 'draft', 'all'],
          description: 'Filter by policy status',
          default: 'active'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        // Get policies from policy engine or config
        const policyEngine = orchestrator.policyEngine;

        // If no policy engine, return default policies
        const defaultPolicies = [
          {
            id: 'phi-access-control',
            name: 'PHI Access Control',
            category: 'PHI_ACCESS',
            status: 'active',
            description: 'Controls access to PHI based on user role and justification',
            rules: [
              { condition: 'dataSensitivity == "PHI"', action: 'requireJustification' },
              { condition: 'phiClassification == "DIRECT_IDENTIFIER"', action: 'requireMFA' }
            ]
          },
          {
            id: 'data-export-policy',
            name: 'Data Export Restrictions',
            category: 'DATA_EXPORT',
            status: 'active',
            description: 'Restricts bulk data exports containing PHI',
            rules: [
              { condition: 'exportType == "bulk" && containsPHI == true', action: 'requireApproval' },
              { condition: 'exportDestination == "external"', action: 'block' }
            ]
          },
          {
            id: 'clinical-hours-policy',
            name: 'Clinical Hours Restrictions',
            category: 'CLINICAL_HOURS',
            status: 'active',
            description: 'Time-based access restrictions for clinical data',
            rules: [
              { condition: 'hour < 6 || hour > 22', action: 'requireApproval', message: 'Off-hours access' }
            ]
          },
          {
            id: 'approval-workflow',
            name: 'Approval Workflow Policy',
            category: 'APPROVAL_REQUIRED',
            status: 'active',
            description: 'Defines when approval is required',
            rules: [
              { condition: 'operation == "DELETE" && resourceType == "Patient"', action: 'requireApproval' },
              { condition: 'bulkOperation == true && affectedRecords > 100', action: 'requireApproval' }
            ]
          }
        ];

        let policies = policyEngine?.getPolicies?.() || defaultPolicies;

        // Filter by category
        if (input.category && input.category !== 'ALL') {
          policies = policies.filter(p => p.category === input.category);
        }

        // Filter by status
        if (input.status && input.status !== 'all') {
          policies = policies.filter(p => p.status === input.status);
        }

        return {
          success: true,
          count: policies.length,
          policies: policies.map(p => ({
            id: p.id,
            name: p.name,
            category: p.category,
            status: p.status,
            description: p.description,
            ruleCount: p.rules?.length || 0
          }))
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'create_policy',
    description: 'Create a new healthcare policy rule. Requires confirmation.',
    input_schema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Policy name'
        },
        category: {
          type: 'string',
          enum: ['PHI_ACCESS', 'DATA_EXPORT', 'CLINICAL_HOURS', 'APPROVAL_REQUIRED', 'CUSTOM'],
          description: 'Policy category'
        },
        description: {
          type: 'string',
          description: 'Policy description'
        },
        rules: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              condition: { type: 'string', description: 'Condition expression' },
              action: { type: 'string', enum: ['allow', 'block', 'requireApproval', 'requireJustification', 'requireMFA', 'audit'] },
              message: { type: 'string', description: 'Message to display' }
            }
          },
          description: 'Policy rules'
        },
        status: {
          type: 'string',
          enum: ['draft', 'active'],
          default: 'draft'
        },
        confirm: {
          type: 'boolean',
          default: false
        }
      },
      required: ['name', 'category', 'rules', 'confirm']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Confirmation required',
          message: `This will create policy "${input.name}" in ${input.status} status. Set confirm: true to proceed.`,
          preview: {
            name: input.name,
            category: input.category,
            rules: input.rules
          }
        };
      }

      try {
        const db = orchestrator.arango?.db;

        const policy = {
          _key: `policy_${Date.now()}`,
          id: `policy_${Date.now()}`,
          name: input.name,
          category: input.category,
          description: input.description || '',
          rules: input.rules,
          status: input.status || 'draft',
          createdAt: new Date().toISOString(),
          createdBy: input._actor || 'system',
          version: 1
        };

        if (db) {
          const col = db.collection('healthcare_policies');
          const exists = await col.exists();
          if (!exists) {
            await db.createCollection('healthcare_policies');
          }
          await col.save(policy);
        }

        // Audit log
        if (orchestrator.adminAgent?.auditLogger) {
          await orchestrator.adminAgent.auditLogger.log({
            action: 'create_policy',
            actor: input._actor || 'system',
            resourceType: 'Policy',
            resourceId: policy.id,
            operation: 'CREATE',
            changes: policy,
            category: 'POLICY_MANAGEMENT'
          });
        }

        return {
          success: true,
          policy: {
            id: policy.id,
            name: policy.name,
            category: policy.category,
            status: policy.status,
            ruleCount: policy.rules.length
          },
          message: `Policy "${input.name}" created successfully`
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'evaluate_policy',
    description: 'Test a policy against a hypothetical scenario to see what action would be taken.',
    input_schema: {
      type: 'object',
      properties: {
        policyId: {
          type: 'string',
          description: 'Policy ID to evaluate (optional - evaluates all if not specified)'
        },
        scenario: {
          type: 'object',
          description: 'Scenario context to evaluate',
          properties: {
            operation: { type: 'string', description: 'Operation type (READ, WRITE, DELETE, EXPORT)' },
            resourceType: { type: 'string', description: 'Resource type (Patient, Field, etc.)' },
            dataSensitivity: { type: 'string', description: 'Data sensitivity level' },
            phiClassification: { type: 'string', description: 'PHI classification' },
            userRole: { type: 'string', description: 'User role' },
            hour: { type: 'number', description: 'Hour of day (0-23)' },
            bulkOperation: { type: 'boolean', description: 'Is this a bulk operation' },
            affectedRecords: { type: 'number', description: 'Number of records affected' }
          }
        }
      },
      required: ['scenario']
    },
    handler: async (orchestrator, input) => {
      try {
        const scenario = input.scenario;

        // Simple policy evaluation logic
        const evaluations = [];

        // PHI Access rules
        if (scenario.dataSensitivity === 'PHI') {
          evaluations.push({
            policy: 'phi-access-control',
            rule: 'PHI data access',
            action: 'requireJustification',
            triggered: true,
            reason: 'Accessing PHI-classified data requires justification'
          });
        }

        if (scenario.phiClassification === 'DIRECT_IDENTIFIER') {
          evaluations.push({
            policy: 'phi-access-control',
            rule: 'Direct identifier access',
            action: 'requireMFA',
            triggered: true,
            reason: 'Direct identifiers require MFA verification'
          });
        }

        // Clinical hours rules
        if (scenario.hour !== undefined && (scenario.hour < 6 || scenario.hour > 22)) {
          evaluations.push({
            policy: 'clinical-hours-policy',
            rule: 'Off-hours access',
            action: 'requireApproval',
            triggered: true,
            reason: `Access at hour ${scenario.hour} is outside clinical hours (6:00-22:00)`
          });
        }

        // Bulk operation rules
        if (scenario.bulkOperation && scenario.affectedRecords > 100) {
          evaluations.push({
            policy: 'approval-workflow',
            rule: 'Bulk operation threshold',
            action: 'requireApproval',
            triggered: true,
            reason: `Bulk operation affects ${scenario.affectedRecords} records (threshold: 100)`
          });
        }

        // Delete patient rules
        if (scenario.operation === 'DELETE' && scenario.resourceType === 'Patient') {
          evaluations.push({
            policy: 'approval-workflow',
            rule: 'Patient deletion',
            action: 'requireApproval',
            triggered: true,
            reason: 'Patient record deletion requires approval'
          });
        }

        // Determine final action
        const triggeredActions = evaluations.filter(e => e.triggered).map(e => e.action);
        let finalAction = 'allow';

        if (triggeredActions.includes('block')) {
          finalAction = 'block';
        } else if (triggeredActions.includes('requireApproval')) {
          finalAction = 'requireApproval';
        } else if (triggeredActions.includes('requireMFA')) {
          finalAction = 'requireMFA';
        } else if (triggeredActions.includes('requireJustification')) {
          finalAction = 'requireJustification';
        }

        return {
          success: true,
          scenario: scenario,
          finalAction: finalAction,
          evaluations: evaluations,
          summary: {
            policiesEvaluated: evaluations.length,
            triggeredRules: evaluations.filter(e => e.triggered).length,
            requiredActions: [...new Set(triggeredActions)]
          }
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'get_policy_violations',
    description: 'View recent policy violations and blocked operations.',
    input_schema: {
      type: 'object',
      properties: {
        policyCategory: {
          type: 'string',
          enum: ['PHI_ACCESS', 'DATA_EXPORT', 'CLINICAL_HOURS', 'APPROVAL_REQUIRED', 'ALL'],
          default: 'ALL'
        },
        severity: {
          type: 'string',
          enum: ['HIGH', 'MEDIUM', 'LOW', 'ALL'],
          default: 'ALL'
        },
        startDate: {
          type: 'string',
          description: 'Start date (ISO format)'
        },
        limit: {
          type: 'number',
          default: 50
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        const filters = ["entry.category == 'POLICY_VIOLATION'"];
        const bindVars = {};

        if (input.policyCategory && input.policyCategory !== 'ALL') {
          filters.push('entry.metadata.policyCategory == @policyCategory');
          bindVars.policyCategory = input.policyCategory;
        }

        if (input.severity && input.severity !== 'ALL') {
          filters.push('entry.metadata.severity == @severity');
          bindVars.severity = input.severity;
        }

        if (input.startDate) {
          filters.push('entry.timestamp >= @startDate');
          bindVars.startDate = input.startDate;
        }

        const query = `
          FOR entry IN admin_audit_log
            FILTER ${filters.join(' AND ')}
            SORT entry.timestamp DESC
            LIMIT ${input.limit || 50}
            RETURN {
              timestamp: entry.timestamp,
              actor: entry.actor,
              policyId: entry.metadata.policyId,
              policyName: entry.metadata.policyName,
              action: entry.metadata.action,
              severity: entry.metadata.severity,
              resource: entry.resourceId,
              reason: entry.metadata.reason
            }
        `;

        const cursor = await db.query(query, bindVars);
        const violations = await cursor.all();

        // Summary
        const summary = {
          total: violations.length,
          bySeverity: {},
          byPolicy: {}
        };

        for (const v of violations) {
          summary.bySeverity[v.severity] = (summary.bySeverity[v.severity] || 0) + 1;
          summary.byPolicy[v.policyName] = (summary.byPolicy[v.policyName] || 0) + 1;
        }

        return {
          success: true,
          violations,
          summary
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  }
];
