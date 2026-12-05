// src/services/PromptCompressionEngine.js
import { Logger } from '../utils/logger.js';

/**
 * Intelligent prompt compression engine with multiple strategies
 */
export class PromptCompressionEngine {
  constructor(config = {}) {
    this.config = {
      preserveCritical: true,
      removeComments: true,
      compressWhitespace: true,
      summarizeExamples: true,
      truncateDescriptions: true,
      ...config
    };
    
    this.logger = new Logger('PromptCompressionEngine');
    
    // Compression strategies in order of aggressiveness
    this.strategies = {
      light: [
        'removeComments',
        'compressWhitespace',
        'removeEmptyLines'
      ],
      moderate: [
        'removeComments',
        'compressWhitespace',
        'removeEmptyLines',
        'truncateExamples',
        'summarizeDescriptions'
      ],
      heavy: [
        'removeComments',
        'compressWhitespace',
        'removeEmptyLines',
        'removeExamples',
        'minimizeDescriptions',
        'compressJSON',
        'abbreviateText'
      ]
    };
  }

  /**
   * Main compression method
   */
  async compress(text, level = 'light', options = {}) {
    const startLength = text.length;
    let compressed = text;
    
    this.logger.info(`Starting ${level} compression`, {
      originalLength: startLength,
      estimatedTokens: Math.ceil(startLength / 4)
    });
    
    // Apply strategies based on compression level
    const strategies = this.strategies[level] || this.strategies.light;
    
    for (const strategy of strategies) {
      if (this[strategy]) {
        compressed = await this[strategy](compressed, options);
      }
    }
    
    const endLength = compressed.length;
    const reduction = Math.round(((startLength - endLength) / startLength) * 100);
    
    this.logger.info('Compression complete', {
      originalLength: startLength,
      compressedLength: endLength,
      reduction: `${reduction}%`,
      level
    });
    
    return {
      compressed,
      original: text,
      stats: {
        originalLength: startLength,
        compressedLength: endLength,
        reduction,
        level,
        strategiesApplied: strategies
      }
    };
  }

  /**
   * Remove HTML/XML comments
   */
  removeComments(text) {
    // Remove HTML comments
    let result = text.replace(/<!--[\s\S]*?-->/g, '');
    // Remove C-style comments
    result = result.replace(/\/\*[\s\S]*?\*\//g, '');
    // Remove single-line comments (careful not to break URLs)
    result = result.replace(/^\/\/.*$/gm, '');
    return result;
  }

  /**
   * Compress excessive whitespace
   */
  compressWhitespace(text) {
    // Replace multiple spaces with single space
    let result = text.replace(/ {2,}/g, ' ');
    // Replace multiple tabs with single tab
    result = result.replace(/\t{2,}/g, '\t');
    // Trim lines
    result = result.split('\n').map(line => line.trim()).join('\n');
    return result;
  }

  /**
   * Remove empty lines
   */
  removeEmptyLines(text) {
    // Remove multiple consecutive newlines
    return text.replace(/\n{3,}/g, '\n\n');
  }

  /**
   * Truncate long examples
   */
  truncateExamples(text) {
    // Find example sections
    const examplePattern = /(#{1,3}\s*Examples?[\s\S]*?)(?=#{1,3}|$)/gi;
    
    return text.replace(examplePattern, (match) => {
      // Keep first 200 chars of examples
      if (match.length > 300) {
        const truncated = match.substring(0, 200);
        return truncated + '\n[Examples truncated for brevity]\n';
      }
      return match;
    });
  }

  /**
   * Remove all examples
   */
  removeExamples(text) {
    // Remove example sections entirely
    const examplePattern = /#{1,3}\s*Examples?[\s\S]*?(?=#{1,3}|$)/gi;
    return text.replace(examplePattern, '');
  }

  /**
   * Summarize long descriptions
   */
  summarizeDescriptions(text) {
    // Find description blocks
    const descPattern = /(#{1,3}\s*Description[\s\S]*?)(?=#{1,3}|$)/gi;
    
    return text.replace(descPattern, (match) => {
      if (match.length > 500) {
        // Keep first paragraph
        const firstPara = match.split('\n\n')[0];
        return firstPara + '\n[Description summarized]\n';
      }
      return match;
    });
  }

  /**
   * Minimize descriptions to essential info
   */
  minimizeDescriptions(text) {
    // Remove all description sections
    const descPattern = /#{1,3}\s*Description[\s\S]*?(?=#{1,3}|$)/gi;
    return text.replace(descPattern, '');
  }

  /**
   * Compress JSON data
   */
  compressJSON(text) {
    // Find JSON blocks in code fences
    const jsonPattern = /```json\s*([\s\S]*?)```/g;
    
    return text.replace(jsonPattern, (match, json) => {
      try {
        // Parse and re-stringify without formatting
        const parsed = JSON.parse(json);
        const compressed = JSON.stringify(parsed);
        return '```json\n' + compressed + '\n```';
      } catch (e) {
        // If not valid JSON, return as-is
        return match;
      }
    });
  }

  /**
   * Abbreviate common text patterns
   */
  abbreviateText(text) {
    const abbreviations = {
      'Salesforce': 'SF',
      'workflow rule': 'WFR',
      'field update': 'FU',
      'email alert': 'EA',
      'task creation': 'TC',
      'record-triggered': 'RT',
      'configuration': 'config',
      'implementation': 'impl',
      'functionality': 'func',
      'requirements': 'reqs'
    };
    
    let result = text;
    for (const [full, abbr] of Object.entries(abbreviations)) {
      const regex = new RegExp(`\\b${full}\\b`, 'gi');
      result = result.replace(regex, abbr);
    }
    
    return result;
  }

  /**
   * Smart compression for workflow data
   */
  compressWorkflowData(data) {
    if (typeof data !== 'object') return data;
    
    const compressed = { ...data };
    
    // Remove verbose descriptions
    if (compressed.description && compressed.description.length > 100) {
      compressed.description = compressed.description.substring(0, 100) + '...';
    }
    
    // Compress criteria items
    if (compressed.criteriaItems && Array.isArray(compressed.criteriaItems)) {
      compressed.criteriaItems = compressed.criteriaItems.map(item => ({
        f: item.field?.replace('Account.', ''),  // Shorten field names
        o: this.abbreviateOperator(item.operation),
        v: item.value
      }));
    }
    
    // Compress actions
    if (compressed.actions && Array.isArray(compressed.actions)) {
      compressed.actions = compressed.actions.map(action => ({
        t: this.abbreviateActionType(action.type),
        n: action.name?.substring(0, 20),
        ...this.getEssentialActionFields(action)
      }));
    }
    
    return compressed;
  }

  /**
   * Abbreviate operators
   */
  abbreviateOperator(op) {
    const abbr = {
      'equals': 'eq',
      'notEqual': 'ne',
      'greaterThan': 'gt',
      'lessThan': 'lt',
      'contains': 'c',
      'startsWith': 'sw'
    };
    return abbr[op] || op;
  }

  /**
   * Abbreviate action types
   */
  abbreviateActionType(type) {
    const abbr = {
      'FieldUpdate': 'FU',
      'EmailAlert': 'EA',
      'Task': 'T',
      'OutboundMessage': 'OM'
    };
    return abbr[type] || type;
  }

  /**
   * Get only essential action fields
   */
  getEssentialActionFields(action) {
    const essential = {};
    
    switch (action.type) {
      case 'FieldUpdate':
        essential.f = action.field;
        essential.v = action.formula || action.value;
        break;
      case 'EmailAlert':
        essential.t = action.template;
        break;
      case 'Task':
        essential.s = action.subject;
        break;
    }
    
    return essential;
  }

  /**
   * Extract critical sections that must be preserved
   */
  extractCriticalSections(text) {
    const critical = {
      instructions: [],
      requirements: [],
      inputs: []
    };
    
    // Extract instructions
    const instructPattern = /#{1,3}\s*Instructions?[\s\S]*?(?=#{1,3}|$)/gi;
    const instructions = text.match(instructPattern);
    if (instructions) {
      critical.instructions = instructions;
    }
    
    // Extract requirements
    const reqPattern = /#{1,3}\s*Requirements?[\s\S]*?(?=#{1,3}|$)/gi;
    const requirements = text.match(reqPattern);
    if (requirements) {
      critical.requirements = requirements;
    }
    
    return critical;
  }
}