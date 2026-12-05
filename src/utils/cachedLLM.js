/**
 * Centralized LLM call utility with Redis caching
 *
 * All services should use this instead of direct orchestrator.processRequest({ action: 'llm/invoke' })
 * to ensure LLM responses are cached and reused.
 *
 * Cache key is generated from: orgId + hash(systemPrompt + userPrompt + temperature + maxTokens)
 * Default TTL: 24 hours (86400 seconds)
 */

import crypto from 'crypto';
import { Logger } from './logger.js';

const logger = new Logger('CachedLLM');
const DEFAULT_TTL = 86400; // 24 hours

/**
 * Make a cached LLM call
 *
 * @param {Object} orchestrator - ServientOrchestrator instance
 * @param {Object} cache - Cache manager instance (optional - if null, no caching)
 * @param {string} orgId - Organization ID for cache key scoping
 * @param {string} systemPrompt - System prompt for LLM
 * @param {string} userPrompt - User prompt for LLM
 * @param {Object} options - Additional options
 * @param {number} options.temperature - LLM temperature (default: 0.3)
 * @param {number} options.maxTokens - Max tokens (default: 2000)
 * @param {Object} options.outputSchema - Claude structured output schema (optional)
 * @param {number} options.cacheTTL - Cache TTL in seconds (default: 86400)
 * @param {boolean} options.skipCache - Skip cache check/set (default: false)
 * @param {string} options.cachePrefix - Optional prefix for scoped caching (e.g., recipe ID)
 * @returns {Promise<Object>} Parsed LLM response
 */
export async function cachedLLMCall(orchestrator, cache, orgId, systemPrompt, userPrompt, options = {}) {
  const {
    temperature = 0.3,
    maxTokens = 2000,
    outputSchema = null,
    cacheTTL = DEFAULT_TTL,
    skipCache = false,
    cachePrefix = null
  } = options;

  if (!orchestrator) {
    throw new Error('Orchestrator is required for cachedLLMCall');
  }

  // Generate cache key from orgId + hash of prompts
  // If cachePrefix provided, use scoped caching (e.g., recipe-scoped)
  const promptHash = crypto.createHash('sha256')
    .update(systemPrompt || '')
    .update(userPrompt || '')
    .update(String(temperature))
    .update(String(maxTokens))
    .digest('hex')
    .substring(0, 16);

  // Recipe-scoped: llm:recipe:{prefix}:{orgId}:{hash}
  // Global:        llm:response:{orgId}:{hash}
  const cacheKey = cachePrefix
    ? `llm:recipe:${cachePrefix}:${orgId}:${promptHash}`
    : `llm:response:${orgId}:${promptHash}`;

  // Check cache first (unless skipCache is true)
  if (cache && !skipCache) {
    try {
      const cached = cache.getJSON ? await cache.getJSON(cacheKey) : await cache.get(cacheKey);
      if (cached !== null && cached !== undefined) {
        logger.info(`Cache HIT: ${cacheKey}`);
        return typeof cached === 'string' ? JSON.parse(cached) : cached;
      }
      logger.info(`Cache MISS: ${cacheKey}`);
    } catch (cacheErr) {
      logger.warn(`Cache check failed: ${cacheErr.message}`);
    }
  }

  // Build request body
  const body = {
    systemPrompt,
    userPrompt,
    temperature,
    maxTokens,
    useOptimization: false // Disable prompt optimizer to prevent JSON corruption
  };

  if (outputSchema) {
    body.outputSchema = outputSchema;
  }

  // Call LLM via orchestrator
  const result = await orchestrator.processRequest({
    action: 'llm/invoke',
    orgId,
    userId: 'analytics',
    body
  });

  // Extract and parse response
  let responseText = result?.result?.response || result?.response || result?.result || result;
  let parsedResult;

  // Already parsed object
  if (typeof responseText === 'object') {
    parsedResult = responseText;
  } else if (typeof responseText === 'string') {
    // Clean markdown fences
    let cleanedResponse = responseText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    // Try direct parse
    try {
      parsedResult = JSON.parse(cleanedResponse);
    } catch (e1) {
      // Try extracting JSON object
      const jsonMatch = cleanedResponse.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          parsedResult = JSON.parse(jsonMatch[0]);
        } catch (e2) {
          logger.warn(`JSON parse failed: ${e2.message}`);
          parsedResult = responseText; // Return raw string
        }
      } else {
        parsedResult = responseText;
      }
    }
  } else {
    parsedResult = result;
  }

  // Cache the result (unless skipCache or parse failed)
  if (cache && !skipCache && parsedResult !== null && parsedResult !== undefined) {
    try {
      if (cache.setJSON) {
        await cache.setJSON(cacheKey, parsedResult, cacheTTL);
      } else if (cache.set) {
        await cache.set(cacheKey, JSON.stringify(parsedResult), cacheTTL);
      }
      logger.info(`Cache SET: ${cacheKey} (TTL: ${cacheTTL}s)`);
    } catch (cacheErr) {
      logger.warn(`Cache set failed: ${cacheErr.message}`);
    }
  }

  return parsedResult;
}

/**
 * Invalidate cached LLM responses for an org
 *
 * @param {Object} cache - Cache manager instance
 * @param {string} orgId - Organization ID
 * @param {string} pattern - Optional pattern to match (default: all LLM responses for org)
 */
export async function invalidateLLMCache(cache, orgId, pattern = '*') {
  if (!cache) return;

  const keyPattern = `llm:response:${orgId}:${pattern}`;
  try {
    if (cache.deletePattern) {
      await cache.deletePattern(keyPattern);
      logger.info(`Invalidated LLM cache: ${keyPattern}`);
    } else if (cache.del) {
      // Fallback - delete specific key
      await cache.del(keyPattern.replace('*', ''));
      logger.info(`Deleted LLM cache key: ${keyPattern}`);
    }
  } catch (err) {
    logger.warn(`Cache invalidation failed: ${err.message}`);
  }
}

export default { cachedLLMCall, invalidateLLMCache };
