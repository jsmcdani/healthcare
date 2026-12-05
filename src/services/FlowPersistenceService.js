// src/services/FlowPersistenceService.js - Service for persisting and managing Flow versions

import { Logger } from '../utils/logger.js';
import { AppError, ValidationError } from '../utils/errors.js';
import { WorkflowFlowSchema, FlowVersionHistorySchema } from '../storage/schemas/workflow-flows-schema.js';

export class FlowPersistenceService {
  constructor(config = {}) {
    this.config = config;
    this.logger = new Logger('FlowPersistenceService');
    this.storage = null; // Will be injected
    this.githubService = null; // Will be injected
    this.initialized = false;
  }

  async initialize() {
    this.logger.info('Initializing FlowPersistenceService');
    
    if (!this.storage) {
      throw new AppError('Storage service not injected', 500);
    }
    
    this.initialized = true;
    return true;
  }

  /**
   * Save a new Flow or create a new version of existing Flow
   */
  async saveFlow(params) {
    const {
      orgId,
      userId,
      workflowRuleId,
      flowApiName,
      flowLabel,
      flowXml,
      sourceWorkflow,
      transformationDetails,
      sessionId,  // Add sessionId to params
      options = {}
    } = params;

    try {
      this.logger.info(`Saving Flow ${flowApiName} for org ${orgId}`);

      // Parse Flow metadata from XML
      const flowMetadata = this.parseFlowMetadata(flowXml);

      // Check if Flow already exists
      const existingFlow = await this.getCurrentVersion(orgId, flowApiName);
      
      let savedFlow;
      if (existingFlow) {
        // Create new version
        savedFlow = await this.createNewVersion(orgId, userId, existingFlow, {
          flowXml,
          flowLabel,
          flowMetadata,
          sourceWorkflow,
          transformation: transformationDetails
        });
      } else {
        // Create first version
        savedFlow = await this.createFirstVersion(orgId, userId, {
          workflowRuleId,
          flowApiName,
          flowLabel,
          flowXml,
          flowMetadata,
          sourceWorkflow,
          transformation: transformationDetails,
          sessionId: sessionId || `wf_session_${new Date().toISOString().replace(/[:.]/g, '-')}`
        });
      }

      // Optionally commit to GitHub
      if (options.commitToGitHub && this.githubService) {
        await this.commitToGitHub(orgId, userId, savedFlow);
      }

      this.logger.info(`Flow ${flowApiName} saved successfully with version ${savedFlow.version}`);

      return {
        success: true,
        flow: savedFlow,
        version: savedFlow.version,
        isNewVersion: !!existingFlow
      };

    } catch (error) {
      this.logger.error('Failed to save Flow:', error);
      throw new AppError(`Failed to save Flow: ${error.message}`, 500);
    }
  }

  /**
   * Create the first version of a Flow
   */
  async createFirstVersion(orgId, userId, flowData) {
    const document = {
      ...flowData,
      version: 1,
      isCurrentVersion: true,
      previousVersionId: null,
      status: 'draft',
      deployment: {
        deploymentStatus: 'pending'
      },
      review: {
        reviewStatus: 'pending'
      },
      github: {
        committed: false
      },
      changeLog: [{
        action: 'created',
        timestamp: new Date().toISOString(),
        userId,
        description: `Initial Flow creation from workflow rule ${flowData.workflowRuleId}`
      }],
      tags: [],
      notes: '',
      createdBy: userId,
      updatedBy: userId,
      isDeleted: false
    };

    // Save to org-specific collection
    const savedDoc = await this.storage.saveOrgDocument(orgId, 'workflow_flows', document);
    
    return savedDoc;
  }

  /**
   * Create a new version of existing Flow
   */
  async createNewVersion(orgId, userId, currentVersion, updates) {
    // Mark current version as not current
    await this.storage.updateOrgDocument(orgId, 'workflow_flows', currentVersion._id, {
      isCurrentVersion: false,
      updatedAt: new Date().toISOString(),
      updatedBy: userId
    });

    // Create new version document
    const newVersion = {
      workflowRuleId: currentVersion.workflowRuleId,
      flowApiName: currentVersion.flowApiName,
      flowLabel: updates.flowLabel || currentVersion.flowLabel,
      version: currentVersion.version + 1,
      isCurrentVersion: true,
      previousVersionId: currentVersion._id,
      flowXml: updates.flowXml,
      flowMetadata: updates.flowMetadata,
      sourceWorkflow: updates.sourceWorkflow || currentVersion.sourceWorkflow,
      transformation: updates.transformation,
      status: 'draft',
      deployment: {
        deploymentStatus: 'pending'
      },
      review: {
        reviewStatus: 'pending'
      },
      github: {
        committed: false
      },
      changeLog: [
        ...currentVersion.changeLog,
        {
          action: 'updated',
          timestamp: new Date().toISOString(),
          userId,
          description: `Updated to version ${currentVersion.version + 1}`,
          changes: this.detectChanges(currentVersion, updates)
        }
      ],
      tags: currentVersion.tags,
      notes: currentVersion.notes,
      createdBy: userId,
      updatedBy: userId,
      isDeleted: false
    };

    // Save new version
    const savedDoc = await this.storage.saveOrgDocument(orgId, 'workflow_flows', newVersion);

    // Create version edge relationship
    if (this.storage.db) {
      try {
        await this.storage.saveOrgDocument(orgId, 'workflow_flow_versions', {
          _from: `workflow_flows/${currentVersion._key}`,
          _to: `workflow_flows/${savedDoc._key}`,
          versionedAt: new Date().toISOString(),
          versionedBy: userId,
          changeType: this.determineChangeType(currentVersion, updates),
          changeSummary: this.generateChangeSummary(currentVersion, updates)
        });
      } catch (error) {
        this.logger.warn('Failed to create version edge:', error);
      }
    }

    return savedDoc;
  }

  /**
   * Get current version of a Flow
   */
  async getCurrentVersion(orgId, flowApiName) {
    const results = await this.storage.findOrgDocuments(orgId, 'workflow_flows', {
      flowApiName,
      isCurrentVersion: true,
      isDeleted: false
    });

    return results.length > 0 ? results[0] : null;
  }

  /**
   * Get all versions of a Flow
   */
  async getAllVersions(orgId, flowApiName) {
    const versions = await this.storage.findOrgDocuments(orgId, 'workflow_flows', {
      flowApiName,
      isDeleted: false
    }, {
      sort: { version: -1 }
    });

    return versions;
  }

  /**
   * Get specific version of a Flow
   */
  async getVersion(orgId, flowApiName, version) {
    const results = await this.storage.findOrgDocuments(orgId, 'workflow_flows', {
      flowApiName,
      version,
      isDeleted: false
    });

    if (results.length === 0) {
      throw new ValidationError(`Flow ${flowApiName} version ${version} not found`);
    }

    return results[0];
  }

  /**
   * Update Flow status
   */
  async updateFlowStatus(orgId, flowId, status, userId, notes = null) {
    const validStatuses = ['draft', 'review', 'approved', 'deployed', 'archived'];
    
    if (!validStatuses.includes(status)) {
      throw new ValidationError(`Invalid status: ${status}`);
    }

    const updates = {
      status,
      updatedAt: new Date().toISOString(),
      updatedBy: userId
    };

    if (notes) {
      updates.notes = notes;
    }

    // Add to change log
    const flow = await this.storage.findOrgDocumentById(orgId, 'workflow_flows', flowId);
    updates.changeLog = [
      ...(flow.changeLog || []),
      {
        action: 'status_changed',
        timestamp: new Date().toISOString(),
        userId,
        description: `Status changed from ${flow.status} to ${status}`,
        changes: { status: { from: flow.status, to: status } }
      }
    ];

    return await this.storage.updateOrgDocument(orgId, 'workflow_flows', flowId, updates);
  }

  /**
   * Update deployment information
   */
  async updateDeploymentInfo(orgId, flowId, deploymentInfo) {
    const updates = {
      deployment: deploymentInfo,
      updatedAt: new Date().toISOString()
    };

    if (deploymentInfo.deploymentStatus === 'deployed') {
      updates.status = 'deployed';
    }

    return await this.storage.updateOrgDocument(orgId, 'workflow_flows', flowId, updates);
  }

  /**
   * Commit Flow to GitHub
   */
  async commitToGitHub(orgId, userId, flow) {
    if (!this.githubService) {
      this.logger.warn('GitHub service not available');
      return null;
    }

    try {
      const branch = `flow-migration/${flow.flowApiName.toLowerCase()}`;
      const filePath = `force-app/main/default/flows/${flow.flowApiName}.flow-meta.xml`;
      
      const commitResult = await this.githubService.commitFile({
        orgId,
        repoName: `salesforce-${orgId}`,
        branch,
        filePath,
        content: flow.flowXml,
        message: `Add Flow ${flow.flowLabel} (v${flow.version})`,
        author: {
          name: userId,
          email: `${userId}@servient.platform`
        }
      });

      // Update Flow document with GitHub info
      await this.storage.updateOrgDocument(orgId, 'workflow_flows', flow._id, {
        github: {
          committed: true,
          commitSha: commitResult.commit.sha,
          branch,
          fileUrl: commitResult.content.html_url,
          committedAt: new Date().toISOString(),
          committedBy: userId
        }
      });

      this.logger.info(`Flow ${flow.flowApiName} committed to GitHub`);
      
      return commitResult;
    } catch (error) {
      this.logger.error('Failed to commit to GitHub:', error);
      throw new AppError(`GitHub commit failed: ${error.message}`, 500);
    }
  }

  /**
   * Search Flows
   */
  async searchFlows(orgId, criteria = {}) {
    const {
      status,
      deploymentStatus,
      object,
      searchTerm,
      onlyCurrentVersions = true,
      limit = 50,
      offset = 0
    } = criteria;

    const filter = {
      isDeleted: false
    };

    if (onlyCurrentVersions) {
      filter.isCurrentVersion = true;
    }

    if (status) {
      filter.status = status;
    }

    if (deploymentStatus) {
      filter['deployment.deploymentStatus'] = deploymentStatus;
    }

    if (object) {
      filter['sourceWorkflow.object'] = object;
    }

    // For text search, would need full-text index on flowLabel
    if (searchTerm) {
      // This would require AQL query for full-text search
      filter.flowLabel = { $regex: searchTerm, $options: 'i' };
    }

    const results = await this.storage.findOrgDocuments(
      orgId,
      'workflow_flows',
      filter,
      {
        limit,
        offset,
        sort: { createdAt: -1 }
      }
    );

    return results;
  }

  /**
   * Get Flow statistics
   */
  async getFlowStatistics(orgId) {
    const allFlows = await this.storage.findOrgDocuments(orgId, 'workflow_flows', {
      isCurrentVersion: true,
      isDeleted: false
    });

    const stats = {
      total: allFlows.length,
      byStatus: {},
      byDeploymentStatus: {},
      byObject: {},
      averageVersion: 0,
      recentlyCreated: 0,
      recentlyDeployed: 0
    };

    let totalVersions = 0;
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    allFlows.forEach(flow => {
      // By status
      stats.byStatus[flow.status] = (stats.byStatus[flow.status] || 0) + 1;
      
      // By deployment status
      const depStatus = flow.deployment?.deploymentStatus || 'not_deployed';
      stats.byDeploymentStatus[depStatus] = (stats.byDeploymentStatus[depStatus] || 0) + 1;
      
      // By object
      const object = flow.sourceWorkflow?.object || 'unknown';
      stats.byObject[object] = (stats.byObject[object] || 0) + 1;
      
      // Version tracking
      totalVersions += flow.version;
      
      // Recently created
      if (new Date(flow.createdAt) > sevenDaysAgo) {
        stats.recentlyCreated++;
      }
      
      // Recently deployed
      if (flow.deployment?.deployedAt && new Date(flow.deployment.deployedAt) > sevenDaysAgo) {
        stats.recentlyDeployed++;
      }
    });

    stats.averageVersion = allFlows.length > 0 ? (totalVersions / allFlows.length).toFixed(1) : 0;

    return stats;
  }

  /**
   * Parse Flow metadata from XML
   */
  parseFlowMetadata(flowXml) {
    // Ensure flowXml is a string
    if (typeof flowXml !== 'string') {
      if (typeof flowXml === 'object') {
        flowXml = JSON.stringify(flowXml);
      } else {
        flowXml = String(flowXml || '');
      }
    }
    
    const metadata = {
      processType: this.extractXmlValue(flowXml, 'processType'),
      triggerType: this.extractXmlValue(flowXml, 'triggerType'),
      objectType: this.extractXmlValue(flowXml, 'object'),
      description: this.extractXmlValue(flowXml, 'description'),
      apiVersion: parseFloat(this.extractXmlValue(flowXml, 'apiVersion') || '59.0'),
      elements: {
        decisions: (flowXml.match(/<decisions>/g) || []).length,
        recordUpdates: (flowXml.match(/<recordUpdates>/g) || []).length,
        actionCalls: (flowXml.match(/<actionCalls>/g) || []).length,
        assignments: (flowXml.match(/<assignments>/g) || []).length,
        scheduledPaths: (flowXml.match(/<scheduledPaths>/g) || []).length
      },
      stats: {}
    };

    // Calculate complexity
    const totalElements = Object.values(metadata.elements).reduce((a, b) => a + b, 0);
    metadata.stats.totalElements = totalElements;
    metadata.stats.complexity = 
      totalElements <= 5 ? 'simple' :
      totalElements <= 15 ? 'moderate' : 'complex';

    return metadata;
  }

  extractXmlValue(xml, tagName) {
    const regex = new RegExp(`<${tagName}>([^<]+)<\/${tagName}>`, 'i');
    const match = xml.match(regex);
    return match ? match[1] : null;
  }

  /**
   * Detect changes between versions
   */
  detectChanges(oldVersion, newVersion) {
    const changes = {};

    if (oldVersion.flowLabel !== newVersion.flowLabel) {
      changes.flowLabel = { from: oldVersion.flowLabel, to: newVersion.flowLabel };
    }

    if (oldVersion.flowXml !== newVersion.flowXml) {
      changes.flowXml = {
        linesChanged: this.calculateXmlDiff(oldVersion.flowXml, newVersion.flowXml)
      };
    }

    // Compare element counts
    const oldElements = oldVersion.flowMetadata?.elements || {};
    const newElements = newVersion.flowMetadata?.elements || {};
    
    Object.keys(newElements).forEach(key => {
      if (oldElements[key] !== newElements[key]) {
        changes[`elements.${key}`] = { from: oldElements[key], to: newElements[key] };
      }
    });

    return changes;
  }

  calculateXmlDiff(oldXml, newXml) {
    const oldLines = oldXml.split('\n').length;
    const newLines = newXml.split('\n').length;
    return {
      added: Math.max(0, newLines - oldLines),
      removed: Math.max(0, oldLines - newLines),
      total: Math.abs(newLines - oldLines)
    };
  }

  /**
   * Determine change type
   */
  determineChangeType(oldVersion, newVersion) {
    const oldElements = oldVersion.flowMetadata?.stats?.totalElements || 0;
    const newElements = newVersion.flowMetadata?.stats?.totalElements || 0;
    
    const changePercent = Math.abs(newElements - oldElements) / Math.max(oldElements, 1) * 100;
    
    if (changePercent > 50) return 'major';
    if (changePercent > 10) return 'minor';
    return 'patch';
  }

  /**
   * Generate change summary
   */
  generateChangeSummary(oldVersion, newVersion) {
    const changes = [];
    
    const oldElements = oldVersion.flowMetadata?.elements || {};
    const newElements = newVersion.flowMetadata?.elements || {};
    
    Object.keys(newElements).forEach(key => {
      const diff = (newElements[key] || 0) - (oldElements[key] || 0);
      if (diff > 0) changes.push(`Added ${diff} ${key}`);
      if (diff < 0) changes.push(`Removed ${Math.abs(diff)} ${key}`);
    });
    
    return changes.length > 0 ? changes.join(', ') : 'Minor updates';
  }

  /**
   * Rollback to previous version
   */
  async rollbackToVersion(orgId, flowApiName, targetVersion, userId) {
    const targetFlow = await this.getVersion(orgId, flowApiName, targetVersion);
    const currentFlow = await this.getCurrentVersion(orgId, flowApiName);

    if (!targetFlow) {
      throw new ValidationError(`Version ${targetVersion} not found`);
    }

    // Create new version with content from target version
    const rollbackVersion = await this.createNewVersion(orgId, userId, currentFlow, {
      flowXml: targetFlow.flowXml,
      flowLabel: targetFlow.flowLabel,
      flowMetadata: targetFlow.flowMetadata,
      sourceWorkflow: targetFlow.sourceWorkflow,
      transformation: {
        ...targetFlow.transformation,
        transformMethod: 'rollback',
        transformedAt: new Date().toISOString(),
        transformedBy: userId
      }
    });

    // Update change log
    rollbackVersion.changeLog.push({
      action: 'rolled_back',
      timestamp: new Date().toISOString(),
      userId,
      description: `Rolled back from v${currentFlow.version} to v${targetVersion}`,
      changes: { rolledBackFrom: currentFlow.version, rolledBackTo: targetVersion }
    });

    await this.storage.updateOrgDocument(orgId, 'workflow_flows', rollbackVersion._id, {
      changeLog: rollbackVersion.changeLog
    });

    return rollbackVersion;
  }

  /**
   * Delete Flow (soft delete)
   */
  async deleteFlow(orgId, flowId, userId) {
    const updates = {
      isDeleted: true,
      deletedAt: new Date().toISOString(),
      deletedBy: userId,
      isCurrentVersion: false  // Remove from current versions
    };

    return await this.storage.updateOrgDocument(orgId, 'workflow_flows', flowId, updates);
  }

  /**
   * Get deployment-ready Flows
   */
  async getDeploymentReadyFlows(orgId) {
    return await this.storage.findOrgDocuments(orgId, 'workflow_flows', {
      isCurrentVersion: true,
      isDeleted: false,
      status: 'approved',
      'deployment.deploymentStatus': { $ne: 'deployed' }
    });
  }
}

export default FlowPersistenceService;