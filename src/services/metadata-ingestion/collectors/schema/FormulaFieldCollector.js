/**
 * FormulaFieldCollector - Collects Formula Fields and their dependencies
 *
 * Creates FORMULA_DEPENDS edges for cascade analysis:
 * "If I delete Field A, what formulas break?"
 *
 * Uses Metadata API to list fields, then reads formula content.
 */
import { BaseCollector } from '../base/BaseCollector.js';

export class FormulaFieldCollector extends BaseCollector {
  get name() { return 'FormulaFieldCollector'; }
  get metadataType() { return 'FormulaField'; }
  get collectionName() { return 'formula_fields'; }

  async collect(orgId, options = {}) {
    this.logger.info(`[${this.name}] Collecting formula fields via Metadata API...`);

    try {
      const { connection } = await this.orchestrator.salesforceService.getIntegrationToken(orgId);

      // List all custom fields
      const fieldList = await connection.metadata.list([{ type: 'CustomField' }], '60.0');
      const allFields = Array.isArray(fieldList) ? fieldList : (fieldList ? [fieldList] : []);

      this.logger.info(`[${this.name}] Found ${allFields.length} custom fields, reading metadata...`);

      // Read field metadata in batches to get formula content
      const formulaFields = [];
      const BATCH_SIZE = 10; // Metadata API limit
      const fieldNames = allFields.map(f => f.fullName);

      for (let i = 0; i < fieldNames.length; i += BATCH_SIZE) {
        const batch = fieldNames.slice(i, i + BATCH_SIZE);

        try {
          const metadata = await connection.metadata.read('CustomField', batch);
          const items = Array.isArray(metadata) ? metadata : (metadata ? [metadata] : []);

          for (const field of items) {
            // Check if it's a formula field
            if (field.formula) {
              formulaFields.push({
                fullName: field.fullName,
                label: field.label,
                type: field.type,
                formula: field.formula,
                formulaTreatBlanksAs: field.formulaTreatBlanksAs
              });
            }
          }
        } catch (e) {
          // Some fields may fail, continue
        }

        // Progress every 100 batches
        if ((i + BATCH_SIZE) % 1000 === 0) {
          this.logger.info(`[${this.name}] Processed ${i + BATCH_SIZE}/${fieldNames.length} fields, found ${formulaFields.length} formulas`);
        }
      }

      this.logger.info(`[${this.name}] Found ${formulaFields.length} formula fields`);
      return formulaFields;
    } catch (error) {
      this.logger.error(`[${this.name}] Collection failed:`, error.message);
      return [];
    }
  }

  async transform(items, orgId, snapshotId) {
    return items.map(field => {
      // fullName is like "Account.MyField__c"
      const [objectName, fieldName] = field.fullName.includes('.')
        ? field.fullName.split('.')
        : ['Unknown', field.fullName];

      const refs = this.parseFormulaReferences(field.formula, objectName);

      return {
        fullName: field.fullName,
        name: fieldName,
        objectName,
        label: field.label,
        dataType: field.type,
        formula: field.formula,
        dependsOn: refs,
        fieldReferences: refs
      };
    });
  }

  /**
   * Parse formula expression to extract field references
   */
  parseFormulaReferences(formula, objectName) {
    if (!formula || !objectName) return [];

    const fields = new Set();

    // Custom fields: Field__c (not part of relationship)
    const customPattern = /(?<![A-Za-z0-9_.])\b([A-Z][a-zA-Z0-9_]*__c)\b/g;
    let match;
    while ((match = customPattern.exec(formula)) !== null) {
      fields.add(`${objectName}.${match[1]}`);
    }

    // Relationship traversals: Account.Name, Owner.Email, MyLookup__r.Field__c
    const relPattern = /\b([A-Z][a-zA-Z0-9_]*(?:__r)?)\.(Name|Id|Email|Phone|Title|FirstName|LastName|[A-Z][a-zA-Z0-9_]*__c|[A-Z][a-zA-Z0-9_]*)\b/g;
    while ((match = relPattern.exec(formula)) !== null) {
      const rel = match[1].replace('__r', '');
      fields.add(`${rel}.${match[2]}`);
    }

    // Standard fields in functions: ISBLANK(Status), TEXT(StageName)
    const funcPattern = /(?:ISBLANK|ISNULL|TEXT|VALUE|ISPICKVAL|LEN|LOWER|UPPER)\s*\(\s*([A-Za-z][a-zA-Z0-9_]*)\s*[,)]/gi;
    while ((match = funcPattern.exec(formula)) !== null) {
      const field = match[1];
      const reserved = ['true', 'false', 'null', 'AND', 'OR', 'NOT', 'IF', 'CASE', 'TODAY', 'NOW', 'YEAR', 'MONTH', 'DAY'];
      if (!reserved.includes(field.toUpperCase())) {
        fields.add(`${objectName}.${field}`);
      }
    }

    // Direct standard field references (common ones)
    const stdFields = ['Name', 'Id', 'Status', 'StageName', 'Amount', 'CloseDate', 'Type',
                       'Email', 'Phone', 'CreatedDate', 'LastModifiedDate', 'OwnerId',
                       'Description', 'Industry', 'Rating', 'LeadSource', 'Website'];
    for (const std of stdFields) {
      // Match standalone field (not part of relationship)
      const stdRegex = new RegExp(`(?<![A-Za-z0-9_.])${std}(?![A-Za-z0-9_])`, 'g');
      if (stdRegex.test(formula)) {
        fields.add(`${objectName}.${std}`);
      }
    }

    return Array.from(fields);
  }

  getEdgeType() {
    return 'FORMULA_DEPENDS';
  }
}
