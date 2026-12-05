// scripts/audit-org-access.js
/**
 * Audit organization access across all users
 * Generates reports showing user-to-org access mappings
 */

import { Database } from 'arangojs';
import dotenv from 'dotenv';
import { writeFileSync } from 'fs';

dotenv.config();

const config = {
  arangodb: {
    url: process.env.ARANGO_URL || 'http://localhost:8529',
    username: process.env.ARANGO_USERNAME || 'root',
    password: process.env.ARANGO_PASSWORD || 'servient123',
    database: process.env.ARANGO_DATABASE || 'servient'
  }
};

/**
 * Audit all user-org access mappings
 */
async function auditAllAccess() {
  console.log('📊 Auditing organization access...\n');

  try {
    // Connect to ArangoDB
    const db = new Database({
      url: config.arangodb.url,
      databaseName: config.arangodb.database
    });

    await db.useBasicAuth(config.arangodb.username, config.arangodb.password);

    // Get all users with org access
    const userCursor = await db.query(`
      FOR user IN users
      FILTER user.accessible_orgs != null AND LENGTH(user.accessible_orgs) > 0
      RETURN {
        _key: user._key,
        username: user.username,
        role: user.role,
        accessible_orgs: user.accessible_orgs,
        org_permissions: user.org_permissions,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt
      }
    `);

    const users = await userCursor.all();

    if (users.length === 0) {
      console.log('ℹ️  No users with org access found.\n');
      return;
    }

    // Get all organizations
    const orgCursor = await db.query(`
      FOR org IN organizations
      RETURN {
        orgId: org.orgId || org.salesforceOrgId || org._key,
        name: org.name || org.organizationName,
        type: org.type,
        status: org.status
      }
    `);

    const orgs = await orgCursor.all();
    const orgMap = {};
    orgs.forEach(org => {
      orgMap[org.orgId] = org;
    });

    console.log('=' .repeat(80));
    console.log('📊 ORGANIZATION ACCESS AUDIT REPORT');
    console.log('=' .repeat(80));
    console.log(`Generated: ${new Date().toISOString()}`);
    console.log(`Total users with org access: ${users.length}`);
    console.log(`Total organizations: ${orgs.length}`);
    console.log('=' .repeat(80) + '\n');

    // Detailed user-by-user breakdown
    console.log('👥 USER ACCESS DETAILS:\n');

    const auditData = [];

    for (const user of users) {
      console.log(`${user.username} (${user.role || 'user'})`);
      console.log('  ' + '-'.repeat(76));

      const accessibleOrgs = user.accessible_orgs || [];
      const orgPermissions = user.org_permissions || {};

      if (accessibleOrgs.includes('*')) {
        console.log('  🔓 ADMIN ACCESS: All organizations (wildcard)');
        console.log(`     Permissions: ${(orgPermissions['*'] || ['admin']).join(', ')}`);
      } else {
        console.log(`  Accessible organizations: ${accessibleOrgs.length}`);

        for (const orgId of accessibleOrgs) {
          const org = orgMap[orgId];
          const perms = orgPermissions[orgId] || [];

          if (org) {
            console.log(`     ✓ ${org.name || orgId} (${org.type || 'unknown'})`);
          } else {
            console.log(`     ⚠ ${orgId} (organization not found)`);
          }
          console.log(`       Permissions: ${perms.join(', ') || 'none'}`);
        }
      }

      auditData.push({
        username: user.username,
        role: user.role || 'user',
        accessible_orgs: accessibleOrgs,
        org_permissions: orgPermissions,
        org_count: accessibleOrgs.includes('*') ? orgs.length : accessibleOrgs.length
      });

      console.log('  ' + '-'.repeat(76));
      console.log(`  Last updated: ${user.updatedAt || user.createdAt || 'Unknown'}`);
      console.log();
    }

    // Organization-centric view
    console.log('\n' + '=' .repeat(80));
    console.log('🏢 ORGANIZATION-CENTRIC VIEW:\n');

    const orgAccessMap = {};

    for (const user of users) {
      const accessibleOrgs = user.accessible_orgs || [];
      const orgPermissions = user.org_permissions || {};

      if (accessibleOrgs.includes('*')) {
        // Admin user has access to all orgs
        for (const org of orgs) {
          if (!orgAccessMap[org.orgId]) {
            orgAccessMap[org.orgId] = [];
          }
          orgAccessMap[org.orgId].push({
            username: user.username,
            role: user.role || 'user',
            permissions: orgPermissions['*'] || ['admin'],
            is_admin: true
          });
        }
      } else {
        for (const orgId of accessibleOrgs) {
          if (!orgAccessMap[orgId]) {
            orgAccessMap[orgId] = [];
          }
          orgAccessMap[orgId].push({
            username: user.username,
            role: user.role || 'user',
            permissions: orgPermissions[orgId] || [],
            is_admin: false
          });
        }
      }
    }

    // Print org-centric view
    for (const orgId in orgAccessMap) {
      const org = orgMap[orgId];
      const users = orgAccessMap[orgId];

      if (org) {
        console.log(`${org.name || orgId} (${org.type || 'unknown'})`);
      } else {
        console.log(`${orgId} (organization not found)`);
      }
      console.log('  ' + '-'.repeat(76));
      console.log(`  Users with access: ${users.length}\n`);

      for (const user of users) {
        const adminBadge = user.is_admin ? ' [ADMIN]' : '';
        console.log(`     • ${user.username} (${user.role})${adminBadge}`);
        console.log(`       Permissions: ${user.permissions.join(', ')}`);
      }

      console.log();
    }

    // Summary statistics
    console.log('\n' + '=' .repeat(80));
    console.log('📈 SUMMARY STATISTICS:\n');

    const adminUsers = users.filter(u => u.accessible_orgs?.includes('*')).length;
    const regularUsers = users.length - adminUsers;
    const avgOrgsPerUser = users.reduce((sum, u) => {
      return sum + (u.accessible_orgs?.includes('*') ? orgs.length : (u.accessible_orgs?.length || 0));
    }, 0) / users.length;

    console.log(`   Total users: ${users.length}`);
    console.log(`   Admin users (wildcard access): ${adminUsers}`);
    console.log(`   Regular users: ${regularUsers}`);
    console.log(`   Total organizations: ${orgs.length}`);
    console.log(`   Average orgs per user: ${avgOrgsPerUser.toFixed(1)}`);

    // Identify orphaned orgs (no user access)
    const orgsWithAccess = new Set(Object.keys(orgAccessMap));
    const orphanedOrgs = orgs.filter(org => !orgsWithAccess.has(org.orgId));

    if (orphanedOrgs.length > 0) {
      console.log(`\n   ⚠️  Orphaned organizations (no user access): ${orphanedOrgs.length}`);
      for (const org of orphanedOrgs) {
        console.log(`      - ${org.name || org.orgId} (${org.type || 'unknown'})`);
      }
    }

    console.log('\n' + '=' .repeat(80) + '\n');

    // Export to JSON if requested
    return {
      audit_date: new Date().toISOString(),
      summary: {
        total_users: users.length,
        admin_users: adminUsers,
        regular_users: regularUsers,
        total_orgs: orgs.length,
        avg_orgs_per_user: avgOrgsPerUser,
        orphaned_orgs: orphanedOrgs.length
      },
      users: auditData,
      org_access_map: orgAccessMap,
      orphaned_orgs: orphanedOrgs.map(o => o.orgId)
    };

  } catch (error) {
    console.error('❌ Audit failed:', error.message);
    console.error(error.stack);
    throw error;
  }
}

/**
 * Audit access for a specific user
 */
async function auditUserAccess(userId) {
  console.log(`📊 Auditing access for user: ${userId}\n`);

  try {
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
      return;
    }

    const user = users[0];
    const accessibleOrgs = user.accessible_orgs || [];
    const orgPermissions = user.org_permissions || {};

    console.log('=' .repeat(60));
    console.log(`User: ${user.username}`);
    console.log(`Role: ${user.role || 'user'}`);
    console.log('=' .repeat(60) + '\n');

    if (accessibleOrgs.includes('*')) {
      console.log('🔓 ADMIN ACCESS: All organizations (wildcard)\n');
      console.log(`Permissions: ${(orgPermissions['*'] || ['admin']).join(', ')}\n`);

      // Show all orgs
      const orgCursor = await db.query(`FOR org IN organizations RETURN org`);
      const orgs = await orgCursor.all();
      console.log(`Total organizations accessible: ${orgs.length}\n`);

      for (const org of orgs) {
        const orgId = org.orgId || org.salesforceOrgId || org._key;
        console.log(`  • ${org.name || orgId} (${org.type || 'unknown'})`);
      }

    } else if (accessibleOrgs.length === 0) {
      console.log('ℹ️  User has no organization access.\n');

    } else {
      console.log(`Accessible organizations: ${accessibleOrgs.length}\n`);

      for (const orgId of accessibleOrgs) {
        const orgCursor = await db.query(`
          FOR org IN organizations
          FILTER org.orgId == @orgId
            OR org.salesforceOrgId == @orgId
            OR org._key == @orgId
          LIMIT 1
          RETURN org
        `, { orgId });

        const orgs = await orgCursor.all();
        const perms = orgPermissions[orgId] || [];

        if (orgs.length > 0) {
          const org = orgs[0];
          console.log(`  ✓ ${org.name || orgId} (${org.type || 'unknown'})`);
        } else {
          console.log(`  ⚠ ${orgId} (organization not found)`);
        }
        console.log(`    Permissions: ${perms.join(', ') || 'none'}\n`);
      }
    }

    console.log('=' .repeat(60) + '\n');

  } catch (error) {
    console.error('❌ Audit failed:', error.message);
    console.error(error.stack);
  }
}

/**
 * Audit access for a specific org
 */
async function auditOrgAccess(orgId) {
  console.log(`📊 Auditing access for organization: ${orgId}\n`);

  try {
    const db = new Database({
      url: config.arangodb.url,
      databaseName: config.arangodb.database
    });

    await db.useBasicAuth(config.arangodb.username, config.arangodb.password);

    // Find org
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
      return;
    }

    const org = orgs[0];
    const actualOrgId = org.orgId || org.salesforceOrgId || org._key;

    console.log('=' .repeat(60));
    console.log(`Organization: ${org.name || actualOrgId}`);
    console.log(`Type: ${org.type || 'unknown'}`);
    console.log(`Status: ${org.status || 'unknown'}`);
    console.log('=' .repeat(60) + '\n');

    // Find users with access
    const userCursor = await db.query(`
      FOR user IN users
      FILTER @orgId IN user.accessible_orgs OR '*' IN user.accessible_orgs
      RETURN {
        username: user.username,
        role: user.role,
        accessible_orgs: user.accessible_orgs,
        org_permissions: user.org_permissions
      }
    `, { orgId: actualOrgId });

    const users = await userCursor.all();

    if (users.length === 0) {
      console.log('ℹ️  No users have access to this organization.\n');
    } else {
      console.log(`Users with access: ${users.length}\n`);

      for (const user of users) {
        const isAdmin = user.accessible_orgs?.includes('*');
        const perms = isAdmin
          ? (user.org_permissions?.['*'] || ['admin'])
          : (user.org_permissions?.[actualOrgId] || []);

        const adminBadge = isAdmin ? ' [ADMIN]' : '';
        console.log(`  • ${user.username} (${user.role || 'user'})${adminBadge}`);
        console.log(`    Permissions: ${perms.join(', ')}\n`);
      }
    }

    console.log('=' .repeat(60) + '\n');

  } catch (error) {
    console.error('❌ Audit failed:', error.message);
    console.error(error.stack);
  }
}

/**
 * CLI Usage
 */
function printUsage() {
  console.log(`
📖 Usage: node scripts/audit-org-access.js [command] [args]

Commands:

  all [--export <filename>]
    Audit all user-org access mappings (default command)
    Optional: Export report to JSON file

    Example:
      node scripts/audit-org-access.js all
      node scripts/audit-org-access.js all --export audit-report.json

  user <userId>
    Audit access for a specific user

    Example:
      node scripts/audit-org-access.js user analyst@company.com

  org <orgId>
    Audit access for a specific organization

    Example:
      node scripts/audit-org-access.js org <your-org-id>
`);
}

// Parse command line arguments
const args = process.argv.slice(2);

if (args.length > 0 && (args[0] === '--help' || args[0] === '-h')) {
  printUsage();
  process.exit(0);
}

const command = args[0] || 'all';

(async () => {
  try {
    if (command === 'all') {
      const auditData = await auditAllAccess();

      // Check for export flag
      const exportIndex = args.indexOf('--export');
      if (exportIndex >= 0 && args[exportIndex + 1]) {
        const filename = args[exportIndex + 1];
        writeFileSync(filename, JSON.stringify(auditData, null, 2));
        console.log(`✅ Audit report exported to: ${filename}\n`);
      }

      process.exit(0);

    } else if (command === 'user') {
      if (args.length < 2) {
        console.error('❌ Error: Missing userId argument\n');
        printUsage();
        process.exit(1);
      }

      await auditUserAccess(args[1]);
      process.exit(0);

    } else if (command === 'org') {
      if (args.length < 2) {
        console.error('❌ Error: Missing orgId argument\n');
        printUsage();
        process.exit(1);
      }

      await auditOrgAccess(args[1]);
      process.exit(0);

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
