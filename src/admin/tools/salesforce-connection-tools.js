/**
 * Salesforce Connection Management Tools for Claude Admin Agent
 *
 * Intelligent Salesforce connection setup and management
 * Credentials are encrypted at rest using CredentialEncryptionService
 */

import { CredentialEncryptionService } from '../../services/CredentialEncryptionService.js';

// Singleton encryption service
let credentialService = null;
function getCredentialService() {
  if (!credentialService) {
    credentialService = new CredentialEncryptionService();
  }
  return credentialService;
}

export const salesforceConnectionTools = [
  {
    name: 'add_salesforce_connection',
    description: 'Add or update Salesforce connection credentials for an organization. Credentials are encrypted at rest. This configures the OAuth credentials and connection settings needed to integrate with Salesforce.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID to configure Salesforce for'
        },
        instanceUrl: {
          type: 'string',
          description: 'Salesforce instance URL (e.g., "https://na1.salesforce.com" or "https://mydomain.my.salesforce.com")'
        },
        username: {
          type: 'string',
          description: 'Salesforce username/email'
        },
        password: {
          type: 'string',
          description: 'Salesforce password (will be encrypted)'
        },
        securityToken: {
          type: 'string',
          description: 'Salesforce security token (may be optional for some orgs, will be encrypted)'
        },
        clientId: {
          type: 'string',
          description: 'OAuth client ID from Salesforce Connected App'
        },
        clientSecret: {
          type: 'string',
          description: 'OAuth client secret from Salesforce Connected App (will be encrypted)'
        },
        loginUrl: {
          type: 'string',
          description: 'Salesforce login URL (defaults to https://login.salesforce.com for production, https://test.salesforce.com for sandbox)',
          default: 'https://login.salesforce.com'
        },
        isSandbox: {
          type: 'boolean',
          description: 'Is this a Salesforce sandbox?',
          default: false
        },
        testConnection: {
          type: 'boolean',
          description: 'Test the connection after adding credentials',
          default: true
        }
      },
      required: ['orgId', 'instanceUrl', 'username', 'password']
    },
    handler: async (orchestrator, input) => {
      try {
        const store = orchestrator.arango;
        const orgCollection = store.db.collection('organizations');
        const encryptionService = getCredentialService();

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

        // Build full password with security token for storage
        const fullPassword = input.password + (input.securityToken || '');

        // Encrypt sensitive credentials
        const encryptedCredentials = {
          username: input.username,
          password: encryptionService.encrypt(fullPassword),
          clientSecret: input.clientSecret ? encryptionService.encrypt(input.clientSecret) : null
        };

        // Prepare Salesforce connection config (credentials encrypted)
        const loginUrl = input.isSandbox ? 'https://test.salesforce.com' : (input.loginUrl || 'https://login.salesforce.com');
        const salesforceConfig = {
          instanceUrl: input.instanceUrl,
          loginUrl: loginUrl,
          isSandbox: input.isSandbox || false,
          authType: 'username_password',
          active: true,
          // Encrypted credentials
          credentials: encryptedCredentials,
          // Non-sensitive config
          clientId: input.clientId || null,
          connectedAt: new Date().toISOString(),
          // Legacy fields for backward compatibility (will be removed)
          username: input.username
        };

        // Test connection if requested
        let connectionTest = null;
        if (input.testConnection) {
          try {
            const jsforce = await import('jsforce');
            const conn = new jsforce.Connection({
              loginUrl: loginUrl
            });

            await conn.login(input.username, fullPassword);

            connectionTest = {
              success: true,
              organizationId: conn.userInfo?.organizationId,
              userId: conn.userInfo?.id,
              instanceUrl: conn.instanceUrl,
              message: 'Connection test successful'
            };

            // Update with actual instance URL
            salesforceConfig.instanceUrl = conn.instanceUrl;

          } catch (error) {
            connectionTest = {
              success: false,
              error: error.message,
              message: 'Connection test failed - credentials saved but may be invalid'
            };
          }
        }

        // Update organization with Salesforce config
        await orgCollection.update(org._key, {
          salesforce: salesforceConfig,
          updated_at: new Date().toISOString()
        });

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'add_salesforce_connection',
          actor: 'claude-admin-agent',
          resource: input.orgId,
          resourceType: 'salesforce-connection',
          operation: 'create',
          changes: {
            instanceUrl: salesforceConfig.instanceUrl,
            username: salesforceConfig.username,
            isSandbox: salesforceConfig.isSandbox
          },
          status: connectionTest?.success ? 'success' : 'success-with-warning',
          metadata: {
            tested: input.testConnection,
            connectionTestResult: connectionTest
          }
        });

        return {
          success: true,
          message: `Salesforce connection configured for organization ${input.orgId}`,
          connection: {
            orgId: input.orgId,
            instanceUrl: salesforceConfig.instanceUrl,
            username: salesforceConfig.username,
            isSandbox: salesforceConfig.isSandbox,
            connectedAt: salesforceConfig.connectedAt
          },
          connectionTest: connectionTest,
          nextSteps: connectionTest?.success
            ? [
                'Start metadata discovery using discover_salesforce_metadata tool',
                'Enable workflows feature if needed',
                'Configure services using configure_org_services tool'
              ]
            : [
                'Verify Salesforce credentials are correct',
                'Check security token if required',
                'Retry connection test'
              ]
        };

      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: 'add_salesforce_connection',
          actor: 'claude-admin-agent',
          resource: input.orgId,
          resourceType: 'salesforce-connection',
          operation: 'create',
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
    name: 'test_salesforce_connection',
    description: 'Test an existing Salesforce connection to verify credentials are still valid.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID to test Salesforce connection for'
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

        if (!org.salesforce || !org.salesforce.username) {
          return {
            success: false,
            error: 'No Salesforce connection configured for this organization',
            suggestion: 'Use add_salesforce_connection tool to configure Salesforce'
          };
        }

        const sfConfig = org.salesforce;
        let username, password;

        // Handle both encrypted (new) and legacy (unencrypted) credentials
        if (sfConfig.credentials?.password?.encrypted) {
          // New encrypted format
          const encryptionService = getCredentialService();
          username = sfConfig.credentials.username;
          password = encryptionService.decrypt(sfConfig.credentials.password);
        } else if (sfConfig.password) {
          // Legacy plaintext format
          username = sfConfig.username;
          password = sfConfig.password + (sfConfig.securityToken || '');
        } else {
          return {
            success: false,
            error: 'No valid credentials found in Salesforce config',
            suggestion: 'Use add_salesforce_connection tool to configure credentials'
          };
        }

        // Test connection
        const jsforce = await import('jsforce');
        const conn = new jsforce.Connection({
          loginUrl: sfConfig.loginUrl || 'https://login.salesforce.com'
        });

        const loginResult = await conn.login(username, password);

        // Get org info
        const orgInfo = await conn.query('SELECT Id, Name, OrganizationType, InstanceName FROM Organization LIMIT 1');

        return {
          success: true,
          message: 'Salesforce connection is valid',
          connection: {
            orgId: input.orgId,
            instanceUrl: conn.instanceUrl,
            username: username,
            userId: loginResult.id,
            organizationId: loginResult.organizationId
          },
          salesforceOrg: orgInfo.records[0],
          testedAt: new Date().toISOString()
        };

      } catch (error) {
        return {
          success: false,
          error: error.message,
          message: 'Salesforce connection test failed',
          suggestion: 'Update credentials using add_salesforce_connection tool'
        };
      }
    }
  },

  {
    name: 'discover_salesforce_metadata',
    description: 'Trigger metadata discovery from Salesforce for an organization. This fetches workflows, fields, objects, and other metadata to populate the cache.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID to discover metadata for'
        },
        metadataTypes: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['workflows', 'fields', 'objects', 'profiles', 'permissions', 'flows', 'all']
          },
          description: 'Types of metadata to discover',
          default: ['all']
        },
        forceRefresh: {
          type: 'boolean',
          description: 'Force refresh even if cache exists',
          default: false
        }
      },
      required: ['orgId']
    },
    handler: async (orchestrator, input) => {
      try {
        const metadataTypes = input.metadataTypes || ['all'];
        const results = {};

        // Test connection first
        const connectionTest = await salesforceConnectionTools.find(t => t.name === 'test_salesforce_connection')
          .handler(orchestrator, { orgId: input.orgId });

        if (!connectionTest.success) {
          return {
            success: false,
            error: 'Salesforce connection is not valid',
            connectionTest: connectionTest
          };
        }

        // Discover workflows
        if (metadataTypes.includes('workflows') || metadataTypes.includes('all')) {
          try {
            const workflowResult = await orchestrator.processRequest({
              action: 'workflows/discover',
              orgId: input.orgId,
              body: { forceRefresh: input.forceRefresh }
            });

            results.workflows = {
              success: workflowResult.success,
              count: workflowResult.data?.workflows?.length || 0,
              cached: !input.forceRefresh
            };
          } catch (error) {
            results.workflows = {
              success: false,
              error: error.message
            };
          }
        }

        // Discover permissions (if service available)
        if (metadataTypes.includes('permissions') || metadataTypes.includes('all')) {
          try {
            if (orchestrator.permissionDiscoveryService) {
              const permissionResult = await orchestrator.permissionDiscoveryService.discover({
                orgId: input.orgId,
                forceRefresh: input.forceRefresh
              });

              results.permissions = {
                success: true,
                profiles: permissionResult.profileCount || 0,
                permissionSets: permissionResult.permissionSetCount || 0
              };
            }
          } catch (error) {
            results.permissions = {
              success: false,
              error: error.message
            };
          }
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'discover_salesforce_metadata',
          actor: 'claude-admin-agent',
          resource: input.orgId,
          resourceType: 'salesforce-metadata',
          operation: 'execute',
          changes: {
            metadataTypes: metadataTypes,
            forceRefresh: input.forceRefresh
          },
          status: 'success',
          metadata: { results: results }
        });

        const successCount = Object.values(results).filter(r => r.success).length;
        const totalCount = Object.keys(results).length;

        return {
          success: successCount === totalCount,
          message: `Discovered ${successCount}/${totalCount} metadata types successfully`,
          results: results,
          discoveredAt: new Date().toISOString(),
          nextSteps: [
            'View workflows using workflow discovery endpoints',
            'Analyze technical debt using technical debt service',
            'Configure coalescing for workflow optimization'
          ]
        };

      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: 'discover_salesforce_metadata',
          actor: 'claude-admin-agent',
          resource: input.orgId,
          resourceType: 'salesforce-metadata',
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
    name: 'remove_salesforce_connection',
    description: 'Remove Salesforce connection from an organization. This is a DESTRUCTIVE operation that requires confirmation.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Organization ID to remove Salesforce connection from'
        },
        confirm: {
          type: 'boolean',
          description: 'Required confirmation for destructive operation',
          default: false
        },
        clearCache: {
          type: 'boolean',
          description: 'Also clear cached Salesforce metadata',
          default: false
        }
      },
      required: ['orgId', 'confirm']
    },
    handler: async (orchestrator, input) => {
      // Safety check
      if (!input.confirm) {
        return {
          success: false,
          error: 'Removing Salesforce connection requires explicit confirmation. Set confirm: true to proceed.',
          warning: 'This will disconnect Salesforce and may impact service functionality.',
          action_required: 'Add confirm: true to remove the connection'
        };
      }

      try {
        const store = orchestrator.arango;
        const orgCollection = store.db.collection('organizations');

        // Get org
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

        // Remove Salesforce config
        await orgCollection.update(org._key, {
          salesforce: null,
          updated_at: new Date().toISOString()
        });

        // Clear cache if requested
        if (input.clearCache && orchestrator.cache) {
          const cacheKeys = [
            `org:${input.orgId}:workflows`,
            `org:${input.orgId}:metadata`,
            `org:${input.orgId}:permissions`
          ];

          for (const key of cacheKeys) {
            try {
              await orchestrator.cache.delete(key);
            } catch (error) {
              // Ignore cache deletion errors
            }
          }
        }

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: 'remove_salesforce_connection',
          actor: 'claude-admin-agent',
          resource: input.orgId,
          resourceType: 'salesforce-connection',
          operation: 'delete',
          changes: {
            previousConnection: {
              instanceUrl: org.salesforce?.instanceUrl,
              username: org.salesforce?.username
            }
          },
          status: 'success',
          metadata: { clearCache: input.clearCache }
        });

        return {
          success: true,
          message: `Salesforce connection removed from organization ${input.orgId}`,
          cacheCleared: input.clearCache
        };

      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: 'remove_salesforce_connection',
          actor: 'claude-admin-agent',
          resource: input.orgId,
          resourceType: 'salesforce-connection',
          operation: 'delete',
          status: 'error',
          metadata: { error: error.message }
        });

        return {
          success: false,
          error: error.message
        };
      }
    }
  }
];

export default salesforceConnectionTools;
