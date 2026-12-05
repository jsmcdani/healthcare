// agents/deploymentAgent.js
import { DomainAgentBase } from './domainAgentBase.js';
import { ValidationError, AppError } from '../utils/errors.js';
import crypto from 'crypto';

export class DeploymentAgent extends DomainAgentBase {
  constructor(config = {}) {
    super('deployment', config);
    this.sfConnector = null;
    this.cache = null;
    this.store = null;
    this.activeDeployments = new Map();
  }
  
  async setupDependencies() {
    this.sfConnector = this.getDependency('salesforceConnector');
    this.cache = this.getDependency('cache');
    this.store = this.getDependency('store');
    
    if (!this.sfConnector) {
      throw new AppError('Salesforce connector dependency required', 500, 'MISSING_DEPENDENCY');
    }
  }
  
  async registerCapabilities() {
    this.addCapability('validate_deployment');
    this.addCapability('deploy_metadata');
    this.addCapability('quick_deploy');
    this.addCapability('get_deployment_status');
    this.addCapability('cancel_deployment');
    this.addCapability('deployment_history');
    this.addCapability('pre_deployment_analysis');
  }
  
  async performHealthCheck() {
    await super.performHealthCheck();
    
    if (this.sfConnector) {
      await this.sfConnector.ensureAuthenticated();
    }
  }
  
  async executeRequest(request, context) {
    this.validateOrgContext(context);
    
    switch (request.type) {
      case 'validate_deployment':
        return await this.validateDeployment(request.data, context);
        
      case 'deploy_metadata':
        return await this.deployMetadata(request.data, context);
        
      case 'quick_deploy':
        return await this.quickDeploy(request.data, context);
        
      case 'get_deployment_status':
        return await this.getDeploymentStatus(request.data, context);
        
      case 'cancel_deployment':
        return await this.cancelDeployment(request.data, context);
        
      case 'deployment_history':
        return await this.getDeploymentHistory(request.data, context);
        
      case 'pre_deployment_analysis':
        return await this.preDeploymentAnalysis(request.data, context);
        
      default:
        throw new ValidationError(`Unknown request type: ${request.type}`);
    }
  }
  
  async validateDeployment(data, context) {
    const { packageXml, checkOnly, testLevel, tests } = data;
    const { orgId } = context;
    
    this.validateDeploymentRequest(data);
    
    await this.logActivity('deployment_validation_started', {
      orgId,
      checkOnly: true,
      testLevel
    });
    
    try {
      await this.sfConnector.ensureAuthenticated();
      
      const deployOptions = {
        checkOnly: true,
        rollbackOnError: true,
        singlePackage: true,
        ignoreWarnings: false
      };
      
      if (testLevel) {
        deployOptions.testLevel = testLevel;
        
        if (testLevel === 'RunSpecifiedTests' && tests) {
          deployOptions.runTests = Array.isArray(tests) ? tests : [tests];
        }
      }
      
      const deploymentId = await this.initiateDeployment(
        packageXml,
        deployOptions
      );
      
      const result = await this.monitorDeployment(deploymentId, true);
      
      const deploymentRecord = {
        deploymentId,
        orgId,
        type: 'validation',
        status: result.success ? 'completed' : 'failed',
        startTime: new Date().toISOString(),
        endTime: new Date().toISOString(),
        checkOnly: true,
        testLevel,
        result,
        metadata: {
          packageComponents: this.extractPackageComponents(packageXml),
          testResults: result.details?.runTestResult
        }
      };
      
      if (this.store) {
        await this.store.saveOrgDocument(orgId, 'deployments', deploymentRecord);
      }
      
      await this.logActivity('deployment_validation_completed', {
        orgId,
        deploymentId,
        success: result.success,
        componentCount: result.numberComponentsDeployed || 0,
        testCount: result.numberTestsCompleted || 0
      });
      
      return {
        deploymentId,
        success: result.success,
        status: result.success ? 'validation_passed' : 'validation_failed',
        details: {
          componentsValidated: result.numberComponentsDeployed || 0,
          testsRun: result.numberTestsCompleted || 0,
          codeCoverage: this.calculateCodeCoverage(result.details?.runTestResult),
          errors: result.details?.componentFailures || [],
          warnings: result.details?.componentFailures?.filter(f => f.problemType === 'Warning') || [],
          testFailures: result.details?.runTestResult?.failures || []
        }
      };
      
    } catch (error) {
      await this.logActivity('deployment_validation_failed', {
        orgId,
        error: error.message
      });
      throw error;
    }
  }
  
  async deployMetadata(data, context) {
    const { packageXml, checkOnly, testLevel, tests, options } = data;
    const { orgId } = context;
    
    this.validateDeploymentRequest(data);
    
    const deploymentId = `deploy_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    
    await this.logActivity('deployment_started', {
      orgId,
      deploymentId,
      checkOnly: checkOnly || false,
      testLevel
    });
    
    try {
      await this.sfConnector.ensureAuthenticated();
      
      const deployOptions = {
        checkOnly: checkOnly || false,
        rollbackOnError: options?.rollbackOnError !== false,
        singlePackage: true,
        ignoreWarnings: options?.ignoreWarnings || false,
        allowMissingFiles: options?.allowMissingFiles || false,
        autoUpdatePackage: options?.autoUpdatePackage || false,
        performRetrieve: options?.performRetrieve || false,
        purgeOnDelete: options?.purgeOnDelete || false
      };
      
      if (testLevel) {
        deployOptions.testLevel = testLevel;
        
        if (testLevel === 'RunSpecifiedTests' && tests) {
          deployOptions.runTests = Array.isArray(tests) ? tests : [tests];
        }
      }
      
      const sfDeploymentId = await this.initiateDeployment(
        packageXml,
        deployOptions
      );
      
      const deploymentRecord = {
        deploymentId,
        sfDeploymentId,
        orgId,
        type: checkOnly ? 'validation' : 'deployment',
        status: 'in_progress',
        startTime: new Date().toISOString(),
        checkOnly: checkOnly || false,
        testLevel,
        options: deployOptions,
        metadata: {
          packageComponents: this.extractPackageComponents(packageXml)
        }
      };
      
      this.activeDeployments.set(deploymentId, deploymentRecord);
      
      if (this.cache) {
        await this.cache.setJSON(
          `org:${orgId}:deployment:${deploymentId}`,
          deploymentRecord,
          3600
        );
      }
      
      // Start monitoring in background
      this.monitorDeploymentAsync(deploymentId, sfDeploymentId, orgId);
      
      return {
        deploymentId,
        status: 'in_progress',
        startTime: deploymentRecord.startTime,
        checkOnly: checkOnly || false,
        estimatedDuration: this.estimateDeploymentDuration(packageXml)
      };
      
    } catch (error) {
      await this.logActivity('deployment_failed', {
        orgId,
        deploymentId,
        error: error.message
      });
      throw error;
    }
  }
  
  async quickDeploy(data, context) {
    const { validationId, testLevel } = data;
    const { orgId } = context;
    
    if (!validationId) {
      throw new ValidationError('Validation ID is required for quick deploy');
    }
    
    await this.logActivity('quick_deploy_started', {
      orgId,
      validationId
    });
    
    try {
      await this.sfConnector.ensureAuthenticated();
      
      const deploymentId = `quickdeploy_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      
      const deployOptions = {
        validationId,
        checkOnly: false
      };
      
      if (testLevel) {
        deployOptions.testLevel = testLevel;
      }
      
      const sfDeploymentId = await this.sfConnector.deployRecent(deployOptions);
      
      const deploymentRecord = {
        deploymentId,
        sfDeploymentId,
        orgId,
        type: 'quick_deploy',
        status: 'in_progress',
        startTime: new Date().toISOString(),
        validationId,
        checkOnly: false
      };
      
      this.activeDeployments.set(deploymentId, deploymentRecord);
      
      if (this.cache) {
        await this.cache.setJSON(
          `org:${orgId}:deployment:${deploymentId}`,
          deploymentRecord,
          3600
        );
      }
      
      this.monitorDeploymentAsync(deploymentId, sfDeploymentId, orgId);
      
      return {
        deploymentId,
        status: 'in_progress',
        startTime: deploymentRecord.startTime,
        type: 'quick_deploy'
      };
      
    } catch (error) {
      await this.logActivity('quick_deploy_failed', {
        orgId,
        validationId,
        error: error.message
      });
      throw error;
    }
  }
  
  async getDeploymentStatus(data, context) {
    const { deploymentId } = data;
    const { orgId } = context;
    
    if (!deploymentId) {
      throw new ValidationError('Deployment ID is required');
    }
    
    let deployment = this.activeDeployments.get(deploymentId);
    
    if (!deployment && this.cache) {
      deployment = await this.cache.getJSON(
        `org:${orgId}:deployment:${deploymentId}`
      );
    }
    
    if (!deployment && this.store) {
      const stored = await this.store.find(
        `org_${orgId}_deployments`,
        { deploymentId },
        { limit: 1 }
      );
      
      if (stored && stored.length > 0) {
        deployment = stored[0];
      }
    }
    
    if (!deployment) {
      throw new AppError('Deployment not found', 404, 'DEPLOYMENT_NOT_FOUND', {
        deploymentId
      });
    }
    
    if (deployment.status === 'in_progress' && deployment.sfDeploymentId) {
      try {
        await this.sfConnector.ensureAuthenticated();
        const currentStatus = await this.checkDeploymentStatus(deployment.sfDeploymentId);
        
        if (currentStatus.done) {
          deployment.status = currentStatus.success ? 'completed' : 'failed';
          deployment.endTime = new Date().toISOString();
          deployment.result = currentStatus;
          
          this.activeDeployments.set(deploymentId, deployment);
          
          if (this.cache) {
            await this.cache.setJSON(
              `org:${orgId}:deployment:${deploymentId}`,
              deployment,
              86400
            );
          }
        }
      } catch (error) {
        this.logger.warn('Failed to check deployment status:', error);
      }
    }
    
    return {
      deploymentId,
      status: deployment.status,
      type: deployment.type,
      startTime: deployment.startTime,
      endTime: deployment.endTime,
      checkOnly: deployment.checkOnly,
      result: deployment.result ? {
        success: deployment.result.success,
        componentsDeployed: deployment.result.numberComponentsDeployed || 0,
        testsCompleted: deployment.result.numberTestsCompleted || 0,
        codeCoverage: this.calculateCodeCoverage(deployment.result.details?.runTestResult),
        errors: deployment.result.details?.componentFailures || [],
        testFailures: deployment.result.details?.runTestResult?.failures || []
      } : null
    };
  }
  
  async cancelDeployment(data, context) {
    const { deploymentId } = data;
    const { orgId } = context;
    
    if (!deploymentId) {
      throw new ValidationError('Deployment ID is required');
    }
    
    const deployment = this.activeDeployments.get(deploymentId);
    
    if (!deployment) {
      throw new AppError('Deployment not found or not active', 404, 'DEPLOYMENT_NOT_FOUND', {
        deploymentId
      });
    }
    
    if (deployment.status !== 'in_progress') {
      throw new AppError('Deployment is not in progress', 400, 'DEPLOYMENT_NOT_IN_PROGRESS', {
        deploymentId,
        status: deployment.status
      });
    }
    
    try {
      await this.sfConnector.ensureAuthenticated();
      
      const cancelResult = await this.sfConnector.cancelDeploy(deployment.sfDeploymentId);
      
      deployment.status = 'cancelled';
      deployment.endTime = new Date().toISOString();
      deployment.cancelResult = cancelResult;
      
      this.activeDeployments.set(deploymentId, deployment);
      
      if (this.cache) {
        await this.cache.setJSON(
          `org:${orgId}:deployment:${deploymentId}`,
          deployment,
          86400
        );
      }
      
      await this.logActivity('deployment_cancelled', {
        orgId,
        deploymentId
      });
      
      return {
        deploymentId,
        status: 'cancelled',
        success: true
      };
      
    } catch (error) {
      this.logger.error('Failed to cancel deployment:', error);
      throw new AppError('Failed to cancel deployment', 500, 'CANCEL_ERROR', {
        deploymentId,
        error: error.message
      });
    }
  }
  
  async getDeploymentHistory(data, context) {
    const { limit, offset, startDate, endDate, status } = data;
    const { orgId } = context;
    
    const query = {
      orgId
    };
    
    if (startDate) {
      query.startTime = { $gte: startDate };
    }
    
    if (endDate) {
      query.endTime = { $lte: endDate };
    }
    
    if (status) {
      query.status = status;
    }
    
    let deployments = [];
    
    if (this.store) {
      deployments = await this.store.find(
        `org_${orgId}_deployments`,
        query,
        {
          limit: limit || 20,
          offset: offset || 0,
          sort: { startTime: -1 }
        }
      );
    }
    
    const total = deployments.length;
    
    return {
      deployments: deployments.map(d => ({
        deploymentId: d.deploymentId,
        type: d.type,
        status: d.status,
        startTime: d.startTime,
        endTime: d.endTime,
        checkOnly: d.checkOnly,
        componentsDeployed: d.result?.numberComponentsDeployed || 0,
        testsCompleted: d.result?.numberTestsCompleted || 0,
        success: d.result?.success
      })),
      total,
      limit: limit || 20,
      offset: offset || 0
    };
  }
  
  async preDeploymentAnalysis(data, context) {
    const { packageXml, targetOrg } = data;
    const { orgId } = context;
    
    await this.logActivity('pre_deployment_analysis_started', {
      orgId,
      targetOrg
    });
    
    try {
      const components = this.extractPackageComponents(packageXml);
      
      const analysis = {
        components: {
          total: components.length,
          byType: this.groupComponentsByType(components)
        },
        risks: await this.identifyDeploymentRisks(components, orgId),
        recommendations: await this.generateDeploymentRecommendations(components, orgId),
        estimatedDuration: this.estimateDeploymentDuration(packageXml),
        requiredTests: await this.identifyRequiredTests(components, orgId)
      };
      
      return analysis;
      
    } catch (error) {
      await this.logActivity('pre_deployment_analysis_failed', {
        orgId,
        error: error.message
      });
      throw error;
    }
  }
  
  validateDeploymentRequest(data) {
    if (!data.packageXml && !data.validationId) {
      throw new ValidationError('Package XML or validation ID is required');
    }
    
    if (data.testLevel) {
      const validTestLevels = [
        'NoTestRun',
        'RunSpecifiedTests',
        'RunLocalTests',
        'RunAllTestsInOrg'
      ];
      
      if (!validTestLevels.includes(data.testLevel)) {
        throw new ValidationError(`Invalid test level. Must be one of: ${validTestLevels.join(', ')}`);
      }
      
      if (data.testLevel === 'RunSpecifiedTests' && (!data.tests || data.tests.length === 0)) {
        throw new ValidationError('Test classes are required when testLevel is RunSpecifiedTests');
      }
    }
  }
  
  async initiateDeployment(packageXml, options) {
    const metadata = {
      zipFile: Buffer.from(packageXml).toString('base64'),
      deployOptions: options
    };
    
    const result = await this.sfConnector.deploy(metadata);
    
    if (!result || !result.id) {
      throw new AppError('Failed to initiate deployment', 500, 'DEPLOYMENT_INIT_ERROR');
    }
    
    return result.id;
  }
  
  async monitorDeployment(deploymentId, waitForCompletion = false) {
    const maxWait = waitForCompletion ? 300000 : 0; // 5 minutes max wait
    const pollInterval = 5000; // 5 seconds
    let elapsed = 0;
    
    while (elapsed < maxWait || !waitForCompletion) {
      const status = await this.checkDeploymentStatus(deploymentId);
      
      if (status.done) {
        return status;
      }
      
      if (!waitForCompletion) {
        return status;
      }
      
      await this.sleep(pollInterval);
      elapsed += pollInterval;
    }
    
    throw new AppError('Deployment monitoring timeout', 408, 'DEPLOYMENT_TIMEOUT', {
      deploymentId
    });
  }
  
  async monitorDeploymentAsync(deploymentId, sfDeploymentId, orgId) {
    try {
      const result = await this.monitorDeployment(sfDeploymentId, true);
      
      const deployment = this.activeDeployments.get(deploymentId);
      if (deployment) {
        deployment.status = result.success ? 'completed' : 'failed';
        deployment.endTime = new Date().toISOString();
        deployment.result = result;
        
        this.activeDeployments.set(deploymentId, deployment);
        
        if (this.cache) {
          await this.cache.setJSON(
            `org:${orgId}:deployment:${deploymentId}`,
            deployment,
            86400
          );
        }
        
        if (this.store) {
          await this.store.saveOrgDocument(orgId, 'deployments', deployment);
        }
        
        await this.logActivity('deployment_completed', {
          orgId,
          deploymentId,
          success: result.success,
          duration: Date.now() - new Date(deployment.startTime).getTime()
        });
      }
    } catch (error) {
      this.logger.error('Deployment monitoring failed:', error, {
        deploymentId,
        sfDeploymentId,
        orgId
      });
    }
  }
  
  async checkDeploymentStatus(deploymentId) {
    return await this.sfConnector.checkDeployStatus(deploymentId);
  }
  
  extractPackageComponents(packageXml) {
    // Parse package.xml and extract component information
    // This is a simplified version - real implementation would use XML parser
    const components = [];
    
    // Mock implementation for demonstration
    if (typeof packageXml === 'string' && packageXml.includes('<types>')) {
      // Would parse actual XML here
      components.push({
        type: 'ApexClass',
        name: 'ExampleClass'
      });
    }
    
    return components;
  }
  
  groupComponentsByType(components) {
    const grouped = {};
    
    for (const component of components) {
      if (!grouped[component.type]) {
        grouped[component.type] = 0;
      }
      grouped[component.type]++;
    }
    
    return grouped;
  }
  
  calculateCodeCoverage(testResult) {
    if (!testResult || !testResult.codeCoverage) {
      return null;
    }
    
    let totalLines = 0;
    let coveredLines = 0;
    
    for (const coverage of testResult.codeCoverage) {
      totalLines += coverage.numLocations || 0;
      coveredLines += coverage.numLocationsNotCovered ? 
        (coverage.numLocations - coverage.numLocationsNotCovered) : 0;
    }
    
    return totalLines > 0 ? {
      percentage: Math.round((coveredLines / totalLines) * 100),
      totalLines,
      coveredLines,
      uncoveredLines: totalLines - coveredLines
    } : null;
  }
  
  estimateDeploymentDuration(packageXml) {
    const components = this.extractPackageComponents(packageXml);
    const baseTime = 30; // 30 seconds base
    const componentTime = components.length * 5; // 5 seconds per component
    
    return Math.max(baseTime + componentTime, 60); // Minimum 1 minute
  }
  
  async identifyDeploymentRisks(components, orgId) {
    // Analyze components for potential deployment risks
    const risks = [];
    
    for (const component of components) {
      if (component.type === 'Workflow' || component.type === 'WorkflowRule') {
        risks.push({
          severity: 'medium',
          type: 'workflow_dependency',
          message: 'Workflow rules may have dependencies that could cause deployment failures',
          component: component.name
        });
      }
      
      if (component.type === 'ApexTrigger') {
        risks.push({
          severity: 'high',
          type: 'trigger_dependency',
          message: 'Triggers may affect existing data and processes',
          component: component.name
        });
      }
    }
    
    return risks;
  }
  
  async generateDeploymentRecommendations(components, orgId) {
    const recommendations = [];
    
    const hasTests = components.some(c => c.type === 'ApexClass' && c.name.endsWith('Test'));
    const hasApex = components.some(c => c.type === 'ApexClass' || c.type === 'ApexTrigger');
    
    if (hasApex && !hasTests) {
      recommendations.push({
        type: 'testing',
        priority: 'high',
        message: 'Consider running all local tests to ensure code coverage requirements are met'
      });
    }
    
    if (components.length > 50) {
      recommendations.push({
        type: 'deployment_size',
        priority: 'medium',
        message: 'Large deployment detected. Consider breaking into smaller batches for better error isolation'
      });
    }
    
    return recommendations;
  }
  
  async identifyRequiredTests(components, orgId) {
    const requiredTests = [];
    
    for (const component of components) {
      if (component.type === 'ApexClass' || component.type === 'ApexTrigger') {
        // In a real implementation, this would query for related test classes
        requiredTests.push(`${component.name}Test`);
      }
    }
    
    return requiredTests;
  }
}