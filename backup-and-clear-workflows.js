import { Database } from 'arangojs';
import Redis from 'ioredis';

async function backupAndClear() {
  const db = new Database({
    url: 'http://localhost:8529',
    databaseName: 'servient',
    auth: { username: 'root', password: 'servient123' }
  });

  const redis = new Redis({
    host: 'localhost',
    port: 6379,
    password: 'servient123'
  });

  const orgId = '00DU7000006cZZBMA2';
  const sourceCollection = `org_${orgId}_workflow_rules`;
  const backupCollection = `org_${orgId}_workflow_rules_backup`;

  try {
    console.log(`\n📦 Backing up workflows to ${backupCollection}...`);

    // Create backup collection if doesn't exist
    const backup = db.collection(backupCollection);
    const backupExists = await backup.exists();

    if (!backupExists) {
      await backup.create();
      console.log(`✅ Created backup collection`);
    } else {
      console.log(`⚠️  Backup collection exists, truncating first...`);
      await backup.truncate();
    }

    // Copy all workflows to backup
    const copyQuery = `
      FOR doc IN ${sourceCollection}
      INSERT doc INTO ${backupCollection}
    `;

    await db.query(copyQuery);

    // Get counts
    const sourceCursor = await db.query(`
      FOR doc IN ${sourceCollection}
      COLLECT WITH COUNT INTO count
      RETURN count
    `);
    const sourceCount = (await sourceCursor.all())[0];

    const backupCursor = await db.query(`
      FOR doc IN ${backupCollection}
      COLLECT WITH COUNT INTO count
      RETURN count
    `);
    const backupCount = (await backupCursor.all())[0];

    console.log(`✅ Backed up ${backupCount} workflows (source had ${sourceCount})`);

    // Truncate source collection
    console.log(`\n🗑️  Clearing ${sourceCollection}...`);
    const source = db.collection(sourceCollection);
    await source.truncate();
    console.log(`✅ Cleared source collection`);

    // Clear Redis cache
    console.log(`\n🗑️  Clearing workflow cache from Redis...`);
    const pattern = `workflow:${orgId}:*`;
    const keys = await redis.keys(pattern);

    if (keys.length > 0) {
      await redis.del(...keys);
      console.log(`✅ Cleared ${keys.length} workflow keys from Redis`);
    } else {
      console.log(`⚠️  No workflow keys found in Redis`);
    }

    console.log(`\n✅ Backup complete. Ready for fresh discovery.`);
    console.log(`\n📝 To restore backup if needed:`);
    console.log(`   FOR doc IN ${backupCollection} INSERT doc INTO ${sourceCollection}`);
    console.log(`\n🔄 Now run discovery API:`);
    console.log(`   curl -X POST http://localhost:3001/api/workflows/discover -H "Content-Type: application/json" -d '{"orgId":"${orgId}"}'`);

  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error(error.stack);
  } finally {
    redis.disconnect();
  }
}

backupAndClear().catch(console.error);
