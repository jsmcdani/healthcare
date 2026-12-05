/**
 * ApexTriggerCollector - Collects Apex Trigger metadata via Tooling API
 *
 * Two-phase collection for speed AND complete data:
 * 1. Bulk query to get all trigger IDs (fast)
 * 2. Parallel batched queries with Body field to get code and extract field references
 *
 * Extracts field references for graph edge building.
 */
import { ToolingAPICollector } from '../base/ToolingAPICollector.js';

export class ApexTriggerCollector extends ToolingAPICollector {
  get name() { return 'ApexTriggerCollector'; }
  get metadataType() { return 'ApexTrigger'; }
  get collectionName() { return 'apex_triggers'; }

  // Bulk query just gets IDs and basic info
  get query() {
    return `
      SELECT Id, Name, ApiVersion, Status, IsValid, LengthWithoutComments,
             TableEnumOrId, UsageBeforeInsert, UsageAfterInsert,
             UsageBeforeUpdate, UsageAfterUpdate, UsageBeforeDelete,
             UsageAfterDelete, UsageAfterUndelete,
             NamespacePrefix, CreatedDate, LastModifiedDate
      FROM ApexTrigger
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

    // Phase 1: Get all Apex trigger IDs (fast bulk query)
    this.logger.info(`[${this.name}] Phase 1: Fetching all Apex trigger IDs...`);
    const bulkResult = await this.orchestrator.salesforceService.toolingQueryAsIntegration(
      this.query,
      orgId
    );

    if (!bulkResult?.records?.length) {
      this.logger.info(`[${this.name}] No Apex triggers found`);
      return [];
    }

    const triggers = bulkResult.records;
    this.logger.info(`[${this.name}] Found ${triggers.length} Apex triggers, fetching bodies in parallel...`);

    // Phase 2: Fetch Body field in parallel batches
    const enrichedTriggers = [];

    for (let i = 0; i < triggers.length; i += BATCH_SIZE) {
      const batch = triggers.slice(i, i + BATCH_SIZE);

      // Process batch in parallel
      const batchPromises = batch.map(async (trigger) => {
        try {
          // Query single trigger with Body field
          const detailQuery = `
            SELECT Id, Name, ApiVersion, Status, IsValid, LengthWithoutComments,
                   TableEnumOrId, Body, UsageBeforeInsert, UsageAfterInsert,
                   UsageBeforeUpdate, UsageAfterUpdate, UsageBeforeDelete,
                   UsageAfterDelete, UsageAfterUndelete, CreatedDate, LastModifiedDate
            FROM ApexTrigger
            WHERE Id = '${trigger.Id}'
          `;

          const detailResult = await this.orchestrator.salesforceService.toolingQueryAsIntegration(
            detailQuery,
            orgId
          );

          if (detailResult?.records?.[0]) {
            return detailResult.records[0];
          }
          return trigger; // Fallback to basic info if detail query fails
        } catch (err) {
          this.logger.warn(`[${this.name}] Failed to get body for ${trigger.Name}: ${err.message}`);
          return trigger; // Return basic info on error
        }
      });

      const batchResults = await Promise.all(batchPromises);
      enrichedTriggers.push(...batchResults);

      // Progress logging every 20 triggers
      if ((i + BATCH_SIZE) % 20 === 0 || i + BATCH_SIZE >= triggers.length) {
        this.logger.info(`[${this.name}] Processed ${Math.min(i + BATCH_SIZE, triggers.length)}/${triggers.length} triggers`);
      }
    }

    return enrichedTriggers;
  }

  async transform(items, orgId, snapshotId) {
    return items.map(trigger => {
      const objectName = trigger.TableEnumOrId;
      const body = trigger.Body || '';

      // Build trigger events list
      const events = [];
      if (trigger.UsageBeforeInsert) events.push('before insert');
      if (trigger.UsageAfterInsert) events.push('after insert');
      if (trigger.UsageBeforeUpdate) events.push('before update');
      if (trigger.UsageAfterUpdate) events.push('after update');
      if (trigger.UsageBeforeDelete) events.push('before delete');
      if (trigger.UsageAfterDelete) events.push('after delete');
      if (trigger.UsageAfterUndelete) events.push('after undelete');

      // Extract field references from trigger body
      const fieldReferences = this.extractFieldReferences(body, objectName);

      return {
        Id: trigger.Id,
        triggerId: trigger.Id,
        name: trigger.Name,
        fullName: trigger.Name,
        objectName: objectName,
        apiVersion: trigger.ApiVersion,
        status: trigger.Status,
        isValid: trigger.IsValid,
        lengthWithoutComments: trigger.LengthWithoutComments,
        lineCount: body ? body.split('\n').length : 0,
        usageBeforeInsert: trigger.UsageBeforeInsert,
        usageAfterInsert: trigger.UsageAfterInsert,
        usageBeforeUpdate: trigger.UsageBeforeUpdate,
        usageAfterUpdate: trigger.UsageAfterUpdate,
        usageBeforeDelete: trigger.UsageBeforeDelete,
        usageAfterDelete: trigger.UsageAfterDelete,
        usageAfterUndelete: trigger.UsageAfterUndelete,
        triggerEvents: events,
        createdDate: trigger.CreatedDate,
        lastModifiedDate: trigger.LastModifiedDate,
        // For TRIGGERS_ON edge - trigger triggers on this object
        triggerObject: objectName,
        // Field references extracted from body
        fieldReferences: fieldReferences
      };
    });
  }

  /**
   * Extract field references from Apex trigger code
   * Parses SOQL queries, direct field access, and Trigger.new/old references
   */
  extractFieldReferences(body, triggerObject) {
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

    // Trigger.new/Trigger.old field access: for(Object o : Trigger.new) { o.Field }
    // or rec.FieldName where rec is from the trigger context
    const accessPattern = /\b(\w+)\.([A-Z][a-zA-Z0-9_]*(?:__c)?)\b/g;
    while ((match = accessPattern.exec(body)) !== null) {
      const varName = match[1];
      const fieldName = match[2];

      // Skip common non-object variables and Trigger context
      if (['System', 'Math', 'String', 'Date', 'DateTime', 'Decimal', 'Integer', 'Boolean', 'Map', 'List', 'Set', 'this', 'super', 'Trigger'].includes(varName)) {
        continue;
      }

      // For trigger context variables, use the trigger object
      // Otherwise add as generic reference
      fields.add(`${triggerObject}.${fieldName}`);
    }

    // Direct Trigger.newMap/oldMap access: Trigger.newMap.get(id).FieldName
    const triggerMapPattern = /Trigger\.(newMap|oldMap)\.get\([^)]+\)\.([A-Z][a-zA-Z0-9_]*(?:__c)?)/g;
    while ((match = triggerMapPattern.exec(body)) !== null) {
      fields.add(`${triggerObject}.${match[2]}`);
    }

    // Schema.SObjectType.Object.fields.FieldName
    const schemaPattern = /Schema\.SObjectType\.(\w+)\.fields\.(\w+)/gi;
    while ((match = schemaPattern.exec(body)) !== null) {
      fields.add(`${match[1]}.${match[2]}`);
    }

    return Array.from(fields);
  }
}
