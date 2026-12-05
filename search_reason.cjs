const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });
  const q = 'FOR l IN org_00D60000000Js55EAC_layouts FILTER l.fullName == "Case-Clarify Clone Case" RETURN l.layoutSections';
  const c = await db.query(q);
  const r = await c.all();
  const sections = r[0];
  // Search for Reason field in any section
  const str = JSON.stringify(sections);
  const findReason = str.includes('Reason');
  console.log('Raw sections contains Reason:', findReason);
  // Get all field names from sections
  let fields = [];
  for (const s of (Array.isArray(sections) ? sections : [sections])) {
    const cols = Array.isArray(s.layoutColumns) ? s.layoutColumns : [s.layoutColumns];
    for (const col of cols) {
      if (!col || !col.layoutItems) continue;
      const items = Array.isArray(col.layoutItems) ? col.layoutItems : [col.layoutItems];
      for (const item of items) {
        if (item.field) fields.push(item.field);
      }
    }
  }
  const reasonFields = fields.filter(f => f.toLowerCase().includes('reason'));
  console.log('Reason-related fields in layout:', reasonFields);
})();
