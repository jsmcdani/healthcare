/**
 * Compute and cache dependency stats for PROD org
 */
import 'dotenv/config';
import { ServientOrchestrator } from './src/core/ServientOrchestrator.js';

const orgId = '00D60000000Js55EAC';

console.log('Computing dependency stats for PROD org...');
console.log('OrgId:', orgId);
console.log('');

const orchestrator = new ServientOrchestrator();

try {
  await orchestrator.initialize();
  console.log('Orchestrator initialized');

  // Get the ObjectGraphIngestionService
  const objectGraphService = orchestrator.objectGraphIngestionService;
  if (!objectGraphService) {
    throw new Error('ObjectGraphIngestionService not available');
  }

  // Run computeAndCacheDependencyCounts
  console.log('Computing and caching dependency counts...');
  const result = await objectGraphService.computeAndCacheDependencyCounts(orgId);

  console.log('');
  console.log('Results:');
  console.log(JSON.stringify(result, null, 2));

} catch (error) {
  console.error('Error:', error.message);
  console.error(error.stack);
} finally {
  process.exit(0);
}
