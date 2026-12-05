const { Database } = require('arangojs');

async function fixUsers() {
  const db = new Database({ url: 'http://localhost:8529' });
  db.useBasicAuth('servient', 'servient_db_pass_12345');
  db.database('servient');

  const result = await db.query(`
    FOR user IN users
      FILTER user.orgId == "cscsw-full"
      UPDATE user WITH { orgId: "00DU7000006cZZBMA2" } IN users
      RETURN NEW
  `);

  const updated = await result.all();
  console.log('Updated', updated.length, 'users');
  updated.forEach(u => console.log('  -', u.username || u.email));
}

fixUsers().then(() => process.exit(0)).catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
