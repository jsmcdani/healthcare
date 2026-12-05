/**
 * Intent Mode Tools for Healthcare Admin Agent
 *
 * Manage healthcare-specific intent modes that control AI reasoning behavior
 */

export const intentModeTools = [
  {
    name: 'list_intent_modes',
    description: 'List all available intent modes and their configurations.',
    input_schema: {
      type: 'object',
      properties: {
        includeRules: {
          type: 'boolean',
          description: 'Include mode-specific rules in response',
          default: false
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        // Healthcare intent modes
        const modes = [
          {
            id: 'CLINICAL_DECISION_SUPPORT',
            name: 'Clinical Decision Support',
            description: 'Balanced mode for clinical recommendations and decision support',
            isDefault: true,
            guardrails: {
              requireEvidence: true,
              citeSources: true,
              flagUncertainty: true
            },
            allowedOperations: ['read', 'analyze', 'recommend'],
            restrictions: ['No direct patient care instructions', 'Always recommend physician review'],
            rules: [
              { condition: 'recommendation.severity == "critical"', action: 'requirePhysicianReview' },
              { condition: 'confidence < 0.7', action: 'flagAsUncertain' }
            ]
          },
          {
            id: 'PHI_PROTECTION',
            name: 'PHI Protection Mode',
            description: 'Maximum data protection - blocks any operation that might expose PHI',
            isDefault: false,
            guardrails: {
              maskAllPhi: true,
              blockExports: true,
              auditAllAccess: true
            },
            allowedOperations: ['read_masked', 'analyze_aggregated'],
            restrictions: ['No individual patient data', 'Aggregates only', 'No exports'],
            rules: [
              { condition: 'data.containsPhi == true', action: 'mask' },
              { condition: 'operation == "export"', action: 'block' },
              { condition: 'query.returnsIndividualRecords == true', action: 'block' }
            ]
          },
          {
            id: 'COMPLIANCE_AUDIT',
            name: 'Compliance Audit Mode',
            description: 'Focused on HIPAA compliance verification and reporting',
            isDefault: false,
            guardrails: {
              generateAuditTrail: true,
              enforceMinimumNecessary: true,
              documentAccess: true
            },
            allowedOperations: ['audit', 'report', 'verify'],
            restrictions: ['Read-only', 'No modifications'],
            rules: [
              { condition: 'access.hasJustification == false', action: 'requireJustification' },
              { condition: 'access.exceedsMinimumNecessary == true', action: 'block' }
            ]
          },
          {
            id: 'EMERGENCY_TRIAGE',
            name: 'Emergency Triage Mode',
            description: 'Relaxed guardrails for emergency situations - break-glass access',
            isDefault: false,
            guardrails: {
              allowBreakGlass: true,
              requireEmergencyJustification: true,
              immediateAudit: true,
              notifySupervisor: true
            },
            allowedOperations: ['read', 'write', 'analyze', 'recommend'],
            restrictions: ['Requires emergency justification', 'Supervisor notified', 'Time-limited'],
            rules: [
              { condition: 'emergency == true', action: 'grantBreakGlassAccess' },
              { condition: 'breakGlass.duration > 3600', action: 'requireReauthorization' }
            ]
          },
          {
            id: 'RESEARCH_ANALYTICS',
            name: 'Research Analytics Mode',
            description: 'De-identified data only for research and population analytics',
            isDefault: false,
            guardrails: {
              requireDeidentification: true,
              enforceMinimumCellSize: true,
              blockDirectIdentifiers: true
            },
            allowedOperations: ['analyze_deidentified', 'aggregate', 'export_deidentified'],
            restrictions: ['De-identified data only', 'Minimum cell size 11', 'No direct identifiers'],
            rules: [
              { condition: 'data.isDeidentified == false', action: 'deidentify' },
              { condition: 'aggregate.cellSize < 11', action: 'suppress' }
            ]
          }
        ];

        return {
          success: true,
          modeCount: modes.length,
          modes: modes.map(m => ({
            id: m.id,
            name: m.name,
            description: m.description,
            isDefault: m.isDefault,
            allowedOperations: m.allowedOperations,
            restrictions: m.restrictions,
            ...(input.includeRules ? { guardrails: m.guardrails, rules: m.rules } : {})
          }))
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'get_current_mode',
    description: 'Get the currently active intent mode and its settings.',
    input_schema: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Session ID to check mode for (optional - returns global default if not specified)'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const redis = orchestrator.redisClient;

        let currentMode = 'CLINICAL_DECISION_SUPPORT'; // Default
        let modeContext = {};

        if (input.sessionId && redis) {
          const sessionMode = await redis.get(`healthcare:session:${input.sessionId}:mode`);
          if (sessionMode) {
            const parsed = JSON.parse(sessionMode);
            currentMode = parsed.modeId;
            modeContext = parsed.context || {};
          }
        } else if (redis) {
          const globalMode = await redis.get('healthcare:global:intentMode');
          if (globalMode) {
            currentMode = globalMode;
          }
        }

        // Get mode details
        const modeDetails = {
          CLINICAL_DECISION_SUPPORT: {
            name: 'Clinical Decision Support',
            guardrails: ['requireEvidence', 'citeSources', 'flagUncertainty']
          },
          PHI_PROTECTION: {
            name: 'PHI Protection Mode',
            guardrails: ['maskAllPhi', 'blockExports', 'auditAllAccess']
          },
          COMPLIANCE_AUDIT: {
            name: 'Compliance Audit Mode',
            guardrails: ['generateAuditTrail', 'enforceMinimumNecessary']
          },
          EMERGENCY_TRIAGE: {
            name: 'Emergency Triage Mode',
            guardrails: ['allowBreakGlass', 'immediateAudit', 'notifySupervisor']
          },
          RESEARCH_ANALYTICS: {
            name: 'Research Analytics Mode',
            guardrails: ['requireDeidentification', 'enforceMinimumCellSize']
          }
        };

        return {
          success: true,
          currentMode: currentMode,
          modeName: modeDetails[currentMode]?.name || currentMode,
          activeGuardrails: modeDetails[currentMode]?.guardrails || [],
          sessionId: input.sessionId || 'global',
          context: modeContext
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'switch_intent_mode',
    description: 'Switch to a different intent mode. Some modes require justification or elevated permissions.',
    input_schema: {
      type: 'object',
      properties: {
        modeId: {
          type: 'string',
          enum: ['CLINICAL_DECISION_SUPPORT', 'PHI_PROTECTION', 'COMPLIANCE_AUDIT', 'EMERGENCY_TRIAGE', 'RESEARCH_ANALYTICS'],
          description: 'Intent mode to switch to'
        },
        sessionId: {
          type: 'string',
          description: 'Session ID to set mode for (optional - sets global if not specified)'
        },
        justification: {
          type: 'string',
          description: 'Justification for mode change (required for some modes)'
        },
        duration: {
          type: 'number',
          description: 'Duration in seconds (for time-limited modes like EMERGENCY_TRIAGE)'
        },
        confirm: {
          type: 'boolean',
          default: false
        }
      },
      required: ['modeId']
    },
    handler: async (orchestrator, input) => {
      // Modes that require special handling
      const sensitiveeModes = ['EMERGENCY_TRIAGE', 'RESEARCH_ANALYTICS'];

      if (sensitiveeModes.includes(input.modeId)) {
        if (!input.justification) {
          return {
            success: false,
            error: 'Justification required',
            message: `Switching to ${input.modeId} requires a justification. Provide justification parameter.`
          };
        }
        if (!input.confirm) {
          return {
            success: false,
            error: 'Confirmation required',
            message: `Switching to ${input.modeId} requires confirmation. Set confirm: true to proceed.`,
            requirements: {
              mode: input.modeId,
              hasJustification: !!input.justification,
              duration: input.duration
            }
          };
        }
      }

      try {
        const redis = orchestrator.redisClient;

        const modeData = {
          modeId: input.modeId,
          switchedAt: new Date().toISOString(),
          switchedBy: input._actor || 'system',
          justification: input.justification,
          context: {}
        };

        // Set expiration for time-limited modes
        let ttl = null;
        if (input.modeId === 'EMERGENCY_TRIAGE') {
          ttl = input.duration || 3600; // Default 1 hour for emergency
          modeData.expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
        }

        if (redis) {
          const key = input.sessionId
            ? `healthcare:session:${input.sessionId}:mode`
            : 'healthcare:global:intentMode';

          if (input.sessionId) {
            await redis.set(key, JSON.stringify(modeData), ttl ? { EX: ttl } : undefined);
          } else {
            await redis.set(key, input.modeId);
          }
        }

        // Audit log
        if (orchestrator.adminAgent?.auditLogger) {
          await orchestrator.adminAgent.auditLogger.log({
            action: 'switch_intent_mode',
            actor: input._actor || 'system',
            resourceType: 'IntentMode',
            resourceId: input.modeId,
            operation: 'UPDATE',
            changes: modeData,
            category: 'MODE_CHANGE',
            metadata: {
              previousMode: 'unknown', // Would need to fetch this
              justification: input.justification,
              sessionId: input.sessionId
            }
          });
        }

        return {
          success: true,
          newMode: input.modeId,
          sessionId: input.sessionId || 'global',
          expiresAt: modeData.expiresAt,
          message: `Intent mode switched to ${input.modeId}`
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'configure_mode_rules',
    description: 'Update rules for a specific intent mode. Requires confirmation.',
    input_schema: {
      type: 'object',
      properties: {
        modeId: {
          type: 'string',
          enum: ['CLINICAL_DECISION_SUPPORT', 'PHI_PROTECTION', 'COMPLIANCE_AUDIT', 'EMERGENCY_TRIAGE', 'RESEARCH_ANALYTICS'],
          description: 'Intent mode to configure'
        },
        guardrails: {
          type: 'object',
          description: 'Guardrail settings to update'
        },
        rules: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              condition: { type: 'string' },
              action: { type: 'string' }
            }
          },
          description: 'Rules to add or update'
        },
        restrictions: {
          type: 'array',
          items: { type: 'string' },
          description: 'Restriction descriptions'
        },
        confirm: {
          type: 'boolean',
          default: false
        }
      },
      required: ['modeId', 'confirm']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Confirmation required',
          message: `Modifying intent mode rules for ${input.modeId} requires confirmation. Set confirm: true to proceed.`,
          preview: {
            modeId: input.modeId,
            guardrailsToUpdate: Object.keys(input.guardrails || {}),
            rulesToAdd: input.rules?.length || 0,
            restrictionsToSet: input.restrictions?.length || 0
          }
        };
      }

      try {
        const db = orchestrator.arango?.db;

        const config = {
          _key: input.modeId,
          modeId: input.modeId,
          guardrails: input.guardrails,
          rules: input.rules,
          restrictions: input.restrictions,
          updatedAt: new Date().toISOString(),
          updatedBy: input._actor || 'system',
          version: Date.now()
        };

        if (db) {
          const col = db.collection('intent_mode_config');
          const exists = await col.exists();
          if (!exists) {
            await db.createCollection('intent_mode_config');
          }

          // Upsert
          try {
            await col.update(input.modeId, config);
          } catch (e) {
            if (e.code === 1202) { // Document not found
              await col.save(config);
            } else {
              throw e;
            }
          }
        }

        // Audit log
        if (orchestrator.adminAgent?.auditLogger) {
          await orchestrator.adminAgent.auditLogger.log({
            action: 'configure_mode_rules',
            actor: input._actor || 'system',
            resourceType: 'IntentMode',
            resourceId: input.modeId,
            operation: 'UPDATE',
            changes: config,
            category: 'MODE_CONFIGURATION'
          });
        }

        return {
          success: true,
          modeId: input.modeId,
          version: config.version,
          updated: {
            guardrails: !!input.guardrails,
            rules: input.rules?.length || 0,
            restrictions: input.restrictions?.length || 0
          },
          message: `Intent mode ${input.modeId} configuration updated`
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  }
];
