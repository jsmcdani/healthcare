/**
 * Confidence Model Admin Tools
 *
 * Admin tools for managing confidence model registry.
 * Provides CRUD operations and governance workflow controls.
 */

export const confidenceModelTools = [
  {
    name: 'list_confidence_models',
    description: 'List all registered confidence models with their metadata.',
    input_schema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['active', 'inactive', 'all'],
          default: 'active',
          description: 'Filter by model status'
        },
        domain: {
          type: 'string',
          description: 'Filter by clinical domain (e.g., "clinical", "pharmacy", "quality")'
        },
        limit: {
          type: 'number',
          default: 50,
          description: 'Maximum number of models to return'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const confidenceStore = orchestrator.confidenceGraphStore;
        if (!confidenceStore) {
          return {
            success: false,
            error: 'Confidence graph store not initialized'
          };
        }

        const models = await confidenceStore.listModels({
          status: input.status || 'active',
          domain: input.domain,
          limit: input.limit || 50
        });

        return {
          success: true,
          count: models.length,
          models: models.map(m => ({
            modelId: m.modelId,
            modelVersion: m.modelVersion,
            name: m.name,
            domain: m.domain,
            status: m.status,
            factorCount: m.factorCount,
            createdAt: m.createdAt
          }))
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'get_confidence_model',
    description: 'Get a specific confidence model definition with full details.',
    input_schema: {
      type: 'object',
      properties: {
        modelId: {
          type: 'string',
          description: 'Model identifier'
        },
        modelVersion: {
          type: 'string',
          description: 'Model version (default: "latest")',
          default: 'latest'
        }
      },
      required: ['modelId']
    },
    handler: async (orchestrator, input) => {
      try {
        const confidenceStore = orchestrator.confidenceGraphStore;
        const confidenceCache = orchestrator.confidenceCache;

        // Try cache first
        if (confidenceCache && input.modelVersion !== 'latest') {
          const cached = await confidenceCache.getModel(
            'global',
            input.modelId,
            input.modelVersion
          );
          if (cached) {
            return { success: true, model: cached, source: 'cache' };
          }
        }

        // Fall back to graph store
        if (!confidenceStore) {
          return {
            success: false,
            error: 'Confidence graph store not initialized'
          };
        }

        const model = await confidenceStore.getModel(
          input.modelId,
          input.modelVersion || 'latest'
        );

        if (!model) {
          return {
            success: false,
            error: `Model not found: ${input.modelId}:${input.modelVersion || 'latest'}`
          };
        }

        return { success: true, model, source: 'graph' };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'list_confidence_packs',
    description: 'List all confidence model packs with their governance status.',
    input_schema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['DRAFT', 'PROPOSED', 'APPROVED', 'PUBLISHED', 'all'],
          description: 'Filter by governance status'
        },
        limit: {
          type: 'number',
          default: 20,
          description: 'Maximum number of packs to return'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const governance = orchestrator.confidenceGovernance;
        if (!governance) {
          return {
            success: false,
            error: 'Confidence governance service not initialized'
          };
        }

        const packs = await governance.listPacks({
          status: input.status !== 'all' ? input.status : undefined,
          limit: input.limit || 20
        });

        return {
          success: true,
          count: packs.length,
          packs
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'get_confidence_pack',
    description: 'Get a specific confidence pack with full details.',
    input_schema: {
      type: 'object',
      properties: {
        packId: {
          type: 'string',
          description: 'Pack identifier'
        },
        packVersion: {
          type: 'string',
          description: 'Pack version'
        }
      },
      required: ['packId', 'packVersion']
    },
    handler: async (orchestrator, input) => {
      try {
        const governance = orchestrator.confidenceGovernance;
        if (!governance) {
          return {
            success: false,
            error: 'Confidence governance service not initialized'
          };
        }

        const pack = await governance.getPack(input.packId, input.packVersion);

        if (!pack) {
          return {
            success: false,
            error: `Pack not found: ${input.packId}:${input.packVersion}`
          };
        }

        return {
          success: true,
          pack: {
            packId: pack.pack.packId,
            packVersion: pack.pack.packVersion,
            description: pack.pack.description,
            modelCount: pack.pack.models.length,
            models: pack.pack.models.map(m => ({
              modelId: m.modelId,
              name: m.name,
              modelVersion: m.modelVersion
            })),
            governance: pack.governance,
            createdAt: pack.pack.createdAt
          }
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'propose_confidence_pack',
    description: 'Propose a confidence pack for approval. Requires pack to be in DRAFT status.',
    input_schema: {
      type: 'object',
      properties: {
        packId: {
          type: 'string',
          description: 'Pack identifier'
        },
        packVersion: {
          type: 'string',
          description: 'Pack version'
        },
        confirm: {
          type: 'boolean',
          default: false,
          description: 'Set to true to confirm the proposal'
        }
      },
      required: ['packId', 'packVersion', 'confirm']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Confirmation required',
          message: `This will propose pack "${input.packId}:${input.packVersion}" for approval. Set confirm: true to proceed.`
        };
      }

      try {
        const governance = orchestrator.confidenceGovernance;
        if (!governance) {
          return {
            success: false,
            error: 'Confidence governance service not initialized'
          };
        }

        const requestedBy = input._actor || 'system';
        const result = await governance.proposePack(
          input.packId,
          input.packVersion,
          requestedBy
        );

        return {
          success: true,
          message: `Pack proposed for approval`,
          packId: input.packId,
          packVersion: input.packVersion,
          status: 'PROPOSED',
          approvalId: result.approvalId
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'approve_confidence_pack',
    description: 'Approve a proposed confidence pack. Requires pack to be in PROPOSED status.',
    input_schema: {
      type: 'object',
      properties: {
        packId: {
          type: 'string',
          description: 'Pack identifier'
        },
        packVersion: {
          type: 'string',
          description: 'Pack version'
        },
        notes: {
          type: 'string',
          description: 'Optional approval notes'
        },
        confirm: {
          type: 'boolean',
          default: false,
          description: 'Set to true to confirm the approval'
        }
      },
      required: ['packId', 'packVersion', 'confirm']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Confirmation required',
          message: `This will approve pack "${input.packId}:${input.packVersion}". Set confirm: true to proceed.`
        };
      }

      try {
        const governance = orchestrator.confidenceGovernance;
        if (!governance) {
          return {
            success: false,
            error: 'Confidence governance service not initialized'
          };
        }

        const approvedBy = input._actor || 'system';
        const pack = await governance.approvePack(
          input.packId,
          input.packVersion,
          approvedBy,
          input.notes
        );

        return {
          success: true,
          message: 'Pack approved successfully',
          packId: input.packId,
          packVersion: input.packVersion,
          status: 'APPROVED',
          approvedBy,
          approvedAt: pack.governance.approvedAt
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'reject_confidence_pack',
    description: 'Reject a proposed confidence pack and return to DRAFT status.',
    input_schema: {
      type: 'object',
      properties: {
        packId: {
          type: 'string',
          description: 'Pack identifier'
        },
        packVersion: {
          type: 'string',
          description: 'Pack version'
        },
        reason: {
          type: 'string',
          description: 'Reason for rejection (required)'
        },
        confirm: {
          type: 'boolean',
          default: false,
          description: 'Set to true to confirm the rejection'
        }
      },
      required: ['packId', 'packVersion', 'reason', 'confirm']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Confirmation required',
          message: `This will reject pack "${input.packId}:${input.packVersion}" with reason: "${input.reason}". Set confirm: true to proceed.`
        };
      }

      try {
        const governance = orchestrator.confidenceGovernance;
        if (!governance) {
          return {
            success: false,
            error: 'Confidence governance service not initialized'
          };
        }

        const rejectedBy = input._actor || 'system';
        await governance.rejectPack(
          input.packId,
          input.packVersion,
          rejectedBy,
          input.reason
        );

        return {
          success: true,
          message: 'Pack rejected and returned to DRAFT status',
          packId: input.packId,
          packVersion: input.packVersion,
          status: 'DRAFT',
          rejectedBy,
          reason: input.reason
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'publish_confidence_pack',
    description: 'Publish an approved confidence pack. Makes models active. Requires pack to be in APPROVED status.',
    input_schema: {
      type: 'object',
      properties: {
        packId: {
          type: 'string',
          description: 'Pack identifier'
        },
        packVersion: {
          type: 'string',
          description: 'Pack version'
        },
        confirm: {
          type: 'boolean',
          default: false,
          description: 'Set to true to confirm publishing'
        }
      },
      required: ['packId', 'packVersion', 'confirm']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Confirmation required',
          message: `This will publish pack "${input.packId}:${input.packVersion}" and make its models active. Set confirm: true to proceed.`
        };
      }

      try {
        const governance = orchestrator.confidenceGovernance;
        if (!governance) {
          return {
            success: false,
            error: 'Confidence governance service not initialized'
          };
        }

        const publishedBy = input._actor || 'system';
        const pack = await governance.publishPack(
          input.packId,
          input.packVersion,
          publishedBy
        );

        return {
          success: true,
          message: 'Pack published successfully',
          packId: input.packId,
          packVersion: input.packVersion,
          status: 'PUBLISHED',
          modelCount: pack.pack.models.length,
          publishedModels: pack.pack.models.map(m => `${m.modelId}:${m.modelVersion}`)
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'test_confidence_calculation',
    description: 'Test confidence calculation with a specific model and context. Returns detailed breakdown.',
    input_schema: {
      type: 'object',
      properties: {
        modelId: {
          type: 'string',
          description: 'Model to use for calculation (optional - uses context-based selection if not specified)'
        },
        modelVersion: {
          type: 'string',
          description: 'Model version',
          default: 'latest'
        },
        context: {
          type: 'object',
          description: 'Context for model selection (if modelId not specified)',
          properties: {
            intentId: { type: 'string' },
            intentMode: { type: 'string' },
            decisionType: { type: 'string' }
          }
        },
        testData: {
          type: 'object',
          description: 'Test input data',
          properties: {
            factors: {
              type: 'object',
              description: 'Factor values keyed by source type (data_completeness, data_quality, etc.)',
              additionalProperties: { type: 'number' }
            },
            conditions: {
              type: 'array',
              items: { type: 'string' },
              description: 'Active conditions for penalty/boost evaluation'
            }
          }
        },
        explain: {
          type: 'boolean',
          default: false,
          description: 'Return detailed step-by-step explanation'
        }
      },
      required: ['testData']
    },
    handler: async (orchestrator, input) => {
      try {
        // Get calculator service
        const { ConfidenceCalculator } = await import('../../confidence/core/ConfidenceCalculator.js');
        const { selectConfidenceModelKey } = await import('../../confidence/core/selectConfidenceModel.js');

        let model;

        if (input.modelId) {
          // Use specified model
          const confidenceStore = orchestrator.confidenceGraphStore;
          const confidenceCache = orchestrator.confidenceCache;

          // Try cache first
          if (confidenceCache) {
            model = await confidenceCache.getModel('global', input.modelId, input.modelVersion || 'latest');
          }

          // Fall back to store
          if (!model && confidenceStore) {
            model = await confidenceStore.getModel(input.modelId, input.modelVersion || 'latest');
          }

          if (!model) {
            return {
              success: false,
              error: `Model not found: ${input.modelId}:${input.modelVersion || 'latest'}`
            };
          }
        } else {
          // Select model based on context
          const confidenceCache = orchestrator.confidenceCache;
          const registry = confidenceCache ? await confidenceCache.getRegistry('global') : null;

          const modelKey = selectConfidenceModelKey(registry, input.context || {});

          // Load the selected model
          const confidenceStore = orchestrator.confidenceGraphStore;
          if (confidenceCache) {
            model = await confidenceCache.getModel('global', modelKey.modelId, modelKey.modelVersion);
          }
          if (!model && confidenceStore) {
            model = await confidenceStore.getModel(modelKey.modelId, modelKey.modelVersion);
          }

          if (!model) {
            // Use default model from file
            const { DEFAULT_MODELS } = await import('../../confidence/config/default-models.js');
            model = DEFAULT_MODELS.find(m => m.modelId === modelKey.modelId);
          }

          if (!model) {
            return {
              success: false,
              error: `Could not load model: ${modelKey.modelId}:${modelKey.modelVersion}`,
              selection: modelKey
            };
          }
        }

        // Create calculator and run calculation
        const calculator = new ConfidenceCalculator(model);

        if (input.explain) {
          const explanation = calculator.explain(input.testData || {});
          return {
            success: true,
            explanation
          };
        }

        const result = calculator.calculate(input.testData || {});

        return {
          success: true,
          result,
          modelUsed: {
            modelId: model.modelId,
            modelVersion: model.modelVersion,
            name: model.name
          }
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'get_active_confidence_pack',
    description: 'Get the currently active (published) confidence pack.',
    input_schema: {
      type: 'object',
      properties: {}
    },
    handler: async (orchestrator, input) => {
      try {
        const governance = orchestrator.confidenceGovernance;
        if (!governance) {
          return {
            success: false,
            error: 'Confidence governance service not initialized'
          };
        }

        const pack = await governance.getActivePack();

        if (!pack) {
          return {
            success: true,
            message: 'No active pack found',
            pack: null
          };
        }

        return {
          success: true,
          pack: {
            packId: pack.pack.packId,
            packVersion: pack.pack.packVersion,
            description: pack.pack.description,
            modelCount: pack.pack.models.length,
            models: pack.pack.models.map(m => ({
              modelId: m.modelId,
              name: m.name
            })),
            publishedAt: pack.header.timestamp
          }
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'get_confidence_cache_stats',
    description: 'Get statistics about the confidence model cache.',
    input_schema: {
      type: 'object',
      properties: {
        tenant: {
          type: 'string',
          default: 'global',
          description: 'Tenant to get stats for'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const confidenceCache = orchestrator.confidenceCache;
        if (!confidenceCache) {
          return {
            success: false,
            error: 'Confidence cache not initialized'
          };
        }

        const stats = await confidenceCache.getStats(input.tenant || 'global');

        return {
          success: true,
          stats
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'invalidate_confidence_cache',
    description: 'Invalidate all confidence cache entries for a tenant. Use with caution.',
    input_schema: {
      type: 'object',
      properties: {
        tenant: {
          type: 'string',
          default: 'global',
          description: 'Tenant to invalidate'
        },
        confirm: {
          type: 'boolean',
          default: false,
          description: 'Set to true to confirm cache invalidation'
        }
      },
      required: ['confirm']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Confirmation required',
          message: `This will invalidate all confidence cache entries for tenant "${input.tenant || 'global'}". Set confirm: true to proceed.`
        };
      }

      try {
        const confidenceCache = orchestrator.confidenceCache;
        if (!confidenceCache) {
          return {
            success: false,
            error: 'Confidence cache not initialized'
          };
        }

        const deletedCount = await confidenceCache.invalidateTenant(input.tenant || 'global');

        return {
          success: true,
          message: `Invalidated ${deletedCount} cache entries`,
          tenant: input.tenant || 'global',
          deletedCount
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  }
];

export default confidenceModelTools;
