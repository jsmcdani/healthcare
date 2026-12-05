// src/services/technical-debt/transformers.js
/**
 * Private transformers for Technical Debt data
 * These convert between cached data format and UI-expected format
 */

/**
 * Transform cached fieldSprawl items to UI format
 */
export function transformFieldSprawl(items) {
  if (!items || !Array.isArray(items)) return [];

  return items.map(item => {
    const m = item.metrics || {};
    const customCount = m.customFieldCount || 0;
    return {
      object: item.component,
      customFieldCount: customCount,
      formulaFieldCount: m.formulaFieldCount || 0,
      regularFieldCount: m.regularFieldCount || 0,
      riskScore: customCount > 200 ? 90 : customCount > 100 ? 70 : 50
    };
  });
}

/**
 * Transform cached complexFormulas items to UI format
 */
export function transformComplexFormulas(items) {
  if (!items || !Array.isArray(items)) return [];

  return items.map(item => {
    const m = item.metrics || {};
    const depth = m.dependencyDepth || 0;
    return {
      field: item.component,
      dependencyDepth: depth,
      totalDependencies: m.totalDependencies || 0,
      riskScore: depth > 7 ? 90 : depth > 4 ? 70 : 50
    };
  });
}

/**
 * Transform cached highCoupling items to UI format
 */
export function transformHighCoupling(items) {
  if (!items || !Array.isArray(items)) return [];

  return items.map(item => {
    const m = item.metrics || {};
    const inbound = m.inboundDependencies || m.inboundCount || 0;
    return {
      component: item.component,
      inboundCount: inbound,
      riskScore: inbound > 100 ? 90 : inbound > 50 ? 70 : 50
    };
  });
}

/**
 * Transform cached unusedComponents items to UI format (orphaned fields)
 */
export function transformUnusedComponents(items) {
  if (!items || !Array.isArray(items)) return [];

  return items.map(item => ({
    component: item.component,
    parentObject: item.component?.split('.')[0] || 'Unknown',
    riskLevel: item.severity || 'low'
  }));
}

/**
 * Pass through code quality items (already in correct format)
 */
export function transformCodeQuality(items) {
  if (!items || !Array.isArray(items)) return [];
  return items;
}
