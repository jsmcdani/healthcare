/**
 * ReportCollector - Collects Report metadata via Metadata API
 *
 * Reports require folder iteration (FolderBasedCollector pattern).
 * Reports directly reference fields for columns, filters, groupings.
 * Critical for hypothetical analysis - "what reports use this field?"
 *
 * IMPORTANT: Report fields come as API names like STAGE_NAME, ACCOUNT_NAME
 * without object prefixes. We must extract object from reportType and
 * convert field names to Object.Field format for proper graph edges.
 */
import { FolderBasedCollector } from '../base/FolderBasedCollector.js';

export class ReportCollector extends FolderBasedCollector {
  get name() { return 'ReportCollector'; }
  get metadataType() { return 'Report'; }
  get folderType() { return 'ReportFolder'; }
  get collectionName() { return 'reports'; }

  // Standard field API name to standard field name mapping
  static STANDARD_FIELD_MAP = {
    // Common standard fields - API name to actual field name
    'STAGE_NAME': 'StageName',
    'ACCOUNT_NAME': 'Account.Name',  // Relationship
    'ACCOUNT_ID': 'AccountId',
    'ACCOUNT_TYPE': 'Account.Type',
    'ACCOUNT_OWNER': 'Account.OwnerId',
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
    'CREATED_BY': 'CreatedById',
    'LAST_MODIFIED_BY': 'LastModifiedById',
    'AMOUNT': 'Amount',
    'CLOSE_DATE': 'CloseDate',
    'PROBABILITY': 'Probability',
    'EXPECTED_REVENUE': 'ExpectedRevenue',
    'FISCAL_QUARTER': 'FiscalQuarter',
    'FISCAL_YEAR': 'FiscalYear',
    'LEAD_SOURCE': 'LeadSource',
    'NEXT_STEP': 'NextStep',
    'DESCRIPTION': 'Description',
    'EMAIL': 'Email',
    'PHONE': 'Phone',
    'MOBILE': 'MobilePhone',
    'WEBSITE': 'Website',
    'INDUSTRY': 'Industry',
    'RATING': 'Rating',
    'ANNUAL_REVENUE': 'AnnualRevenue',
    'NUMBER_OF_EMPLOYEES': 'NumberOfEmployees',
    'COMPANY': 'Company',
    'TITLE': 'Title',
    'FIRST_NAME': 'FirstName',
    'LAST_NAME': 'LastName',
    'STREET': 'Street',
    'CITY': 'City',
    'STATE': 'State',
    'POSTAL_CODE': 'PostalCode',
    'COUNTRY': 'Country',
    'CONVERTED': 'IsConverted',
    'CONVERTED_DATE': 'ConvertedDate',
    'CONVERTED_ACCOUNT_ID': 'ConvertedAccountId',
    'CONVERTED_CONTACT_ID': 'ConvertedContactId',
    'CONVERTED_OPPORTUNITY_ID': 'ConvertedOpportunityId',
    'IS_CLOSED': 'IsClosed',
    'IS_WON': 'IsWon',
    'FORECASTCATEGORY': 'ForecastCategory',
    'FORECAST_CATEGORY_NAME': 'ForecastCategoryName',
    'HAS_OPPORTUNITY_LINE_ITEM': 'HasOpportunityLineItem',
    'CONTACT_ID': 'ContactId',
    'CONTRACT_ID': 'ContractId',
    'PRICEBOOK2_ID': 'Pricebook2Id',
    'CAMPAIGN_ID': 'CampaignId',
    'IS_DELETED': 'IsDeleted',
    'SYSTEM_MODSTAMP': 'SystemModstamp'
  };

  // Report type to object mapping (standard report types)
  static REPORT_TYPE_MAP = {
    'Opportunity': 'Opportunity',
    'OpportunityHistory': 'Opportunity',
    'Lead': 'Lead',
    'Account': 'Account',
    'Contact': 'Contact',
    'Case': 'Case',
    'CaseHistory': 'Case',
    'Task': 'Task',
    'Event': 'Event',
    'Activity': 'Activity',
    'Campaign': 'Campaign',
    'CampaignMember': 'CampaignMember',
    'Contract': 'Contract',
    'User': 'User',
    'Product2': 'Product2',
    'OpportunityLineItem': 'OpportunityLineItem',
    'Quote': 'Quote',
    'Order': 'Order',
    'OrderItem': 'OrderItem',
    'Asset': 'Asset',
    'Solution': 'Solution',
    'Document': 'Document',
    'ContentDocument': 'ContentDocument',
    'Attachment': 'Attachment'
  };

  async transform(items, orgId, snapshotId) {
    return items.map(report => {
      const objectName = this.extractObjectFromReportType(report.reportType);
      return {
        fullName: report.fullName,
        name: report.name || report.fullName,
        description: report.description,
        folderName: report.fullName.includes('/') ? report.fullName.split('/')[0] : null,
        reportType: report.reportType,
        objectName, // Store for EdgeBuilder
        format: report.format,
        // Field references in columns
        columns: report.columns,
        // Field references in filters
        filter: report.filter,
        // Field references in groupings
        groupingsDown: report.groupingsDown,
        groupingsAcross: report.groupingsAcross,
        // Time frame
        timeFrameFilter: report.timeFrameFilter,
        // Cross filters
        crossFilters: report.crossFilters,
        // Bucket fields
        buckets: report.buckets,
        // Chart
        chart: report.chart,
        // Extract all field references WITH Object.Field format
        fieldReferences: this.extractFieldReferences(report, objectName)
      };
    });
  }

  /**
   * Extract object name from reportType
   * Examples: "Opportunity", "AccountList", "OpportunityHistory", "CustomObject__c"
   */
  extractObjectFromReportType(reportType) {
    if (!reportType) return 'Unknown';

    // Check direct mapping first
    if (ReportCollector.REPORT_TYPE_MAP[reportType]) {
      return ReportCollector.REPORT_TYPE_MAP[reportType];
    }

    // Custom object reports: "CustomObject__c"
    if (reportType.endsWith('__c')) {
      return reportType;
    }

    // List reports: "AccountList" -> "Account"
    if (reportType.endsWith('List')) {
      return reportType.slice(0, -4);
    }

    // History reports: "OpportunityHistory" -> "Opportunity"
    if (reportType.endsWith('History')) {
      return reportType.slice(0, -7);
    }

    // Default: assume report type IS the object name
    return reportType;
  }

  /**
   * Convert report field API name to standard Object.Field format
   */
  normalizeFieldName(rawField, objectName) {
    if (!rawField) return null;

    // Handle non-string values (arrays, objects)
    if (typeof rawField !== 'string') {
      if (rawField && typeof rawField === 'object' && !Array.isArray(rawField)) {
        const extracted = rawField.field || rawField.column || rawField.name;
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

    // Already has object prefix (e.g., "Account.Name")
    if (rawField.includes('.')) {
      return rawField;
    }

    // Custom field (ends with __c)
    if (rawField.endsWith('__c')) {
      return `${objectName}.${rawField}`;
    }

    // Check standard field mapping
    const mapped = ReportCollector.STANDARD_FIELD_MAP[rawField.toUpperCase()];
    if (mapped) {
      // If mapped contains dot, it's a relationship - return as is
      if (mapped.includes('.')) {
        return mapped;
      }
      return `${objectName}.${mapped}`;
    }

    // Unmapped standard field - try to convert from API format
    // e.g., "STAGE_NAME" -> "StageName" (but this is best-effort)
    const camelCase = rawField.toLowerCase()
      .split('_')
      .map((word, i) => i === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1))
      .join('');

    return `${objectName}.${camelCase.charAt(0).toUpperCase() + camelCase.slice(1)}`;
  }

  /**
   * Extract field references from report columns, filters, groupings
   * Converts raw API names to Object.Field format
   */
  extractFieldReferences(report, objectName) {
    const fields = new Set();

    const addField = (rawField) => {
      const normalized = this.normalizeFieldName(rawField, objectName);
      if (normalized) {
        fields.add(normalized);
      }
    };

    // Extract from columns
    if (report.columns) {
      const columns = Array.isArray(report.columns) ? report.columns : [report.columns];
      for (const col of columns) {
        if (col.field) addField(col.field);
      }
    }

    // Extract from groupingsDown
    if (report.groupingsDown) {
      const groupings = Array.isArray(report.groupingsDown) ? report.groupingsDown : [report.groupingsDown];
      for (const group of groupings) {
        if (group.field) addField(group.field);
      }
    }

    // Extract from groupingsAcross
    if (report.groupingsAcross) {
      const groupings = Array.isArray(report.groupingsAcross) ? report.groupingsAcross : [report.groupingsAcross];
      for (const group of groupings) {
        if (group.field) addField(group.field);
      }
    }

    // Extract from filter criteria
    if (report.filter?.criteriaItems) {
      const criteria = Array.isArray(report.filter.criteriaItems) ? report.filter.criteriaItems : [report.filter.criteriaItems];
      for (const criterion of criteria) {
        if (criterion.column) addField(criterion.column);
      }
    }

    // Extract from chart (summary fields)
    if (report.chart?.summaryAxisLocations) {
      const summaries = Array.isArray(report.chart.summaryAxisLocations)
        ? report.chart.summaryAxisLocations
        : [report.chart.summaryAxisLocations];
      for (const summary of summaries) {
        if (summary.field) addField(summary.field);
      }
    }

    // Extract from buckets
    if (report.buckets) {
      const buckets = Array.isArray(report.buckets) ? report.buckets : [report.buckets];
      for (const bucket of buckets) {
        if (bucket.sourceColumnName) addField(bucket.sourceColumnName);
      }
    }

    return Array.from(fields);
  }
}
