/**
 * Explore Real Metadata - See what actual metadata exists for the org
 */

import { Database } from 'arangojs';
import config from '../config/index.js';

const db = new Database({
  url: config.arango?.url || 'http://localhost:8529',
  databaseName: config.arango?.database || 'servient',
  auth: {
    username: config.arango?.username || 'root',
    password: config.arango?.password || ''
  }
});

const ORG_ID = '00Dcf000002TDjzEAG';

async function exploreMetadata() {
  console.log('\n=== Exploring Real Metadata ===\n');
  console.log('Org ID:', ORG_ID);

  try {
    // List available collections for this org
    const collections = await db.collections();
    const orgCollections = collections.filter(c => c.name.includes(ORG_ID));
    console.log('\nOrg-specific collections:');
    for (const c of orgCollections) {
      const info = await c.count();
      console.log(`  ${c.name}: ${info.count} docs`);
    }

    // Check fields collection
    const fieldsCollection = `org_${ORG_ID}_fields`;
    try {
      const fieldsCursor = await db.query(`
        FOR f IN @@collection
          LIMIT 5
          RETURN {
            fullName: f.fullName,
            objectName: f.objectName,
            name: f.name,
            dataType: f.dataType,
            isCustom: f.isCustom,
            metadataType: f.metadataType
          }
      `, { '@collection': fieldsCollection });

      const sampleFields = await fieldsCursor.all();
      console.log('\nSample fields from org collection:');
      console.log(JSON.stringify(sampleFields, null, 2));

      // Get count by metadata type
      const typeCursor = await db.query(`
        FOR f IN @@collection
          COLLECT type = f.metadataType WITH COUNT INTO count
          SORT count DESC
          RETURN { type, count }
      `, { '@collection': fieldsCollection });

      const typeBreakdown = await typeCursor.all();
      console.log('\nMetadata type breakdown:');
      typeBreakdown.forEach(t => console.log(`  ${t.type || 'Field'}: ${t.count}`));
    } catch (e) {
      console.log(`\nNo fields collection: ${e.message}`);
    }

    // Check edge collections for dependencies
    const edgeCollections = ['USES_FIELD', 'DISPLAYS', 'CALLS_ENDPOINT', 'TRIGGERS_ON', 'field_references'];
    console.log('\nEdge collections (for blast radius):');
    for (const edgeName of edgeCollections) {
      try {
        const edgeCollection = db.collection(edgeName);
        const exists = await edgeCollection.exists();
        if (exists) {
          const count = await edgeCollection.count();
          console.log(`  ${edgeName}: ${count.count} edges`);
        } else {
          console.log(`  ${edgeName}: does not exist`);
        }
      } catch (e) {
        console.log(`  ${edgeName}: error - ${e.message}`);
      }
    }

    // Check metadata_fields in servient_metadata_snapshots
    console.log('\n--- Checking metadata_fields collection ---');
    try {
      const mfCursor = await db.query(`
        FOR f IN metadata_fields
          FILTER f.orgId == @orgId
          LIMIT 5
          RETURN {
            _id: f._id,
            qualifiedApiName: f.qualifiedApiName,
            label: f.label,
            type: f.type
          }
      `, { orgId: ORG_ID });

      const metadataFields = await mfCursor.all();
      console.log('Sample metadata_fields:');
      console.log(JSON.stringify(metadataFields, null, 2));
    } catch (e) {
      console.log(`metadata_fields: ${e.message}`);
    }

  } catch (error) {
    console.error('Error exploring metadata:', error.message);
  }
}

exploreMetadata().then(() => process.exit(0));
