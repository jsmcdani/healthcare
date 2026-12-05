#!/usr/bin/env node
/**
 * Populate Cross-Org Cache Layers for a Customer
 *
 * Usage:
 *   node scripts/populate-cross-org-cache.js <customerId> [--add-org <orgId>] [--refresh]
 *
 * Examples:
 *   node scripts/populate-cross-org-cache.js cscsw
 *   node scripts/populate-cross-org-cache.js cscsw --add-org 00D60000000Js55EAC
 *   node scripts/populate-cross-org-cache.js cscsw --refresh
 */

import 'dotenv/config';
import config from '../config/index.js';
import { ServientOrchestrator } from '../src/core/ServientOrchestrator.js';
import { CrossOrgIndexCache } from '../src/services/CrossOrgIndexCache.js';
import { IntentModeCache } from '../src/services/IntentModeCache.js';

const args = process.argv.slice(2);

if (args.length === 0 || args.includes('--help')) {
  console.log(`
Populate Cross-Org Cache Layers

Usage:
  node scripts/populate-cross-org-cache.js <customerId> [options]

Options:
  --add-org <orgId>   Add a new org to the customer and refresh caches
  --set-mode-all      Set intent mode for ALL existing customer orgs
  --refresh           Force refresh all caches (invalidate first)
  --mode <mode>       Set intent mode (default, homogeneous, heterogeneous, acquisition)
  --help              Show this help message

Examples:
  node scripts/populate-cross-org-cache.js cscsw
  node scripts/populate-cross-org-cache.js cscsw --add-org 00D60000000Js55EAC --mode homogeneous
  node scripts/populate-cross-org-cache.js cscsw --set-mode-all --mode homogeneous
  node scripts/populate-cross-org-cache.js cscsw --refresh
`);
  process.exit(0);
}

const customerId = args[0];
const addOrgIndex = args.indexOf('--add-org');
const newOrgId = addOrgIndex !== -1 ? args[addOrgIndex + 1] : null;
const refresh = args.includes('--refresh');
const modeIndex = args.indexOf('--mode');
const intentMode = modeIndex !== -1 ? args[modeIndex + 1] : 'homogeneous';

console.log('='.repeat(60));
console.log('Cross-Org Cache Population');
console.log('='.repeat(60));
console.log(`Customer ID: ${customerId}`);
console.log(`New Org ID: ${newOrgId || '(none)'}`);
console.log(`Intent Mode: ${intentMode}`);
console.log(`Refresh: ${refresh}`);
console.log('='.repeat(60));
console.log('');

async function main() {
  const orchestrator = new ServientOrchestrator(config);

  try {
    console.log('Initializing orchestrator...');
    await orchestrator.initialize();
    console.log('Orchestrator initialized\n');

    // Initialize cache services
    const crossOrgCache = new CrossOrgIndexCache(orchestrator);
    const intentModeCache = new IntentModeCache(orchestrator);

    await crossOrgCache.initialize();
    await intentModeCache.initialize();

    console.log('Cache services initialized\n');

    // If adding a new org
    if (newOrgId) {
      console.log(`Adding org ${newOrgId} to customer ${customerId}...`);

      // 1. Add org to customer's org set
      await crossOrgCache.addOrgToCustomer(customerId, newOrgId);
      console.log(`  Added to xorg:${customerId}:orgs`);

      // 2. Set intent mode in BOTH OrgRegistry (authoritative) and IntentModeCache (Layer 2)
      // OrgRegistry is where IntentModeRouter reads the mode from
      if (orchestrator.orgRegistry) {
        await orchestrator.orgRegistry.setOrgIntentMode(newOrgId, intentMode, {
          customerId,
          partitionKey: 'region'
        });
        console.log(`  Set intent mode in OrgRegistry: ${intentMode}`);
      }
      await intentModeCache.setOrgMode(customerId, newOrgId, intentMode);
      console.log(`  Set intent mode in IntentModeCache: ${intentMode}`);

      console.log('');
    }

    // Set intent mode for all existing customer orgs if requested
    const setModeAll = args.includes('--set-mode-all');
    if (setModeAll && orchestrator.orgRegistry) {
      console.log(`Setting intent mode '${intentMode}' for all customer orgs...`);
      const existingOrgs = await crossOrgCache.getCustomerOrgs(customerId);
      for (const orgId of existingOrgs) {
        await orchestrator.orgRegistry.setOrgIntentMode(orgId, intentMode, {
          customerId,
          partitionKey: 'region'
        });
        await intentModeCache.setOrgMode(customerId, orgId, intentMode);
        console.log(`  Set ${orgId}: ${intentMode}`);
      }
      console.log('');
    }

    // Refresh or populate caches
    if (refresh) {
      console.log('Refreshing all caches (forced)...\n');
    }

    // Layer 1: Cross-Org Index Cache
    console.log('Layer 1: Cross-Org Index Cache');
    console.log('-'.repeat(40));

    console.log('  Populating object index...');
    const objectIndex = refresh
      ? await crossOrgCache.populateObjectIndex(customerId)
      : await crossOrgCache.getObjectIndex(customerId);

    if (objectIndex) {
      console.log(`    Total objects: ${Object.keys(objectIndex.objects).length}`);
      console.log(`    Common objects: ${objectIndex.commonObjects.length}`);
      for (const [orgId, unique] of Object.entries(objectIndex.uniqueToOrg || {})) {
        console.log(`    Unique to ${orgId}: ${unique.length}`);
      }
    }

    console.log('  Populating automation index...');
    const automationIndex = refresh
      ? await crossOrgCache.populateAutomationIndex(customerId)
      : await crossOrgCache.getAutomationIndex(customerId);

    if (automationIndex) {
      console.log(`    Objects with automations: ${Object.keys(automationIndex.byObject).length}`);
      for (const [orgId, total] of Object.entries(automationIndex.totalByOrg || {})) {
        console.log(`    Total automations in ${orgId}: ${total}`);
      }
    }

    console.log('  Populating dependency graph...');
    const depsGraph = refresh
      ? await crossOrgCache.populateDependencyGraph(customerId)
      : await crossOrgCache.getDependencyGraph(customerId);

    if (depsGraph) {
      console.log(`    Nodes: ${depsGraph.nodes.length}`);
      console.log(`    Cross-org edges: ${depsGraph.crossOrgEdges.length}`);
    }

    console.log('  Detecting patterns...');
    const patterns = refresh
      ? await crossOrgCache.populatePatterns(customerId)
      : await crossOrgCache.getPatterns(customerId);

    if (patterns) {
      console.log(`    Patterns detected: ${patterns.homogeneousPatterns?.length || 0}`);
      console.log(`    Merge opportunities: ${patterns.mergeOpportunities?.length || 0}`);
    }

    // Populate field comparisons for common objects
    if (objectIndex?.commonObjects) {
      console.log('  Populating field comparisons...');
      const objectsToCompare = objectIndex.commonObjects.slice(0, 10);
      for (const objName of objectsToCompare) {
        await crossOrgCache.populateFieldComparison(customerId, objName);
      }
      console.log(`    Compared ${objectsToCompare.length} objects`);
    }

    console.log('');

    // Layer 2: Intent Mode Cache
    console.log('Layer 2: Intent Mode Cache');
    console.log('-'.repeat(40));

    console.log('  Loading mode configuration...');
    const modeConfig = await intentModeCache.getModeConfig(customerId);

    if (modeConfig) {
      console.log(`    Default mode: ${modeConfig.defaultMode}`);
      console.log(`    Org modes: ${JSON.stringify(modeConfig.orgModes)}`);
    }

    // Get unique modes used
    const usedModes = new Set(Object.values(modeConfig?.orgModes || {}));
    if (usedModes.size === 0) usedModes.add('default');

    for (const mode of usedModes) {
      console.log(`  Populating KPIs for mode: ${mode}...`);
      const kpis = await intentModeCache.populateModeKpis(customerId, mode);
      console.log(`    Orgs: ${kpis?.orgs?.length || 0}`);
    }

    // Mode-specific cache populations
    if (usedModes.has('homogeneous') || usedModes.size === 0) {
      console.log('  Populating homogeneous insights...');
      const insights = await intentModeCache.populateHomogeneousInsights(customerId);
      if (insights) {
        console.log(`    Total objects: ${insights.aggregatedMetrics.totalObjects}`);
        console.log(`    Schema score: ${(insights.aggregatedMetrics.sharedSchemaScore * 100).toFixed(1)}%`);
        console.log(`    Recommendations: ${insights.recommendations.length}`);
      }
    }

    if (usedModes.has('heterogeneous')) {
      console.log('  Populating heterogeneous domains...');
      const domains = await intentModeCache.populateHeterogeneousDomains(customerId);
      if (domains) {
        console.log(`    Domains: ${Object.keys(domains.domains).join(', ')}`);
        console.log(`    Domain boundaries: ${Object.keys(domains.domainBoundaries).length}`);
      }
    }

    if (usedModes.has('acquisition')) {
      console.log('  Checking acquisition mappings...');
      const acquisitionOrgs = Object.entries(modeConfig?.orgModes || {})
        .filter(([_, m]) => m === 'acquisition')
        .map(([orgId]) => orgId);

      for (const orgId of acquisitionOrgs) {
        const mappings = await intentModeCache.getAcquisitionMappings(customerId, orgId);
        if (mappings) {
          console.log(`    ${orgId}: ${Object.keys(mappings.objectMappings).length} object mappings`);
        } else {
          console.log(`    ${orgId}: No mappings configured yet`);
        }
      }
    }

    console.log('');
    console.log('='.repeat(60));
    console.log('Cache population complete!');
    console.log('='.repeat(60));

    // Summary
    const orgs = await crossOrgCache.getCustomerOrgs(customerId);
    console.log(`
Summary:
  Customer: ${customerId}
  Orgs: ${orgs.join(', ')}
  Cross-org objects: ${Object.keys(objectIndex?.objects || {}).length}
  Common objects: ${objectIndex?.commonObjects?.length || 0}
  Patterns detected: ${patterns?.homogeneousPatterns?.length || 0}
  Intent modes: ${[...usedModes].join(', ')}
`);

  } catch (error) {
    console.error('Error:', error.message);
    console.error(error.stack);
    process.exit(1);
  } finally {
    process.exit(0);
  }
}

main();
