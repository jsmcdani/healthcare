const { Database } = require('arangojs');
const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

async function check() {
  const query = `RETURN LENGTH(org_00D60000000Js55EAC_fields)`;
  const cursor = await db.query(query);
  const count = await cursor.all();
  console.log('Fields count NOW:', count[0]);
}
check().catch(e => console.error(e.message));
