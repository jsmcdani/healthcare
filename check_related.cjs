const { Database } = require('arangojs');
(async () => {
  const db = new Database({ url: 'http://127.0.0.1:8529', databaseName: 'servient', auth: { username: 'root', password: 'servient123' } });
  
  // Check Account layouts for Case-related relatedLists
  const q = `
    FOR l IN org_00D60000000Js55EAC_layouts
      FILTER STARTS_WITH(l.fullName, 'Account-')
      FILTER l.relatedLists != null
      LET caseRelated = (
        FOR rl IN (IS_ARRAY(l.relatedLists) ? l.relatedLists : [l.relatedLists])
          FILTER CONTAINS(LOWER(rl.relatedList || ''), 'case') OR CONTAINS(LOWER(TO_STRING(rl.fields || '')), 'reason')
          RETURN rl
      )
      FILTER LENGTH(caseRelated) > 0
      RETURN { name: l.fullName, caseRelated: caseRelated[0].relatedList, fields: caseRelated[0].fields }
  `;
  const c = await db.query(q);
  const r = await c.all();
  console.log('Account layouts with Case related lists:', r.length);
  r.slice(0, 5).forEach(l => console.log(' -', l.name, ':', l.caseRelated, 'fields:', JSON.stringify(l.fields)));
})();
