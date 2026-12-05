// src/services/MetadataInspectionsService.js - Salesforce Metadata Inspection & Analysis Service (CONTINUED)
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import { ValidationError } from '../utils/errors.js';

export class MetadataInspectionsService {
  constructor(config = {}) {
    this.logger = new Logger('MetadataInspectionsService');
    this.config = config;
    
    // Metadata types to inspect
    this.metadataTypes = new Set([
      'CustomObject', 'CustomField', 'ValidationRule', 'WorkflowRule',
      'Flow', 'ApexClass', 'ApexTrigger', 'PermissionSet', 'Profile',
      'CustomTab', 'CustomApplication', 'Layout', 'RecordType',
      'CustomLabel', 'StaticResource', 'EmailTemplate', 'Report',
      'Dashboard', 'CustomMetadata', 'PlatformEvent', 'CustomSetting'
    ]);

    // Inspection categories
    this.inspectionCategories = new Set([
      'schema_analysis', 'dependency_mapping', 'security_review',
      'performance_analysis', 'governance_compliance', 'change_impact',
      'data_quality', 'integration_points', 'customization_audit'
    ]);

    // Risk levels for findings
    this.riskLevels = new Set(['critical', 'high', 'medium', 'low', 'info']);

    // Metadata cache for performance
    this.metadataCache = new Map();
    this.dependencyGraph = new Map();
    this.inspectionHistory = new Map();
    
    this.cacheTimeout = config.cacheTimeout || 300000; // 5 minutes
  }

  /**
   * Initialize the service
   */
  async initialize() {
    this.logger.info('Initializing MetadataInspectionsService');
    // Service is ready - no async initialization needed
    return Promise.resolve();
  }

  /**
   * Perform comprehensive metadata inspection
   */
  async performInspection(inspectionConfig) {
    try {
      this.logger.info('Starting metadata inspection', { 
        orgId: inspectionConfig.orgId,
        categories: inspectionConfig.categories,
        scope: inspectionConfig.scope 
      });

      // Validate inspection configuration
      this.validateInspectionConfig(inspectionConfig);

      // Initialize inspection session
      const inspectionId = this.generateInspectionId();
      const inspectionSession = {
        id: inspectionId,
        orgId: inspectionConfig.orgId,
        startTime: new Date().toISOString(),
        categories: inspectionConfig.categories || Array.from(this.inspectionCategories),
        scope: inspectionConfig.scope || 'full',
        status: 'running'
      };

      // Retrieve metadata based on scope
      const metadata = await this.retrieveMetadata(inspectionConfig);

      // Build dependency graph
      const dependencies = await this.buildDependencyGraph(metadata, inspectionConfig);

      // Perform inspections by category
      const inspectionResults = {};
      
      for (const category of inspectionSession.categories) {
        try {
          this.logger.debug(`Performing ${category} inspection`);
          inspectionResults[category] = await this.performCategoryInspection(
            category, 
            metadata, 
            dependencies, 
            inspectionConfig
          );
        } catch (error) {
          this.logger.error(`Failed to perform ${category} inspection:`, error);
          inspectionResults[category] = {
            status: 'failed',
            error: error.message,
            findings: []
          };
        }
      }

      // Consolidate findings and generate recommendations
      const consolidatedFindings = this.consolidateFindings(inspectionResults);
      const recommendations = this.generateRecommendations(consolidatedFindings, metadata);
      const healthScore = this.calculateHealthScore(consolidatedFindings);

      // Create final inspection report
      const inspectionReport = {
        ...inspectionSession,
        endTime: new Date().toISOString(),
        duration: Date.now() - new Date(inspectionSession.startTime).getTime(),
        status: 'completed',
        metadata: {
          totalComponents: this.countMetadataComponents(metadata),
          inspectedTypes: Array.from(new Set(Object.keys(metadata))),
          dependencyCount: dependencies.size
        },
        findings: consolidatedFindings,
        recommendations,
        healthScore,
        summary: this.generateInspectionSummary(consolidatedFindings)
      };

      // Store inspection history
      this.storeInspectionHistory(inspectionReport);

      this.logger.info('Metadata inspection completed successfully', { 
        inspectionId,
        findingsCount: consolidatedFindings.length,
        healthScore: healthScore.overall 
      });

      return {
        success: true,
        inspectionReport
      };

    } catch (error) {
      this.logger.error('Failed to perform metadata inspection:', error);
      throw new AppError(
        `Failed to perform metadata inspection: ${error.message}`,
        500,
        'METADATA_INSPECTION_FAILED',
        { originalError: error.message }
      );
    }
  }

  /**
   * Retrieve metadata from Salesforce org
   */
  async retrieveMetadata(inspectionConfig) {
    const cacheKey = `metadata_${inspectionConfig.orgId}_${inspectionConfig.scope}`;
    
    // Check cache first
    const cached = this.metadataCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < this.cacheTimeout) {
      this.logger.debug('Using cached metadata');
      return cached.data;
    }

    try {
      this.logger.info('Retrieving metadata from Salesforce', { orgId: inspectionConfig.orgId });

      const metadata = {};

      // Retrieve different metadata types
      for (const metadataType of this.metadataTypes) {
        try {
          metadata[metadataType] = await this.retrieveMetadataType(
            inspectionConfig.orgId, 
            metadataType,
            inspectionConfig.scope
          );
        } catch (error) {
          this.logger.warn(`Failed to retrieve ${metadataType}:`, error.message);
          metadata[metadataType] = [];
        }
      }

      // Cache the metadata
      this.metadataCache.set(cacheKey, {
        data: metadata,
        timestamp: Date.now()
      });

      return metadata;

    } catch (error) {
      this.logger.error('Failed to retrieve metadata:', error);
      throw new AppError(
        `Failed to retrieve metadata: ${error.message}`,
        500,
        'METADATA_RETRIEVAL_FAILED'
      );
    }
  }

  /**
   * Build dependency graph between metadata components
   */
  async buildDependencyGraph(metadata, config) {
    try {
      this.logger.info('Building metadata dependency graph');

      const dependencyGraph = new Map();

      // Analyze dependencies for each metadata type
      for (const [metadataType, components] of Object.entries(metadata)) {
        for (const component of components) {
          const dependencies = this.analyzeDependencies(component, metadataType, metadata);
          
          if (dependencies.length > 0) {
            dependencyGraph.set(component.fullName || component.name, {
              type: metadataType,
              component,
              dependencies,
              dependents: [] // Will be populated in second pass
            });
          }
        }
      }

      // Second pass: populate dependents
      for (const [componentName, componentData] of dependencyGraph) {
        for (const dependency of componentData.dependencies) {
          const dependentComponent = dependencyGraph.get(dependency.name);
          if (dependentComponent) {
            dependentComponent.dependents.push({
              name: componentName,
              type: dependency.type
            });
          }
        }
      }

      this.logger.info('Dependency graph built successfully', { 
        componentsWithDependencies: dependencyGraph.size 
      });

      return dependencyGraph;

    } catch (error) {
      this.logger.error('Failed to build dependency graph:', error);
      throw new AppError(
        `Failed to build dependency graph: ${error.message}`,
        500,
        'DEPENDENCY_GRAPH_FAILED'
      );
    }
  }

  /**
   * Perform inspection for specific category
   */
  async performCategoryInspection(category, metadata, dependencies, config) {
    const findings = [];

    switch (category) {
      case 'schema_analysis':
        findings.push(...await this.performSchemaAnalysis(metadata, config));
        break;

      case 'dependency_mapping':
        findings.push(...await this.performDependencyAnalysis(dependencies, config));
        break;

      case 'security_review':
        findings.push(...await this.performSecurityReview(metadata, config));
        break;

      case 'performance_analysis':
        findings.push(...await this.performPerformanceAnalysis(metadata, dependencies, config));
        break;

      case 'governance_compliance':
        findings.push(...await this.performGovernanceCompliance(metadata, config));
        break;

      case 'change_impact':
        findings.push(...await this.performChangeImpactAnalysis(metadata, dependencies, config));
        break;

      case 'data_quality':
        findings.push(...await this.performDataQualityAnalysis(metadata, config));
        break;

      case 'integration_points':
        findings.push(...await this.performIntegrationAnalysis(metadata, config));
        break;

      case 'customization_audit':
        findings.push(...await this.performCustomizationAudit(metadata, config));
        break;

      default:
        this.logger.warn(`Unknown inspection category: ${category}`);
    }

    return {
      status: 'completed',
      category,
      findings,
      summary: {
        total: findings.length,
        critical: findings.filter(f => f.riskLevel === 'critical').length,
        high: findings.filter(f => f.riskLevel === 'high').length,
        medium: findings.filter(f => f.riskLevel === 'medium').length,
        low: findings.filter(f => f.riskLevel === 'low').length
      }
    };
  }

  /**
   * Schema Analysis - Analyze object relationships and field configurations
   */
  async performSchemaAnalysis(metadata, config) {
    const findings = [];

    // Analyze custom objects
    const customObjects = metadata.CustomObject || [];
    
    for (const obj of customObjects) {
      // Check for objects without proper field types
      if (obj.fields) {
        for (const field of obj.fields) {
          // Check for text fields that are too long
          if (field.type === 'Text' && field.length > 255) {
            findings.push({
              id: `schema_text_field_length_${obj.name}_${field.name}`,
              category: 'schema_analysis',
              riskLevel: 'medium',
              title: 'Long Text Field Detected',
              description: `Field ${field.name} on ${obj.name} has length ${field.length}. Consider using LongTextArea for better performance.`,
              component: {
                type: 'CustomField',
                name: `${obj.name}.${field.name}`,
                object: obj.name
              },
              recommendation: 'Consider changing field type to LongTextArea if storing more than 255 characters'
            });
          }

          // Check for required fields without default values
          if (field.required && !field.defaultValue && field.type !== 'Checkbox') {
            findings.push({
              id: `schema_required_no_default_${obj.name}_${field.name}`,
              category: 'schema_analysis',
              riskLevel: 'low',
              title: 'Required Field Without Default Value',
              description: `Required field ${field.name} on ${obj.name} has no default value, which may cause data loading issues.`,
              component: {
                type: 'CustomField',
                name: `${obj.name}.${field.name}`,
                object: obj.name
              },
              recommendation: 'Consider adding a default value or making the field optional'
            });
          }
        }
      }

      // Check for objects with too many custom fields
      const customFieldCount = obj.fields ? obj.fields.filter(f => f.fullName?.includes('__c')).length : 0;
      if (customFieldCount > 500) {
        findings.push({
          id: `schema_too_many_fields_${obj.name}`,
          category: 'schema_analysis',
          riskLevel: 'high',
          title: 'Object Has Too Many Custom Fields',
          description: `Object ${obj.name} has ${customFieldCount} custom fields. This may impact performance.`,
          component: {
            type: 'CustomObject',
            name: obj.name
          },
          recommendation: 'Consider splitting the object or archiving unused fields'
        });
      }
    }

    return findings;
  }

  /**
   * Security Review - Check for security vulnerabilities and compliance issues
   */
  async performSecurityReview(metadata, config) {
    const findings = [];

    // Check permission sets and profiles
    const permissionSets = metadata.PermissionSet || [];
    const profiles = metadata.Profile || [];

    // Check for overly permissive permission sets
    for (const permSet of permissionSets) {
      if (permSet.hasActivateContract || permSet.hasActivateOrder) {
        findings.push({
          id: `security_permissive_permissions_${permSet.name}`,
          category: 'security_review',
          riskLevel: 'high',
          title: 'Overly Permissive Permission Set',
          description: `Permission Set ${permSet.name} has high-risk permissions that should be carefully reviewed.`,
          component: {
            type: 'PermissionSet',
            name: permSet.name
          },
          recommendation: 'Review and minimize permissions based on principle of least privilege'
        });
      }
    }

    // Check for Apex classes without sharing
    const apexClasses = metadata.ApexClass || [];
    for (const apexClass of apexClasses) {
      if (apexClass.content && !apexClass.content.includes('with sharing') && !apexClass.content.includes('without sharing')) {
        findings.push({
          id: `security_no_sharing_declaration_${apexClass.name}`,
          category: 'security_review',
          riskLevel: 'medium',
          title: 'Apex Class Missing Sharing Declaration',
          description: `Apex class ${apexClass.name} doesn't explicitly declare sharing mode.`,
          component: {
            type: 'ApexClass',
            name: apexClass.name
          },
          recommendation: 'Add explicit "with sharing" or "without sharing" declaration'
        });
      }
    }

    return findings;
  }

  /**
   * Performance Analysis - Identify performance bottlenecks and optimization opportunities
   */
  async performPerformanceAnalysis(metadata, dependencies, config) {
    const findings = [];

    // Check for validation rules that might cause performance issues
    const validationRules = metadata.ValidationRule || [];
    
    for (const rule of validationRules) {
      if (rule.formula && rule.formula.length > 1000) {
        findings.push({
          id: `performance_complex_validation_${rule.name}`,
          category: 'performance_analysis',
          riskLevel: 'medium',
          title: 'Complex Validation Rule Formula',
          description: `Validation rule ${rule.name} has a complex formula that may impact performance.`,
          component: {
            type: 'ValidationRule',
            name: rule.name
          },
          recommendation: 'Consider simplifying the formula or using Apex validation instead'
        });
      }
    }

    // Check for workflow rules that might cause performance issues
    const workflowRules = metadata.WorkflowRule || [];
    
    for (const workflow of workflowRules) {
      if (workflow.actions && workflow.actions.length > 10) {
        findings.push({
          id: `performance_many_workflow_actions_${workflow.name}`,
          category: 'performance_analysis',
          riskLevel: 'medium',
          title: 'Workflow Rule With Many Actions',
          description: `Workflow rule ${workflow.name} has ${workflow.actions.length} actions, which may impact performance.`,
          component: {
            type: 'WorkflowRule',
            name: workflow.name
          },
          recommendation: 'Consider consolidating actions or using Process Builder/Flow instead'
        });
      }
    }

    return findings;
  }

  /**
   * Governance Compliance - Check adherence to naming conventions and governance policies
   */
  async performGovernanceCompliance(metadata, config) {
    const findings = [];

    // Check naming conventions for custom objects
    const customObjects = metadata.CustomObject || [];
    
    for (const obj of customObjects) {
      // Check if custom object follows naming convention
      if (obj.fullName && obj.fullName.includes('__c')) {
        const objectName = obj.fullName.replace('__c', '');
        
        // Check for proper naming convention (PascalCase)
        if (!/^[A-Z][a-zA-Z0-9_]*$/.test(objectName)) {
          findings.push({
            id: `governance_naming_convention_${obj.fullName}`,
            category: 'governance_compliance',
            riskLevel: 'low',
            title: 'Object Naming Convention Violation',
            description: `Object ${obj.fullName} doesn't follow standard naming conventions.`,
            component: {
              type: 'CustomObject',
              name: obj.fullName
            },
            recommendation: 'Follow PascalCase naming convention for custom objects'
          });
        }
      }

      // Check if object has description
      if (!obj.description || obj.description.trim().length < 10) {
        findings.push({
          id: `governance_missing_description_${obj.fullName}`,
          category: 'governance_compliance',
          riskLevel: 'low',
          title: 'Object Missing Description',
          description: `Object ${obj.fullName} is missing a meaningful description.`,
          component: {
            type: 'CustomObject',
            name: obj.fullName
          },
          recommendation: 'Add a comprehensive description explaining the object\'s purpose'
        });
      }
    }

    return findings;
  }

  /**
   * Consolidate findings from all categories
   */
  consolidateFindings(inspectionResults) {
    const allFindings = [];
    
    for (const [category, result] of Object.entries(inspectionResults)) {
      if (result.findings) {
        allFindings.push(...result.findings);
      }
    }

    // Remove duplicates and sort by risk level
    const uniqueFindings = this.removeDuplicateFindings(allFindings);
    
    return uniqueFindings.sort((a, b) => {
      const riskOrder = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
      return riskOrder[a.riskLevel] - riskOrder[b.riskLevel];
    });
  }

  /**
   * Generate recommendations based on findings
   */
  generateRecommendations(findings, metadata) {
    const recommendations = [];

    // Group findings by component and risk level
    const criticalFindings = findings.filter(f => f.riskLevel === 'critical');
    const highFindings = findings.filter(f => f.riskLevel === 'high');

    if (criticalFindings.length > 0) {
      recommendations.push({
        priority: 'critical',
        title: 'Address Critical Issues Immediately',
        description: `Found ${criticalFindings.length} critical issues that require immediate attention.`,
        actions: criticalFindings.map(f => ({
          component: f.component.name,
          action: f.recommendation
        }))
      });
    }

    if (highFindings.length > 0) {
      recommendations.push({
        priority: 'high',
        title: 'Resolve High-Risk Issues',
        description: `Found ${highFindings.length} high-risk issues that should be addressed soon.`,
        actions: highFindings.slice(0, 5).map(f => ({
          component: f.component.name,
          action: f.recommendation
        }))
      });
    }

    // Add general recommendations
    const objectCount = (metadata.CustomObject || []).length;
    if (objectCount > 100) {
      recommendations.push({
        priority: 'medium',
        title: 'Review Object Architecture',
        description: `Organization has ${objectCount} custom objects. Consider reviewing architecture for optimization.`,
        actions: [
          'Audit unused or rarely used objects',
          'Consider object consolidation where appropriate',
          'Review data model for normalization opportunities'
        ]
      });
    }

    return recommendations;
  }

  /**
   * Calculate overall health score
   */
  calculateHealthScore(findings) {
    const totalFindings = findings.length;
    const criticalCount = findings.filter(f => f.riskLevel === 'critical').length;
    const highCount = findings.filter(f => f.riskLevel === 'high').length;
    const mediumCount = findings.filter(f => f.riskLevel === 'medium').length;

    // Calculate weighted score (100 - penalty points)
    let score = 100;
    score -= criticalCount * 20; // Critical issues: -20 points each
    score -= highCount * 10;     // High issues: -10 points each
    score -= mediumCount * 5;    // Medium issues: -5 points each
    score -= (totalFindings - criticalCount - highCount - mediumCount) * 1; // Low/Info: -1 point each

    // Ensure score doesn't go below 0
    score = Math.max(0, score);

    return {
      overall: score,
      grade: this.getHealthGrade(score),
      breakdown: {
        critical: criticalCount,
        high: highCount,
        medium: mediumCount,
        low: totalFindings - criticalCount - highCount - mediumCount,
        total: totalFindings
      }
    };
  }

  /**
   * Utility and helper methods
   */
  validateInspectionConfig(config) {
    if (!config.orgId) {
      throw new ValidationError('Organization ID is required', 'MISSING_ORG_ID');
    }

    if (config.categories) {
      for (const category of config.categories) {
        if (!this.inspectionCategories.has(category)) {
          throw new ValidationError(`Invalid inspection category: ${category}`, 'INVALID_CATEGORY');
        }
      }
    }
  }

  generateInspectionId() {
    return `INSP-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
  }

  countMetadataComponents(metadata) {
    return Object.values(metadata).reduce((total, components) => {
      return total + (Array.isArray(components) ? components.length : 0);
    }, 0);
  }

  getHealthGrade(score) {
    if (score >= 90) return 'A';
    if (score >= 80) return 'B';
    if (score >= 70) return 'C';
    if (score >= 60) return 'D';
    return 'F';
  }

  generateInspectionSummary(findings) {
    const summary = {
      totalFindings: findings.length,
      riskDistribution: {},
      topCategories: {},
      mostAffectedComponents: {}
    };

    // Risk distribution
    for (const riskLevel of this.riskLevels) {
      summary.riskDistribution[riskLevel] = findings.filter(f => f.riskLevel === riskLevel).length;
    }

    // Top categories with most findings
    const categoryCount = {};
    findings.forEach(f => {
      categoryCount[f.category] = (categoryCount[f.category] || 0) + 1;
    });
    
    summary.topCategories = Object.entries(categoryCount)
      .sort(([,a], [,b]) => b - a)
      .slice(0, 5)
      .reduce((obj, [key, value]) => ({ ...obj, [key]: value }), {});

    return summary;
  }

  removeDuplicateFindings(findings) {
    const seen = new Set();
    return findings.filter(finding => {
      const key = `${finding.component.name}_${finding.category}_${finding.title}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
  }

  /**
   * Get comprehensive object metadata for workflow transformations
   * Enhanced method for workflow rule to Flow conversion context
   */
  async getWorkflowObjectMetadata(workflowRule, orgId, orchestrator) {
    try {
      this.logger.debug('Getting workflow object metadata for transformation', {
        workflowRuleId: workflowRule.Id,
        objectName: workflowRule.TableEnumOrId,
        orgId
      });

      const metadata = {
        primaryObject: await this.getObjectDescribeWithCache(workflowRule.TableEnumOrId, orgId, orchestrator),
        relatedObjects: new Map(),
        workflowContext: {
          referencedFields: this.extractWorkflowFields(workflowRule),
          crossObjectReferences: this.extractCrossObjectReferences(workflowRule),
          picklistValues: new Map(),
          validationContext: []
        }
      };

      // Get related objects referenced in workflow
      const referencedObjects = this.extractReferencedObjectsFromWorkflow(workflowRule);
      
      // Build cache affinity graph for relationships
      for (const objectName of referencedObjects) {
        if (objectName !== workflowRule.TableEnumOrId) {
          // Skip relationship references (__r) - we'll resolve these through the primary object
          if (objectName.endsWith('__r')) {
            this.logger.debug(`Skipping relationship reference ${objectName} - will resolve through object metadata`);
            continue;
          }
          
          try {
            const relatedMetadata = await this.getObjectDescribeWithCache(objectName, orgId, orchestrator);
            metadata.relatedObjects.set(objectName, relatedMetadata);
          } catch (error) {
            this.logger.debug(`Could not describe object ${objectName}: ${error.message}`);
          }
        }
      }
      
      // Build dependency graph from field references
      await this.buildObjectDependencyGraph(metadata, workflowRule, orgId, orchestrator);

      // Enhance with picklist values for workflow criteria fields
      await this.enhanceWithPicklistContext(metadata, workflowRule, orgId, orchestrator);

      this.logger.debug('Workflow object metadata compiled successfully', {
        primaryObject: workflowRule.TableEnumOrId,
        relatedObjectCount: metadata.relatedObjects.size,
        referencedFieldCount: metadata.workflowContext.referencedFields.length
      });

      return metadata;

    } catch (error) {
      this.logger.error('Failed to get workflow object metadata', {
        workflowRuleId: workflowRule.Id,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Get object describe with caching for performance
   */
  async getObjectDescribeWithCache(objectName, orgId, orchestrator) {
    const cacheKey = `object_describe_${orgId}_${objectName}`;
    
    // Check cache first
    const cached = this.metadataCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < this.cacheTimeout) {
      this.logger.debug('Using cached object describe', { objectName, orgId });
      return cached.data;
    }

    try {
      this.logger.debug('Fetching object describe from Salesforce', { objectName, orgId });
      
      const salesforceContext = { orgId, runAsUser: false, contextType: 'integration-context' };
      const objectDescribe = await orchestrator.salesforceService.describe(objectName, salesforceContext);

      // Process and enhance the describe result
      const processedMetadata = {
        objectName: objectDescribe.name,
        label: objectDescribe.label,
        labelPlural: objectDescribe.labelPlural,
        
        fields: objectDescribe.fields.map(field => ({
          name: field.name,
          label: field.label,
          type: field.type,
          length: field.length,
          required: field.nillable === false && !field.defaultedOnCreate,
          picklistValues: field.picklistValues?.map(pv => ({
            label: pv.label,
            value: pv.value,
            active: pv.active
          })) || null,
          referenceTo: field.referenceTo,
          relationshipName: field.relationshipName,
          helpText: field.inlineHelpText,
          filterable: field.filterable,
          sortable: field.sortable
        })),
        
        relationships: objectDescribe.fields
          .filter(field => field.type === 'reference' && field.relationshipName)
          .map(field => ({
            name: field.relationshipName,
            label: field.label,
            childSObject: field.referenceTo?.[0],
            required: field.nillable === false
          })),
          
        capabilities: {
          createable: objectDescribe.createable,
          updateable: objectDescribe.updateable,
          deletable: objectDescribe.deletable,
          queryable: objectDescribe.queryable
        }
      };

      // Cache the processed metadata
      this.metadataCache.set(cacheKey, {
        data: processedMetadata,
        timestamp: Date.now()
      });

      return processedMetadata;

    } catch (error) {
      this.logger.error('Failed to fetch object describe', {
        objectName,
        orgId,
        error: error.message
      });
      
      // Return minimal fallback
      return {
        objectName,
        label: objectName,
        fields: [],
        relationships: [],
        capabilities: {},
        fallback: true
      };
    }
  }

  /**
   * Extract fields referenced in workflow rule criteria and actions
   */
  extractWorkflowFields(workflowRule) {
    const fields = new Set();
    
    if (workflowRule.Metadata) {
      const metadata = workflowRule.Metadata;
      
      // Extract from criteria formula
      if (metadata.formula) {
        const fieldMatches = metadata.formula.match(/\b[A-Z][a-zA-Z0-9_]*\b/g);
        if (fieldMatches) {
          fieldMatches.forEach(match => {
            if (!match.includes('.')) { // Exclude cross-object references
              fields.add(match);
            }
          });
        }
      }
      
      // Extract from workflow actions
      if (metadata.actions) {
        metadata.actions.forEach(action => {
          if (action.field) {
            fields.add(action.field);
          }
          if (action.targetObject && action.targetField) {
            fields.add(action.targetField);
          }
        });
      }
    }
    
    return Array.from(fields);
  }

  /**
   * Extract cross-object references from workflow formulas
   */
  extractCrossObjectReferences(workflowRule) {
    const crossObjectRefs = new Set();
    
    if (workflowRule.Metadata?.formula) {
      const crossObjectPattern = /([A-Z][a-zA-Z0-9_]*)\./g;
      const matches = workflowRule.Metadata.formula.match(crossObjectPattern);
      
      if (matches) {
        matches.forEach(match => {
          const objectName = match.replace('.', '');
          if (this.isValidObjectName(objectName)) {
            if (objectName.endsWith('__r')) {
              // This is a relationship reference - we'll resolve it in the dependency graph
              // Don't add it directly, but flag it for relationship resolution
              this.logger.debug(`Found relationship reference: ${objectName} - will resolve in dependency graph`);
            } else {
              // This is a direct object reference
              crossObjectRefs.add(objectName);
            }
          }
        });
      }
    }
    
    return Array.from(crossObjectRefs);
  }

  /**
   * Extract all objects referenced in workflow rule
   */
  extractReferencedObjectsFromWorkflow(workflowRule) {
    const objects = new Set();
    objects.add(workflowRule.TableEnumOrId); // Primary object
    
    // Add cross-object references
    const crossRefs = this.extractCrossObjectReferences(workflowRule);
    crossRefs.forEach(obj => objects.add(obj));
    
    return Array.from(objects);
  }

  /**
   * Enhance metadata with picklist context for workflow fields
   */
  async enhanceWithPicklistContext(metadata, workflowRule, orgId, orchestrator) {
    const referencedFields = metadata.workflowContext.referencedFields;
    
    // Find picklist fields in the primary object
    const picklistFields = metadata.primaryObject.fields.filter(field => 
      field.picklistValues && referencedFields.includes(field.name)
    );
    
    // Store picklist context for prompt enhancement
    picklistFields.forEach(field => {
      metadata.workflowContext.picklistValues.set(field.name, {
        label: field.label,
        values: field.picklistValues,
        required: field.required
      });
    });
  }

  /**
   * Build object dependency graph for workflow transformation
   * This creates a complete map of all object relationships needed
   */
  async buildObjectDependencyGraph(metadata, workflowRule, orgId, orchestrator) {
    try {
      metadata.dependencyGraph = new Map();
      
      // Extract all field references from workflow
      const fieldRefs = this.extractAllFieldReferences(workflowRule);
      
      for (const fieldRef of fieldRefs) {
        // Parse relationship chain (e.g., "Account.Parent.Owner.Manager.Email")
        const chain = fieldRef.split('.');
        if (chain.length <= 1) continue; // Skip simple fields
        
        let currentObject = workflowRule.TableEnumOrId;
        let currentMetadata = metadata.primaryObject;
        const dependencyPath = [];
        
        // Traverse the relationship chain
        for (let i = 0; i < chain.length - 1; i++) {
          const fieldName = chain[i];
          
          // Skip if this looks like an object reference in the first position
          if (i === 0 && this.isValidObjectName(fieldName) && fieldName !== currentObject) {
            // This is a cross-object reference, switch context
            currentObject = fieldName;
            if (!metadata.relatedObjects.has(currentObject)) {
              try {
                const objMetadata = await this.getObjectDescribeWithCache(currentObject, orgId, orchestrator);
                metadata.relatedObjects.set(currentObject, objMetadata);
                currentMetadata = objMetadata;
              } catch (error) {
                this.logger.debug(`Could not describe object ${currentObject}: ${error.message}`);
                break;
              }
            } else {
              currentMetadata = metadata.relatedObjects.get(currentObject);
            }
            continue;
          }
          
          // Find the relationship field in current object
          const relationshipField = currentMetadata?.fields?.find(f => 
            f.name === fieldName || 
            f.name === fieldName.replace('__r', '__c') ||
            f.relationshipName === fieldName
          );
          
          if (relationshipField && relationshipField.referenceTo && relationshipField.referenceTo.length > 0) {
            const targetObject = relationshipField.referenceTo[0]; // Handle polymorphic lookups later
            dependencyPath.push({
              fromObject: currentObject,
              field: fieldName,
              toObject: targetObject,
              relationship: relationshipField.relationshipName || fieldName
            });
            
            // Fetch metadata for the target object if not already cached
            if (!metadata.relatedObjects.has(targetObject)) {
              try {
                const targetMetadata = await this.getObjectDescribeWithCache(targetObject, orgId, orchestrator);
                metadata.relatedObjects.set(targetObject, targetMetadata);
                currentObject = targetObject;
                currentMetadata = targetMetadata;
              } catch (error) {
                this.logger.debug(`Could not describe dependency ${targetObject}: ${error.message}`);
                break;
              }
            } else {
              currentObject = targetObject;
              currentMetadata = metadata.relatedObjects.get(targetObject);
            }
          }
        }
        
        // Store the dependency path
        if (dependencyPath.length > 0) {
          metadata.dependencyGraph.set(fieldRef, dependencyPath);
        }
      }
      
      this.logger.debug('Built object dependency graph', {
        workflowRuleId: workflowRule.Id,
        dependencyPaths: metadata.dependencyGraph.size,
        totalObjects: metadata.relatedObjects.size + 1
      });
      
    } catch (error) {
      this.logger.warn('Error building dependency graph', { error: error.message });
    }
  }

  /**
   * Extract all field references from workflow rule
   */
  extractAllFieldReferences(workflowRule) {
    const fieldRefs = new Set();
    
    // From criteria items
    if (workflowRule.Metadata?.criteriaItems) {
      workflowRule.Metadata.criteriaItems.forEach(item => {
        if (item.field) fieldRefs.add(item.field);
        if (item.valueField) fieldRefs.add(item.valueField);
      });
    }
    
    // From formula
    if (workflowRule.Metadata?.formula) {
      const fieldPattern = /[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*/g;
      const matches = workflowRule.Metadata.formula.match(fieldPattern) || [];
      matches.forEach(match => fieldRefs.add(match));
    }
    
    // From actions
    if (workflowRule.Metadata?.actions) {
      workflowRule.Metadata.actions.forEach(action => {
        // Field updates reference fields
        if (action.type === 'FieldUpdate' && action.field) {
          fieldRefs.add(action.field);
        }
      });
    }
    
    return Array.from(fieldRefs);
  }

  /**
   * Helper method to validate object names
   */
  isValidObjectName(name) {
    return /^[A-Z][a-zA-Z0-9_]*$/.test(name) && name.length > 1;
  }

  /**
   * Placeholder methods for complex operations (would integrate with Salesforce APIs)
   */
  async retrieveMetadataType(orgId, metadataType, scope) {
    // Integration with Salesforce Metadata API
    this.logger.debug(`Retrieving ${metadataType} for org ${orgId}`);
    return []; // Placeholder
  }

  analyzeDependencies(component, metadataType, allMetadata) {
    // Analyze component dependencies
    return []; // Placeholder
  }

  async performDependencyAnalysis(dependencies, config) { return []; }
  async performChangeImpactAnalysis(metadata, dependencies, config) { return []; }
  async performDataQualityAnalysis(metadata, config) { return []; }
  async performIntegrationAnalysis(metadata, config) { return []; }
  async performCustomizationAudit(metadata, config) { return []; }

  storeInspectionHistory(report) {
    this.inspectionHistory.set(report.id, report);
    this.logger.debug('Inspection report stored in history', { id: report.id });
  }
}
