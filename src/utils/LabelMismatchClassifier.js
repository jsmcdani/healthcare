/**
 * Label Mismatch Classifier - 3-Tier Classification System
 *
 * Classifies label/API name mismatches into:
 * 1. COSMETIC (Low Risk) - Label differs but semantics overlap
 * 2. DRIFT (Medium Risk) - Label implies shifted meaning
 * 3. BREAK (High Risk) - Label conflicts with API meaning (mapping escape risk)
 *
 * Uses deterministic scoring (no AI required for 80% value)
 */

// ============================================
// CONFIGURABLE DICTIONARIES
// ============================================

const STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'and', 'to', 'for', 'in', 'on', 'at', 'by',
  'is', 'are', 'was', 'be', 'been', 'being', 'have', 'has', 'had',
  'do', 'does', 'did', 'will', 'would', 'could', 'should', 'may', 'might',
  'this', 'that', 'these', 'those', 'it', 'its'
]);

// Token synonyms/equivalence classes (map to canonical form)
const SYNONYMS = {
  // Common abbreviations
  'rev': 'revenue',
  'amt': 'amount',
  'num': 'number',
  'qty': 'quantity',
  'prob': 'probability',
  'pct': 'percent',
  'perc': 'percent',
  'desc': 'description',
  'addr': 'address',
  'dept': 'department',
  'org': 'organization',
  'mgr': 'manager',
  'emp': 'employee',
  'cust': 'customer',
  'acct': 'account',
  'opp': 'opportunity',
  'cont': 'contact',
  'dt': 'date',
  'yr': 'year',
  'mo': 'month',
  'wk': 'week',
  'id': 'identifier',
  'no': 'number',
  'nbr': 'number',
  'tel': 'telephone',
  'ph': 'phone',
  'fax': 'facsimile',
  'ext': 'extension',
  'misc': 'miscellaneous',
  'info': 'information',
  'avg': 'average',
  'max': 'maximum',
  'min': 'minimum',
  'tot': 'total',
  'sub': 'subtotal',
  'prev': 'previous',
  'curr': 'current',
  'init': 'initial',
  'fin': 'final',
  'est': 'estimated',
  'act': 'actual',
  'proj': 'projected',
  'approx': 'approximate',
  'calc': 'calculated',
  'std': 'standard',
  'prim': 'primary',
  'sec': 'secondary',
  'alt': 'alternate',

  // TRUE SEMANTIC EQUIVALENTS (same meaning, different words)
  // Comments/Description family
  'comments': 'description',
  'comment': 'description',
  'notes': 'description',
  'note': 'description',
  'remarks': 'description',
  'remark': 'description',
  'details': 'description',
  'detail': 'description',
  'text': 'description',
  'body': 'description',
  'summary': 'description',
  'memo': 'description',

  // Query/Statement family (SOQL/SQL context)
  'query': 'statement',
  'soql': 'statement',
  'sql': 'statement',
  'select': 'statement',
  'filter': 'statement',

  // Owner/Setup family
  'setupowner': 'owner',
  'setup': 'configuration',
  'config': 'configuration',
  'settings': 'configuration',
  'preferences': 'configuration',

  // Location/Position family
  'location': 'position',
  'place': 'position',
  'site': 'position',

  // Name/Title family
  'name': 'title',
  'label': 'title',
  'caption': 'title',
  'heading': 'title',

  // ID/Key family
  'key': 'identifier',
  'code': 'identifier',
  'reference': 'identifier',
  'ref': 'identifier',

  // Active/Enabled family
  'active': 'enabled',
  'inactive': 'disabled',
  'on': 'enabled',
  'off': 'disabled',

  // Create/Add family
  'create': 'add',
  'new': 'add',
  'insert': 'add',

  // Update/Edit family
  'update': 'edit',
  'modify': 'edit',
  'change': 'edit',

  // Delete/Remove family
  'delete': 'remove',
  'clear': 'remove',
  'erase': 'remove'
};

// Semantic substitutions that indicate DRIFT even when overlap is high
// These are pairs where meaning has shifted
const SEMANTIC_SUBSTITUTIONS = [
  ['probability', 'confidence'],
  ['close', 'start'],
  ['end', 'start'],
  ['revenue', 'value'],
  ['amount', 'count'],
  ['amount', 'quantity'],
  ['date', 'time'],
  ['stage', 'phase'],
  ['status', 'state'],
  ['type', 'category'],
  ['owner', 'manager'],
  ['created', 'modified'],
  ['internal', 'external'],
  ['active', 'inactive'],
  ['open', 'closed'],
  ['pending', 'complete'],
  ['forecast', 'actual'],
  ['estimated', 'confirmed'],
  ['primary', 'secondary'],
  ['source', 'target'],
  ['from', 'to'],
  ['win', 'loss'],
  ['positive', 'negative'],
  ['debit', 'credit'],
  ['cost', 'price'],
  ['gross', 'net'],
  ['annual', 'monthly'],
  ['renewal', 'cancellation'],
  ['lead', 'opportunity'],
  ['prospect', 'customer']
];

// Domain vocabularies for detecting semantic breaks
const DOMAIN_VOCABULARIES = {
  date: new Set(['date', 'time', 'day', 'month', 'year', 'week', 'quarter', 'period', 'timestamp', 'datetime', 'created', 'modified', 'updated', 'due', 'deadline', 'schedule', 'expiration', 'start', 'end', 'close', 'open']),
  contract: new Set(['contract', 'agreement', 'term', 'renewal', 'cancellation', 'termination', 'subscription', 'license', 'warranty', 'sla']),
  financial: new Set(['amount', 'revenue', 'cost', 'price', 'value', 'budget', 'forecast', 'actual', 'profit', 'margin', 'discount', 'tax', 'total', 'subtotal', 'balance', 'payment', 'invoice', 'credit', 'debit', 'currency', 'rate']),
  sales: new Set(['stage', 'probability', 'confidence', 'pipeline', 'forecast', 'quota', 'target', 'opportunity', 'lead', 'prospect', 'win', 'loss', 'close', 'conversion']),
  contact: new Set(['name', 'first', 'last', 'middle', 'email', 'phone', 'mobile', 'fax', 'address', 'street', 'city', 'state', 'zip', 'postal', 'country', 'title', 'department', 'company']),
  status: new Set(['status', 'state', 'phase', 'stage', 'type', 'category', 'classification', 'priority', 'severity', 'level', 'tier', 'grade', 'rating', 'score']),
  quantity: new Set(['count', 'number', 'quantity', 'amount', 'total', 'sum', 'units', 'seats', 'licenses', 'users', 'items', 'records']),
  reason: new Set(['reason', 'cause', 'source', 'origin', 'explanation', 'justification', 'rationale', 'comment', 'note', 'description'])
};

// ============================================
// TOKENIZATION & NORMALIZATION
// ============================================

/**
 * Normalize and tokenize a string for comparison
 * @param {string} str - Input string (API name or label)
 * @returns {Set<string>} Set of normalized tokens
 */
function tokenize(str) {
  if (!str) return new Set();

  let normalized = str
    // Remove __c suffix
    .replace(/__c$/i, '')
    // Replace underscores with spaces
    .replace(/_/g, ' ')
    // Split camelCase: "StageName" -> "Stage Name"
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    // Lowercase
    .toLowerCase()
    // Remove punctuation except spaces
    .replace(/[^a-z0-9\s]/g, '')
    // Normalize multiple spaces
    .replace(/\s+/g, ' ')
    .trim();

  // Split into tokens
  const tokens = normalized.split(' ').filter(t => t.length > 0);

  // Remove stopwords and apply synonyms
  const result = new Set();
  for (const token of tokens) {
    if (STOPWORDS.has(token)) continue;

    // Apply synonym mapping
    const canonical = SYNONYMS[token] || token;
    result.add(canonical);
  }

  return result;
}

// ============================================
// SIMILARITY METRICS
// ============================================

/**
 * Calculate Jaccard similarity between two token sets
 * @param {Set<string>} setA
 * @param {Set<string>} setB
 * @returns {number} Similarity score 0-1
 */
function jaccardSimilarity(setA, setB) {
  if (setA.size === 0 && setB.size === 0) return 1.0;
  if (setA.size === 0 || setB.size === 0) return 0.0;

  const intersection = new Set([...setA].filter(x => setB.has(x)));
  const union = new Set([...setA, ...setB]);

  return intersection.size / union.size;
}

/**
 * Calculate overlap coefficient (intersection / min size)
 * @param {Set<string>} setA
 * @param {Set<string>} setB
 * @returns {number} Overlap coefficient 0-1
 */
function overlapCoefficient(setA, setB) {
  if (setA.size === 0 && setB.size === 0) return 1.0;
  if (setA.size === 0 || setB.size === 0) return 0.0;

  const intersection = new Set([...setA].filter(x => setB.has(x)));
  const minSize = Math.min(setA.size, setB.size);

  return intersection.size / minSize;
}

/**
 * Get intersection of two sets
 */
function getIntersection(setA, setB) {
  return new Set([...setA].filter(x => setB.has(x)));
}

// ============================================
// SEMANTIC ANALYSIS
// ============================================

/**
 * Detect semantic substitutions between token sets
 * @param {Set<string>} apiTokens
 * @param {Set<string>} labelTokens
 * @returns {Array<{from: string, to: string}>} Detected substitutions
 */
function detectSemanticSubstitutions(apiTokens, labelTokens) {
  const substitutions = [];

  for (const [term1, term2] of SEMANTIC_SUBSTITUTIONS) {
    // Check if term1 is in API and term2 is in label (or vice versa)
    if (apiTokens.has(term1) && labelTokens.has(term2)) {
      substitutions.push({ from: term1, to: term2 });
    }
    if (apiTokens.has(term2) && labelTokens.has(term1)) {
      substitutions.push({ from: term2, to: term1 });
    }
  }

  return substitutions;
}

/**
 * Detect domain conflicts (tokens belong to different semantic domains)
 * @param {Set<string>} apiTokens
 * @param {Set<string>} labelTokens
 * @returns {Array<{apiDomain: string, labelDomain: string}>} Domain conflicts
 */
function detectDomainConflicts(apiTokens, labelTokens) {
  const conflicts = [];

  // Find which domains each token set belongs to
  const findDomains = (tokens) => {
    const domains = [];
    for (const [domainName, domainTokens] of Object.entries(DOMAIN_VOCABULARIES)) {
      const overlap = [...tokens].filter(t => domainTokens.has(t));
      if (overlap.length > 0) {
        domains.push({ domain: domainName, tokens: overlap });
      }
    }
    return domains;
  };

  const apiDomains = findDomains(apiTokens);
  const labelDomains = findDomains(labelTokens);

  // Check for conflicting domains
  for (const apiDomain of apiDomains) {
    for (const labelDomain of labelDomains) {
      // Different domains with no overlap = conflict
      if (apiDomain.domain !== labelDomain.domain) {
        // Check if these domains are truly conflicting (not just different aspects)
        const conflictingPairs = [
          ['date', 'contract'],
          ['date', 'reason'],
          ['financial', 'quantity'],
          ['financial', 'status'],
          ['sales', 'reason'],
          ['contact', 'financial'],
          ['status', 'reason']
        ];

        for (const [d1, d2] of conflictingPairs) {
          if ((apiDomain.domain === d1 && labelDomain.domain === d2) ||
              (apiDomain.domain === d2 && labelDomain.domain === d1)) {
            conflicts.push({
              apiDomain: `${apiDomain.domain} (${apiDomain.tokens.join(', ')})`,
              labelDomain: `${labelDomain.domain} (${labelDomain.tokens.join(', ')})`
            });
          }
        }
      }
    }
  }

  return conflicts;
}

// ============================================
// 3-TIER CLASSIFICATION
// ============================================

/**
 * Classify label mismatch into one of three types
 *
 * @param {string} apiName - Field API name (e.g., "Stage_Probability__c")
 * @param {string} label - Field label (e.g., "Forecast Confidence")
 * @param {Object} context - Optional context (description, helpText, type, blastRadius)
 * @returns {Object} Classification result
 */
function classifyLabelMismatch(apiName, label, context = {}) {
  // Handle edge cases
  if (!apiName || !label) {
    return {
      type: 'UNKNOWN',
      score: 0,
      reasons: ['Missing API name or label']
    };
  }

  // Tokenize
  const apiTokens = tokenize(apiName);
  const labelTokens = tokenize(label);

  // Calculate similarity metrics
  const jaccard = jaccardSimilarity(apiTokens, labelTokens);
  const overlap = overlapCoefficient(apiTokens, labelTokens);
  const intersection = getIntersection(apiTokens, labelTokens);

  // Detect semantic issues
  const substitutions = detectSemanticSubstitutions(apiTokens, labelTokens);
  const domainConflicts = detectDomainConflicts(apiTokens, labelTokens);

  // Build reasons array
  const reasons = [
    `jaccard=${jaccard.toFixed(2)}`,
    `overlap=${overlap.toFixed(2)}`,
    `common_tokens=[${[...intersection].join(', ')}]`
  ];

  if (substitutions.length > 0) {
    reasons.push(`semantic_substitution: ${substitutions.map(s => `${s.from}->${s.to}`).join(', ')}`);
  }

  if (domainConflicts.length > 0) {
    reasons.push(`domain_conflict: ${domainConflicts.map(c => `${c.apiDomain} vs ${c.labelDomain}`).join('; ')}`);
  }

  // Calculate mismatch score (0-100, higher = worse)
  let score = 0;

  // ============================================
  // CLASSIFICATION LOGIC
  // ============================================

  // Type 3: SEMANTIC BREAK (High Risk)
  // - Very low overlap OR domain conflicts
  if (jaccard < 0.25 || domainConflicts.length > 0) {
    score = Math.round((1 - jaccard) * 100);

    // Boost score for domain conflicts
    if (domainConflicts.length > 0) {
      score = Math.min(100, score + 20);
      reasons.push('no_semantic_overlap');
    }

    // Boost if blast radius is high
    if (context.blastRadius === 'high' || (context.inboundReferences || 0) > 10) {
      score = Math.min(100, score + 10);
      reasons.push('high_blast_radius');
    }

    return {
      type: 'BREAK',
      severity: 'HIGH',
      riskLabel: 'Semantic Break (High Risk)',
      description: 'Label conflicts with API meaning - mapping escape risk',
      score,
      reasons,
      metrics: { jaccard, overlap, intersection: [...intersection] },
      semanticIssues: { substitutions, domainConflicts }
    };
  }

  // Type 2: SEMANTIC DRIFT (Medium Risk)
  // - Moderate overlap OR high overlap with semantic substitution
  if ((jaccard >= 0.25 && jaccard < 0.60) ||
      (substitutions.length > 0 && jaccard >= 0.25)) {
    score = Math.round((1 - jaccard) * 70 + substitutions.length * 10);

    return {
      type: 'DRIFT',
      severity: 'MEDIUM',
      riskLabel: 'Semantic Drift (Medium Risk)',
      description: 'Label suggests shifted meaning - confusion risk exists',
      score,
      reasons,
      metrics: { jaccard, overlap, intersection: [...intersection] },
      semanticIssues: { substitutions, domainConflicts }
    };
  }

  // Type 1: COSMETIC MISMATCH (Low Risk)
  // - High overlap, no semantic substitutions
  if (jaccard >= 0.60 || overlap >= 0.70) {
    score = Math.round((1 - jaccard) * 40);

    return {
      type: 'COSMETIC',
      severity: 'LOW',
      riskLabel: 'Cosmetic Mismatch (Low Risk)',
      description: 'Label differs from API name but semantics strongly overlap',
      score,
      reasons,
      metrics: { jaccard, overlap, intersection: [...intersection] },
      semanticIssues: { substitutions, domainConflicts }
    };
  }

  // Default: DRIFT (if we can't clearly classify)
  score = Math.round((1 - jaccard) * 60);
  return {
    type: 'DRIFT',
    severity: 'MEDIUM',
    riskLabel: 'Semantic Drift (Medium Risk)',
    description: 'Unable to determine clear classification - review recommended',
    score,
    reasons,
    metrics: { jaccard, overlap, intersection: [...intersection] },
    semanticIssues: { substitutions, domainConflicts }
  };
}

/**
 * Analyze multiple fields and return sorted by risk
 * @param {Array<{apiName: string, label: string, context?: Object}>} fields
 * @returns {Object} Analysis results
 */
function analyzeFieldMismatches(fields) {
  const results = fields.map(field => {
    const classification = classifyLabelMismatch(
      field.apiName,
      field.label,
      field.context || {}
    );

    return {
      apiName: field.apiName,
      label: field.label,
      objectName: field.objectName,
      fullName: field.fullName || `${field.objectName}.${field.apiName}`,
      ...classification
    };
  });

  // Sort by severity (BREAK > DRIFT > COSMETIC) then by score
  const severityOrder = { BREAK: 0, DRIFT: 1, COSMETIC: 2, UNKNOWN: 3 };
  results.sort((a, b) => {
    const severityDiff = severityOrder[a.type] - severityOrder[b.type];
    if (severityDiff !== 0) return severityDiff;
    return b.score - a.score;
  });

  // Summary statistics
  const summary = {
    total: results.length,
    byType: {
      COSMETIC: results.filter(r => r.type === 'COSMETIC').length,
      DRIFT: results.filter(r => r.type === 'DRIFT').length,
      BREAK: results.filter(r => r.type === 'BREAK').length
    },
    avgScore: results.length > 0
      ? Math.round(results.reduce((sum, r) => sum + r.score, 0) / results.length)
      : 0,
    highRisk: results.filter(r => r.type === 'BREAK').length,
    mediumRisk: results.filter(r => r.type === 'DRIFT').length,
    lowRisk: results.filter(r => r.type === 'COSMETIC').length
  };

  return {
    summary,
    results,
    topBreaks: results.filter(r => r.type === 'BREAK').slice(0, 10),
    topDrift: results.filter(r => r.type === 'DRIFT').slice(0, 10),
    cosmetic: results.filter(r => r.type === 'COSMETIC')
  };
}

// ============================================
// EXPORTS
// ============================================

export {
  // Main functions
  classifyLabelMismatch,
  analyzeFieldMismatches,

  // Utilities
  tokenize,
  jaccardSimilarity,
  overlapCoefficient,
  detectSemanticSubstitutions,
  detectDomainConflicts,

  // Configurable dictionaries (for customization)
  STOPWORDS,
  SYNONYMS,
  SEMANTIC_SUBSTITUTIONS,
  DOMAIN_VOCABULARIES
};
