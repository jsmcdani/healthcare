// scripts/migrate-users-multi-org.js
/**
 * Migrate users from single orgId to accessible_orgs array
 * Adds backward compatibility for multi-org support
 */

import { Database } from 'arangojs';
import dotenv from 'dotenv';

dotenv.config();

const config = {
  arangodb: {
    url: process.env.ARANGO_URL || 'http://localhost:8529',
    username: process.env.ARANGO_USERNAME || 'root',
    password: process.env.ARANGO_PASSWORD || 'servient123',
    database: process.env.ARANGO_DATABASE || 'servient'
  }
};

async function migrateUsers() {
  console.log('🔄 Starting user migration to multi-org model...\n');

  try {
    const db = new Database({
      url: config.arangodb.url,
      databaseName: config.arangodb.database
    });

    await db.useBasicAuth(config.arangodb.username, config.arangodb.password);

    // Find users with orgId but no accessible_orgs
    const cursor = await db.query(`
      FOR user IN users
      FILTER user.orgId != null AND user.accessible_orgs == null
      RETURN user
    `);

    const users = await cursor.all();

    if (users.length === 0) {
      console.log('✅ No users need migration. All users already have accessible_orgs field.\n');
      return;
    }

    console.log(`📊 Found ${users.length} users to migrate:\n`);

    const usersCollection = db.collection('users');
    let migrated = 0;
    let failed = 0;

    for (const user of users) {
      try {
        const updateData = {
          accessible_orgs: [user.orgId],
          org_permissions: {
            [user.orgId]: user.permissions || ['read']
          },
          updatedAt: new Date().toISOString()
        };

        await usersCollection.update(user._key, updateData);

        console.log(`  ✅ Migrated user: ${user.username}`);
        console.log(`     Legacy orgId: ${user.orgId}`);
        console.log(`     New accessible_orgs: [${user.orgId}]`);
        console.log(`     Permissions: ${JSON.stringify(updateData.org_permissions)}\n`);

        migrated++;

      } catch (error) {
        console.error(`  ❌ Failed to migrate user ${user.username}:`, error.message);
        failed++;
      }
    }

    console.log('\n' + '='.repeat(60));
    console.log('📈 Migration Summary:');
    console.log(`   Total users: ${users.length}`);
    console.log(`   ✅ Migrated: ${migrated}`);
    if (failed > 0) {
      console.log(`   ❌ Failed: ${failed}`);
    }
    console.log('='.repeat(60) + '\n');

    if (migrated > 0) {
      console.log('✅ Migration complete!');
      console.log('\n💡 Next steps:');
      console.log('   1. Test user authentication with migrated accounts');
      console.log('   2. Use scripts/grant-org-access.js to add additional org access');
      console.log('   3. Review audit logs with scripts/audit-org-access.js\n');
    }

  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

migrateUsers().then(() => process.exit(0));
