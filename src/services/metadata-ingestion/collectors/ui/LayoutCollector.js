/**
 * LayoutCollector - Collects Page Layout metadata via Metadata API
 *
 * Layouts define which fields appear on record pages.
 * Must use Metadata API to get full layout sections with field references.
 * Critical for hypothetical analysis - "what layouts use this field?"
 *
 * Field sources in layouts:
 * - layoutSections → layoutColumns → layoutItems → field
 * - highlightsPanel → highlightsPanelItems → field
 * - relatedLists → fields (for inline related lists)
 * - summaryLayout → summaryLayoutItems → field
 * - mobileCards → field references
 */
import { MetadataAPICollector } from '../base/MetadataAPICollector.js';

export class LayoutCollector extends MetadataAPICollector {
  get name() { return 'LayoutCollector'; }
  get metadataType() { return 'Layout'; }
  get collectionName() { return 'layouts'; }

  async transform(items, orgId, snapshotId) {
    return items.map(layout => {
      // Extract object name from fullName (e.g., "Account-Account Layout" -> "Account")
      const objectName = layout.fullName.split('-')[0];
      // Extract field names with Object.Field format for proper edge creation
      const fieldNames = this.extractFieldNames(layout, objectName);
      // Extract related objects (for indirect dependency tracking)
      const relatedObjects = this.extractRelatedObjects(layout);

      return {
        fullName: layout.fullName,
        name: layout.fullName,
        objectName,
        // Layout sections contain the actual field references
        layoutSections: layout.layoutSections,
        // Related lists
        relatedLists: layout.relatedLists,
        // Custom buttons
        customButtons: layout.customButtons,
        // Quick actions
        quickActionList: layout.quickActionList,
        // Mobile cards
        mobileCards: layout.mobileCards,
        // Platform actions
        platformActionList: layout.platformActionList,
        // Highlights panel
        highlightsPanel: layout.highlightsPanel,
        // Related content
        relatedContent: layout.relatedContent,
        // Summary layout (mini page layout)
        summaryLayout: layout.summaryLayout,
        // Feed layout
        feedLayout: layout.feedLayout,
        // Extract all field names with Object.Field format for edge creation
        fieldNames,
        // Alias for EdgeBuilder compatibility
        fieldReferences: fieldNames,
        // Related objects through related lists (for indirect dependency)
        relatedObjects
      };
    });
  }

  extractFieldNames(layout, objectName) {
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

    // 1. Extract from layout sections (main page layout)
    if (layout.layoutSections) {
      const sections = Array.isArray(layout.layoutSections)
        ? layout.layoutSections
        : [layout.layoutSections];

      for (const section of sections) {
        if (section.layoutColumns) {
          const columns = Array.isArray(section.layoutColumns)
            ? section.layoutColumns
            : [section.layoutColumns];

          for (const column of columns) {
            if (column.layoutItems) {
              const items = Array.isArray(column.layoutItems)
                ? column.layoutItems
                : [column.layoutItems];

              for (const item of items) {
                if (item.field) {
                  addField(item.field);
                }
              }
            }
          }
        }
      }
    }

    // 2. Extract from highlights panel
    if (layout.highlightsPanel?.highlightsPanelItems) {
      const items = Array.isArray(layout.highlightsPanel.highlightsPanelItems)
        ? layout.highlightsPanel.highlightsPanelItems
        : [layout.highlightsPanel.highlightsPanelItems];

      for (const item of items) {
        if (item.field) addField(item.field);
      }
    }

    // 3. Extract from summary layout (mini page layout / hover details)
    if (layout.summaryLayout?.summaryLayoutItems) {
      const items = Array.isArray(layout.summaryLayout.summaryLayoutItems)
        ? layout.summaryLayout.summaryLayoutItems
        : [layout.summaryLayout.summaryLayoutItems];

      for (const item of items) {
        if (item.field) addField(item.field);
      }
    }

    // 4. Extract from related lists (inline edit columns)
    if (layout.relatedLists) {
      const lists = Array.isArray(layout.relatedLists)
        ? layout.relatedLists
        : [layout.relatedLists];

      for (const list of lists) {
        // Related list fields are on a different object, but we still capture them
        if (list.fields) {
          const listFields = Array.isArray(list.fields) ? list.fields : [list.fields];
          for (const f of listFields) {
            // Related list fields often don't have object prefix - can't determine object
            // so we skip them unless they have a prefix
            if (f && f.includes('.')) {
              fields.add(f);
            }
          }
        }
        // Sort field
        if (list.sortField) {
          // Sort field might be on the related object
          if (list.sortField.includes('.')) {
            fields.add(list.sortField);
          }
        }
      }
    }

    // 5. Extract from mobile cards
    if (layout.mobileCards?.narrowCard) {
      const narrow = layout.mobileCards.narrowCard;
      if (narrow.primaryField) addField(narrow.primaryField);
      if (narrow.secondaryFields) {
        const secFields = Array.isArray(narrow.secondaryFields)
          ? narrow.secondaryFields
          : [narrow.secondaryFields];
        secFields.forEach(f => addField(f));
      }
    }

    if (layout.mobileCards?.wideCard) {
      const wide = layout.mobileCards.wideCard;
      if (wide.primaryField) addField(wide.primaryField);
      if (wide.secondaryFields) {
        const secFields = Array.isArray(wide.secondaryFields)
          ? wide.secondaryFields
          : [wide.secondaryFields];
        secFields.forEach(f => addField(f));
      }
    }

    // 6. Extract from feed layout
    if (layout.feedLayout?.feedFilterItems) {
      const filters = Array.isArray(layout.feedLayout.feedFilterItems)
        ? layout.feedLayout.feedFilterItems
        : [layout.feedLayout.feedFilterItems];

      for (const filter of filters) {
        if (filter.feedItemType) {
          // Feed items might reference fields
        }
      }
    }

    return Array.from(fields);
  }

  /**
   * Extract related objects from related lists for indirect dependency tracking.
   * This is CRITICAL for proper dependency analysis - if an Account layout has
   * a Case related list, changes to Case fields affect that Account layout.
   *
   * Returns array of { objectName, fields } where fields are the columns shown
   * in that related list (for field-level indirect dependency tracking).
   */
  extractRelatedObjects(layout) {
    const relatedObjects = [];

    if (!layout.relatedLists) return relatedObjects;

    const lists = Array.isArray(layout.relatedLists)
      ? layout.relatedLists
      : [layout.relatedLists];

    for (const list of lists) {
      if (!list.relatedList) continue;

      const objectName = this.parseRelatedListName(list.relatedList);
      if (!objectName) continue;

      // Extract fields shown in this related list (for field-level dependency)
      const fields = [];
      if (list.fields) {
        const listFields = Array.isArray(list.fields) ? list.fields : [list.fields];
        for (const f of listFields) {
          if (f) {
            // Convert OBJECT.FIELD_NAME format to Object.FieldName
            const normalized = this.normalizeRelatedListField(f, objectName);
            if (normalized) fields.push(normalized);
          }
        }
      }

      relatedObjects.push({
        objectName,
        relatedListName: list.relatedList,
        fields  // Fields displayed in this related list
      });
    }

    return relatedObjects;
  }

  /**
   * Parse the relatedList name to extract the object name.
   *
   * Patterns:
   * - "RelatedCaseList" -> "Case"
   * - "RelatedContactList" -> "Contact"
   * - "Case.Location__c" -> "Case" (lookup-based related list)
   * - "WorkOrders" -> "WorkOrder"
   * - "Custom_Object__c.Lookup_Field__c" -> "Custom_Object__c"
   */
  parseRelatedListName(relatedListName) {
    if (!relatedListName) return null;

    // Skip system/utility lists that don't represent object dependencies
    const skipLists = [
      'RelatedFileList', 'RelatedNoteList', 'RelatedHistoryList',
      'RelatedActivityList', 'RelatedEntityHistoryList',
      'OpenActivities', 'ActivityHistories'
    ];
    if (skipLists.includes(relatedListName)) return null;

    // Pattern 1: "Related{Object}List" -> {Object}
    const relatedMatch = relatedListName.match(/^Related(.+)List$/);
    if (relatedMatch) {
      return relatedMatch[1]; // e.g., "Case", "Contact", "Contract"
    }

    // Pattern 2: "{ChildObject}.{LookupField}" -> {ChildObject}
    // e.g., "Case.Location__c" -> "Case"
    // e.g., "Account_Key_Update__c.Account__c" -> "Account_Key_Update__c"
    if (relatedListName.includes('.')) {
      const parts = relatedListName.split('.');
      return parts[0]; // The child object
    }

    // Pattern 3: Plural object names -> singular
    // e.g., "WorkOrders" -> "WorkOrder", "Cases" -> "Case"
    const pluralMap = {
      'WorkOrders': 'WorkOrder',
      'Cases': 'Case',
      'Contacts': 'Contact',
      'Opportunities': 'Opportunity',
      'Accounts': 'Account',
      'Leads': 'Lead',
      'Tasks': 'Task',
      'Events': 'Event'
    };
    if (pluralMap[relatedListName]) {
      return pluralMap[relatedListName];
    }

    // Pattern 4: Custom object without suffix - return as-is
    if (relatedListName.endsWith('__c') || relatedListName.endsWith('__r')) {
      return relatedListName.replace('__r', '__c');
    }

    // Pattern 5: RelatedAccountSalesTeam, etc. - try to extract
    if (relatedListName.startsWith('Related')) {
      // RelatedAccountSalesTeam -> AccountSalesTeam
      const name = relatedListName.replace(/^Related/, '').replace(/List$/, '');
      // Skip if it's a special type
      if (['AccountContact', 'AccountCampaign', 'AccountSales'].some(s => name.startsWith(s))) {
        return null; // Junction/special relationship
      }
      return name;
    }

    return null;
  }

  /**
   * Normalize related list field names from OBJECT.FIELD format to Object.Field
   *
   * Examples:
   * - "CASES.REASON" -> "Case.Reason"
   * - "CASES.CASE_NUMBER" -> "Case.CaseNumber"
   * - "CONTRACT.CONTRACT_NUMBER" -> "Contract.ContractNumber"
   * - "Custom_Field__c" -> null (needs object context)
   */
  normalizeRelatedListField(fieldName, objectName) {
    if (!fieldName) return null;

    // Skip special column types that aren't real fields
    if (fieldName.includes('CORE.USERS') ||
        fieldName.includes('ACTIVITY.') ||
        fieldName.includes('MEMBER_') ||
        fieldName.includes('TEAM_MEMBER') ||
        fieldName === 'NAME' ||
        fieldName === 'FULL_NAME' ||
        fieldName === 'OWNER_NAME' ||
        fieldName === 'CREATEDBY_USER' ||
        fieldName === 'UPDATEDBY_USER' ||
        fieldName === 'CREATED_DATE' ||
        fieldName === 'LAST_UPDATE') {
      return null;
    }

    // Handle OBJECT.FIELD format (standard objects in related lists)
    if (fieldName.includes('.')) {
      const parts = fieldName.split('.');
      if (parts.length === 2) {
        const objPart = parts[0];
        const fieldPart = parts[1];

        // Map standard object prefixes to API names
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
          'SALES': 'Account', // SALES.ACCOUNT.NAME
          'CM': 'CampaignMember',
          'ACCCONRELATION': 'AccountContactRelation'
        };

        const normalizedObj = objectMap[objPart] || objPart;

        // Convert FIELD_NAME to FieldName (remove underscores, title case)
        // But keep __c suffix for custom fields
        let normalizedField = fieldPart;
        if (!fieldPart.endsWith('__c')) {
          // Standard field: CASE_NUMBER -> CaseNumber
          normalizedField = fieldPart.split('_')
            .map(part => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
            .join('');

          // Fix common field name mappings
          const fieldMap = {
            'CaseNumber': 'CaseNumber',
            'ContractNumber': 'ContractNumber',
            'CreatedDateDateOnly': 'CreatedDate',
            'ClosedDate': 'ClosedDate',
            'Subject': 'Subject',
            'Status': 'Status',
            'Priority': 'Priority',
            'Reason': 'Reason',
            'Name': 'Name'
          };
          normalizedField = fieldMap[normalizedField] || normalizedField;
        }

        return `${normalizedObj}.${normalizedField}`;
      }
    }

    // Handle custom fields with __c suffix - prefix with the related object
    if (fieldName.endsWith('__c')) {
      return `${objectName}.${fieldName}`;
    }

    return null;
  }
}
