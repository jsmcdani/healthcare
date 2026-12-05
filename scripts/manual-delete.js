// Quick manual delete
import { Database } from 'arangojs';
import dotenv from 'dotenv';

dotenv.config();

async function quickDelete() {
  try {
    const db = new Database({
      url: 'http://localhost:8529',
      databaseName: 'servient'
    });
    
    await db.useBasicAuth('root', 'servient123');
    
    // Delete the specific org by key
    await db.collection('organizations').remove('org_2d195b6cf77f');
    console.log('✅ Deleted org_2d195b6cf77f');
    
  } catch (error) {
    console.error('❌ Error:', error.message);
  }
}

quickDelete();