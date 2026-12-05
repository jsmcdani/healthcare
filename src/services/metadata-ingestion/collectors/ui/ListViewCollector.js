/**
 * ListViewCollector - Collects List View metadata via Metadata API
 *
 * List Views define saved filters and column sets for object list pages.
 * They reference fields in:
 * - columns: Fields displayed in the list
 * - filters: Fields used in filter criteria
 * - filterScope: Determines record visibility
 */
import { MetadataAPICollector } from '../base/MetadataAPICollector.js';

export class ListViewCollector extends MetadataAPICollector {
  get name() { return 'ListViewCollector'; }
  get metadataType() { return 'ListView'; }
  get collectionName() { return 'list_views'; }

  async transform(items, orgId, snapshotId) {
    return items.map(listView => {
      // Extract object name from fullName (e.g., "Account.AllAccounts" -> "Account")
      const objectName = listView.fullName.split('.')[0];
      const viewName = listView.fullName.split('.').slice(1).join('.');

      // Extract field names with Object.Field format for proper edge creation
      const fieldNames = this.extractFieldNames(listView, objectName);

      return {
        fullName: listView.fullName,
        name: viewName,
        label: listView.label,
        objectName,
        // Filter scope (Mine, Queue, Team, etc.)
        filterScope: listView.filterScope,
        // Boolean operators for complex filters
        booleanFilter: listView.booleanFilter,
        // Columns displayed
        columns: listView.columns,
        // Filter criteria
        filters: listView.filters,
        // Shared with groups
        sharedTo: listView.sharedTo,
        // Queue filter
        queue: listView.queue,
        // Division filter
        division: listView.division,
        // Language
        language: listView.language,
        // Extract all field names for edge creation
        fieldNames,
        // Alias for EdgeBuilder compatibility
        fieldReferences: fieldNames
      };
    });
  }

  extractFieldNames(listView, objectName) {
    const fields = new Set();

    // Map standard object prefixes to API names (from Salesforce column format)
    const objectMap = {
      'CASES': 'Case',
      'CASE': 'Case',
      'CONTRACT': 'Contract',
      'CONTACT': 'Contact',
      'OPPORTUNITY': 'Opportunity',
      'CAMPAIGN': 'Campaign',
      'ACCOUNT': 'Account',
      'TASK': 'Task',
      'EVENT': 'Event',
      'LEAD': 'Lead',
      'ACCOUNTS': 'Account',
      'CONTACTS': 'Contact',
      'LEADS': 'Lead',
      'OPPORTUNITIES': 'Opportunity'
    };

    // Helper to normalize field name
    const normalizeField = (fieldName) => {
      if (!fieldName) return null;

      // Skip special pseudo-fields
      if (fieldName.includes('CORE.USERS') ||
          fieldName.includes('CREATEDBY_USER') ||
          fieldName.includes('UPDATEDBY_USER') ||
          fieldName === 'NAME' ||
          fieldName === 'OWNER_NAME') {
        return null;
      }

      // Handle OBJECT.FIELD format (e.g., CASES.REASON -> Case.Reason)
      if (fieldName.includes('.')) {
        const parts = fieldName.split('.');
        if (parts.length === 2) {
          const objPart = parts[0];
          const fieldPart = parts[1];

          const normalizedObj = objectMap[objPart] || objPart;

          // Convert FIELD_NAME to FieldName (for standard fields)
          let normalizedField = fieldPart;
          if (!fieldPart.endsWith('__c')) {
            normalizedField = fieldPart.split('_')
              .map(part => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
              .join('');
          }

          return `${normalizedObj}.${normalizedField}`;
        }
        return fieldName; // Return as-is if can't normalize
      }

      // No dot - prefix with objectName
      return `${objectName}.${fieldName}`;
    };

    // Helper to add field
    const addField = (fieldName) => {
      const normalized = normalizeField(fieldName);
      if (normalized) {
        fields.add(normalized);
      }
    };

    // 1. Extract from columns (displayed fields)
    if (listView.columns) {
      const columns = Array.isArray(listView.columns)
        ? listView.columns
        : [listView.columns];

      for (const col of columns) {
        // Column can be a string (field name) or object with field property
        if (typeof col === 'string') {
          addField(col);
        } else if (col.field) {
          addField(col.field);
        }
      }
    }

    // 2. Extract from filters
    if (listView.filters) {
      const filters = Array.isArray(listView.filters)
        ? listView.filters
        : [listView.filters];

      for (const filter of filters) {
        if (filter.field) {
          addField(filter.field);
        }
      }
    }

    return Array.from(fields);
  }
}
