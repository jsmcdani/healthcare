// src/services/PromptCompressionService.js
import { Logger } from '../utils/logger.js';
import { PromptCompressionEngine } from './PromptCompressionEngine.js';

export class PromptCompressionService {
  constructor(orchestrator, config = {}) {
    this.orchestrator = orchestrator;
    this.compressionEngine = new PromptCompressionEngine(config.engineConfig || {});
    this.config = {
      // Token limits per model
      tokenLimits: {
        'claude-3-5-sonnet-20241022': 200000,  // 200k context window
        'claude-3-opus-20240229': 200000,
        'claude-3-sonnet-20240229': 200000,
        'claude-3-haiku-20240307': 200000,
        'test-small-model': 1000,  // Test model with small context
        'gpt-4': 8192,
        'gpt-4-32k': 32768,
        'gpt-3.5-turbo': 4096,
        'gpt-3.5-turbo-16k': 16384,
        default: 4096
      },
      // Safety margin - leave room for response
      safetyMargin: 0.75, // Use only 75% of context window for prompt
      // Compression thresholds
      compressionThresholds: {
        light: 0.6,   // Light compression above 60% of limit
        moderate: 0.8, // Moderate compression above 80% 
        heavy: 0.95    // Heavy compression above 95%
      },
      ...config
    };
    
    this.logger = new Logger('PromptCompressionService');
    
    // Token estimation constants (based on Claude/GPT tokenization)
    this.avgCharsPerToken = 4;  // Conservative estimate
    this.specialTokenOverhead = 10; // System tokens, role markers, etc.
    
    // Compression statistics
    this.stats = {
      totalPrompts: 0,
      compressedPrompts: 0,
      totalTokensSaved: 0,
      compressionRatio: 0
    };
  }

  /**
   * Initialize the service
   */
  async initialize() {
    this.logger.info('Initializing Prompt Compression Service', {
      models: Object.keys(this.config.tokenLimits).length,
      safetyMargin: `${this.config.safetyMargin * 100}%`
    });
  }

  /**
   * Estimate token count for a given text
   * Uses multiple strategies for accuracy
   */
  estimateTokens(text, options = {}) {
    if (!text) return 0;
    
    const { 
      model = 'default',
      includeOverhead = true 
    } = options;

    // Strategy 1: Character-based estimation (fast)
    const charCount = text.length;
    let tokenEstimate = Math.ceil(charCount / this.avgCharsPerToken);
    
    // Strategy 2: Word-based adjustment (more accurate)
    const wordCount = text.split(/\s+/).length;
    const avgTokensPerWord = 1.3; // Most words = 1-2 tokens
    const wordBasedEstimate = Math.ceil(wordCount * avgTokensPerWord);
    
    // Use the higher estimate to be conservative
    tokenEstimate = Math.max(tokenEstimate, wordBasedEstimate);
    
    // Strategy 3: Special character adjustment
    // Code, JSON, XML have more tokens due to special chars
    const specialCharCount = (text.match(/[{}\[\]()<>="':;,.\-_\/\\]/g) || []).length;
    const specialCharPenalty = Math.ceil(specialCharCount * 0.1);
    tokenEstimate += specialCharPenalty;
    
    // Strategy 4: Newline and formatting adjustment  
    const newlineCount = (text.match(/\n/g) || []).length;
    tokenEstimate += Math.ceil(newlineCount * 0.5);
    
    // Add system overhead if requested
    if (includeOverhead) {
      tokenEstimate += this.specialTokenOverhead;
    }
    
    // Log detailed estimation for large prompts
    if (tokenEstimate > 1000) {
      this.logger.debug('Token estimation for large prompt', {
        model,
        charCount,
        wordCount,
        specialCharCount,
        newlineCount,
        finalEstimate: tokenEstimate
      });
    }
    
    return tokenEstimate;
  }

  /**
   * Estimate tokens for structured data (JSON, XML)
   */
  estimateStructuredTokens(data, format = 'json') {
    let text;
    
    try {
      switch (format.toLowerCase()) {
        case 'json':
          text = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
          break;
        case 'xml':
          text = typeof data === 'string' ? data : this.objectToXml(data);
          break;
        default:
          text = String(data);
      }
    } catch (error) {
      this.logger.error('Failed to serialize structured data for token estimation', { error: error.message });
      text = String(data);
    }
    
    // Structured data typically has higher token density
    const baseEstimate = this.estimateTokens(text);
    const structuredPenalty = Math.ceil(baseEstimate * 0.1); // 10% penalty for structure
    
    return baseEstimate + structuredPenalty;
  }

  /**
   * Check if prompt needs compression
   */
  needsCompression(prompt, model = 'default', options = {}) {
    const {
      includeResponse = true,
      responseBuffer = 2000 // Reserve tokens for response
    } = options;
    
    const tokenEstimate = this.estimateTokens(prompt, { model });
    const modelLimit = this.getModelTokenLimit(model);
    const effectiveLimit = Math.floor(modelLimit * this.config.safetyMargin);
    
    // Account for response space if needed
    // Ensure availableTokens is never negative
    const availableTokens = includeResponse ? 
      Math.max(100, effectiveLimit - responseBuffer) : 
      effectiveLimit;
    
    const usage = tokenEstimate / availableTokens;
    
    // Determine compression level needed
    let compressionLevel = null;
    if (usage > this.config.compressionThresholds.heavy) {
      compressionLevel = 'heavy';
    } else if (usage > this.config.compressionThresholds.moderate) {
      compressionLevel = 'moderate';
    } else if (usage > this.config.compressionThresholds.light) {
      compressionLevel = 'light';
    }
    
    return {
      needsCompression: usage > this.config.compressionThresholds.light,
      compressionLevel,
      tokenEstimate,
      modelLimit,
      effectiveLimit,
      availableTokens,
      usage: Math.round(usage * 100),
      tokensOver: Math.max(0, tokenEstimate - availableTokens)
    };
  }

  /**
   * Get token limit for a specific model
   */
  getModelTokenLimit(model) {
    // Normalize model name
    const normalizedModel = model?.toLowerCase() || 'default';
    
    // Find exact match first
    for (const [key, limit] of Object.entries(this.config.tokenLimits)) {
      if (normalizedModel.includes(key.toLowerCase())) {
        return limit;
      }
    }
    
    // Return default if no match
    return this.config.tokenLimits.default;
  }

  /**
   * Analyze prompt composition to identify compressible sections
   */
  analyzePromptComposition(prompt) {
    const analysis = {
      totalTokens: this.estimateTokens(prompt),
      sections: {},
      compressibleTokens: 0,
      recommendations: []
    };
    
    // Identify different sections
    const sections = {
      examples: {
        pattern: /#{1,3}\s*Examples?[\s\S]*?(?=#{1,3}|$)/gi,
        priority: 'low',
        compressible: true
      },
      context: {
        pattern: /#{1,3}\s*Context[\s\S]*?(?=#{1,3}|$)/gi,
        priority: 'medium',
        compressible: true
      },
      instructions: {
        pattern: /#{1,3}\s*Instructions?[\s\S]*?(?=#{1,3}|$)/gi,
        priority: 'high',
        compressible: false
      },
      data: {
        pattern: /```[\s\S]*?```/g,
        priority: 'high',
        compressible: true
      },
      whitespace: {
        pattern: /\n{3,}/g,
        priority: 'low',
        compressible: true
      },
      comments: {
        pattern: /<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|\/\/.*$/gm,
        priority: 'low',
        compressible: true
      }
    };
    
    // Analyze each section
    for (const [name, config] of Object.entries(sections)) {
      const matches = prompt.match(config.pattern) || [];
      const sectionText = matches.join('');
      const tokenCount = this.estimateTokens(sectionText);
      
      analysis.sections[name] = {
        found: matches.length > 0,
        instances: matches.length,
        tokens: tokenCount,
        percentage: Math.round((tokenCount / analysis.totalTokens) * 100),
        compressible: config.compressible,
        priority: config.priority
      };
      
      if (config.compressible) {
        analysis.compressibleTokens += tokenCount;
      }
    }
    
    // Generate recommendations
    if (analysis.sections.examples.tokens > 500) {
      analysis.recommendations.push({
        action: 'reduce_examples',
        impact: 'high',
        tokens: Math.floor(analysis.sections.examples.tokens * 0.7)
      });
    }
    
    if (analysis.sections.whitespace.found) {
      analysis.recommendations.push({
        action: 'compress_whitespace',
        impact: 'low',
        tokens: analysis.sections.whitespace.tokens
      });
    }
    
    if (analysis.sections.comments.found) {
      analysis.recommendations.push({
        action: 'remove_comments',
        impact: 'low',
        tokens: analysis.sections.comments.tokens
      });
    }
    
    if (analysis.sections.data.tokens > 1000) {
      analysis.recommendations.push({
        action: 'summarize_data',
        impact: 'high',
        tokens: Math.floor(analysis.sections.data.tokens * 0.5)
      });
    }
    
    return analysis;
  }

  /**
   * Calculate compression statistics
   */
  updateStats(originalTokens, compressedTokens) {
    this.stats.totalPrompts++;
    if (compressedTokens < originalTokens) {
      this.stats.compressedPrompts++;
      this.stats.totalTokensSaved += (originalTokens - compressedTokens);
    }
    
    // Update compression ratio
    if (this.stats.totalPrompts > 0) {
      this.stats.compressionRatio = 
        this.stats.compressedPrompts / this.stats.totalPrompts;
    }
  }

  /**
   * Get compression statistics
   */
  getStats() {
    return {
      ...this.stats,
      avgTokensSaved: this.stats.compressedPrompts > 0 ? 
        Math.round(this.stats.totalTokensSaved / this.stats.compressedPrompts) : 0
    };
  }

  /**
   * Compress a prompt based on analysis
   */
  async compress(prompt, compressionLevel = 'light', options = {}) {
    const startTime = Date.now();
    
    this.logger.info('Starting prompt compression', {
      originalLength: prompt.length,
      compressionLevel,
      ...options
    });
    
    try {
      // Use the compression engine
      const result = await this.compressionEngine.compress(
        prompt, 
        compressionLevel, 
        options
      );
      
      // Update statistics
      const originalTokens = this.estimateTokens(prompt);
      const compressedTokens = this.estimateTokens(result.compressed);
      this.updateStats(originalTokens, compressedTokens);
      
      // Add token estimates to result
      result.tokenStats = {
        originalTokens,
        compressedTokens,
        tokensSaved: originalTokens - compressedTokens,
        tokenReduction: Math.round(((originalTokens - compressedTokens) / originalTokens) * 100)
      };
      
      const duration = Date.now() - startTime;
      
      this.logger.info('Compression complete', {
        ...result.stats,
        ...result.tokenStats,
        duration
      });
      
      return result;
      
    } catch (error) {
      this.logger.error('Compression failed:', error);
      throw error;
    }
  }

  /**
   * Auto-compress if needed based on token analysis
   */
  async autoCompress(prompt, model = 'default', options = {}) {
    const analysis = this.needsCompression(prompt, model, options);
    
    if (!analysis.needsCompression) {
      return {
        compressed: prompt,
        wasCompressed: false,
        analysis
      };
    }
    
    // Determine compression level based on usage
    const level = analysis.compressionLevel || 'light';
    
    this.logger.info('Auto-compressing prompt', {
      level,
      usage: `${analysis.usage}%`,
      tokensOver: analysis.tokensOver
    });
    
    const result = await this.compress(prompt, level, options);
    
    return {
      compressed: result.compressed,
      wasCompressed: true,
      analysis,
      compressionResult: result
    };
  }

  /**
   * Helper: Convert object to XML string
   */
  objectToXml(obj, rootName = 'root') {
    const convert = (data, name) => {
      if (data === null || data === undefined) return '';
      if (typeof data !== 'object') return `<${name}>${data}</${name}>`;
      
      let xml = `<${name}>`;
      for (const [key, value] of Object.entries(data)) {
        if (Array.isArray(value)) {
          value.forEach(item => {
            xml += convert(item, key);
          });
        } else {
          xml += convert(value, key);
        }
      }
      xml += `</${name}>`;
      return xml;
    };
    
    return convert(obj, rootName);
  }
}