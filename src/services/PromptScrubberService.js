// src/services/PromptScrubberService.js - Platform-wide prompt scrubbing for all MCP LLM calls
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class PromptScrubberService {
  constructor(config = {}) {
    this.logger = new Logger('PromptScrubberService');
    this.config = config;
    
    // Salesforce-specific secret patterns
    this.secretPatterns = [
      { id: "sf/sfdx-auth-url", pattern: /force:\/\/[A-Za-z0-9._-]+:[^@]+@[A-Za-z0-9._-]+/g, mask: "[SFDX_AUTH_URL]" },
      { id: "sf/frontdoor-sid", pattern: /frontdoor\.jsp\?sid=([A-Za-z0-9!$._-]{40,})/g, mask: "[SF_SID]" },
      { id: "sf/bearer", pattern: /\bAuthorization:\s*Bearer\s+([A-Za-z0-9._-]{30,})/g, mask: "[BEARER]" },
      { id: "sf/sid-cookie", pattern: /\bsid=([A-Za-z0-9!$._-]{40,})/g, mask: "[SF_SID]" },
      { id: "sf/oauth-secret", pattern: /\bclient_secret=([A-Za-z0-9._-]{16,})/g, mask: "[OAUTH_SECRET]" },
      { id: "sf/tokens", pattern: /\b(refresh_token|access_token)=([A-Za-z0-9._-]{30,})/g, mask: "[OAUTH_TOKEN]" },
      { id: "generic/jwt", pattern: /\b[A-Za-z0-9_-]+?\.[A-Za-z0-9_-]+?\.[A-Za-z0-9_-]{10,}\b/g, mask: "[JWT]" },
      { id: "generic/pem", pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]+?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g, mask: "[PRIVATE_KEY]" },
      { id: "generic/api-key", pattern: /\b[Aa][Pp][Ii]_?[Kk][Ee][Yy]\s*[:=]\s*["']?([A-Za-z0-9_-]{20,})["']?/g, mask: "[API_KEY]" },
      { id: "generic/password", pattern: /\b[Pp][Aa][Ss][Ss][Ww][Oo][Rr][Dd]\s*[:=]\s*["']?([^"'\s]{8,})["']?/g, mask: "[PASSWORD]" }
    ];
    
    // PII patterns  
    this.piiPatterns = [
      { id: "email", pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, mask: "[EMAIL]" },
      { id: "phone", pattern: /\b(?:\+1[-.\s]?)?\(?([0-9]{3})\)?[-.\s]?([0-9]{3})[-.\s]?([0-9]{4})\b/g, mask: "[PHONE]" },
      { id: "ssn", pattern: /\b\d{3}-?\d{2}-?\d{4}\b/g, mask: "[SSN]" },
      { id: "credit-card", pattern: /\b(?:\d{4}[-\s]?){3}\d{4}\b/g, mask: "[CREDIT_CARD]" },
      { id: "ip-address", pattern: /\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b/g, mask: "[IP_ADDRESS]" }
    ];
    
    // Allowlist for Salesforce metadata that should be preserved
    this.allowlist = new Set([
      'Meta-Agent', 'Servient', 'Option__c', 'Survey_Response__c', 
      'ConfiguratorOTA', 'pform', 'KitItemWrapper', 'Account', 'Contact',
      'Opportunity', 'Lead', 'Case', 'Task', 'Event', 'User', 'Profile',
      'PermissionSet', 'WorkflowRule', 'ProcessBuilder', 'Flow',
      'CustomObject__c', 'CustomField__c', 'Apex', 'Lightning'
    ]);
    
    this.maxPromptLength = config.maxPromptLength || 20000;
  }

  /**
   * Scrub prompt content through 2-pass process
   */
  async scrubPrompt(input) {
    if (!input || typeof input !== 'string') {
      return input;
    }
    
    try {
      // Tokenize allowlisted terms
      let scrubbed = this.tokenizeAllowlist(input);
      
      // Pass 1: Strip secrets (critical for SF)
      scrubbed = this.stripSecrets(scrubbed);
      
      // Pass 2: Strip PII
      scrubbed = this.stripPII(scrubbed);
      
      // Truncate if too long
      if (scrubbed.length > this.maxPromptLength) {
        scrubbed = scrubbed.slice(0, this.maxPromptLength) + '\n[TRUNCATED]';
      }
      
      // Restore allowlisted terms
      scrubbed = this.detokenizeAllowlist(scrubbed);
      
      this.logger.debug('Prompt scrubbed', {
        originalLength: input.length,
        scrubbedLength: scrubbed.length,
        truncated: scrubbed.includes('[TRUNCATED]')
      });
      
      return scrubbed;
      
    } catch (error) {
      this.logger.error('Failed to scrub prompt:', error);
      // Fail safe - return truncated input rather than failing completely
      return input.slice(0, this.maxPromptLength);
    }
  }
  
  /**
   * Pass 1: Strip secrets and tokens
   */
  stripSecrets(input) {
    let result = input;
    
    for (const pattern of this.secretPatterns) {
      const matches = result.match(pattern.pattern);
      if (matches) {
        this.logger.warn(`Detected and masked ${pattern.id}`, { count: matches.length });
        result = result.replace(pattern.pattern, pattern.mask);
      }
    }
    
    return result;
  }
  
  /**
   * Pass 2: Strip PII
   */
  stripPII(input) {
    let result = input;
    
    for (const pattern of this.piiPatterns) {
      const matches = result.match(pattern.pattern);
      if (matches) {
        this.logger.debug(`Detected and masked ${pattern.id}`, { count: matches.length });
        result = result.replace(pattern.pattern, pattern.mask);
      }
    }
    
    return result;
  }
  
  /**
   * Tokenize allowlisted terms to protect them during scrubbing
   */
  tokenizeAllowlist(input) {
    let result = input;
    for (const term of this.allowlist) {
      const regex = new RegExp(`\\b${term}\\b`, 'g');
      result = result.replace(regex, `__ALLOW__${term}__`);
    }
    return result;
  }
  
  /**
   * Restore allowlisted terms after scrubbing
   */
  detokenizeAllowlist(input) {
    let result = input;
    for (const term of this.allowlist) {
      const tokenRegex = new RegExp(`__ALLOW__${term}__`, 'g');
      result = result.replace(tokenRegex, term);
    }
    return result;
  }

  /**
   * Scrub entire LLM request body
   */
  async scrubLLMRequest(requestBody) {
    if (!requestBody) return requestBody;
    
    const scrubbed = { ...requestBody };
    
    // Scrub system prompt
    if (scrubbed.systemPrompt) {
      scrubbed.systemPrompt = await this.scrubPrompt(scrubbed.systemPrompt);
    }
    
    // Scrub user prompt
    if (scrubbed.userPrompt) {
      scrubbed.userPrompt = await this.scrubPrompt(scrubbed.userPrompt);
    }
    
    // Scrub messages array (for chat-style requests)
    if (scrubbed.messages && Array.isArray(scrubbed.messages)) {
      scrubbed.messages = await Promise.all(
        scrubbed.messages.map(async (msg) => ({
          ...msg,
          content: await this.scrubPrompt(msg.content)
        }))
      );
    }
    
    return scrubbed;
  }
}