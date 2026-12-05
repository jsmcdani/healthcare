/**
 * FieldCollector - Collects ALL fields from ALL objects via Tooling API
 *
 * Creates field vertex documents for graph traversal.
 * Enables bidirectional queries like "what depends on this field?" (blast radius)
 *
 * Dynamically discovers all objects, then collects their fields.
 */
import { ToolingAPICollector } from '../base/ToolingAPICollector.js';

export class FieldCollector extends ToolingAPICollector {
  get name() { return 'FieldCollector'; }
  get metadataType() { return 'Field'; }
  get collectionName() { return 'fields'; }

  get query() { return `SELECT Id FROM EntityParticle LIMIT 1`; }

  /**
   * Collect ALL fields from ALL objects
   */
  async collect(orgId, options = {}) {
    this.logger.info(`[${this.name}] Discovering all objects...`);

    // Step 1: Get all queryable objects
    const objects = await this.discoverObjects(orgId);
    this.logger.info(`[${this.name}] Found ${objects.length} objects to process`);

    // Step 2: Collect fields from each object in parallel batches
    const allFields = [];
    const BATCH_SIZE = 10;
    let errorCount = 0;

    for (let i = 0; i < objects.length; i += BATCH_SIZE) {
      const batch = objects.slice(i, i + BATCH_SIZE);

      const batchPromises = batch.map(async (objName) => {
        try {
          const query = `
            SELECT Id, DeveloperName, EntityDefinition.QualifiedApiName,
                   DataType, Length, Precision, Scale,
                   IsNillable, Label, InlineHelpText, NamespacePrefix
            FROM EntityParticle
            WHERE EntityDefinition.QualifiedApiName = '${objName}'
          `;
          const result = await this.orchestrator.salesforceService.toolingQueryAsIntegration(query, orgId);
          return result?.records || [];
        } catch (err) {
          errorCount++;
          return [];
        }
      });

      const batchResults = await Promise.all(batchPromises);
      for (const fields of batchResults) {
        allFields.push(...fields);
      }

      // Progress every 50 objects
      if ((i + BATCH_SIZE) % 50 === 0 || i + BATCH_SIZE >= objects.length) {
        this.logger.info(`[${this.name}] ${Math.min(i + BATCH_SIZE, objects.length)}/${objects.length} objects, ${allFields.length} fields`);
      }
    }

    this.logger.info(`[${this.name}] Collected ${allFields.length} fields from ${objects.length} objects (${errorCount} errors)`);
    return allFields;
  }

  /**
   * Discover all queryable objects in the org
   */
  async discoverObjects(orgId) {
    try {
      // Get standard and custom objects
      const query = `
        SELECT QualifiedApiName
        FROM EntityDefinition
        WHERE IsQueryable = true
        AND IsCustomizable = true
        ORDER BY QualifiedApiName
      `;

      const result = await this.orchestrator.salesforceService.toolingQueryAsIntegration(query, orgId);
      const objects = (result?.records || []).map(r => r.QualifiedApiName).filter(Boolean);

      // Also add key standard objects that may not be "customizable"
      const essentialObjects = [
        'Account', 'Contact', 'Lead', 'Opportunity', 'Case', 'Task', 'Event',
        'User', 'Campaign', 'Contract', 'Quote', 'Order', 'Product2', 'Asset',
        'WorkOrder', 'ServiceContract', 'Entitlement', 'Solution', 'Idea',
        'ContentDocument', 'ContentVersion', 'Attachment', 'Note'
      ];

      const objectSet = new Set(objects);
      for (const obj of essentialObjects) {
        objectSet.add(obj);
      }

      return Array.from(objectSet).sort();
    } catch (err) {
      this.logger.error(`[${this.name}] Object discovery failed: ${err.message}`);
      // Fallback to essential objects only
      return [
        'Account', 'Contact', 'Lead', 'Opportunity', 'Case',
        'Contract', 'Task', 'Event', 'User', 'Campaign'
      ];
    }
  }

  async transform(items, orgId, snapshotId) {
    return items.map(field => {
      const objectName = field.EntityDefinition?.QualifiedApiName || 'Unknown';
      const fieldName = field.DeveloperName;
      const fullName = `${objectName}.${fieldName}`;
      const isCustom = fieldName?.endsWith('__c') || false;

      return {
        _key: fullName.replace(/[^a-zA-Z0-9_-]/g, '_'),
        Id: field.Id,
        fullName,
        name: fieldName,
        label: field.Label,
        objectName,
        dataType: field.DataType,
        length: field.Length,
        precision: field.Precision,
        scale: field.Scale,
        isNillable: field.IsNillable,
        isCustom,
        description: field.InlineHelpText,
        namespacePrefix: field.NamespacePrefix,
        fieldReferences: []
      };
    });
  }
}
