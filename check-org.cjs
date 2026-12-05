const { Database } = require('arangojs');

async function checkOrg() {
  const db = new Database({ url: 'http://localhost:8529' });
  db.useBasicAuth('servient', 'servient_db_pass_12345');
  db.database('servient');
  
  const cursor = await db.query(`
    FOR org IN organizations
      FILTER org.orgId == '00DU7000006cZZBMA2'
      RETURN org
  `);
  
  const orgs = await cursor.all();
  console.log('Org with orgId 00DU7000006cZZBMA2:');
  console.log(JSON.stringify(orgs[0], null, 2));
  
  const cursor2 = await db.query(`
    FOR org IN organizations
      FILTER org.subdomain == 'cscsw-full'
      RETURN org
  `);
  
  const orgs2 = await cursor2.all();
  console.log('\nOrg with subdomain cscsw-full:');
  console.log(JSON.stringify(orgs2[0], null, 2));
}

checkOrg().catch(console.error);
