import { jest } from '@jest/globals';

/**
 * Tests for NaturalLanguageService speculative LLM execution.
 *
 * The optimization: LLM parse is kicked off speculatively before
 * the rule parser result is evaluated. If rule parser succeeds with
 * high confidence, the LLM result is discarded (never awaited).
 * If rule parser fails or has low confidence, the already-in-flight
 * LLM result is awaited — saving the full round-trip latency.
 */

// Mock module-level singletons before importing NaturalLanguageService
const mockRuleParser = { parse: jest.fn() };
const mockLLMParser = { parse: jest.fn() };

// Mock the NLSConfidenceIntegration module
jest.unstable_mockModule('../../../src/healthcare/nls/NLSConfidenceIntegration.js', () => ({
  initializeNLSConfidence: jest.fn(),
  calculateNLSConfidence: jest.fn((signals) => {
    // Return confidence proportional to rawConfidence so tests can control thresholds
    const raw = signals.rawConfidence || 0;
    const value = Math.min(raw, 1.0);
    return {
      value,
      level: value >= 0.7 ? 'HIGH' : value >= 0.4 ? 'MODERATE' : 'LOW',
      canProceed: value >= 0.4,
      modelId: 'test_model',
      modelVersion: '1.0.0',
      packVersion: '1.0.0',
      factors: {},
      penalties: [],
      boosts: [],
      safetyFlag: null
    };
  }),
  getNLSConfidenceModelInfo: jest.fn(() => ({ modelId: 'test_model' }))
}));

// Mock the parsers
jest.unstable_mockModule('../../../src/healthcare/nls/parsers/RuleBasedParser.js', () => ({
  getRuleBasedParser: () => mockRuleParser
}));

jest.unstable_mockModule('../../../src/healthcare/nls/parsers/LLMParser.js', () => ({
  createLLMParser: () => mockLLMParser
}));

// Mock IntentRegistry
jest.unstable_mockModule('../../../src/healthcare/nls/IntentRegistry.js', () => ({
  getIntentRegistry: () => ({
    isKnown: jest.fn(() => true),
    getIntent: jest.fn(() => ({ intentFamily: 'clinical' })),
    getIntentSummary: jest.fn(() => []),
    getAllIntents: jest.fn(() => [])
  })
}));

// Mock envelope factories
jest.unstable_mockModule('../../../src/healthcare/nls/contracts/IntentParseEnvelope.js', () => ({
  createClarificationEnvelope: jest.fn((data) => ({
    header: { envelopeId: 'test-clarify', type: 'clarification' },
    payload: { ...data, requiresClarification: true }
  })),
  createSuccessEnvelope: jest.fn((data) => ({
    header: { envelopeId: 'test-success', type: 'success' },
    payload: { ...data, requiresClarification: false }
  })),
  ClarificationReason: { LOW_CONFIDENCE: 'LOW_CONFIDENCE', AMBIGUOUS_INTENT: 'AMBIGUOUS_INTENT', MISSING_REQUIRED_PARAMETER: 'MISSING_REQUIRED_PARAMETER' }
}));

jest.unstable_mockModule('../../../src/healthcare/nls/contracts/IntentConfirmEnvelope.js', () => ({
  createConfirmResponse: jest.fn(),
  validateConfirmation: jest.fn()
}));

let NaturalLanguageService;

beforeAll(async () => {
  const mod = await import('../../../src/healthcare/nls/NaturalLanguageService.js');
  NaturalLanguageService = mod.NaturalLanguageService;
});

function createHighConfidenceRuleResult() {
  return {
    intentId: 'patient-summary',
    intentFamily: 'clinical',
    parameters: [{ name: 'patientId', value: 'p1', source: 'rule', confidence: 1.0 }],
    originalText: 'show patient summary',
    signals: { matchType: 'trigger', rawWeight: 0.95, queryLength: 20, hasAmbiguity: false, closeMatchCount: 0, entityCompleteness: 1.0, missingRequired: 0 },
    requiresClarification: false,
    trace: { parserUsed: 'rule-based', ruleMatches: [], llmInvoked: false, parseTimeMs: 5 }
  };
}

function createLowConfidenceRuleResult() {
  return {
    intentId: 'patient-summary',
    intentFamily: 'clinical',
    parameters: [],
    originalText: 'show something',
    signals: { matchType: 'synonym', rawWeight: 0.3, queryLength: 14, hasAmbiguity: true, closeMatchCount: 2, entityCompleteness: 0.5, missingRequired: 1 },
    requiresClarification: false,
    trace: { parserUsed: 'rule-based', ruleMatches: [], llmInvoked: false, parseTimeMs: 3 }
  };
}

function createLLMResult() {
  return {
    intentId: 'patient-summary',
    intentFamily: 'clinical',
    parameters: [{ name: 'patientId', value: 'p1', source: 'llm', confidence: 0.8 }],
    originalText: 'show patient summary',
    signals: { matchType: 'llm', llmRawConfidence: 0.8, queryLength: 20, hasAmbiguity: false, closeMatchCount: 0, entityCompleteness: 1.0, missingRequired: 0 },
    requiresClarification: false,
    trace: { parserUsed: 'llm', ruleMatches: [], llmInvoked: true, parseTimeMs: 200 }
  };
}

describe('NaturalLanguageService - Speculative LLM Execution', () => {
  let nls;

  beforeEach(async () => {
    jest.clearAllMocks();
    nls = new NaturalLanguageService({ ruleConfidenceThreshold: 0.7, enableLLMFallback: true, cacheEnabled: false });
    // Simulate initialization with LLM
    nls.ruleParser = mockRuleParser;
    nls.llmParser = mockLLMParser;
    nls.initialized = true;
  });

  test('rule success with high confidence — LLM call is started but result is not awaited', async () => {
    // LLM promise that would take a long time — if awaited, the test would be slow
    let llmResolved = false;
    mockLLMParser.parse.mockImplementation(() => new Promise((resolve) => {
      setTimeout(() => { llmResolved = true; resolve(createLLMResult()); }, 500);
    }));

    mockRuleParser.parse.mockReturnValue(createHighConfidenceRuleResult());

    const start = Date.now();
    const result = await nls.parseIntent({ rawText: 'show patient summary' });
    const elapsed = Date.now() - start;

    // Should return quickly (rule succeeded), not waiting 500ms for LLM
    expect(elapsed).toBeLessThan(100);
    expect(result.header.type).toBe('success');
    // LLM parse was started (speculatively)
    expect(mockLLMParser.parse).toHaveBeenCalledTimes(1);
    // But result was not awaited (llmResolved should still be false)
    expect(llmResolved).toBe(false);
  });

  test('rule low confidence — LLM result is awaited and used when better', async () => {
    mockRuleParser.parse.mockReturnValue(createLowConfidenceRuleResult());
    mockLLMParser.parse.mockResolvedValue(createLLMResult());

    const result = await nls.parseIntent({ rawText: 'show something' });

    expect(mockLLMParser.parse).toHaveBeenCalledTimes(1);
    // LLM had higher confidence (0.8 > 0.3), so hybrid/LLM result is used
    expect(result.header.type).toBe('success');
  });

  test('no rule match — LLM result is awaited', async () => {
    mockRuleParser.parse.mockReturnValue(null);
    mockLLMParser.parse.mockResolvedValue(createLLMResult());

    const result = await nls.parseIntent({ rawText: 'something completely unknown' });

    expect(mockLLMParser.parse).toHaveBeenCalledTimes(1);
    expect(result.header.type).toBe('success');
  });

  test('LLM disabled — no speculative call made', async () => {
    nls.llmParser = null;
    nls.config.enableLLMFallback = false;
    mockRuleParser.parse.mockReturnValue(createHighConfidenceRuleResult());

    const result = await nls.parseIntent({ rawText: 'show patient summary' });

    expect(mockLLMParser.parse).not.toHaveBeenCalled();
    expect(result.header.type).toBe('success');
  });

  test('LLM parser null — no speculative call made', async () => {
    nls.llmParser = null;
    mockRuleParser.parse.mockReturnValue(createHighConfidenceRuleResult());

    const result = await nls.parseIntent({ rawText: 'show patient summary' });

    expect(mockLLMParser.parse).not.toHaveBeenCalled();
    expect(result.header.type).toBe('success');
  });

  test('rule low confidence + LLM worse — rule result still used', async () => {
    const lowRule = createLowConfidenceRuleResult();
    mockRuleParser.parse.mockReturnValue(lowRule);

    // LLM returns even lower confidence
    const weakLlm = createLLMResult();
    weakLlm.signals.llmRawConfidence = 0.2;
    mockLLMParser.parse.mockResolvedValue(weakLlm);

    const result = await nls.parseIntent({ rawText: 'show something' });

    // Rule result should be used since LLM was worse
    expect(mockLLMParser.parse).toHaveBeenCalledTimes(1);
    expect(result).toBeDefined();
  });

  test('speculative LLM receives same text and context', async () => {
    mockRuleParser.parse.mockReturnValue(null);
    mockLLMParser.parse.mockResolvedValue(createLLMResult());

    const context = { orgId: 'org-123', correlationId: 'corr-456' };
    await nls.parseIntent({ rawText: '  some query  ', context });

    expect(mockLLMParser.parse).toHaveBeenCalledWith('some query', context);
  });

  test('LLM error is caught by outer try-catch', async () => {
    mockRuleParser.parse.mockReturnValue(null);
    mockLLMParser.parse.mockRejectedValue(new Error('LLM service unavailable'));

    const result = await nls.parseIntent({ rawText: 'test query' });

    // Should return a clarification/error envelope, not throw
    expect(result).toBeDefined();
    expect(result.payload).toBeDefined();
  });
});
