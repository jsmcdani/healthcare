/**
 * Feature Flag Tools for Claude Admin Agent
 *
 * Tools for managing feature flags: list, enable, disable, rollout, check status
 */

export const featureFlagTools = [
  {
    name: 'list_feature_flags',
    description: 'List all feature flags in the system with their current status. Optionally filter by organization to see org-specific enablement.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Optional organization ID to show org-specific enablement status'
        }
      }
    },
    handler: async (orchestrator, input) => {
      const featureFlagStorage = orchestrator.adminAgent.featureFlagStorage;

      const flags = await featureFlagStorage.listFlags(input.orgId || null);

      return {
        success: true,
        flags: flags,
        count: flags.length,
        orgId: input.orgId || null
      };
    }
  },

  {
    name: 'enable_feature',
    description: 'Enable a feature flag globally or for a specific organization. Use global: true for platform-wide enablement, or provide orgId for per-org enablement.',
    input_schema: {
      type: 'object',
      properties: {
        featureName: {
          type: 'string',
          description: 'The name of the feature flag to enable (e.g., "workflow_coalescing_enabled")'
        },
        global: {
          type: 'boolean',
          description: 'Set to true to enable globally for all organizations. Requires confirmation for safety.',
          default: false
        },
        orgId: {
          type: 'string',
          description: 'Organization ID to enable feature for (if not enabling globally)'
        },
        confirm: {
          type: 'boolean',
          description: 'Required confirmation for global enablement',
          default: false
        }
      },
      required: ['featureName']
    },
    handler: async (orchestrator, input) => {
      const featureFlagStorage = orchestrator.adminAgent.featureFlagStorage;

      // Safety check: Global enablement requires confirmation
      if (input.global && !input.confirm) {
        return {
          success: false,
          error: 'Global feature enablement requires explicit confirmation. Set confirm: true to proceed.',
          featureName: input.featureName,
          impact: 'ALL organizations',
          action_required: 'Add confirm: true to enable globally'
        };
      }

      // Validate input
      if (!input.global && !input.orgId) {
        return {
          success: false,
          error: 'Must specify either global: true or orgId'
        };
      }

      const result = await featureFlagStorage.enableFeature({
        featureName: input.featureName,
        global: input.global || false,
        orgId: input.orgId || null
      });

      return {
        success: true,
        featureName: input.featureName,
        global: input.global || false,
        orgId: input.orgId || null,
        enabledOrgs: result.enabledOrgs,
        rolloutPercentage: result.rolloutPercentage
      };
    }
  },

  {
    name: 'disable_feature',
    description: 'Disable a feature flag globally or for a specific organization. Use global: true for platform-wide disablement, or provide orgId for per-org disablement.',
    input_schema: {
      type: 'object',
      properties: {
        featureName: {
          type: 'string',
          description: 'The name of the feature flag to disable'
        },
        global: {
          type: 'boolean',
          description: 'Set to true to disable globally for all organizations',
          default: false
        },
        orgId: {
          type: 'string',
          description: 'Organization ID to disable feature for (if not disabling globally)'
        },
        confirm: {
          type: 'boolean',
          description: 'Required confirmation for global disablement',
          default: false
        }
      },
      required: ['featureName']
    },
    handler: async (orchestrator, input) => {
      const featureFlagStorage = orchestrator.adminAgent.featureFlagStorage;

      // Safety check: Global disablement requires confirmation
      if (input.global && !input.confirm) {
        return {
          success: false,
          error: 'Global feature disablement requires explicit confirmation. Set confirm: true to proceed.',
          featureName: input.featureName,
          impact: 'ALL organizations',
          action_required: 'Add confirm: true to disable globally'
        };
      }

      // Validate input
      if (!input.global && !input.orgId) {
        return {
          success: false,
          error: 'Must specify either global: true or orgId'
        };
      }

      const result = await featureFlagStorage.disableFeature({
        featureName: input.featureName,
        global: input.global || false,
        orgId: input.orgId || null
      });

      return {
        success: true,
        featureName: input.featureName,
        global: input.global || false,
        orgId: input.orgId || null,
        disabledOrgs: result.disabledOrgs,
        rolloutPercentage: result.rolloutPercentage
      };
    }
  },

  {
    name: 'rollout_feature',
    description: 'Configure gradual rollout for a feature flag. Use percentage-based rollout (0-100%) for gradual adoption, or org-list strategy for specific organizations.',
    input_schema: {
      type: 'object',
      properties: {
        featureName: {
          type: 'string',
          description: 'The name of the feature flag to configure rollout for'
        },
        strategy: {
          type: 'string',
          enum: ['percentage', 'org-list'],
          description: 'Rollout strategy: "percentage" for gradual rollout, "org-list" for specific orgs',
          default: 'percentage'
        },
        percentage: {
          type: 'number',
          description: 'Rollout percentage (0-100) for percentage strategy. Uses deterministic hash-based selection.',
          minimum: 0,
          maximum: 100
        },
        orgList: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of organization IDs for org-list strategy'
        }
      },
      required: ['featureName']
    },
    handler: async (orchestrator, input) => {
      const featureFlagStorage = orchestrator.adminAgent.featureFlagStorage;

      const strategy = input.strategy || 'percentage';

      // Validate strategy parameters
      if (strategy === 'percentage' && input.percentage === undefined) {
        return {
          success: false,
          error: 'percentage is required for percentage strategy'
        };
      }

      if (strategy === 'org-list' && !input.orgList) {
        return {
          success: false,
          error: 'orgList is required for org-list strategy'
        };
      }

      const result = await featureFlagStorage.updateRollout({
        featureName: input.featureName,
        percentage: input.percentage,
        orgList: input.orgList,
        strategy: strategy
      });

      return {
        success: true,
        featureName: input.featureName,
        strategy: strategy,
        percentage: result.rolloutPercentage,
        enabledOrgs: result.enabledOrgs,
        metadata: result.metadata
      };
    }
  },

  {
    name: 'check_feature_status',
    description: 'Check if a feature flag is enabled for a specific organization. Shows the enablement source (explicit, global, percentage, or disabled).',
    input_schema: {
      type: 'object',
      properties: {
        featureName: {
          type: 'string',
          description: 'The name of the feature flag to check'
        },
        orgId: {
          type: 'string',
          description: 'Organization ID to check feature status for'
        }
      },
      required: ['featureName', 'orgId']
    },
    handler: async (orchestrator, input) => {
      const featureFlagStorage = orchestrator.adminAgent.featureFlagStorage;

      const enabled = await featureFlagStorage.isEnabled(
        input.featureName,
        input.orgId
      );

      const source = await featureFlagStorage.getEnabledSource(
        input.featureName,
        input.orgId
      );

      const flag = await featureFlagStorage.getFlag(input.featureName);

      return {
        success: true,
        featureName: input.featureName,
        orgId: input.orgId,
        enabled: enabled,
        source: source,
        flagDetails: {
          globalEnabled: flag?.globalEnabled || false,
          rolloutPercentage: flag?.rolloutPercentage || 0,
          enabledOrgs: flag?.enabledOrgs || [],
          disabledOrgs: flag?.disabledOrgs || []
        }
      };
    }
  }
];

export default featureFlagTools;
