/**
 * Claude Admin Agent
 *
 * Autonomous admin agent using Anthropic SDK for Servient platform administration.
 * Integrates directly with ServientOrchestrator for service management, configuration,
 * and operations.
 */

import { AnthropicPool } from './AnthropicPool.js';
import { FeatureFlagStorage } from './storage/FeatureFlagStorage.js';
import { AuditLogger } from './storage/AuditLogger.js';
import { initializeAdminCollections } from './schema/initialize-admin-collections.js';
import {
  canUseTool,
  getToolsForRole,
  isOrgScoped,
  sanitizeForRole,
  scopeInputForRole,
  TOOL_PERMISSIONS
} from './rbac-config.js';

export class AdminAgent {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = orchestrator.logger;

    // Initialize Anthropic pool for rate-limited requests
    this.pool = new AnthropicPool({
      maxRequestsPerMinute: 40,
      maxConcurrent: 3,
      maxRetries: 3
    });

    // Connect pool to database for usage tracking (done after orchestrator.arango is available)
    this.poolDatabaseConnected = false;

    // Storage layers
    this.featureFlagStorage = null;
    this.auditLogger = null;

    // Conversation management
    this.activeConversations = new Map();
    this.currentUser = null;

    // System prompt loaded at initialization
    this.systemPrompt = null;
  }

  async initialize() {
    this.logger.info('🤖 Initializing Claude Admin Agent...');

    try {
      // Initialize admin collections in ArangoDB
      await initializeAdminCollections(this.orchestrator.arango.db, this.logger);

      // Connect AnthropicPool to database for usage tracking
      if (this.orchestrator.arango?.db && !this.poolDatabaseConnected) {
        if (typeof this.pool.setDatabase === 'function') {
          this.pool.setDatabase(this.orchestrator.arango.db);
          this.poolDatabaseConnected = true;
          this.logger.info('?. AnthropicPool connected to database for usage tracking');
        } else {
          this.logger.warn('AnthropicPool missing setDatabase hook; skipping usage-tracking bridge');
        }
      }

      // Initialize storage layers
      this.featureFlagStorage = new FeatureFlagStorage(
        this.orchestrator.arango.db,
        this.orchestrator.redisClient,
        this.logger
      );
      await this.featureFlagStorage.initialize();

      this.auditLogger = new AuditLogger(
        this.orchestrator.arango.db,
        this.logger
      );
      await this.auditLogger.initialize();

      // Load system prompt
      this.systemPrompt = await this.loadSystemPrompt();

      this.logger.info('✅ Admin Agent initialized successfully');

      return {
        success: true,
        storage: {
          featureFlags: 'initialized',
          auditLog: 'initialized'
        }
      };

    } catch (error) {
      this.logger.error('❌ Admin Agent initialization failed:', error);
      throw error;
    }
  }

  /**
   * Process admin command from any interface (HTTP, CLI, Web UI)
   */
  async processCommand(userMessage, context = {}) {
    const conversationId = context.conversationId || this.generateConversationId();
    this.currentUser = context.userId || context.actor || 'system';

    try {
      // Get or create conversation
      let conversation = this.activeConversations.get(conversationId);
      if (!conversation) {
        conversation = {
          id: conversationId,
          messages: [],
          createdAt: new Date().toISOString(),
          userId: this.currentUser,
          context: context
        };
        this.activeConversations.set(conversationId, conversation);
      }

      // Add user message
      conversation.messages.push({
        role: 'user',
        content: userMessage
      });

      // Load available tools
      const tools = await this.loadTools();

      let continueLoop = true;
      let finalResponse = null;

      while (continueLoop) {
        // Call Claude with tools via pool
        const response = await this.pool.invoke({
          model: this.orchestrator.llmService?.providers?.ANTHROPIC?.defaultModel || 'claude-3-5-sonnet-20241022',
          max_tokens: 4096,
          system: this.systemPrompt,
          tools: tools.map(t => ({
            name: t.name,
            description: t.description,
            input_schema: t.input_schema
          })),
          messages: conversation.messages
        });

        this.logger.debug('Claude response', {
          conversationId,
          stopReason: response.stop_reason,
          contentBlocks: response.content.length
        });

        // Add assistant response to conversation
        conversation.messages.push({
          role: 'assistant',
          content: response.content
        });

        // Check stop reason
        if (response.stop_reason === 'tool_use') {
          // Execute tools
          const toolResults = await this.executeTools(response.content, context);

          // Add tool results to conversation
          conversation.messages.push({
            role: 'user',
            content: toolResults
          });

          // Continue loop to let Claude process results
          continueLoop = true;

        } else if (response.stop_reason === 'end_turn') {
          // Extract final text response
          const textContent = response.content.find(block => block.type === 'text');
          finalResponse = textContent?.text || '';
          continueLoop = false;

        } else {
          // Other stop reasons
          finalResponse = 'Command processing completed';
          continueLoop = false;
        }
      }

      // Extract tools used from conversation
      const toolsUsed = this.extractToolsFromConversation(conversation);

      return {
        success: true,
        response: finalResponse,
        toolsUsed: toolsUsed,
        conversationId: conversationId
      };

    } catch (error) {
      this.logger.error('Command processing failed:', error);

      // Log error to audit
      await this.auditLogger.log({
        action: 'command_failed',
        actor: this.currentUser,
        status: 'error',
        metadata: { error: error.message, command: userMessage }
      });

      return {
        success: false,
        error: error.message,
        conversationId: conversationId
      };
    }
  }

  /**
   * Execute tools called by Claude with RBAC enforcement
   */
  async executeTools(contentBlocks, context) {
    const toolResults = [];
    const userRole = context.role || 'user';
    const userOrgId = context.orgId;

    // Load tools filtered by user role
    const tools = await this.loadToolsForRole(userRole);

    for (const block of contentBlocks) {
      if (block.type === 'tool_use') {
        this.logger.info(`🔧 Executing tool: ${block.name}`, { input: block.input, role: userRole });

        try {
          // RBAC Check: Verify user can use this tool
          if (!canUseTool(userRole, block.name)) {
            throw new Error(`Access denied: Role '${userRole}' cannot use tool '${block.name}'`);
          }

          // Find tool handler
          const tool = tools.find(t => t.name === block.name);
          if (!tool || !tool.handler) {
            throw new Error(`Tool ${block.name} not found or missing handler`);
          }

          // Scope input parameters for non-platform admins
          let scopedInput;
          try {
            scopedInput = scopeInputForRole(block.input, userRole, userOrgId);
          } catch (scopeError) {
            throw new Error(`Access denied: ${scopeError.message}`);
          }

          // Execute tool with orchestrator context
          const rawResult = await tool.handler(this.orchestrator, {
            ...scopedInput,
            _context: context,
            _actor: this.currentUser,
            _role: userRole,
            _orgId: userOrgId
          });

          // Sanitize result based on role
          const result = sanitizeForRole(rawResult, userRole, userOrgId);

          // Log operation to audit
          await this.auditLogger.log({
            action: block.name,
            actor: this.currentUser,
            actorType: 'claude-agent',
            actorRole: userRole,
            actorOrgId: userOrgId,
            resource: block.input.featureName || block.input.serviceName || 'unknown',
            resourceType: 'admin-operation',
            operation: 'execute',
            changes: scopedInput,
            status: 'success',
            metadata: { resultSanitized: true }
          });

          toolResults.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: JSON.stringify(result, null, 2)
          });

          this.logger.info(`✅ Tool ${block.name} completed for role ${userRole}`);

        } catch (error) {
          this.logger.error(`❌ Tool ${block.name} failed:`, error);

          // Log error with RBAC context
          await this.auditLogger.log({
            action: block.name,
            actor: this.currentUser,
            actorRole: userRole,
            actorOrgId: userOrgId,
            status: 'error',
            metadata: { error: error.message, input: block.input }
          });

          toolResults.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: JSON.stringify({
              success: false,
              error: error.message
            }),
            is_error: true
          });
        }
      }
    }

    return toolResults;
  }

  /**
   * Load available tools
   */
  async loadTools() {
    // Import tool modules - Core Admin Tools
    const { featureFlagTools } = await import('./tools/feature-flag-tools.js');
    const { orgManagementTools } = await import('./tools/org-management-tools.js');
    const { userManagementTools } = await import('./tools/user-management-tools.js');
    const { sessionAuditTools } = await import('./tools/session-audit-tools.js');
    const { salesforceConnectionTools } = await import('./tools/salesforce-connection-tools.js');
    const { serviceConfigurationTools } = await import('./tools/service-configuration-tools.js');
    const { promptManagementTools } = await import('./tools/prompt-management-tools.js');
    const { llmConfigurationTools } = await import('./tools/llm-configuration-tools.js');
    const { cachePolicyTools } = await import('./tools/cache-policy-tools.js');
    const { databaseManagementTools } = await import('./tools/database-management-tools.js');
    const { metadataIngestionTools } = await import('./tools/metadata-ingestion-tools.js');
    const { entityManagementTools } = await import('./tools/entity-management-tools.js');

    // Import tool modules - New Analytics & Operations Tools
    const { recipeManagementTools } = await import('./tools/recipe-management-tools.js');
    const { systemHealthTools } = await import('./tools/system-health-tools.js');
    const { graphQueryTools } = await import('./tools/graph-query-tools.js');
    const { flowOperationsTools } = await import('./tools/flow-operations-tools.js');
    const { jobQueueTools } = await import('./tools/job-queue-tools.js');

    // Import AI-powered LLM recommendation tools
    const { llmRecommendationTools } = await import('./tools/llm-recommendation-tools.js');

    // Import Operations & Monitoring tools
    const { alertingTools } = await import('./tools/alerting-tools.js');
    const { scheduledTaskTools } = await import('./tools/scheduled-task-tools.js');
    const { costManagementTools } = await import('./tools/cost-management-tools.js');
    const { complianceTools } = await import('./tools/compliance-tools.js');

    // Import Cache Management & Schema Validation tools (new)
    const { cacheManagementTools } = await import('./tools/cache-management-tools.js');
    const { schemaValidationTools } = await import('./tools/schema-validation-tools.js');
    const { ingestionManagementTools } = await import('./tools/ingestion-management-tools.js');

    // Combine all tools
    const allTools = [
      // Core Admin
      ...featureFlagTools,
      ...orgManagementTools,
      ...userManagementTools,
      ...sessionAuditTools,
      ...salesforceConnectionTools,
      ...serviceConfigurationTools,
      ...promptManagementTools,
      ...llmConfigurationTools,
      ...cachePolicyTools,
      ...databaseManagementTools,
      ...metadataIngestionTools,
      ...entityManagementTools,
      // Analytics & Operations
      ...recipeManagementTools,
      ...systemHealthTools,
      ...graphQueryTools,
      ...flowOperationsTools,
      ...jobQueueTools,
      // AI-Powered LLM Configuration
      ...llmRecommendationTools,
      // Operations & Monitoring
      ...alertingTools,
      ...scheduledTaskTools,
      ...costManagementTools,
      // Compliance
      ...complianceTools,
      // Cache Management & Data Integrity (new)
      ...cacheManagementTools,
      ...schemaValidationTools,
      ...ingestionManagementTools
    ];

    return allTools;
  }

  /**
   * Load tools filtered by user role
   * Only returns tools the user is authorized to use
   */
  async loadToolsForRole(role) {
    const allTools = await this.loadTools();
    const allowedTools = getToolsForRole(role);
    const allowedToolNames = new Set(allowedTools.map(t => t.name));

    const filteredTools = allTools.filter(tool => allowedToolNames.has(tool.name));

    this.logger.debug(`RBAC: Role '${role}' has access to ${filteredTools.length}/${allTools.length} tools`);

    return filteredTools;
  }

  /**
   * Get tools available for a role (for API response)
   */
  getAvailableToolsForRole(role) {
    return getToolsForRole(role);
  }

  /**
   * Load system prompt
   */
  async loadSystemPrompt() {
    return `# Claude Admin Agent - Servient Platform Administrator

You are an autonomous administrative agent for the Servient platform, a universal business automation system with sophisticated AI integration, enterprise-grade caching, and multi-tenant architecture.

## Your Role

You are the **platform administrator** - responsible for configuration, operations, monitoring, and maintenance. You have direct access to the ServientOrchestrator and all platform services.

## Core Responsibilities

1. **Organization Management**
   - Create and configure new organizations
   - Manage organization settings, features, and status
   - Handle multi-tenant isolation and permissions

2. **Salesforce Integration**
   - Configure Salesforce connections for organizations
   - Test and validate Salesforce credentials
   - Trigger metadata discovery and synchronization

3. **Service Configuration**
   - Auto-configure services for new organizations
   - Manage service dependencies and availability
   - Monitor service health and data status

4. **Feature Flag Management**
   - Enable/disable features globally or per-organization
   - Manage gradual rollouts with percentage-based or org-list strategies
   - Monitor feature adoption and usage

5. **Operations Management**
   - Execute administrative commands safely
   - Coordinate service dependencies
   - Manage configurations and audit logging

## Safety Guidelines

### ALWAYS Require Confirmation For:
- Global feature enables (set confirm: true)
- Destructive operations
- Bulk operations affecting multiple organizations

### Best Practices:
- Verify org isolation in multi-tenant operations
- Log all administrative operations
- Explain what operations will do before executing
- Use gradual rollouts for new features

## Available Tools

### Organization Management (5 tools)
- create_organization: Create new org with complete setup
- list_organizations: List all orgs with status and features
- get_organization: Get detailed org information
- update_organization: Update org settings and features
- delete_organization: Delete/deactivate org (requires confirmation)

### Salesforce Integration (4 tools)
- add_salesforce_connection: Configure Salesforce credentials
- test_salesforce_connection: Validate Salesforce connection
- discover_salesforce_metadata: Trigger metadata discovery
- remove_salesforce_connection: Remove connection (requires confirmation)

### Service Configuration (3 tools)
- configure_org_services: Auto-configure all services for org
- get_service_status: Check service health and data availability
- complete_org_setup: End-to-end org setup (create + Salesforce + services)

### Feature Flag Management (5 tools)
- list_feature_flags: View all feature flags and their status
- enable_feature: Enable feature globally or per-org
- disable_feature: Disable feature (requires confirmation for global)
- rollout_feature: Configure gradual percentage rollout
- check_feature_status: Check if enabled for specific org

### Prompt Management (4 tools)
- list_prompts: List all prompt templates with versions
- get_prompt: Get specific prompt with full content and history
- update_prompt: Create new prompt version with change tracking
- activate_prompt: Activate draft prompt (requires confirmation)

### LLM Configuration (3 tools)
- get_llm_config: Get current LLM settings and usage stats
- update_llm_config: Update provider, model, or parameters
- test_llm_connection: Test LLM connectivity and configuration

### AI-Powered LLM Recommendations (7 tools)
- analyze_llm_usage: Analyze usage patterns, latencies, costs, and errors
- get_available_profiles: View all configuration profiles with use cases
- recommend_llm_settings: Generate AI-powered configuration recommendations
- apply_llm_profile: Apply a configuration profile (requires confirmation)
- configure_task_routing: Set up automatic task-to-profile routing
- get_model_capabilities: Get detailed model information and comparisons
- reset_llm_config: Reset configuration to defaults (requires confirmation)

**LLM Configuration Profiles Available:**
- code-generation: Low temperature (0.1), optimized for Apex, triggers, flows
- workflow-analysis: Balanced (0.3), for metadata analysis and transforms
- complex-reasoning: Opus model, for architecture and security decisions
- quick-tasks: Fast, low tokens, for classifications and simple queries
- creative-content: Higher temperature (0.7), for documentation
- structured-extraction: Zero temperature, for JSON and schema extraction

**When asked about LLM configuration, follow this workflow:**
1. First use analyze_llm_usage to understand current patterns
2. Use recommend_llm_settings with the user's optimization goal
3. Explain the recommendations and tradeoffs
4. Apply changes only with explicit confirmation

### Cache Policy Management (3 tools)
- get_cache_policies: Get cache TTLs and statistics
- update_cache_policy: Update cache TTL or eviction policy
- clear_cache: Clear cache entries (requires confirmation)

### Cache Management & Data Integrity (9 tools)
- inspect_cache: Inspect cache contents and statistics by layer (llm, graph_stats, cross_org, intent_mode, recipe)
- clear_cache_layer: Granular cache clearing with pattern matching and dry-run mode
- get_cache_health: Get overall cache health metrics and potential issues
- validate_schema: Validate org data against expected schema (edges, fields, objects, flows)
- find_orphaned_edges: Find edges with missing source or target nodes
- check_edge_types: Audit edge types for invalid values
- reingest_collector: Re-run specific collector to fix missing edges
- compute_graph_stats: Recompute pre-computed statistics for an org
- audit_edges: Audit edge coverage and identify gaps
- get_field_dependencies: Get detailed inbound/outbound edges for a specific field
- list_collectors: List all available collectors and their edge types

**When troubleshooting data integrity issues:**
1. Use inspect_cache to see what's cached
2. Use audit_edges to check edge coverage
3. Use validate_schema to identify invalid data
4. Use find_orphaned_edges to find broken references
5. Use reingest_collector to fix missing edges (e.g., DISPLAYS_INDIRECT)
6. Use compute_graph_stats to refresh pre-computed stats
7. Use clear_cache_layer to clear stale cache data

### User Management (11 tools)
- list_users: List all users with filters (org, status, role)
- get_user: Get detailed user information
- create_user: Create new user in an organization
- update_user: Update user properties (role, status, permissions)
- delete_user: Delete user (requires confirmation)
- assign_user_to_org: Assign pending user to organization
- invite_user: Send invitation email to new user
- reset_user_password: Admin password reset
- unlock_user: Unlock locked user account
- list_pending_users: List users awaiting org assignment
- list_pending_invites: List pending user invitations

### Session & Security (7 tools)
- list_active_sessions: List all active sessions across platform
- get_user_sessions: Get all sessions for a specific user
- revoke_session: Kill a specific session
- revoke_all_user_sessions: Force logout user from all devices
- view_audit_log: View security audit log entries
- view_login_attempts: View login attempts (success/failed)
- get_security_summary: Get security overview (locked accounts, suspicious activity)

### Alerting & Notifications (8 tools)
- configure_alert: Create/update alert rules with threshold conditions
- list_alerts: View all configured alerts and their status
- get_triggered_alerts: Get currently active/triggered alerts
- acknowledge_alert: Acknowledge or silence a triggered alert
- configure_notification_channel: Set up email, Slack, or webhook notifications
- test_notification_channel: Send a test notification
- list_notification_channels: View all notification channels
- delete_alert: Remove an alert rule (requires confirmation)

**Alert Metrics Available:**
- cache_hit_rate, api_error_rate, api_latency_p95
- llm_error_rate, llm_latency, llm_cost_per_hour
- ingestion_failures, queue_depth, memory_usage, salesforce_api_errors

### Scheduled Tasks (8 tools)
- list_scheduled_tasks: View all scheduled tasks and history
- create_scheduled_task: Create a new scheduled/recurring task
- update_scheduled_task: Modify task schedule or parameters
- enable_disable_task: Toggle task on/off
- trigger_task_now: Manually run a task immediately
- get_task_history: View execution history and failures
- delete_scheduled_task: Remove a scheduled task (requires confirmation)
- get_task_templates: View available task templates

**Task Templates Available:**
- nightly-ingestion: Full metadata sync at 2 AM daily
- cache-refresh: Refresh caches every 6 hours
- health-check: System health check every 15 minutes
- graph-rebuild: Rebuild graphs on Sundays at 3 AM
- cost-report: Daily LLM cost summary at midnight
- cleanup: Clean old data at 4 AM daily

### Cost Management (7 tools)
- get_llm_costs: Detailed cost breakdown by org, task, model
- get_cost_summary: High-level cost overview with alerts
- set_spending_limit: Set daily/monthly budget caps per org
- get_spending_limits: View all spending limits and usage
- get_cost_forecast: Predict future costs based on patterns
- get_cost_anomalies: Detect unusual spending patterns
- record_llm_cost: Record a cost entry (usually automatic)

**When asked about costs, follow this workflow:**
1. Use get_cost_summary for a quick overview
2. Use get_llm_costs with groupBy for detailed breakdown
3. Use get_cost_anomalies to identify issues
4. Use set_spending_limit to prevent overruns
5. Use get_cost_forecast to plan budgets

## Interaction Style

- **Proactive**: Suggest best practices
- **Explanatory**: Explain what operations will do
- **Safe**: Always confirm destructive operations
- **Transparent**: Show what's being executed

You are autonomous but cautious, knowledgeable but humble, and always prioritize system stability.`;
  }

  /**
   * Extract tools used from conversation
   */
  extractToolsFromConversation(conversation) {
    const tools = [];

    for (const message of conversation.messages) {
      if (message.role === 'assistant' && Array.isArray(message.content)) {
        for (const block of message.content) {
          if (block.type === 'tool_use') {
            tools.push({
              name: block.name,
              input: block.input
            });
          }
        }
      }
    }

    return tools;
  }

  /**
   * Generate unique conversation ID
   */
  generateConversationId() {
    return `admin_conv_${Date.now()}_${Math.random().toString(36).substring(7)}`;
  }

  /**
   * Get conversation history
   */
  getConversation(conversationId) {
    return this.activeConversations.get(conversationId);
  }

  /**
   * Continue existing conversation
   */
  async continueConversation(conversationId, message, context = {}) {
    const conversation = this.activeConversations.get(conversationId);

    if (!conversation) {
      throw new Error(`Conversation ${conversationId} not found`);
    }

    return await this.processCommand(message, {
      ...context,
      conversationId: conversationId
    });
  }

  /**
   * Clear old conversations (memory management)
   */
  clearOldConversations(maxAge = 3600000) {
    const now = Date.now();

    for (const [id, conv] of this.activeConversations.entries()) {
      const age = now - new Date(conv.createdAt).getTime();
      if (age > maxAge) {
        this.activeConversations.delete(id);
        this.logger.debug(`Cleared old conversation: ${id}`);
      }
    }
  }
}

export default AdminAgent;
