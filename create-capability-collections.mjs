import { Database } from 'arangojs';
import dotenv from 'dotenv';
dotenv.config();

const db = new Database({
  url: process.env.ARANGO_URL || 'http://127.0.0.1:8529',
  databaseName: process.env.ARANGO_DATABASE || 'servient',
  auth: {
    username: process.env.ARANGO_USERNAME || 'root',
    password: process.env.ARANGO_PASSWORD || 'servient123'
  }
});

const orgId = '00Dcf000002TDjzEAG';

(async () => {
  try {
    // Create capabilities collection
    try {
      await db.createCollection(`org_${orgId}_capabilities`);
      console.log(`✅ Created org_${orgId}_capabilities collection`);
    } catch (e) {
      if (e.errorNum === 1207) {
        console.log(`✓ org_${orgId}_capabilities collection already exists`);
      } else {
        throw e;
      }
    }

    // Create user_capabilities collection
    try {
      await db.createCollection(`org_${orgId}_user_capabilities`);
      console.log(`✅ Created org_${orgId}_user_capabilities collection`);
    } catch (e) {
      if (e.errorNum === 1207) {
        console.log(`✓ org_${orgId}_user_capabilities collection already exists`);
      } else {
        throw e;
      }
    }

    console.log('\n✅ Capability collections ready');
  } catch (error) {
    console.error('Error creating collections:', error);
    process.exit(1);
  }
})();
