/**
 * Claude Code AI Framework Configuration
 * Central configuration for AI-native development capabilities
 */

export const AI_FRAMEWORK_CONFIG = {
  // Claude Instance Configuration
  instance: {
    role: process.env.CLAUDE_INSTANCE_ROLE || 'development', // development, production, testing, security
    id: process.env.CLAUDE_INSTANCE_ID || null, // Auto-generated if not provided
    capabilities: {
      codeGeneration: true,
      testing: true,
      documentation: true,
      performance: process.env.CLAUDE_INSTANCE_ROLE === 'production',
      security: process.env.CLAUDE_INSTANCE_ROLE === 'security',
      deployment: process.env.CLAUDE_INSTANCE_ROLE === 'production',
      architecture: process.env.CLAUDE_INSTANCE_ROLE === 'development'
    }
  },

  // Collaboration Framework Settings
  collaboration: {
    enableAutonomousCommits: process.env.ENABLE_AUTONOMOUS_COMMITS !== 'false',
    enableIntelligentMerging: process.env.ENABLE_INTELLIGENT_MERGING !== 'false',
    enableCollaborationLogging: true,
    syncInterval: parseInt(process.env.COLLABORATION_SYNC_INTERVAL) || 300000, // 5 minutes
    maxAutonomousChanges: parseInt(process.env.MAX_AUTONOMOUS_CHANGES) || 10,
    sessionArchiving: {
      enabled: true,
      archiveAfterMinutes: 30,
      maxContextSize: 50000,
      archiveLocation: './claude-collaboration/archives/'
    }
  },

  // Git Coordination Settings
  git: {
    autoMergeThreshold: parseFloat(process.env.AUTO_MERGE_THRESHOLD) || 0.8,
    enableIntelligentConflictResolution: process.env.ENABLE_INTELLIGENT_CONFLICT_RESOLUTION !== 'false',
    enableAutonomousBranching: process.env.ENABLE_AUTONOMOUS_BRANCHING !== 'false',
    enableSmartCommitAnalysis: process.env.ENABLE_SMART_COMMIT_ANALYSIS !== 'false',
    branchStrategy: {
      feature: 'claude/feature/',
      hotfix: 'claude/hotfix/',
      autonomous: 'claude/autonomous/',
      collaboration: 'claude/collaboration/'
    }
  },

  // Communication Protocols
  communication: {
    channels: (process.env.COMMUNICATION_CHANNELS || 'filesystem,git,redis').split(','),
    messageRetention: 24 * 60 * 60 * 1000, // 24 hours
    maxMessageSize: 1024 * 1024, // 1MB
    enableEncryption: process.env.ENABLE_MESSAGE_ENCRYPTION === 'true',
    heartbeatInterval: parseInt(process.env.HEARTBEAT_INTERVAL) || 60000 // 1 minute
  },

  // Autonomous Development Engine
  autonomousDevelopment: {
    enableAutonomousFeatureDevelopment: process.env.ENABLE_AUTONOMOUS_FEATURES === 'true',
    enableAutonomousBugFixes: process.env.ENABLE_AUTONOMOUS_BUG_FIXES !== 'false',
    enableAutonomousOptimization: process.env.ENABLE_AUTONOMOUS_OPTIMIZATION !== 'false',
    enableAutonomousTesting: process.env.ENABLE_AUTONOMOUS_TESTING !== 'false',
    enableAutonomousDeployment: process.env.ENABLE_AUTONOMOUS_DEPLOYMENT === 'true', // Requires explicit enable
    confidenceThreshold: parseFloat(process.env.CONFIDENCE_THRESHOLD) || 0.8,
    maxWorkflowDuration: parseInt(process.env.MAX_WORKFLOW_DURATION) || 3600000, // 1 hour
    workflowTypes: {
      FEATURE_DEVELOPMENT: 'feature_development',
      BUG_FIX: 'bug_fix',
      PERFORMANCE_OPTIMIZATION: 'performance_optimization',
      CODE_QUALITY_IMPROVEMENT: 'code_quality_improvement',
      SECURITY_ENHANCEMENT: 'security_enhancement',
      DOCUMENTATION_UPDATE: 'documentation_update',
      TEST_IMPROVEMENT: 'test_improvement'
    }
  },

  // Intelligent Testing System
  testing: {
    enableAutonomousTestGeneration: process.env.ENABLE_AUTONOMOUS_TEST_GEN !== 'false',
    enableIntelligentTestSelection: process.env.ENABLE_INTELLIGENT_TEST_SELECTION !== 'false',
    enableAdaptiveTestExecution: process.env.ENABLE_ADAPTIVE_TEST_EXECUTION !== 'false',
    enablePredictiveQualityGates: process.env.ENABLE_PREDICTIVE_QUALITY_GATES !== 'false',
    targetCodeCoverage: parseFloat(process.env.TARGET_CODE_COVERAGE) || 0.90,
    qualityGateThreshold: parseFloat(process.env.QUALITY_GATE_THRESHOLD) || 0.85,
    performanceRegressionThreshold: parseFloat(process.env.PERFORMANCE_REGRESSION_THRESHOLD) || 0.10,
    testTypes: {
      UNIT: 'unit',
      INTEGRATION: 'integration',
      END_TO_END: 'e2e',
      PERFORMANCE: 'performance',
      SECURITY: 'security',
      ACCESSIBILITY: 'accessibility',
      API: 'api'
    }
  },

  // Monitoring and Analytics
  monitoring: {
    enablePerformanceTracking: process.env.ENABLE_PERFORMANCE_TRACKING !== 'false',
    enableCollaborationMetrics: process.env.ENABLE_COLLABORATION_METRICS !== 'false',
    enableQualityMetrics: process.env.ENABLE_QUALITY_METRICS !== 'false',
    metricsRetention: parseInt(process.env.METRICS_RETENTION) || 30 * 24 * 60 * 60 * 1000, // 30 days
    alertThresholds: {
      autonomousFailureRate: parseFloat(process.env.AUTONOMOUS_FAILURE_THRESHOLD) || 0.15,
      collaborationLatency: parseInt(process.env.COLLABORATION_LATENCY_THRESHOLD) || 30000, // 30 seconds
      qualityDegradation: parseFloat(process.env.QUALITY_DEGRADATION_THRESHOLD) || 0.10
    }
  },

  // Security and Safety
  security: {
    enableAuditLogging: process.env.ENABLE_AUDIT_LOGGING !== 'false',
    requireReviewForHighImpact: process.env.REQUIRE_REVIEW_HIGH_IMPACT !== 'false',
    enableRollbackCapabilities: process.env.ENABLE_ROLLBACK_CAPABILITIES !== 'false',
    maxAutonomousRisk: process.env.MAX_AUTONOMOUS_RISK || 'medium', // low, medium, high
    criticalFileProtection: (process.env.CRITICAL_FILES || 'package.json,CLAUDE.md,.env').split(','),
    requiredApprovals: {
      critical: 2, // Require 2 Claude instance approvals for critical changes
      high: 1,     // Require 1 approval for high-impact changes
      medium: 0,   // No approval required for medium impact
      low: 0       // No approval required for low impact
    }
  },

  // Integration Settings
  integration: {
    enableServientOrchestrator: process.env.ENABLE_SERVIENT_INTEGRATION !== 'false',
    enableMCPIntegration: process.env.ENABLE_MCP_INTEGRATION !== 'false',
    enableRedisIntegration: process.env.ENABLE_REDIS_INTEGRATION !== 'false',
    enableArangoDBIntegration: process.env.ENABLE_ARANGODB_INTEGRATION !== 'false',
    apiEndpoints: {
      status: '/api/ai/claude-collaboration/status',
      autonomousDevelopment: '/api/ai/autonomous-development',
      intelligentTesting: '/api/ai/intelligent-testing',
      gitCoordination: '/api/ai/git-coordination',
      communication: '/api/ai/communication'
    }
  },

  // Development Mode Settings
  development: {
    enableDebugLogging: process.env.NODE_ENV === 'development',
    enableVerboseTracing: process.env.ENABLE_VERBOSE_TRACING === 'true',
    simulateCollaboration: process.env.SIMULATE_COLLABORATION === 'true',
    mockExternalServices: process.env.MOCK_EXTERNAL_SERVICES === 'true',
    dryRunMode: process.env.DRY_RUN_MODE === 'true' // Simulate actions without executing
  }
};

/**
 * Get AI Framework configuration for specific component
 */
export function getAIFrameworkConfig(component = null) {
  if (component) {
    return AI_FRAMEWORK_CONFIG[component] || {};
  }
  return AI_FRAMEWORK_CONFIG;
}

/**
 * Validate AI Framework configuration
 */
export function validateAIFrameworkConfig() {
  const errors = [];

  // Validate instance role
  const validRoles = ['development', 'production', 'testing', 'security'];
  if (!validRoles.includes(AI_FRAMEWORK_CONFIG.instance.role)) {
    errors.push(`Invalid instance role: ${AI_FRAMEWORK_CONFIG.instance.role}`);
  }

  // Validate thresholds
  if (AI_FRAMEWORK_CONFIG.autonomousDevelopment.confidenceThreshold < 0 ||
      AI_FRAMEWORK_CONFIG.autonomousDevelopment.confidenceThreshold > 1) {
    errors.push('Confidence threshold must be between 0 and 1');
  }

  if (AI_FRAMEWORK_CONFIG.testing.targetCodeCoverage < 0 ||
      AI_FRAMEWORK_CONFIG.testing.targetCodeCoverage > 1) {
    errors.push('Target code coverage must be between 0 and 1');
  }

  // Validate communication channels
  const validChannels = ['filesystem', 'git', 'redis'];
  const invalidChannels = AI_FRAMEWORK_CONFIG.communication.channels
    .filter(channel => !validChannels.includes(channel));

  if (invalidChannels.length > 0) {
    errors.push(`Invalid communication channels: ${invalidChannels.join(', ')}`);
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Get environment-specific configuration
 */
export function getEnvironmentConfig() {
  const env = process.env.NODE_ENV || 'development';

  const environmentConfigs = {
    development: {
      enableDebugLogging: true,
      simulateCollaboration: true,
      dryRunMode: true,
      enableAutonomousDeployment: false
    },
    testing: {
      enableDebugLogging: true,
      simulateCollaboration: false,
      dryRunMode: false,
      enableAutonomousDeployment: false,
      confidenceThreshold: 0.9 // Higher threshold for testing
    },
    production: {
      enableDebugLogging: false,
      simulateCollaboration: false,
      dryRunMode: false,
      enableAutonomousDeployment: true,
      confidenceThreshold: 0.95, // Very high threshold for production
      requireReviewForHighImpact: true
    }
  };

  return {
    ...AI_FRAMEWORK_CONFIG,
    ...environmentConfigs[env]
  };
}

export default AI_FRAMEWORK_CONFIG;