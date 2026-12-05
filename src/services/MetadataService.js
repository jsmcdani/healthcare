// src/services/MetadataService.js - Salesforce Metadata Management Service
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import { ValidationError } from '../utils/errors.js';

export class MetadataService {
  constructor(config = {}) {
    this.logger = new Logger('MetadataService');
    this.config = config;
    
    // Supported metadata types for operations
    this.supportedTypes = new Map([
      ['ApexClass', {
        extension: 'cls',
        folder: 'classes',
        hasMetaFile: true,
        deployable: true
      }],
      ['ApexTrigger', {
        extension: 'trigger',
        folder: 'triggers',
        hasMetaFile: true,
        deployable: true
      }],
      ['CustomObject', {
        extension: 'object',
        folder: 'objects',
        hasMetaFile: false,
        deployable: true
      }],
      ['Flow', {
        extension: 'flow',
        folder: 'flows',
        hasMetaFile: true,
        deployable: true
      }],
      ['Layout', {
        extension: 'layout',
        folder: 'layouts',
        hasMetaFile: true,
        deployable: true
      }],
      ['PermissionSet', {
        extension: 'permissionset',
        folder: 'permissionsets',
        hasMetaFile: true,
        deployable: true
      }],
      ['ValidationRule', {
        extension: 'validationRule',
        folder: 'objects',
        hasMetaFile: false,
        deployable: true,
        parentType: 'CustomObject'
      }],
      ['CustomField', {
        extension: 'field',
        folder: 'objects',
        hasMetaFile: false,
        deployable: true,
        parentType: 'CustomObject'
      }]
    ]);

    // Deployment states
    this.deploymentStates = new Set([
      'queued', 'in_progress', 'deploying', 'completed', 'failed', 'cancelled'
    ]);

    // Template categories
    this.templateCategories = new Set([
      'apex_class', 'apex_trigger', 'custom_object', 'permission_set',
      'validation_rule', 'workflow', 'flow', 'lightning_component'
    ]);

    // Active deployments tracking
    this.activeDeployments = new Map();
    this.metadataCache = new Map();
    this.templateLibrary = new Map();

    this.initializeTemplateLibrary();
  }

  /**
   * Initialize built-in metadata templates
   */
  initializeTemplateLibrary() {
    // Apex Class Templates
    this.templateLibrary.set('apex_class_service', {
      category: 'apex_class',
      name: 'Service Class Template',
      description: 'Template for service layer Apex classes',
      template: this.getApexServiceClassTemplate(),
      variables: ['ClassName', 'ObjectName', 'Namespace']
    });

    this.templateLibrary.set('apex_class_test', {
      category: 'apex_class',
      name: 'Test Class Template',
      description: 'Template for Apex test classes',
      template: this.getApexTestClassTemplate(),
      variables: ['TestClassName', 'ClassUnderTest', 'ObjectName']
    });

    // Trigger Templates
    this.templateLibrary.set('apex_trigger_handler', {
      category: 'apex_trigger',
      name: 'Trigger Handler Template',
      description: 'Template for trigger handler pattern',
      template: this.getApexTriggerTemplate(),
      variables: ['TriggerName', 'ObjectName', 'HandlerClassName']
    });

    // Custom Object Templates
    this.templateLibrary.set('custom_object_basic', {
      category: 'custom_object',
      name: 'Basic Custom Object',
      description: 'Template for basic custom object with standard fields',
      template: this.getCustomObjectTemplate(),
      variables: ['ObjectName', 'ObjectLabel', 'PluralLabel']
    });

    this.logger.info('Metadata template library initialized with built-in templates');
  }

  /**
   * Create new metadata component
   */
  async createMetadata(metadataConfig) {
    try {
      this.logger.info('Creating metadata component', { 
        type: metadataConfig.type,
        name: metadataConfig.name,
        orgId: metadataConfig.orgId 
      });

      // Validate metadata configuration
      this.validateMetadataConfig(metadataConfig);

      // Check if metadata type is supported
      const typeConfig = this.supportedTypes.get(metadataConfig.type);
      if (!typeConfig) {
        throw new ValidationError(`Unsupported metadata type: ${metadataConfig.type}`);
      }

      // Generate metadata content
      const metadataContent = await this.generateMetadataContent(metadataConfig);

      // Create metadata files
      const files = await this.createMetadataFiles(metadataContent, typeConfig);

      // Prepare deployment package
      const deploymentPackage = this.createDeploymentPackage(files, metadataConfig);

      // Deploy to Salesforce if requested
      let deploymentResult = null;
      if (metadataConfig.deploy !== false) {
        deploymentResult = await this.deployMetadata(deploymentPackage, metadataConfig.orgId);
      }

      this.logger.info('Metadata component created successfully', { 
        type: metadataConfig.type,
        name: metadataConfig.name,
        deployed: deploymentResult !== null 
      });

      return {
        success: true,
        metadata: {
          type: metadataConfig.type,
          name: metadataConfig.name,
          files,
          content: metadataContent
        },
        deploymentPackage,
        deployment: deploymentResult
      };

    } catch (error) {
      this.logger.error('Failed to create metadata component:', error);
      throw new AppError(
        `Failed to create metadata component: ${error.message}`,
        500,
        'METADATA_CREATION_FAILED',
        { originalError: error.message }
      );
    }
  }

  /**
   * Retrieve metadata from Salesforce org
   */
  async retrieveMetadata(retrieveConfig) {
    try {
      this.logger.info('Retrieving metadata from org', { 
        orgId: retrieveConfig.orgId,
        types: retrieveConfig.types,
        specific: retrieveConfig.specificComponents 
      });

      // Validate retrieve configuration
      this.validateRetrieveConfig(retrieveConfig);

      // Build retrieve request
      const retrieveRequest = this.buildRetrieveRequest(retrieveConfig);

      // Execute metadata retrieve
      const retrieveResult = await this.executeMetadataRetrieve(retrieveRequest, retrieveConfig.orgId);

      // Process retrieved metadata
      const processedMetadata = await this.processRetrievedMetadata(retrieveResult);

      // Cache metadata for future use
      this.cacheMetadata(retrieveConfig.orgId, processedMetadata);

      this.logger.info('Metadata retrieved successfully', { 
        componentsRetrieved: processedMetadata.components.length 
      });

      return {
        success: true,
        metadata: processedMetadata,
        retrieveId: retrieveResult.id,
        status: retrieveResult.status
      };

    } catch (error) {
      this.logger.error('Failed to retrieve metadata:', error);
      throw new AppError(
        `Failed to retrieve metadata: ${error.message}`,
        500,
        'METADATA_RETRIEVE_FAILED'
      );
    }
  }

  /**
   * Update existing metadata component
   */
  async updateMetadata(updateConfig) {
    try {
      this.logger.info('Updating metadata component', { 
        type: updateConfig.type,
        name: updateConfig.name,
        orgId: updateConfig.orgId 
      });

      // Validate update configuration
      this.validateUpdateConfig(updateConfig);

      // Retrieve current metadata if not provided
      let currentMetadata = updateConfig.currentMetadata;
      if (!currentMetadata) {
        const retrieveResult = await this.retrieveSpecificMetadata(
          updateConfig.orgId,
          updateConfig.type,
          updateConfig.name
        );
        currentMetadata = retrieveResult.metadata;
      }

      // Apply updates to metadata
      const updatedMetadata = await this.applyMetadataUpdates(currentMetadata, updateConfig);

      // Validate updated metadata
      await this.validateUpdatedMetadata(updatedMetadata, updateConfig);

      // Create deployment package
      const typeConfig = this.supportedTypes.get(updateConfig.type);
      const files = await this.createMetadataFiles(updatedMetadata, typeConfig);
      const deploymentPackage = this.createDeploymentPackage(files, updateConfig);

      // Deploy updated metadata
      const deploymentResult = await this.deployMetadata(deploymentPackage, updateConfig.orgId);

      this.logger.info('Metadata component updated successfully', { 
        type: updateConfig.type,
        name: updateConfig.name 
      });

      return {
        success: true,
        metadata: updatedMetadata,
        deployment: deploymentResult,
        changes: this.calculateMetadataChanges(currentMetadata, updatedMetadata)
      };

    } catch (error) {
      this.logger.error('Failed to update metadata component:', error);
      throw new AppError(
        `Failed to update metadata component: ${error.message}`,
        500,
        'METADATA_UPDATE_FAILED'
      );
    }
  }

  /**
   * Delete metadata component
   */
  async deleteMetadata(deleteConfig) {
    try {
      this.logger.info('Deleting metadata component', { 
        type: deleteConfig.type,
        name: deleteConfig.name,
        orgId: deleteConfig.orgId 
      });

      // Validate delete configuration
      this.validateDeleteConfig(deleteConfig);

      // Check for dependencies before deletion
      const dependencies = await this.checkMetadataDependencies(
        deleteConfig.orgId,
        deleteConfig.type,
        deleteConfig.name
      );

      if (dependencies.length > 0 && !deleteConfig.force) {
        throw new ValidationError(
          `Cannot delete ${deleteConfig.name}: ${dependencies.length} dependencies found`,
          'METADATA_HAS_DEPENDENCIES',
          { dependencies }
        );
      }

      // Create destructive changes package
      const destructivePackage = this.createDestructivePackage(deleteConfig);

      // Deploy destructive changes
      const deploymentResult = await this.deployDestructiveChanges(
        destructivePackage,
        deleteConfig.orgId
      );

      this.logger.info('Metadata component deleted successfully', { 
        type: deleteConfig.type,
        name: deleteConfig.name 
      });

      return {
        success: true,
        deletedComponent: {
          type: deleteConfig.type,
          name: deleteConfig.name
        },
        deployment: deploymentResult,
        dependencies: dependencies
      };

    } catch (error) {
      this.logger.error('Failed to delete metadata component:', error);
      throw new AppError(
        `Failed to delete metadata component: ${error.message}`,
        500,
        'METADATA_DELETE_FAILED'
      );
    }
  }

  /**
   * Deploy metadata package to Salesforce org
   */
  async deployMetadata(deploymentPackage, orgId, options = {}) {
    try {
      this.logger.info('Deploying metadata package to org', { 
        orgId,
        componentCount: deploymentPackage.components?.length,
        deploymentType: options.checkOnly ? 'validation' : 'deployment' 
      });

      // Generate deployment ID
      const deploymentId = this.generateDeploymentId();

      // Create deployment record
      const deployment = {
        id: deploymentId,
        orgId,
        status: 'queued',
        startTime: new Date().toISOString(),
        package: deploymentPackage,
        options: {
          checkOnly: options.checkOnly || false,
          runTests: options.runTests || false,
          rollbackOnError: options.rollbackOnError !== false,
          allowMissingFiles: options.allowMissingFiles || false,
          ...options
        },
        progress: {
          componentsDeployed: 0,
          componentsTotal: deploymentPackage.components?.length || 0,
          percentage: 0
        }
      };

      // Store deployment for tracking
      this.activeDeployments.set(deploymentId, deployment);

      // Execute deployment
      const deploymentResult = await this.executeDeployment(deployment);

      // Update deployment status
      deployment.status = deploymentResult.success ? 'completed' : 'failed';
      deployment.endTime = new Date().toISOString();
      deployment.result = deploymentResult;

      this.logger.info('Metadata deployment completed', { 
        deploymentId,
        success: deploymentResult.success,
        componentsDeployed: deploymentResult.numberComponentsDeployed 
      });

      return {
        success: deploymentResult.success,
        deploymentId,
        result: deploymentResult,
        deployment
      };

    } catch (error) {
      this.logger.error('Failed to deploy metadata:', error);
      throw new AppError(
        `Failed to deploy metadata: ${error.message}`,
        500,
        'METADATA_DEPLOYMENT_FAILED'
      );
    }
  }

  /**
   * Get deployment status
   */
  async getDeploymentStatus(deploymentId) {
    try {
      const deployment = this.activeDeployments.get(deploymentId);
      
      if (!deployment) {
        throw new AppError('Deployment not found', 404, 'DEPLOYMENT_NOT_FOUND');
      }

      // If deployment is still in progress, check current status
      if (['queued', 'in_progress', 'deploying'].includes(deployment.status)) {
        const currentStatus = await this.checkDeploymentProgress(deploymentId);
        
        // Update deployment record
        deployment.status = currentStatus.status;
        deployment.progress = currentStatus.progress;
        
        if (currentStatus.completed) {
          deployment.endTime = new Date().toISOString();
          deployment.result = currentStatus.result;
        }
      }

      return {
        success: true,
        deployment: {
          id: deployment.id,
          status: deployment.status,
          progress: deployment.progress,
          startTime: deployment.startTime,
          endTime: deployment.endTime,
          result: deployment.result
        }
      };

    } catch (error) {
      this.logger.error('Failed to get deployment status:', error);
      throw new AppError(
        `Failed to get deployment status: ${error.message}`,
        500,
        'DEPLOYMENT_STATUS_FAILED'
      );
    }
  }

  /**
   * Create metadata from template
   */
  async createFromTemplate(templateConfig) {
    try {
      this.logger.info('Creating metadata from template', { 
        templateId: templateConfig.templateId,
        targetName: templateConfig.name 
      });

      // Get template
      const template = this.templateLibrary.get(templateConfig.templateId);
      if (!template) {
        throw new ValidationError(`Template not found: ${templateConfig.templateId}`);
      }

      // Validate template variables
      this.validateTemplateVariables(template, templateConfig.variables);

      // Apply template variables
      const processedContent = this.applyTemplateVariables(template.template, templateConfig.variables);

      // Create metadata configuration
      const metadataConfig = {
        type: this.getMetadataTypeFromTemplate(template),
        name: templateConfig.name,
        content: processedContent,
        orgId: templateConfig.orgId,
        deploy: templateConfig.deploy
      };

      // Create metadata using standard process
      const result = await this.createMetadata(metadataConfig);

      this.logger.info('Metadata created from template successfully', { 
        templateId: templateConfig.templateId,
        metadataName: templateConfig.name 
      });

      return {
        ...result,
        template: {
          id: templateConfig.templateId,
          name: template.name,
          variables: templateConfig.variables
        }
      };

    } catch (error) {
      this.logger.error('Failed to create metadata from template:', error);
      throw new AppError(
        `Failed to create metadata from template: ${error.message}`,
        500,
        'TEMPLATE_CREATION_FAILED'
      );
    }
  }

  /**
   * Bulk metadata operations
   */
  async bulkMetadataOperation(bulkConfig) {
    try {
      this.logger.info('Performing bulk metadata operation', { 
        operation: bulkConfig.operation,
        componentCount: bulkConfig.components?.length 
      });

      const results = [];
      const batchSize = bulkConfig.batchSize || 10;

      // Process components in batches
      for (let i = 0; i < bulkConfig.components.length; i += batchSize) {
        const batch = bulkConfig.components.slice(i, i + batchSize);
        
        const batchPromises = batch.map(async (component, index) => {
          try {
            let result;
            
            switch (bulkConfig.operation) {
              case 'create':
                result = await this.createMetadata(component);
                break;
              case 'update':
                result = await this.updateMetadata(component);
                break;
              case 'delete':
                result = await this.deleteMetadata(component);
                break;
              default:
                throw new ValidationError(`Unsupported bulk operation: ${bulkConfig.operation}`);
            }

            return {
              index: i + index,
              component: component.name,
              success: true,
              result
            };

          } catch (error) {
            return {
              index: i + index,
              component: component.name,
              success: false,
              error: error.message
            };
          }
        });

        const batchResults = await Promise.all(batchPromises);
        results.push(...batchResults);

        // Add delay between batches if specified
        if (i + batchSize < bulkConfig.components.length && bulkConfig.delayMs) {
          await this.delay(bulkConfig.delayMs);
        }
      }

      const successful = results.filter(r => r.success);
      const failed = results.filter(r => !r.success);

      this.logger.info('Bulk metadata operation completed', { 
        total: results.length,
        successful: successful.length,
        failed: failed.length 
      });

      return {
        success: true,
        operation: bulkConfig.operation,
        results,
        summary: {
          total: results.length,
          successful: successful.length,
          failed: failed.length
        }
      };

    } catch (error) {
      this.logger.error('Failed to perform bulk metadata operation:', error);
      throw new AppError(
        `Failed to perform bulk metadata operation: ${error.message}`,
        500,
        'BULK_OPERATION_FAILED'
      );
    }
  }

  /**
   * Validation methods
   */
  validateMetadataConfig(config) {
    if (!config.type) {
      throw new ValidationError('Metadata type is required', 'MISSING_METADATA_TYPE');
    }

    if (!config.name) {
      throw new ValidationError('Metadata name is required', 'MISSING_METADATA_NAME');
    }

    if (!config.orgId) {
      throw new ValidationError('Organization ID is required', 'MISSING_ORG_ID');
    }

    // Validate metadata name format
    if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(config.name)) {
      throw new ValidationError(
        'Metadata name must start with a letter and contain only letters, numbers, and underscores',
        'INVALID_METADATA_NAME'
      );
    }
  }

  validateRetrieveConfig(config) {
    if (!config.orgId) {
      throw new ValidationError('Organization ID is required', 'MISSING_ORG_ID');
    }

    if (!config.types && !config.specificComponents) {
      throw new ValidationError(
        'Either metadata types or specific components must be specified',
        'MISSING_RETRIEVE_CRITERIA'
      );
    }
  }

  /**
   * Template methods
   */
  getApexServiceClassTemplate() {
    return `/**
 * Service class for {{ObjectName}} operations
 * Generated by Servient Platform
 */
public with sharing class {{ClassName}} {
    
    /**
     * Get {{ObjectName}} records with basic information
     */
    public static List<{{ObjectName}}> get{{ObjectName}}Records() {
        return [
            SELECT Id, Name, CreatedDate, LastModifiedDate
            FROM {{ObjectName}}
            ORDER BY CreatedDate DESC
            LIMIT 100
        ];
    }
    
    /**
     * Create new {{ObjectName}} record
     */
    public static {{ObjectName}} create{{ObjectName}}({{ObjectName}} record) {
        try {
            insert record;
            return record;
        } catch (DmlException e) {
            throw new {{ClassName}}Exception('Failed to create {{ObjectName}}: ' + e.getMessage());
        }
    }
    
    /**
     * Update existing {{ObjectName}} record
     */
    public static {{ObjectName}} update{{ObjectName}}({{ObjectName}} record) {
        try {
            update record;
            return record;
        } catch (DmlException e) {
            throw new {{ClassName}}Exception('Failed to update {{ObjectName}}: ' + e.getMessage());
        }
    }
    
    /**
     * Custom exception class
     */
    public class {{ClassName}}Exception extends Exception {}
}`;
  }

  getApexTestClassTemplate() {
    return `/**
 * Test class for {{ClassUnderTest}}
 * Generated by Servient Platform
 */
@isTest
public class {{TestClassName}} {
    
    @testSetup
    static void setupTestData() {
        // Create test data
        {{ObjectName}} testRecord = new {{ObjectName}}(
            Name = 'Test Record'
        );
        insert testRecord;
    }
    
    @isTest
    static void testGet{{ObjectName}}Records() {
        Test.startTest();
        List<{{ObjectName}}> records = {{ClassUnderTest}}.get{{ObjectName}}Records();
        Test.stopTest();
        
        System.assertNotEquals(null, records, 'Records should not be null');
        System.assert(records.size() > 0, 'Should return test records');
    }
    
    @isTest
    static void testCreate{{ObjectName}}() {
        {{ObjectName}} testRecord = new {{ObjectName}}(
            Name = 'New Test Record'
        );
        
        Test.startTest();
        {{ObjectName}} createdRecord = {{ClassUnderTest}}.create{{ObjectName}}(testRecord);
        Test.stopTest();
        
        System.assertNotEquals(null, createdRecord.Id, 'Record should have been created');
        System.assertEquals('New Test Record', createdRecord.Name, 'Name should match');
    }
}`;
  }

  getApexTriggerTemplate() {
    return `/**
 * Trigger for {{ObjectName}} object
 * Generated by Servient Platform
 */
trigger {{TriggerName}} on {{ObjectName}} (before insert, before update, after insert, after update) {
    {{HandlerClassName}}.handleTrigger();
}`;
  }

  getCustomObjectTemplate() {
    return `<?xml version="1.0" encoding="UTF-8"?>
<CustomObject xmlns="http://soap.sforce.com/2006/04/metadata">
    <label>{{ObjectLabel}}</label>
    <pluralLabel>{{PluralLabel}}</pluralLabel>
    <nameField>
        <label>{{ObjectName}} Name</label>
        <type>Text</type>
    </nameField>
    <deploymentStatus>Deployed</deploymentStatus>
    <enableActivities>true</enableActivities>
    <enableBulkApi>true</enableBulkApi>
    <enableFeeds>false</enableFeeds>
    <enableHistory>true</enableHistory>
    <enableReports>true</enableReports>
    <enableSearch>true</enableSearch>
    <enableSharing>true</enableSharing>
    <enableStreamingApi>true</enableStreamingApi>
    <sharingModel>ReadWrite</sharingModel>
</CustomObject>`;
  }

  /**
   * Utility methods
   */
  generateDeploymentId() {
    return `DEP-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
  }

  async delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  applyTemplateVariables(template, variables) {
    let result = template;
    for (const [key, value] of Object.entries(variables)) {
      const regex = new RegExp(`{{${key}}}`, 'g');
      result = result.replace(regex, value);
    }
    return result;
  }

  /**
   * Placeholder methods for complex operations (would integrate with Salesforce Metadata API)
   */
  async generateMetadataContent(config) {
    // Generate appropriate metadata content based on type
    return { /* metadata content */ };
  }

  async createMetadataFiles(content, typeConfig) {
    // Create appropriate files for metadata type
    return [/* file objects */];
  }

  createDeploymentPackage(files, config) {
    // Create deployment package with manifest
    return { /* deployment package */ };
  }

  async executeDeployment(deployment) {
    // Execute deployment via Salesforce Metadata API
    return { success: true, /* deployment result */ };
  }

  buildRetrieveRequest(config) {
    // Build metadata retrieve request
    return { /* retrieve request */ };
  }

  async executeMetadataRetrieve(request, orgId) {
    // Execute metadata retrieve
    return { /* retrieve result */ };
  }

  async processRetrievedMetadata(result) {
    // Process retrieved metadata
    return { components: [] };
  }

  cacheMetadata(orgId, metadata) {
    this.metadataCache.set(orgId, metadata);
  }

  validateTemplateVariables(template, variables) {
    // Validate all required template variables are provided
  }

  getMetadataTypeFromTemplate(template) {
    // Determine metadata type from template category
    const typeMap = {
      'apex_class': 'ApexClass',
      'apex_trigger': 'ApexTrigger',
      'custom_object': 'CustomObject'
    };
    return typeMap[template.category] || 'ApexClass';
  }

  // Additional placeholder methods
  validateUpdateConfig(config) { /* validation */ }
  validateDeleteConfig(config) { /* validation */ }
  async retrieveSpecificMetadata(orgId, type, name) { return { metadata: {} }; }
  async applyMetadataUpdates(current, updates) { return {}; }
  async validateUpdatedMetadata(metadata, config) { /* validation */ }
  calculateMetadataChanges(current, updated) { return []; }
  async checkMetadataDependencies(orgId, type, name) { return []; }
  createDestructivePackage(config) { return {}; }
  async deployDestructiveChanges(packageData, orgId) { return {}; }
  async checkDeploymentProgress(deploymentId) { return { status: 'completed', progress: {} }; }
}
