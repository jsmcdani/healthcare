// src/services/CodeQualityTechnicalDebtAnalyzer.js - Industry-standard code quality analysis

import { Logger } from '../utils/logger.js';

/**
 * CodeQualityTechnicalDebtAnalyzer
 *
 * Analyzes Apex code, Flows, and Validation Rules for TECHNICAL DEBT using
 * industry-standard metrics and Salesforce-specific best practices.
 *
 * Based on research:
 * - Cyclomatic Complexity (McCabe): 1-10 good, 11-15 moderate, 16-25 high, >25 critical
 * - Salesforce formula limits: 3,900 chars, 5,000 bytes compiled
 * - SAST best practices (OWASP, AppExchange Security Review)
 * - Salesforce Optimizer recommendations
 *
 * Focus: Technical debt, not just security
 */
export class CodeQualityTechnicalDebtAnalyzer {
  constructor() {
    this.logger = new Logger('CodeQualityTechnicalDebtAnalyzer');

    // Industry-standard thresholds (based on research)
    this.thresholds = {
      // Cyclomatic Complexity (McCabe)
      cyclomaticComplexity: {
        low: 10,        // 1-10: Clean, testable
        moderate: 15,   // 11-15: Moderate risk
        high: 25,       // 16-25: High risk
        critical: 25    // >25: Critical (Microsoft Visual Studio warning)
      },

      // Nesting Depth
      nestingDepth: {
        acceptable: 3,  // Max 3 levels recommended
        high: 5,        // >5 levels = maintenance burden
        critical: 7     // >7 levels = refactor immediately
      },

      // Method/Function Length
      methodLength: {
        acceptable: 20,  // Lines of code per method
        high: 50,
        critical: 100
      },

      // Class Size
      classSize: {
        acceptable: 200,  // Lines per class
        high: 500,
        critical: 1000
      },

      // Salesforce Formula Fields
      formulaField: {
        charLimit: 3900,         // Salesforce hard limit
        compiledSizeLimit: 5000, // Bytes compiled
        nearLimitWarning: 0.8,   // Warn at 80% of limit
        complexityHigh: 10,      // >10 function calls
        crossReferenceHigh: 5    // >5 formula field references
      },

      // Validation Rules
      validationRule: {
        complexityHigh: 8,       // >8 logical operators
        charLimitWarning: 2000,  // Warn if >2000 chars
        duplicateThreshold: 0.7  // 70% similarity = duplicate
      },

      // Flow Complexity
      flow: {
        elementCountHigh: 50,    // >50 elements = complex
        decisionDepthHigh: 5,    // >5 nested decisions
        loopCountHigh: 3         // >3 loops = risky
      }
    };
  }

  /**
   * Analyze Apex class for technical debt
   */
  analyzeApexClass(apexClass) {
    const issues = [];
    const code = apexClass.body || '';
    const className = apexClass.name || 'Unknown';

    // 1. Calculate Cyclomatic Complexity
    const complexity = this.calculateCyclomaticComplexity(code);
    if (complexity.score > this.thresholds.cyclomaticComplexity.critical) {
      issues.push({
        severity: 'critical',
        priority: 'high',
        category: 'code-complexity',
        component: className,
        componentType: 'ApexClass',
        debtType: 'cyclomatic-complexity-critical',
        description: `Cyclomatic complexity is ${complexity.score} (Critical >25)`,
        metrics: {
          cyclomaticComplexity: complexity.score,
          threshold: this.thresholds.cyclomaticComplexity.critical,
          decisionPoints: complexity.decisionPoints
        },
        impact: 'Extremely difficult to test and maintain, high defect risk',
        recommendation: 'Refactor into smaller methods, extract complex logic into separate classes',
        effort: 'high',
        value: 'high'
      });
    } else if (complexity.score > this.thresholds.cyclomaticComplexity.high) {
      issues.push({
        severity: 'high',
        priority: 'medium',
        category: 'code-complexity',
        component: className,
        componentType: 'ApexClass',
        debtType: 'cyclomatic-complexity-high',
        description: `Cyclomatic complexity is ${complexity.score} (High 16-25)`,
        metrics: {
          cyclomaticComplexity: complexity.score,
          threshold: this.thresholds.cyclomaticComplexity.high
        },
        impact: 'Difficult to test, increased defect risk',
        recommendation: 'Consider refactoring, break into smaller methods',
        effort: 'medium',
        value: 'medium'
      });
    }

    // 2. Check Nesting Depth
    const nestingDepth = this.calculateNestingDepth(code);
    if (nestingDepth > this.thresholds.nestingDepth.critical) {
      issues.push({
        severity: 'high',
        priority: 'medium',
        category: 'code-complexity',
        component: className,
        componentType: 'ApexClass',
        debtType: 'excessive-nesting',
        description: `Maximum nesting depth is ${nestingDepth} (Critical >7)`,
        metrics: {
          nestingDepth: nestingDepth,
          threshold: this.thresholds.nestingDepth.critical
        },
        impact: 'Code is very difficult to understand and maintain',
        recommendation: 'Extract nested logic into separate methods, use early returns',
        effort: 'medium',
        value: 'high'
      });
    }

    // 3. Check Method Length
    const methodIssues = this.analyzeMethods(code, className);
    issues.push(...methodIssues);

    // 4. Check Class Size
    const lineCount = code.split('\n').length;
    if (lineCount > this.thresholds.classSize.critical) {
      issues.push({
        severity: 'high',
        priority: 'low',
        category: 'code-complexity',
        component: className,
        componentType: 'ApexClass',
        debtType: 'god-class',
        description: `Class has ${lineCount} lines (Critical >1000) - God Class anti-pattern`,
        metrics: {
          lineCount: lineCount,
          threshold: this.thresholds.classSize.critical
        },
        impact: 'Violates Single Responsibility Principle, difficult to maintain',
        recommendation: 'Split class into multiple smaller classes with focused responsibilities',
        effort: 'high',
        value: 'high'
      });
    }

    // 5. Check for SOQL in loops (Salesforce-specific)
    const soqlInLoops = this.detectSOQLInLoops(code);
    if (soqlInLoops.count > 0) {
      issues.push({
        severity: 'critical',
        priority: 'critical',
        category: 'performance',
        component: className,
        componentType: 'ApexClass',
        debtType: 'soql-in-loop',
        description: `Found ${soqlInLoops.count} SOQL queries inside loops - Governor limit risk`,
        metrics: {
          soqlInLoopCount: soqlInLoops.count,
          locations: soqlInLoops.locations
        },
        impact: 'Will hit Salesforce governor limits, causes runtime errors in production',
        recommendation: 'Move SOQL outside loops, use bulk patterns with collections',
        effort: 'medium',
        value: 'critical'
      });
    }

    // 6. Check for missing CRUD/FLS (Salesforce AppExchange requirement)
    const missingCRUD = this.detectMissingCRUDFLS(code);
    if (missingCRUD.hasSOQL && !missingCRUD.hasCRUDCheck) {
      issues.push({
        severity: 'medium',
        priority: 'medium',
        category: 'security-best-practice',
        component: className,
        componentType: 'ApexClass',
        debtType: 'missing-crud-fls',
        description: 'SOQL queries without CRUD/FLS checks - AppExchange Security Review failure',
        metrics: {
          soqlCount: missingCRUD.soqlCount,
          hasUserMode: missingCRUD.hasUserMode,
          hasSecurityEnforced: missingCRUD.hasSecurityEnforced,
          hasStripInaccessible: missingCRUD.hasStripInaccessible
        },
        impact: 'Fails AppExchange Security Review, potential unauthorized data access',
        recommendation: 'Use WITH USER_MODE (preferred 2024+) or WITH SECURITY_ENFORCED or Security.stripInaccessible()',
        effort: 'low',
        value: 'high'
      });
    }

    return issues;
  }

  /**
   * Calculate Cyclomatic Complexity (McCabe)
   * M = E - N + 2P
   * Simplified: Count decision points + 1
   */
  calculateCyclomaticComplexity(code) {
    let decisionPoints = 0;
    const decisions = [];

    // Count if statements
    const ifMatches = code.match(/\bif\s*\(/g) || [];
    decisionPoints += ifMatches.length;
    decisions.push({ type: 'if', count: ifMatches.length });

    // Count else if
    const elseIfMatches = code.match(/\belse\s+if\s*\(/g) || [];
    decisionPoints += elseIfMatches.length;
    decisions.push({ type: 'else if', count: elseIfMatches.length });

    // Count for loops
    const forMatches = code.match(/\bfor\s*\(/g) || [];
    decisionPoints += forMatches.length;
    decisions.push({ type: 'for', count: forMatches.length });

    // Count while loops
    const whileMatches = code.match(/\bwhile\s*\(/g) || [];
    decisionPoints += whileMatches.length;
    decisions.push({ type: 'while', count: whileMatches.length });

    // Count case statements in switch
    const caseMatches = code.match(/\bcase\s+/g) || [];
    decisionPoints += caseMatches.length;
    decisions.push({ type: 'case', count: caseMatches.length });

    // Count logical operators (&&, ||)
    const andMatches = code.match(/&&/g) || [];
    const orMatches = code.match(/\|\|/g) || [];
    decisionPoints += andMatches.length + orMatches.length;
    decisions.push({ type: 'logical operators', count: andMatches.length + orMatches.length });

    // Count ternary operators
    const ternaryMatches = code.match(/\?[^:]+:/g) || [];
    decisionPoints += ternaryMatches.length;
    decisions.push({ type: 'ternary', count: ternaryMatches.length });

    // Cyclomatic complexity = decision points + 1
    const score = decisionPoints + 1;

    return {
      score,
      decisionPoints,
      breakdown: decisions.filter(d => d.count > 0)
    };
  }

  /**
   * Calculate maximum nesting depth
   */
  calculateNestingDepth(code) {
    let maxDepth = 0;
    let currentDepth = 0;

    // Remove strings and comments to avoid false positives
    const cleanCode = this.removeStringsAndComments(code);

    for (let i = 0; i < cleanCode.length; i++) {
      if (cleanCode[i] === '{') {
        currentDepth++;
        if (currentDepth > maxDepth) {
          maxDepth = currentDepth;
        }
      } else if (cleanCode[i] === '}') {
        currentDepth--;
      }
    }

    return maxDepth;
  }

  /**
   * Analyze methods for length violations
   */
  analyzeMethods(code, className) {
    const issues = [];

    // Regex to match method definitions (simplified)
    const methodRegex = /(?:public|private|protected|global)\s+(?:static\s+)?(?:void|[\w<>]+)\s+(\w+)\s*\([^)]*\)\s*\{/g;

    let match;
    while ((match = methodRegex.exec(code)) !== null) {
      const methodName = match[1];
      const methodStart = match.index;

      // Find matching closing brace
      let braceCount = 1;
      let methodEnd = methodStart + match[0].length;

      for (let i = methodEnd; i < code.length && braceCount > 0; i++) {
        if (code[i] === '{') braceCount++;
        if (code[i] === '}') braceCount--;
        if (braceCount === 0) {
          methodEnd = i;
          break;
        }
      }

      const methodCode = code.substring(methodStart, methodEnd);
      const methodLines = methodCode.split('\n').length;

      if (methodLines > this.thresholds.methodLength.critical) {
        issues.push({
          severity: 'high',
          priority: 'medium',
          category: 'code-complexity',
          component: `${className}.${methodName}`,
          componentType: 'ApexMethod',
          debtType: 'long-method',
          description: `Method ${methodName} has ${methodLines} lines (Critical >100)`,
          metrics: {
            lineCount: methodLines,
            threshold: this.thresholds.methodLength.critical
          },
          impact: 'Method is too long, violates Single Responsibility Principle',
          recommendation: 'Extract method into smaller, focused methods',
          effort: 'medium',
          value: 'medium'
        });
      }
    }

    return issues;
  }

  /**
   * Detect SOQL in loops (Salesforce-specific anti-pattern)
   */
  detectSOQLInLoops(code) {
    const locations = [];
    let count = 0;

    // Find loop blocks
    const loopRegex = /\b(for|while)\s*\([^)]+\)\s*\{/g;
    let loopMatch;

    while ((loopMatch = loopRegex.exec(code)) !== null) {
      const loopStart = loopMatch.index;

      // Find matching closing brace
      let braceCount = 1;
      let loopEnd = loopStart + loopMatch[0].length;

      for (let i = loopEnd; i < code.length && braceCount > 0; i++) {
        if (code[i] === '{') braceCount++;
        if (code[i] === '}') braceCount--;
        if (braceCount === 0) {
          loopEnd = i;
          break;
        }
      }

      const loopBody = code.substring(loopStart, loopEnd);

      // Check for SOQL in loop body
      const soqlPattern = /\[SELECT\s+.+?\]/gi;
      const soqlMatches = loopBody.match(soqlPattern);

      if (soqlMatches) {
        count += soqlMatches.length;
        locations.push({
          loopType: loopMatch[1],
          soqlCount: soqlMatches.length,
          line: this.getLineNumber(code, loopStart)
        });
      }
    }

    return { count, locations };
  }

  /**
   * Detect missing CRUD/FLS checks (Salesforce AppExchange requirement)
   */
  detectMissingCRUDFLS(code) {
    const soqlMatches = code.match(/\[SELECT\s+.+?\]/gi) || [];
    const dmlMatches = code.match(/\b(insert|update|delete|upsert)\s+/gi) || [];

    const hasSOQL = soqlMatches.length > 0;
    const hasDML = dmlMatches.length > 0;

    // Check for security enforcement
    const hasUserMode = /WITH\s+USER_MODE/i.test(code);
    const hasSecurityEnforced = /WITH\s+SECURITY_ENFORCED/i.test(code);
    const hasStripInaccessible = /Security\.stripInaccessible/i.test(code);
    const hasSchemaDescribe = /Schema\..*?\.isAccessible|isCreateable|isUpdateable|isDeletable/i.test(code);

    const hasCRUDCheck = hasUserMode || hasSecurityEnforced || hasStripInaccessible || hasSchemaDescribe;

    return {
      hasSOQL,
      hasDML,
      soqlCount: soqlMatches.length,
      dmlCount: dmlMatches.length,
      hasCRUDCheck,
      hasUserMode,
      hasSecurityEnforced,
      hasStripInaccessible,
      hasSchemaDescribe
    };
  }

  /**
   * Analyze validation rule for technical debt
   */
  analyzeValidationRule(rule) {
    const issues = [];
    const formula = rule.errorConditionFormula || '';
    const ruleName = rule.validationName || 'Unknown';

    // 1. Check formula complexity
    const complexity = rule.complexity || this.analyzeFormulaComplexity(formula);

    if (complexity.score > this.thresholds.validationRule.complexityHigh) {
      issues.push({
        severity: 'medium',
        priority: 'medium',
        category: 'validation-complexity',
        component: ruleName,
        componentType: 'ValidationRule',
        debtType: 'complex-validation-formula',
        description: `Validation rule has high complexity score: ${complexity.score}`,
        metrics: {
          complexityScore: complexity.score,
          logicalOperators: complexity.factors.filter(f => f.includes('logical')).length,
          nestingDepth: complexity.factors.filter(f => f.includes('nesting')).length
        },
        impact: 'Difficult to maintain and test, slows down record saves',
        recommendation: 'Simplify formula logic, consider splitting into multiple rules or using Flow',
        effort: 'medium',
        value: 'medium'
      });
    }

    // 2. Check formula length (approaching Salesforce limits)
    const charCount = formula.length;
    if (charCount > this.thresholds.validationRule.charLimitWarning) {
      issues.push({
        severity: 'medium',
        priority: 'low',
        category: 'validation-complexity',
        component: ruleName,
        componentType: 'ValidationRule',
        debtType: 'long-validation-formula',
        description: `Validation formula has ${charCount} characters (Warning >2000)`,
        metrics: {
          charCount: charCount,
          threshold: this.thresholds.validationRule.charLimitWarning
        },
        impact: 'Approaching maintainability limits, difficult to debug',
        recommendation: 'Refactor formula, extract logic to helper formula fields',
        effort: 'low',
        value: 'low'
      });
    }

    return issues;
  }

  /**
   * Analyze formula complexity (similar to validation rules)
   */
  analyzeFormulaComplexity(formula) {
    let score = 0;
    const factors = [];

    // Count logical operators
    const andCount = (formula.match(/\bAND\b/gi) || []).length;
    const orCount = (formula.match(/\bOR\b/gi) || []).length;
    score += (andCount + orCount) * 2;
    if (andCount + orCount > 0) {
      factors.push(`${andCount + orCount} logical operators`);
    }

    // Count nesting depth
    const nestingDepth = this.getFormulaNestingDepth(formula);
    score += nestingDepth * 3;
    if (nestingDepth > 1) {
      factors.push(`${nestingDepth} levels of nesting`);
    }

    // Count function calls
    const functionCalls = (formula.match(/\b[A-Z]+\s*\(/g) || []).length;
    score += functionCalls;
    if (functionCalls > 5) {
      factors.push(`${functionCalls} function calls`);
    }

    return { score, factors };
  }

  /**
   * Get formula nesting depth (parentheses)
   */
  getFormulaNestingDepth(formula) {
    let maxDepth = 0;
    let currentDepth = 0;

    for (let i = 0; i < formula.length; i++) {
      if (formula[i] === '(') {
        currentDepth++;
        if (currentDepth > maxDepth) {
          maxDepth = currentDepth;
        }
      } else if (formula[i] === ')') {
        currentDepth--;
      }
    }

    return maxDepth;
  }

  /**
   * Analyze Flow for technical debt
   */
  analyzeFlow(flow) {
    const issues = [];
    const flowName = flow.apiName || 'Unknown';
    const elements = flow.elements || {};

    // 1. Check total element count
    const totalElements = elements.totalElements || 0;
    if (totalElements > this.thresholds.flow.elementCountHigh) {
      issues.push({
        severity: 'medium',
        priority: 'medium',
        category: 'flow-complexity',
        component: flowName,
        componentType: 'Flow',
        debtType: 'complex-flow',
        description: `Flow has ${totalElements} elements (High >50)`,
        metrics: {
          elementCount: totalElements,
          threshold: this.thresholds.flow.elementCountHigh,
          breakdown: elements
        },
        impact: 'Complex flows are difficult to maintain and debug',
        recommendation: 'Consider breaking into subflows, simplify decision logic',
        effort: 'high',
        value: 'medium'
      });
    }

    // 2. Check loop count
    const loopCount = elements.loops || 0;
    if (loopCount > this.thresholds.flow.loopCountHigh) {
      issues.push({
        severity: 'medium',
        priority: 'medium',
        category: 'flow-performance',
        component: flowName,
        componentType: 'Flow',
        debtType: 'excessive-loops',
        description: `Flow has ${loopCount} loops (High >3) - Performance risk`,
        metrics: {
          loopCount: loopCount,
          threshold: this.thresholds.flow.loopCountHigh
        },
        impact: 'Multiple loops can cause performance issues and governor limit violations',
        recommendation: 'Optimize loop logic, use collection-based operations',
        effort: 'medium',
        value: 'high'
      });
    }

    return issues;
  }

  /**
   * Helper: Remove strings and comments from code
   */
  removeStringsAndComments(code) {
    // Remove single-line comments
    let cleaned = code.replace(/\/\/.*$/gm, '');

    // Remove multi-line comments
    cleaned = cleaned.replace(/\/\*[\s\S]*?\*\//g, '');

    // Remove string literals
    cleaned = cleaned.replace(/'[^']*'/g, '');
    cleaned = cleaned.replace(/"[^"]*"/g, '');

    return cleaned;
  }

  /**
   * Helper: Get line number from string index
   */
  getLineNumber(code, index) {
    return code.substring(0, index).split('\n').length;
  }

  /**
   * Calculate technical debt score for a component
   */
  calculateDebtScore(issues) {
    let score = 0;

    for (const issue of issues) {
      switch (issue.severity) {
        case 'critical':
          score += 25;
          break;
        case 'high':
          score += 15;
          break;
        case 'medium':
          score += 10;
          break;
        case 'low':
          score += 5;
          break;
      }
    }

    return Math.min(score, 100); // Cap at 100
  }
}
