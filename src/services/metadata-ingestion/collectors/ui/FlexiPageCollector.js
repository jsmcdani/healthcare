/**
 * FlexiPageCollector - Collects Lightning FlexiPage metadata via Metadata API
 *
 * FlexiPages are Lightning record pages, home pages, app pages.
 * Must use Metadata API to get full component structure with field references.
 * Critical for hypothetical analysis - "what Lightning pages use this field?"
 *
 * Component types that reference fields:
 * - recordDetailComponent - shows full record detail
 * - fieldSection - contains field items
 * - relatedListSingle - related record fields
 * - highlights - key field highlights
 * - outputField - single field display
 * - inputField - editable field
 * - Custom LWC/Aura with field properties
 */
import { MetadataAPICollector } from '../base/MetadataAPICollector.js';

export class FlexiPageCollector extends MetadataAPICollector {
  get name() { return 'FlexiPageCollector'; }
  get metadataType() { return 'FlexiPage'; }
  get collectionName() { return 'flexipages'; }

  // Property names that typically contain field references
  static FIELD_PROPERTY_NAMES = [
    'fieldName', 'field', 'fieldApiName', 'fieldNames',
    'columns', 'fields', 'displayFields', 'requiredFields',
    'sortField', 'filterField', 'groupByField',
    'summaryField', 'chartField', 'labelField', 'valueField'
  ];

  async transform(items, orgId, snapshotId) {
    return items.map(page => {
      const objectName = page.sobjectType;
      return {
        fullName: page.fullName,
        name: page.fullName,
        masterLabel: page.masterLabel,
        description: page.description,
        type: page.type,
        objectName,
        // Template info
        template: page.template,
        // All flex page regions containing components
        flexiPageRegions: page.flexiPageRegions,
        // Quick action list
        quickActionList: page.quickActionList,
        // Platform action list
        platformActionlist: page.platformActionlist,
        // Extract field references with Object.Field format
        fieldReferences: this.extractFieldReferences(page, objectName)
      };
    });
  }

  extractFieldReferences(page, objectName) {
    const fields = new Set();

    // Helper to add field with object prefix
    const addField = (fieldName, contextObject = null) => {
      if (!fieldName) return;
      const obj = contextObject || objectName;

      // Handle "Record.Field" format - replace with actual object name
      if (fieldName.startsWith('Record.') && obj) {
        fields.add(`${obj}.${fieldName.substring(7)}`);
        return;
      }

      // Handle "$Record.Field" format
      if (fieldName.startsWith('$Record.') && obj) {
        fields.add(`${obj}.${fieldName.substring(8)}`);
        return;
      }

      // Skip Standard.Tab references (not field references)
      if (fieldName.startsWith('Standard.')) {
        return;
      }

      if (fieldName.includes('.')) {
        fields.add(fieldName);
      } else if (obj) {
        fields.add(`${obj}.${fieldName}`);
      }
    };

    // Helper to process comma-separated field lists
    const addFieldList = (value, contextObject = null) => {
      if (!value || typeof value !== 'string') return;
      // Could be comma-separated: "Status,Name,Email"
      const fieldList = value.split(',').map(f => f.trim()).filter(f => f);
      fieldList.forEach(f => addField(f, contextObject));
    };

    // Recursively extract fields from any structure
    const extractFromObject = (obj, contextObject = null) => {
      if (!obj || typeof obj !== 'object') return;

      if (Array.isArray(obj)) {
        obj.forEach(item => extractFromObject(item, contextObject));
        return;
      }

      // Check all properties
      for (const [key, value] of Object.entries(obj)) {
        if (!value) continue;

        // Check if this is a field reference property
        if (FlexiPageCollector.FIELD_PROPERTY_NAMES.includes(key)) {
          if (typeof value === 'string') {
            addFieldList(value, contextObject);
          } else if (Array.isArray(value)) {
            value.forEach(v => {
              if (typeof v === 'string') addField(v, contextObject);
              else if (v?.field) addField(v.field, contextObject);
              else if (v?.fieldName) addField(v.fieldName, contextObject);
            });
          }
        }

        // Check for fieldItem specifically
        if (key === 'fieldItem' && typeof value === 'string') {
          addField(value, contextObject);
        }

        // Check for object context changes (relatedList to different object)
        let newContext = contextObject;
        if (key === 'relatedList' && typeof value === 'string') {
          // Related list might be on different object - extract object from name
          // e.g., "Contacts" related list on Account
          newContext = null; // Can't determine without more info
        }

        // Recurse into nested objects
        if (typeof value === 'object') {
          extractFromObject(value, newContext);
        }
      }
    };

    // Process flexiPageRegions
    if (page.flexiPageRegions) {
      const regions = Array.isArray(page.flexiPageRegions)
        ? page.flexiPageRegions
        : [page.flexiPageRegions];

      for (const region of regions) {
        extractFromObject(region);
      }
    }

    // Process quick actions (may reference fields)
    if (page.quickActionList) {
      extractFromObject(page.quickActionList);
    }

    // Process platform actions
    if (page.platformActionlist) {
      extractFromObject(page.platformActionlist);
    }

    return Array.from(fields);
  }
}
