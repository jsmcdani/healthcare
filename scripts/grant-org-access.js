// scripts/grant-org-access.js
/**
 * Grant organization access to users
 * CLI tool for multi-org access management
 */

import { Database } from 'arangojs';
import Redis from 'ioredis';
import dotenv from 'dotenv';

dotenv.config();

const config = {
  arangodb: {
    url: process.env.ARANGO_URL || 'http://localhost:8529',
    username: process.env.ARANGO_USERNAME || 'root',
    password: process.env.ARANGO_PASSWORD || 'servient123',
    database: process.env.ARANGO_DATABASE || 'servient'
  },
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: process.env.REDIS_PORT || 6379
  }
};

/**
 * Grant org access to a user
 */
async function grantOrgAccess(userId, orgId, permissions = ['read', 'analyze', 'report']) {
  console.log('🔐 Granting organization access...\n');
  console.log(`   User: ${userId}`);
  console.log(`   Org: ${orgId}`);
  console.log(`   Permissions: ${permissions.join(', ')}\n`);

  try {
    // Connect to ArangoDB
    const db = new Database({
      url: config.arangodb.url,
      databaseName: config.arangodb.database
    });

    await db.useBasicAuth(config.arangodb.username, config.arangodb.password);

    // Find user
    const userCursor = await db.query(`
      FOR user IN users
      FILTER user.username == @userId OR user._key == @userId
      LIMIT 1
      RETURN user
    `, { userId });

    const users = await userCursor.all();

    if (users.length === 0) {
      console.error(`❌ User not found: ${userId}\n`);
      return false;
    }

    const user = users[0];

    // Verify org exists
    const orgCursor = await db.query(`
      FOR org IN organizations
      FILTER org.orgId == @orgId
        OR org.salesforceOrgId == @orgId
        OR org._key == @orgId
      LIMIT 1
      RETURN org
    `, { orgId });

    const orgs = await orgCursor.all();

    if (orgs.length === 0) {
      console.error(`❌ Organization not found: ${orgId}\n`);
      return false;
    }

    const org = orgs[0];
    const actualOrgId = org.orgId || org.salesforceOrgId || org._key;

    // Update user with new org access
    const accessibleOrgs = user.accessible_orgs || [];
    const orgPermissions = user.org_permissions || {};

    // Add org if not already present
    if (!accessibleOrgs.includes(actualOrgId)) {
      accessibleOrgs.push(actualOrgId);
    }

    // Update permissions for this org
    orgPermissions[actualOrgId] = permissions;

    const usersCollection = db.collection('users');
    await usersCollection.update(user._key, {
      accessible_orgs: accessibleOrgs,
      org_permissions: orgPermissions,
      updatedAt: new Date().toISOString()
    });

    console.log('✅ Access granted successfully!\n');
    console.log('📊 Updated user access:');
    console.log(`   User: ${user.username}`);
    console.log(`   Accessible orgs: ${accessibleOrgs.length}`);
    console.log(`   Organizations:`);

    for (const orgId of accessibleOrgs) {
      const perms = orgPermissions[orgId] || [];
      console.log(`     - ${orgId}: ${perms.join(', ')}`);
    }
    console.log();

    // Clear Redis cache for this user
    const redis = new Redis({
      host: config.redis.host,
      port: config.redis.port
    });

    const cacheKey = `org_access:${user.username}`;
    await redis.del(cacheKey);
    await redis.quit();

    console.log('✅ Cache cleared for user\n');

    return true;

  } catch (error) {
    console.error('❌ Failed to grant access:', error.message);
    console.error(error.stack);
    return false;
  }
}

/**
 * Grant access to multiple users for an org
 */
async function bulkGrantAccess(userIds, orgId, permissions = ['read', 'analyze', 'report']) {
  console.log('🔐 Bulk granting organization access...\n');
  console.log(`   Users: ${userIds.length}`);
  console.log(`   Org: ${orgId}`);
  console.log(`   Permissions: ${permissions.join(', ')}\n`);

  let granted = 0;
  let failed = 0;

  for (const userId of userIds) {
    const success = await grantOrgAccess(userId, orgId, permissions);
    if (success) {
      granted++;
    } else {
      failed++;
    }
    console.log('---\n');
  }

  console.log('=' .repeat(60));
  console.log('📈 Bulk Grant Summary:');
  console.log(`   Total users: ${userIds.length}`);
  console.log(`   ✅ Granted: ${granted}`);
  if (failed > 0) {
    console.log(`   ❌ Failed: ${failed}`);
  }
  console.log('=' .repeat(60) + '\n');
}

/**
 * CLI Usage
 */
function printUsage() {
  console.log(`
📖 Usage: node scripts/grant-org-access.js <command> [args]

Commands:

  single <userId> <orgId> [permissions...]
    Grant org access to a single user

    Example:
      node scripts/grant-org-access.js single analyst@company.com <your-org-id> read analyze report

  bulk <orgId> <userId1> <userId2> ... [--permissions read,analyze,report]
    Grant org access to multiple users

    Example:
      node scripts/grant-org-access.js bulk <your-org-id> user1@co.com user2@co.com --permissions read,analyze

  admin <userId>
    Grant admin access (all orgs) to a user

    Example:
      node scripts/grant-org-access.js admin admin@company.com

Default permissions: read, analyze, report
`);
}

// Parse command line arguments
const args = process.argv.slice(2);

if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
  printUsage();
  process.exit(0);
}

const command = args[0];

(async () => {
  try {
    if (command === 'single') {
      if (args.length < 3) {
        console.error('❌ Error: Missing required arguments\n');
        printUsage();
        process.exit(1);
      }

      const userId = args[1];
      const orgId = args[2];
      const permissions = args.length > 3 ? args.slice(3) : ['read', 'analyze', 'report'];

      const success = await grantOrgAccess(userId, orgId, permissions);
      process.exit(success ? 0 : 1);

    } else if (command === 'bulk') {
      if (args.length < 3) {
        console.error('❌ Error: Missing required arguments\n');
        printUsage();
        process.exit(1);
      }

      const orgId = args[1];
      let userIds = [];
      let permissions = ['read', 'analyze', 'report'];

      // Parse userIds and optional --permissions flag
      for (let i = 2; i < args.length; i++) {
        if (args[i] === '--permissions' && i + 1 < args.length) {
          permissions = args[i + 1].split(',');
          break;
        } else {
          userIds.push(args[i]);
        }
      }

      await bulkGrantAccess(userIds, orgId, permissions);
      process.exit(0);

    } else if (command === 'admin') {
      if (args.length < 2) {
        console.error('❌ Error: Missing userId argument\n');
        printUsage();
        process.exit(1);
      }

      const userId = args[1];
      const success = await grantOrgAccess(userId, '*', ['admin', 'read', 'write', 'analyze', 'report']);
      process.exit(success ? 0 : 1);

    } else {
      console.error(`❌ Error: Unknown command: ${command}\n`);
      printUsage();
      process.exit(1);
    }

  } catch (error) {
    console.error('❌ Fatal error:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
})();
