/**
 * Organization Management Tools for Claude Admin Agent
 *
 * Smart, conversational organization management with auto-provisioning
 */

export const orgManagementTools = [
  {
    name: "create_organization",
    description:
      "Create a new organization with complete setup including database collections, admin user, and initial configuration. This is a comprehensive operation that provisions everything needed for a new customer.",
    input_schema: {
      type: "object",
      properties: {
        orgId: {
          type: "string",
          description:
            "Salesforce 18-character organization ID. If not provided, a unique ID will be generated.",
        },
        name: {
          type: "string",
          description:
            'Short org identifier for dropdown/switching (e.g., "ACME-PROD", "CSCSW-FULL")',
        },
        customerName: {
          type: "string",
          description:
            'Full customer/company name for display (e.g., "Acme Corporation", "CSC ServiceWorks, Inc.")',
        },
        department: {
          type: "string",
          description:
            'Department or division name (e.g., "sales", "marketing", "hr"). Used for subdomain generation.',
        },
        type: {
          type: "string",
          enum: ["business", "demo", "sandbox", "trial"],
          description: "Organization type",
          default: "business",
        },
        features: {
          type: "array",
          items: { type: "string" },
          description:
            'Enabled features for this org (e.g., ["workflows", "permissions", "technical_debt"])',
          default: ["workflows"],
        },
        adminEmail: {
          type: "string",
          description: "Admin user email address for this organization",
        },
        adminPassword: {
          type: "string",
          description:
            "Admin user password (minimum 8 characters). Will be securely hashed.",
        },
      },
      required: ["name", "adminEmail", "adminPassword"],
    },
    handler: async (orchestrator, input) => {
      const { PlatformProvisioner } =
        await import("../../../scripts/provision-platform.js");

      // Generate orgId if not provided
      const orgId =
        input.orgId ||
        `ORG${Date.now()}${Math.random().toString(36).substring(2, 9).toUpperCase()}`;

      try {
        const provisioner = new PlatformProvisioner();
        await provisioner.connect();

        // Provision organization with all collections and setup
        const result = await provisioner.provisionOrganization({
          orgId,
          name: input.name,
          type: input.type || "business",
          features: input.features || ["workflows"],
          adminEmail: input.adminEmail,
          adminPassword: input.adminPassword,
          customerName: input.customerName,
          department: input.department,
        });

        await provisioner.disconnect();

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: "create_organization",
          actor: "claude-admin-agent",
          resource: orgId,
          resourceType: "organization",
          operation: "create",
          changes: {
            name: input.name,
            type: input.type,
            features: input.features,
          },
          status: "success",
          metadata: {
            adminEmail: input.adminEmail,
            customerName: input.customerName,
            department: input.department,
          },
        });

        return {
          success: true,
          organization: {
            orgId: result.orgId,
            name: result.name, // Short identifier for dropdown
            customerName: result.customerName, // Full company name
            type: result.type,
            subdomain: result.subdomain,
            status: result.status,
            features: result.features,
            adminUser: {
              email: result.adminUser?.email,
              token: result.adminUser?.token,
            },
            collections: result.collections,
            createdAt: result.createdAt,
          },
          message: `Organization "${input.name}" (${input.customerName || "no customer name"}) created successfully`,
          nextSteps: [
            "Add Salesforce connection using add_salesforce_connection tool",
            "Configure services using configure_org_services tool",
            "Invite additional users if needed",
          ],
        };
      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: "create_organization",
          actor: "claude-admin-agent",
          resource: orgId,
          resourceType: "organization",
          operation: "create",
          status: "error",
          metadata: { error: error.message },
        });

        return {
          success: false,
          error: error.message,
        };
      }
    },
  },

  {
    name: "audit_organizations",
    description:
      "Audit all organizations to identify those with missing or invalid Salesforce configurations. Use this before go-live to ensure registry is clean.",
    input_schema: {
      type: "object",
      properties: {
        fix: {
          type: "boolean",
          description: "If true, delete organizations without valid Salesforce config",
          default: false,
        },
      },
    },
    handler: async (orchestrator, input) => {
      try {
        const store = orchestrator.arango;

        // Query all orgs with their Salesforce config status
        const query = `
          FOR org IN organizations
            RETURN {
              _key: org._key,
              orgId: org.orgId,
              name: org.name,
              customerName: org.customer_name,
              status: org.status,
              hasSalesforceConfig: org.salesforce != null,
              hasCredentials: org.salesforce.credentials != null OR org.salesforce.password != null,
              salesforceUsername: org.salesforce.username,
              salesforceActive: org.salesforce.active
            }
        `;

        const cursor = await store.db.query(query);
        const orgs = await cursor.all();

        const validOrgs = orgs.filter(o => o.hasSalesforceConfig && o.hasCredentials);
        const invalidOrgs = orgs.filter(o => !o.hasSalesforceConfig || !o.hasCredentials);

        let deletedCount = 0;
        if (input.fix && invalidOrgs.length > 0) {
          const orgCollection = store.db.collection("organizations");
          for (const org of invalidOrgs) {
            await orgCollection.remove(org._key);
            deletedCount++;

            // Also remove from Redis OrgRegistry if exists
            if (orchestrator.orgRegistry) {
              await orchestrator.orgRegistry.unregisterOrg(org.orgId);
            }
          }

          // Log audit
          await orchestrator.adminAgent.auditLogger.log({
            action: "audit_organizations_cleanup",
            actor: "claude-admin-agent",
            resource: "organizations",
            resourceType: "organization",
            operation: "delete",
            changes: { deletedOrgs: invalidOrgs.map(o => o.orgId) },
            status: "success",
          });
        }

        return {
          success: true,
          summary: {
            totalOrgs: orgs.length,
            validOrgs: validOrgs.length,
            invalidOrgs: invalidOrgs.length,
            deleted: deletedCount,
          },
          validOrganizations: validOrgs.map(o => ({
            orgId: o.orgId,
            name: o.name,
            customerName: o.customerName,
            salesforceUsername: o.salesforceUsername,
          })),
          invalidOrganizations: invalidOrgs.map(o => ({
            orgId: o.orgId,
            name: o.name,
            reason: !o.hasSalesforceConfig ? "No Salesforce config" : "No credentials",
          })),
          action: input.fix
            ? `Deleted ${deletedCount} invalid organizations`
            : "Run with fix=true to delete invalid organizations",
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    },
  },

  {
    name: "list_organizations",
    description:
      "List all organizations in the system with their status, features, and connection information. Useful for getting an overview of all customers.",
    input_schema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: ["active", "inactive", "suspended", "trial"],
          description: "Filter by organization status",
        },
        customerName: {
          type: "string",
          description: "Filter by customer name",
        },
        includeStats: {
          type: "boolean",
          description:
            "Include usage statistics (user count, workflow count, etc.)",
          default: true,
        },
      },
    },
    handler: async (orchestrator, input) => {
      try {
        const store = orchestrator.arango;

        // Build query
        let filterClauses = [];
        const bindVars = {};

        if (input.status) {
          filterClauses.push("org.status == @status");
          bindVars.status = input.status;
        }

        if (input.customerName) {
          filterClauses.push("org.customer_name == @customerName");
          bindVars.customerName = input.customerName;
        }

        const filterClause =
          filterClauses.length > 0
            ? `FILTER ${filterClauses.join(" AND ")}`
            : "";

        const query = `
          FOR org IN organizations
            ${filterClause}
            SORT org.created_at DESC
            RETURN {
              orgId: org.orgId,
              name: org.name,
              customerName: org.customer_name,
              department: org.department,
              subdomain: org.subdomain,
              type: org.type,
              status: org.status,
              features: org.settings.features,
              createdAt: org.created_at,
              hasSalesforceConnection: org.salesforce != null
            }
        `;

        const cursor = await store.db.query(query, bindVars);
        const organizations = await cursor.all();

        // Get stats if requested
        if (input.includeStats) {
          for (const org of organizations) {
            const userCount = await store.db.query(
              `
              FOR user IN users
                FILTER user.orgId == @orgId
                COLLECT WITH COUNT INTO count
                RETURN count
            `,
              { orgId: org.orgId },
            );

            org.userCount = (await userCount.all())[0] || 0;
          }
        }

        return {
          success: true,
          organizations,
          count: organizations.length,
          summary: {
            total: organizations.length,
            active: organizations.filter((o) => o.status === "active").length,
            withSalesforce: organizations.filter(
              (o) => o.hasSalesforceConnection,
            ).length,
          },
        };
      } catch (error) {
        return {
          success: false,
          error: error.message,
        };
      }
    },
  },

  {
    name: "get_organization",
    description:
      "Get detailed information about a specific organization including configuration, users, and services.",
    input_schema: {
      type: "object",
      properties: {
        orgId: {
          type: "string",
          description: "Organization ID to retrieve",
        },
      },
      required: ["orgId"],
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
            error: `Organization ${input.orgId} not found`,
          };
        }

        const org = orgs[0];

        // Get users
        const userCursor = await store.db.query(
          `
          FOR user IN users
            FILTER user.orgId == @orgId
            RETURN {
              email: user.email,
              role: user.role,
              status: user.status,
              createdAt: user.createdAt
            }
        `,
          { orgId: input.orgId },
        );
        const users = await userCursor.all();

        // Get collections
        const collections = await store.db.listCollections();
        const orgCollections = collections
          .filter((c) => c.name.startsWith(`org_${input.orgId}_`))
          .map((c) => c.name);

        // Check for Salesforce connection
        const hasSalesforceConnection =
          org.salesforce &&
          org.salesforce.instanceUrl &&
          org.salesforce.accessToken;

        return {
          success: true,
          organization: {
            orgId: org.orgId,
            name: org.name,
            customerName: org.customer_name,
            department: org.department,
            subdomain: org.subdomain,
            type: org.type,
            status: org.status,
            features: org.settings?.features || [],
            createdAt: org.created_at,
            updatedAt: org.updated_at,
            salesforce: hasSalesforceConnection
              ? {
                  connected: true,
                  instanceUrl: org.salesforce.instanceUrl,
                  username: org.salesforce.username,
                  connectedAt: org.salesforce.connectedAt,
                }
              : {
                  connected: false,
                },
            users: users,
            userCount: users.length,
            collections: orgCollections,
            collectionCount: orgCollections.length,
          },
        };
      } catch (error) {
        return {
          success: false,
          error: error.message,
        };
      }
    },
  },

  {
    name: "update_organization",
    description:
      "Update organization settings including name, features, status, or other configuration.",
    input_schema: {
      type: "object",
      properties: {
        orgId: {
          type: "string",
          description: "Organization ID to update",
        },
        name: {
          type: "string",
          description:
            'Short org identifier for dropdown/switching (e.g., "ACME-PROD")',
        },
        customerName: {
          type: "string",
          description:
            'Full customer/company name for display (e.g., "Acme Corporation")',
        },
        status: {
          type: "string",
          enum: ["active", "inactive", "suspended", "trial"],
          description: "Update organization status",
        },
        features: {
          type: "array",
          items: { type: "string" },
          description:
            'Replace features list (e.g., ["workflows", "permissions", "technical_debt"])',
        },
        addFeatures: {
          type: "array",
          items: { type: "string" },
          description: "Add features to existing list",
        },
        removeFeatures: {
          type: "array",
          items: { type: "string" },
          description: "Remove features from existing list",
        },
      },
      required: ["orgId"],
    },
    handler: async (orchestrator, input) => {
      try {
        const store = orchestrator.arango;
        const orgCollection = store.db.collection("organizations");

        // Get current org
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
            error: `Organization ${input.orgId} not found`,
          };
        }

        const org = orgs[0];
        const updates = { updated_at: new Date().toISOString() };
        const changes = {};

        // Update name (short identifier)
        if (input.name) {
          updates.name = input.name;
          changes.name = { from: org.name, to: input.name };
        }

        // Update customerName (full company name)
        if (input.customerName) {
          updates.customerName = input.customerName;
          updates["metadata.customerName"] = input.customerName;
          changes.customerName = {
            from: org.customerName || org.metadata?.customerName,
            to: input.customerName,
          };
        }

        // Update status
        if (input.status) {
          updates.status = input.status;
          changes.status = { from: org.status, to: input.status };
        }

        // Update features
        if (input.features) {
          updates["settings.features"] = input.features;
          changes.features = {
            from: org.settings?.features,
            to: input.features,
          };
        } else if (input.addFeatures || input.removeFeatures) {
          let currentFeatures = org.settings?.features || [];

          if (input.addFeatures) {
            currentFeatures = [
              ...new Set([...currentFeatures, ...input.addFeatures]),
            ];
          }

          if (input.removeFeatures) {
            currentFeatures = currentFeatures.filter(
              (f) => !input.removeFeatures.includes(f),
            );
          }

          updates["settings.features"] = currentFeatures;
          changes.features = {
            from: org.settings?.features,
            to: currentFeatures,
          };
        }

        // Apply updates
        await orgCollection.update(org._key, updates);

        // Log to audit
        await orchestrator.adminAgent.auditLogger.log({
          action: "update_organization",
          actor: "claude-admin-agent",
          resource: input.orgId,
          resourceType: "organization",
          operation: "update",
          changes: changes,
          status: "success",
        });

        return {
          success: true,
          organization: {
            orgId: input.orgId,
            ...updates,
          },
          changes: changes,
          message: `Organization ${input.orgId} updated successfully`,
        };
      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: "update_organization",
          actor: "claude-admin-agent",
          resource: input.orgId,
          resourceType: "organization",
          operation: "update",
          status: "error",
          metadata: { error: error.message },
        });

        return {
          success: false,
          error: error.message,
        };
      }
    },
  },

  {
    name: "delete_organization",
    description:
      "Delete (deactivate) an organization. This is a DESTRUCTIVE operation that requires confirmation. The organization will be marked as deleted but data will be preserved for recovery.",
    input_schema: {
      type: "object",
      properties: {
        orgId: {
          type: "string",
          description: "Organization ID to delete",
        },
        confirm: {
          type: "boolean",
          description:
            "Required confirmation for destructive operation. Must be true.",
          default: false,
        },
        preserveData: {
          type: "boolean",
          description:
            "Preserve organization data for potential recovery (recommended)",
          default: true,
        },
      },
      required: ["orgId", "confirm"],
    },
    handler: async (orchestrator, input) => {
      // Safety check
      if (!input.confirm) {
        return {
          success: false,
          error:
            "Organization deletion requires explicit confirmation. Set confirm: true to proceed.",
          warning:
            "This is a destructive operation that will deactivate the organization.",
          action_required: "Add confirm: true to delete the organization",
        };
      }

      try {
        const store = orchestrator.arango;
        const orgCollection = store.db.collection("organizations");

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
            error: `Organization ${input.orgId} not found`,
          };
        }

        const org = orgs[0];

        // Update to deleted status
        await orgCollection.update(org._key, {
          status: "deleted",
          deleted_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });

        // Log to audit (critical operation)
        await orchestrator.adminAgent.auditLogger.log({
          action: "delete_organization",
          actor: "claude-admin-agent",
          resource: input.orgId,
          resourceType: "organization",
          operation: "delete",
          changes: {
            status: { from: org.status, to: "deleted" },
            preserveData: input.preserveData,
          },
          status: "success",
          metadata: {
            orgName: org.name,
            customerName: org.customer_name,
          },
        });

        return {
          success: true,
          message: `Organization ${input.orgId} deleted successfully`,
          organization: {
            orgId: input.orgId,
            name: org.name,
            status: "deleted",
            deletedAt: new Date().toISOString(),
          },
          dataPreserved: input.preserveData,
          note: input.preserveData
            ? "Organization data preserved for recovery"
            : "Organization data marked for cleanup",
        };
      } catch (error) {
        await orchestrator.adminAgent.auditLogger.log({
          action: "delete_organization",
          actor: "claude-admin-agent",
          resource: input.orgId,
          resourceType: "organization",
          operation: "delete",
          status: "error",
          metadata: { error: error.message },
        });

        return {
          success: false,
          error: error.message,
        };
      }
    },
  },

  // ===========================================
  // PREMIUM GATING & LICENSING TOOLS
  // ===========================================

  {
    name: "set_premium_gating",
    description:
      "Enable or disable premium feature gating globally. When disabled, all premium features are accessible to everyone (useful for dev/demo).",
    input_schema: {
      type: "object",
      properties: {
        enabled: {
          type: "boolean",
          description: "true = enforce premium checks, false = all features unlocked globally",
        },
      },
      required: ["enabled"],
    },
    handler: async (orchestrator, input) => {
      try {
        const result = await orchestrator.orgRegistry.setPremiumGatingEnabled(input.enabled);

        await orchestrator.adminAgent.auditLogger.log({
          action: "set_premium_gating",
          actor: "claude-admin-agent",
          resource: "global",
          resourceType: "settings",
          operation: "update",
          changes: { premiumGatingEnabled: input.enabled },
          status: "success",
        });

        return {
          success: true,
          premiumGatingEnabled: input.enabled,
          message: input.enabled
            ? "Premium gating ENABLED - tier checks are now enforced"
            : "Premium gating DISABLED - all features unlocked for everyone",
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    },
  },

  {
    name: "get_premium_gating_status",
    description:
      "Get current premium gating status including global setting and overview of org/customer unlock modes.",
    input_schema: {
      type: "object",
      properties: {},
    },
    handler: async (orchestrator, input) => {
      try {
        const globalEnabled = await orchestrator.orgRegistry.isPremiumGatingEnabled();
        const globalSettings = await orchestrator.orgRegistry.getGlobalSettings();
        const customers = await orchestrator.orgRegistry.getAllCustomers();
        const { inbound, outbound } = await orchestrator.orgRegistry.getAllOrgs();

        // Count unlock modes
        const orgUnlockModes = { demo: 0, trial: 0, production: 0 };
        const customerUnlockModes = { demo: 0, trial: 0, production: 0 };

        [...inbound, ...outbound].forEach(org => {
          const mode = org.unlockMode || 'production';
          orgUnlockModes[mode] = (orgUnlockModes[mode] || 0) + 1;
        });

        customers.forEach(customer => {
          const mode = customer.unlockMode || 'production';
          customerUnlockModes[mode] = (customerUnlockModes[mode] || 0) + 1;
        });

        return {
          success: true,
          status: {
            globalPremiumGatingEnabled: globalEnabled,
            summary: globalEnabled
              ? "Premium checks are ENFORCED (unless org/customer is in demo/trial mode)"
              : "Premium checks are DISABLED globally - all features unlocked",
          },
          orgUnlockModes,
          customerUnlockModes,
          totalOrgs: inbound.length + outbound.length,
          totalCustomers: customers.length,
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    },
  },

  {
    name: "set_org_unlock_mode",
    description:
      "Set unlock mode for a specific org. 'demo' or 'trial' bypasses premium checks, 'production' enforces tier checks.",
    input_schema: {
      type: "object",
      properties: {
        orgId: {
          type: "string",
          description: "Organization ID",
        },
        mode: {
          type: "string",
          enum: ["production", "demo", "trial"],
          description: "production = enforce tier checks, demo/trial = all features unlocked",
        },
      },
      required: ["orgId", "mode"],
    },
    handler: async (orchestrator, input) => {
      try {
        const result = await orchestrator.orgRegistry.setOrgUnlockMode(input.orgId, input.mode);

        if (!result) {
          return { success: false, error: `Organization ${input.orgId} not found` };
        }

        await orchestrator.adminAgent.auditLogger.log({
          action: "set_org_unlock_mode",
          actor: "claude-admin-agent",
          resource: input.orgId,
          resourceType: "organization",
          operation: "update",
          changes: { unlockMode: input.mode },
          status: "success",
        });

        return {
          success: true,
          orgId: input.orgId,
          unlockMode: input.mode,
          message: input.mode === 'production'
            ? `Org ${input.orgId} now enforces tier-based premium checks`
            : `Org ${input.orgId} is in ${input.mode.toUpperCase()} mode - all features unlocked`,
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    },
  },

  {
    name: "set_customer_unlock_mode",
    description:
      "Set unlock mode for a customer (applies to all their orgs unless org has its own override).",
    input_schema: {
      type: "object",
      properties: {
        customerName: {
          type: "string",
          description: "Customer name identifier",
        },
        mode: {
          type: "string",
          enum: ["production", "demo", "trial"],
          description: "production = enforce tier checks, demo/trial = all features unlocked",
        },
      },
      required: ["customerName", "mode"],
    },
    handler: async (orchestrator, input) => {
      try {
        const result = await orchestrator.orgRegistry.setCustomerUnlockMode(input.customerName, input.mode);

        await orchestrator.adminAgent.auditLogger.log({
          action: "set_customer_unlock_mode",
          actor: "claude-admin-agent",
          resource: input.customerName,
          resourceType: "customer",
          operation: "update",
          changes: { unlockMode: input.mode },
          status: "success",
        });

        return {
          success: true,
          customerName: input.customerName,
          unlockMode: input.mode,
          message: input.mode === 'production'
            ? `Customer "${input.customerName}" now enforces tier-based premium checks`
            : `Customer "${input.customerName}" is in ${input.mode.toUpperCase()} mode - all features unlocked for all their orgs`,
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    },
  },

  {
    name: "set_org_tier",
    description:
      "Set subscription tier for an org. Tier determines which premium features are accessible.",
    input_schema: {
      type: "object",
      properties: {
        orgId: {
          type: "string",
          description: "Organization ID",
        },
        tier: {
          type: "string",
          enum: ["free", "trial", "professional", "enterprise", "unlimited"],
          description: "Subscription tier",
        },
        licenseType: {
          type: "string",
          description: "Optional license type for more granular tracking",
        },
      },
      required: ["orgId", "tier"],
    },
    handler: async (orchestrator, input) => {
      try {
        const result = await orchestrator.orgRegistry.setOrgTier(input.orgId, input.tier, input.licenseType);

        if (!result) {
          return { success: false, error: `Organization ${input.orgId} not found` };
        }

        await orchestrator.adminAgent.auditLogger.log({
          action: "set_org_tier",
          actor: "claude-admin-agent",
          resource: input.orgId,
          resourceType: "organization",
          operation: "update",
          changes: { tier: input.tier, licenseType: input.licenseType },
          status: "success",
        });

        return {
          success: true,
          orgId: input.orgId,
          tier: input.tier,
          licenseType: input.licenseType || input.tier,
          message: `Org ${input.orgId} set to ${input.tier.toUpperCase()} tier`,
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    },
  },

  {
    name: "set_customer_tier",
    description:
      "Set default subscription tier for a customer (applies to all their orgs unless org has its own tier).",
    input_schema: {
      type: "object",
      properties: {
        customerName: {
          type: "string",
          description: "Customer name identifier",
        },
        tier: {
          type: "string",
          enum: ["free", "trial", "professional", "enterprise", "unlimited"],
          description: "Subscription tier",
        },
      },
      required: ["customerName", "tier"],
    },
    handler: async (orchestrator, input) => {
      try {
        const result = await orchestrator.orgRegistry.setCustomerTier(input.customerName, input.tier);

        await orchestrator.adminAgent.auditLogger.log({
          action: "set_customer_tier",
          actor: "claude-admin-agent",
          resource: input.customerName,
          resourceType: "customer",
          operation: "update",
          changes: { tier: input.tier },
          status: "success",
        });

        return {
          success: true,
          customerName: input.customerName,
          tier: input.tier,
          message: `Customer "${input.customerName}" set to ${input.tier.toUpperCase()} tier (default for all their orgs)`,
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    },
  },

  {
    name: "get_org_licensing",
    description:
      "Get complete licensing and premium status for an org including tier, unlock mode, and effective settings.",
    input_schema: {
      type: "object",
      properties: {
        orgId: {
          type: "string",
          description: "Organization ID",
        },
      },
      required: ["orgId"],
    },
    handler: async (orchestrator, input) => {
      try {
        const orgInfo = await orchestrator.orgRegistry.getOrgInfo(input.orgId);

        if (!orgInfo) {
          return { success: false, error: `Organization ${input.orgId} not found` };
        }

        const effectiveTier = await orchestrator.orgRegistry.getOrgTier(input.orgId);
        const effectiveUnlockMode = await orchestrator.orgRegistry.getEffectiveUnlockMode(input.orgId);
        const globalEnabled = await orchestrator.orgRegistry.isPremiumGatingEnabled();

        // Get customer info if available
        let customerInfo = null;
        if (orgInfo.customerName) {
          customerInfo = await orchestrator.orgRegistry.getCustomerInfo(orgInfo.customerName);
        }

        // Determine if premium checks apply
        const premiumChecksApply = globalEnabled && effectiveUnlockMode === 'production';

        return {
          success: true,
          orgId: input.orgId,
          orgName: orgInfo.name,
          customerName: orgInfo.customerName,
          licensing: {
            orgTier: orgInfo.tier || null,
            customerTier: customerInfo?.tier || null,
            effectiveTier: effectiveTier,
            orgUnlockMode: orgInfo.unlockMode || null,
            customerUnlockMode: customerInfo?.unlockMode || null,
            effectiveUnlockMode: effectiveUnlockMode,
          },
          premiumStatus: {
            globalGatingEnabled: globalEnabled,
            premiumChecksApply: premiumChecksApply,
            reason: !globalEnabled
              ? "Premium gating disabled globally"
              : effectiveUnlockMode !== 'production'
                ? `Org is in ${effectiveUnlockMode.toUpperCase()} mode`
                : `Tier-based checks enforced (${effectiveTier} tier)`,
          },
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    },
  },

  // ===========================================
  // INTENT MODE MANAGEMENT TOOLS
  // ===========================================
  // Intent mode classifies how an org is partitioned within a customer:
  // - 'default': Standard single-org or homogeneous customer
  // - 'homogeneous': Split by region (US, EU, APAC) - same domain, cross-org patterns
  // - 'heterogeneous': Split by business domain (Sales vs Service) - different KPIs
  // - 'acquisition': Acquired company with different metadata conventions

  {
    name: "set_org_intent_mode",
    description:
      "Set intent mode for an org. Intent mode determines how queries are routed to recipes based on org's partition type within a customer. Use 'homogeneous' for regional splits, 'heterogeneous' for business domain splits, 'acquisition' for acquired companies with legacy conventions.",
    input_schema: {
      type: "object",
      properties: {
        orgId: {
          type: "string",
          description: "Organization ID",
        },
        intentMode: {
          type: "string",
          enum: ["default", "homogeneous", "heterogeneous", "acquisition"],
          description: "Intent mode: default (standard), homogeneous (regional), heterogeneous (business domain), acquisition (legacy)",
        },
        config: {
          type: "object",
          description: "Optional configuration for the intent mode",
          properties: {
            partition_key: {
              type: "string",
              description: "Key used for partitioning (e.g., 'region', 'business_unit')",
            },
            partition_value: {
              type: "string",
              description: "Value for this org's partition (e.g., 'US', 'Sales')",
            },
            parent_org_id: {
              type: "string",
              description: "For acquisitions, the parent org ID",
            },
            metadata_mapping: {
              type: "object",
              description: "For acquisitions, legacy field mappings (e.g., {'Legacy_Account__c': 'Account'})",
            },
          },
        },
      },
      required: ["orgId", "intentMode"],
    },
    handler: async (orchestrator, input) => {
      try {
        const result = await orchestrator.orgRegistry.setOrgIntentMode(
          input.orgId,
          input.intentMode,
          input.config || {}
        );

        if (!result) {
          return { success: false, error: `Organization ${input.orgId} not found or invalid intent mode` };
        }

        await orchestrator.adminAgent.auditLogger.log({
          action: "set_org_intent_mode",
          actor: "claude-admin-agent",
          resource: input.orgId,
          resourceType: "organization",
          operation: "update",
          changes: { intentMode: input.intentMode, intentModeConfig: input.config },
          status: "success",
        });

        const modeDescriptions = {
          default: "Standard routing - uses default recipes",
          homogeneous: "Regional split - enables cross-org pattern detection",
          heterogeneous: "Business domain split - uses domain-specific recipes",
          acquisition: "Acquired company - uses legacy-aware recipes with metadata mapping",
        };

        return {
          success: true,
          orgId: input.orgId,
          intentMode: input.intentMode,
          config: input.config || {},
          message: `Org ${input.orgId} set to ${input.intentMode.toUpperCase()} intent mode`,
          description: modeDescriptions[input.intentMode],
          updatedAt: result.intentModeUpdatedAt,
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    },
  },

  {
    name: "get_org_intent_mode",
    description:
      "Get current intent mode and configuration for an org. Returns the mode and any associated config like partition keys or metadata mappings.",
    input_schema: {
      type: "object",
      properties: {
        orgId: {
          type: "string",
          description: "Organization ID",
        },
      },
      required: ["orgId"],
    },
    handler: async (orchestrator, input) => {
      try {
        const intentMode = await orchestrator.orgRegistry.getOrgIntentMode(input.orgId);
        const intentModeConfig = await orchestrator.orgRegistry.getOrgIntentModeConfig(input.orgId);
        const orgInfo = await orchestrator.orgRegistry.getOrgInfo(input.orgId);

        if (!orgInfo) {
          return { success: false, error: `Organization ${input.orgId} not found` };
        }

        const modeDescriptions = {
          default: "Standard routing - uses default recipes",
          homogeneous: "Regional split - enables cross-org pattern detection",
          heterogeneous: "Business domain split - uses domain-specific recipes",
          acquisition: "Acquired company - uses legacy-aware recipes with metadata mapping",
        };

        return {
          success: true,
          orgId: input.orgId,
          orgName: orgInfo.name,
          customerName: orgInfo.customerName,
          intentMode: intentMode,
          description: modeDescriptions[intentMode],
          config: intentModeConfig || {},
          updatedAt: orgInfo.intentModeUpdatedAt || null,
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    },
  },

  {
    name: "list_orgs_by_intent_mode",
    description:
      "List all orgs with a specific intent mode. Useful for finding all acquisition orgs, all regional orgs, etc.",
    input_schema: {
      type: "object",
      properties: {
        intentMode: {
          type: "string",
          enum: ["default", "homogeneous", "heterogeneous", "acquisition"],
          description: "Filter by intent mode",
        },
        customerName: {
          type: "string",
          description: "Optionally filter by customer name",
        },
      },
      required: ["intentMode"],
    },
    handler: async (orchestrator, input) => {
      try {
        let orgs;

        if (input.customerName) {
          orgs = await orchestrator.orgRegistry.getCustomerOrgsWithIntentMode(
            input.customerName,
            input.intentMode
          );
        } else {
          orgs = await orchestrator.orgRegistry.getOrgsWithIntentMode(input.intentMode);
        }

        const modeDescriptions = {
          default: "Standard routing - uses default recipes",
          homogeneous: "Regional split - enables cross-org pattern detection",
          heterogeneous: "Business domain split - uses domain-specific recipes",
          acquisition: "Acquired company - uses legacy-aware recipes with metadata mapping",
        };

        return {
          success: true,
          intentMode: input.intentMode,
          description: modeDescriptions[input.intentMode],
          customerFilter: input.customerName || null,
          count: orgs.length,
          organizations: orgs.map(org => ({
            orgId: org.orgId,
            name: org.name,
            customerName: org.customerName,
            intentModeConfig: org.intentModeConfig || {},
            intentModeUpdatedAt: org.intentModeUpdatedAt || null,
          })),
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    },
  },
];

export default orgManagementTools;
