const { Database } = require('arangojs');
const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

async function check() {
  // Total fields in collection
  const query = `RETURN LENGTH(org_00D60000000Js55EAC_fields)`;
  const cursor = await db.query(query);
  const count = await cursor.all();
  console.log('Total fields in collection:', count[0]);
  
  // Sample by object
  const objQuery = `
    FOR f IN org_00D60000000Js55EAC_fields
      COLLECT obj = f.objectName WITH COUNT INTO cnt
      SORT cnt DESC
      LIMIT 10
      RETURN { obj, cnt }
  `;
  const objCursor = await db.query(objQuery);
  const objs = await objCursor.all();
  console.log('Top objects by field count:', JSON.stringify(objs, null, 2));
}
check().catch(e => console.error(e.message));
