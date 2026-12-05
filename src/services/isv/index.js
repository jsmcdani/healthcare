/**
 * ISV Developer Platform Services
 *
 * Exports all ISV-related services for building domain-specific apps
 * using Natural Language Specifications (NLS).
 */

export { ISVGuideService, getISVGuideService } from './ISVGuideService.js';
export { ISVArtifactGenerator, getISVArtifactGenerator } from './ISVArtifactGenerator.js';
export { ISVRegistry, getISVRegistry } from './ISVRegistry.js';
export { ISVSandbox, getISVSandbox } from './ISVSandbox.js';

/**
 * Initialize all ISV services with context
 */
export async function initializeISVServices(context) {
  const { getISVGuideService } = await import('./ISVGuideService.js');
  const { getISVArtifactGenerator } = await import('./ISVArtifactGenerator.js');
  const { getISVRegistry } = await import('./ISVRegistry.js');
  const { getISVSandbox } = await import('./ISVSandbox.js');

  const guideService = getISVGuideService();
  const artifactGenerator = getISVArtifactGenerator();
  const registry = getISVRegistry();
  const sandbox = getISVSandbox();

  // Initialize in dependency order
  // ISVArtifactGenerator uses orchestrator.processRequest() for LLM calls
  await artifactGenerator.initialize({
    orchestrator: context.orchestrator || context.arangoDB?.orchestrator
  });
  await registry.initialize(context);
  await sandbox.initialize({
    ...context,
    recipeExecutor: context.recipeExecutor
  });

  // Initialize guide service with other services
  await guideService.initialize({
    ...context,
    artifactGenerator,
    registry,
    sandbox
  });

  return {
    guideService,
    artifactGenerator,
    registry,
    sandbox
  };
}
