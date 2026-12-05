/**
 * CollectorRegistry - Dynamically loads and registers all collectors
 *
 * Passes config defaults from ingestion-config.json to each collector
 */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const ingestionConfig = require('../config/ingestion-config.json');

export class CollectorRegistry {
  constructor() {
    this.collectors = new Map();
    this.config = ingestionConfig.defaults || {};
  }

  async loadCollectors(orchestrator, logger) {
    const collectorModules = [
      // Schema collectors (run first - creates field vertices)
      import('../collectors/schema/FieldCollector.js'),
      import('../collectors/schema/FormulaFieldCollector.js'),
      // Code collectors
      import('../collectors/code/ApexClassCollector.js'),
      import('../collectors/code/ApexTriggerCollector.js'),
      import('../collectors/code/ValidationRuleCollector.js'),
      // Automation collectors
      import('../collectors/automation/FlowCollector.js'),
      // Security collectors
      import('../collectors/security/ProfileCollector.js'),
      import('../collectors/security/PermissionSetCollector.js'),
      import('../collectors/security/UserCollector.js'),
      // Schema collectors (additional)
      import('../collectors/schema/FieldSetCollector.js'),
      // Generic catch-all collector (runs last, handles all non-specialized types)
      import('../collectors/base/GenericMetadataCollector.js'),
      // UI collectors
      import('../collectors/ui/DashboardCollector.js'),
      import('../collectors/ui/ReportCollector.js'),
      import('../collectors/ui/LayoutCollector.js'),
      import('../collectors/ui/FlexiPageCollector.js'),
      import('../collectors/ui/ListViewCollector.js')
    ];

    const results = await Promise.allSettled(collectorModules);

    for (const result of results) {
      if (result.status === 'fulfilled') {
        const module = result.value;
        // Each module exports its collector class
        const CollectorClass = module.default || Object.values(module)[0];
        if (CollectorClass && typeof CollectorClass === 'function') {
          try {
            // Pass config defaults (maxRetries, retryDelayMs, batchSize) to collector
            const instance = new CollectorClass(orchestrator, logger, this.config);
            this.collectors.set(instance.name, instance);
            logger.debug(`[CollectorRegistry] Registered: ${instance.name} with config:`, this.config);
          } catch (err) {
            logger.warn(`[CollectorRegistry] Failed to instantiate collector:`, err.message);
          }
        }
      } else {
        logger.warn(`[CollectorRegistry] Failed to load module:`, result.reason?.message);
      }
    }

    logger.info(`[CollectorRegistry] Loaded ${this.collectors.size} collectors with retry config: maxRetries=${this.config.maxRetries}, retryDelayMs=${this.config.retryDelayMs}`);
  }

  get(name) {
    return this.collectors.get(name);
  }

  list() {
    return Array.from(this.collectors.keys());
  }

  getAll() {
    return Array.from(this.collectors.values());
  }
}
