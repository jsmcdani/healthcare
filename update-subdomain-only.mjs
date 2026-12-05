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

(async () => {
  try {
    const orgs = db.collection('organizations');

    // Just update the subdomain field, keep the _key as is
    const result = await orgs.update('cscsw-full-oauth', {
      subdomain: 'cscsw-full'
    });

    console.log('✅ Updated organization subdomain to "cscsw-full"');

    // Verify the update
    const updated = await orgs.document('cscsw-full-oauth');
    console.log('\n✅ Organization record:');
    console.log('   _key:', updated._key);
    console.log('   subdomain:', updated.subdomain);
    console.log('   orgId:', updated.orgId);
    console.log('   name:', updated.name);

  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
})();
