// src/services/RecordOperationsService.js
import { Logger } from '../utils/logger.js';
import { ValidationError, AppError } from '../utils/errors.js';

export class RecordOperationsService {
  constructor(orchestrator, eventSystem, sfConnector, metadataInspectionService) {
    this.orchestrator = orchestrator;
    this.eventSystem = eventSystem;
    this.sfConnector = sfConnector;
    this.metadataInspectionService = metadataInspectionService;
    this.logger = new Logger('RecordOperationsService');
  }

  /**
   * Query records with flexible SOQL building and advanced features
   */
  async queryRecords(orgId, userId, options = {}) {
    const {
      objectType,
      fields = 'Id,Name',
      where = null,
      orderBy = null,
      limit = 20,
      offset = 0,
      includeDeleted = false,
      useCache = true,
      explainPlan = false,
      validateQuery = true,
      returnMetadata = false
    } = options;

    if (!objectType) {
      throw new ValidationError('objectType parameter is required');
    }

    if (limit > 2000) {
      throw new ValidationError('Limit cannot exceed 2000 records');
    }

    const cacheKey = `records:query:${orgId}:${this.generateQueryHash(options)}`;

    try {
      // Check cache first
      if (useCache && this.orchestrator.cache) {
        const cached = await this.orchestrator.cache.getJSON(cacheKey);
        if (cached) {
          this.logger.debug(`Cache hit for query: ${objectType}`);
          return {
            success: true,
            records: cached.records,
            totalCount: cached.totalCount,
            metadata: { ...cached.metadata, fromCache: true },
            timestamp: new Date().toISOString()
          };
        }
      }

      // Validate object exists
      if (validateQuery) {
        await this.validateObjectExists(orgId, objectType);
        await this.validateFields(orgId, objectType, fields);
      }

      // Build SOQL query
      const soql = this.buildSOQLQuery({
        objectType,
        fields,
        where,
        orderBy,
        limit,
        offset,
        includeDeleted
      });

      this.logger.info(`Executing SOQL query for ${objectType}`, {
        orgId,
        userId,
        soql: soql.substring(0, 100) + '...',
        limit
      });

      // Execute query with explain plan if requested
      let queryResult;
      let queryPlan = null;

      if (explainPlan) {
        // First get the explain plan
        try {
          queryPlan = await this.sfConnector.request({
            method: 'GET',
            url: `/query/?explain=${encodeURIComponent(soql)}`
          });
        } catch (error) {
          this.logger.warn('Failed to get query plan:', error);
        }
      }

      // Execute the actual query
      queryResult = await this.sfConnector.query(soql);

      // Process records
      const records = this.processQueryResults(queryResult.records, objectType);

      // Get total count if needed (separate query for performance)
      let totalCount = queryResult.totalSize;
      if (where && limit > 0 && queryResult.records.length === limit) {
        totalCount = await this.getTotalCount(orgId, objectType, where, includeDeleted);
      }

      // Generate query metadata
      const queryMetadata = {
        objectType,
        fields: fields.split(',').map(f => f.trim()),
        whereClause: where,
        orderBy,
        limit,
        offset,
        includeDeleted,
        executionTime: queryResult.executionTime || 0,
        recordsReturned: records.length,
        totalCount,
        queryPlan,
        fromCache: false,
        queryHash: this.generateQueryHash(options),
        executedAt: new Date().toISOString()
      };

      // Add object metadata if requested
      if (returnMetadata) {
        queryMetadata.objectMetadata = await this.metadataInspectionService.describeObject(
          orgId, 
          userId, 
          objectType, 
          { includeFields: true, useCache: true }
        );
      }

      // Cache the results
      if (useCache && this.orchestrator.cache) {
        const cacheData = { records, totalCount, metadata: queryMetadata };
        await this.orchestrator.cache.setJSON(cacheKey, cacheData, 300); // 5 minutes
      }

      // Store query analytics
      await this.storeQueryAnalytics(orgId, userId, {
        objectType,
        recordsReturned: records.length,
        executionTime: queryMetadata.executionTime,
        hasWhereClause: !!where,
        limit,
        timestamp: new Date().toISOString()
      });

      // Emit analytics event
      this.eventSystem.emitEvent('records:query_executed', {
        orgId,
        userId,
        objectType,
        recordsReturned: records.length,
        executionTime: queryMetadata.executionTime,
        limit
      });

      this.logger.info(`Query executed successfully for ${objectType}`, {
        orgId,
        recordsReturned: records.length,
        executionTime: queryMetadata.executionTime
      });

      return {
        success: true,
        records,
        totalCount,
        metadata: queryMetadata,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error(`Failed to query ${objectType} records:`, error);
      throw new AppError('Failed to query records', 500, 'QUERY_ERROR', {
        objectType,
        originalError: error.message
      });
    }
  }

  /**
   * Create a new record with validation and error handling
   */
  async createRecord(orgId, userId, objectType, fieldValues, options = {}) {
    const {
      validateFields = true,
      runTriggers = true,
      bypassWorkflows = false,
      allowDuplicates = false,
      returnCreatedRecord = false,
      trackHistory = true
    } = options;

    if (!objectType) {
      throw new ValidationError('objectType is required');
    }

    if (!fieldValues || Object.keys(fieldValues).length === 0) {
      throw new ValidationError('fieldValues are required');
    }

    try {
      this.logger.info(`Creating ${objectType} record`, {
        orgId,
        userId,
        fieldCount: Object.keys(fieldValues).length
      });

      // Validate object and fields
      if (validateFields) {
        await this.validateObjectExists(orgId, objectType);
        await this.validateFieldsForCreate(orgId, objectType, fieldValues);
      }

      // Check for duplicates if requested
      if (!allowDuplicates) {
        const duplicates = await this.checkForDuplicates(orgId, objectType, fieldValues);
        if (duplicates.length > 0) {
          return {
            success: false,
            error: 'Duplicate records found',
            duplicates,
            timestamp: new Date().toISOString()
          };
        }
      }

      // Prepare record data
      const recordData = this.prepareRecordData(fieldValues);

      // Create the record using Salesforce REST API
      const createResult = await this.sfConnector.request({
        method: 'POST',
        url: `/sobjects/${objectType}/`,
        body: recordData
      });

      if (!createResult.success) {
        throw new AppError('Record creation failed', 400, 'CREATE_FAILED', {
          errors: createResult.errors
        });
      }

      const recordId = createResult.id;

      // Get the created record if requested
      let createdRecord = null;
      if (returnCreatedRecord) {
        createdRecord = await this.getRecordById(orgId, objectType, recordId);
      }

      // Store operation analytics
      await this.storeOperationAnalytics(orgId, userId, {
        operation: 'create',
        objectType,
        recordId,
        fieldCount: Object.keys(fieldValues).length,
        timestamp: new Date().toISOString()
      });

      // Track history if requested
      if (trackHistory) {
        await this.trackRecordHistory(orgId, userId, 'create', objectType, recordId, {
          fieldValues,
          createdAt: new Date().toISOString()
        });
      }

      // Emit analytics event
      this.eventSystem.emitEvent('records:record_created', {
        orgId,
        userId,
        objectType,
        recordId,
        fieldCount: Object.keys(fieldValues).length
      });

      this.logger.info(`Successfully created ${objectType} record`, {
        orgId,
        userId,
        recordId
      });

      return {
        success: true,
        recordId,
        createdRecord,
        metadata: {
          objectType,
          fieldCount: Object.keys(fieldValues).length,
          runTriggers,
          bypassWorkflows,
          createdAt: new Date().toISOString()
        },
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error(`Failed to create ${objectType} record:`, error);
      throw new AppError('Failed to create record', 500, 'CREATE_ERROR', {
        objectType,
        originalError: error.message
      });
    }
  }

  /**
   * Update an existing record with comprehensive validation
   */
  async updateRecord(orgId, userId, objectType, recordId, fieldValues, options = {}) {
    const {
      validateFields = true,
      runTriggers = true,
      bypassWorkflows = false,
      returnUpdatedRecord = false,
      trackHistory = true,
      checkConcurrency = false,
      lastModifiedDate = null
    } = options;

    if (!objectType || !recordId) {
      throw new ValidationError('objectType and recordId are required');
    }

    if (!fieldValues || Object.keys(fieldValues).length === 0) {
      throw new ValidationError('fieldValues are required');
    }

    // Validate Salesforce ID format
    if (!this.isValidSalesforceId(recordId)) {
      throw new ValidationError('Invalid Salesforce record ID format');
    }

    try {
      this.logger.info(`Updating ${objectType} record ${recordId}`, {
        orgId,
        userId,
        fieldCount: Object.keys(fieldValues).length
      });

      // Validate object and fields
      if (validateFields) {
        await this.validateObjectExists(orgId, objectType);
        await this.validateFieldsForUpdate(orgId, objectType, fieldValues);
      }

      // Check if record exists and get current state
      const currentRecord = await this.getRecordById(orgId, objectType, recordId);
      if (!currentRecord) {
        throw new ValidationError(`Record not found: ${recordId}`);
      }

      // Check for concurrency conflicts if requested
      if (checkConcurrency && lastModifiedDate) {
        const recordLastModified = new Date(currentRecord.LastModifiedDate);
        const clientLastModified = new Date(lastModifiedDate);
        
        if (recordLastModified > clientLastModified) {
          throw new AppError('Record has been modified by another user', 409, 'CONCURRENCY_CONFLICT', {
            serverLastModified: recordLastModified.toISOString(),
            clientLastModified: clientLastModified.toISOString()
          });
        }
      }

      // Track changes for history
      const changes = trackHistory ? this.calculateFieldChanges(currentRecord, fieldValues) : null;

      // Prepare update data
      const updateData = this.prepareRecordData(fieldValues);

      // Update the record using Salesforce REST API
      const updateResult = await this.sfConnector.request({
        method: 'PATCH',
        url: `/sobjects/${objectType}/${recordId}`,
        body: updateData
      });

      // Salesforce PATCH returns 204 No Content on success
      if (updateResult.status && updateResult.status !== 204) {
        throw new AppError('Record update failed', updateResult.status, 'UPDATE_FAILED', {
          errors: updateResult.errors
        });
      }

      // Get the updated record if requested
      let updatedRecord = null;
      if (returnUpdatedRecord) {
        updatedRecord = await this.getRecordById(orgId, objectType, recordId);
      }

      // Store operation analytics
      await this.storeOperationAnalytics(orgId, userId, {
        operation: 'update',
        objectType,
        recordId,
        fieldCount: Object.keys(fieldValues).length,
        changesCount: changes ? changes.length : 0,
        timestamp: new Date().toISOString()
      });

      // Track history if requested
      if (trackHistory && changes && changes.length > 0) {
        await this.trackRecordHistory(orgId, userId, 'update', objectType, recordId, {
          changes,
          updatedAt: new Date().toISOString()
        });
      }

      // Emit analytics event
      this.eventSystem.emitEvent('records:record_updated', {
        orgId,
        userId,
        objectType,
        recordId,
        fieldCount: Object.keys(fieldValues).length,
        changesCount: changes ? changes.length : 0
      });

      this.logger.info(`Successfully updated ${objectType} record ${recordId}`, {
        orgId,
        userId,
        changesCount: changes ? changes.length : 0
      });

      return {
        success: true,
        recordId,
        updatedRecord,
        changes,
        metadata: {
          objectType,
          fieldCount: Object.keys(fieldValues).length,
          changesCount: changes ? changes.length : 0,
          runTriggers,
          bypassWorkflows,
          updatedAt: new Date().toISOString()
        },
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error(`Failed to update ${objectType} record ${recordId}:`, error);
      throw new AppError('Failed to update record', 500, 'UPDATE_ERROR', {
        objectType,
        recordId,
        originalError: error.message
      });
    }
  }

  /**
   * Delete a record with safety checks
   */
  async deleteRecord(orgId, userId, objectType, recordId, options = {}) {
    const {
      hardDelete = false,
      checkDependencies = true,
      trackHistory = true,
      allowCascade = false
    } = options;

    if (!objectType || !recordId) {
      throw new ValidationError('objectType and recordId are required');
    }

    if (!this.isValidSalesforceId(recordId)) {
      throw new ValidationError('Invalid Salesforce record ID format');
    }

    try {
      this.logger.info(`Deleting ${objectType} record ${recordId}`, {
        orgId,
        userId,
        hardDelete
      });

      // Check if record exists and get current state for history
      const currentRecord = await this.getRecordById(orgId, objectType, recordId);
      if (!currentRecord) {
        throw new ValidationError(`Record not found: ${recordId}`);
      }

      // Check for dependencies if requested
      if (checkDependencies) {
        const dependencies = await this.checkRecordDependencies(orgId, objectType, recordId);
        if (dependencies.length > 0 && !allowCascade) {
          throw new AppError('Record has dependencies that prevent deletion', 400, 'DEPENDENCIES_EXIST', {
            dependencies
          });
        }
      }

      // Delete the record
      const deleteResult = await this.sfConnector.request({
        method: 'DELETE',
        url: `/sobjects/${objectType}/${recordId}`
      });

      // Salesforce DELETE returns 204 No Content on success
      if (deleteResult.status && deleteResult.status !== 204) {
        throw new AppError('Record deletion failed', deleteResult.status, 'DELETE_FAILED', {
          errors: deleteResult.errors
        });
      }

      // Store operation analytics
      await this.storeOperationAnalytics(orgId, userId, {
        operation: 'delete',
        objectType,
        recordId,
        hardDelete,
        timestamp: new Date().toISOString()
      });

      // Track history if requested
      if (trackHistory) {
        await this.trackRecordHistory(orgId, userId, 'delete', objectType, recordId, {
          deletedRecord: currentRecord,
          deletedAt: new Date().toISOString(),
          hardDelete
        });
      }

      // Emit analytics event
      this.eventSystem.emitEvent('records:record_deleted', {
        orgId,
        userId,
        objectType,
        recordId,
        hardDelete
      });

      this.logger.info(`Successfully deleted ${objectType} record ${recordId}`, {
        orgId,
        userId
      });

      return {
        success: true,
        recordId,
        deletedRecord: currentRecord,
        metadata: {
          objectType,
          hardDelete,
          deletedAt: new Date().toISOString()
        },
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error(`Failed to delete ${objectType} record ${recordId}:`, error);
      throw new AppError('Failed to delete record', 500, 'DELETE_ERROR', {
        objectType,
        recordId,
        originalError: error.message
      });
    }
  }

  /**
   * Bulk operations for multiple records
   */
  async bulkOperation(orgId, userId, operation, objectType, records, options = {}) {
    const {
      batchSize = 200,
      stopOnError = false,
      trackHistory = true,
      validateAll = true
    } = options;

    if (!['create', 'update', 'delete'].includes(operation)) {
      throw new ValidationError('Invalid operation. Must be create, update, or delete');
    }

    if (!objectType) {
      throw new ValidationError('objectType is required');
    }

    if (!Array.isArray(records) || records.length === 0) {
      throw new ValidationError('records array is required and cannot be empty');
    }

    if (records.length > 10000) {
      throw new ValidationError('Maximum 10,000 records per bulk operation');
    }

    try {
      this.logger.info(`Starting bulk ${operation} for ${objectType}`, {
        orgId,
        userId,
        recordCount: records.length,
        batchSize
      });

      const results = {
        operation,
        objectType,
        totalRecords: records.length,
        successCount: 0,
        errorCount: 0,
        results: [],
        errors: [],
        startedAt: new Date().toISOString(),
        completedAt: null
      };

      // Process records in batches
      for (let i = 0; i < records.length; i += batchSize) {
        const batch = records.slice(i, i + batchSize);
        
        try {
          const batchResults = await this.processBatch(
            orgId, 
            userId, 
            operation, 
            objectType, 
            batch, 
            { validateAll, trackHistory }
          );
          
          results.successCount += batchResults.successCount;
          results.errorCount += batchResults.errorCount;
          results.results.push(...batchResults.results);
          results.errors.push(...batchResults.errors);
          
        } catch (error) {
          if (stopOnError) {
            throw error;
          }
          
          // Log batch error and continue
          this.logger.error(`Batch error in bulk ${operation}:`, error);
          results.errors.push({
            batchIndex: Math.floor(i / batchSize),
            error: error.message
          });
        }
      }

      results.completedAt = new Date().toISOString();

      // Store bulk operation analytics
      await this.storeOperationAnalytics(orgId, userId, {
        operation: `bulk_${operation}`,
        objectType,
        totalRecords: results.totalRecords,
        successCount: results.successCount,
        errorCount: results.errorCount,
        duration: new Date(results.completedAt) - new Date(results.startedAt),
        timestamp: new Date().toISOString()
      });

      // Emit analytics event
      this.eventSystem.emitEvent('records:bulk_operation_completed', {
        orgId,
        userId,
        operation,
        objectType,
        totalRecords: results.totalRecords,
        successCount: results.successCount,
        errorCount: results.errorCount
      });

      this.logger.info(`Bulk ${operation} completed for ${objectType}`, {
        orgId,
        successCount: results.successCount,
        errorCount: results.errorCount
      });

      return {
        success: results.errorCount === 0,
        results,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error(`Bulk ${operation} failed for ${objectType}:`, error);
      throw new AppError(`Bulk ${operation} failed`, 500, 'BULK_OPERATION_ERROR', {
        operation,
        objectType,
        originalError: error.message
      });
    }
  }

  // Helper Methods

  buildSOQLQuery(options) {
    const { objectType, fields, where, orderBy, limit, offset, includeDeleted } = options;
    
    let query = `SELECT ${fields} FROM ${objectType}`;
    
    if (where) {
      query += ` WHERE ${where}`;
    }
    
    if (orderBy) {
      query += ` ORDER BY ${orderBy}`;
    }
    
    if (limit) {
      query += ` LIMIT ${limit}`;
    }
    
    if (offset) {
      query += ` OFFSET ${offset}`;
    }
    
    if (includeDeleted) {
      query += ' ALL ROWS';
    }
    
    return query;
  }

  generateQueryHash(options) {
    const hashInput = JSON.stringify(options);
    return Buffer.from(hashInput).toString('base64').substring(0, 16);
  }

  async validateObjectExists(orgId, objectType) {
    try {
      await this.sfConnector.request({
        method: 'GET',
        url: `/sobjects/${objectType}/describe/`
      });
    } catch (error) {
      if (error.statusCode === 404) {
        throw new ValidationError(`Object type not found: ${objectType}`);
      }
      throw error;
    }
  }

  async validateFields(orgId, objectType, fieldsString) {
    const fields = fieldsString.split(',').map(f => f.trim());
    
    // Get object describe to validate fields
    const describe = await this.sfConnector.request({
      method: 'GET',
      url: `/sobjects/${objectType}/describe/`
    });
    
    const validFields = describe.fields.map(field => field.name.toLowerCase());
    const invalidFields = fields.filter(field => 
      !validFields.includes(field.toLowerCase()) && 
      field.toLowerCase() !== 'id'
    );
    
    if (invalidFields.length > 0) {
      throw new ValidationError(`Invalid fields for ${objectType}: ${invalidFields.join(', ')}`);
    }
  }

  async validateFieldsForCreate(orgId, objectType, fieldValues) {
    const describe = await this.sfConnector.request({
      method: 'GET',
      url: `/sobjects/${objectType}/describe/`
    });
    
    const fieldMap = new Map(describe.fields.map(field => [field.name.toLowerCase(), field]));
    
    for (const [fieldName, value] of Object.entries(fieldValues)) {
      const field = fieldMap.get(fieldName.toLowerCase());
      
      if (!field) {
        throw new ValidationError(`Invalid field for ${objectType}: ${fieldName}`);
      }
      
      if (!field.createable) {
        throw new ValidationError(`Field ${fieldName} is not createable`);
      }
      
      if (!field.nillable && (value === null || value === undefined || value === '')) {
        throw new ValidationError(`Required field ${fieldName} cannot be null`);
      }
    }
  }

  async validateFieldsForUpdate(orgId, objectType, fieldValues) {
    const describe = await this.sfConnector.request({
      method: 'GET',
      url: `/sobjects/${objectType}/describe/`
    });
    
    const fieldMap = new Map(describe.fields.map(field => [field.name.toLowerCase(), field]));
    
    for (const [fieldName, value] of Object.entries(fieldValues)) {
      const field = fieldMap.get(fieldName.toLowerCase());
      
      if (!field) {
        throw new ValidationError(`Invalid field for ${objectType}: ${fieldName}`);
      }
      
      if (!field.updateable) {
        throw new ValidationError(`Field ${fieldName} is not updateable`);
      }
    }
  }

  async getTotalCount(orgId, objectType, whereClause, includeDeleted) {
    try {
      let countQuery = `SELECT COUNT() FROM ${objectType}`;
      
      if (whereClause) {
        countQuery += ` WHERE ${whereClause}`;
      }
      
      if (includeDeleted) {
        countQuery += ' ALL ROWS';
      }
      
      const result = await this.sfConnector.query(countQuery);
      return result.totalSize;
    } catch (error) {
      this.logger.warn('Failed to get total count:', error);
      return null;
    }
  }

  processQueryResults(records, objectType) {
    if (!records || !Array.isArray(records)) return [];
    
    return records.map(record => {
      // Process the record to ensure consistent format
      const processedRecord = { ...record };
      
      // Add object type for reference
      processedRecord._objectType = objectType;
      processedRecord._retrievedAt = new Date().toISOString();
      
      return processedRecord;
    });
  }

  async getRecordById(orgId, objectType, recordId) {
    try {
      return await this.sfConnector.request({
        method: 'GET',
        url: `/sobjects/${objectType}/${recordId}`
      });
    } catch (error) {
      if (error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }

  prepareRecordData(fieldValues) {
    const recordData = {};
    
    for (const [fieldName, value] of Object.entries(fieldValues)) {
      // Skip null/undefined values for creates
      if (value !== null && value !== undefined) {
        recordData[fieldName] = value;
      }
    }
    
    return recordData;
  }

  calculateFieldChanges(currentRecord, newFieldValues) {
    const changes = [];
    
    for (const [fieldName, newValue] of Object.entries(newFieldValues)) {
      const currentValue = currentRecord[fieldName];
      
      if (currentValue !== newValue) {
        changes.push({
          field: fieldName,
          oldValue: currentValue,
          newValue: newValue
        });
      }
    }
    
    return changes;
  }

  async checkForDuplicates(orgId, objectType, fieldValues) {
    // This would implement duplicate detection logic
    // For now, return empty array
    return [];
  }

  async checkRecordDependencies(orgId, objectType, recordId) {
    // This would check for child records and other dependencies
    // For now, return empty array
    return [];
  }

  isValidSalesforceId(id) {
    // Salesforce ID validation regex (15 or 18 characters)
    return /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/.test(id);
  }

  async processBatch(orgId, userId, operation, objectType, batch, options) {
    // This would implement batch processing using Salesforce Bulk API
    // For now, process individually
    const results = {
      successCount: 0,
      errorCount: 0,
      results: [],
      errors: []
    };

    for (const record of batch) {
      try {
        let result;
        
        switch (operation) {
          case 'create':
            result = await this.createRecord(orgId, userId, objectType, record, options);
            break;
          case 'update':
            result = await this.updateRecord(orgId, userId, objectType, record.Id, record, options);
            break;
          case 'delete':
            result = await this.deleteRecord(orgId, userId, objectType, record.Id, options);
            break;
        }
        
        if (result.success) {
          results.successCount++;
          results.results.push(result);
        } else {
          results.errorCount++;
          results.errors.push(result);
        }
        
      } catch (error) {
        results.errorCount++;
        results.errors.push({
          record,
          error: error.message
        });
      }
    }

    return results;
  }

  async storeQueryAnalytics(orgId, userId, queryData) {
    try {
      await this.orchestrator.storage.saveOrgDocument(
        orgId,
        'record_queries',
        {
          userId,
          ...queryData
        }
      );
    } catch (error) {
      this.logger.warn('Failed to store query analytics:', error);
    }
  }

  async storeOperationAnalytics(orgId, userId, operationData) {
    try {
      await this.orchestrator.storage.saveOrgDocument(
        orgId,
        'record_operations',
        {
          userId,
          ...operationData
        }
      );
    } catch (error) {
      this.logger.warn('Failed to store operation analytics:', error);
    }
  }

  async trackRecordHistory(orgId, userId, operation, objectType, recordId, historyData) {
    try {
      await this.orchestrator.storage.saveOrgDocument(
        orgId,
        'record_history',
        {
          userId,
          operation,
          objectType,
          recordId,
          ...historyData
        }
      );
    } catch (error) {
      this.logger.warn('Failed to track record history:', error);
    }
  }

  /**
   * Get record operation analytics
   */
  async getOperationAnalytics(orgId, timeRange = '30d') {
    try {
      const cutoffDate = new Date(Date.now() - this.parseTimeRange(timeRange));
      
      const operations = await this.orchestrator.storage.findOrgDocuments(
        orgId,
        'record_operations',
        {
          timestamp: { $gte: cutoffDate.toISOString() }
        }
      );

      return {
        totalOperations: operations.length,
        operationsByType: operations.reduce((acc, op) => {
          acc[op.operation] = (acc[op.operation] || 0) + 1;
          return acc;
        }, {}),
        operationsByObject: operations.reduce((acc, op) => {
          acc[op.objectType] = (acc[op.objectType] || 0) + 1;
          return acc;
        }, {}),
        averageFieldsPerOperation: operations.reduce((sum, op) => sum + (op.fieldCount || 0), 0) / operations.length,
        timeRange,
        generatedAt: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error('Failed to generate operation analytics:', error);
      return { error: error.message };
    }
  }

  parseTimeRange(timeRange) {
    const match = timeRange.match(/^(\d+)([dwmy])$/);
    if (!match) return 30 * 24 * 60 * 60 * 1000;
    
    const [, value, unit] = match;
    const num = parseInt(value);
    
    switch (unit) {
      case 'd': return num * 24 * 60 * 60 * 1000;
      case 'w': return num * 7 * 24 * 60 * 60 * 1000;
      case 'm': return num * 30 * 24 * 60 * 60 * 1000;
      case 'y': return num * 365 * 24 * 60 * 60 * 1000;
      default: return 30 * 24 * 60 * 60 * 1000;
    }
  }
}