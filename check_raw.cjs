const { Database } = require('arangojs');
const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });

async function check() {
  // Get a Case layout and look at raw layoutSections
  const query = `
    FOR l IN org_00D60000000Js55EAC_layouts
      FILTER l.fullName == 'Case-CS Master Case Page Layout'
      RETURN l
  `;
  const cursor = await db.query(query);
  const layouts = await cursor.all();
  
  if (layouts.length > 0) {
    const layout = layouts[0];
    console.log('Layout:', layout.fullName);
    console.log('Extracted fieldNames count:', (layout.fieldNames || []).length);
    console.log('Has Reason in fieldNames:', (layout.fieldNames || []).includes('Case.Reason'));
    
    // Check if layoutSections exists and has data
    if (layout.layoutSections) {
      const sections = Array.isArray(layout.layoutSections) ? layout.layoutSections : [layout.layoutSections];
      console.log('Section count:', sections.length);
      
      // Find Reason field in raw sections
      let foundReason = false;
      for (const section of sections) {
        const columns = Array.isArray(section.layoutColumns) ? section.layoutColumns : [section.layoutColumns];
        for (const col of columns) {
          if (!col || !col.layoutItems) continue;
          const items = Array.isArray(col.layoutItems) ? col.layoutItems : [col.layoutItems];
          for (const item of items) {
            if (item.field && item.field.toLowerCase().includes('reason')) {
              console.log('Found Reason field in section:', section.label, 'field:', item.field);
              foundReason = true;
            }
          }
        }
      }
      if (!foundReason) console.log('Reason NOT found in layoutSections');
    } else {
      console.log('NO layoutSections data!');
    }
  }
}
check().catch(e => console.error(e.message));
