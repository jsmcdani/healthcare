/**
 * Service Auto-Configuration Tools for Claude Admin Agent
 *
 * Intelligent service setup and configuration for organizations
 */

export const serviceConfigurationTools = [
  {
    name: 'configure_org_services',
    description: 'Automatically configure all available services for an organization based on enabled features. This sets up the complete service stack intelligently.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID to configure services for'
        },
        services: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['workflows', 'permissions', 'technical_debt', 'coalescing', 'all']
          },
          description: 'Services to configure (defaults to all enabled features)',
          default: ['all']
        },
        autoDiscover: {
          type: 'boolean',
          description: 'Automatically trigger metadata discovery from Salesforce',
          default: true
        }
      },
      required: ['orgId']
    },
    handler: async (orchestrator, input) => {
      try {
        const store = orchestrator.arango;

        // Get organization
        const query = `
          FOR org IN organizations
            FILTER org.orgId == @orgId
            RETURN org
        `;

        const cursor = await store.db.query(query, { orgId: input.orgId });
        const orgs = await cursor.all();

        if (orgs.length === 0) {
          return {
            success: false,
            error: `Organization ${input.orgId} not found`
          };
        }

        const org = orgs[0];
        const features = org.settings?.features || [];
        const servicesToConfigure = input.services?.includes('all')
          ? features
          : input.services || features;

        const results = {
          configured: [],
          skipped: [],
          errors: []
        };

        // Check Salesforce connection
        const hasSalesforceConnection = org.salesforce &&
          org.salesforce.instanceUrl &&
          org.salesforce.username;

        if (!hasSalesforceConnection && input.autoDiscover) {
          results.errors.push({
            service: 'salesforce-connection',
            error: 'No Salesforce connection configured',
            suggestion: 'Use add_salesforce_connection tool first'
          });
        }

        // Configure workflow services
        if (servicesToConfigure.includes('workflows')) {
          try {
            // Check if workflow discovery service is available
            if (orchestrator.workflowDiscoveryService) {
              // Auto-discover workflows if Salesforce is connected
              if (hasSalesforceConnection && input.autoDiscover) {
                const discoveryResult = await orchestrator.processRequest({
                  action: 'workflows/discover',
                  orgId: input.orgId,
                  body: { forceRefresh: false }
                });

                results.configured.push({
                  service: 'workflow-discovery',
                  status: 'configured',
                  workflowCount: discoveryResult.data?.workflows?.length || 0,
                  cached: true
                });
              } else {
                results.configured.push({
                  service: 'workflow-discovery',
                  status: 'ready',
                  note: 'Service available, awaiting metadata discovery'
                });
              }
            } else {
              results.skipped.push({
                service: 'workflow-discovery',
                reason: 'Service not initialized in orchestrator'
              });
            }

            // Enable workflow coalescing if service available
            if (orchestrator.workflowPrefilterService) {
              results.configured.push({
                service: 'workflow-coalescing',
                status: 'ready',
                note: 'Service available for workflow optimization'
              });
            }

          } catch (error) {
            results.errors.push({
              service: 'workflows',
              error: error.message
            });
          }
        }

        // Configure permission services
        if (servicesToConfigure.includes('permissions')) {
          try {
            if (orchestrator.permissionDiscoveryService) {
              // Auto-discover permissions if Salesforce is connected
              if (hasSalesforceConnection && input.autoDiscover) {
                const permissionResult = await orchestrator.permissionDiscoveryService.discover({
                  orgId: input.orgId,
                  forceRefresh: false
                });

                results.configured.push({
                  service: 'permission-discovery',
                  status: 'configured',
                  profileCount: permissionResult.profileCount || 0,
                  permissionSetCount: permissionResult.permissionSetCount || 0
                });
              } else {
                results.configured.push({
                  service: 'permission-discovery',
                  status: 'ready',
                  note: 'Service available, awaiting metadata discovery'
                });
              }
            } else {
              results.skipped.push({
                service: 'permission-discovery',
                reason: 'Service not initialized'
              });
            }

            // Enable permission analysis if available
            if (orchestrator.permissionSetAnalysisService) {
              results.configured.push({
                service: 'permission-analysis',
                status: 'ready',
                note: 'Service available for permission optimization'
              });
            }

          } catch (error) {
            results.errors.push({
              service: 'permissions',
              error: error.message
            });
          }
        }

        // Configure technical debt services
        if (servicesToConfigure.includes('technical_debt')) {
          try {
            if (orchestrator.workflowConversionAnalytics) {
              results.configured.push({
                service: 'technical-debt-analysis',
                status: 'ready',
                note: 'Service available for workflow-to-flow conversion analysis'
              });
            } else {
              results.skipped.push({
                service: 'technical-debt-analysis',
                reason: 'Service not initialized'
              });
            }
          } catch (error) {
            results.errors.push({
              service: 'technical_debt',
              error: error.message
            });
          }
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'configure_org_services',
          actor: 'claude-admin-agent',
          resource: input.orgId,
          resourceType: 'service-configuration',
          operation: 'execute',
          changes: {
            services: servicesToConfigure,
            autoDiscover: input.autoDiscover
          },
          status: results.errors.length === 0 ? 'success' : 'success-with-warnings',
          metadata: { results: results }
        });

        return {
          success: results.errors.length === 0,
          message: `Configured ${results.configured.length} services for organization ${input.orgId}`,
          results: {
            configured: results.configured,
            skipped: results.skipped,
            errors: results.errors
          },
          summary: {
            total: servicesToConfigure.length,
            configured: results.configured.length,
            skipped: results.skipped.length,
            errors: results.errors.length
          },
          nextSteps: hasSalesforceConnection
            ? [
                'Use workflow discovery endpoints to view workflows',
                'Analyze technical debt if applicable',
                'Configure coalescing for optimization'
              ]
            : [
                'Add Salesforce connection using add_salesforce_connection tool',
                'Run configure_org_services again with autoDiscover: true'
              ]
        };

      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: 'configure_org_services',
          actor: 'claude-admin-agent',
          resource: input.orgId,
          resourceType: 'service-configuration',
          operation: 'execute',
          status: 'error',
          metadata: { error: error.message }
        });

        return {
          success: false,
          error: error.message
        };
      }
    }
  },

  {
    name: 'get_service_status',
    description: 'Get the status of all configured services for an organization, including data availability and cache status.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID to check service status for'
        }
      },
      required: ['orgId']
    },
    handler: async (orchestrator, input) => {
      try {
        const store = orchestrator.arango;
        const cache = orchestrator.cache;

        // Get organization
        const query = `
          FOR org IN organizations
            FILTER org.orgId == @orgId
            RETURN org
        `;

        const cursor = await store.db.query(query, { orgId: input.orgId });
        const orgs = await cursor.all();

        if (orgs.length === 0) {
          return {
            success: false,
            error: `Organization ${input.orgId} not found`
          };
        }

        const org = orgs[0];
        const features = org.settings?.features || [];

        const serviceStatus = {
          salesforce: {
            configured: !!(org.salesforce && org.salesforce.instanceUrl),
            instanceUrl: org.salesforce?.instanceUrl,
            username: org.salesforce?.username,
            connectedAt: org.salesforce?.connectedAt
          },
          workflows: {
            enabled: features.includes('workflows'),
            discoveryService: !!orchestrator.workflowDiscoveryService,
            coalescingService: !!orchestrator.workflowPrefilterService,
            cached: false,
            count: 0
          },
          permissions: {
            enabled: features.includes('permissions'),
            discoveryService: !!orchestrator.permissionDiscoveryService,
            analysisService: !!orchestrator.permissionSetAnalysisService,
            cached: false,
            profileCount: 0,
            permissionSetCount: 0
          },
          technicalDebt: {
            enabled: features.includes('technical_debt'),
            analysisService: !!orchestrator.workflowConversionAnalytics,
            cached: false
          }
        };

        // Check cache for workflows
        if (cache) {
          try {
            const workflowCache = await cache.get(`org:${input.orgId}:workflows`);
            if (workflowCache) {
              serviceStatus.workflows.cached = true;
              serviceStatus.workflows.count = workflowCache.workflows?.length || 0;
            }
          } catch (error) {
            // Cache miss, ignore
          }

          try {
            const permissionCache = await cache.get(`org:${input.orgId}:permissions`);
            if (permissionCache) {
              serviceStatus.permissions.cached = true;
              serviceStatus.permissions.profileCount = permissionCache.profiles?.length || 0;
              serviceStatus.permissions.permissionSetCount = permissionCache.permissionSets?.length || 0;
            }
          } catch (error) {
            // Cache miss, ignore
          }
        }

        return {
          success: true,
          orgId: input.orgId,
          features: features,
          serviceStatus: serviceStatus,
          recommendations: generateRecommendations(serviceStatus, features)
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
    name: 'complete_org_setup',
    description: 'Complete end-to-end organization setup: create org, add Salesforce connection, discover metadata, and configure services. This is a comprehensive setup operation.',
    input_schema: {
      type: 'object',
      properties: {
        orgName: {
          type: 'string',
          description: 'Organization display name'
        },
        customerName: {
          type: 'string',
          description: 'Customer name for grouping'
        },
        department: {
          type: 'string',
          description: 'Department name'
        },
        adminEmail: {
          type: 'string',
          description: 'Admin user email'
        },
        adminPassword: {
          type: 'string',
          description: 'Admin user password'
        },
        salesforceInstanceUrl: {
          type: 'string',
          description: 'Salesforce instance URL'
        },
        salesforceUsername: {
          type: 'string',
          description: 'Salesforce username'
        },
        salesforcePassword: {
          type: 'string',
          description: 'Salesforce password'
        },
        salesforceSecurityToken: {
          type: 'string',
          description: 'Salesforce security token'
        },
        features: {
          type: 'array',
          items: { type: 'string' },
          description: 'Features to enable',
          default: ['workflows', 'permissions', 'technical_debt']
        }
      },
      required: ['orgName', 'adminEmail', 'adminPassword', 'salesforceInstanceUrl', 'salesforceUsername', 'salesforcePassword']
    },
    handler: async (orchestrator, input) => {
      const steps = [];
      let orgId = null;

      try {
        // Step 1: Create organization
        steps.push({ step: 'create_organization', status: 'in_progress' });

        const orgManagementTools = await import('./org-management-tools.js');
        const createOrgTool = orgManagementTools.orgManagementTools.find(t => t.name === 'create_organization');

        const orgResult = await createOrgTool.handler(orchestrator, {
          name: input.orgName,
          customerName: input.customerName,
          department: input.department,
          type: 'business',
          features: input.features || ['workflows', 'permissions', 'technical_debt'],
          adminEmail: input.adminEmail,
          adminPassword: input.adminPassword
        });

        if (!orgResult.success) {
          steps[0].status = 'failed';
          steps[0].error = orgResult.error;
          throw new Error(`Organization creation failed: ${orgResult.error}`);
        }

        orgId = orgResult.organization.orgId;
        steps[0].status = 'completed';
        steps[0].orgId = orgId;

        // Step 2: Add Salesforce connection
        steps.push({ step: 'add_salesforce_connection', status: 'in_progress' });

        const salesforceTools = await import('./salesforce-connection-tools.js');
        const addConnectionTool = salesforceTools.salesforceConnectionTools.find(t => t.name === 'add_salesforce_connection');

        const connectionResult = await addConnectionTool.handler(orchestrator, {
          orgId: orgId,
          instanceUrl: input.salesforceInstanceUrl,
          username: input.salesforceUsername,
          password: input.salesforcePassword,
          securityToken: input.salesforceSecurityToken,
          testConnection: true
        });

        if (!connectionResult.success || !connectionResult.connectionTest?.success) {
          steps[1].status = 'failed';
          steps[1].error = connectionResult.error || connectionResult.connectionTest?.error;
          throw new Error(`Salesforce connection failed: ${connectionResult.error || connectionResult.connectionTest?.error}`);
        }

        steps[1].status = 'completed';

        // Step 3: Discover metadata
        steps.push({ step: 'discover_salesforce_metadata', status: 'in_progress' });

        const discoverMetadataTool = salesforceTools.salesforceConnectionTools.find(t => t.name === 'discover_salesforce_metadata');

        const metadataResult = await discoverMetadataTool.handler(orchestrator, {
          orgId: orgId,
          metadataTypes: ['all'],
          forceRefresh: true
        });

        steps[2].status = metadataResult.success ? 'completed' : 'completed-with-warnings';
        steps[2].results = metadataResult.results;

        // Step 4: Configure services
        steps.push({ step: 'configure_org_services', status: 'in_progress' });

        const configureServicesTool = serviceConfigurationTools.find(t => t.name === 'configure_org_services');

        const serviceResult = await configureServicesTool.handler(orchestrator, {
          orgId: orgId,
          services: ['all'],
          autoDiscover: false // Already discovered in step 3
        });

        steps[3].status = serviceResult.success ? 'completed' : 'completed-with-warnings';
        steps[3].summary = serviceResult.summary;

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'complete_org_setup',
          actor: 'claude-admin-agent',
          resource: orgId,
          resourceType: 'organization-setup',
          operation: 'execute',
          changes: {
            orgName: input.orgName,
            features: input.features,
            steps: steps
          },
          status: 'success',
          metadata: {
            salesforceConnected: true,
            servicesConfigured: serviceResult.summary?.configured || 0
          }
        });

        return {
          success: true,
          message: `Organization "${input.orgName}" setup completed successfully`,
          organization: {
            orgId: orgId,
            name: input.orgName,
            subdomain: orgResult.organization.subdomain,
            adminToken: orgResult.organization.adminUser.token
          },
          steps: steps,
          summary: {
            organizationCreated: true,
            salesforceConnected: true,
            metadataDiscovered: metadataResult.success,
            servicesConfigured: serviceResult.summary?.configured || 0
          },
          nextSteps: [
            `Login with: ${input.adminEmail} / ${input.adminPassword}`,
            `API Token: ${orgResult.organization.adminUser.token}`,
            'Access workflow dashboard to view discovered workflows',
            'Configure coalescing for workflow optimization'
          ]
        };

      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: 'complete_org_setup',
          actor: 'claude-admin-agent',
          resource: orgId || 'unknown',
          resourceType: 'organization-setup',
          operation: 'execute',
          status: 'error',
          metadata: {
            error: error.message,
            steps: steps
          }
        });

        return {
          success: false,
          error: error.message,
          steps: steps,
          partialSetup: orgId !== null,
          recovery: orgId
            ? `Organization ${orgId} was created but setup failed. You can retry individual steps.`
            : 'Setup failed before organization creation. Safe to retry.'
        };
      }
    }
  }
];

// Helper function to generate recommendations
function generateRecommendations(serviceStatus, features) {
  const recommendations = [];

  if (!serviceStatus.salesforce.configured) {
    recommendations.push({
      priority: 'high',
      message: 'Add Salesforce connection to enable metadata discovery',
      action: 'Use add_salesforce_connection tool'
    });
  }

  if (features.includes('workflows') && !serviceStatus.workflows.cached) {
    recommendations.push({
      priority: 'medium',
      message: 'Discover workflows from Salesforce',
      action: 'Use discover_salesforce_metadata tool or configure_org_services with autoDiscover'
    });
  }

  if (features.includes('permissions') && !serviceStatus.permissions.cached) {
    recommendations.push({
      priority: 'medium',
      message: 'Discover permissions from Salesforce',
      action: 'Use discover_salesforce_metadata tool or configure_org_services with autoDiscover'
    });
  }

  if (serviceStatus.workflows.cached && serviceStatus.workflows.count > 10) {
    recommendations.push({
      priority: 'low',
      message: 'Consider workflow coalescing optimization',
      action: 'Use workflow coalescing analysis endpoints'
    });
  }

  return recommendations;
}

export default serviceConfigurationTools;
