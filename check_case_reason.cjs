const { Database } = require('arangojs');
const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

async function check() {
  // Find Case.Reason field
  const query = `
    FOR f IN org_00D60000000Js55EAC_fields
      FILTER f.objectName == 'Case' AND (f.name == 'Reason' OR f._key == 'Case.Reason')
      RETURN f
  `;
  const cursor = await db.query(query);
  const fields = await cursor.all();
  console.log('Case.Reason field:', fields.length ? JSON.stringify(fields[0], null, 2) : 'NOT FOUND');
  
  // Check total fields in Case
  const countQuery = `
    FOR f IN org_00D60000000Js55EAC_fields
      FILTER f.objectName == 'Case'
      COLLECT WITH COUNT INTO c
      RETURN c
  `;
  const countCursor = await db.query(countQuery);
  const counts = await countCursor.all();
  console.log('Total Case fields:', counts[0]);
  
  // Sample some Case fields
  const sampleQuery = `
    FOR f IN org_00D60000000Js55EAC_fields
      FILTER f.objectName == 'Case'
      LIMIT 10
      RETURN { key: f._key, name: f.name }
  `;
  const sampleCursor = await db.query(sampleQuery);
  const samples = await sampleCursor.all();
  console.log('Sample Case fields:', samples.map(f => f.key).join(', '));
}
check().catch(e => console.error(e.message));
