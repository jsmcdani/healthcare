/**
 * Generate Synthetic Snapshots for Demo
 *
 * Creates 15 days of realistic metadata change history
 * for the Change Analysis dashboard demo.
 *
 * SAFE: Only creates new records in MetadataSnapshot and MetadataChange collections.
 * Does NOT modify any actual org data.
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

// Realistic change patterns for a production org
const CHANGE_PATTERNS = [
  // Day 1-3: New fields being added (new feature development)
  { day: 1, added: 3, modified: 1, removed: 0, types: ['CustomField'], risk: 'low' },
  { day: 2, added: 5, modified: 2, removed: 0, types: ['CustomField', 'ValidationRule'], risk: 'medium' },
  { day: 3, added: 2, modified: 0, removed: 0, types: ['CustomField'], risk: 'low' },

  // Day 4-5: Label/UX improvements
  { day: 4, added: 0, modified: 4, removed: 0, types: ['CustomField'], risk: 'low' },
  { day: 5, added: 1, modified: 3, removed: 0, types: ['CustomField', 'Layout'], risk: 'low' },

  // Day 6-8: Validation and Flow updates (more impactful)
  { day: 6, added: 2, modified: 1, removed: 0, types: ['ValidationRule', 'Flow'], risk: 'high' },
  { day: 7, added: 0, modified: 3, removed: 0, types: ['Flow', 'ApexClass'], risk: 'high' },
  { day: 8, added: 1, modified: 2, removed: 1, types: ['ValidationRule'], risk: 'medium' },

  // Day 9-10: Minor updates
  { day: 9, added: 0, modified: 1, removed: 0, types: ['CustomField'], risk: 'low' },
  { day: 10, added: 2, modified: 0, removed: 0, types: ['CustomField', 'Report'], risk: 'low' },

  // Day 11-12: More significant changes
  { day: 11, added: 1, modified: 4, removed: 0, types: ['ApexClass', 'ApexTrigger'], risk: 'high' },
  { day: 12, added: 3, modified: 2, removed: 1, types: ['CustomField', 'ValidationRule'], risk: 'medium' },

  // Day 13-15: Cleanup and minor tweaks
  { day: 13, added: 0, modified: 2, removed: 2, types: ['CustomField'], risk: 'low' },
  { day: 14, added: 1, modified: 1, removed: 0, types: ['Flow'], risk: 'medium' },
  { day: 15, added: 0, modified: 0, removed: 0, types: [], risk: 'low' }, // Quiet day
];

// Sample object names from actual org
const OBJECTS = [
  'Account', 'Contact', 'Lead', 'Opportunity', 'Case',
  'ALN_Data__c', 'Custom_App__c', 'Integration_Log__c', 'Audit_Record__c'
];

// Sample field suffixes for generating names
const FIELD_SUFFIXES = [
  'Status__c', 'Date__c', 'Amount__c', 'Description__c', 'Category__c',
  'Priority__c', 'Owner__c', 'Reference__c', 'Count__c', 'Flag__c'
];

// Sample users who made changes
const USERS = [
  'Admin User', 'John Developer', 'Sarah Config', 'Mike Release', 'Lisa Admin'
];

function getDateString(daysAgo) {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  return date.toISOString().split('T')[0];
}

function getRandomElement(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function generateFieldName(object, index) {
  const suffix = getRandomElement(FIELD_SUFFIXES);
  return `${object}.New_Field_${index}_${suffix}`;
}

function calculateBlastRadius(type, risk) {
  const base = {
    'CustomField': { low: 5, medium: 15, high: 30 },
    'ValidationRule': { low: 10, medium: 25, high: 50 },
    'Flow': { low: 20, medium: 40, high: 80 },
    'ApexClass': { low: 15, medium: 35, high: 70 },
    'ApexTrigger': { low: 25, medium: 50, high: 100 },
    'Layout': { low: 3, medium: 8, high: 15 },
    'Report': { low: 2, medium: 5, high: 10 }
  };
  const typeBase = base[type] || base['CustomField'];
  const variance = Math.floor(Math.random() * 10) - 5;
  return Math.max(1, typeBase[risk] + variance);
}

async function clearExistingDemoData() {
  console.log('Clearing existing demo data...');

  // Clear MetadataChange records for this org
  await db.query(`
    FOR c IN MetadataChange
      FILTER c.orgId == @orgId AND c.isDemo == true
      REMOVE c IN MetadataChange
  `, { orgId: ORG_ID });

  // Clear demo MetadataSnapshot records
  await db.query(`
    FOR s IN MetadataSnapshot
      FILTER s.orgId == @orgId AND s.isDemo == true
      REMOVE s IN MetadataSnapshot
  `, { orgId: ORG_ID });

  console.log('Cleared existing demo data');
}

async function createSnapshot(date, itemCount) {
  const snapshotCollection = db.collection('MetadataSnapshot');

  const snapshot = {
    orgId: ORG_ID,
    snapshotDate: date,
    snapshotType: 'nightly',
    itemCount: itemCount,
    createdAt: new Date(`${date}T07:00:00Z`).toISOString(),
    isDemo: true, // Mark as demo data for easy cleanup
    metadata: {
      fields: itemCount - 500,
      objects: 1410,
      flows: 439,
      apexClasses: 945,
      validationRules: 639
    }
  };

  await snapshotCollection.save(snapshot);
  return snapshot;
}

async function createChangeRecord(date, changeType, metadataType, objectName, risk) {
  const changeCollection = db.collection('MetadataChange');

  const blastRadius = calculateBlastRadius(metadataType, risk);
  const riskScore = risk === 'high' ? 8 + Math.random() * 2 :
                    risk === 'medium' ? 5 + Math.random() * 3 :
                    1 + Math.random() * 4;

  const change = {
    orgId: ORG_ID,
    changeType: changeType,
    metadataType: metadataType,
    objectName: objectName,
    detectedAt: new Date(`${date}T07:30:00Z`).toISOString(),
    snapshotDate: date,
    lastModifiedBy: getRandomElement(USERS),
    lastModifiedDate: new Date(`${date}T06:45:00Z`).toISOString(),
    riskScore: Math.round(riskScore * 10) / 10,
    blastRadius: blastRadius,
    isDemo: true, // Mark as demo data
    analysis: {
      impactedComponents: blastRadius,
      impactedFlows: Math.floor(blastRadius * 0.1),
      impactedApex: Math.floor(blastRadius * 0.05),
      impactedReports: Math.floor(blastRadius * 0.15)
    }
  };

  await changeCollection.save(change);
  return change;
}

async function generateDemoData() {
  console.log('\\n=== Generating Demo Snapshot Data ===\\n');
  console.log('Org ID:', ORG_ID);
  console.log('Days to generate:', CHANGE_PATTERNS.length);

  // Clear any existing demo data first
  await clearExistingDemoData();

  let baselineItemCount = 36798;
  let totalChanges = 0;
  let fieldIndex = 1;

  // Generate snapshots and changes for each day
  for (const pattern of CHANGE_PATTERNS) {
    const date = getDateString(16 - pattern.day); // 15 days ago to today

    console.log(`\\nDay ${pattern.day} (${date}):`);
    console.log(`  Pattern: +${pattern.added} added, ~${pattern.modified} modified, -${pattern.removed} removed`);

    // Create snapshot for this day
    await createSnapshot(date, baselineItemCount);

    // Create change records
    for (let i = 0; i < pattern.added; i++) {
      const type = getRandomElement(pattern.types);
      const object = getRandomElement(OBJECTS);
      const fieldName = generateFieldName(object, fieldIndex++);
      await createChangeRecord(date, 'Added', type, fieldName, pattern.risk);
      totalChanges++;
    }

    for (let i = 0; i < pattern.modified; i++) {
      const type = getRandomElement(pattern.types);
      const object = getRandomElement(OBJECTS);
      const fieldName = `${object}.Existing_Field_${Math.floor(Math.random() * 100)}__c`;
      await createChangeRecord(date, 'Modified', type, fieldName, pattern.risk);
      totalChanges++;
    }

    for (let i = 0; i < pattern.removed; i++) {
      const type = getRandomElement(pattern.types);
      const object = getRandomElement(OBJECTS);
      const fieldName = `${object}.Deprecated_Field_${Math.floor(Math.random() * 50)}__c`;
      await createChangeRecord(date, 'Removed', type, fieldName, pattern.risk);
      totalChanges++;
    }

    // Update baseline for next day
    baselineItemCount += pattern.added - pattern.removed;

    console.log(`  Created: 1 snapshot, ${pattern.added + pattern.modified + pattern.removed} changes`);
  }

  console.log('\\n=== Summary ===');
  console.log('Total snapshots created:', CHANGE_PATTERNS.length);
  console.log('Total change records created:', totalChanges);
  console.log('\\nDemo data generation complete!');
  console.log('Refresh the Change Analysis dashboard to see the data.');
}

// Run the generator
generateDemoData().catch(err => {
  console.error('Error generating demo data:', err);
  process.exit(1);
});
