/**
 * Compare edge types between FULL sandbox and PROD org
 */
import 'dotenv/config';
import { Database } from 'arangojs';

const db = new Database({
  url: 'http://localhost:8529',
  databaseName: 'servient'
});
db.useBasicAuth('root', 'servient123');

const FULL_ORG = '00Dcf000002TDjzEAG';  // FULL sandbox
const PROD_ORG = '00D60000000Js55EAC';  // PRODUCTION

async function compare() {
  console.log('Comparing FULL sandbox vs PROD org edges...\n');

  // Get FULL sandbox edges
  const fullEdgesQuery = await db.query(`
    FOR e IN org_${FULL_ORG}_edges
      COLLECT edgeType = e.edgeType WITH COUNT INTO cnt
      SORT cnt DESC
      RETURN { edgeType, count: cnt }
  `);
  const fullEdges = await fullEdgesQuery.all();

  // Get PROD edges
  const prodEdgesQuery = await db.query(`
    FOR e IN org_${PROD_ORG}_edges
      COLLECT edgeType = e.edgeType WITH COUNT INTO cnt
      SORT cnt DESC
      RETURN { edgeType, count: cnt }
  `);
  const prodEdges = await prodEdgesQuery.all();

  // Check contains collections too
  let fullContains = [];
  let prodContains = [];

  try {
    const fullContainsQuery = await db.query(`
      FOR e IN org_${FULL_ORG}_contains
        COLLECT relation = e.relation WITH COUNT INTO cnt
        RETURN { relation, count: cnt }
    `);
    fullContains = await fullContainsQuery.all();
  } catch (e) {
    console.log('FULL contains collection not found');
  }

  try {
    const prodContainsQuery = await db.query(`
      FOR e IN org_${PROD_ORG}_contains
        COLLECT relation = e.relation WITH COUNT INTO cnt
        RETURN { relation, count: cnt }
    `);
    prodContains = await prodContainsQuery.all();
  } catch (e) {
    console.log('PROD contains collection not found');
  }

  // Get object/field counts
  let fullObjects = 0, fullFields = 0, prodObjects = 0, prodFields = 0;

  try {
    const q1 = await db.query(`RETURN LENGTH(org_${FULL_ORG}_objects)`);
    fullObjects = (await q1.all())[0] || 0;
    const q2 = await db.query(`RETURN LENGTH(org_${FULL_ORG}_fields)`);
    fullFields = (await q2.all())[0] || 0;
  } catch (e) {}

  try {
    const q3 = await db.query(`RETURN LENGTH(org_${PROD_ORG}_objects)`);
    prodObjects = (await q3.all())[0] || 0;
    const q4 = await db.query(`RETURN LENGTH(org_${PROD_ORG}_fields)`);
    prodFields = (await q4.all())[0] || 0;
  } catch (e) {}

  console.log('='.repeat(60));
  console.log('FULL Sandbox (00DU7000006cZZBMA2)');
  console.log('='.repeat(60));
  console.log(`Objects: ${fullObjects}`);
  console.log(`Fields: ${fullFields}`);
  console.log('\nEdges collection:');
  fullEdges.forEach(e => console.log(`  ${e.edgeType}: ${e.count}`));
  console.log(`\nTotal edges: ${fullEdges.reduce((sum, e) => sum + e.count, 0)}`);
  if (fullContains.length > 0) {
    console.log('\nContains collection:');
    fullContains.forEach(e => console.log(`  ${e.relation}: ${e.count}`));
  }

  console.log('\n' + '='.repeat(60));
  console.log('PROD (00D60000000Js55EAC)');
  console.log('='.repeat(60));
  console.log(`Objects: ${prodObjects}`);
  console.log(`Fields: ${prodFields}`);
  console.log('\nEdges collection:');
  prodEdges.forEach(e => console.log(`  ${e.edgeType}: ${e.count}`));
  console.log(`\nTotal edges: ${prodEdges.reduce((sum, e) => sum + e.count, 0)}`);
  if (prodContains.length > 0) {
    console.log('\nContains collection:');
    prodContains.forEach(e => console.log(`  ${e.relation}: ${e.count}`));
  }

  // Analysis
  console.log('\n' + '='.repeat(60));
  console.log('ANALYSIS');
  console.log('='.repeat(60));

  const fullEdgeTypes = new Set(fullEdges.map(e => e.edgeType));
  const prodEdgeTypes = new Set(prodEdges.map(e => e.edgeType));

  const missingInProd = [...fullEdgeTypes].filter(t => !prodEdgeTypes.has(t));
  const extraInProd = [...prodEdgeTypes].filter(t => !fullEdgeTypes.has(t));

  if (missingInProd.length > 0) {
    console.log('\nEdge types in FULL but NOT in PROD:');
    missingInProd.forEach(t => console.log(`  - ${t}`));
  }

  if (extraInProd.length > 0) {
    console.log('\nEdge types in PROD but NOT in FULL:');
    extraInProd.forEach(t => console.log(`  - ${t}`));
  }
}

compare().catch(console.error).finally(() => process.exit(0));
