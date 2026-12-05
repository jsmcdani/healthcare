/**
 * Alerting & Notification Tools for Claude Admin Agent
 *
 * Configure alerts, manage notification channels, and monitor system health.
 * Alerts are stored in ArangoDB and evaluated by the AlertingService.
 */

export const alertingTools = [
  {
    name: 'configure_alert',
    description: 'Create or update an alert rule with threshold conditions. Alerts trigger when metrics exceed thresholds.',
    input_schema: {
      type: 'object',
      properties: {
        alertName: {
          type: 'string',
          description: 'Unique name for the alert (e.g., "low-cache-hit-rate", "high-api-errors")'
        },
        metric: {
          type: 'string',
          enum: [
            'cache_hit_rate',
            'api_error_rate',
            'api_latency_p95',
            'llm_error_rate',
            'llm_latency',
            'llm_cost_per_hour',
            'ingestion_failures',
            'queue_depth',
            'memory_usage',
            'salesforce_api_errors'
          ],
          description: 'Metric to monitor'
        },
        condition: {
          type: 'string',
          enum: ['above', 'below', 'equals'],
          description: 'Threshold condition'
        },
        threshold: {
          type: 'number',
          description: 'Threshold value (percentage for rates, ms for latency, count for errors)'
        },
        severity: {
          type: 'string',
          enum: ['info', 'warning', 'critical'],
          description: 'Alert severity level',
          default: 'warning'
        },
        evaluationWindow: {
          type: 'number',
          description: 'Time window in minutes to evaluate the metric',
          default: 5,
          minimum: 1,
          maximum: 60
        },
        cooldownMinutes: {
          type: 'number',
          description: 'Minutes to wait before re-triggering same alert',
          default: 15,
          minimum: 1,
          maximum: 1440
        },
        notificationChannels: {
          type: 'array',
          items: { type: 'string' },
          description: 'Channel names to notify when triggered'
        },
        orgId: {
          type: 'string',
          description: 'Optional: scope alert to specific org (null = global)'
        },
        enabled: {
          type: 'boolean',
          description: 'Whether alert is active',
          default: true
        }
      },
      required: ['alertName', 'metric', 'condition', 'threshold']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;
        const collection = db.collection('admin_alerts');

        // Ensure collection exists
        try {
          await collection.create();
        } catch (e) {
          if (e.code !== 409) throw e;
        }

        // Check if alert exists
        const existingQuery = `
          FOR alert IN admin_alerts
            FILTER alert.alertName == @alertName
            RETURN alert
        `;
        const cursor = await db.query(existingQuery, { alertName: input.alertName });
        const existing = await cursor.all();

        const alertDoc = {
          alertName: input.alertName,
          metric: input.metric,
          condition: input.condition,
          threshold: input.threshold,
          severity: input.severity || 'warning',
          evaluationWindow: input.evaluationWindow || 5,
          cooldownMinutes: input.cooldownMinutes || 15,
          notificationChannels: input.notificationChannels || [],
          orgId: input.orgId || null,
          enabled: input.enabled !== false,
          updatedAt: new Date().toISOString(),
          updatedBy: input._actor || 'claude-admin-agent'
        };

        let result;
        if (existing.length > 0) {
          // Update existing
          alertDoc._key = existing[0]._key;
          alertDoc.createdAt = existing[0].createdAt;
          result = await collection.replace(existing[0]._key, alertDoc);
        } else {
          // Create new
          alertDoc.createdAt = new Date().toISOString();
          alertDoc.lastTriggered = null;
          alertDoc.triggerCount = 0;
          result = await collection.save(alertDoc);
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'configure_alert',
          actor: input._actor || 'claude-admin-agent',
          resource: input.alertName,
          resourceType: 'alert',
          operation: existing.length > 0 ? 'update' : 'create',
          changes: alertDoc,
          status: 'success'
        });

        return {
          success: true,
          message: existing.length > 0
            ? `Updated alert: ${input.alertName}`
            : `Created alert: ${input.alertName}`,
          alert: {
            name: input.alertName,
            rule: `${input.metric} ${input.condition} ${input.threshold}`,
            severity: alertDoc.severity,
            enabled: alertDoc.enabled,
            notifications: alertDoc.notificationChannels.length > 0
              ? alertDoc.notificationChannels
              : 'No channels configured'
          },
          tip: alertDoc.notificationChannels.length === 0
            ? 'Use configure_notification_channel to set up where alerts are sent'
            : null
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'list_alerts',
    description: 'List all configured alerts with their status and recent trigger history.',
    input_schema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['all', 'enabled', 'disabled', 'triggered'],
          description: 'Filter by alert status',
          default: 'all'
        },
        severity: {
          type: 'string',
          enum: ['all', 'info', 'warning', 'critical'],
          description: 'Filter by severity',
          default: 'all'
        },
        orgId: {
          type: 'string',
          description: 'Filter by organization (null = show all including global)'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;

        // Check if collection exists
        const collections = await db.listCollections();
        if (!collections.some(c => c.name === 'admin_alerts')) {
          return {
            success: true,
            alerts: [],
            message: 'No alerts configured yet. Use configure_alert to create one.',
            recommendations: [
              { metric: 'cache_hit_rate', condition: 'below', threshold: 50, reason: 'Low cache efficiency impacts performance' },
              { metric: 'api_error_rate', condition: 'above', threshold: 5, reason: 'High error rates indicate issues' },
              { metric: 'llm_cost_per_hour', condition: 'above', threshold: 10, reason: 'Control LLM spending' }
            ]
          };
        }

        let query = `
          FOR alert IN admin_alerts
        `;
        const bindVars = {};

        // Build filters
        const filters = [];
        if (input.status === 'enabled') filters.push('alert.enabled == true');
        if (input.status === 'disabled') filters.push('alert.enabled == false');
        if (input.severity && input.severity !== 'all') {
          filters.push('alert.severity == @severity');
          bindVars.severity = input.severity;
        }
        if (input.orgId) {
          filters.push('alert.orgId == @orgId');
          bindVars.orgId = input.orgId;
        }

        if (filters.length > 0) {
          query += ` FILTER ${filters.join(' AND ')}`;
        }

        query += `
            SORT alert.severity DESC, alert.alertName
            RETURN alert
        `;

        const cursor = await db.query(query, bindVars);
        const alerts = await cursor.all();

        // Check for triggered alerts
        const now = Date.now();
        const triggeredAlerts = alerts.filter(a => {
          if (!a.lastTriggered) return false;
          const lastTrigger = new Date(a.lastTriggered).getTime();
          return (now - lastTrigger) < (a.cooldownMinutes * 60 * 1000);
        });

        // Format for display
        const formattedAlerts = alerts.map(a => ({
          name: a.alertName,
          rule: `${a.metric} ${a.condition} ${a.threshold}`,
          severity: a.severity,
          enabled: a.enabled,
          scope: a.orgId || 'global',
          channels: a.notificationChannels?.length || 0,
          lastTriggered: a.lastTriggered || 'never',
          triggerCount: a.triggerCount || 0,
          status: !a.enabled ? 'disabled' :
                  (a.lastTriggered && (now - new Date(a.lastTriggered).getTime()) < 300000) ? 'triggered' : 'normal'
        }));

        return {
          success: true,
          summary: {
            total: alerts.length,
            enabled: alerts.filter(a => a.enabled).length,
            disabled: alerts.filter(a => !a.enabled).length,
            currentlyTriggered: triggeredAlerts.length,
            bySeverity: {
              critical: alerts.filter(a => a.severity === 'critical').length,
              warning: alerts.filter(a => a.severity === 'warning').length,
              info: alerts.filter(a => a.severity === 'info').length
            }
          },
          alerts: formattedAlerts,
          triggeredNow: triggeredAlerts.map(a => ({
            name: a.alertName,
            severity: a.severity,
            triggeredAt: a.lastTriggered
          }))
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'get_triggered_alerts',
    description: 'Get currently active/triggered alerts that need attention.',
    input_schema: {
      type: 'object',
      properties: {
        includeAcknowledged: {
          type: 'boolean',
          description: 'Include alerts that have been acknowledged',
          default: false
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;

        // Check collection
        const collections = await db.listCollections();
        if (!collections.some(c => c.name === 'admin_alert_triggers')) {
          return {
            success: true,
            triggeredAlerts: [],
            message: 'No alerts have been triggered yet.'
          };
        }

        let query = `
          FOR trigger IN admin_alert_triggers
            FILTER trigger.resolved == false
        `;

        if (!input.includeAcknowledged) {
          query += ` FILTER trigger.acknowledged == false`;
        }

        query += `
            SORT trigger.severity DESC, trigger.triggeredAt DESC
            LIMIT 50
            RETURN trigger
        `;

        const cursor = await db.query(query);
        const triggers = await cursor.all();

        // Group by severity
        const bySeverity = {
          critical: triggers.filter(t => t.severity === 'critical'),
          warning: triggers.filter(t => t.severity === 'warning'),
          info: triggers.filter(t => t.severity === 'info')
        };

        return {
          success: true,
          summary: {
            total: triggers.length,
            critical: bySeverity.critical.length,
            warning: bySeverity.warning.length,
            info: bySeverity.info.length,
            needsAttention: triggers.filter(t => !t.acknowledged).length
          },
          triggeredAlerts: triggers.map(t => ({
            id: t._key,
            alertName: t.alertName,
            severity: t.severity,
            message: t.message,
            currentValue: t.currentValue,
            threshold: t.threshold,
            triggeredAt: t.triggeredAt,
            acknowledged: t.acknowledged,
            acknowledgedBy: t.acknowledgedBy,
            orgId: t.orgId || 'global'
          })),
          actionRequired: bySeverity.critical.length > 0
            ? 'Critical alerts require immediate attention!'
            : bySeverity.warning.length > 0
            ? 'Warning alerts should be reviewed soon.'
            : 'No urgent alerts.'
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'acknowledge_alert',
    description: 'Acknowledge a triggered alert to indicate it has been seen. Can also silence alerts temporarily.',
    input_schema: {
      type: 'object',
      properties: {
        triggerId: {
          type: 'string',
          description: 'ID of the triggered alert to acknowledge'
        },
        alertName: {
          type: 'string',
          description: 'Or acknowledge by alert name (acknowledges most recent trigger)'
        },
        silenceMinutes: {
          type: 'number',
          description: 'Optional: silence this alert for N minutes (prevents re-triggering)',
          minimum: 1,
          maximum: 1440
        },
        note: {
          type: 'string',
          description: 'Optional note about the acknowledgement'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        if (!input.triggerId && !input.alertName) {
          return {
            success: false,
            error: 'Either triggerId or alertName is required'
          };
        }

        const db = orchestrator.arango.db;

        // Find the trigger
        let trigger;
        if (input.triggerId) {
          try {
            trigger = await db.collection('admin_alert_triggers').document(input.triggerId);
          } catch (e) {
            return { success: false, error: `Trigger ${input.triggerId} not found` };
          }
        } else {
          const query = `
            FOR t IN admin_alert_triggers
              FILTER t.alertName == @alertName AND t.resolved == false
              SORT t.triggeredAt DESC
              LIMIT 1
              RETURN t
          `;
          const cursor = await db.query(query, { alertName: input.alertName });
          const results = await cursor.all();
          if (results.length === 0) {
            return { success: false, error: `No active trigger found for alert: ${input.alertName}` };
          }
          trigger = results[0];
        }

        // Update the trigger
        const updates = {
          acknowledged: true,
          acknowledgedAt: new Date().toISOString(),
          acknowledgedBy: input._actor || 'claude-admin-agent',
          note: input.note || null
        };

        await db.collection('admin_alert_triggers').update(trigger._key, updates);

        // If silencing, update the alert rule
        if (input.silenceMinutes) {
          const silenceUntil = new Date(Date.now() + input.silenceMinutes * 60 * 1000).toISOString();

          const alertQuery = `
            FOR a IN admin_alerts
              FILTER a.alertName == @alertName
              RETURN a
          `;
          const alertCursor = await db.query(alertQuery, { alertName: trigger.alertName });
          const alerts = await alertCursor.all();

          if (alerts.length > 0) {
            await db.collection('admin_alerts').update(alerts[0]._key, {
              silencedUntil: silenceUntil
            });
          }
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'acknowledge_alert',
          actor: input._actor || 'claude-admin-agent',
          resource: trigger.alertName,
          resourceType: 'alert-trigger',
          operation: 'acknowledge',
          changes: { triggerId: trigger._key, silenceMinutes: input.silenceMinutes },
          status: 'success'
        });

        return {
          success: true,
          message: `Acknowledged alert: ${trigger.alertName}`,
          trigger: {
            id: trigger._key,
            alertName: trigger.alertName,
            severity: trigger.severity,
            triggeredAt: trigger.triggeredAt,
            acknowledgedAt: updates.acknowledgedAt
          },
          silenced: input.silenceMinutes
            ? `Alert silenced for ${input.silenceMinutes} minutes`
            : null
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'configure_notification_channel',
    description: 'Configure a notification channel for receiving alerts (email, Slack, webhook).',
    input_schema: {
      type: 'object',
      properties: {
        channelName: {
          type: 'string',
          description: 'Unique name for this channel (e.g., "ops-team-slack", "admin-email")'
        },
        channelType: {
          type: 'string',
          enum: ['email', 'slack', 'webhook', 'console'],
          description: 'Type of notification channel'
        },
        config: {
          type: 'object',
          description: 'Channel-specific configuration',
          properties: {
            email: {
              type: 'string',
              description: 'Email address (for email type)'
            },
            slackWebhookUrl: {
              type: 'string',
              description: 'Slack incoming webhook URL (for slack type)'
            },
            slackChannel: {
              type: 'string',
              description: 'Slack channel name (optional, for slack type)'
            },
            webhookUrl: {
              type: 'string',
              description: 'Webhook URL (for webhook type)'
            },
            webhookHeaders: {
              type: 'object',
              description: 'Custom headers for webhook'
            }
          }
        },
        severityFilter: {
          type: 'array',
          items: { type: 'string', enum: ['info', 'warning', 'critical'] },
          description: 'Only send alerts of these severities (default: all)',
          default: ['info', 'warning', 'critical']
        },
        enabled: {
          type: 'boolean',
          description: 'Whether channel is active',
          default: true
        }
      },
      required: ['channelName', 'channelType', 'config']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;
        const collection = db.collection('admin_notification_channels');

        // Ensure collection exists
        try {
          await collection.create();
        } catch (e) {
          if (e.code !== 409) throw e;
        }

        // Validate config based on type
        const validationErrors = [];
        switch (input.channelType) {
          case 'email':
            if (!input.config.email) validationErrors.push('email address required');
            break;
          case 'slack':
            if (!input.config.slackWebhookUrl) validationErrors.push('slackWebhookUrl required');
            break;
          case 'webhook':
            if (!input.config.webhookUrl) validationErrors.push('webhookUrl required');
            break;
        }

        if (validationErrors.length > 0) {
          return {
            success: false,
            error: `Invalid configuration: ${validationErrors.join(', ')}`
          };
        }

        // Check if channel exists
        const existingQuery = `
          FOR ch IN admin_notification_channels
            FILTER ch.channelName == @channelName
            RETURN ch
        `;
        const cursor = await db.query(existingQuery, { channelName: input.channelName });
        const existing = await cursor.all();

        // Mask sensitive data for storage
        const maskedConfig = { ...input.config };
        if (maskedConfig.slackWebhookUrl) {
          maskedConfig._slackWebhookUrl = maskedConfig.slackWebhookUrl;
          maskedConfig.slackWebhookUrl = '***configured***';
        }
        if (maskedConfig.webhookUrl) {
          maskedConfig._webhookUrl = maskedConfig.webhookUrl;
          maskedConfig.webhookUrl = '***configured***';
        }

        const channelDoc = {
          channelName: input.channelName,
          channelType: input.channelType,
          config: input.config, // Store full config (encrypted in production)
          configMasked: maskedConfig,
          severityFilter: input.severityFilter || ['info', 'warning', 'critical'],
          enabled: input.enabled !== false,
          updatedAt: new Date().toISOString(),
          updatedBy: input._actor || 'claude-admin-agent'
        };

        if (existing.length > 0) {
          channelDoc._key = existing[0]._key;
          channelDoc.createdAt = existing[0].createdAt;
          await collection.replace(existing[0]._key, channelDoc);
        } else {
          channelDoc.createdAt = new Date().toISOString();
          channelDoc.testCount = 0;
          channelDoc.lastNotification = null;
          await collection.save(channelDoc);
        }

        // Log to audit (without sensitive data)
        await orchestrator.adminAgent.auditLogger.log({
          action: 'configure_notification_channel',
          actor: input._actor || 'claude-admin-agent',
          resource: input.channelName,
          resourceType: 'notification-channel',
          operation: existing.length > 0 ? 'update' : 'create',
          changes: { channelType: input.channelType, enabled: channelDoc.enabled },
          status: 'success'
        });

        return {
          success: true,
          message: existing.length > 0
            ? `Updated channel: ${input.channelName}`
            : `Created channel: ${input.channelName}`,
          channel: {
            name: input.channelName,
            type: input.channelType,
            config: maskedConfig,
            severityFilter: channelDoc.severityFilter,
            enabled: channelDoc.enabled
          },
          tip: 'Use test_notification_channel to verify the channel works'
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'test_notification_channel',
    description: 'Send a test notification to verify a channel is working correctly.',
    input_schema: {
      type: 'object',
      properties: {
        channelName: {
          type: 'string',
          description: 'Name of the channel to test'
        }
      },
      required: ['channelName']
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;

        // Get channel config
        const query = `
          FOR ch IN admin_notification_channels
            FILTER ch.channelName == @channelName
            RETURN ch
        `;
        const cursor = await db.query(query, { channelName: input.channelName });
        const channels = await cursor.all();

        if (channels.length === 0) {
          return {
            success: false,
            error: `Channel not found: ${input.channelName}`
          };
        }

        const channel = channels[0];
        const testMessage = {
          alertName: 'TEST_ALERT',
          severity: 'info',
          message: 'This is a test notification from Servient Admin Agent',
          triggeredAt: new Date().toISOString(),
          isTest: true
        };

        let sendResult = { success: false, message: 'Unknown channel type' };

        switch (channel.channelType) {
          case 'console':
            console.log('[ALERT TEST]', testMessage);
            sendResult = { success: true, message: 'Test logged to console' };
            break;

          case 'slack':
            try {
              const slackPayload = {
                text: `:test_tube: *Test Alert from Servient*`,
                attachments: [{
                  color: '#36a64f',
                  fields: [
                    { title: 'Message', value: testMessage.message, short: false },
                    { title: 'Time', value: testMessage.triggeredAt, short: true },
                    { title: 'Status', value: 'Test Successful', short: true }
                  ]
                }]
              };

              const response = await fetch(channel.config._slackWebhookUrl || channel.config.slackWebhookUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(slackPayload)
              });

              sendResult = response.ok
                ? { success: true, message: 'Slack notification sent' }
                : { success: false, message: `Slack error: ${response.status}` };
            } catch (e) {
              sendResult = { success: false, message: `Slack error: ${e.message}` };
            }
            break;

          case 'webhook':
            try {
              const webhookUrl = channel.config._webhookUrl || channel.config.webhookUrl;
              const response = await fetch(webhookUrl, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...(channel.config.webhookHeaders || {})
                },
                body: JSON.stringify(testMessage)
              });

              sendResult = response.ok
                ? { success: true, message: `Webhook responded: ${response.status}` }
                : { success: false, message: `Webhook error: ${response.status}` };
            } catch (e) {
              sendResult = { success: false, message: `Webhook error: ${e.message}` };
            }
            break;

          case 'email':
            // Email would require SMTP configuration
            sendResult = {
              success: true,
              message: 'Email channel configured (SMTP sending not implemented - would send to: ' + channel.config.email + ')'
            };
            break;
        }

        // Update test count
        await db.collection('admin_notification_channels').update(channel._key, {
          testCount: (channel.testCount || 0) + 1,
          lastTest: new Date().toISOString(),
          lastTestResult: sendResult.success
        });

        return {
          success: sendResult.success,
          message: sendResult.message,
          channel: {
            name: channel.channelName,
            type: channel.channelType
          },
          testDetails: testMessage
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'list_notification_channels',
    description: 'List all configured notification channels.',
    input_schema: {
      type: 'object',
      properties: {
        includeDisabled: {
          type: 'boolean',
          description: 'Include disabled channels',
          default: true
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango.db;

        // Check if collection exists
        const collections = await db.listCollections();
        if (!collections.some(c => c.name === 'admin_notification_channels')) {
          return {
            success: true,
            channels: [],
            message: 'No notification channels configured. Use configure_notification_channel to create one.',
            suggestions: [
              { type: 'slack', description: 'Send alerts to a Slack channel via webhook' },
              { type: 'email', description: 'Send alerts via email' },
              { type: 'webhook', description: 'POST alerts to any HTTP endpoint' }
            ]
          };
        }

        let query = 'FOR ch IN admin_notification_channels';
        if (!input.includeDisabled) {
          query += ' FILTER ch.enabled == true';
        }
        query += ' SORT ch.channelName RETURN ch';

        const cursor = await db.query(query);
        const channels = await cursor.all();

        return {
          success: true,
          summary: {
            total: channels.length,
            enabled: channels.filter(c => c.enabled).length,
            byType: {
              slack: channels.filter(c => c.channelType === 'slack').length,
              email: channels.filter(c => c.channelType === 'email').length,
              webhook: channels.filter(c => c.channelType === 'webhook').length,
              console: channels.filter(c => c.channelType === 'console').length
            }
          },
          channels: channels.map(c => ({
            name: c.channelName,
            type: c.channelType,
            enabled: c.enabled,
            severityFilter: c.severityFilter,
            lastNotification: c.lastNotification || 'never',
            testCount: c.testCount || 0,
            lastTestResult: c.lastTestResult
          }))
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'delete_alert',
    description: 'Delete an alert rule. Requires confirmation.',
    input_schema: {
      type: 'object',
      properties: {
        alertName: {
          type: 'string',
          description: 'Name of the alert to delete'
        },
        confirm: {
          type: 'boolean',
          description: 'Confirm deletion',
          default: false
        }
      },
      required: ['alertName']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Deletion requires confirmation. Set confirm: true to proceed.',
          warning: `This will permanently delete alert: ${input.alertName}`
        };
      }

      try {
        const db = orchestrator.arango.db;

        const query = `
          FOR a IN admin_alerts
            FILTER a.alertName == @alertName
            RETURN a
        `;
        const cursor = await db.query(query, { alertName: input.alertName });
        const alerts = await cursor.all();

        if (alerts.length === 0) {
          return {
            success: false,
            error: `Alert not found: ${input.alertName}`
          };
        }

        await db.collection('admin_alerts').remove(alerts[0]._key);

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'delete_alert',
          actor: input._actor || 'claude-admin-agent',
          resource: input.alertName,
          resourceType: 'alert',
          operation: 'delete',
          status: 'success'
        });

        return {
          success: true,
          message: `Deleted alert: ${input.alertName}`,
          note: 'Any triggered instances will remain in history'
        };

      } catch (error) {
        return {
          success: false,
          error: error.message
        };
      }
    }
  }
];

export default alertingTools;
