// Cleanup all users except admin@servient.com
import { Database } from 'arangojs';
import dotenv from 'dotenv';

dotenv.config();

const config = {
  arangodb: {
    url: process.env.ARANGODB_URL || 'http://localhost:8529',
    username: process.env.ARANGODB_USERNAME || 'root',
    password: process.env.ARANGODB_PASSWORD || 'servient123',
    database: process.env.ARANGODB_DATABASE || 'servient'
  }
};

async function cleanupUsers() {
  const db = new Database({
    url: config.arangodb.url,
    databaseName: config.arangodb.database
  });
  
  await db.useBasicAuth(config.arangodb.username, config.arangodb.password);
  
  // Remove all users except admin@servient.com
  const result = await db.query(`
    FOR user IN users
    FILTER user.username != 'admin@servient.com'
    REMOVE user IN users
    RETURN OLD
  `);
  
  const removed = await result.all();
  console.log(`Removed ${removed.length} users`);
  removed.forEach(user => {
    console.log(`  - ${user.username}`);
  });
}

cleanupUsers().catch(console.error);