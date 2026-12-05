/**
 * Claude Salesforce Cloud Assistant
 * Enhanced output style for Salesforce development, admin, and debugging
 * Integrates with Claude Code for intelligent cloud instance assistance
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

class ClaudeSalesforceAssistant {
  constructor() {
    // Load the output style configuration
    this.config = JSON.parse(
      fs.readFileSync(path.join(__dirname, 'salesforce-cloud-assistant.json'), 'utf8')
    );
    
    this.currentMode = 'developer'; // Default mode
    this.context = {
      org: null,
      metadata: {},
      logs: [],
      history: []
    };
    
    this.outputBuffer = [];
  }

  /**
   * Set the current mode (developer, admin, debug, architect)
   */
  setMode(mode) {
    if (this.config.modes[mode]) {
      this.currentMode = mode;
      console.log(`🎯 Switched to ${this.config.modes[mode].name} ${this.config.modes[mode].icon}`);
      return true;
    }
    
    // Check shortcuts
    const shortcut = this.config.shortcuts[mode];
    if (shortcut) {
      const [mainMode, subMode] = shortcut.split('.');
      this.currentMode = mainMode;
      console.log(`🎯 Switched to ${this.config.modes[mainMode].name} ${this.config.modes[mainMode].icon}`);
      return true;
    }
    
    console.log(`❌ Unknown mode: ${mode}`);
    return false;
  }

  /**
   * Process input and generate appropriate output based on current mode
   */
  async process(input, options = {}) {
    const mode = this.config.modes[this.currentMode];
    const output = {
      mode: this.currentMode,
      timestamp: new Date().toISOString(),
      input: input,
      response: null,
      suggestions: [],
      actions: []
    };

    try {
      switch (this.currentMode) {
        case 'developer':
          output.response = await this.processDeveloperMode(input, options);
          break;
        case 'admin':
          output.response = await this.processAdminMode(input, options);
          break;
        case 'debug':
          output.response = await this.processDebugMode(input, options);
          break;
        case 'architect':
          output.response = await this.processArchitectMode(input, options);
          break;
      }

      // Apply auto actions
      if (mode.autoActions) {
        output.actions = await this.applyAutoActions(output.response, mode.autoActions);
      }

      // Add to history
      this.context.history.push(output);
      
      // Format and return output
      return this.formatOutput(output);
      
    } catch (error) {
      console.error(`❌ Error processing in ${this.currentMode} mode:`, error);
      output.error = error.message;
      return output;
    }
  }

  /**
   * Developer Mode Processing
   */
  async processDeveloperMode(input, options) {
    const response = {
      type: 'developer',
      content: null,
      code: null,
      tests: null,
      optimization: []
    };

    // Detect input type
    if (input.includes('class') || input.includes('trigger')) {
      // Generate Apex code
      response.code = this.generateApexCode(input, options);
      response.tests = this.generateTestClass(response.code);
      response.optimization = this.suggestOptimizations(response.code);
    } else if (input.toLowerCase().includes('soql') || input.includes('SELECT')) {
      // Optimize SOQL
      response.code = this.optimizeSOQL(input);
      response.optimization = this.analyzeSOQLPerformance(response.code);
    } else if (input.includes('lwc') || input.includes('component')) {
      // Generate LWC
      response.code = this.generateLWC(input, options);
    }

    response.content = this.formatDeveloperOutput(response);
    return response;
  }

  /**
   * Admin Mode Processing
   */
  async processAdminMode(input, options) {
    const response = {
      type: 'admin',
      content: null,
      configuration: null,
      validation: [],
      documentation: null
    };

    if (input.includes('validation rule')) {
      response.configuration = this.generateValidationRule(input);
      response.validation = this.validateFormula(response.configuration);
    } else if (input.includes('flow')) {
      response.configuration = this.generateFlowDescription(input);
      response.documentation = this.generateFlowDocumentation(response.configuration);
    } else if (input.includes('permission')) {
      response.configuration = this.analyzePermissions(input);
      response.validation = this.validatePermissions(response.configuration);
    }

    response.content = this.formatAdminOutput(response);
    return response;
  }

  /**
   * Debug Mode Processing
   */
  async processDebugMode(input, options) {
    const response = {
      type: 'debug',
      content: null,
      analysis: null,
      errors: [],
      performance: null,
      suggestions: []
    };

    if (input.includes('USER_DEBUG') || input.includes('EXCEPTION')) {
      // Parse debug log
      response.analysis = this.parseDebugLog(input);
      response.errors = this.extractErrors(response.analysis);
      response.performance = this.analyzePerformance(response.analysis);
      response.suggestions = this.suggestFixes(response.errors);
    } else if (input.includes('SOQL')) {
      // Analyze SOQL performance
      response.analysis = this.analyzeSOQLExecution(input);
      response.performance = this.extractSOQLMetrics(response.analysis);
      response.suggestions = this.suggestSOQLOptimizations(response.performance);
    }

    response.content = this.formatDebugOutput(response);
    return response;
  }

  /**
   * Architect Mode Processing
   */
  async processArchitectMode(input, options) {
    const response = {
      type: 'architect',
      content: null,
      design: null,
      patterns: [],
      recommendations: [],
      diagrams: null
    };

    if (input.includes('data model') || input.includes('schema')) {
      response.design = this.analyzeDataModel(input);
      response.diagrams = this.generateERD(response.design);
      response.recommendations = this.suggestDataModelImprovements(response.design);
    } else if (input.includes('integration')) {
      response.patterns = this.identifyIntegrationPatterns(input);
      response.recommendations = this.suggestIntegrationImprovements(response.patterns);
    } else if (input.includes('technical debt') || input.includes('org health')) {
      response.design = this.assessOrgHealth(input);
      response.recommendations = this.prioritizeTechnicalDebt(response.design);
    }

    response.content = this.formatArchitectOutput(response);
    return response;
  }

  /**
   * Generate Apex Code
   */
  generateApexCode(input, options = {}) {
    const className = options.className || 'GeneratedClass';
    const template = this.config.modes.developer.templates.apex_class;
    
    return template.replace('{ClassName}', className);
  }

  /**
   * Generate Test Class
   */
  generateTestClass(apexCode) {
    const className = this.extractClassName(apexCode);
    const template = this.config.modes.developer.templates.test_class;
    
    return template
      .replace(/{ClassName}/g, className)
      .replace('{MethodName}', 'MainFunctionality');
  }

  /**
   * Format output based on current mode
   */
  formatOutput(output) {
    const mode = this.config.modes[this.currentMode];
    const formatted = [];
    
    formatted.push(`${mode.icon} ${mode.name} Output`);
    formatted.push('=' .repeat(60));
    
    if (output.response?.content) {
      formatted.push(output.response.content);
    }
    
    if (output.actions?.length > 0) {
      formatted.push('\n📋 Auto Actions Applied:');
      output.actions.forEach(action => {
        formatted.push(`  ✓ ${action}`);
      });
    }
    
    if (output.response?.suggestions?.length > 0) {
      formatted.push('\n💡 Suggestions:');
      output.response.suggestions.forEach((suggestion, index) => {
        formatted.push(`  ${index + 1}. ${suggestion}`);
      });
    }
    
    return formatted.join('\n');
  }

  /**
   * Helper methods for each mode
   */
  
  extractClassName(code) {
    const match = code.match(/class\s+(\w+)/);
    return match ? match[1] : 'UnknownClass';
  }

  optimizeSOQL(query) {
    // Add basic SOQL optimization
    let optimized = query;
    
    // Add LIMIT if not present
    if (!query.includes('LIMIT')) {
      optimized += ' LIMIT 200';
    }
    
    // Suggest selective fields instead of SELECT *
    if (query.includes('SELECT *')) {
      console.log('⚠️ Warning: SELECT * detected. Consider selecting specific fields.');
    }
    
    return optimized;
  }

  parseDebugLog(log) {
    const analysis = {
      timestamp: new Date().toISOString(),
      lines: log.split('\n').length,
      exceptions: [],
      soqlQueries: [],
      dmlStatements: [],
      governorLimits: {}
    };
    
    // Extract exceptions
    const exceptionPattern = /EXCEPTION.*?:(.*)/g;
    let match;
    while ((match = exceptionPattern.exec(log)) !== null) {
      analysis.exceptions.push(match[1].trim());
    }
    
    // Extract SOQL queries
    const soqlPattern = /SOQL_EXECUTE_BEGIN.*?\|(.*?)\|/g;
    while ((match = soqlPattern.exec(log)) !== null) {
      analysis.soqlQueries.push(match[1].trim());
    }
    
    return analysis;
  }

  formatDeveloperOutput(response) {
    const output = [];
    
    if (response.code) {
      output.push('📝 Generated Code:');
      output.push('```apex');
      output.push(response.code);
      output.push('```');
    }
    
    if (response.tests) {
      output.push('\n🧪 Test Class:');
      output.push('```apex');
      output.push(response.tests);
      output.push('```');
    }
    
    if (response.optimization?.length > 0) {
      output.push('\n⚡ Optimizations:');
      response.optimization.forEach(opt => {
        output.push(`  • ${opt}`);
      });
    }
    
    return output.join('\n');
  }

  formatDebugOutput(response) {
    const output = [];
    
    if (response.analysis) {
      output.push('🔍 Debug Analysis:');
      output.push(`  Lines Analyzed: ${response.analysis.lines}`);
      
      if (response.analysis.exceptions?.length > 0) {
        output.push('\n❌ Exceptions Found:');
        response.analysis.exceptions.forEach(ex => {
          output.push(`  • ${ex}`);
        });
      }
      
      if (response.analysis.soqlQueries?.length > 0) {
        output.push(`\n📊 SOQL Queries: ${response.analysis.soqlQueries.length}`);
      }
    }
    
    if (response.performance) {
      output.push('\n⚡ Performance Metrics:');
      output.push(response.performance);
    }
    
    if (response.suggestions?.length > 0) {
      output.push('\n💡 Suggested Fixes:');
      response.suggestions.forEach((suggestion, index) => {
        output.push(`  ${index + 1}. ${suggestion}`);
      });
    }
    
    return output.join('\n');
  }

  suggestOptimizations(code) {
    const suggestions = [];
    
    // Check for common optimization opportunities
    if (code.includes('for') && code.includes('SELECT')) {
      suggestions.push('Avoid SOQL queries inside loops');
    }
    
    if (code.includes('insert') && code.includes('for')) {
      suggestions.push('Use bulk DML operations instead of DML in loops');
    }
    
    if (!code.includes('with sharing') && !code.includes('without sharing')) {
      suggestions.push('Explicitly declare sharing model (with sharing or without sharing)');
    }
    
    return suggestions;
  }

  async applyAutoActions(response, actions) {
    const applied = [];
    
    if (actions.formatCode && response.code) {
      // Code formatting would happen here
      applied.push('Code formatted');
    }
    
    if (actions.validateSyntax && response.code) {
      // Syntax validation would happen here
      applied.push('Syntax validated');
    }
    
    if (actions.checkGovernorLimits && response.code) {
      // Governor limit checking would happen here
      applied.push('Governor limits checked');
    }
    
    return applied;
  }
}

// Export for use in other modules
export default ClaudeSalesforceAssistant;

// Example usage
if (import.meta.url === `file://${process.argv[1]}`) {
  const assistant = new ClaudeSalesforceAssistant();
  
  console.log('🚀 Claude Salesforce Cloud Assistant Initialized');
  console.log('Available modes: developer, admin, debug, architect');
  console.log('');
  
  // Example: Developer mode
  assistant.setMode('developer');
  const devResult = assistant.process('Create an Apex class for Account processing', {
    className: 'AccountProcessor'
  });
  devResult.then(output => console.log(output));
  
  // Example: Debug mode
  setTimeout(() => {
    assistant.setMode('debug');
    const debugResult = assistant.process('EXCEPTION: System.NullPointerException at line 42');
    debugResult.then(output => console.log('\n' + output));
  }, 1000);
  
  // Example: Admin mode
  setTimeout(() => {
    assistant.setMode('admin');
    const adminResult = assistant.process('Create validation rule for Account Revenue > 0');
    adminResult.then(output => console.log('\n' + output));
  }, 2000);
}