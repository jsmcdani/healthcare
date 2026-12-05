/**
 * Count ALL metadata across all org collections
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

// All metadata collections to track
const METADATA_COLLECTIONS = [
  { name: 'fields', type: 'CustomField' },
  { name: 'objects', type: 'CustomObject' },
  { name: 'flows', type: 'Flow' },
  { name: 'apex_classes', type: 'ApexClass' },
  { name: 'apex_triggers', type: 'ApexTrigger' },
  { name: 'validation_rules', type: 'ValidationRule' },
  { name: 'layouts', type: 'Layout' },
  { name: 'reports', type: 'Report' },
  { name: 'dashboards', type: 'Dashboard' },
  { name: 'flexipages', type: 'FlexiPage' },
  { name: 'permission_sets', type: 'PermissionSet' },
  { name: 'profiles', type: 'Profile' },
  { name: 'workflow_rules', type: 'WorkflowRule' },
  { name: 'formula_fields', type: 'FormulaField' },
  { name: 'field_permissions', type: 'FieldPermission' },
  { name: 'object_permissions', type: 'ObjectPermission' },
  { name: 'permissions', type: 'Permission' },
  { name: 'users', type: 'User' },
  { name: 'permission_set_groups', type: 'PermissionSetGroup' },
];

async function countAllMetadata() {
  console.log('\n=== Counting ALL Metadata in Org ===\n');
  console.log('Org ID:', ORG_ID);

  let totalMetadata = 0;
  const breakdown = [];

  for (const meta of METADATA_COLLECTIONS) {
    const collectionName = `org_${ORG_ID}_${meta.name}`;
    try {
      const collection = db.collection(collectionName);
      const exists = await collection.exists();
      if (exists) {
        const count = await collection.count();
        breakdown.push({ type: meta.type, collection: meta.name, count: count.count });
        totalMetadata += count.count;
      }
    } catch (e) {
      // Collection doesn't exist
    }
  }

  // Sort by count descending
  breakdown.sort((a, b) => b.count - a.count);

  console.log('Metadata Type             | Count');
  console.log('--------------------------|--------');
  for (const b of breakdown) {
    console.log(`${b.type.padEnd(25)} | ${b.count.toLocaleString()}`);
  }

  console.log('--------------------------|--------');
  console.log(`TOTAL METADATA            | ${totalMetadata.toLocaleString()}`);

  return { total: totalMetadata, breakdown };
}

countAllMetadata().then(() => process.exit(0)).catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
