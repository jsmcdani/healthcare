/**
 * ApexClassCollector - Collects Apex Class metadata via Tooling API
 *
 * Two-phase collection for speed AND complete data:
 * 1. Bulk query to get all class IDs (fast)
 * 2. Parallel batched queries with Body field to get code and extract field references
 *
 * Extracts field references for graph edge building.
 */
import { ToolingAPICollector } from '../base/ToolingAPICollector.js';

export class ApexClassCollector extends ToolingAPICollector {
  get name() { return 'ApexClassCollector'; }
  get metadataType() { return 'ApexClass'; }
  get collectionName() { return 'apex_classes'; }

  // Bulk query just gets IDs and basic info
  get query() {
    return `
      SELECT Id, Name, ApiVersion, Status, IsValid, LengthWithoutComments,
             NamespacePrefix, CreatedDate, LastModifiedDate
      FROM ApexClass
      WHERE NamespacePrefix = null
      ORDER BY Name
    `;
  }

  /**
   * Override collect to use two-phase approach:
   * 1. Get all IDs via bulk query
   * 2. Fetch Body field in parallel batches for field extraction
   */
  async collect(orgId, options = {}) {
    const BATCH_SIZE = 5; // Concurrent requests (Body field is expensive)

    // Phase 1: Get all Apex class IDs (fast bulk query)
    this.logger.info(`[${this.name}] Phase 1: Fetching all Apex class IDs...`);
    const bulkResult = await this.orchestrator.salesforceService.toolingQueryAsIntegration(
      this.query,
      orgId
    );

    if (!bulkResult?.records?.length) {
      this.logger.info(`[${this.name}] No Apex classes found`);
      return [];
    }

    const classes = bulkResult.records;
    this.logger.info(`[${this.name}] Found ${classes.length} Apex classes, fetching bodies in parallel...`);

    // Phase 2: Fetch Body field in parallel batches
    const enrichedClasses = [];

    for (let i = 0; i < classes.length; i += BATCH_SIZE) {
      const batch = classes.slice(i, i + BATCH_SIZE);

      // Process batch in parallel
      const batchPromises = batch.map(async (cls) => {
        try {
          // Query single class with Body field
          const detailQuery = `
            SELECT Id, Name, ApiVersion, Status, IsValid, LengthWithoutComments,
                   Body, CreatedDate, LastModifiedDate
            FROM ApexClass
            WHERE Id = '${cls.Id}'
          `;

          const detailResult = await this.orchestrator.salesforceService.toolingQueryAsIntegration(
            detailQuery,
            orgId
          );

          if (detailResult?.records?.[0]) {
            return detailResult.records[0];
          }
          return cls; // Fallback to basic info if detail query fails
        } catch (err) {
          this.logger.warn(`[${this.name}] Failed to get body for ${cls.Name}: ${err.message}`);
          return cls; // Return basic info on error
        }
      });

      const batchResults = await Promise.all(batchPromises);
      enrichedClasses.push(...batchResults);

      // Progress logging every 50 classes
      if ((i + BATCH_SIZE) % 50 === 0 || i + BATCH_SIZE >= classes.length) {
        this.logger.info(`[${this.name}] Processed ${Math.min(i + BATCH_SIZE, classes.length)}/${classes.length} classes`);
      }
    }

    return enrichedClasses;
  }

  async transform(items, orgId, snapshotId) {
    return items.map(cls => {
      const body = cls.Body || '';
      const fieldReferences = this.extractFieldReferences(body);
      const objectReferences = this.extractObjectReferences(body);

      return {
        Id: cls.Id,
        apexClassId: cls.Id,
        name: cls.Name,
        fullName: cls.Name,
        apiVersion: cls.ApiVersion,
        status: cls.Status,
        isValid: cls.IsValid,
        lengthWithoutComments: cls.LengthWithoutComments,
        lineCount: body ? body.split('\n').length : 0,
        createdDate: cls.CreatedDate,
        lastModifiedDate: cls.LastModifiedDate,
        // Field references for graph edges
        referencedObjects: objectReferences,
        fieldReferences: fieldReferences
      };
    });
  }

  /**
   * Extract field references from Apex code
   * Parses SOQL queries and direct field access
   */
  extractFieldReferences(body) {
    if (!body) return [];

    const fields = new Set();

    // SOQL: SELECT Field1, Field2 FROM Object
    const soqlPattern = /SELECT\s+([\w\s,().]+?)\s+FROM\s+(\w+)/gi;
    let match;
    while ((match = soqlPattern.exec(body)) !== null) {
      const selectFields = match[1];
      const objectName = match[2];

      // Parse field list
      const fieldNames = selectFields.split(',').map(f => f.trim());
      for (const field of fieldNames) {
        // Skip aggregate functions like COUNT()
        if (field.includes('(') && !field.includes('.')) continue;

        // Handle relationship fields: Account.Name
        if (field.includes('.')) {
          fields.add(field);
        } else if (field && !['Id', 'id', 'ID'].includes(field)) {
          fields.add(`${objectName}.${field}`);
        }
      }
    }

    // Direct field access: record.FieldName or record.Field__c
    const accessPattern = /\b(\w+)\.([A-Z][a-zA-Z0-9_]*(?:__c)?)\b/g;
    while ((match = accessPattern.exec(body)) !== null) {
      const varName = match[1];
      const fieldName = match[2];

      // Skip common non-object variables
      if (['System', 'Math', 'String', 'Date', 'DateTime', 'Decimal', 'Integer', 'Boolean', 'Map', 'List', 'Set', 'this', 'super'].includes(varName)) {
        continue;
      }

      // Add potential field reference
      fields.add(`${varName}.${fieldName}`);
    }

    // Schema.SObjectType.Object.fields.FieldName
    const schemaPattern = /Schema\.SObjectType\.(\w+)\.fields\.(\w+)/gi;
    while ((match = schemaPattern.exec(body)) !== null) {
      fields.add(`${match[1]}.${match[2]}`);
    }

    return Array.from(fields);
  }

  /**
   * Extract object references from Apex code
   */
  extractObjectReferences(body) {
    if (!body) return [];

    const objects = new Set();

    // FROM Object in SOQL
    const fromPattern = /FROM\s+(\w+)/gi;
    let match;
    while ((match = fromPattern.exec(body)) !== null) {
      objects.add(match[1]);
    }

    // List<Object>, Map<Object, ...>
    const genericPattern = /(?:List|Map|Set)<(\w+)/g;
    while ((match = genericPattern.exec(body)) !== null) {
      const typeName = match[1];
      // Skip primitives
      if (!['String', 'Integer', 'Decimal', 'Boolean', 'Date', 'DateTime', 'Id', 'Object'].includes(typeName)) {
        objects.add(typeName);
      }
    }

    // new Object() or Object obj = ...
    const newPattern = /new\s+(\w+)\s*\(/g;
    while ((match = newPattern.exec(body)) !== null) {
      const typeName = match[1];
      if (!['List', 'Map', 'Set', 'String', 'Integer', 'Exception'].includes(typeName)) {
        objects.add(typeName);
      }
    }

    return Array.from(objects);
  }
}
