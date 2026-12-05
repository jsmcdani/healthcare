// src/services/FlowDeploymentService.js - Service for deploying Flows to Salesforce
import jsforce from 'jsforce';
import yazl from 'yazl';
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import { lintFlowXml } from '../utils/flowLinter.js';
import { autoFixFlowXml } from '../utils/flowAutoFixer.js';

export class FlowDeploymentService {
  constructor(config = {}) {
    this.config = config;
    this.logger = new Logger('FlowDeploymentService');
    this.deploymentQueue = [];
    this.activeDeployments = new Map();
    this.initialized = false;
    this.orgRegistry = null; // Will be injected by orchestrator
    this.salesforceService = null; // Will be injected by orchestrator
  }

  async initialize() {
    this.logger.info('Initializing FlowDeploymentService');
    this.initialized = true;
    return true;
  }

  /**
   * Build in-memory ZIP file for Flow deployment
   * Uses yazl for zero-compression, pure-buffer approach (2-3ms overhead)
   * @private
   */
  async buildFlowZip(flowName, flowXmlString) {
    const zip = new yazl.ZipFile();

    const packageXml = `<?xml version="1.0" encoding="UTF-8"?>
<Package xmlns="http://soap.sforce.com/2006/04/metadata">
  <types>
    <members>${flowName}</members>
    <name>Flow</name>
  </types>
  <version>61.0</version>
</Package>`;

    zip.addBuffer(Buffer.from(packageXml, "utf8"), "package.xml");
    zip.addBuffer(
      Buffer.from(flowXmlString, "utf8"),
      `flows/${flowName}.flow-meta.xml`
    );

    zip.end();

    return new Promise((resolve, reject) => {
      const chunks = [];
      zip.outputStream.on("data", d => chunks.push(d));
      zip.outputStream.on("end", () => resolve(Buffer.concat(chunks)));
      zip.outputStream.on("error", reject);
    });
  }

  /**
   * Validate Flow XML using Salesforce's metadata API
   * This is the ONLY real validator - uses checkOnly deploy
   * @private
   */
  async validateFlowWithSalesforce(conn, flowName, flowXmlString) {
    this.logger.info(`🔍 Validating Flow XML with Salesforce metadata API...`);

    const zipBuffer = await this.buildFlowZip(flowName, flowXmlString);

    const deploy = await conn.metadata.deploy(zipBuffer, {
      singlePackage: true,
      checkOnly: true,  // Validation only, no actual deployment
      rollbackOnError: true,
    });

    this.logger.info(`Validation deploy ID: ${deploy.id}`);

    // Poll for completion
    let result;
    do {
      await new Promise(r => setTimeout(r, 1500));
      result = await conn.metadata.checkDeployStatus(deploy.id, true);
    } while (!result.done);

    const failures = result.details?.componentFailures || [];
    const failureArray = Array.isArray(failures) ? failures : [failures].filter(Boolean);

    this.logger.info(`Validation result: ${result.success ? '✅ VALID' : '❌ INVALID'}`);

    if (!result.success && failureArray.length > 0) {
      this.logger.error('Salesforce validation errors:', JSON.stringify(failureArray, null, 2));
    }

    return {
      valid: result.success,
      errors: failureArray,
      deployId: deploy.id
    };
  }

  async deployFlowXML(params) {
    this.logger.info('🚀 Starting deployFlowXML with params:', JSON.stringify(params, null, 2));
    
    const { 
      sourceOrgId,  // Source org where workflows were discovered
      targetOrgId,  // Target org for deployment (often same, but can be different)
      userId, 
      flowXML, 
      flowApiName,    // This is the actual parameter name from API
      flowLabel,      // This is the display label 
      objectName, 
      workflowRuleIds 
    } = params;
    
    // Use flowApiName as the technical name, fallback to flowLabel if needed
    const flowName = flowApiName || flowLabel || 'Generated_Flow';
    
    // Default to same org if no target specified
    const deployToOrgId = targetOrgId || sourceOrgId;
    
    this.logger.info(`Starting Flow deployment for ${flowName} on ${objectName}`);
    this.logger.info(`Source Org: ${sourceOrgId}, Target Org: ${deployToOrgId}`);
    
    // Create deployment ID for tracking
    const deploymentId = `DEPLOY_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    
    try {
      // Get target org connection from org registry
      const targetOrgConnection = await this.getOrgConnection(deployToOrgId, userId);
      
      if (!targetOrgConnection) {
        throw new AppError(`Cannot establish connection to target org ${deployToOrgId}`, 403);
      }
      
      // HAVEN LAYER PRE-DEPLOYMENT CHECKS (new safety feature)
      let havenPreCheckResult = null;
      if (this.orchestrator?.metadataGraphService && !params.skipHavenPreCheck) {
        try {
          havenPreCheckResult = await this.performHavenPreDeploymentChecks(
            deployToOrgId,
            flowXML,
            objectName,
            params
          );

          // Block deployment if critical issues found
          if (havenPreCheckResult.blockDeployment) {
            throw new AppError(
              `Haven Layer pre-deployment check failed: ${havenPreCheckResult.criticalIssues.join(', ')}`,
              400,
              { havenPreCheckResult }
            );
          }

          // Log warnings but allow deployment
          if (havenPreCheckResult.warnings.length > 0) {
            this.logger.warn('Haven Layer warnings detected:', havenPreCheckResult.warnings);
          }

          this.logger.info('Haven Layer pre-deployment checks passed', {
            componentCount: havenPreCheckResult.analyzedComponents,
            warningCount: havenPreCheckResult.warnings.length
          });
        } catch (havenError) {
          // If Haven pre-check throws, log but don't block deployment (Haven is optional)
          this.logger.warn('Haven pre-deployment check failed, continuing:', {
            error: havenError.message
          });
        }
      }

      // CRITICAL FIX: Unescape JSON-encoded XML if it was double-encoded
      let unescapedXML = flowXML;
      if (flowXML.includes('\\n') || flowXML.includes('\\"')) {
        this.logger.info('Detected JSON-encoded XML, unescaping...');
        try {
          // Parse as JSON string to unescape
          unescapedXML = JSON.parse(`"${flowXML}"`);
          this.logger.info('Successfully unescaped XML');
        } catch (e) {
          this.logger.warn('Failed to unescape XML as JSON, using manual replacement');
          // Fallback: manual replacement
          unescapedXML = flowXML
            .replace(/\\n/g, '\n')
            .replace(/\\"/g, '"')
            .replace(/\\t/g, '\t')
            .replace(/\\\\/g, '\\');
        }
      }

      // 🔥 SALESFORCE VALIDATION: Use Salesforce's metadata API as source of truth
      // This is faster and more accurate than local validation
      const salesforceValidation = await this.validateFlowWithSalesforce(
        targetOrgConnection,
        flowName,
        unescapedXML
      );

      if (!salesforceValidation.valid) {
        const errorDetails = salesforceValidation.errors.map(e =>
          `${e.problemType}: ${e.problem} (Line ${e.lineNumber || 'unknown'})`
        ).join('\n');

        throw new AppError(
          `Salesforce Flow validation failed:\n${errorDetails}`,
          400,
          {
            validationErrors: salesforceValidation.errors,
            deployId: salesforceValidation.deployId
          }
        );
      }

      this.logger.info('✅ Flow XML validated successfully by Salesforce');

      // Auto-fix and validate XML structure (local validation as backup)
      const validationResult = await this.validateFlowXML(unescapedXML);
      if (!validationResult.isValid) {
        throw new AppError(`Flow XML validation failed: ${validationResult.errors.join(', ')}`, 400);
      }

      // Use fixed XML if auto-fixer made changes
      const finalXML = validationResult.fixedXml || unescapedXML;
      if (validationResult.fixes && validationResult.fixes.length > 0) {
        this.logger.info(`Auto-fixed ${validationResult.fixes.length} issues in Flow XML:`, validationResult.fixes);
      }

      // Create deployment package
      const deploymentPackage = this.createDeploymentPackage(finalXML, flowName);
      
      // Start deployment tracking
      this.activeDeployments.set(deploymentId, {
        id: deploymentId,
        sourceOrgId,
        targetOrgId: deployToOrgId,
        userId,
        flowName,
        objectName,
        workflowRuleIds,
        status: 'preparing',
        startTime: new Date().toISOString(),
        progress: 0,
        messages: []
      });
      
      // Use Metadata API instead of Tooling API - based on working test framework
      this.logger.info('Switching to Metadata API deployment (more reliable than Tooling API)');
      const deployResult = await this.deployUsingMetadataAPI(
        targetOrgConnection,
        deploymentPackage,
        deploymentId
      );
      
      // Update deployment status
      const deployment = this.activeDeployments.get(deploymentId);
      deployment.status = deployResult.success ? 'completed' : 'failed';
      deployment.endTime = new Date().toISOString();
      deployment.result = deployResult;
      
      this.logger.info(`Flow deployment ${deploymentId} ${deployResult.success ? 'completed' : 'failed'}`);

      return {
        success: deployResult.success,
        deploymentId,
        flowId: deployResult.flowId,
        flowDefId: deployResult.flowDefId,
        flowBuilderUrl: deployResult.flowBuilderUrl,
        sourceOrgId,
        targetOrgId: deployToOrgId,
        messages: deployResult.messages || [],
        errors: deployResult.errors || []
      };
      
    } catch (error) {
      this.logger.error('Flow deployment failed:', error);
      
      // Update deployment status
      if (this.activeDeployments.has(deploymentId)) {
        const deployment = this.activeDeployments.get(deploymentId);
        deployment.status = 'failed';
        deployment.endTime = new Date().toISOString();
        deployment.error = error.message || error.toString() || 'Unknown error';
      }
      
      const errorMessage = error.message || error.toString() || 'Unknown deployment error';
      throw new AppError(
        `Flow deployment failed: ${errorMessage}`,
        error.statusCode || 500,
        { deploymentId, originalError: error }
      );
    }
  }

  /**
   * Perform Haven Layer pre-deployment checks to prevent breaking deployments
   * @param {string} orgId - Target org ID for deployment
   * @param {string} flowXML - Flow XML to analyze
   * @param {string} objectName - Primary object for the flow
   * @param {object} params - Deployment parameters
   * @returns {object} Pre-check result with blockDeployment flag, critical issues, and warnings
   */
  async performHavenPreDeploymentChecks(orgId, flowXML, objectName, params) {
    this.logger.info('🛡️ Haven Layer: Starting pre-deployment checks', { objectName });

    const result = {
      blockDeployment: false,
      criticalIssues: [],
      warnings: [],
      analyzedComponents: 0,
      fieldDependencies: [],
      circularDependencies: [],
      riskScore: 0
    };

    try {
      const metadataGraph = this.orchestrator.metadataGraphService;

      // Step 1: Extract all field references from Flow XML
      const fieldReferences = this.extractFieldReferencesFromFlow(flowXML, objectName);
      result.analyzedComponents = fieldReferences.length;

      this.logger.debug(`Extracted ${fieldReferences.length} field references from Flow XML`);

      // Step 2: Check each field reference against Haven Layer
      for (const fieldRef of fieldReferences) {
        const fieldKey = metadataGraph.generateVertexKey(
          orgId,
          fieldRef.qualifiedApiName,
          metadataGraph.vertexKinds.FIELD
        );

        // Check if field exists in metadata graph
        const fieldExists = await this.checkComponentExists(orgId, fieldKey);

        if (!fieldExists) {
          // CRITICAL: Referenced field doesn't exist in target org
          result.criticalIssues.push(
            `Field ${fieldRef.qualifiedApiName} referenced in ${fieldRef.context} does not exist in target org`
          );
          result.blockDeployment = true;
          continue;
        }

        // Check for circular dependencies on this field
        try {
          const circularCheck = await metadataGraph.detectCircularDependencies(
            orgId,
            fieldKey
          );

          if (circularCheck.totalCycles > 0) {
            result.circularDependencies.push({
              field: fieldRef.qualifiedApiName,
              cycles: circularCheck.totalCycles,
              paths: circularCheck.cycles?.slice(0, 3) || [] // Limit to first 3 cycle paths
            });

            result.warnings.push(
              `Field ${fieldRef.qualifiedApiName} has ${circularCheck.totalCycles} circular dependencies`
            );
          }
        } catch (circularError) {
          this.logger.warn(`Failed to check circular dependencies for ${fieldRef.qualifiedApiName}:`, {
            error: circularError.message
          });
        }

        // Get impact analysis for this field (what depends on it)
        try {
          const impactResult = await metadataGraph.getImpactAnalysis(
            orgId,
            fieldKey,
            3 // Shallow depth for performance
          );

          result.fieldDependencies.push({
            field: fieldRef.qualifiedApiName,
            context: fieldRef.context,
            impactCount: impactResult.totalImpacts,
            maxDepth: impactResult.maxDepth
          });

          // Warn if field has high impact (risky to change)
          if (impactResult.totalImpacts > 50) {
            result.warnings.push(
              `Field ${fieldRef.qualifiedApiName} has high impact (${impactResult.totalImpacts} components) - deployment may affect many components`
            );
          }
        } catch (impactError) {
          this.logger.warn(`Failed to analyze impact for ${fieldRef.qualifiedApiName}:`, {
            error: impactError.message
          });
        }
      }

      // Step 3: Check if object exists and is deployable
      const objectKey = metadataGraph.generateVertexKey(
        orgId,
        objectName,
        metadataGraph.vertexKinds.OBJECT
      );

      const objectExists = await this.checkComponentExists(orgId, objectKey);
      if (!objectExists) {
        result.criticalIssues.push(
          `Object ${objectName} does not exist in target org - Flow cannot be deployed`
        );
        result.blockDeployment = true;
      }

      // Step 4: Calculate deployment risk score (0-10 scale)
      result.riskScore = this.calculateDeploymentRiskScore({
        totalFields: fieldReferences.length,
        missingFields: result.criticalIssues.length,
        circularDependencyCount: result.circularDependencies.length,
        highImpactFields: result.fieldDependencies.filter(fd => fd.impactCount > 50).length,
        objectMissing: !objectExists
      });

      // Step 5: Add risk-based warnings
      if (result.riskScore >= 7) {
        result.warnings.push(
          `HIGH RISK DEPLOYMENT (score: ${result.riskScore}/10) - Review all dependencies before deploying`
        );
      } else if (result.riskScore >= 4) {
        result.warnings.push(
          `MODERATE RISK DEPLOYMENT (score: ${result.riskScore}/10) - Some dependencies may be affected`
        );
      }

      this.logger.info('🛡️ Haven Layer: Pre-deployment checks completed', {
        blockDeployment: result.blockDeployment,
        criticalIssues: result.criticalIssues.length,
        warnings: result.warnings.length,
        riskScore: result.riskScore,
        analyzedComponents: result.analyzedComponents
      });

      return result;

    } catch (error) {
      this.logger.error('Haven pre-deployment check failed:', {
        error: error.message,
        stack: error.stack
      });

      // Don't block deployment if Haven check fails (Haven is optional)
      return {
        blockDeployment: false,
        criticalIssues: [],
        warnings: [`Haven pre-check encountered error: ${error.message}`],
        analyzedComponents: 0,
        fieldDependencies: [],
        circularDependencies: [],
        riskScore: 0
      };
    }
  }

  /**
   * Extract all field references from Flow XML
   * @param {string} flowXML - Flow XML to parse
   * @param {string} primaryObject - Primary object for the flow
   * @returns {array} Array of field references with context
   */
  extractFieldReferencesFromFlow(flowXML, primaryObject) {
    const fieldReferences = [];

    // Extract fields from record updates (inputAssignments)
    const inputAssignmentMatches = flowXML.match(/<inputAssignments>([\s\S]*?)<\/inputAssignments>/g);
    if (inputAssignmentMatches) {
      inputAssignmentMatches.forEach(assignment => {
        const fieldMatch = assignment.match(/<field>([^<]+)<\/field>/);
        if (fieldMatch && fieldMatch[1]) {
          const fieldName = fieldMatch[1];
          // Construct qualified API name (Object.Field)
          const qualifiedApiName = fieldName.includes('.')
            ? fieldName
            : `${primaryObject}.${fieldName}`;

          fieldReferences.push({
            qualifiedApiName,
            context: 'recordUpdate.inputAssignment',
            type: 'field-update'
          });
        }
      });
    }

    // Extract fields from filters (in start element)
    const filterMatches = flowXML.match(/<filters>([\s\S]*?)<\/filters>/g);
    if (filterMatches) {
      filterMatches.forEach(filter => {
        const fieldMatch = filter.match(/<field>([^<]+)<\/field>/);
        if (fieldMatch && fieldMatch[1]) {
          const fieldName = fieldMatch[1];
          const qualifiedApiName = fieldName.includes('.')
            ? fieldName
            : `${primaryObject}.${fieldName}`;

          fieldReferences.push({
            qualifiedApiName,
            context: 'start.filter',
            type: 'criteria-field'
          });
        }
      });
    }

    // Extract fields from filterFormula
    const filterFormulaMatch = flowXML.match(/<filterFormula>([\s\S]*?)<\/filterFormula>/);
    if (filterFormulaMatch && filterFormulaMatch[1]) {
      const formula = filterFormulaMatch[1];

      // Extract field references from formula (field references typically use {!FieldName} or $Record.FieldName)
      const formulaFieldMatches = formula.match(/\{!([A-Za-z0-9_]+)\}|\$Record\.([A-Za-z0-9_]+)/g);
      if (formulaFieldMatches) {
        formulaFieldMatches.forEach(fieldRef => {
          // Extract field name from {!FieldName} or $Record.FieldName
          const fieldName = fieldRef.replace(/\{!|\}/g, '').replace('$Record.', '');
          const qualifiedApiName = `${primaryObject}.${fieldName}`;

          fieldReferences.push({
            qualifiedApiName,
            context: 'start.filterFormula',
            type: 'formula-reference'
          });
        });
      }
    }

    // Extract fields from scheduled paths (timeSource)
    const timeSourceMatches = flowXML.match(/<timeSource>([^<]+)<\/timeSource>/g);
    if (timeSourceMatches) {
      timeSourceMatches.forEach(timeSource => {
        const fieldMatch = timeSource.match(/<timeSource>([^<]+)<\/timeSource>/);
        if (fieldMatch && fieldMatch[1]) {
          const fieldName = fieldMatch[1];
          const qualifiedApiName = fieldName.includes('.')
            ? fieldName
            : `${primaryObject}.${fieldName}`;

          fieldReferences.push({
            qualifiedApiName,
            context: 'scheduledPath.timeSource',
            type: 'time-source-field'
          });
        }
      });
    }

    // Extract fields from decision conditions
    const leftValueRefMatches = flowXML.match(/<leftValueReference>([^<]+)<\/leftValueReference>/g);
    if (leftValueRefMatches) {
      leftValueRefMatches.forEach(leftValueRef => {
        const fieldMatch = leftValueRef.match(/<leftValueReference>([^<]+)<\/leftValueReference>/);
        if (fieldMatch && fieldMatch[1]) {
          const fieldRef = fieldMatch[1];
          // Check if it's a record field reference ($Record.FieldName)
          if (fieldRef.startsWith('$Record.')) {
            const fieldName = fieldRef.replace('$Record.', '');
            const qualifiedApiName = `${primaryObject}.${fieldName}`;

            fieldReferences.push({
              qualifiedApiName,
              context: 'decision.condition',
              type: 'decision-criteria'
            });
          }
        }
      });
    }

    // Remove duplicates
    const uniqueReferences = [];
    const seen = new Set();

    for (const ref of fieldReferences) {
      const key = `${ref.qualifiedApiName}|${ref.context}`;
      if (!seen.has(key)) {
        seen.add(key);
        uniqueReferences.push(ref);
      }
    }

    return uniqueReferences;
  }

  /**
   * Check if a component exists in the metadata graph
   * @param {string} orgId - Organization ID
   * @param {string} componentKey - Vertex key for the component
   * @returns {boolean} True if component exists
   */
  async checkComponentExists(orgId, componentKey) {
    try {
      const metadataGraph = this.orchestrator.metadataGraphService;

      // Try to get the vertex - if it exists, getImpactAnalysis will return results
      const result = await metadataGraph.getImpactAnalysis(orgId, componentKey, 1);

      // If we got a result without error, component exists
      return result !== null;
    } catch (error) {
      // If component doesn't exist, getImpactAnalysis may throw an error
      this.logger.debug(`Component ${componentKey} not found in metadata graph:`, {
        error: error.message
      });
      return false;
    }
  }

  /**
   * Calculate deployment risk score based on Haven analytics
   * @param {object} metrics - Risk metrics from Haven checks
   * @returns {number} Risk score (0-10 scale)
   */
  calculateDeploymentRiskScore(metrics) {
    let score = 0;

    // Missing fields or object = critical (block deployment)
    if (metrics.missingFields > 0) {
      score += 10; // Maximum risk
      return Math.min(score, 10);
    }

    if (metrics.objectMissing) {
      score += 10; // Maximum risk
      return Math.min(score, 10);
    }

    // Circular dependencies = high risk
    score += Math.min(metrics.circularDependencyCount * 2, 4); // Up to +4

    // High impact fields = moderate risk
    score += Math.min(metrics.highImpactFields * 1, 3); // Up to +3

    // Many field references = slight risk increase
    if (metrics.totalFields > 20) {
      score += 2;
    } else if (metrics.totalFields > 10) {
      score += 1;
    }

    return Math.min(score, 10);
  }

  async validateFlowXML(flowXML) {
    try {
      // Step 1: Auto-fix common issues
      const fixResult = autoFixFlowXml(flowXML);

      // Step 2: Lint the fixed XML
      const lintResult = lintFlowXml(fixResult.fixedXml);

      // Step 3: Return combined result
      return {
        isValid: lintResult.ok,
        errors: lintResult.errors,
        warnings: lintResult.warns,
        fixes: fixResult.fixes,
        fixedXml: fixResult.wasFixed ? fixResult.fixedXml : null
      };

    } catch (error) {
      this.logger.error('XML validation error:', error);
      return {
        isValid: false,
        errors: [`Validation error: ${error.message}`],
        warnings: [],
        fixes: [],
        fixedXml: null
      };
    }
  }

  createDeploymentPackage(flowXML, flowName) {
    // Ensure proper Flow metadata structure
    const packageXML = `<?xml version="1.0" encoding="UTF-8"?>
<Package xmlns="http://soap.sforce.com/2006/04/metadata">
    <types>
        <members>${flowName}</members>
        <name>Flow</name>
    </types>
    <version>59.0</version>
</Package>`;

    return {
      flowMetadata: flowXML,
      packageXML,
      flowName,
      deploymentType: 'Flow'
    };
  }

  async deployUsingToolingAPI(connection, deploymentPackage, deploymentId) {
    const { flowMetadata, flowName } = deploymentPackage;
    
    try {
      // Update deployment progress
      this.updateDeploymentProgress(deploymentId, 25, 'Connecting to target Salesforce org');
      
      // Check if Flow already exists
      const existingFlows = await connection.tooling.query(
        `SELECT Id, MasterLabel, Status FROM Flow WHERE MasterLabel = '${flowName}' AND Status != 'Obsolete'`
      );
      
      this.updateDeploymentProgress(deploymentId, 50, 'Preparing Flow metadata');
      
      // Parse and clean metadata (same safety checks as Metadata API path)
      const parsedMetadata = this.parseFlowMetadata(flowMetadata);
      
      // Ensure no id fields are present in the metadata object (recursively clean)
      this.removeIdFieldsRecursively(parsedMetadata);
      if (parsedMetadata.id) {
        delete parsedMetadata.id;
        this.logger.warn(`Removed top-level id field from Flow metadata to prevent deployment error`);
      }
      
      // Debug log the exact structure being sent (Tooling API path)
      this.logger.info(`Flow Tooling API deployment object:`, {
        fullName: flowName,
        metadataHasId: !!parsedMetadata.id,
        metadataKeys: Object.keys(parsedMetadata),
        processType: parsedMetadata.processType
      });

      let result;
      if (existingFlows.records.length > 0) {
        // Update existing Flow
        const flowId = existingFlows.records[0].Id;
        this.logger.info(`Updating existing Flow: ${flowId}`);
        
        result = await connection.tooling.sobject('Flow').update({
          Id: flowId,
          Metadata: parsedMetadata,
          FullName: flowName
        });
        
        this.updateDeploymentProgress(deploymentId, 75, 'Flow updated');
      } else {
        // Create new Flow using CORRECT Tooling API structure
        this.logger.info(`Creating new Flow: ${flowName}`);
        
        // For Tooling API, FullName must be OUTSIDE Metadata, not inside
        // Remove fullName from metadata if it exists
        if (parsedMetadata.fullName) {
          delete parsedMetadata.fullName;
        }
        
        // Correct Tooling API structure based on working tests
        const toolingFlowObject = {
          FullName: flowName,  // Capital F, outside Metadata
          Metadata: parsedMetadata  // This contains the flow properties
        };
        
        // Log the final object being sent to Tooling API
        this.logger.info(`Final Tooling API create payload:`, {
          FullName: toolingFlowObject.FullName,
          hasMetadata: !!toolingFlowObject.Metadata,
          metadataKeys: Object.keys(toolingFlowObject.Metadata),
          hasIdInObject: !!toolingFlowObject.id || !!toolingFlowObject.Id
        });
        
        result = await connection.tooling.sobject('Flow').create(toolingFlowObject);
        
        this.updateDeploymentProgress(deploymentId, 75, 'Flow created');
      }
      
      // Activate the Flow if needed
      if (result.success && flowMetadata.includes('<status>Active</status>')) {
        await this.activateFlow(connection, result.id, flowName);
        this.updateDeploymentProgress(deploymentId, 90, 'Flow activated');
      }
      
      this.updateDeploymentProgress(deploymentId, 100, 'Deployment complete');
      
      return {
        success: result.success,
        id: result.id,
        messages: [`Flow ${flowName} deployed successfully`],
        errors: result.errors || []
      };
      
    } catch (error) {
      this.logger.error('Tooling API deployment error:', error);
      throw error;
    }
  }

  /**
   * Deploy using Salesforce Metadata API (handles raw XML directly)
   */
  async deployUsingMetadataAPI(connection, deploymentPackage, deploymentId) {
    try {
      const { flowMetadata, flowName } = deploymentPackage;

      this.updateDeploymentProgress(deploymentId, 25, 'Preparing Flow metadata for direct deployment');

      // DEBUG: Save XML to file for inspection
      try {
        const fs = await import('fs');
        const debugXml = `<?xml version="1.0" encoding="UTF-8"?>\n${flowMetadata}`;
        await fs.promises.writeFile(`debug-flow-${flowName}-${Date.now()}.xml`, debugXml);
        this.logger.info(`📝 Saved debug XML to debug-flow-${flowName}-${Date.now()}.xml`);
      } catch (e) {
        this.logger.warn('Failed to save debug XML:', e.message);
      }

      // Use direct JSforce Metadata API deployment - no zip needed
      this.updateDeploymentProgress(deploymentId, 50, 'Deploying Flow via direct Metadata API');
      this.logger.info(`Deploying Flow ${flowName} using direct Metadata API`);
      
      // Parse XML into proper metadata object and create array (JSForce expects array of objects)
      const parsedMetadata = this.parseFlowMetadata(flowMetadata);
      parsedMetadata.fullName = flowName;
      
      // Remove any id fields that would cause deployment errors
      this.removeIdFieldsRecursively(parsedMetadata);
      if (parsedMetadata.id) {
        delete parsedMetadata.id;
      }
      
      this.logger.info(`Deploying Flow metadata object to Metadata API`);

      this.updateDeploymentProgress(deploymentId, 75, 'Deploying via Metadata API upsert');

      // JSForce metadata.upsert expects array of metadata objects and creates new version if exists
      const deployResult = await connection.metadata.upsert('Flow', [parsedMetadata]);

      this.logger.info(`Direct metadata deployment result: ${JSON.stringify(deployResult, null, 2)}`);

      this.updateDeploymentProgress(deploymentId, 90, 'Processing deployment results');

      // Handle both single result and array results
      const result = Array.isArray(deployResult) ? deployResult[0] : deployResult;

      this.logger.info(`Upsert result details: ${JSON.stringify({
        success: result.success,
        id: result.id,
        fullName: result.fullName,
        created: result.created
      }, null, 2)}`);

      if (result.success) {
        this.logger.info(`Flow ${flowName} deployed successfully via direct Metadata API`);

        if (result.id) {
          this.logger.info(`✅ Flow ID from upsert: ${result.id}`);
        } else {
          this.logger.warn(`⚠️ Upsert succeeded but no ID returned, will query for Flow`);
        }

        this.updateDeploymentProgress(deploymentId, 95, 'Querying for Flow IDs');

        // Query for both FlowDefinition and Flow version IDs
        let flowDefId = null;
        let flowVersionId = result.id || null;  // Use result.id if available
        let flowBuilderUrl = null;

        try {
          // Query FlowDefinition to get both IDs (using Tooling API)
          const queryResult = await connection.tooling.query(
            `SELECT Id, LatestVersionId FROM FlowDefinition WHERE DeveloperName = '${flowName}' LIMIT 1`
          );

          if (queryResult.records && queryResult.records.length > 0) {
            const flowDef = queryResult.records[0];
            flowDefId = flowDef.Id;

            // If we didn't get ID from upsert, get it from the query
            if (!flowVersionId) {
              flowVersionId = flowDef.LatestVersionId;
              this.logger.info(`✅ Flow version ID from query: ${flowVersionId}`);
            }

            // Get org instance URL from connection
            const instanceUrl = connection.instanceUrl;

            // Build Flow Builder URL
            flowBuilderUrl = `${instanceUrl}/builder_platform_interaction/flowBuilder.app?flowDefId=${flowDefId}`;

            this.logger.info(`✅ FlowDefinition ID: ${flowDefId}`);
            this.logger.info(`✅ Flow Builder URL: ${flowBuilderUrl}`);
          } else {
            this.logger.error(`❌ Could not find FlowDefinition for ${flowName} - deployment may have failed`);
            return {
              success: false,
              id: null,
              flowId: null,
              flowDefId: null,
              flowBuilderUrl: null,
              messages: [],
              errors: [`Flow not found after deployment - DeveloperName: ${flowName}`]
            };
          }
        } catch (queryError) {
          this.logger.error(`❌ Error querying for Flow:`, queryError.message);
          return {
            success: false,
            id: null,
            flowId: null,
            flowDefId: null,
            flowBuilderUrl: null,
            messages: [],
            errors: [`Failed to query for Flow after deployment: ${queryError.message}`]
          };
        }

        this.updateDeploymentProgress(deploymentId, 100, 'Deployment successful');

        return {
          success: true,
          id: result.id || flowVersionId,
          flowId: flowVersionId,
          flowDefId: flowDefId,
          flowBuilderUrl: flowBuilderUrl,
          messages: [`Flow ${flowName} deployed successfully via direct Metadata API`],
          errors: []
        };
      } else {
        // Handle different error structures from Salesforce API
        let errors = ['Unknown deployment error'];
        if (result.errors) {
          if (Array.isArray(result.errors)) {
            errors = result.errors;
          } else if (result.errors.message) {
            errors = [result.errors.message];
          } else if (typeof result.errors === 'string') {
            errors = [result.errors];
          } else {
            errors = [JSON.stringify(result.errors)];
          }
        }
        
        // Log the actual error for debugging
        this.logger.error('Salesforce deployment error details:', {
          fullName: result.fullName,
          errors: result.errors,
          success: result.success
        });
        
        return {
          success: false,
          id: null,
          messages: [],
          errors: errors
        };
      }
      
    } catch (error) {
      this.logger.error('Direct Metadata API deployment error:', {
        message: error.message,
        stack: error.stack,
        name: error.name,
        fullError: JSON.stringify(error, Object.getOwnPropertyNames(error), 2)
      });
      throw new Error(`Deployment failed: ${error.message || error.toString() || 'Unknown error'}`);
    }
  }


  parseFlowMetadata(flowXML) {
    // Convert XML string to metadata object structure for Tooling API
    // Enhanced parsing to properly handle Flow XML structure
    
    // CRITICAL: Remove any <id> elements that would cause "fullName must be set and id must be empty" error
    const cleanedXML = flowXML.replace(/<id>.*?<\/id>/g, '').replace(/<id\/>/g, '');
    
    const metadata = {
      processType: this.extractXMLValue(cleanedXML, 'processType') || 'AutoLaunchedFlow',
      label: this.extractXMLValue(cleanedXML, 'label') || 'Generated Flow',
      description: this.extractXMLValue(cleanedXML, 'description') || 'Flow converted from Workflow Rule',
      apiVersion: 59.0, // Use latest API version for Flow deployment
      status: this.extractXMLValue(cleanedXML, 'status') || 'Draft'
    };

    // Handle startElementReference - only add if it exists
    const startElementRef = this.extractXMLValue(cleanedXML, 'startElementReference');
    if (startElementRef) {
      metadata.startElementReference = startElementRef;
    }
    
    // Parse all Flow elements comprehensively
    
    // Parse start element (trigger)
    if (cleanedXML.includes('<start>')) {
      const startElement = this.parseStartElement(cleanedXML);
      if (startElement) {
        metadata.start = startElement;
      }
    }
    
    // Parse processMetadataValues
    const processMetadataValues = this.parseProcessMetadataValues(cleanedXML);
    if (processMetadataValues && processMetadataValues.length > 0) {
      metadata.processMetadataValues = processMetadataValues;
    }
    
    // Parse record updates
    const recordUpdates = this.parseRecordUpdates(cleanedXML);
    if (recordUpdates && recordUpdates.length > 0) {
      metadata.recordUpdates = recordUpdates;
    }

    // Parse record creates (for Tasks)
    const recordCreates = this.parseRecordCreates(cleanedXML);
    if (recordCreates && recordCreates.length > 0) {
      metadata.recordCreates = recordCreates;
    }

    // Parse action calls (for email alerts, tasks, etc.)
    const actionCalls = this.parseActionCalls(cleanedXML);
    if (actionCalls && actionCalls.length > 0) {
      metadata.actionCalls = actionCalls;
    }
    
    // Parse scheduled paths (for time-dependent actions)
    const scheduledPaths = this.parseScheduledPaths(cleanedXML);
    if (scheduledPaths && scheduledPaths.length > 0) {
      metadata.scheduledPaths = scheduledPaths;
    }
    
    // Parse decisions
    const decisions = this.parseDecisions(cleanedXML);
    if (decisions && decisions.length > 0) {
      metadata.decisions = decisions;
    }
    
    // Parse assignments (variable assignments)
    const assignments = this.parseAssignments(cleanedXML);
    if (assignments && assignments.length > 0) {
      metadata.assignments = assignments;
    }
    
    // Parse variables
    const variables = this.parseVariables(cleanedXML);
    if (variables && variables.length > 0) {
      metadata.variables = variables;
    }
    
    // Parse constants
    const constants = this.parseConstants(cleanedXML);
    if (constants && constants.length > 0) {
      metadata.constants = constants;
    }
    
    // Parse formulas
    const formulas = this.parseFormulas(cleanedXML);
    if (formulas && formulas.length > 0) {
      metadata.formulas = formulas;
    }
    
    this.logger.debug(`Parsed Flow metadata for ${metadata.label}:`, {
      processType: metadata.processType,
      status: metadata.status,
      hasStart: !!metadata.start,
      recordUpdatesCount: metadata.recordUpdates?.length || 0,
      recordCreatesCount: metadata.recordCreates?.length || 0,
      actionCallsCount: metadata.actionCalls?.length || 0,
      scheduledPathsCount: metadata.scheduledPaths?.length || 0
    });
    
    return metadata;
  }

  extractXMLValue(xml, tagName) {
    const regex = new RegExp(`<${tagName}>([^<]+)<\/${tagName}>`, 'i');
    const match = xml.match(regex);
    return match ? match[1] : null;
  }

  parseValueElement(valueXML) {
    // Parse Flow <value> element which can contain nested elements
    const valueMatch = valueXML.match(/<value>([\s\S]*?)<\/value>/);
    if (!valueMatch) return null;

    const valueContent = valueMatch[1];

    // Check for different value types
    if (valueContent.includes('<stringValue>')) {
      const stringValue = this.extractXMLValue(valueContent, 'stringValue');
      return { stringValue };
    }
    if (valueContent.includes('<elementReference>')) {
      const elementReference = this.extractXMLValue(valueContent, 'elementReference');
      return { elementReference };
    }
    if (valueContent.includes('<booleanValue>')) {
      const booleanValue = this.extractXMLValue(valueContent, 'booleanValue') === 'true';
      return { booleanValue };
    }
    if (valueContent.includes('<numberValue>')) {
      const numberValue = parseFloat(this.extractXMLValue(valueContent, 'numberValue'));
      return { numberValue };
    }
    if (valueContent.includes('<dateValue>')) {
      const dateValue = this.extractXMLValue(valueContent, 'dateValue');
      return { dateValue };
    }
    if (valueContent.includes('<dateTimeValue>')) {
      const dateTimeValue = this.extractXMLValue(valueContent, 'dateTimeValue');
      return { dateTimeValue };
    }

    // If no nested element found, return null
    return null;
  }

  /**
   * Recursively remove any 'id' fields from an object to prevent deployment errors
   */
  removeIdFieldsRecursively(obj) {
    if (!obj || typeof obj !== 'object') return;
    
    if (Array.isArray(obj)) {
      obj.forEach(item => this.removeIdFieldsRecursively(item));
    } else {
      Object.keys(obj).forEach(key => {
        if (key === 'id' || key === 'Id') {
          delete obj[key];
          this.logger.debug(`Removed ${key} field to prevent deployment error`);
        } else if (typeof obj[key] === 'object') {
          this.removeIdFieldsRecursively(obj[key]);
        }
      });
    }
  }

  parseStartElement(flowXML) {
    const startMatch = flowXML.match(/<start>([\s\S]*?)<\/start>/);
    if (!startMatch) return null;
    
    const startXML = startMatch[1];
    const startElement = {
      locationX: parseInt(this.extractXMLValue(startXML, 'locationX') || '50'),
      locationY: parseInt(this.extractXMLValue(startXML, 'locationY') || '50'),
      object: this.extractXMLValue(startXML, 'object'),
      recordTriggerType: this.extractXMLValue(startXML, 'recordTriggerType') || 'Create',
      triggerType: this.extractXMLValue(startXML, 'triggerType') || 'RecordAfterSave'
    };
    
    // Parse connector
    const targetReference = this.extractXMLValue(startXML, 'targetReference');
    if (targetReference) {
      startElement.connector = {
        targetReference: targetReference
      };
    }
    
    // Parse filterFormula (takes precedence over filters)
    const filterFormulaMatch = startXML.match(/<filterFormula>([\s\S]*?)<\/filterFormula>/);
    if (filterFormulaMatch) {
      const rawFormula = filterFormulaMatch[1];

      // CRITICAL: Clean HTML entities and compact whitespace
      // LLM generates &quot;, &amp;quot;, &apos;, <br> which bloat formula size
      let cleanedFormula = rawFormula
        .replace(/&amp;quot;/g, '"')    // Double-encoded quotes
        .replace(/&quot;/g, '"')         // HTML quote entities
        .replace(/&apos;/g, "'")         // HTML apostrophe entities
        .replace(/<br\s*\/?>/gi, ' ')    // Line breaks to spaces
        .replace(/\s+/g, ' ')            // Multiple spaces to single space
        .trim();

      startElement.filterFormula = cleanedFormula;

      this.logger.info('🔍 FILTERFORMULA CLEANING:', {
        originalLength: rawFormula.length,
        cleanedLength: cleanedFormula.length,
        savedChars: rawFormula.length - cleanedFormula.length,
        first200: cleanedFormula.substring(0, 200)
      });
    }

    // Parse filters
    const filterMatches = startXML.match(/<filters>([\s\S]*?)<\/filters>/g);
    if (filterMatches && filterMatches.length > 0) {
      startElement.filters = filterMatches.map(filterXML => {
        const filter = {
          field: this.extractXMLValue(filterXML, 'field'),
          operator: this.extractXMLValue(filterXML, 'operator')
        };

        // Parse value (can be different types)
        const valueMatch = filterXML.match(/<value>([\s\S]*?)<\/value>/);
        if (valueMatch) {
          const valueXML = valueMatch[1];
          if (valueXML.includes('<booleanValue>')) {
            filter.value = {
              booleanValue: this.extractXMLValue(valueXML, 'booleanValue') === 'true'
            };
          } else if (valueXML.includes('<stringValue>')) {
            filter.value = {
              stringValue: this.extractXMLValue(valueXML, 'stringValue')
            };
          } else if (valueXML.includes('<numberValue>')) {
            filter.value = {
              numberValue: parseFloat(this.extractXMLValue(valueXML, 'numberValue'))
            };
          }
        }

        return filter;
      });

      // Parse filter logic
      const filterLogic = this.extractXMLValue(startXML, 'filterLogic');
      if (filterLogic) {
        startElement.filterLogic = filterLogic;
      }
    }

    return startElement;
  }

  parseProcessMetadataValues(flowXML) {
    const values = [];
    const valueMatches = flowXML.match(/<processMetadataValues>([\s\S]*?)<\/processMetadataValues>/g);
    
    if (valueMatches) {
      valueMatches.forEach(valueXML => {
        const processValue = {
          name: this.extractXMLValue(valueXML, 'name')
        };
        
        // Parse value (can be different types)
        const valueMatch = valueXML.match(/<value>([\s\S]*?)<\/value>/);
        if (valueMatch) {
          const innerValueXML = valueMatch[1];
          if (innerValueXML.includes('<stringValue>')) {
            processValue.value = {
              stringValue: this.extractXMLValue(innerValueXML, 'stringValue')
            };
          } else if (innerValueXML.includes('<booleanValue>')) {
            processValue.value = {
              booleanValue: this.extractXMLValue(innerValueXML, 'booleanValue') === 'true'
            };
          } else if (innerValueXML.includes('<numberValue>')) {
            processValue.value = {
              numberValue: parseFloat(this.extractXMLValue(innerValueXML, 'numberValue'))
            };
          }
        }
        
        values.push(processValue);
      });
    }
    
    return values;
  }

  parseRecordUpdates(flowXML) {
    const updates = [];
    const updateMatches = flowXML.match(/<recordUpdates>([\s\S]*?)<\/recordUpdates>/g);
    
    if (updateMatches) {
      updateMatches.forEach(updateXML => {
        const update = {
          name: this.extractXMLValue(updateXML, 'name'),
          label: this.extractXMLValue(updateXML, 'label'),
          locationX: parseInt(this.extractXMLValue(updateXML, 'locationX') || '250'),
          locationY: parseInt(this.extractXMLValue(updateXML, 'locationY') || '250'),
          object: this.extractXMLValue(updateXML, 'object')
        };
        
        // Parse input assignments
        const inputMatches = updateXML.match(/<inputAssignments>([\s\S]*?)<\/inputAssignments>/g);
        if (inputMatches) {
          update.inputAssignments = inputMatches.map(inputXML => {
            const assignment = {
              field: this.extractXMLValue(inputXML, 'field')
            };
            // Parse the nested value element properly and keep it nested
            const valueObj = this.parseValueElement(inputXML);
            if (valueObj) {
              assignment.value = valueObj;
            }
            return assignment;
          });
        }
        
        updates.push(update);
      });
    }
    
    return updates;
  }

  parseRecordCreates(flowXML) {
    const creates = [];
    const createMatches = flowXML.match(/<recordCreates>([\s\S]*?)<\/recordCreates>/g);

    if (createMatches) {
      createMatches.forEach(createXML => {
        const create = {
          name: this.extractXMLValue(createXML, 'name'),
          label: this.extractXMLValue(createXML, 'label'),
          locationX: parseInt(this.extractXMLValue(createXML, 'locationX') || '250'),
          locationY: parseInt(this.extractXMLValue(createXML, 'locationY') || '250'),
          object: this.extractXMLValue(createXML, 'object')
        };

        // Parse storeOutputAutomatically flag
        const storeOutput = this.extractXMLValue(createXML, 'storeOutputAutomatically');
        if (storeOutput) {
          create.storeOutputAutomatically = storeOutput === 'true';
        }

        // Parse input assignments
        const inputMatches = createXML.match(/<inputAssignments>([\s\S]*?)<\/inputAssignments>/g);
        if (inputMatches) {
          create.inputAssignments = inputMatches.map(inputXML => {
            const assignment = {
              field: this.extractXMLValue(inputXML, 'field')
            };
            // Parse the nested value element properly and keep it nested
            const valueObj = this.parseValueElement(inputXML);
            if (valueObj) {
              assignment.value = valueObj;
            }
            return assignment;
          });
        }

        creates.push(create);
      });
    }

    return creates;
  }

  parseActionCalls(flowXML) {
    const actions = [];
    const actionMatches = flowXML.match(/<actionCalls>([\s\S]*?)<\/actionCalls>/g);
    
    if (actionMatches) {
      actionMatches.forEach(actionXML => {
        actions.push({
          name: this.extractXMLValue(actionXML, 'name'),
          label: this.extractXMLValue(actionXML, 'label'),
          locationX: parseInt(this.extractXMLValue(actionXML, 'locationX') || '250'),
          locationY: parseInt(this.extractXMLValue(actionXML, 'locationY') || '250'),
          actionName: this.extractXMLValue(actionXML, 'actionName'),
          actionType: this.extractXMLValue(actionXML, 'actionType')
        });
      });
    }
    
    return actions;
  }

  parseScheduledPaths(flowXML) {
    const paths = [];
    const pathMatches = flowXML.match(/<scheduledPaths>([\s\S]*?)<\/scheduledPaths>/g);
    
    if (pathMatches) {
      pathMatches.forEach(pathXML => {
        paths.push({
          name: this.extractXMLValue(pathXML, 'name'),
          label: this.extractXMLValue(pathXML, 'label'),
          offsetNumber: parseInt(this.extractXMLValue(pathXML, 'offsetNumber') || '0'),
          offsetUnit: this.extractXMLValue(pathXML, 'offsetUnit') || 'Hours',
          timeSource: this.extractXMLValue(pathXML, 'timeSource')
        });
      });
    }
    
    return paths;
  }

  parseDecisions(flowXML) {
    const decisions = [];
    const decisionMatches = flowXML.match(/<decisions>([\s\S]*?)<\/decisions>/g);
    
    if (decisionMatches) {
      decisionMatches.forEach(decisionXML => {
        const decision = {
          name: this.extractXMLValue(decisionXML, 'name'),
          label: this.extractXMLValue(decisionXML, 'label'),
          locationX: parseInt(this.extractXMLValue(decisionXML, 'locationX') || '250'),
          locationY: parseInt(this.extractXMLValue(decisionXML, 'locationY') || '250'),
          defaultConnectorLabel: this.extractXMLValue(decisionXML, 'defaultConnectorLabel')
        };
        
        // Parse rules
        const ruleMatches = decisionXML.match(/<rules>([\s\S]*?)<\/rules>/g);
        if (ruleMatches && ruleMatches.length > 0) {
          decision.rules = ruleMatches.map(ruleXML => {
            const rule = {
              name: this.extractXMLValue(ruleXML, 'name'),
              conditionLogic: this.extractXMLValue(ruleXML, 'conditionLogic') || 'and',
              label: this.extractXMLValue(ruleXML, 'label')
            };
            
            // Parse conditions
            const conditionMatches = ruleXML.match(/<conditions>([\s\S]*?)<\/conditions>/g);
            if (conditionMatches && conditionMatches.length > 0) {
              rule.conditions = conditionMatches.map(conditionXML => {
                const condition = {
                  leftValueReference: this.extractXMLValue(conditionXML, 'leftValueReference'),
                  operator: this.extractXMLValue(conditionXML, 'operator')
                };
                
                // Parse right value
                const rightValueMatch = conditionXML.match(/<rightValue>([\s\S]*?)<\/rightValue>/);
                if (rightValueMatch) {
                  const rightValueXML = rightValueMatch[1];
                  if (rightValueXML.includes('<booleanValue>')) {
                    condition.rightValue = {
                      booleanValue: this.extractXMLValue(rightValueXML, 'booleanValue') === 'true'
                    };
                  } else if (rightValueXML.includes('<stringValue>')) {
                    condition.rightValue = {
                      stringValue: this.extractXMLValue(rightValueXML, 'stringValue')
                    };
                  } else if (rightValueXML.includes('<numberValue>')) {
                    condition.rightValue = {
                      numberValue: parseFloat(this.extractXMLValue(rightValueXML, 'numberValue'))
                    };
                  }
                }
                
                return condition;
              });
            }
            
            return rule;
          });
        }
        
        decisions.push(decision);
      });
    }
    
    return decisions;
  }

  parseAssignments(flowXML) {
    const assignments = [];
    const assignmentMatches = flowXML.match(/<assignments>([\s\S]*?)<\/assignments>/g);
    
    if (assignmentMatches) {
      assignmentMatches.forEach(assignmentXML => {
        assignments.push({
          name: this.extractXMLValue(assignmentXML, 'name'),
          label: this.extractXMLValue(assignmentXML, 'label'),
          locationX: parseInt(this.extractXMLValue(assignmentXML, 'locationX') || '250'),
          locationY: parseInt(this.extractXMLValue(assignmentXML, 'locationY') || '250'),
          assignToReference: this.extractXMLValue(assignmentXML, 'assignToReference'),
          operator: this.extractXMLValue(assignmentXML, 'operator'),
          value: this.extractXMLValue(assignmentXML, 'value')
        });
      });
    }
    
    return assignments;
  }

  parseVariables(flowXML) {
    const variables = [];
    const variableMatches = flowXML.match(/<variables>([\s\S]*?)<\/variables>/g);
    
    if (variableMatches) {
      variableMatches.forEach(variableXML => {
        variables.push({
          name: this.extractXMLValue(variableXML, 'name'),
          dataType: this.extractXMLValue(variableXML, 'dataType'),
          isCollection: this.extractXMLValue(variableXML, 'isCollection') === 'true',
          isInput: this.extractXMLValue(variableXML, 'isInput') === 'true',
          isOutput: this.extractXMLValue(variableXML, 'isOutput') === 'true',
          value: this.extractXMLValue(variableXML, 'value')
        });
      });
    }
    
    return variables;
  }

  parseConstants(flowXML) {
    const constants = [];
    const constantMatches = flowXML.match(/<constants>([\s\S]*?)<\/constants>/g);
    
    if (constantMatches) {
      constantMatches.forEach(constantXML => {
        constants.push({
          name: this.extractXMLValue(constantXML, 'name'),
          dataType: this.extractXMLValue(constantXML, 'dataType'),
          value: this.extractXMLValue(constantXML, 'value')
        });
      });
    }
    
    return constants;
  }

  parseFormulas(flowXML) {
    const formulas = [];
    const formulaMatches = flowXML.match(/<formulas>([\s\S]*?)<\/formulas>/g);
    
    if (formulaMatches) {
      formulaMatches.forEach(formulaXML => {
        formulas.push({
          name: this.extractXMLValue(formulaXML, 'name'),
          dataType: this.extractXMLValue(formulaXML, 'dataType'),
          expression: this.extractXMLValue(formulaXML, 'expression')
        });
      });
    }
    
    return formulas;
  }

  async activateFlow(connection, flowId, flowName) {
    try {
      // Use Metadata API to activate Flow
      const result = await connection.metadata.update('Flow', {
        fullName: flowName,
        status: 'Active'
      });
      
      if (result.success) {
        this.logger.info(`Flow ${flowName} activated successfully`);
      } else {
        this.logger.warn(`Flow activation warning: ${result.errors?.join(', ')}`);
      }
      
      return result;
    } catch (error) {
      this.logger.error(`Failed to activate Flow ${flowName}:`, error);
      // Non-fatal - Flow is deployed but in Draft status
      return { success: false, errors: [error.message] };
    }
  }

  async getOrgConnection(orgId, userId) {
    // Use org registry to get connection for the specific org
    if (this.orgRegistry) {
      try {
        const orgContext = await this.orgRegistry.getOrgInfo(orgId);
        if (!orgContext) {
          throw new AppError(`Org ${orgId} not found in registry`, 404);
        }
        
        // Check if we have stored connection credentials for this org
        if (orgContext.connectionConfig) {
          const conn = new jsforce.Connection({
            instanceUrl: orgContext.connectionConfig.instanceUrl,
            accessToken: orgContext.connectionConfig.accessToken,
            version: '59.0'
          });
          
          // Test connection
          await conn.identity();
          return conn;
        }
        
        // Try to get connection through Salesforce service
        if (this.salesforceService && this.salesforceService.getIntegrationToken) {
          try {
            const tokenResult = await this.salesforceService.getIntegrationToken(orgId);
            if (tokenResult && tokenResult.connection) {
              this.logger.info('✅ Using SalesforceService integration connection');
              return tokenResult.connection;
            }
          } catch (error) {
            this.logger.warn('Failed to get integration token:', error.message);
          }
        }
      } catch (error) {
        this.logger.warn(`Failed to get org connection from registry: ${error.message}`);
        // Continue to fallback - don't throw here
      }
    }
    
    // Skip orchestrator MCP call for now - proceed to fallback
    
    // Last resort - create direct connection (for same org deployment)
    this.logger.warn(`Using fallback connection for org ${orgId} - this should only happen for same-org deployments`);
    const conn = new jsforce.Connection({
      loginUrl: process.env.SALESFORCE_LOGIN_URL || 'https://login.salesforce.com',
      version: '59.0'
    });
    
    await conn.login(
      process.env.SALESFORCE_USERNAME,
      process.env.SALESFORCE_PASSWORD + (process.env.SALESFORCE_SECURITY_TOKEN || '')
    );
    
    return conn;
  }

  updateDeploymentProgress(deploymentId, progress, message) {
    const deployment = this.activeDeployments.get(deploymentId);
    if (deployment) {
      deployment.progress = progress;
      deployment.messages.push({
        timestamp: new Date().toISOString(),
        message,
        progress
      });
      
      // Emit WebSocket event if available
      if (this.config.websocketService) {
        this.config.websocketService.broadcast('deployment-progress', {
          deploymentId,
          progress,
          message,
          status: deployment.status,
          sourceOrgId: deployment.sourceOrgId,
          targetOrgId: deployment.targetOrgId
        });
      }
    }
  }

  async getDeploymentStatus(deploymentId) {
    const deployment = this.activeDeployments.get(deploymentId);
    if (!deployment) {
      throw new AppError(`Deployment ${deploymentId} not found`, 404);
    }
    
    return {
      ...deployment,
      duration: deployment.endTime 
        ? new Date(deployment.endTime) - new Date(deployment.startTime)
        : Date.now() - new Date(deployment.startTime)
    };
  }

  async cancelDeployment(deploymentId) {
    const deployment = this.activeDeployments.get(deploymentId);
    if (!deployment) {
      throw new AppError(`Deployment ${deploymentId} not found`, 404);
    }
    
    if (deployment.status === 'completed' || deployment.status === 'failed') {
      throw new AppError(`Cannot cancel ${deployment.status} deployment`, 400);
    }
    
    deployment.status = 'cancelled';
    deployment.endTime = new Date().toISOString();
    
    this.logger.info(`Deployment ${deploymentId} cancelled`);
    
    return { success: true, deploymentId };
  }

  async retryDeployment(deploymentId) {
    const originalDeployment = this.activeDeployments.get(deploymentId);
    if (!originalDeployment) {
      throw new AppError(`Deployment ${deploymentId} not found`, 404);
    }
    
    if (originalDeployment.status !== 'failed') {
      throw new AppError(`Can only retry failed deployments`, 400);
    }
    
    // Create new deployment with same parameters
    return await this.deployFlowXML({
      sourceOrgId: originalDeployment.sourceOrgId,
      targetOrgId: originalDeployment.targetOrgId,
      userId: originalDeployment.userId,
      flowXML: originalDeployment.flowXML,
      flowName: originalDeployment.flowName,
      objectName: originalDeployment.objectName,
      workflowRuleIds: originalDeployment.workflowRuleIds
    });
  }

  async listDeploymentTargets(sourceOrgId) {
    // Get available target orgs from registry
    if (!this.orgRegistry) {
      return [{
        orgId: sourceOrgId,
        orgName: 'Same Org (Source)',
        isDefault: true
      }];
    }
    
    try {
      const availableOrgs = await this.orgRegistry.listOrgs();
      return availableOrgs.map(org => ({
        orgId: org.orgId,
        orgName: org.name,
        orgType: org.type, // production, sandbox, developer, scratch
        isDefault: org.orgId === sourceOrgId,
        isConnected: !!org.connectionConfig
      }));
    } catch (error) {
      this.logger.error('Failed to list deployment targets:', error);
      return [{
        orgId: sourceOrgId,
        orgName: 'Same Org (Source)',
        isDefault: true
      }];
    }
  }

  getStats() {
    const stats = {
      totalDeployments: this.activeDeployments.size,
      activeDeployments: 0,
      completedDeployments: 0,
      failedDeployments: 0,
      queuedDeployments: this.deploymentQueue.length
    };
    
    for (const deployment of this.activeDeployments.values()) {
      switch (deployment.status) {
        case 'preparing':
        case 'in_progress':
          stats.activeDeployments++;
          break;
        case 'completed':
          stats.completedDeployments++;
          break;
        case 'failed':
        case 'cancelled':
          stats.failedDeployments++;
          break;
      }
    }
    
    return stats;
  }
}

export default FlowDeploymentService;