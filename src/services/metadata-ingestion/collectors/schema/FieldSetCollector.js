/**
 * FieldSetCollector - Collects Field Set metadata via Metadata API
 *
 * Field Sets define reusable groups of fields used in Visualforce pages,
 * Lightning components, and Apex code.
 *
 * Field sources:
 * - displayedFields → field references shown by default
 * - availableFields → field references available to add
 */
import { MetadataAPICollector } from '../base/MetadataAPICollector.js';

export class FieldSetCollector extends MetadataAPICollector {
  get name() { return 'FieldSetCollector'; }
  get metadataType() { return 'FieldSet'; }
  get collectionName() { return 'field_sets'; }

  async transform(items, orgId, snapshotId) {
    return items.map(fieldSet => {
      // Extract object name from fullName (e.g., "Account.MyFieldSet" -> "Account")
      const objectName = fieldSet.fullName.split('.')[0];
      const setName = fieldSet.fullName.split('.').slice(1).join('.');

      // Extract field names with Object.Field format for proper edge creation
      const fieldNames = this.extractFieldNames(fieldSet, objectName);

      return {
        fullName: fieldSet.fullName,
        name: setName,
        label: fieldSet.label,
        objectName,
        description: fieldSet.description,
        // Displayed fields (shown by default)
        displayedFields: fieldSet.displayedFields,
        // Available fields (can be added)
        availableFields: fieldSet.availableFields,
        // Extract all field names for edge creation
        fieldNames,
        // Alias for EdgeBuilder compatibility
        fieldReferences: fieldNames
      };
    });
  }

  extractFieldNames(fieldSet, objectName) {
    const fields = new Set();

    // Helper to add field with object prefix
    const addField = (fieldName) => {
      if (!fieldName) return;
      if (fieldName.includes('.')) {
        fields.add(fieldName);
      } else {
        fields.add(`${objectName}.${fieldName}`);
      }
    };

    // 1. Extract from displayed fields
    if (fieldSet.displayedFields) {
      const displayed = Array.isArray(fieldSet.displayedFields)
        ? fieldSet.displayedFields
        : [fieldSet.displayedFields];

      for (const item of displayed) {
        if (item.field) addField(item.field);
      }
    }

    // 2. Extract from available fields (optional - these are not actively used)
    // Skip availableFields as they're not actually referenced in the UI

    return Array.from(fields);
  }
}
