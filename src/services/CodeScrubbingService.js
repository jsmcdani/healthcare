// src/services/CodeScrubbingService.js - Security & Compliance Code Scrubbing

import { Logger } from '../utils/logger.js';

/**
 * CodeScrubbingService - Scrubs PII, credentials, and sensitive data from code
 *
 * Purpose:
 * - Prevent PII leaks (emails, phones, SSN, credit cards)
 * - Remove hardcoded credentials (API keys, passwords)
 * - Maintain GDPR, HIPAA, SOC2 compliance
 * - Preserve code structure for AI analysis
 *
 * Scrubbing Levels:
 * - STRICT: Scrub everything (production default)
 * - MODERATE: Scrub PII and secrets, keep literals
 * - MINIMAL: Only critical data (SSN, CC, API keys)
 * - NONE: No scrubbing (local dev only)
 */
export class CodeScrubbingService {
  constructor(config = {}) {
    this.logger = new Logger('CodeScrubbingService');
    this.level = config.scrubbingLevel || process.env.CODE_SCRUBBING_LEVEL || 'STRICT';
    this.rules = this.getScrubbingRules(this.level);

    this.logger.info('CodeScrubbingService initialized', { level: this.level });
  }

  /**
   * Get scrubbing rules based on level
   */
  getScrubbingRules(level) {
    const rules = {
      STRICT: {
        emails: true,
        phones: true,
        ssn: true,
        creditCards: true,
        apiKeys: true,
        passwords: true,
        urls: true,
        stringLiterals: true,
        comments: true,
        testData: true
      },
      MODERATE: {
        emails: true,
        phones: true,
        ssn: true,
        creditCards: true,
        apiKeys: true,
        passwords: true,
        urls: true,
        stringLiterals: false,
        comments: false,
        testData: true
      },
      MINIMAL: {
        emails: false,
        phones: false,
        ssn: true,
        creditCards: true,
        apiKeys: true,
        passwords: true,
        urls: true,
        stringLiterals: false,
        comments: false,
        testData: false
      },
      NONE: {
        emails: false,
        phones: false,
        ssn: false,
        creditCards: false,
        apiKeys: false,
        passwords: false,
        urls: false,
        stringLiterals: false,
        comments: false,
        testData: false
      }
    };

    return rules[level] || rules.STRICT;
  }

  /**
   * Scrub Apex code before storage
   */
  scrubApexCode(code, metadata = {}) {
    if (this.level === 'NONE') {
      return {
        scrubbedCode: code,
        scrubbed: false,
        redactions: 0,
        level: this.level
      };
    }

    let scrubbed = code;
    let redactionCount = 0;

    // 1. Scrub API keys/tokens (always - highest priority)
    if (this.rules.apiKeys) {
      const result = this.scrubApiKeys(scrubbed);
      scrubbed = result.text;
      redactionCount += result.count;
    }

    // 2. Scrub passwords/credentials (always)
    if (this.rules.passwords) {
      const result = this.scrubCredentials(scrubbed);
      scrubbed = result.text;
      redactionCount += result.count;
    }

    // 3. Scrub URL credentials
    if (this.rules.urls) {
      const result = this.scrubURLCredentials(scrubbed);
      scrubbed = result.text;
      redactionCount += result.count;
    }

    // 4. Scrub PII based on level
    if (this.rules.emails) {
      const result = this.scrubEmails(scrubbed);
      scrubbed = result.text;
      redactionCount += result.count;
    }

    if (this.rules.phones) {
      const result = this.scrubPhoneNumbers(scrubbed);
      scrubbed = result.text;
      redactionCount += result.count;
    }

    if (this.rules.ssn) {
      const result = this.scrubSSN(scrubbed);
      scrubbed = result.text;
      redactionCount += result.count;
    }

    if (this.rules.creditCards) {
      const result = this.scrubCreditCards(scrubbed);
      scrubbed = result.text;
      redactionCount += result.count;
    }

    // 5. Scrub string literals if configured (aggressive)
    if (this.rules.stringLiterals) {
      const result = this.scrubStringLiterals(scrubbed);
      scrubbed = result.text;
      redactionCount += result.count;
    }

    // 6. Scrub comments if configured
    if (this.rules.comments) {
      const result = this.scrubComments(scrubbed);
      scrubbed = result.text;
      redactionCount += result.count;
    }

    return {
      scrubbedCode: scrubbed,
      scrubbed: scrubbed !== code,
      redactions: redactionCount,
      level: this.level
    };
  }

  /**
   * Scrub Flow XML before storage
   */
  scrubFlowXML(xml, metadata = {}) {
    if (this.level === 'NONE') {
      return {
        scrubbedXML: xml,
        scrubbed: false,
        redactions: 0,
        level: this.level
      };
    }

    let scrubbed = xml;
    let redactionCount = 0;

    // 1. Scrub <stringValue> elements
    const stringValueResult = this.scrubXMLStringValues(scrubbed);
    scrubbed = stringValueResult.text;
    redactionCount += stringValueResult.count;

    // 2. Scrub <textValue> elements
    const textValueResult = this.scrubXMLTextValues(scrubbed);
    scrubbed = textValueResult.text;
    redactionCount += textValueResult.count;

    // 3. Scrub <recipient> emails
    const recipientResult = this.scrubXMLRecipients(scrubbed);
    scrubbed = recipientResult.text;
    redactionCount += recipientResult.count;

    // 4. Scrub <literalValue> with secrets
    const literalResult = this.scrubXMLLiteralValues(scrubbed);
    scrubbed = literalResult.text;
    redactionCount += literalResult.count;

    // 5. Scrub URL credentials
    if (this.rules.urls) {
      const urlResult = this.scrubURLCredentials(scrubbed);
      scrubbed = urlResult.text;
      redactionCount += urlResult.count;
    }

    return {
      scrubbedXML: scrubbed,
      scrubbed: scrubbed !== xml,
      redactions: redactionCount,
      level: this.level
    };
  }

  /**
   * Scrub Workflow XML before storage
   */
  scrubWorkflowXML(xml, metadata = {}) {
    // Workflow XML structure similar to Flow XML
    return this.scrubFlowXML(xml, metadata);
  }

  /**
   * Scrub validation rule formula
   */
  scrubFormula(formula, metadata = {}) {
    if (this.level === 'NONE') {
      return {
        scrubbedFormula: formula,
        scrubbed: false,
        redactions: 0,
        level: this.level
      };
    }

    let scrubbed = formula;
    let redactionCount = 0;

    // Scrub string literals in formulas
    scrubbed = scrubbed.replace(
      /"([^"]+)"/g,
      (match, content) => {
        if (this.containsPII(content)) {
          redactionCount++;
          return '"[SCRUBBED]"';
        }
        return match;
      }
    );

    // Scrub numeric literals that look like phone/SSN
    scrubbed = scrubbed.replace(
      /'(\d{3}-\d{2}-\d{4})'/g,  // SSN pattern
      (match) => {
        redactionCount++;
        return "'[SCRUBBED:SSN]'";
      }
    );

    return {
      scrubbedFormula: scrubbed,
      scrubbed: scrubbed !== formula,
      redactions: redactionCount,
      level: this.level
    };
  }

  // ===== Pattern Matching Methods =====

  /**
   * Scrub API keys and tokens
   * Patterns: sk_live_*, pk_*, api_key_*, bearer_*, etc.
   */
  scrubApiKeys(text) {
    let count = 0;
    const scrubbed = text.replace(
      /\b(sk|pk|api|token|key|bearer|access)_[a-zA-Z0-9_-]{10,}\b/gi,
      (match) => {
        count++;
        return '[SCRUBBED:API_KEY]';
      }
    );
    return { text: scrubbed, count };
  }

  /**
   * Scrub password/credential assignments
   * Patterns: password = 'value', apiKey = "value", secret: 'value'
   */
  scrubCredentials(text) {
    let count = 0;
    const scrubbed = text.replace(
      /(password|pwd|secret|credential|token|apikey|api_key)\s*[:=]\s*['"][^'"]+['"]/gi,
      (match, keyword) => {
        count++;
        return `${keyword} = "[REDACTED]"`;
      }
    );
    return { text: scrubbed, count };
  }

  /**
   * Scrub email addresses
   */
  scrubEmails(text) {
    let count = 0;
    const scrubbed = text.replace(
      /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g,
      (match) => {
        count++;
        return '[SCRUBBED:EMAIL]';
      }
    );
    return { text: scrubbed, count };
  }

  /**
   * Scrub phone numbers
   * Patterns: (555) 123-4567, 555-123-4567, +1-555-123-4567
   */
  scrubPhoneNumbers(text) {
    let count = 0;
    const scrubbed = text.replace(
      /(\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g,
      (match) => {
        count++;
        return '[SCRUBBED:PHONE]';
      }
    );
    return { text: scrubbed, count };
  }

  /**
   * Scrub Social Security Numbers
   * Pattern: 123-45-6789
   */
  scrubSSN(text) {
    let count = 0;
    const scrubbed = text.replace(
      /\b\d{3}-\d{2}-\d{4}\b/g,
      (match) => {
        count++;
        return '[SCRUBBED:SSN]';
      }
    );
    return { text: scrubbed, count };
  }

  /**
   * Scrub credit card numbers
   * Pattern: 4532-1234-5678-9010 or 4532 1234 5678 9010
   */
  scrubCreditCards(text) {
    let count = 0;
    const scrubbed = text.replace(
      /\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/g,
      (match) => {
        count++;
        return '[SCRUBBED:CC]';
      }
    );
    return { text: scrubbed, count };
  }

  /**
   * Scrub URL credentials
   * Pattern: https://user:pass@domain.com
   */
  scrubURLCredentials(text) {
    let count = 0;
    const scrubbed = text.replace(
      /(https?:\/\/)[^:@\s]+:[^@\s]+@/g,
      (match, protocol) => {
        count++;
        return `${protocol}[USER]:[PASS]@`;
      }
    );
    return { text: scrubbed, count };
  }

  /**
   * Scrub long string literals (aggressive mode)
   */
  scrubStringLiterals(code) {
    let count = 0;

    // Scrub single-quoted strings longer than 10 chars
    code = code.replace(
      /'([^']{10,})'/g,
      (match) => {
        count++;
        return "'[SCRUBBED:TEXT]'";
      }
    );

    // Scrub double-quoted strings longer than 10 chars
    code = code.replace(
      /"([^"]{10,})"/g,
      (match) => {
        count++;
        return '"[SCRUBBED:TEXT]"';
      }
    );

    return { text: code, count };
  }

  /**
   * Scrub comments with PII
   */
  scrubComments(code) {
    let count = 0;

    // Scrub single-line comments
    code = code.replace(
      /\/\/\s*(.+)/g,
      (match, content) => {
        if (this.containsPII(content)) {
          count++;
          return '// [SCRUBBED COMMENT]';
        }
        return match;
      }
    );

    // Scrub multi-line comments
    code = code.replace(
      /\/\*[\s\S]*?\*\//g,
      (match) => {
        if (this.containsPII(match)) {
          count++;
          return '/* [SCRUBBED COMMENT] */';
        }
        return match;
      }
    );

    return { text: code, count };
  }

  /**
   * Scrub XML <stringValue> elements
   */
  scrubXMLStringValues(xml) {
    let count = 0;
    const scrubbed = xml.replace(
      /<stringValue>([^<]+)<\/stringValue>/g,
      (match, value) => {
        if (this.containsPII(value) || value.length > 50) {
          count++;
          return '<stringValue>[SCRUBBED]</stringValue>';
        }
        return match;
      }
    );
    return { text: scrubbed, count };
  }

  /**
   * Scrub XML <textValue> elements
   */
  scrubXMLTextValues(xml) {
    let count = 0;
    const scrubbed = xml.replace(
      /<textValue>([^<]+)<\/textValue>/g,
      (match, value) => {
        if (this.containsPII(value) || value.length > 50) {
          count++;
          return '<textValue>[SCRUBBED]</textValue>';
        }
        return match;
      }
    );
    return { text: scrubbed, count };
  }

  /**
   * Scrub XML <recipient> email addresses
   */
  scrubXMLRecipients(xml) {
    let count = 0;
    const scrubbed = xml.replace(
      /<recipient>([^<]+@[^<]+)<\/recipient>/g,
      (match) => {
        count++;
        return '<recipient>[SCRUBBED:EMAIL]</recipient>';
      }
    );
    return { text: scrubbed, count };
  }

  /**
   * Scrub XML <literalValue> with potential secrets
   */
  scrubXMLLiteralValues(xml) {
    let count = 0;
    const scrubbed = xml.replace(
      /<literalValue>([^<]+)<\/literalValue>/g,
      (match, value) => {
        // Check if value looks like a secret (long alphanumeric string)
        if (value.length > 20 && /^[a-zA-Z0-9_-]+$/.test(value)) {
          count++;
          return '<literalValue>[SCRUBBED:SECRET]</literalValue>';
        }
        if (this.containsPII(value)) {
          count++;
          return '<literalValue>[SCRUBBED]</literalValue>';
        }
        return match;
      }
    );
    return { text: scrubbed, count };
  }

  /**
   * Check if text contains PII patterns
   */
  containsPII(text) {
    if (!text || typeof text !== 'string') return false;

    return (
      /@/.test(text) ||                                      // Email
      /\d{3}-\d{2}-\d{4}/.test(text) ||                     // SSN
      /\d{3}[-.\s]?\d{3}[-.\s]?\d{4}/.test(text) ||        // Phone
      /\d{4}[-\s]\d{4}[-\s]\d{4}[-\s]\d{4}/.test(text) ||  // Credit card
      /(password|secret|key|token)/i.test(text)             // Common secret keywords
    );
  }

  /**
   * Get redaction statistics
   */
  getRedactionStats(original, scrubbed) {
    return {
      originalLength: original.length,
      scrubbedLength: scrubbed.length,
      bytesRemoved: original.length - scrubbed.length,
      percentChanged: ((1 - (scrubbed.length / original.length)) * 100).toFixed(2)
    };
  }
}
