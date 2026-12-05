/**
 * Ingestion Validation Script
 *
 * Runs after each ingestion to verify data integrity.
 * Usage: node scripts/validate-ingestion.cjs [orgId]
 */
const { Database } = require('arangojs');

const ORG_ID = process.argv[2] || '00D60000000Js55EAC';

// Expected minimums - adjust based on your org
const EXPECTED = {
  objects: 100,
  fields: 1000,
  edges: 10000,
  flows: 10,
  layouts: 50,
  list_views: 50,
  field_sets: 5,
  reports: 50,
  apex_classes: 10,
  validation_rules: 10
};

// Known test cases - fields that MUST have dependencies
const TEST_CASES = [
  { field: 'Case.Reason', minLayouts: 20, minFlows: 1, minTotal: 30 },
  { field: 'Account.Name', minLayouts: 10, minTotal: 50 },
  { field: 'Contact.Email', minLayouts: 5, minTotal: 20 }
];

async function validate() {
  const db = new Database({
    url: 'http://127.0.0.1:8529',
    databaseName: 'servient',
    auth: { username: 'root', password: 'servient123' }
  });

  const prefix = `org_${ORG_ID}_`;
  let passed = 0;
  let failed = 0;
  const failures = [];

  console.log('='.repeat(60));
  console.log(`INGESTION VALIDATION - Org: ${ORG_ID}`);
  console.log('='.repeat(60));

  // 1. Collection Counts
  console.log('\n--- Collection Counts ---');
  for (const [name, minCount] of Object.entries(EXPECTED)) {
    try {
      const q = `RETURN LENGTH(${prefix}${name})`;
      const cursor = await db.query(q);
      const [count] = await cursor.all();

      const status = count >= minCount ? 'PASS' : 'FAIL';
      const icon = status === 'PASS' ? '✓' : '✗';
      console.log(`${icon} ${name}: ${count} (min: ${minCount}) [${status}]`);

      if (status === 'PASS') passed++;
      else {
        failed++;
        failures.push(`${name}: got ${count}, expected >= ${minCount}`);
      }
    } catch (e) {
      console.log(`✗ ${name}: ERROR - ${e.message} [FAIL]`);
      failed++;
      failures.push(`${name}: collection error`);
    }
  }

  // 2. Edge Types
  console.log('\n--- Edge Types ---');
  const edgeTypeQ = `
    FOR e IN ${prefix}edges
      COLLECT type = e.edgeType WITH COUNT INTO cnt
      SORT cnt DESC
      RETURN { type, cnt }
  `;
  const etCursor = await db.query(edgeTypeQ);
  const edgeTypes = await etCursor.all();

  const requiredEdgeTypes = ['DISPLAYS', 'READS_FIELD', 'WRITES_FIELD', 'VALIDATES', 'REFERENCES'];
  for (const required of requiredEdgeTypes) {
    const found = edgeTypes.find(e => e.type === required);
    const status = found && found.cnt > 0 ? 'PASS' : 'FAIL';
    const icon = status === 'PASS' ? '✓' : '✗';
    const count = found ? found.cnt : 0;
    console.log(`${icon} ${required}: ${count} [${status}]`);

    if (status === 'PASS') passed++;
    else {
      failed++;
      failures.push(`Edge type ${required} missing`);
    }
  }

  // Show all edge types
  console.log('\n  All edge types:');
  edgeTypes.forEach(e => console.log(`    ${e.type}: ${e.cnt}`));

  // 3. Test Cases - Known Fields
  console.log('\n--- Field Dependency Test Cases ---');
  for (const tc of TEST_CASES) {
    const fieldId = `${prefix}fields/${tc.field}`;

    // Check field exists
    const fieldExistsQ = `RETURN DOCUMENT("${fieldId}") != null`;
    const feCursor = await db.query(fieldExistsQ);
    const [fieldExists] = await feCursor.all();

    if (!fieldExists) {
      console.log(`✗ ${tc.field}: FIELD NOT FOUND [FAIL]`);
      failed++;
      failures.push(`${tc.field} field not in database`);
      continue;
    }

    // Count dependencies
    const depQ = `
      FOR e IN ${prefix}edges
        FILTER e._to == "${fieldId}"
        COLLECT sourceType = e.sourceType WITH COUNT INTO cnt
        RETURN { sourceType, cnt }
    `;
    const depCursor = await db.query(depQ);
    const deps = await depCursor.all();

    const layoutCount = deps.find(d => d.sourceType === 'Layout')?.cnt || 0;
    const flowCount = deps.find(d => d.sourceType === 'Flow')?.cnt || 0;
    const totalCount = deps.reduce((sum, d) => sum + d.cnt, 0);

    let status = 'PASS';
    const issues = [];

    if (tc.minLayouts && layoutCount < tc.minLayouts) {
      issues.push(`layouts: ${layoutCount} < ${tc.minLayouts}`);
      status = 'FAIL';
    }
    if (tc.minFlows && flowCount < tc.minFlows) {
      issues.push(`flows: ${flowCount} < ${tc.minFlows}`);
      status = 'FAIL';
    }
    if (tc.minTotal && totalCount < tc.minTotal) {
      issues.push(`total: ${totalCount} < ${tc.minTotal}`);
      status = 'FAIL';
    }

    const icon = status === 'PASS' ? '✓' : '✗';
    console.log(`${icon} ${tc.field}: ${totalCount} deps (${layoutCount} layouts, ${flowCount} flows) [${status}]`);

    if (status === 'PASS') passed++;
    else {
      failed++;
      failures.push(`${tc.field}: ${issues.join(', ')}`);
    }

    // Show breakdown
    deps.forEach(d => console.log(`    ${d.sourceType}: ${d.cnt}`));
  }

  // 4. Summary
  console.log('\n' + '='.repeat(60));
  console.log(`SUMMARY: ${passed} passed, ${failed} failed`);

  if (failed > 0) {
    console.log('\nFAILURES:');
    failures.forEach(f => console.log(`  - ${f}`));
    console.log('\n❌ VALIDATION FAILED');
    process.exit(1);
  } else {
    console.log('\n✅ VALIDATION PASSED');
    process.exit(0);
  }
}

validate().catch(e => {
  console.error('Validation error:', e.message);
  process.exit(1);
});
