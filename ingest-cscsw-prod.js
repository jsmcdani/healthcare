/**
 * Trigger full metadata ingestion for CSCSW PROD org
 */
import 'dotenv/config';
import { ServientOrchestrator } from './src/core/ServientOrchestrator.js';

const orgId = '00D60000000Js55EAC';

console.log('Starting full metadata ingestion for CSCSW PROD...');
console.log('OrgId:', orgId);
console.log('');

const orchestrator = new ServientOrchestrator();

try {
  await orchestrator.initialize();
  console.log('Orchestrator initialized');

  // Run intelligent ingestion
  console.log('Starting intelligent ingestion...');
  const result = await orchestrator.metadataIngestionService.startIntelligentIngestion({
    orgId,
    metadataTypes: ['all'],
    forceRefresh: false,
    includeTechnicalDebt: true
  });

  console.log('Ingestion completed');
  console.log('Job ID:', result.executionPlan?.id);
  console.log('Results:', JSON.stringify(result.results, null, 2));

} catch (error) {
  console.error('Error:', error.message);
  console.error(error.stack);
} finally {
  process.exit(0);
}
