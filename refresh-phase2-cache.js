/**
 * Refresh Phase 2 Cache Only
 *
 * This script re-runs Phase 2 analysis (clustering, affinity, security audit)
 * WITHOUT re-ingesting permission data from Salesforce.
 *
 * Use this when:
 * - Graph DB already has permission data
 * - New algorithms have been added to Phase 2 services
 * - Cache has stale results from stub methods
 */

import { ServientOrchestrator } from './src/core/ServientOrchestrator.js';

const orgId = '00DU7000006cZZBMA2';

async function refreshPhase2Cache() {
  const orchestrator = new ServientOrchestrator({
    enableLLM: false, // Don't need LLM for Phase 2
    enableRedis: true,
    enableArango: true
  });

  try {
    console.log('🔄 Initializing orchestrator...');
    await orchestrator.initialize();

    const permissionIngestionService = orchestrator.permissionIngestionService;
    if (!permissionIngestionService) {
      throw new Error('PermissionIngestionService not available');
    }

    console.log('\n📊 Re-running Phase 2 analysis with NEW algorithms...');
    console.log('   - analyzeUserClustering() - Hierarchical clustering on user capabilities');
    console.log('   - analyzeAffinityGroups() - Permission co-occurrence analysis');
    console.log('   - runSecurityAudit() - Anti-pattern detection\n');

    // Get collection names (same as used during ingestion)
    const collections = permissionIngestionService.getCollectionNames(orgId);

    // Run Phase 2 analysis only
    const result = await permissionIngestionService.runPhase2Analysis(orgId, collections);

    console.log('\n✅ Phase 2 cache refreshed!');
    console.log(`   Total security findings: ${result.totalFindings || 0}`);
    console.log(`   User clusters identified: ${result.clusterCount || 0}`);
    console.log(`   Affinity groups found: ${result.affinityGroupCount || 0}`);

    console.log('\n📦 Cache updated in Redis:');
    console.log('   Key: audit:' + orgId + ':context');
    console.log('   TTL: 24 hours');

    console.log('\n🎯 Next step: Refresh Permission Sets UI to see REAL data');
    console.log('   http://localhost:3001/permission-analysis-ui.html');

    process.exit(0);

  } catch (error) {
    console.error('❌ Error refreshing Phase 2 cache:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

refreshPhase2Cache();
