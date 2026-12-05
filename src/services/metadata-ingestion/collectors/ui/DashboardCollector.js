/**
 * DashboardCollector - Collects Dashboard metadata via Metadata API
 *
 * Dashboards require folder iteration (FolderBasedCollector pattern).
 * Critical for hypothetical analysis - "what dashboards use this field?"
 *
 * IMPORTANT: Dashboard field references come as API names without object prefixes.
 * We must extract object from report references and normalize field names.
 */
import { FolderBasedCollector } from '../base/FolderBasedCollector.js';

export class DashboardCollector extends FolderBasedCollector {
  get name() { return 'DashboardCollector'; }
  get metadataType() { return 'Dashboard'; }
  get folderType() { return 'DashboardFolder'; }
  get collectionName() { return 'dashboards'; }

  // Standard field API name to standard field name mapping (same as ReportCollector)
  static STANDARD_FIELD_MAP = {
    'STAGE_NAME': 'StageName',
    'ACCOUNT_NAME': 'Account.Name',
    'ACCOUNT_ID': 'AccountId',
    'ACCOUNT_TYPE': 'Account.Type',
    'OWNER_FULL_NAME': 'Owner.Name',
    'OWNER': 'OwnerId',
    'TYPE': 'Type',
    'RECORDTYPE': 'RecordTypeId',
    'RECORD_TYPE': 'RecordTypeId',
    'STATUS': 'Status',
    'LEAD_STATUS': 'Status',
    'NAME': 'Name',
    'FULL_NAME': 'Name',
    'ID': 'Id',
    'CREATED_DATE': 'CreatedDate',
    'LAST_UPDATE': 'LastModifiedDate',
    'AMOUNT': 'Amount',
    'CLOSE_DATE': 'CloseDate',
    'PROBABILITY': 'Probability',
    'EXPECTED_REVENUE': 'ExpectedRevenue',
    'LEAD_SOURCE': 'LeadSource',
    'EMAIL': 'Email',
    'PHONE': 'Phone',
    'INDUSTRY': 'Industry',
    'RATING': 'Rating',
    'COMPANY': 'Company',
    'TITLE': 'Title',
    'FIRST_NAME': 'FirstName',
    'LAST_NAME': 'LastName',
    'IS_CLOSED': 'IsClosed',
    'IS_WON': 'IsWon'
  };

  async transform(items, orgId, snapshotId) {
    return items.map(dashboard => {
      // Try to extract object context from components
      const objectContext = this.extractObjectContext(dashboard);

      return {
        fullName: dashboard.fullName,
        name: dashboard.fullName,
        title: dashboard.title || dashboard.fullName,
        description: dashboard.description,
        folderName: dashboard.fullName.includes('/') ? dashboard.fullName.split('/')[0] : null,
        runningUser: dashboard.runningUser,
        dashboardType: dashboard.dashboardType,
        leftSection: dashboard.leftSection,
        middleSection: dashboard.middleSection,
        rightSection: dashboard.rightSection,
        dashboardFilters: dashboard.dashboardFilters,
        // Store object context for EdgeBuilder
        objectName: objectContext,
        // Extract components that reference fields
        components: this.extractComponents(dashboard),
        // Extract field references WITH Object.Field format
        fieldReferences: this.extractFieldReferences(dashboard, objectContext)
      };
    });
  }

  extractComponents(dashboard) {
    const components = [];
    const sections = ['leftSection', 'middleSection', 'rightSection'];

    for (const section of sections) {
      if (dashboard[section]?.components) {
        const sectionComponents = Array.isArray(dashboard[section].components)
          ? dashboard[section].components
          : [dashboard[section].components];
        components.push(...sectionComponents);
      }
    }

    return components;
  }

  /**
   * Try to extract object context from dashboard components
   * Components reference reports which have reportType
   */
  extractObjectContext(dashboard) {
    const sections = ['leftSection', 'middleSection', 'rightSection'];

    for (const section of sections) {
      if (dashboard[section]?.components) {
        const components = Array.isArray(dashboard[section].components)
          ? dashboard[section].components
          : [dashboard[section].components];

        for (const comp of components) {
          // Try to get object from report reference
          if (comp.report) {
            // Report name might indicate object: "OpportunityReport" -> "Opportunity"
            const reportName = comp.report;
            for (const obj of ['Opportunity', 'Lead', 'Account', 'Contact', 'Case', 'Task', 'Event', 'Campaign']) {
              if (reportName.toLowerCase().includes(obj.toLowerCase())) {
                return obj;
              }
            }
          }
          // Try to get from grouping column which often has object prefix
          if (comp.groupingColumn && comp.groupingColumn.includes('.')) {
            const obj = comp.groupingColumn.split('.')[0];
            if (!['Owner', 'Account', 'Contact'].includes(obj)) { // Skip relationship prefixes
              return obj;
            }
          }
        }
      }
    }

    // Default to Unknown if can't determine
    return 'Unknown';
  }

  /**
   * Normalize field name to Object.Field format
   */
  normalizeFieldName(rawField, objectName) {
    if (!rawField) return null;

    // Handle non-string values (arrays, objects)
    if (typeof rawField !== 'string') {
      // If it's an object with a column or field property, extract it
      if (rawField && typeof rawField === 'object' && !Array.isArray(rawField)) {
        const extracted = rawField.column || rawField.field || rawField.name;
        if (typeof extracted === 'string') {
          rawField = extracted;
        } else {
          return null;
        }
      } else {
        return null;
      }
    }

    // Final string check
    if (typeof rawField !== 'string') {
      return null;
    }

    // Already has object prefix
    if (rawField.includes('.')) {
      return rawField;
    }

    // Custom field
    if (rawField.endsWith('__c')) {
      return `${objectName}.${rawField}`;
    }

    // Check standard field mapping
    const mapped = DashboardCollector.STANDARD_FIELD_MAP[rawField.toUpperCase()];
    if (mapped) {
      if (mapped.includes('.')) {
        return mapped;
      }
      return `${objectName}.${mapped}`;
    }

    // Best effort conversion from API format
    const camelCase = rawField.toLowerCase()
      .split('_')
      .map((word, i) => i === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1))
      .join('');

    return `${objectName}.${camelCase.charAt(0).toUpperCase() + camelCase.slice(1)}`;
  }

  /**
   * Extract field references from dashboard components
   * Converts raw API names to Object.Field format
   */
  extractFieldReferences(dashboard, objectName) {
    const fields = new Set();
    const sections = ['leftSection', 'middleSection', 'rightSection'];

    const addField = (rawField, compObject = null) => {
      // Use component-specific object if available, else dashboard default
      const obj = compObject || objectName;
      const normalized = this.normalizeFieldName(rawField, obj);
      if (normalized) {
        fields.add(normalized);
      }
    };

    for (const section of sections) {
      if (dashboard[section]?.components) {
        const components = Array.isArray(dashboard[section].components)
          ? dashboard[section].components
          : [dashboard[section].components];

        for (const comp of components) {
          // Try to get component-specific object from report name
          let compObject = null;
          if (comp.report) {
            for (const obj of ['Opportunity', 'Lead', 'Account', 'Contact', 'Case', 'Task', 'Event', 'Campaign']) {
              if (comp.report.toLowerCase().includes(obj.toLowerCase())) {
                compObject = obj;
                break;
              }
            }
          }

          // Dashboard components may have field references in filters
          if (comp.dashboardFilterColumns) {
            const filters = Array.isArray(comp.dashboardFilterColumns)
              ? comp.dashboardFilterColumns
              : [comp.dashboardFilterColumns];
            for (const filter of filters) {
              if (filter.column) addField(filter.column, compObject);
            }
          }
          // Check grouping field
          if (comp.groupingColumn) addField(comp.groupingColumn, compObject);
          // Check chart aggregate field
          if (comp.aggregateField) addField(comp.aggregateField, compObject);
          // Check sort column
          if (comp.sortColumn) addField(comp.sortColumn, compObject);
        }
      }
    }

    // Extract from dashboard filters
    if (dashboard.dashboardFilters) {
      const filters = Array.isArray(dashboard.dashboardFilters)
        ? dashboard.dashboardFilters
        : [dashboard.dashboardFilters];
      for (const filter of filters) {
        if (filter.filterColumn) addField(filter.filterColumn);
      }
    }

    return Array.from(fields);
  }
}
