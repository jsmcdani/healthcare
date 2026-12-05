const { Database } = require('arangojs');
const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

async function check() {
  // Total Case layouts
  const totalQuery = `
    FOR l IN org_00D60000000Js55EAC_layouts
      FILTER STARTS_WITH(l.fullName, 'Case-')
      COLLECT WITH COUNT INTO c
      RETURN c
  `;
  const totalCursor = await db.query(totalQuery);
  const total = await totalCursor.all();
  console.log('Total Case layouts:', total[0]);
  
  // Case layouts WITH Case.Reason
  const withQuery = `
    FOR l IN org_00D60000000Js55EAC_layouts
      FILTER STARTS_WITH(l.fullName, 'Case-')
      FILTER 'Case.Reason' IN (l.fieldNames || [])
      COLLECT WITH COUNT INTO c
      RETURN c
  `;
  const withCursor = await db.query(withQuery);
  const withReason = await withCursor.all();
  console.log('Case layouts WITH Case.Reason:', withReason[0]);
  
  // Case layouts WITHOUT Case.Reason
  const withoutQuery = `
    FOR l IN org_00D60000000Js55EAC_layouts
      FILTER STARTS_WITH(l.fullName, 'Case-')
      FILTER 'Case.Reason' NOT IN (l.fieldNames || [])
      RETURN l.fullName
  `;
  const withoutCursor = await db.query(withoutQuery);
  const without = await withoutCursor.all();
  console.log('Case layouts WITHOUT Case.Reason:', without.length);
  console.log(without);
}
check().catch(e => console.error(e.message));
