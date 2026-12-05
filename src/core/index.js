/**
 * Core Module Index
 *
 * Exports all core contract-first architecture components:
 * - Contracts (schemas, validation, envelopes)
 * - Artifacts (profiles, packs, proposals)
 * - Publication (gating, approval workflow)
 * - Versioning (registry, resolver)
 */

// Contracts
export * from './contracts/index.js';

// Artifacts
export * from './artifacts/index.js';

// Publication
export * from './publication/index.js';

// Versioning
export * from './versioning/index.js';

/**
 * Initialize core infrastructure
 * Call this at application startup to register default schemas
 */
export async function initializeCoreInfrastructure() {
  // Import modules to trigger schema registration
  await import('./contracts/envelopes/StepInputEnvelope.js');
  await import('./contracts/envelopes/StepOutputEnvelope.js');
  await import('./contracts/envelopes/ErrorEnvelope.js');
  await import('./contracts/envelopes/RequestEnvelope.js');
  await import('./contracts/envelopes/ResponseEnvelope.js');
  await import('./artifacts/BaseArtifact.js');
  await import('./artifacts/DeterminantProfileEnvelope.js');
  await import('./artifacts/FeaturePackEnvelope.js');
  await import('./artifacts/ProposalEnvelope.js');
  await import('./artifacts/packs/HotspotPack.js');
  await import('./artifacts/packs/DomainCoveragePack.js');
  await import('./artifacts/packs/AffinityPack.js');

  console.log('[Core] Contract infrastructure initialized');

  return {
    contracts: true,
    artifacts: true,
    publication: true,
    versioning: true
  };
}
