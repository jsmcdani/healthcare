/**
 * Multi-Claude Communication Protocols
 * Enables intelligent communication and coordination between multiple Claude instances
 */

import { EventEmitter } from 'events';
import { Logger } from '../utils/logger.js';
import fs from 'fs/promises';
import path from 'path';

export class MultiClaudeCommunication extends EventEmitter {
  constructor(orchestrator, config = {}) {
    super();
    this.logger = new Logger('MultiClaudeCommunication');
    this.orchestrator = orchestrator;

    this.config = {
      instanceRole: config.instanceRole || 'development',
      communicationChannels: ['filesystem', 'git', 'redis'],
      messageRetention: 24 * 60 * 60 * 1000, // 24 hours
      maxMessageSize: 1024 * 1024, // 1MB
      enableEncryption: false, // For future implementation
      ...config
    };

    // Communication state
    this.connectedInstances = new Map();
    this.messageQueue = [];
    this.messageHistory = new Map();

    // Message types and handlers
    this.messageTypes = {
      DISCOVERY: 'instance_discovery',
      STATUS_UPDATE: 'status_update',
      COLLABORATION_REQUEST: 'collaboration_request',
      CODE_REVIEW: 'code_review',
      ARCHITECTURE_DECISION: 'architecture_decision',
      PERFORMANCE_ALERT: 'performance_alert',
      DEPLOYMENT_NOTIFICATION: 'deployment_notification',
      KNOWLEDGE_SHARE: 'knowledge_share'
    };

    this.messageHandlers = new Map();
    this.setupDefaultMessageHandlers();
  }

  /**
   * Initialize multi-Claude communication system
   */
  async initialize() {
    this.logger.info('Initializing Multi-Claude Communication System', {
      instanceRole: this.config.instanceRole,
      channels: this.config.communicationChannels
    });

    try {
      // Setup communication channels
      await this.setupCommunicationChannels();

      // Start instance discovery
      await this.startInstanceDiscovery();

      // Initialize message processing
      this.startMessageProcessing();

      // Setup heartbeat system
      this.startHeartbeatSystem();

      // Register with shared communication hub
      await this.registerWithCommunicationHub();

      this.logger.info('Multi-Claude Communication System initialized successfully');

      return {
        success: true,
        instanceRole: this.config.instanceRole,
        communicationChannels: this.config.communicationChannels,
        messageTypes: Object.values(this.messageTypes)
      };

    } catch (error) {
      this.logger.error('Failed to initialize Multi-Claude Communication:', error);
      throw error;
    }
  }

  /**
   * Send message to specific Claude instance or broadcast
   */
  async sendMessage(messageType, content, targetInstance = null, priority = 'normal') {
    const message = {
      id: this.generateMessageId(),
      type: messageType,
      content,
      timestamp: new Date().toISOString(),
      fromInstance: this.getInstanceId(),
      fromRole: this.config.instanceRole,
      targetInstance,
      priority,
      ttl: this.calculateMessageTTL(messageType, priority)
    };

    this.logger.debug('Sending message', {
      messageId: message.id,
      type: messageType,
      target: targetInstance || 'broadcast',
      priority
    });

    try {
      // Store message in queue
      this.messageQueue.push(message);

      // Send via all configured channels
      await this.deliverMessage(message);

      // Update message history
      this.messageHistory.set(message.id, {
        ...message,
        status: 'sent',
        deliveredAt: new Date().toISOString()
      });

      this.emit('messageSent', message);

      return {
        success: true,
        messageId: message.id,
        deliveryChannels: this.config.communicationChannels
      };

    } catch (error) {
      this.logger.error('Failed to send message:', error);
      throw error;
    }
  }

  /**
   * Request collaboration from another Claude instance
   */
  async requestCollaboration(targetRole, collaborationType, context) {
    const collaborationRequest = {
      collaborationType, // 'code_review', 'architecture_decision', 'performance_optimization', etc.
      context,
      urgency: context.urgency || 'normal',
      expectedDuration: context.expectedDuration || '30m',
      requiredCapabilities: context.requiredCapabilities || [],
      sharedResources: context.sharedResources || []
    };

    this.logger.info('Requesting collaboration', {
      targetRole,
      type: collaborationType,
      urgency: collaborationRequest.urgency
    });

    const response = await this.sendMessage(
      this.messageTypes.COLLABORATION_REQUEST,
      collaborationRequest,
      targetRole,
      collaborationRequest.urgency === 'high' ? 'high' : 'normal'
    );

    // Wait for response
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Collaboration request timeout'));
      }, 60000); // 1 minute timeout

      this.once(`collaborationResponse:${response.messageId}`, (responseMessage) => {
        clearTimeout(timeout);
        resolve(responseMessage);
      });
    });
  }

  /**
   * Share knowledge or insights with other Claude instances
   */
  async shareKnowledge(knowledgeType, insights, context = {}) {
    const knowledgeShare = {
      knowledgeType, // 'architecture_pattern', 'performance_insight', 'security_finding', etc.
      insights,
      context,
      confidence: context.confidence || 0.8,
      applicability: context.applicability || ['general'],
      tags: context.tags || []
    };

    this.logger.info('Sharing knowledge', {
      type: knowledgeType,
      confidence: knowledgeShare.confidence,
      applicability: knowledgeShare.applicability
    });

    return await this.sendMessage(
      this.messageTypes.KNOWLEDGE_SHARE,
      knowledgeShare,
      null, // broadcast
      'normal'
    );
  }

  /**
   * Coordinate architecture decisions across Claude instances
   */
  async coordinateArchitectureDecision(decision, rationale, impact) {
    const architectureDecision = {
      decision,
      rationale,
      impact,
      proposedBy: this.config.instanceRole,
      timestamp: new Date().toISOString(),
      requiresConsensus: impact.level === 'high' || impact.level === 'critical',
      affectedSystems: impact.affectedSystems || [],
      implementationPlan: impact.implementationPlan || null
    };

    this.logger.info('Coordinating architecture decision', {
      decision: decision.title || decision.summary,
      impact: impact.level,
      requiresConsensus: architectureDecision.requiresConsensus
    });

    const response = await this.sendMessage(
      this.messageTypes.ARCHITECTURE_DECISION,
      architectureDecision,
      null, // broadcast
      impact.level === 'critical' ? 'high' : 'normal'
    );

    if (architectureDecision.requiresConsensus) {
      // Wait for consensus from other instances
      return await this.waitForArchitectureConsensus(response.messageId, architectureDecision);
    }

    return response;
  }

  /**
   * Setup default message handlers
   */
  setupDefaultMessageHandlers() {
    // Instance discovery handler
    this.messageHandlers.set(this.messageTypes.DISCOVERY, async (message) => {
      await this.handleInstanceDiscovery(message);
    });

    // Status update handler
    this.messageHandlers.set(this.messageTypes.STATUS_UPDATE, async (message) => {
      await this.handleStatusUpdate(message);
    });

    // Collaboration request handler
    this.messageHandlers.set(this.messageTypes.COLLABORATION_REQUEST, async (message) => {
      await this.handleCollaborationRequest(message);
    });

    // Code review handler
    this.messageHandlers.set(this.messageTypes.CODE_REVIEW, async (message) => {
      await this.handleCodeReview(message);
    });

    // Architecture decision handler
    this.messageHandlers.set(this.messageTypes.ARCHITECTURE_DECISION, async (message) => {
      await this.handleArchitectureDecision(message);
    });

    // Performance alert handler
    this.messageHandlers.set(this.messageTypes.PERFORMANCE_ALERT, async (message) => {
      await this.handlePerformanceAlert(message);
    });

    // Knowledge share handler
    this.messageHandlers.set(this.messageTypes.KNOWLEDGE_SHARE, async (message) => {
      await this.handleKnowledgeShare(message);
    });
  }

  /**
   * Process incoming messages
   */
  async processIncomingMessage(message) {
    this.logger.debug('Processing incoming message', {
      messageId: message.id,
      type: message.type,
      fromInstance: message.fromInstance,
      fromRole: message.fromRole
    });

    try {
      // Validate message
      if (!this.validateMessage(message)) {
        this.logger.warn('Invalid message received', { messageId: message.id });
        return;
      }

      // Check if message is for this instance
      if (message.targetInstance && message.targetInstance !== this.getInstanceId()) {
        return; // Not for this instance
      }

      // Get handler for message type
      const handler = this.messageHandlers.get(message.type);
      if (!handler) {
        this.logger.warn('No handler for message type', { type: message.type });
        return;
      }

      // Execute handler
      await handler(message);

      // Update message history
      this.messageHistory.set(message.id, {
        ...message,
        status: 'processed',
        processedAt: new Date().toISOString()
      });

      this.emit('messageProcessed', message);

    } catch (error) {
      this.logger.error('Failed to process message:', error, { messageId: message.id });
    }
  }

  /**
   * Handle instance discovery messages
   */
  async handleInstanceDiscovery(message) {
    const instanceInfo = message.content;

    this.connectedInstances.set(instanceInfo.instanceId, {
      ...instanceInfo,
      lastSeen: new Date().toISOString(),
      status: 'active'
    });

    this.logger.info('Discovered Claude instance', {
      instanceId: instanceInfo.instanceId,
      role: instanceInfo.role,
      capabilities: instanceInfo.capabilities
    });

    // Send back discovery response
    await this.sendMessage(
      this.messageTypes.DISCOVERY,
      {
        instanceId: this.getInstanceId(),
        role: this.config.instanceRole,
        capabilities: this.getInstanceCapabilities(),
        status: 'active'
      },
      instanceInfo.instanceId,
      'normal'
    );

    this.emit('instanceDiscovered', instanceInfo);
  }

  /**
   * Handle collaboration requests
   */
  async handleCollaborationRequest(message) {
    const request = message.content;

    this.logger.info('Received collaboration request', {
      from: message.fromRole,
      type: request.collaborationType,
      urgency: request.urgency
    });

    // Evaluate collaboration request
    const evaluation = await this.evaluateCollaborationRequest(request);

    // Send response
    const response = {
      originalMessageId: message.id,
      accepted: evaluation.accepted,
      reason: evaluation.reason,
      availability: evaluation.availability,
      proposedTime: evaluation.proposedTime,
      counterproposal: evaluation.counterproposal
    };

    await this.sendMessage(
      'collaboration_response',
      response,
      message.fromInstance,
      'normal'
    );

    if (evaluation.accepted) {
      this.emit('collaborationAccepted', { request, response });
    }
  }

  /**
   * Setup communication channels
   */
  async setupCommunicationChannels() {
    for (const channel of this.config.communicationChannels) {
      switch (channel) {
        case 'filesystem':
          await this.setupFilesystemChannel();
          break;
        case 'git':
          await this.setupGitChannel();
          break;
        case 'redis':
          await this.setupRedisChannel();
          break;
      }
    }
  }

  /**
   * Setup filesystem-based communication
   */
  async setupFilesystemChannel() {
    const channelDir = './claude-collaboration/messages/';
    await fs.mkdir(channelDir, { recursive: true });

    // Start watching for new messages
    this.startFilesystemWatcher(channelDir);
  }

  /**
   * Start filesystem watcher for messages
   */
  startFilesystemWatcher(directory) {
    // Simple polling implementation (could be enhanced with fs.watch)
    setInterval(async () => {
      try {
        const files = await fs.readdir(directory);
        const messageFiles = files.filter(f => f.startsWith('msg-') && f.endsWith('.json'));

        for (const file of messageFiles) {
          try {
            const filePath = path.join(directory, file);
            const messageContent = await fs.readFile(filePath, 'utf8');
            const message = JSON.parse(messageContent);

            // Check if we've already processed this message
            if (!this.messageHistory.has(message.id)) {
              await this.processIncomingMessage(message);
            }

            // Clean up old messages
            if (this.isMessageExpired(message)) {
              await fs.unlink(filePath);
            }
          } catch (error) {
            this.logger.warn(`Failed to process message file ${file}:`, error.message);
          }
        }
      } catch (error) {
        this.logger.warn('Filesystem watcher error:', error.message);
      }
    }, 5000); // Check every 5 seconds
  }

  /**
   * Deliver message via all channels
   */
  async deliverMessage(message) {
    const deliveryPromises = [];

    for (const channel of this.config.communicationChannels) {
      switch (channel) {
        case 'filesystem':
          deliveryPromises.push(this.deliverViaFilesystem(message));
          break;
        case 'git':
          deliveryPromises.push(this.deliverViaGit(message));
          break;
        case 'redis':
          deliveryPromises.push(this.deliverViaRedis(message));
          break;
      }
    }

    await Promise.allSettled(deliveryPromises);
  }

  /**
   * Deliver message via filesystem
   */
  async deliverViaFilesystem(message) {
    const fileName = `msg-${message.id}.json`;
    const filePath = `./claude-collaboration/messages/${fileName}`;

    await fs.writeFile(filePath, JSON.stringify(message, null, 2));
  }

  // Helper methods
  generateMessageId() {
    return `msg-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
  }

  getInstanceId() {
    return `claude-${this.config.instanceRole}-${process.pid}`;
  }

  getInstanceCapabilities() {
    return {
      codeGeneration: true,
      testing: true,
      documentation: true,
      architecture: this.config.instanceRole === 'development',
      deployment: this.config.instanceRole === 'production',
      security: this.config.instanceRole === 'security'
    };
  }

  calculateMessageTTL(messageType, priority) {
    const baseTTL = this.config.messageRetention;
    const multipliers = {
      low: 0.5,
      normal: 1.0,
      high: 2.0,
      critical: 3.0
    };
    return baseTTL * (multipliers[priority] || 1.0);
  }

  validateMessage(message) {
    return message &&
           message.id &&
           message.type &&
           message.timestamp &&
           message.fromInstance &&
           message.content;
  }

  isMessageExpired(message) {
    const messageAge = Date.now() - new Date(message.timestamp).getTime();
    return messageAge > message.ttl;
  }

  // Placeholder implementations
  async startInstanceDiscovery() {
    // Broadcast discovery message
    await this.sendMessage(
      this.messageTypes.DISCOVERY,
      {
        instanceId: this.getInstanceId(),
        role: this.config.instanceRole,
        capabilities: this.getInstanceCapabilities(),
        status: 'active'
      },
      null, // broadcast
      'normal'
    );
  }

  startMessageProcessing() {
    this.logger.debug('Message processing started');
  }

  startHeartbeatSystem() {
    setInterval(async () => {
      await this.sendMessage(
        this.messageTypes.STATUS_UPDATE,
        {
          status: 'active',
          timestamp: new Date().toISOString(),
          metrics: await this.getInstanceMetrics()
        },
        null, // broadcast
        'low'
      );
    }, 60000); // Every minute
  }

  async registerWithCommunicationHub() {
    this.logger.debug('Registered with communication hub');
  }

  async getInstanceMetrics() {
    return {
      uptime: process.uptime(),
      memoryUsage: process.memoryUsage(),
      activeConnections: this.connectedInstances.size
    };
  }

  async evaluateCollaborationRequest(request) {
    // Simple evaluation logic - can be enhanced with AI
    return {
      accepted: true,
      reason: 'Available for collaboration',
      availability: 'immediate',
      proposedTime: new Date().toISOString()
    };
  }

  // Placeholder handlers
  async handleStatusUpdate(message) { /* Implementation needed */ }
  async handleCodeReview(message) { /* Implementation needed */ }
  async handleArchitectureDecision(message) { /* Implementation needed */ }
  async handlePerformanceAlert(message) { /* Implementation needed */ }
  async handleKnowledgeShare(message) { /* Implementation needed */ }
  async setupGitChannel() { /* Implementation needed */ }
  async setupRedisChannel() { /* Implementation needed */ }
  async deliverViaGit(message) { /* Implementation needed */ }
  async deliverViaRedis(message) { /* Implementation needed */ }
  async waitForArchitectureConsensus(messageId, decision) { /* Implementation needed */ }
}

export default MultiClaudeCommunication;