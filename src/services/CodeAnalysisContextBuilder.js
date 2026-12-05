// src/services/CodeAnalysisContextBuilder.js
//
// PURPOSE: Extract structural context for LLM analysis - NO severity judgments
// The LLM makes all severity decisions based on this context + Salesforce best practices
//
// This replaces the hardcoded severity logic in CodeQualityTechnicalDebtAnalyzer.js

import { Logger } from '../utils/logger.js';

/**
 * CodeAnalysisContextBuilder
 *
 * Extracts structural information from Flows and Apex code to provide
 * rich context for LLM-driven severity analysis.
 *
 * DOES:
 *   - Extract raw metrics (counts, sizes, depths)
 *   - Map what's inside loops (critical for governor limit analysis)
 *   - Identify collection sources (bounded vs unbounded)
 *   - Gather org context (other automations, data volumes)
 *
 * DOES NOT:
 *   - Assign severity levels (LLM does this)
 *   - Apply arbitrary thresholds (LLM decides what's "too many")
 *   - Pre-judge issues (LLM determines if something is problematic)
 */
export class CodeAnalysisContextBuilder {
  constructor(orchestrator) {
    this.logger = new Logger('CodeAnalysisContextBuilder');
    this.orchestrator = orchestrator;
  }

  // ============================================================
  // FLOW CONTEXT BUILDING
  // ============================================================

  /**
   * Build complete context for Flow analysis
   * Returns structured data for LLM to make severity decisions
   */
  async buildFlowContext(flowXml, flowMetadata, orgId) {
    const context = {
      // Raw metrics - just counts, no judgments
      metrics: this.extractFlowMetrics(flowMetadata),

      // Critical: What operations are inside loops?
      loopAnalysis: this.analyzeFlowLoops(flowMetadata),

      // DML and SOQL locations
      dataOperations: this.extractDataOperations(flowMetadata),

      // Decision complexity
      decisionStructure: this.extractDecisionStructure(flowMetadata),

      // Org context - what else competes for governor limits?
      orgContext: await this.getOrgContext(orgId, flowMetadata?.triggerObject),

      // The actual XML for LLM to read
      flowXml: flowXml
    };

    return context;
  }

  /**
   * Extract raw metrics - counts only, no severity
   */
  extractFlowMetrics(metadata) {
    if (!metadata?.Metadata?.elements) {
      return { totalElements: 0, byType: {} };
    }

    const elements = metadata.Metadata.elements;
    const byType = {};

    for (const el of elements) {
      const type = el.elementType || 'Unknown';
      byType[type] = (byType[type] || 0) + 1;
    }

    return {
      totalElements: elements.length,
      byType,
      variableCount: metadata.Metadata.variables?.length || 0,
      hasDescription: !!metadata.Metadata.description,
      apiVersion: metadata.Metadata.apiVersion
    };
  }

  /**
   * CRITICAL: Analyze loops and what's inside them
   * This is the key context for governor limit decisions
   */
  analyzeFlowLoops(metadata) {
    if (!metadata?.Metadata?.elements) {
      return { loops: [], hasLoops: false };
    }

    const elements = metadata.Metadata.elements;
    const loops = elements.filter(e => e.elementType === 'Loop');

    if (loops.length === 0) {
      return { loops: [], hasLoops: false };
    }

    // Build element map for traversal
    const elementMap = new Map();
    for (const el of elements) {
      elementMap.set(el.name, el);
    }

    const loopDetails = loops.map(loop => {
      const bodyElements = this.getLoopBodyElements(loop, elementMap);

      return {
        name: loop.name,
        // What collection does this loop iterate over?
        collectionReference: loop.collectionReference || null,
        iterationOrder: loop.iterationOrder || 'Asc',

        // CRITICAL: What operations are INSIDE this loop?
        containedOperations: bodyElements.map(el => ({
          name: el.name,
          type: el.elementType
        })),

        // Flag operation types for easy LLM reference
        containsRecordLookup: bodyElements.some(el =>
          ['Get', 'RecordLookup', 'recordLookups'].includes(el.elementType)
        ),
        containsRecordCreate: bodyElements.some(el =>
          ['Create', 'recordCreates'].includes(el.elementType)
        ),
        containsRecordUpdate: bodyElements.some(el =>
          ['Update', 'recordUpdates'].includes(el.elementType)
        ),
        containsRecordDelete: bodyElements.some(el =>
          ['Delete', 'recordDeletes'].includes(el.elementType)
        ),
        containsSubflow: bodyElements.some(el => el.elementType === 'Subflow'),
        containsApexAction: bodyElements.some(el => el.elementType === 'ActionCall'),
        containsLoop: bodyElements.some(el => el.elementType === 'Loop'), // Nested loop

        // Count of elements in loop body
        bodyElementCount: bodyElements.length
      };
    });

    return {
      loops: loopDetails,
      hasLoops: true,
      loopCount: loops.length,
      // Summary flags for quick LLM reference
      anyLoopHasSOQL: loopDetails.some(l => l.containsRecordLookup),
      anyLoopHasDML: loopDetails.some(l =>
        l.containsRecordCreate || l.containsRecordUpdate || l.containsRecordDelete
      ),
      hasNestedLoops: loopDetails.some(l => l.containsLoop)
    };
  }

  /**
   * Get all elements that execute inside a loop's body
   */
  getLoopBodyElements(loop, elementMap, visited = new Set()) {
    const bodyElements = [];
    const loopName = loop.name;

    // Loop's body starts at nextValueConnector
    const bodyStart = loop.nextValueConnector?.targetReference;
    if (!bodyStart) return bodyElements;

    const queue = [bodyStart];
    visited.add(loopName);

    while (queue.length > 0) {
      const elementName = queue.shift();
      if (!elementName || visited.has(elementName) || elementName === loopName) {
        continue;
      }

      visited.add(elementName);
      const element = elementMap.get(elementName);
      if (!element) continue;

      bodyElements.push(element);

      // Follow all connectors
      const nextRefs = this.getElementConnectors(element);
      for (const ref of nextRefs) {
        if (ref && !visited.has(ref) && ref !== loopName) {
          queue.push(ref);
        }
      }
    }

    return bodyElements;
  }

  /**
   * Get all outgoing connectors from an element
   */
  getElementConnectors(element) {
    const refs = [];

    if (element.connector?.targetReference) {
      refs.push(element.connector.targetReference);
    }
    if (element.defaultConnector?.targetReference) {
      refs.push(element.defaultConnector.targetReference);
    }
    if (element.faultConnector?.targetReference) {
      refs.push(element.faultConnector.targetReference);
    }
    if (element.nextValueConnector?.targetReference) {
      refs.push(element.nextValueConnector.targetReference);
    }
    if (element.noMoreValuesConnector?.targetReference) {
      refs.push(element.noMoreValuesConnector.targetReference);
    }

    // Decision rules
    if (element.rules) {
      for (const rule of element.rules) {
        if (rule.connector?.targetReference) {
          refs.push(rule.connector.targetReference);
        }
      }
    }

    return refs;
  }

  /**
   * Extract all data operations (SOQL/DML) with their locations
   */
  extractDataOperations(metadata) {
    if (!metadata?.Metadata?.elements) {
      return { soql: [], dml: [], totals: { soql: 0, dml: 0 } };
    }

    const elements = metadata.Metadata.elements;

    const soql = elements
      .filter(e => ['Get', 'RecordLookup', 'recordLookups'].includes(e.elementType))
      .map(e => ({
        name: e.name,
        object: e.object || e.objectType || 'Unknown',
        hasFilters: !!(e.filters?.length > 0 || e.filterLogic),
        getFirstRecordOnly: e.getFirstRecordOnly || false
      }));

    const dml = elements
      .filter(e => ['Create', 'Update', 'Delete', 'recordCreates', 'recordUpdates', 'recordDeletes'].includes(e.elementType))
      .map(e => ({
        name: e.name,
        type: e.elementType,
        object: e.object || e.objectType || 'Unknown',
        hasFaultPath: !!e.faultConnector
      }));

    return {
      soql,
      dml,
      totals: {
        soql: soql.length,
        dml: dml.length
      }
    };
  }

  /**
   * Extract decision structure for complexity context
   */
  extractDecisionStructure(metadata) {
    if (!metadata?.Metadata?.elements) {
      return { decisions: [], maxOutcomes: 0, totalOutcomes: 0 };
    }

    const decisions = metadata.Metadata.elements
      .filter(e => e.elementType === 'Decision')
      .map(d => ({
        name: d.name,
        outcomeCount: d.rules?.length || 0,
        hasDefaultOutcome: !!d.defaultConnector
      }));

    const totalOutcomes = decisions.reduce((sum, d) => sum + d.outcomeCount, 0);
    const maxOutcomes = Math.max(0, ...decisions.map(d => d.outcomeCount));

    return {
      decisions,
      decisionCount: decisions.length,
      totalOutcomes,
      maxOutcomes
    };
  }

  // ============================================================
  // APEX CONTEXT BUILDING
  // ============================================================

  /**
   * Build complete context for Apex analysis
   */
  async buildApexContext(apexCode, className, orgId) {
    const context = {
      // Raw metrics
      metrics: this.extractApexMetrics(apexCode),

      // Loop analysis with contents
      loopAnalysis: this.analyzeApexLoops(apexCode),

      // SOQL/DML locations
      dataOperations: this.extractApexDataOperations(apexCode),

      // Method structure
      methodStructure: this.extractMethodStructure(apexCode),

      // Org context
      orgContext: await this.getApexOrgContext(orgId, className),

      // The actual code
      code: apexCode,
      className
    };

    return context;
  }

  /**
   * Extract raw Apex metrics
   */
  extractApexMetrics(code) {
    if (!code) return { lineCount: 0 };

    const lines = code.split('\n');
    const nonEmptyLines = lines.filter(l => l.trim().length > 0);
    const commentLines = lines.filter(l => l.trim().startsWith('//') || l.trim().startsWith('/*'));

    return {
      lineCount: lines.length,
      codeLines: nonEmptyLines.length - commentLines.length,
      commentLines: commentLines.length,
      // Raw counts - let LLM decide if these are concerning
      ifCount: (code.match(/\bif\s*\(/g) || []).length,
      forCount: (code.match(/\bfor\s*\(/g) || []).length,
      whileCount: (code.match(/\bwhile\s*\(/g) || []).length,
      tryCount: (code.match(/\btry\s*\{/g) || []).length,
      catchCount: (code.match(/\bcatch\s*\(/g) || []).length
    };
  }

  /**
   * Analyze Apex loops and what's inside them
   */
  analyzeApexLoops(code) {
    if (!code) return { loops: [], hasLoops: false };

    const loops = [];
    const loopRegex = /\b(for|while)\s*\(([^)]+)\)\s*\{/g;

    let match;
    while ((match = loopRegex.exec(code)) !== null) {
      const loopStart = match.index;
      const loopType = match[1];
      const loopCondition = match[2];

      // Find the loop body
      const bodyStart = loopStart + match[0].length;
      const bodyEnd = this.findMatchingBrace(code, bodyStart - 1);
      const loopBody = code.substring(bodyStart, bodyEnd);

      // Analyze what's in the loop body
      const containsSOQL = /\[SELECT\s+/i.test(loopBody);
      const containsDML = /\b(insert|update|delete|upsert)\s+/i.test(loopBody);
      const containsCallout = /\bHttp\w*\s*\(/i.test(loopBody) || /\.send\s*\(/i.test(loopBody);
      const containsNestedLoop = /\b(for|while)\s*\(/.test(loopBody);

      // Try to determine if loop is bounded
      const isBounded = this.isLoopBounded(loopCondition, loopType);

      loops.push({
        type: loopType,
        condition: loopCondition.substring(0, 100), // Truncate for readability
        lineNumber: this.getLineNumber(code, loopStart),
        containsSOQL,
        containsDML,
        containsCallout,
        containsNestedLoop,
        isBounded,
        bodyLineCount: loopBody.split('\n').length
      });
    }

    return {
      loops,
      hasLoops: loops.length > 0,
      loopCount: loops.length,
      // Summary flags
      anyLoopHasSOQL: loops.some(l => l.containsSOQL),
      anyLoopHasDML: loops.some(l => l.containsDML),
      anyLoopHasCallout: loops.some(l => l.containsCallout),
      hasNestedLoops: loops.some(l => l.containsNestedLoop)
    };
  }

  /**
   * Check if a loop appears to be bounded (safe iteration count)
   */
  isLoopBounded(condition, loopType) {
    // For loops with numeric bounds are typically safe
    if (loopType === 'for') {
      // for (Integer i = 0; i < 5; i++) - bounded
      if (/i\s*<\s*\d+/.test(condition)) return true;
      // for (String s : new List<String>{'a','b','c'}) - bounded
      if (/new\s+List.*\{/.test(condition)) return true;
    }

    // While loops with counters might be bounded
    if (loopType === 'while') {
      if (/\w+\s*<\s*\d+/.test(condition)) return true;
    }

    // Can't determine - let LLM assess based on context
    return null;
  }

  /**
   * Extract SOQL and DML operations from Apex
   */
  extractApexDataOperations(code) {
    if (!code) return { soql: [], dml: [], totals: { soql: 0, dml: 0 } };

    // Find SOQL queries
    const soqlRegex = /\[SELECT\s+([^\]]+)\]/gi;
    const soql = [];
    let soqlMatch;
    while ((soqlMatch = soqlRegex.exec(code)) !== null) {
      const query = soqlMatch[0];
      soql.push({
        query: query.substring(0, 200), // Truncate
        lineNumber: this.getLineNumber(code, soqlMatch.index),
        hasUserMode: /WITH\s+USER_MODE/i.test(query),
        hasSecurityEnforced: /WITH\s+SECURITY_ENFORCED/i.test(query),
        fromObject: this.extractSOQLObject(query)
      });
    }

    // Find DML operations
    const dmlRegex = /\b(insert|update|delete|upsert)\s+(\w+)/gi;
    const dml = [];
    let dmlMatch;
    while ((dmlMatch = dmlRegex.exec(code)) !== null) {
      dml.push({
        operation: dmlMatch[1],
        variable: dmlMatch[2],
        lineNumber: this.getLineNumber(code, dmlMatch.index)
      });
    }

    return {
      soql,
      dml,
      totals: {
        soql: soql.length,
        dml: dml.length
      }
    };
  }

  /**
   * Extract object name from SOQL query
   */
  extractSOQLObject(query) {
    const match = query.match(/FROM\s+(\w+)/i);
    return match ? match[1] : 'Unknown';
  }

  /**
   * Extract method structure from Apex
   */
  extractMethodStructure(code) {
    if (!code) return { methods: [], methodCount: 0 };

    const methodRegex = /(?:public|private|protected|global)\s+(?:static\s+)?(?:override\s+)?(\w+)\s+(\w+)\s*\([^)]*\)/g;
    const methods = [];

    let match;
    while ((match = methodRegex.exec(code)) !== null) {
      const returnType = match[1];
      const methodName = match[2];
      const methodStart = match.index;

      // Find method body length
      const bodyStart = code.indexOf('{', methodStart);
      if (bodyStart === -1) continue;

      const bodyEnd = this.findMatchingBrace(code, bodyStart);
      const methodBody = code.substring(bodyStart, bodyEnd + 1);

      methods.push({
        name: methodName,
        returnType,
        lineNumber: this.getLineNumber(code, methodStart),
        bodyLineCount: methodBody.split('\n').length,
        isTest: methodName.toLowerCase().includes('test') || /@isTest/i.test(code.substring(Math.max(0, methodStart - 50), methodStart))
      });
    }

    return {
      methods,
      methodCount: methods.length,
      testMethodCount: methods.filter(m => m.isTest).length,
      longestMethod: methods.length > 0 ? Math.max(...methods.map(m => m.bodyLineCount)) : 0
    };
  }

  // ============================================================
  // ORG CONTEXT (from ArangoDB)
  // ============================================================

  /**
   * Get org context for Flow analysis
   */
  async getOrgContext(orgId, triggerObject) {
    if (!this.orchestrator?.arango || !orgId) {
      return { available: false };
    }

    try {
      const db = this.orchestrator.arango.db;

      // Get other automations on same object
      const otherAutomations = await this.getAutomationsOnObject(db, orgId, triggerObject);

      // Get estimated record count if available
      const objectInfo = await this.getObjectInfo(db, orgId, triggerObject);

      return {
        available: true,
        triggerObject,
        otherAutomationsOnObject: otherAutomations,
        automationCount: otherAutomations.length,
        objectInfo
      };
    } catch (error) {
      this.logger.warn('Failed to get org context:', error.message);
      return { available: false, error: error.message };
    }
  }

  /**
   * Get other automations on the same object
   */
  async getAutomationsOnObject(db, orgId, objectName) {
    if (!objectName) return [];

    try {
      const query = `
        FOR doc IN org_${orgId}_flows
        FILTER doc.triggerObject == @objectName
        RETURN {
          name: doc.apiName,
          type: 'flow',
          triggerType: doc.triggerType,
          isActive: doc.status == 'Active'
        }
      `;

      const cursor = await db.query(query, { objectName });
      return await cursor.all();
    } catch {
      return [];
    }
  }

  /**
   * Get object info (record counts, etc.)
   */
  async getObjectInfo(db, orgId, objectName) {
    if (!objectName) return null;

    try {
      const query = `
        FOR obj IN org_${orgId}_objects
        FILTER obj.name == @objectName
        RETURN {
          name: obj.name,
          recordCount: obj.recordCount,
          isCustom: obj.custom
        }
      `;

      const cursor = await db.query(query, { objectName });
      const results = await cursor.all();
      return results[0] || null;
    } catch {
      return null;
    }
  }

  /**
   * Get org context for Apex analysis
   */
  async getApexOrgContext(orgId, className) {
    if (!this.orchestrator?.arango || !orgId) {
      return { available: false };
    }

    try {
      const db = this.orchestrator.arango.db;

      // Get class dependencies
      const dependencies = await this.getClassDependencies(db, orgId, className);

      return {
        available: true,
        className,
        dependencies
      };
    } catch (error) {
      return { available: false, error: error.message };
    }
  }

  /**
   * Get class dependencies from graph
   */
  async getClassDependencies(db, orgId, className) {
    try {
      const query = `
        LET classDoc = FIRST(
          FOR c IN org_${orgId}_apex_classes
          FILTER c.name == @className
          RETURN c
        )

        LET outgoing = (
          FOR e IN org_${orgId}_edges
          FILTER e._from == CONCAT('org_${orgId}_apex_classes/', classDoc._key)
          AND e.edgeType == 'REFERENCES'
          RETURN PARSE_IDENTIFIER(e._to).key
        )

        LET incoming = (
          FOR e IN org_${orgId}_edges
          FILTER e._to == CONCAT('org_${orgId}_apex_classes/', classDoc._key)
          AND e.edgeType == 'REFERENCES'
          RETURN PARSE_IDENTIFIER(e._from).key
        )

        RETURN {
          outgoingCount: LENGTH(outgoing),
          incomingCount: LENGTH(incoming),
          totalCoupling: LENGTH(outgoing) + LENGTH(incoming)
        }
      `;

      const cursor = await db.query(query, { className });
      const results = await cursor.all();
      return results[0] || { outgoingCount: 0, incomingCount: 0, totalCoupling: 0 };
    } catch {
      return { outgoingCount: 0, incomingCount: 0, totalCoupling: 0 };
    }
  }

  // ============================================================
  // UTILITIES
  // ============================================================

  /**
   * Find matching closing brace
   */
  findMatchingBrace(code, startIndex) {
    let depth = 0;
    for (let i = startIndex; i < code.length; i++) {
      if (code[i] === '{') depth++;
      if (code[i] === '}') {
        depth--;
        if (depth === 0) return i;
      }
    }
    return code.length;
  }

  /**
   * Get line number from character index
   */
  getLineNumber(code, index) {
    return code.substring(0, index).split('\n').length;
  }
}

export default CodeAnalysisContextBuilder;
