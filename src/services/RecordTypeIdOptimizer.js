/**
 * RecordTypeIdOptimizer - Transform hardcoded RecordTypeIds to portable DeveloperName references
 *
 * Problem: Flows with hardcoded RecordTypeIds (012...) break when deployed across orgs
 * because RecordType IDs are org-specific.
 *
 * Solution: Transform the Flow XML before deployment:
 * 1. Decision conditions on $Record.RecordTypeId → use $RecordType.<Object>.DeveloperName formula
 * 2. Get Records filters on RecordTypeId → use RecordType.DeveloperName relationship
 *
 * This makes Flows portable across sandboxes and production orgs.
 */

import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class RecordTypeIdOptimizer {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('RecordTypeIdOptimizer');
    this.salesforceService = null;
    this.cache = null;

    // Cache for RecordType lookups (Id -> {SObjectType, DeveloperName})
    this.recordTypeCache = new Map();
  }

  async initialize() {
    this.logger.info('Initializing RecordTypeIdOptimizer');
    this.salesforceService = this.orchestrator?.salesforceService;
    this.cache = this.orchestrator?.cache;
  }

  /**
   * Analyze Flow XML for hardcoded RecordTypeIds
   * Returns list of findings without making changes
   */
  async analyzeFlow(orgId, flowXml) {
    const findings = [];

    if (!flowXml) {
      return { findings, count: 0 };
    }

    // Pattern: 15 or 18 char ID starting with 012 (RecordType key prefix)
    const recordTypeIdPattern = /012[a-zA-Z0-9]{12,15}/g;

    // Find all hardcoded RecordTypeIds
    const matches = flowXml.match(recordTypeIdPattern) || [];
    const uniqueIds = [...new Set(matches)];

    if (uniqueIds.length === 0) {
      return { findings, count: 0, message: 'No hardcoded RecordTypeIds found' };
    }

    // Resolve each RecordTypeId to DeveloperName
    const recordTypes = await this.resolveRecordTypeIds(orgId, uniqueIds);

    // Find specific locations in XML
    // Case 1: Decision conditions on $Record.RecordTypeId
    const decisionPattern = /<conditions>[\s\S]*?<leftValueReference>\$Record\.RecordTypeId<\/leftValueReference>[\s\S]*?<rightValue>(012[a-zA-Z0-9]{12,15})<\/rightValue>[\s\S]*?<\/conditions>/g;
    let match;
    while ((match = decisionPattern.exec(flowXml)) !== null) {
      const id = match[1];
      const rt = recordTypes.get(id);
      findings.push({
        type: 'decision_condition',
        location: 'Decision rule condition',
        hardcodedId: id,
        resolvedTo: rt ? `${rt.SObjectType}.${rt.DeveloperName}` : 'Unknown',
        fix: rt ? `Use formula: $RecordType.${rt.SObjectType}.DeveloperName = "${rt.DeveloperName}"` : 'Cannot resolve - RecordType not found',
        canAutoFix: !!rt
      });
    }

    // Case 2: Get Records filters on RecordTypeId
    const filterPattern = /<field>RecordTypeId<\/field>[\s\S]*?<operator>(\w+)<\/operator>[\s\S]*?<value>(012[a-zA-Z0-9]{12,15})<\/value>/g;
    while ((match = filterPattern.exec(flowXml)) !== null) {
      const operator = match[1];
      const id = match[2];
      const rt = recordTypes.get(id);
      findings.push({
        type: 'get_records_filter',
        location: 'Get Records filter',
        hardcodedId: id,
        operator,
        resolvedTo: rt ? `${rt.SObjectType}.${rt.DeveloperName}` : 'Unknown',
        fix: rt ? `Change field to RecordType.DeveloperName, value to "${rt.DeveloperName}"` : 'Cannot resolve - RecordType not found',
        canAutoFix: !!rt
      });
    }

    // Case 3: Assignment with RecordTypeId
    const assignmentPattern = /<field>RecordTypeId<\/field>[\s\S]*?<value>[\s\S]*?<stringValue>(012[a-zA-Z0-9]{12,15})<\/stringValue>/g;
    while ((match = assignmentPattern.exec(flowXml)) !== null) {
      const id = match[1];
      const rt = recordTypes.get(id);
      findings.push({
        type: 'assignment',
        location: 'Field assignment',
        hardcodedId: id,
        resolvedTo: rt ? `${rt.SObjectType}.${rt.DeveloperName}` : 'Unknown',
        fix: rt ? `Use formula resource with $RecordType.${rt.SObjectType}.${rt.DeveloperName}.Id` : 'Cannot resolve',
        canAutoFix: false // Assignments need formula resources, more complex
      });
    }

    return {
      findings,
      count: findings.length,
      uniqueRecordTypeIds: uniqueIds.length,
      autoFixableCount: findings.filter(f => f.canAutoFix).length,
      recordTypes: Object.fromEntries(recordTypes)
    };
  }

  /**
   * Optimize Flow XML by replacing hardcoded RecordTypeIds with portable references
   * Returns transformed XML and change log
   */
  async optimizeFlow(orgId, flowXml, options = {}) {
    const { dryRun = false } = options;

    if (!flowXml) {
      throw new AppError('Flow XML is required', 400);
    }

    // First analyze to find all issues
    const analysis = await this.analyzeFlow(orgId, flowXml);

    if (analysis.count === 0) {
      return {
        success: true,
        changed: false,
        originalXml: flowXml,
        optimizedXml: flowXml,
        changes: [],
        message: 'No hardcoded RecordTypeIds found - no changes needed'
      };
    }

    const changes = [];
    let optimizedXml = flowXml;

    // Get all RecordTypes we need
    const uniqueIds = [...new Set(analysis.findings.map(f => f.hardcodedId))];
    const recordTypes = await this.resolveRecordTypeIds(orgId, uniqueIds);

    // Apply transformations
    // Transform 1: Decision conditions on $Record.RecordTypeId
    optimizedXml = this.transformDecisionConditions(optimizedXml, recordTypes, changes);

    // Transform 2: Get Records filters on RecordTypeId
    optimizedXml = this.transformGetRecordsFilters(optimizedXml, recordTypes, changes);

    if (dryRun) {
      return {
        success: true,
        changed: changes.length > 0,
        dryRun: true,
        originalXml: flowXml,
        optimizedXml,
        changes,
        analysis,
        message: `Dry run: ${changes.length} changes would be made`
      };
    }

    // Store transformation log
    await this.storeTransformationLog(orgId, {
      timestamp: new Date().toISOString(),
      changesCount: changes.length,
      changes,
      analysis
    });

    return {
      success: true,
      changed: changes.length > 0,
      originalXml: flowXml,
      optimizedXml,
      changes,
      analysis,
      message: `Applied ${changes.length} optimizations to remove hardcoded RecordTypeIds`
    };
  }

  /**
   * Transform Decision conditions that use $Record.RecordTypeId
   * Before: <conditions> with leftValueReference=$Record.RecordTypeId and rightValue=012xxx
   * After: <conditionFormula>$RecordType.Object.DeveloperName = "DevName"</conditionFormula>
   */
  transformDecisionConditions(xml, recordTypes, changes) {
    // Match entire rule block that has RecordTypeId condition
    const rulePattern = /(<rules>[\s\S]*?<conditions>[\s\S]*?<leftValueReference>\$Record\.RecordTypeId<\/leftValueReference>[\s\S]*?<operator>(\w+)<\/operator>[\s\S]*?<rightValue>(012[a-zA-Z0-9]{12,15})<\/rightValue>[\s\S]*?<\/conditions>)([\s\S]*?<\/rules>)/g;

    return xml.replace(rulePattern, (match, conditionsPart, operator, recordTypeId, restOfRule) => {
      const rt = recordTypes.get(recordTypeId);
      if (!rt) {
        this.logger.warn(`Could not resolve RecordTypeId: ${recordTypeId}`);
        return match; // Keep original if can't resolve
      }

      // Build the formula based on operator
      let formula;
      if (operator === 'EqualTo' || operator === 'equals') {
        formula = `$RecordType.${rt.SObjectType}.DeveloperName = "${rt.DeveloperName}"`;
      } else if (operator === 'NotEqualTo' || operator === 'notEquals') {
        formula = `$RecordType.${rt.SObjectType}.DeveloperName != "${rt.DeveloperName}"`;
      } else {
        this.logger.warn(`Unsupported operator for RecordType condition: ${operator}`);
        return match;
      }

      // Extract the rule opening tag and other content before conditions
      const ruleOpenMatch = match.match(/(<rules>[\s\S]*?)(<conditions>)/);
      if (!ruleOpenMatch) return match;

      const ruleStart = ruleOpenMatch[1];

      // Build new rule with conditionFormula instead of conditions
      const newRule = `${ruleStart}<conditionLogic>and</conditionLogic>
        <conditionFormula>${formula}</conditionFormula>${restOfRule}`;

      changes.push({
        type: 'decision_condition_to_formula',
        before: `$Record.RecordTypeId ${operator} ${recordTypeId}`,
        after: formula,
        recordType: {
          id: recordTypeId,
          sObjectType: rt.SObjectType,
          developerName: rt.DeveloperName
        }
      });

      return newRule;
    });
  }

  /**
   * Transform Get Records filters that use RecordTypeId
   * Before: <field>RecordTypeId</field> <value>012xxx</value>
   * After: <field>RecordType.DeveloperName</field> <value>DevName</value>
   */
  transformGetRecordsFilters(xml, recordTypes, changes) {
    // Match filter conditions with RecordTypeId field
    const filterPattern = /(<field>)RecordTypeId(<\/field>[\s\S]*?<operator>\w+<\/operator>[\s\S]*?<value>)(012[a-zA-Z0-9]{12,15})(<\/value>)/g;

    return xml.replace(filterPattern, (match, fieldOpen, middle, recordTypeId, valueClose) => {
      const rt = recordTypes.get(recordTypeId);
      if (!rt) {
        this.logger.warn(`Could not resolve RecordTypeId: ${recordTypeId}`);
        return match;
      }

      changes.push({
        type: 'get_records_filter',
        before: `RecordTypeId = ${recordTypeId}`,
        after: `RecordType.DeveloperName = ${rt.DeveloperName}`,
        recordType: {
          id: recordTypeId,
          sObjectType: rt.SObjectType,
          developerName: rt.DeveloperName
        }
      });

      return `${fieldOpen}RecordType.DeveloperName${middle}${rt.DeveloperName}${valueClose}`;
    });
  }

  /**
   * Resolve RecordType IDs to SObjectType and DeveloperName
   */
  async resolveRecordTypeIds(orgId, ids) {
    const results = new Map();

    // Filter out IDs we already have cached
    const uncachedIds = ids.filter(id => !this.recordTypeCache.has(id));

    if (uncachedIds.length > 0) {
      try {
        // Query Salesforce for RecordType info
        const idList = uncachedIds.map(id => `'${id}'`).join(',');
        const query = `SELECT Id, SObjectType, DeveloperName, Name FROM RecordType WHERE Id IN (${idList})`;

        const salesforceContext = { orgId };
        const result = await this.salesforceService.query(query, salesforceContext);

        if (result?.records) {
          for (const rt of result.records) {
            const rtInfo = {
              Id: rt.Id,
              SObjectType: rt.SObjectType,
              DeveloperName: rt.DeveloperName,
              Name: rt.Name
            };
            this.recordTypeCache.set(rt.Id, rtInfo);
            // Also cache 15-char version
            if (rt.Id.length === 18) {
              this.recordTypeCache.set(rt.Id.substring(0, 15), rtInfo);
            }
          }
        }
      } catch (error) {
        this.logger.error('Failed to query RecordTypes:', error);
      }
    }

    // Build results from cache
    for (const id of ids) {
      const rt = this.recordTypeCache.get(id) || this.recordTypeCache.get(id.substring(0, 15));
      if (rt) {
        results.set(id, rt);
      }
    }

    return results;
  }

  /**
   * Store transformation log for auditing
   */
  async storeTransformationLog(orgId, log) {
    if (this.orchestrator?.arango) {
      try {
        const doc = {
          _key: `rt_opt_${Date.now()}`,
          type: 'recordtype_optimization',
          orgId,
          ...log
        };
        await this.orchestrator.arango.saveOrgDocument(orgId, 'flow_transformations', doc);
      } catch (error) {
        this.logger.warn('Failed to store transformation log:', error);
      }
    }
  }

  /**
   * Batch analyze all flows in an org for hardcoded RecordTypeIds
   * Scans the JSON structure (not XML) since flows are stored as JSON
   */
  async analyzeAllFlows(orgId) {
    const results = {
      totalFlows: 0,
      flowsWithIssues: 0,
      totalIssues: 0,
      byFlow: []
    };

    try {
      // Get all flows from database - scan JSON structure for 012 IDs
      const collectionName = `org_${orgId}_flows`;
      const query = `
        FOR f IN @@collection
        FILTER f.processType == 'AutoLaunchedFlow'
        RETURN f
      `;

      const cursor = await this.orchestrator.arango.db.query(query, {
        '@collection': collectionName
      });
      const flows = await cursor.all();

      results.totalFlows = flows.length;

      for (const flow of flows) {
        const analysis = this.analyzeFlowJson(orgId, flow);
        if (analysis.count > 0) {
          results.flowsWithIssues++;
          results.totalIssues += analysis.count;
          results.byFlow.push({
            apiName: flow.fullName || flow.apiName,
            label: flow.label,
            triggerObject: flow.triggerObject,
            issueCount: analysis.count,
            findings: analysis.findings
          });
        }
      }

      // Sort by issue count descending
      results.byFlow.sort((a, b) => b.issueCount - a.issueCount);

    } catch (error) {
      this.logger.error('Failed to analyze all flows:', error);
      throw error;
    }

    return results;
  }

  /**
   * Analyze a Flow JSON structure for hardcoded RecordTypeIds
   * Looks in decisions, assignments, recordLookups, etc.
   */
  analyzeFlowJson(orgId, flow) {
    const findings = [];
    const recordTypeIdPattern = /^012[a-zA-Z0-9]{12,15}$/;

    // Helper to recursively find 012 IDs in any object/array
    const scanForRecordTypeIds = (obj, path = '') => {
      if (!obj) return;

      if (typeof obj === 'string') {
        if (recordTypeIdPattern.test(obj)) {
          findings.push({
            type: 'hardcoded_id',
            location: path,
            hardcodedId: obj,
            fix: 'Replace with $RecordType.Object.DeveloperName formula or RecordType.DeveloperName lookup'
          });
        }
        return;
      }

      if (Array.isArray(obj)) {
        obj.forEach((item, idx) => scanForRecordTypeIds(item, `${path}[${idx}]`));
        return;
      }

      if (typeof obj === 'object') {
        for (const [key, value] of Object.entries(obj)) {
          scanForRecordTypeIds(value, path ? `${path}.${key}` : key);
        }
      }
    };

    // Scan key areas where RecordTypeIds commonly appear
    const areasToScan = [
      { name: 'decisions', data: flow.decisions },
      { name: 'assignments', data: flow.assignments },
      { name: 'recordLookups', data: flow.recordLookups },
      { name: 'recordCreates', data: flow.recordCreates },
      { name: 'recordUpdates', data: flow.recordUpdates },
      { name: 'formulas', data: flow.formulas },
      { name: 'constants', data: flow.constants },
      { name: 'variables', data: flow.variables }
    ];

    for (const area of areasToScan) {
      if (area.data) {
        scanForRecordTypeIds(area.data, area.name);
      }
    }

    // Also check the start conditions if present
    if (flow.start?.filters) {
      scanForRecordTypeIds(flow.start.filters, 'start.filters');
    }

    return {
      findings,
      count: findings.length,
      uniqueRecordTypeIds: [...new Set(findings.map(f => f.hardcodedId))].length
    };
  }
}

export default RecordTypeIdOptimizer;
