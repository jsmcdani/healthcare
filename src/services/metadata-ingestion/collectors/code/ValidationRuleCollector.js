/**
 * ValidationRuleCollector - Collects Validation Rules via Tooling API
 *
 * Two-phase collection for speed AND complete data:
 * 1. Bulk query to get all validation rule IDs (fast)
 * 2. Parallel batched queries with Metadata field to get formulas
 *
 * Extracts field references for graph edge building.
 */
import { ToolingAPICollector } from '../base/ToolingAPICollector.js';

export class ValidationRuleCollector extends ToolingAPICollector {
  get name() { return 'ValidationRuleCollector'; }
  get metadataType() { return 'ValidationRule'; }
  get collectionName() { return 'validation_rules'; }

  // Bulk query just gets IDs and basic info
  get query() {
    return `
      SELECT Id, ValidationName, Active, Description,
             EntityDefinition.QualifiedApiName
      FROM ValidationRule
    `;
  }

  /**
   * Override collect to use two-phase approach:
   * 1. Get all IDs via bulk query
   * 2. Fetch Metadata field in parallel batches
   */
  async collect(orgId, options = {}) {
    const BATCH_SIZE = 10; // Concurrent requests

    // Phase 1: Get all validation rule IDs (fast bulk query)
    this.logger.info(`[${this.name}] Phase 1: Fetching all validation rule IDs...`);
    const bulkResult = await this.orchestrator.salesforceService.toolingQueryAsIntegration(
      this.query,
      orgId
    );

    if (!bulkResult?.records?.length) {
      this.logger.info(`[${this.name}] No validation rules found`);
      return [];
    }

    const rules = bulkResult.records;
    this.logger.info(`[${this.name}] Found ${rules.length} validation rules, fetching formulas in parallel...`);

    // Phase 2: Fetch Metadata field in parallel batches
    const enrichedRules = [];

    for (let i = 0; i < rules.length; i += BATCH_SIZE) {
      const batch = rules.slice(i, i + BATCH_SIZE);

      // Process batch in parallel
      const batchPromises = batch.map(async (rule) => {
        try {
          // Query single rule with Metadata field
          const detailQuery = `
            SELECT Id, ValidationName, Active, Description,
                   EntityDefinition.QualifiedApiName, Metadata
            FROM ValidationRule
            WHERE Id = '${rule.Id}'
          `;

          const detailResult = await this.orchestrator.salesforceService.toolingQueryAsIntegration(
            detailQuery,
            orgId
          );

          if (detailResult?.records?.[0]) {
            return detailResult.records[0];
          }
          return rule; // Fallback to basic info if detail query fails
        } catch (err) {
          this.logger.warn(`[${this.name}] Failed to get metadata for ${rule.ValidationName}: ${err.message}`);
          return rule; // Return basic info on error
        }
      });

      const batchResults = await Promise.all(batchPromises);
      enrichedRules.push(...batchResults);

      // Progress logging every 50 rules
      if ((i + BATCH_SIZE) % 50 === 0 || i + BATCH_SIZE >= rules.length) {
        this.logger.info(`[${this.name}] Processed ${Math.min(i + BATCH_SIZE, rules.length)}/${rules.length} rules`);
      }
    }

    return enrichedRules;
  }

  async transform(items, orgId, snapshotId) {
    return items.map(rule => {
      const objectName = rule.EntityDefinition?.QualifiedApiName;
      const formula = rule.Metadata?.errorConditionFormula;

      return {
        Id: rule.Id,
        fullName: `${objectName}.${rule.ValidationName}`,
        name: rule.ValidationName,
        objectName: objectName,
        active: rule.Active,
        description: rule.Description,
        errorConditionFormula: formula,
        errorMessage: rule.Metadata?.errorMessage,
        errorDisplayField: rule.Metadata?.errorDisplayField,
        fieldReferences: this.extractFieldReferences(objectName, formula, rule.Metadata?.errorDisplayField)
      };
    });
  }

  extractFieldReferences(objectName, formula, errorDisplayField) {
    const fields = new Set();

    if (!objectName) return [];

    if (formula) {
      // Custom fields: Field__c
      const customFields = formula.match(/\b[A-Z][a-zA-Z0-9_]*__c\b/g) || [];
      customFields.forEach(f => fields.add(`${objectName}.${f}`));

      // Relationship fields: Object__r.Field__c
      const relMatches = formula.match(/\b([A-Z][a-zA-Z0-9_]*__r)\.([A-Z][a-zA-Z0-9_]*(?:__c)?)\b/g) || [];
      relMatches.forEach(r => fields.add(r));

      // Standard fields in functions: ISBLANK(Status), ISNULL(Email)
      const funcPattern = /(?:ISBLANK|ISNULL|TEXT|VALUE)\s*\(\s*([A-Za-z][a-zA-Z0-9_]*)\s*\)/gi;
      let match;
      while ((match = funcPattern.exec(formula)) !== null) {
        const field = match[1];
        if (!['true', 'false', 'null'].includes(field.toLowerCase())) {
          fields.add(`${objectName}.${field}`);
        }
      }

      // Standard fields referenced directly
      const stdFields = formula.match(/\b(Name|Id|Status|Email|Phone|CreatedDate|LastModifiedDate|OwnerId|Type|StageName|Amount|CloseDate|LeadSource|Industry|Rating)\b/g) || [];
      stdFields.forEach(f => fields.add(`${objectName}.${f}`));

      // Field references like $RecordType.Name or RecordType.Name
      const recordTypeRefs = formula.match(/\$?RecordType\.\w+/g) || [];
      recordTypeRefs.forEach(r => fields.add(`${objectName}.${r.replace('$', '')}`));
    }

    // Error display field
    if (errorDisplayField) {
      fields.add(`${objectName}.${errorDisplayField}`);
    }

    return Array.from(fields);
  }
}
