/**
 * Base class for collectors using Salesforce Tooling API.
 * Used for ApexClass, ApexTrigger, ValidationRule, LWC, Aura, etc.
 */
import { BaseCollector } from './BaseCollector.js';

export class ToolingAPICollector extends BaseCollector {
  /**
   * Subclasses define the SOQL query
   */
  get query() {
    throw new Error('Must define query');
  }

  /**
   * Collect via Tooling API query (uses integration/service token)
   */
  async collect(orgId, options = {}) {
    // Use integration token for service-level queries
    const result = await this.orchestrator.salesforceService.toolingQueryAsIntegration(
      this.query,
      orgId
    );

    if (!result || !result.records) {
      return [];
    }

    return result.records;
  }
}
