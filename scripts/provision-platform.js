#!/usr/bin/env node
/**
 * Platform Provisioning Script
 * Run after containers are up to provision customer-specific data
 * This will be orchestrated by Claude Code via admin APIs
 */

import { Database } from "arangojs";
import redis from "redis";
import { config } from "dotenv";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";

config();

// Configuration
const DB_CONFIG = {
  url: process.env.ARANGO_URL || "http://localhost:8529",
  username: process.env.ARANGO_USERNAME || "root",
  password: process.env.ARANGO_PASSWORD || "servient123",
  database: process.env.ARANGO_DATABASE || "servient",
};

const REDIS_CONFIG = {
  url: process.env.REDIS_URL || "redis://localhost:6379",
  password: process.env.REDIS_PASSWORD || "servient123",
};

/**
 * Main provisioning class
 */
class PlatformProvisioner {
  constructor() {
    this.db = null;
    this.redis = null;
    this.progress = {
      total: 0,
      completed: 0,
      current: "",
      errors: [],
    };
  }

  async connect() {
    console.log("🔌 Connecting to services...");

    // Connect to ArangoDB
    this.db = new Database({
      url: DB_CONFIG.url,
      databaseName: DB_CONFIG.database,
      auth: {
        username: DB_CONFIG.username,
        password: DB_CONFIG.password,
      },
    });

    // Connect to Redis
    this.redis = redis.createClient({
      url: REDIS_CONFIG.url,
      password: REDIS_CONFIG.password,
    });
    await this.redis.connect();

    console.log("✅ Connected to all services");
  }

  /**
   * Provision an organization with all required setup
   */
  async provisionOrganization(config) {
    const {
      orgId,
      name, // Short org identifier for dropdown (e.g., "ACME-PROD")
      customerName, // Full customer/company name (e.g., "Acme Corporation")
      type = "business",
      features = ["workflows", "analytics"],
      adminEmail,
      adminPassword,
    } = config;

    console.log(`\n📦 Provisioning organization: ${name} (${orgId})`);

    try {
      // 1. Create organization
      await this.createOrganization(orgId, name, customerName, type, features);

      // 2. Create admin user
      const adminToken = await this.createAdminUser(
        orgId,
        adminEmail,
        adminPassword,
      );

      // 3. Setup org-specific collections
      await this.setupOrgCollections(orgId);

      // 4. Initialize cache structures
      await this.initializeOrgCache(orgId);

      // 5. Register in OrgRegistry (Redis) for API access
      await this.registerInOrgRegistry(orgId, name, customerName);

      // 6. Set up default settings
      await this.setupDefaultSettings(orgId);

      console.log(`✅ Organization ${name} provisioned successfully`);

      return {
        success: true,
        orgId,
        name,
        customerName,
        adminToken,
        features,
      };
    } catch (error) {
      console.error(`❌ Failed to provision org ${orgId}:`, error.message);
      this.progress.errors.push({
        orgId,
        error: error.message,
      });
      throw error;
    }
  }

  async createOrganization(orgId, name, customerName, type, features) {
    console.log("  📋 Creating organization record...");

    const org = {
      _key: orgId,
      orgId,
      name, // Short identifier for dropdown (e.g., "ACME-PROD")
      customerName, // Full company name (e.g., "Acme Corporation")
      type,
      status: "active",
      createdAt: new Date().toISOString(),
      settings: {
        features,
        limits: {
          maxUsers: type === "enterprise" ? -1 : 100,
          maxWorkflows: type === "enterprise" ? -1 : 1000,
          maxApiCalls: type === "enterprise" ? -1 : 100000,
        },
      },
      metadata: {
        customerName, // Also store in metadata for compatibility
        provisioned: true,
        provisionedAt: new Date().toISOString(),
        provisionedBy: "platform-provisioner",
      },
    };

    const collection = this.db.collection("organizations");
    await collection.save(org, { overwrite: true });

    console.log("  ✅ Organization created");
  }

  async createAdminUser(orgId, email, password) {
    console.log("  👤 Creating admin user...");

    const hashedPassword = await bcrypt.hash(password, 10);
    const userId = `user_${Date.now()}`;

    const user = {
      _key: userId,
      userId,
      username: email,
      email,
      password: hashedPassword,
      orgId,
      role: "admin",
      features: ["admin:read", "admin:write", "admin:delete"],
      status: "active",
      createdAt: new Date().toISOString(),
    };

    const collection = this.db.collection("users");
    await collection.save(user);

    // Generate JWT token
    const token = jwt.sign(
      { userId, orgId, role: "admin" },
      process.env.JWT_SECRET ||
        "servient_jwt_secret_dev_12345_change_in_production",
      { expiresIn: "30d" },
    );

    console.log("  ✅ Admin user created");
    return token;
  }

  async setupOrgCollections(orgId) {
    console.log("  📊 Setting up org-specific collections...");

    const orgCollections = [
      `org_${orgId}_workflows`,
      `org_${orgId}_flows`,
      `org_${orgId}_analytics`,
      `org_${orgId}_audit_logs`,
    ];

    for (const collectionName of orgCollections) {
      try {
        const collection = this.db.collection(collectionName);
        await collection.create();
        console.log(`    ✅ Created ${collectionName}`);
      } catch (error) {
        if (error.code === 409) {
          console.log(`    ⏭️  ${collectionName} already exists`);
        } else {
          throw error;
        }
      }
    }
  }

  async initializeOrgCache(orgId) {
    console.log("  💾 Initializing cache structures...");

    // Set up Redis keys for org
    const cacheKeys = {
      [`org:${orgId}:metadata`]: JSON.stringify({
        initialized: true,
        createdAt: new Date().toISOString(),
      }),
      [`org:${orgId}:settings`]: JSON.stringify({
        cacheEnabled: true,
        ttl: 3600,
      }),
      [`org:${orgId}:stats`]: JSON.stringify({
        users: 1,
        workflows: 0,
        apiCalls: 0,
      }),
    };

    for (const [key, value] of Object.entries(cacheKeys)) {
      await this.redis.set(key, value, { EX: 86400 }); // 24 hour TTL
    }

    console.log("  ✅ Cache initialized");
  }

  async registerInOrgRegistry(orgId, name, customerName) {
    console.log("  📝 Registering in OrgRegistry...");

    // Register as inbound org in OrgRegistry (Redis)
    const orgInfo = {
      orgId,
      name, // Short identifier for dropdown
      customerName, // Full company name for display
      type: "inbound",
      connectionType: "server_managed",
      registeredAt: new Date().toISOString(),
      isActive: true,
    };

    // Store in Redis org_registry
    const orgKey = `org_registry:inbound:${orgId}`;
    await this.redis.set(orgKey, JSON.stringify(orgInfo));

    // Set default policy
    const policyKey = `org_registry:policies:${orgId}`;
    const policy = {
      cacheStrategy: "full",
      ingestionEnabled: true,
      businessServiceCache: true,
      contextCache: true,
    };
    await this.redis.set(policyKey, JSON.stringify(policy));

    console.log("  ✅ OrgRegistry entry created");
  }

  async setupDefaultSettings(orgId) {
    console.log("  ⚙️  Setting up default configurations...");

    const settings = {
      _key: `settings_${orgId}`,
      orgId,
      notifications: {
        email: true,
        slack: false,
        webhook: false,
      },
      security: {
        mfaEnabled: false,
        sessionTimeout: 3600,
        passwordPolicy: "standard",
      },
      integrations: {
        salesforce: {
          enabled: true,
          autoSync: false,
        },
        github: {
          enabled: false,
        },
      },
      createdAt: new Date().toISOString(),
    };

    const collection = this.db.collection("settings");
    await collection.save(settings, { overwrite: true });

    console.log("  ✅ Default settings configured");
  }

  /**
   * Provision multiple organizations from config
   */
  async provisionMultiple(organizations) {
    console.log(
      `\n🚀 Starting bulk provisioning for ${organizations.length} organizations`,
    );

    this.progress.total = organizations.length;
    const results = [];

    for (const org of organizations) {
      this.progress.current = org.name;

      try {
        const result = await this.provisionOrganization(org);
        results.push(result);
        this.progress.completed++;
      } catch (error) {
        results.push({
          success: false,
          orgId: org.orgId,
          error: error.message,
        });
      }
    }

    return {
      total: organizations.length,
      successful: results.filter((r) => r.success).length,
      failed: results.filter((r) => !r.success).length,
      results,
    };
  }

  async getProvisioningStatus() {
    return this.progress;
  }

  async disconnect() {
    if (this.redis) {
      await this.redis.disconnect();
    }
    console.log("🔌 Disconnected from services");
  }
}

/**
 * CLI execution
 */
async function main() {
  const provisioner = new PlatformProvisioner();

  try {
    await provisioner.connect();

    // Example: Provision a single org
    if (process.argv[2] === "single") {
      await provisioner.provisionOrganization({
        orgId: process.argv[3],
        name: process.argv[4] || "Production Organization",
        type: "enterprise",
        features: ["workflows", "analytics", "api", "integrations"],
        adminEmail: process.argv[5] || "admin@company.com",
        adminPassword: process.argv[6] || "SecurePass123!",
      });
    }

    // Example: Provision from JSON file
    else if (process.argv[2] === "bulk") {
      const fs = await import("fs");
      const configFile = process.argv[3] || "provision-config.json";
      const config = JSON.parse(fs.readFileSync(configFile, "utf8"));

      const results = await provisioner.provisionMultiple(config.organizations);
      console.log("\n📊 Provisioning Summary:");
      console.log(`  Total: ${results.total}`);
      console.log(`  Successful: ${results.successful}`);
      console.log(`  Failed: ${results.failed}`);
    }

    // Show usage
    else {
      console.log(`
Usage:
  node provision-platform.js single <orgId> <name> <adminEmail> <adminPassword>
  node provision-platform.js bulk <config.json>

Examples:
  node provision-platform.js single <your-org-id> "Acme Corp" admin@acme.com Pass123!
  node provision-platform.js bulk provision-config.json
      `);
    }
  } catch (error) {
    console.error("❌ Provisioning failed:", error.message);
    process.exit(1);
  } finally {
    await provisioner.disconnect();
  }
}

// Export for use as module
export default PlatformProvisioner;

// Run if executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
