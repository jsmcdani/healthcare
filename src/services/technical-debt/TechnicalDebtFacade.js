// src/services/technical-debt/TechnicalDebtFacade.js
/**
 * TechnicalDebtFacade
 *
 * Public API for Technical Debt operations.
 * Callers only see these methods - all helpers are internal.
 *
 * Usage:
 *   const facade = new TechnicalDebtFacade(orchestrator);
 *   const summary = await facade.getSummary(orgId);
 */

import { Logger } from '../../utils/logger.js';
import { getCachedSummary, isCacheValid } from './queries.js';
import {
  transformFieldSprawl,
  transformComplexFormulas,
  transformHighCoupling,
  transformUnusedComponents,
  transformCodeQuality
} from './transformers.js';

export class TechnicalDebtFacade {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('TechnicalDebtFacade');
  }

  /**
   * Get technical debt summary in UI-ready format
   * @param {string} orgId - Organization ID
   * @returns {Promise<object>} UI-ready summary with all categories
   */
  async getSummary(orgId) {
    this.logger.info(`Getting technical debt summary for org: ${orgId}`);

    // Get cached data
    const cached = await getCachedSummary(this.orchestrator, orgId);
    const cats = cached.debtCategories || {};

    // Transform each category to UI format
    return {
      orgId: cached.orgId,
      analyzedAt: cached.analyzedAt,
      overallScore: cached.overallScore,
      cached: true,

      // Transformed data ready for UI consumption
      fieldSprawl: transformFieldSprawl(cats.fieldSprawl?.issues),
      complexFormulas: transformComplexFormulas(cats.complexFormulas?.issues),
      highCoupling: transformHighCoupling(cats.highCoupling?.issues),
      orphanedFields: transformUnusedComponents(cats.unusedComponents?.issues),
      brittleComponents: [],  // Not in cache - computed live if needed
      circularDependencies: [],  // Not in cache - computed live if needed

      // Code quality - pass through
      apexCodeQuality: transformCodeQuality(cats.apexCodeQuality?.issues),
      flowQuality: transformCodeQuality(cats.flowQuality?.issues),
      validationRuleQuality: transformCodeQuality(cats.validationRuleQuality?.issues),

      // Counts for summary cards
      counts: {
        fieldSprawl: cats.fieldSprawl?.issues?.length || 0,
        complexFormulas: cats.complexFormulas?.issues?.length || 0,
        highCoupling: cats.highCoupling?.issues?.length || 0,
        orphanedFields: cats.unusedComponents?.issues?.length || 0,
        brittleComponents: 0,
        apexCodeQuality: cats.apexCodeQuality?.issues?.length || 0,
        flowQuality: cats.flowQuality?.issues?.length || 0,
        validationRuleQuality: cats.validationRuleQuality?.issues?.length || 0
      }
    };
  }

  /**
   * Check if we have valid cached data
   * @param {string} orgId - Organization ID
   * @returns {Promise<boolean>} True if cache is valid
   */
  async hasCachedData(orgId) {
    return isCacheValid(this.orchestrator, orgId);
  }

  /**
   * Get just the counts for summary cards (fast)
   * @param {string} orgId - Organization ID
   * @returns {Promise<object>} Category counts
   */
  async getCounts(orgId) {
    const summary = await this.getSummary(orgId);
    return summary.counts;
  }
}
