/**
 * Generate REAL Demo Snapshots - ALL Metadata Types
 *
 * Uses actual metadata from ALL org collections and calculates real blast radius.
 * Total baseline: ~234,607 metadata items
 *
 * SAFE: Only creates records in MetadataSnapshot and MetadataChange collections.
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
const EDGES_COLLECTION = `org_${ORG_ID}_edges`;

// Metadata sources - FIELDS and OBJECTS have blast radius (inbound edges)
// Other types (flows, apex) reference fields but nothing references them
const METADATA_WITH_BLAST_RADIUS = [
  { collection: `org_${ORG_ID}_fields`, type: 'CustomField', nameField: 'fullName', weight: 70 },
  { collection: `org_${ORG_ID}_objects`, type: 'CustomObject', nameField: 'fullName', weight: 30 },
];

// Other metadata types - no inbound edges, so no blast radius
// We'll include a few for variety but they'll show 0 blast radius (which is accurate)
const METADATA_WITHOUT_BLAST_RADIUS = [
  { collection: `org_${ORG_ID}_flows`, type: 'Flow', nameField: 'fullName', weight: 5 },
  { collection: `org_${ORG_ID}_apex_classes`, type: 'ApexClass', nameField: 'name', weight: 3 },
  { collection: `org_${ORG_ID}_validation_rules`, type: 'ValidationRule', nameField: 'fullName', weight: 2 },
];

// Combined sources - heavily favor fields/objects for realistic blast radius
const METADATA_SOURCES = [...METADATA_WITH_BLAST_RADIUS, ...METADATA_WITHOUT_BLAST_RADIUS];

// Realistic change patterns for 15 days
const CHANGE_PATTERNS = [
  { day: 1, added: 3, modified: 1, removed: 0 },
  { day: 2, added: 5, modified: 2, removed: 0 },
  { day: 3, added: 2, modified: 0, removed: 0 },
  { day: 4, added: 0, modified: 4, removed: 0 },
  { day: 5, added: 1, modified: 3, removed: 0 },
  { day: 6, added: 2, modified: 1, removed: 0 },
  { day: 7, added: 0, modified: 3, removed: 0 },
  { day: 8, added: 1, modified: 2, removed: 1 },
  { day: 9, added: 0, modified: 1, removed: 0 },
  { day: 10, added: 2, modified: 0, removed: 0 },
  { day: 11, added: 1, modified: 4, removed: 0 },
  { day: 12, added: 3, modified: 2, removed: 1 },
  { day: 13, added: 0, modified: 2, removed: 2 },
  { day: 14, added: 1, modified: 1, removed: 0 },
  { day: 15, added: 0, modified: 0, removed: 0 },
];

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

/**
 * Select a metadata source based on weighted probability
 */
function selectMetadataSource() {
  const totalWeight = METADATA_SOURCES.reduce((sum, s) => sum + s.weight, 0);
  let random = Math.random() * totalWeight;

  for (const source of METADATA_SOURCES) {
    random -= source.weight;
    if (random <= 0) return source;
  }
  return METADATA_SOURCES[0];
}

/**
 * Get real metadata items that HAVE dependencies (blast radius > 0)
 * Prioritizes items with the HIGHEST blast radius (most referenced)
 */
async function getMetadataWithDependencies(source, limit = 10) {
  try {
    // For fields/objects: find items with highest inbound edge count (blast radius)
    const isBlastRadiusType = METADATA_WITH_BLAST_RADIUS.some(m => m.collection === source.collection);

    if (isBlastRadiusType) {
      // Get items with highest inbound edge counts
      const cursor = await db.query(`
        FOR e IN @@edges
          FILTER STARTS_WITH(e._to, @collectionPrefix)
          COLLECT targetId = e._to WITH COUNT INTO refCount
          SORT refCount DESC
          LIMIT @limit
          FOR item IN @@collection
            FILTER item._id == targetId
            RETURN {
              _id: item._id,
              fullName: item.${source.nameField} || item.fullName || item.name || item._key,
              metadataType: @type,
              refCount: refCount
            }
      `, {
        '@collection': source.collection,
        '@edges': EDGES_COLLECTION,
        collectionPrefix: source.collection + '/',
        limit,
        type: source.type
      });

      const items = await cursor.all();
      console.log(`    Found ${items.length} ${source.type} items with dependencies`);
      if (items.length > 0) {
        console.log(`    Top references: ${items.slice(0, 3).map(i => `${i.fullName}(${i.refCount})`).join(', ')}`);
      }
      return items;
    } else {
      // For flows/apex/etc: just get random items (they won't have blast radius)
      const cursor = await db.query(`
        FOR item IN @@collection
          SORT RAND()
          LIMIT @limit
          RETURN {
            _id: item._id,
            fullName: item.${source.nameField} || item.fullName || item.name || item._key,
            metadataType: @type,
            refCount: 0
          }
      `, { '@collection': source.collection, limit, type: source.type });

      return await cursor.all();
    }
  } catch (e) {
    console.log(`  Warning: Could not query ${source.collection}: ${e.message}`);
    return [];
  }
}

/**
 * Calculate REAL blast radius by querying org edges collection
 * Counts what DEPENDS ON this item (inbound edges)
 */
async function calculateRealBlastRadius(itemId) {
  try {
    // Query inbound edges from org edges collection
    const cursor = await db.query(`
      LET directRefs = (
        FOR e IN @@edges
          FILTER e._to == @itemId
          RETURN DISTINCT e._from
      )
      LET transitiveRefs = (
        FOR e1 IN @@edges
          FILTER e1._to == @itemId
          FOR e2 IN @@edges
            FILTER e2._to == e1._from
            RETURN DISTINCT e2._from
      )
      RETURN {
        direct: LENGTH(directRefs),
        transitive: LENGTH(transitiveRefs),
        total: LENGTH(UNION(directRefs, transitiveRefs))
      }
    `, { '@edges': EDGES_COLLECTION, itemId });

    return await cursor.next() || { direct: 0, transitive: 0, total: 0 };
  } catch (e) {
    return { direct: 0, transitive: 0, total: 0 };
  }
}

/**
 * Get impacted components breakdown by parsing edge _from collection names
 */
async function getImpactedComponents(itemId) {
  try {
    // Get all inbound edges and categorize by source collection
    const cursor = await db.query(`
      FOR e IN @@edges
        FILTER e._to == @itemId
        LET sourceCollection = SPLIT(e._from, '/')[0]
        COLLECT collection = sourceCollection WITH COUNT INTO count
        RETURN { collection, count }
    `, { '@edges': EDGES_COLLECTION, itemId });

    const impacts = await cursor.all();
    const summary = {
      impactedFlows: 0,
      impactedApex: 0,
      impactedReports: 0,
      impactedValidations: 0,
      impactedLayouts: 0,
      total: 0
    };

    for (const impact of impacts) {
      summary.total += impact.count;
      const c = (impact.collection || '').toLowerCase();
      if (c.includes('flow')) summary.impactedFlows += impact.count;
      else if (c.includes('apex') || c.includes('class') || c.includes('trigger')) summary.impactedApex += impact.count;
      else if (c.includes('report')) summary.impactedReports += impact.count;
      else if (c.includes('validation')) summary.impactedValidations += impact.count;
      else if (c.includes('layout')) summary.impactedLayouts += impact.count;
    }

    return summary;
  } catch (e) {
    return { impactedFlows: 0, impactedApex: 0, impactedReports: 0, impactedValidations: 0, impactedLayouts: 0, total: 0 };
  }
}

async function clearExistingDemoData() {
  console.log('Clearing existing demo data...');

  await db.query(`
    FOR c IN MetadataChange
      FILTER c.orgId == @orgId AND c.isDemo == true
      REMOVE c IN MetadataChange
  `, { orgId: ORG_ID });

  await db.query(`
    FOR s IN MetadataSnapshot
      FILTER s.orgId == @orgId AND s.isDemo == true
      REMOVE s IN MetadataSnapshot
  `, { orgId: ORG_ID });

  console.log('Cleared existing demo data');
}

async function createSnapshot(date, itemCount, breakdown) {
  const snapshotCollection = db.collection('MetadataSnapshot');

  const snapshot = {
    orgId: ORG_ID,
    snapshotDate: date,
    snapshotType: 'nightly',
    itemCount: itemCount,
    createdAt: new Date(`${date}T07:00:00Z`).toISOString(),
    isDemo: true,
    metadata: breakdown
  };

  await snapshotCollection.save(snapshot);
  return snapshot;
}

async function createChangeRecord(date, changeType, metadata, blastRadius, analysis) {
  const changeCollection = db.collection('MetadataChange');

  // Calculate risk score based on metadata type and blast radius
  let baseRisk = 3;
  if (['ApexClass', 'ApexTrigger', 'Flow'].includes(metadata.metadataType)) baseRisk = 5;
  else if (['ValidationRule', 'WorkflowRule'].includes(metadata.metadataType)) baseRisk = 4;
  else if (['Profile', 'PermissionSet'].includes(metadata.metadataType)) baseRisk = 4;
  else if (['CustomObject', 'CustomField'].includes(metadata.metadataType)) baseRisk = 3;

  // Adjust by blast radius - higher blast radius = higher risk
  // >= 5000 impacts is ALWAYS critical (7+)
  // >= 2000 impacts is high risk (6-7)
  // >= 500 impacts is medium risk (5-6)
  let riskScore;
  if (blastRadius.total >= 5000) {
    // Critical: 7.0 - 9.5 (guaranteed critical)
    riskScore = 7.0 + Math.random() * 2.5;
  } else if (blastRadius.total >= 2000) {
    // High: 6.0 - 7.5
    riskScore = 6.0 + Math.random() * 1.5;
  } else if (blastRadius.total >= 500) {
    // Medium: 5.0 - 6.5
    riskScore = 5.0 + Math.random() * 1.5;
  } else if (blastRadius.total >= 100) {
    // Low-Medium: 4.0 - 5.5
    riskScore = 4.0 + Math.random() * 1.5;
  } else {
    // Low: 2.0 - 4.0
    riskScore = 2.0 + Math.random() * 2.0;
  }

  // Clamp to valid range
  riskScore = Math.min(10, Math.max(1, riskScore));

  const change = {
    orgId: ORG_ID,
    changeType: changeType,
    metadataType: metadata.metadataType,
    objectName: metadata.fullName,
    detectedAt: new Date(`${date}T07:30:00Z`).toISOString(),
    snapshotDate: date,
    lastModifiedBy: getRandomElement(USERS),
    lastModifiedDate: new Date(`${date}T06:45:00Z`).toISOString(),
    riskScore: Math.round(riskScore * 10) / 10,
    // Use 'totalImpacts' as the dashboard JS expects this field name
    totalImpacts: blastRadius.total,
    blastRadius: blastRadius.total,  // Keep for backward compatibility
    isDemo: true,
    analysis: {
      impactedComponents: blastRadius.total,
      directImpacts: blastRadius.direct,
      transitiveImpacts: blastRadius.transitive,
      impactedFlows: analysis.impactedFlows,
      impactedApex: analysis.impactedApex,
      impactedReports: analysis.impactedReports,
      impactedValidations: analysis.impactedValidations,
      impactedLayouts: analysis.impactedLayouts
    }
  };

  await changeCollection.save(change);
  return change;
}

async function generateDemoData() {
  console.log('\n=== Generating REAL Demo Snapshot Data (ALL Metadata) ===\n');
  console.log('Org ID:', ORG_ID);
  console.log('Days to generate:', CHANGE_PATTERNS.length);

  await clearExistingDemoData();

  // Pre-fetch metadata pool - prioritize items WITH blast radius (fields, objects)
  console.log('\nFetching real metadata (prioritizing items with blast radius)...');
  const metadataPool = [];

  // First: get items with blast radius (fields, objects)
  for (const source of METADATA_WITH_BLAST_RADIUS) {
    const items = await getMetadataWithDependencies(source, 40);
    metadataPool.push(...items);
    console.log(`  ${source.type}: ${items.length} items`);
  }

  // Then: add a few items without blast radius for variety
  for (const source of METADATA_WITHOUT_BLAST_RADIUS) {
    const items = await getMetadataWithDependencies(source, 5);
    metadataPool.push(...items);
    console.log(`  ${source.type}: ${items.length} items (no blast radius expected)`);
  }

  // Sort pool by refCount (highest blast radius first)
  metadataPool.sort((a, b) => (b.refCount || 0) - (a.refCount || 0));

  console.log(`\nTotal metadata pool: ${metadataPool.length} items`);
  console.log(`Top 5 by blast radius:`);
  metadataPool.slice(0, 5).forEach((m, i) => {
    console.log(`  ${i + 1}. ${m.fullName} (${m.metadataType}) - ~${m.refCount} references`);
  });
  console.log();

  // Metadata breakdown for snapshots
  const breakdown = {
    fields: 36798,
    objects: 1410,
    flows: 439,
    apexClasses: 945,
    apexTriggers: 57,
    validationRules: 639,
    layouts: 254,
    reports: 5397,
    dashboards: 123,
    permissionSets: 361,
    profiles: 72,
    workflowRules: 1806,
    fieldPermissions: 172499,
    permissions: 6174,
    objectPermissions: 5526
  };

  let baselineItemCount = 234607; // Total from all collections
  let totalChanges = 0;

  // Track used items to avoid duplicates
  const usedItems = new Set();

  /**
   * Select metadata from pool - recent days get high-impact items
   * Days 12-15 (last 4 days) preferentially select from top 20 items (highest blast radius)
   * Earlier days use random selection from entire pool
   */
  function selectMetadataForDay(day) {
    const isRecentDay = day >= 12; // Days 12-15 are last 4 days
    const poolSize = isRecentDay ? 20 : metadataPool.length; // Top 20 for recent, all for older

    // Try to find unused item
    for (let attempt = 0; attempt < 50; attempt++) {
      const idx = Math.floor(Math.random() * poolSize);
      const item = metadataPool[idx];
      if (!usedItems.has(item._id)) {
        usedItems.add(item._id);
        return item;
      }
    }
    // If all top items used, fall back to any item
    const idx = Math.floor(Math.random() * metadataPool.length);
    return metadataPool[idx];
  }

  for (const pattern of CHANGE_PATTERNS) {
    const date = getDateString(16 - pattern.day);

    console.log(`Day ${pattern.day} (${date}): +${pattern.added} added, ~${pattern.modified} modified, -${pattern.removed} removed`);

    await createSnapshot(date, baselineItemCount, breakdown);

    for (let i = 0; i < pattern.added; i++) {
      const metadata = selectMetadataForDay(pattern.day);
      const blastRadius = await calculateRealBlastRadius(metadata._id);
      const analysis = await getImpactedComponents(metadata._id);
      await createChangeRecord(date, 'Added', metadata, blastRadius, analysis);
      totalChanges++;
    }

    for (let i = 0; i < pattern.modified; i++) {
      const metadata = selectMetadataForDay(pattern.day);
      const blastRadius = await calculateRealBlastRadius(metadata._id);
      const analysis = await getImpactedComponents(metadata._id);
      await createChangeRecord(date, 'Modified', metadata, blastRadius, analysis);
      totalChanges++;
    }

    for (let i = 0; i < pattern.removed; i++) {
      const metadata = selectMetadataForDay(pattern.day);
      const blastRadius = await calculateRealBlastRadius(metadata._id);
      const analysis = await getImpactedComponents(metadata._id);
      await createChangeRecord(date, 'Removed', metadata, blastRadius, analysis);
      totalChanges++;
    }

    baselineItemCount += pattern.added - pattern.removed;
  }

  console.log('\n=== Summary ===');
  console.log('Total snapshots created:', CHANGE_PATTERNS.length);
  console.log('Total change records created:', totalChanges);
  console.log('Baseline metadata count:', 234607);
  console.log('\nDemo data generation complete!');
  console.log('Refresh the Change Analysis dashboard to see the data.');
}

generateDemoData().catch(err => {
  console.error('Error generating demo data:', err);
  process.exit(1);
});
