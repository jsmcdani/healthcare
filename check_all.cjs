const { Database } = require('arangojs');
const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

async function check() {
  // Find ALL layouts that have Reason field (any object)
  const query = `
    FOR l IN org_00D60000000Js55EAC_layouts
      LET hasReason = LENGTH(
        FOR f IN (l.fieldNames || [])
          FILTER CONTAINS(LOWER(f), 'reason')
          RETURN 1
      ) > 0
      FILTER hasReason
      RETURN { name: l.fullName, objectName: l.objectName }
  `;
  const cursor = await db.query(query);
  const layouts = await cursor.all();
  console.log('Layouts with any Reason field:', layouts.length);
  layouts.forEach(l => console.log(' -', l.name));
}
check().catch(e => console.error(e.message));
