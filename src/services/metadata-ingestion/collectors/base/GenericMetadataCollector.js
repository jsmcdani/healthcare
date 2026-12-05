/**
 * GenericMetadataCollector - Catch-all collector for ALL Salesforce metadata types
 *
 * This collector ensures we have COMPLETE metadata coverage for:
 * - Snapshot diffs (comparing all metadata between snapshots/orgs)
 * - Holistic dependency graph (no missing references)
 *
 * Architecture:
 * - Specialized collectors (LayoutCollector, FlowCollector, etc.) handle types
 *   that need custom field extraction or edge logic
 * - This collector handles EVERYTHING ELSE
 *
 * Field Reference Extraction:
 * - Attempts generic field extraction from common patterns
 * - Stores raw metadata for future specialized processing
 */
import { MetadataAPICollector } from './MetadataAPICollector.js';

export class GenericMetadataCollector extends MetadataAPICollector {
  constructor(orchestrator, logger, config = {}) {
    super(orchestrator, logger, config);

    // Types handled by specialized collectors - skip these
    this.specializedTypes = new Set([
      'Layout', 'Flow', 'ApexClass', 'ApexTrigger', 'ValidationRule',
      'Report', 'Dashboard', 'FlexiPage', 'Profile', 'PermissionSet',
      'FieldSet', 'ListView', 'CustomField', 'CustomObject'
    ]);

    // All metadata types we want to collect
    this.allMetadataTypes = null; // Populated dynamically from describeMetadata
  }

  get name() { return 'GenericMetadataCollector'; }
  get metadataType() { return 'ALL'; } // Special marker
  get collectionName() { return 'generic'; } // Not used directly

  /**
   * Override collect to handle multiple metadata types
   */
  async collect(orgId, snapshotId) {
    this.logger.info(`[GenericMetadataCollector] Starting collection for org ${orgId}`);

    const sf = await this.getSalesforceConnection(orgId);
    if (!sf) {
      throw new Error('Salesforce connection not available');
    }

    // Get all available metadata types
    const types = await this.getAvailableMetadataTypes(sf);
    this.logger.info(`[GenericMetadataCollector] Found ${types.length} metadata types`);

    const results = {
      typesProcessed: 0,
      typesSkipped: 0,
      totalItems: 0,
      errors: []
    };

    // Process each type not handled by specialized collectors
    for (const typeInfo of types) {
      const typeName = typeInfo.xmlName;

      // Skip types with specialized collectors
      if (this.specializedTypes.has(typeName)) {
        this.logger.debug(`[GenericMetadataCollector] Skipping ${typeName} (has specialized collector)`);
        results.typesSkipped++;
        continue;
      }

      // Skip types that can't be listed/retrieved
      if (!typeInfo.metaFile && typeName.includes('Settings')) {
        continue; // Most *Settings types need special handling
      }

      try {
        const items = await this.collectType(sf, orgId, snapshotId, typeName);
        if (items && items.length > 0) {
          results.totalItems += items.length;
          results.typesProcessed++;
          this.logger.info(`[GenericMetadataCollector] ${typeName}: ${items.length} items`);
        }
      } catch (err) {
        // Many types may not exist in org or have access issues - just log and continue
        this.logger.debug(`[GenericMetadataCollector] ${typeName}: ${err.message}`);
        results.errors.push({ type: typeName, error: err.message });
      }
    }

    this.logger.info(`[GenericMetadataCollector] Complete: ${results.typesProcessed} types, ${results.totalItems} items`);
    return results;
  }

  /**
   * Get all available metadata types from Salesforce
   */
  async getAvailableMetadataTypes(sf) {
    if (this.allMetadataTypes) {
      return this.allMetadataTypes;
    }

    const describe = await sf.metadata.describe();
    this.allMetadataTypes = describe.metadataObjects || [];

    // Also include child types
    const allTypes = [...this.allMetadataTypes];
    for (const typeInfo of this.allMetadataTypes) {
      if (typeInfo.childXmlNames) {
        for (const childName of typeInfo.childXmlNames) {
          allTypes.push({ xmlName: childName, parentType: typeInfo.xmlName });
        }
      }
    }

    return allTypes;
  }

  /**
   * Collect a single metadata type
   */
  async collectType(sf, orgId, snapshotId, typeName) {
    // List all items of this type
    const listResult = await sf.metadata.list([{ type: typeName }]);
    if (!listResult || listResult.length === 0) {
      return [];
    }

    const items = Array.isArray(listResult) ? listResult : [listResult];

    // For small sets, retrieve full metadata
    // For large sets, just store the list info
    const RETRIEVE_THRESHOLD = 200;

    let fullItems = items;
    if (items.length <= RETRIEVE_THRESHOLD) {
      try {
        const fullNames = items.map(i => i.fullName);
        // Batch retrieve in chunks of 10 (Metadata API limit)
        const chunks = this.chunkArray(fullNames, 10);
        fullItems = [];

        for (const chunk of chunks) {
          const retrieved = await sf.metadata.read(typeName, chunk);
          const retrievedArray = Array.isArray(retrieved) ? retrieved : [retrieved];
          fullItems.push(...retrievedArray.filter(r => r && r.fullName));
        }
      } catch (readErr) {
        // Fall back to list info if read fails
        this.logger.debug(`[GenericMetadataCollector] ${typeName} read failed, using list info: ${readErr.message}`);
        fullItems = items;
      }
    }

    // Transform and store
    const collectionName = this.typeToCollectionName(typeName);
    const transformed = this.transformGeneric(fullItems, typeName, orgId, snapshotId);

    await this.storeItems(orgId, collectionName, transformed);

    // Build edges for field references
    await this.buildGenericEdges(orgId, snapshotId, typeName, transformed);

    return transformed;
  }

  /**
   * Convert metadata type name to collection name
   * ApprovalProcess -> approval_processes
   */
  typeToCollectionName(typeName) {
    // Convert CamelCase to snake_case and pluralize
    const snake = typeName
      .replace(/([A-Z])/g, '_$1')
      .toLowerCase()
      .replace(/^_/, '');

    // Simple pluralization
    if (snake.endsWith('s') || snake.endsWith('x') || snake.endsWith('ch') || snake.endsWith('sh')) {
      return snake + 'es';
    } else if (snake.endsWith('y')) {
      return snake.slice(0, -1) + 'ies';
    }
    return snake + 's';
  }

  /**
   * Generic transform - preserve all data, extract common patterns
   */
  transformGeneric(items, typeName, orgId, snapshotId) {
    return items.map(item => {
      const transformed = {
        _key: (item.fullName || item.id || '').replace(/[^a-zA-Z0-9_-]/g, '_'),
        fullName: item.fullName,
        name: item.fullName,
        metadataType: typeName,
        orgId,
        snapshotId,

        // Preserve all original data
        ...item,

        // Extract field references using generic patterns
        fieldReferences: this.extractGenericFieldRefs(item, typeName)
      };

      return transformed;
    });
  }

  /**
   * Extract field references from common metadata patterns
   */
  extractGenericFieldRefs(item, typeName) {
    const fields = new Set();

    // Convert to string and search for field patterns
    const str = JSON.stringify(item);

    // Pattern 1: "Object.Field" or "Object.Field__c"
    const dotPattern = /\b([A-Z][a-zA-Z0-9_]*(?:__c)?)\.((?:[A-Z][a-zA-Z0-9_]*|[a-z][a-zA-Z0-9_]*)(?:__c)?)\b/g;
    let match;
    while ((match = dotPattern.exec(str)) !== null) {
      const [, obj, field] = match;
      // Filter out common false positives
      if (!['http', 'https', 'www', 'com', 'org', 'net', 'api', 'soap'].includes(obj.toLowerCase())) {
        fields.add(`${obj}.${field}`);
      }
    }

    // Pattern 2: Look for common field reference properties
    const fieldProps = ['field', 'fieldName', 'sourceField', 'targetField', 'lookupField',
                        'masterLabel', 'criteriaField', 'sortField', 'groupField'];

    const extractFromObj = (obj, parentObject = null) => {
      if (!obj || typeof obj !== 'object') return;

      for (const prop of fieldProps) {
        if (obj[prop] && typeof obj[prop] === 'string') {
          const val = obj[prop];
          if (val.includes('.')) {
            fields.add(val);
          } else if (parentObject) {
            fields.add(`${parentObject}.${val}`);
          }
        }
      }

      // Recurse
      for (const key of Object.keys(obj)) {
        if (Array.isArray(obj[key])) {
          obj[key].forEach(child => extractFromObj(child, parentObject));
        } else if (typeof obj[key] === 'object') {
          extractFromObj(obj[key], parentObject);
        }
      }
    };

    // Try to determine parent object from metadata
    const objectName = item.objectName || item.sobjectType ||
                       (item.fullName && item.fullName.includes('.') ? item.fullName.split('.')[0] : null);

    extractFromObj(item, objectName);

    return Array.from(fields);
  }

  /**
   * Store items to org-specific collection
   */
  async storeItems(orgId, collectionName, items) {
    if (!items || items.length === 0) return;

    const db = this.orchestrator.arango?.db;
    if (!db) return;

    const fullCollectionName = `org_${orgId}_${collectionName}`;

    try {
      let collection = db.collection(fullCollectionName);
      if (!(await collection.exists())) {
        await db.createCollection(fullCollectionName);
        this.logger.info(`[GenericMetadataCollector] Created collection: ${fullCollectionName}`);
      }

      // Bulk insert
      await collection.import(items, { onDuplicate: 'update', complete: true });
    } catch (err) {
      this.logger.warn(`[GenericMetadataCollector] Store error for ${fullCollectionName}: ${err.message}`);
    }
  }

  /**
   * Build edges for field references
   */
  async buildGenericEdges(orgId, snapshotId, typeName, items) {
    const edgeBuilder = this.orchestrator.edgeBuilder;
    if (!edgeBuilder) return;

    // Only build edges if items have field references
    const itemsWithRefs = items.filter(i => i.fieldReferences && i.fieldReferences.length > 0);
    if (itemsWithRefs.length === 0) return;

    try {
      await edgeBuilder.buildEdges(orgId, typeName, itemsWithRefs, snapshotId);
    } catch (err) {
      this.logger.debug(`[GenericMetadataCollector] Edge build skipped for ${typeName}: ${err.message}`);
    }
  }

  /**
   * Utility: chunk array
   */
  chunkArray(arr, size) {
    const chunks = [];
    for (let i = 0; i < arr.length; i += size) {
      chunks.push(arr.slice(i, i + size));
    }
    return chunks;
  }
}
