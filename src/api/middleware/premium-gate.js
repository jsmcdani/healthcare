/**
 * Premium Feature Gate Middleware
 *
 * Restricts access to premium features based on organization tier.
 * Can be disabled in development via PREMIUM_GATING_DISABLED env var.
 *
 * Tier hierarchy (org tier overrides customer tier):
 * 1. Check org-specific tier (if set)
 * 2. Fall back to customer default tier
 * 3. Default to 'free'
 */

import { tierHasFeature, getMinTierForFeature, FEATURE_INFO, unlockModeBypassesTierCheck } from '../../config/tier-features.js';

// Store reference to orchestrator for OrgRegistry access
let _orchestrator = null;

/**
 * Initialize premium gate with orchestrator reference
 * Called from routes setup
 */
export function initPremiumGate(orchestrator) {
  _orchestrator = orchestrator;
}

/**
 * Middleware factory to require premium feature access
 *
 * @param {string} featureName - The feature key to check (e.g., 'documentation:export')
 * @param {object} options - Optional configuration
 * @param {string} options.upgradeMessage - Custom message for upgrade prompt
 * @returns {Function} Express middleware
 *
 * @example
 * router.post('/export', requirePremium('documentation:export'), handler);
 */
export function requirePremium(featureName, options = {}) {
  return async (req, res, next) => {
    // Check if premium gating is globally disabled (managed via admin agent)
    if (_orchestrator?.orgRegistry) {
      const globalEnabled = await _orchestrator.orgRegistry.isPremiumGatingEnabled();
      if (!globalEnabled) {
        return next();
      }
    }

    // Check unlock mode (demo/trial bypass) at org and customer level
    if (_orchestrator?.orgRegistry && req.orgId) {
      const unlockMode = await _orchestrator.orgRegistry.getEffectiveUnlockMode(req.orgId);
      if (unlockModeBypassesTierCheck(unlockMode)) {
        // Demo or trial mode - bypass tier checks
        return next();
      }
    }

    // Get org tier - use OrgRegistry if available for accurate tier lookup
    let orgTier = 'free';

    if (_orchestrator?.orgRegistry && req.orgId) {
      // Use OrgRegistry for tier (handles customer fallback automatically)
      orgTier = await _orchestrator.orgRegistry.getOrgTier(req.orgId);
    } else if (req.orgContext?.tier) {
      // Fallback to orgContext if available
      orgTier = req.orgContext.tier;
    } else if (req.orgContext?.licenseType) {
      orgTier = req.orgContext.licenseType;
    }

    // Check if tier has access to this feature
    if (tierHasFeature(orgTier, featureName)) {
      return next();
    }

    // Feature not available for this tier
    const featureInfo = FEATURE_INFO[featureName] || {};
    const minTier = getMinTierForFeature(featureName);

    return res.status(403).json({
      success: false,
      error: 'premium_required',
      message: options.upgradeMessage || `This feature requires a ${capitalize(minTier)} subscription.`,
      feature: featureName,
      featureName: featureInfo.name || featureName,
      featureDescription: featureInfo.description || null,
      currentTier: orgTier,
      requiredTier: minTier,
      upgradeInfo: {
        message: 'Contact sales for information on Premium packages.',
        email: 'sales@metalligence.com',
        url: '/pricing',
        tiers: {
          professional: {
            name: 'Professional',
            description: 'For teams needing documentation and basic analysis'
          },
          enterprise: {
            name: 'Enterprise',
            description: 'Full platform with AI analysis and deep insights'
          }
        }
      }
    });
  };
}

/**
 * Check if premium gating is enabled (async - checks OrgRegistry)
 */
export async function isPremiumGatingEnabled() {
  if (_orchestrator?.orgRegistry) {
    return await _orchestrator.orgRegistry.isPremiumGatingEnabled();
  }
  // Default to enabled if no registry available
  return true;
}

/**
 * Get current org tier from request
 */
export function getOrgTier(req) {
  return req.orgContext?.tier || req.orgContext?.licenseType || 'free';
}

/**
 * Helper to capitalize first letter
 */
function capitalize(str) {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export default {
  initPremiumGate,
  requirePremium,
  isPremiumGatingEnabled,
  getOrgTier
};
