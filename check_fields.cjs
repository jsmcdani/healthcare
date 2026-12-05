const { Database } = require('arangojs');
const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

async function check() {
  // Find all fields named exactly "Reason" 
  const query = `
    FOR f IN org_00D60000000Js55EAC_fields
      FILTER f.name == 'Reason'
      RETURN { fullName: CONCAT(f.objectName, '.', f.name), objectName: f.objectName, type: f.type }
  `;
  const cursor = await db.query(query);
  const fields = await cursor.all();
  console.log('Fields named "Reason":', fields.length);
  fields.forEach(f => console.log(' -', f.fullName, '(', f.type, ')'));
}
check().catch(e => console.error(e.message));
