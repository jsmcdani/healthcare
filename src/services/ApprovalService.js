// src/services/ApprovalService.js - Approval Workflow Service for Servient Platform
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import { ValidationError } from '../utils/errors.js';

export class ApprovalService {
  constructor(config = {}) {
    this.logger = new Logger('ApprovalService');
    this.config = config;
    this.approvalTypes = new Set([
      'workflow_deployment', 'data_access', 'system_configuration',
      'user_permissions', 'integration_setup', 'code_deployment',
      'salesforce_changes', 'ai_model_usage', 'bulk_operations'
    ]);
    this.approvalStatuses = new Set([
      'pending', 'approved', 'rejected', 'cancelled', 'expired'
    ]);
    this.priorityLevels = new Set(['low', 'normal', 'high', 'urgent']);
  }

  /**
   * Create a new approval request
   */
  async createApprovalRequest(approvalData) {
    try {
      this.logger.info('Creating approval request', { 
        type: approvalData.type,
        requestedBy: approvalData.requestedBy 
      });

      // Validate approval request
      this.validateApprovalRequest(approvalData);

      // Generate approval ID
      const approvalId = this.generateApprovalId();

      // Determine approval chain
      const approvalChain = await this.determineApprovalChain(approvalData);

      // Create approval record
      const approvalRequest = {
        id: approvalId,
        type: approvalData.type,
        title: approvalData.title,
        description: approvalData.description,
        requestedBy: approvalData.requestedBy,
        orgId: approvalData.orgId,
        priority: approvalData.priority || 'normal',
        status: 'pending',
        approvalChain,
        currentStep: 0,
        data: approvalData.data || {},
        metadata: {
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          estimatedProcessingTime: this.estimateProcessingTime(approvalData),
          expiresAt: this.calculateExpiryDate(approvalData.priority)
        },
        history: [{
          action: 'created',
          timestamp: new Date().toISOString(),
          userId: approvalData.requestedBy,
          comment: 'Approval request created'
        }]
      };

      // Store approval request (would integrate with your storage service)
      await this.storeApprovalRequest(approvalRequest);

      // Notify first approver
      await this.notifyNextApprover(approvalRequest);

      this.logger.info('Approval request created successfully', { approvalId });

      return {
        success: true,
        approvalId,
        approvalRequest: {
          id: approvalId,
          status: 'pending',
          currentApprover: approvalChain[0]?.userId,
          estimatedProcessingTime: approvalRequest.metadata.estimatedProcessingTime,
          expiresAt: approvalRequest.metadata.expiresAt
        }
      };

    } catch (error) {
      this.logger.error('Failed to create approval request:', error);
      throw new AppError(
        `Failed to create approval request: ${error.message}`,
        500,
        'APPROVAL_CREATION_FAILED',
        { originalError: error.message }
      );
    }
  }

  /**
   * Process approval decision
   */
  async processApprovalDecision(approvalId, decision) {
    try {
      this.logger.info('Processing approval decision', { 
        approvalId, 
        action: decision.action,
        userId: decision.userId 
      });

      // Validate decision
      this.validateApprovalDecision(decision);

      // Get current approval request
      const approvalRequest = await this.getApprovalRequest(approvalId);
      
      if (!approvalRequest) {
        throw new AppError('Approval request not found', 404, 'APPROVAL_NOT_FOUND');
      }

      // Validate user can approve this step
      await this.validateApproverAuthorization(approvalRequest, decision.userId);

      // Process the decision
      const updatedRequest = await this.applyDecision(approvalRequest, decision);

      // Store updated request
      await this.storeApprovalRequest(updatedRequest);

      // Handle post-decision actions
      await this.handlePostDecisionActions(updatedRequest, decision);

      this.logger.info('Approval decision processed successfully', { 
        approvalId, 
        newStatus: updatedRequest.status 
      });

      return {
        success: true,
        approvalId,
        status: updatedRequest.status,
        currentStep: updatedRequest.currentStep,
        nextApprover: updatedRequest.status === 'pending' ? 
          updatedRequest.approvalChain[updatedRequest.currentStep]?.userId : null
      };

    } catch (error) {
      this.logger.error('Failed to process approval decision:', error);
      throw new AppError(
        `Failed to process approval decision: ${error.message}`,
        500,
        'APPROVAL_PROCESSING_FAILED',
        { originalError: error.message }
      );
    }
  }

  /**
   * Get approval request status
   */
  async getApprovalStatus(approvalId) {
    try {
      const approvalRequest = await this.getApprovalRequest(approvalId);
      
      if (!approvalRequest) {
        throw new AppError('Approval request not found', 404, 'APPROVAL_NOT_FOUND');
      }

      return {
        id: approvalId,
        status: approvalRequest.status,
        type: approvalRequest.type,
        title: approvalRequest.title,
        requestedBy: approvalRequest.requestedBy,
        priority: approvalRequest.priority,
        currentStep: approvalRequest.currentStep,
        totalSteps: approvalRequest.approvalChain.length,
        currentApprover: approvalRequest.status === 'pending' ? 
          approvalRequest.approvalChain[approvalRequest.currentStep]?.userId : null,
        createdAt: approvalRequest.metadata.createdAt,
        updatedAt: approvalRequest.metadata.updatedAt,
        expiresAt: approvalRequest.metadata.expiresAt,
        history: approvalRequest.history,
        progressPercentage: this.calculateProgressPercentage(approvalRequest)
      };

    } catch (error) {
      this.logger.error('Failed to get approval status:', error);
      throw error;
    }
  }

  /**
   * Get pending approvals for a user
   */
  async getPendingApprovals(userId, orgId) {
    try {
      // This would query your storage for pending approvals
      // Placeholder implementation
      const pendingApprovals = await this.queryPendingApprovals(userId, orgId);

      return {
        success: true,
        pendingApprovals: pendingApprovals.map(approval => ({
          id: approval.id,
          type: approval.type,
          title: approval.title,
          requestedBy: approval.requestedBy,
          priority: approval.priority,
          createdAt: approval.metadata.createdAt,
          expiresAt: approval.metadata.expiresAt,
          isUrgent: approval.priority === 'urgent' || this.isNearExpiry(approval.metadata.expiresAt)
        }))
      };

    } catch (error) {
      this.logger.error('Failed to get pending approvals:', error);
      throw new AppError(
        `Failed to get pending approvals: ${error.message}`,
        500,
        'APPROVAL_QUERY_FAILED'
      );
    }
  }

  /**
   * Validate approval request
   */
  validateApprovalRequest(approvalData) {
    if (!approvalData.type || !this.approvalTypes.has(approvalData.type)) {
      throw new ValidationError(
        `Invalid approval type: ${approvalData.type}`,
        'INVALID_APPROVAL_TYPE'
      );
    }

    if (!approvalData.title || approvalData.title.length < 5) {
      throw new ValidationError(
        'Approval title must be at least 5 characters',
        'INVALID_TITLE'
      );
    }

    if (!approvalData.requestedBy) {
      throw new ValidationError(
        'Requested by user ID is required',
        'MISSING_REQUESTER'
      );
    }

    if (!approvalData.orgId) {
      throw new ValidationError(
        'Organization ID is required',
        'MISSING_ORG_ID'
      );
    }

    if (approvalData.priority && !this.priorityLevels.has(approvalData.priority)) {
      throw new ValidationError(
        `Invalid priority level: ${approvalData.priority}`,
        'INVALID_PRIORITY'
      );
    }
  }

  /**
   * Validate approval decision
   */
  validateApprovalDecision(decision) {
    if (!decision.action || !['approve', 'reject', 'request_changes'].includes(decision.action)) {
      throw new ValidationError(
        'Decision action must be approve, reject, or request_changes',
        'INVALID_DECISION_ACTION'
      );
    }

    if (!decision.userId) {
      throw new ValidationError(
        'User ID is required for approval decision',
        'MISSING_USER_ID'
      );
    }

    if (decision.action === 'reject' && !decision.comment) {
      throw new ValidationError(
        'Comment is required when rejecting an approval',
        'MISSING_REJECTION_COMMENT'
      );
    }
  }

  /**
   * Determine approval chain based on request type and data
   */
  async determineApprovalChain(approvalData) {
    const approvalChain = [];

    switch (approvalData.type) {
      case 'workflow_deployment':
        approvalChain.push(
          { userId: 'workflow_admin', role: 'Workflow Administrator', required: true },
          { userId: 'system_admin', role: 'System Administrator', required: true }
        );
        break;

      case 'data_access':
        approvalChain.push(
          { userId: 'data_owner', role: 'Data Owner', required: true }
        );
        if (approvalData.priority === 'high' || approvalData.priority === 'urgent') {
          approvalChain.push(
            { userId: 'security_admin', role: 'Security Administrator', required: true }
          );
        }
        break;

      case 'system_configuration':
        approvalChain.push(
          { userId: 'system_admin', role: 'System Administrator', required: true }
        );
        break;

      case 'user_permissions':
        approvalChain.push(
          { userId: 'security_admin', role: 'Security Administrator', required: true }
        );
        break;

      case 'salesforce_changes':
        approvalChain.push(
          { userId: 'salesforce_admin', role: 'Salesforce Administrator', required: true }
        );
        if (approvalData.data?.impactLevel === 'high') {
          approvalChain.push(
            { userId: 'business_owner', role: 'Business Owner', required: true }
          );
        }
        break;

      case 'ai_model_usage':
        approvalChain.push(
          { userId: 'ai_governance', role: 'AI Governance Lead', required: true }
        );
        break;

      default:
        approvalChain.push(
          { userId: 'default_admin', role: 'Administrator', required: true }
        );
    }

    return approvalChain;
  }

  /**
   * Apply approval decision to request
   */
  async applyDecision(approvalRequest, decision) {
    const updatedRequest = { ...approvalRequest };
    
    // Add to history
    updatedRequest.history.push({
      action: decision.action,
      timestamp: new Date().toISOString(),
      userId: decision.userId,
      comment: decision.comment || '',
      step: updatedRequest.currentStep
    });

    updatedRequest.metadata.updatedAt = new Date().toISOString();

    switch (decision.action) {
      case 'approve':
        // Move to next step or complete
        if (updatedRequest.currentStep + 1 >= updatedRequest.approvalChain.length) {
          updatedRequest.status = 'approved';
          updatedRequest.metadata.approvedAt = new Date().toISOString();
        } else {
          updatedRequest.currentStep += 1;
        }
        break;

      case 'reject':
        updatedRequest.status = 'rejected';
        updatedRequest.metadata.rejectedAt = new Date().toISOString();
        updatedRequest.metadata.rejectedBy = decision.userId;
        break;

      case 'request_changes':
        updatedRequest.status = 'pending';
        updatedRequest.currentStep = 0; // Reset to beginning
        updatedRequest.metadata.changesRequestedAt = new Date().toISOString();
        break;
    }

    return updatedRequest;
  }

  /**
   * Handle post-decision actions
   */
  async handlePostDecisionActions(approvalRequest, decision) {
    switch (approvalRequest.status) {
      case 'approved':
        await this.handleApprovalCompletion(approvalRequest);
        break;

      case 'rejected':
        await this.handleApprovalRejection(approvalRequest, decision);
        break;

      case 'pending':
        if (decision.action === 'approve') {
          await this.notifyNextApprover(approvalRequest);
        } else if (decision.action === 'request_changes') {
          await this.notifyRequesterOfChanges(approvalRequest, decision);
        }
        break;
    }
  }

  /**
   * Handle approval completion
   */
  async handleApprovalCompletion(approvalRequest) {
    this.logger.info('Approval completed', { approvalId: approvalRequest.id });
    
    // Notify requester of approval
    await this.notifyRequester(approvalRequest, 'approved');
    
    // Execute approved action if needed
    if (approvalRequest.data?.executeOnApproval) {
      await this.executeApprovedAction(approvalRequest);
    }
  }

  /**
   * Handle approval rejection
   */
  async handleApprovalRejection(approvalRequest, decision) {
    this.logger.info('Approval rejected', { 
      approvalId: approvalRequest.id,
      rejectedBy: decision.userId 
    });
    
    // Notify requester of rejection
    await this.notifyRequester(approvalRequest, 'rejected', decision.comment);
  }

  /**
   * Notify next approver
   */
  async notifyNextApprover(approvalRequest) {
    if (approvalRequest.status !== 'pending') return;

    const currentApprover = approvalRequest.approvalChain[approvalRequest.currentStep];
    if (!currentApprover) return;

    this.logger.info('Notifying approver', { 
      approvalId: approvalRequest.id,
      approver: currentApprover.userId 
    });

    // Integration point for notification service
    // await this.notificationService.sendApprovalRequest(currentApprover.userId, approvalRequest);
  }

  /**
   * Notify requester
   */
  async notifyRequester(approvalRequest, status, comment = '') {
    this.logger.info('Notifying requester', { 
      approvalId: approvalRequest.id,
      requester: approvalRequest.requestedBy,
      status 
    });

    // Integration point for notification service
    // await this.notificationService.sendApprovalUpdate(approvalRequest.requestedBy, approvalRequest, status, comment);
  }

  /**
   * Notify requester of requested changes
   */
  async notifyRequesterOfChanges(approvalRequest, decision) {
    this.logger.info('Notifying requester of requested changes', { 
      approvalId: approvalRequest.id,
      requester: approvalRequest.requestedBy 
    });

    // Integration point for notification service
    // await this.notificationService.sendChangesRequested(approvalRequest.requestedBy, approvalRequest, decision.comment);
  }

  /**
   * Execute approved action
   */
  async executeApprovedAction(approvalRequest) {
    try {
      this.logger.info('Executing approved action', { 
        approvalId: approvalRequest.id,
        actionType: approvalRequest.data.actionType 
      });

      // Integration point for action execution
      // This would integrate with your workflow orchestrator or other services
      // await this.actionExecutor.execute(approvalRequest.data.actionType, approvalRequest.data.actionData);

    } catch (error) {
      this.logger.error('Failed to execute approved action:', error);
      // Don't throw - approval is still valid even if execution fails
    }
  }

  /**
   * Calculate progress percentage
   */
  calculateProgressPercentage(approvalRequest) {
    if (approvalRequest.status === 'approved') return 100;
    if (approvalRequest.status === 'rejected' || approvalRequest.status === 'cancelled') return 0;
    
    return Math.round((approvalRequest.currentStep / approvalRequest.approvalChain.length) * 100);
  }

  /**
   * Check if approval is near expiry
   */
  isNearExpiry(expiresAt, hoursThreshold = 24) {
    const now = new Date();
    const expiry = new Date(expiresAt);
    const hoursUntilExpiry = (expiry - now) / (1000 * 60 * 60);
    return hoursUntilExpiry <= hoursThreshold && hoursUntilExpiry > 0;
  }

  /**
   * Generate unique approval ID
   */
  generateApprovalId() {
    return `APR-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
  }

  /**
   * Estimate processing time based on approval type and priority
   */
  estimateProcessingTime(approvalData) {
    const baseTime = {
      workflow_deployment: 48,
      data_access: 24,
      system_configuration: 72,
      user_permissions: 12,
      salesforce_changes: 48,
      ai_model_usage: 24
    };

    let hours = baseTime[approvalData.type] || 24;

    // Adjust for priority
    switch (approvalData.priority) {
      case 'urgent': hours *= 0.25; break;
      case 'high': hours *= 0.5; break;
      case 'low': hours *= 2; break;
    }

    return `${hours} hours`;
  }

  /**
   * Calculate expiry date
   */
  calculateExpiryDate(priority) {
    const hours = {
      urgent: 8,
      high: 24,
      normal: 72,
      low: 168
    };

    const expiryHours = hours[priority] || hours.normal;
    const expiryDate = new Date();
    expiryDate.setHours(expiryDate.getHours() + expiryHours);
    
    return expiryDate.toISOString();
  }

  /**
   * Storage integration methods (placeholders)
   */
  async storeApprovalRequest(approvalRequest) {
    // Integration with your storage service
    this.logger.debug('Storing approval request', { id: approvalRequest.id });
  }

  async getApprovalRequest(approvalId) {
    // Integration with your storage service
    this.logger.debug('Retrieving approval request', { approvalId });
    return null; // Placeholder
  }

  async queryPendingApprovals(userId, orgId) {
    // Integration with your storage service
    this.logger.debug('Querying pending approvals', { userId, orgId });
    return []; // Placeholder
  }

  async validateApproverAuthorization(approvalRequest, userId) {
    const currentApprover = approvalRequest.approvalChain[approvalRequest.currentStep];
    if (!currentApprover || currentApprover.userId !== userId) {
      throw new AppError(
        'User not authorized to approve at this step',
        403,
        'UNAUTHORIZED_APPROVER'
      );
    }
  }
}
