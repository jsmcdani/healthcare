const { Database } = require('arangojs');
const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

async function check() {
  // Count total layouts
  const countQuery = `RETURN LENGTH(org_00D60000000Js55EAC_layouts)`;
  const countCursor = await db.query(countQuery);
  const count = await countCursor.all();
  console.log('Total layouts in collection:', count[0]);
  
  // Check Case layouts specifically
  const caseQuery = `
    FOR l IN org_00D60000000Js55EAC_layouts
      FILTER STARTS_WITH(l.fullName, 'Case-')
      RETURN { name: l.fullName, fieldCount: LENGTH(l.fieldNames || []) }
  `;
  const caseCursor = await db.query(caseQuery);
  const caseLayouts = await caseCursor.all();
  console.log('Case layouts:', JSON.stringify(caseLayouts, null, 2));
  
  // Check if Case.Reason is in any layout fieldNames
  const reasonQuery = `
    FOR l IN org_00D60000000Js55EAC_layouts
      FILTER 'Case.Reason' IN l.fieldNames OR 'Reason' IN l.fieldNames
      RETURN { name: l.fullName, fieldNames: l.fieldNames }
  `;
  const reasonCursor = await db.query(reasonQuery);
  const reasonLayouts = await reasonCursor.all();
  console.log('Layouts with Case.Reason:', reasonLayouts.length);
  console.log(JSON.stringify(reasonLayouts.slice(0,3), null, 2));
}
check().catch(e => console.error(e.message));
