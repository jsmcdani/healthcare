/**
 * Tier-to-Feature Mapping
 *
 * Defines which features are available at each subscription tier.
 * Used by premium-gate middleware to enforce feature access.
 */

// Base features available to all tiers
const BASE_FEATURES = [
  'metadata:read',
  'org:read',
  'change-tracking:view',
  'basic-analytics'
];

// Features for free tier
const FREE_FEATURES = [
  ...BASE_FEATURES
];

// Features for professional tier
const PROFESSIONAL_FEATURES = [
  ...FREE_FEATURES,
  'change-impact:basic',
  'documentation:preview',
  'documentation:export',
  'technical-debt:view',
  'technical-debt:recommendations',
  'flow-optimizer:basic'
];

// Features for enterprise tier
const ENTERPRISE_FEATURES = [
  ...PROFESSIONAL_FEATURES,
  'change-impact:deep',
  'change-impact:simulate',
  'ai-analysis',
  'ai-recommendations',
  'blast-radius:full',
  'flow-optimizer:advanced',
  'apex-analyzer',
  'execution-explorer',
  'security-audit'
];

// All features for unlimited tier
const UNLIMITED_FEATURES = ['*'];

/**
 * Tier to features mapping
 */
export const TIER_FEATURES = {
  free: FREE_FEATURES,
  trial: FREE_FEATURES,
  professional: PROFESSIONAL_FEATURES,
  enterprise: ENTERPRISE_FEATURES,
  unlimited: UNLIMITED_FEATURES
};

/**
 * Unlock modes for demo/trial bypass
 * - 'production': Normal tier enforcement
 * - 'demo': All features unlocked for customer demos
 * - 'trial': All features unlocked during trial period
 */
export const UNLOCK_MODES = {
  production: false,   // Enforce tier checks
  demo: true,          // Bypass tier checks for demos
  trial: true          // Bypass tier checks for trials
};

/**
 * Check if unlock mode bypasses tier checks
 */
export function unlockModeBypassesTierCheck(unlockMode) {
  return UNLOCK_MODES[unlockMode] === true;
}

/**
 * Feature descriptions for UI display
 */
export const FEATURE_INFO = {
  'documentation:export': {
    name: 'Document Export',
    description: 'Export org documentation to PDF or Word',
    minTier: 'professional'
  },
  'change-impact:deep': {
    name: 'Deep Impact Analysis',
    description: 'Full dependency traversal with transitive analysis',
    minTier: 'enterprise'
  },
  'change-impact:simulate': {
    name: 'Change Simulation',
    description: 'Simulate changes before deployment',
    minTier: 'enterprise'
  },
  'ai-analysis': {
    name: 'AI-Powered Analysis',
    description: 'Claude-powered insights and recommendations',
    minTier: 'enterprise'
  },
  'ai-recommendations': {
    name: 'AI Recommendations',
    description: 'Intelligent suggestions for improvements',
    minTier: 'enterprise'
  },
  'blast-radius:full': {
    name: 'Full Blast Radius',
    description: 'Complete dependency graph visualization',
    minTier: 'enterprise'
  },
  'technical-debt:recommendations': {
    name: 'Debt Recommendations',
    description: 'Prioritized technical debt remediation',
    minTier: 'professional'
  },
  'apex-analyzer': {
    name: 'Apex Analyzer',
    description: 'Deep Apex code analysis',
    minTier: 'enterprise'
  },
  'security-audit': {
    name: 'Security Audit',
    description: 'Permission and access security analysis',
    minTier: 'enterprise'
  }
};

/**
 * Check if a tier has access to a feature
 */
export function tierHasFeature(tier, feature) {
  const features = TIER_FEATURES[tier] || TIER_FEATURES.free;

  // Unlimited tier has all features
  if (features.includes('*')) {
    return true;
  }

  // Check for exact match or wildcard match
  if (features.includes(feature)) {
    return true;
  }

  // Check for parent feature (e.g., 'documentation' grants 'documentation:export')
  const parentFeature = feature.split(':')[0];
  if (features.includes(parentFeature)) {
    return true;
  }

  return false;
}

/**
 * Get minimum tier required for a feature
 */
export function getMinTierForFeature(feature) {
  return FEATURE_INFO[feature]?.minTier || 'enterprise';
}

export default {
  TIER_FEATURES,
  FEATURE_INFO,
  UNLOCK_MODES,
  tierHasFeature,
  getMinTierForFeature,
  unlockModeBypassesTierCheck
};
