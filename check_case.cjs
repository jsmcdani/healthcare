const { Database } = require('arangojs');
const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

async function check() {
  const query = `
    FOR f IN org_00D60000000Js55EAC_fields
      FILTER f._key == 'Case.Reason' OR (f.objectName == 'Case' AND f.name == 'Reason')
      RETURN f
  `;
  const cursor = await db.query(query);
  const fields = await cursor.all();
  console.log('Case.Reason exists:', fields.length > 0);
  if (fields.length > 0) {
    console.log('Field key:', fields[0]._key);
  }
}
check().catch(e => console.error(e.message));
