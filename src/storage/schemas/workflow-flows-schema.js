// src/storage/schemas/workflow-flows-schema.js - ArangoDB Schema for Workflow Flows

/**
 * ArangoDB Collection Schema for Workflow Flows
 * 
 * This schema defines the structure for storing converted Salesforce Flows
 * with full versioning support and deployment tracking.
 * 
 * Collection Name Pattern: org_{orgId}_workflow_flows
 * Document Collection with versioning via linked collection
 */

export const WorkflowFlowSchema = {
  // Collection configuration
  collection: {
    name: 'workflow_flows',  // Will be prefixed with org_{orgId}_
    type: 'document',
    indexes: [
      {
        type: 'persistent',
        fields: ['workflowRuleId'],
        unique: false,
        sparse: false
      },
      {
        type: 'persistent',
        fields: ['flowApiName'],
        unique: false,  // Can have multiple versions
        sparse: false
      },
      {
        type: 'persistent',
        fields: ['status'],
        sparse: false
      },
      {
        type: 'persistent',
        fields: ['createdAt'],
        sparse: false
      },
      {
        type: 'persistent',
        fields: ['deploymentStatus'],
        sparse: true
      },
      {
        type: 'persistent',
        fields: ['version'],
        sparse: false
      },
      {
        type: 'persistent',
        fields: ['isCurrentVersion'],
        sparse: false
      },
      {
        type: 'fulltext',
        fields: ['flowLabel']
      }
    ]
  },

  // Document structure
  schema: {
    // Primary identification
    _key: 'string',  // Auto-generated or flowApiName_v{version}
    workflowRuleId: 'string',  // Original workflow rule ID
    flowApiName: 'string',  // Salesforce Flow API name
    flowLabel: 'string',  // Human-readable Flow name
    
    // Version control
    version: {
      type: 'number',
      required: true,
      default: 1
    },
    isCurrentVersion: {
      type: 'boolean',
      required: true,
      default: true
    },
    previousVersionId: {
      type: 'string',
      required: false  // null for version 1
    },
    
    // Flow content
    flowXml: {
      type: 'string',
      required: true
    },
    flowMetadata: {
      processType: 'string',  // AutoLaunchedFlow, RecordTriggeredFlow
      triggerType: 'string',  // RecordBeforeSave, RecordAfterSave
      objectType: 'string',  // Lead, Contact, etc.
      description: 'string',
      apiVersion: 'number',
      
      // Extracted elements for querying
      elements: {
        decisions: 'array',
        recordUpdates: 'array',
        actionCalls: 'array',
        assignments: 'array',
        scheduledPaths: 'array'
      },
      
      // Statistics
      stats: {
        totalElements: 'number',
        complexity: 'string'  // simple, moderate, complex
      }
    },
    
    // Source workflow information
    sourceWorkflow: {
      id: 'string',
      name: 'string',
      object: 'string',
      active: 'boolean',
      criteria: 'object',
      actions: 'array',
      metadata: 'object'  // Full original metadata
    },
    
    // Transformation details
    transformation: {
      transformedAt: 'datetime',
      transformedBy: 'string',  // userId
      transformMethod: 'string',  // 'llm', 'manual', 'template'
      llmModel: 'string',  // If applicable
      tokensUsed: 'number',
      duration: 'number',  // milliseconds
      
      // Transformation options used
      options: {
        includeComments: 'boolean',
        optimizePerformance: 'boolean',
        preserveOriginalLogic: 'boolean'
      }
    },
    
    // Status tracking
    status: {
      type: 'string',
      enum: ['draft', 'review', 'approved', 'deployed', 'archived'],
      required: true,
      default: 'draft'
    },
    
    // Deployment information
    deployment: {
      deploymentStatus: {
        type: 'string',
        enum: ['pending', 'in_progress', 'deployed', 'failed', 'rolled_back']
      },
      deploymentId: 'string',
      deployedAt: 'datetime',
      deployedBy: 'string',
      targetOrgId: 'string',
      salesforceFlowId: 'string',  // Actual SF Flow ID after deployment
      
      // Deployment results
      results: {
        success: 'boolean',
        messages: 'array',
        errors: 'array'
      }
    },
    
    // GitHub integration
    github: {
      committed: 'boolean',
      commitSha: 'string',
      branch: 'string',
      pullRequestUrl: 'string',
      fileUrl: 'string',
      committedAt: 'datetime',
      committedBy: 'string'
    },
    
    // Review and approval
    review: {
      reviewedBy: 'string',
      reviewedAt: 'datetime',
      reviewStatus: {
        type: 'string',
        enum: ['pending', 'approved', 'rejected', 'changes_requested']
      },
      reviewComments: 'string',
      
      // Quality checks
      qualityChecks: {
        hasTests: 'boolean',
        passesValidation: 'boolean',
        hasDocumentation: 'boolean',
        recursionRisk: 'string',  // none, low, medium, high
        performanceScore: 'number'  // 0-100
      }
    },
    
    // Change tracking
    changeLog: {
      type: 'array',
      items: {
        action: 'string',  // created, updated, deployed, rolled_back
        timestamp: 'datetime',
        userId: 'string',
        description: 'string',
        changes: 'object'  // Specific field changes
      }
    },
    
    // Metadata
    tags: 'array',  // For categorization
    notes: 'string',  // Additional notes
    
    // System fields
    orgId: 'string',
    createdAt: 'datetime',
    createdBy: 'string',
    updatedAt: 'datetime',
    updatedBy: 'string',
    
    // Soft delete
    isDeleted: {
      type: 'boolean',
      default: false
    },
    deletedAt: 'datetime',
    deletedBy: 'string'
  },

  // Validation rules
  validation: {
    // Ensure flowApiName follows Salesforce naming conventions
    flowApiName: {
      pattern: /^[a-zA-Z][a-zA-Z0-9_]*$/,
      maxLength: 40
    },
    
    // Ensure version is positive
    version: {
      min: 1
    },
    
    // Ensure only one current version per flowApiName
    uniqueCurrentVersion: {
      scope: ['flowApiName', 'isCurrentVersion'],
      condition: 'isCurrentVersion === true'
    }
  },

  // Computed fields (virtual properties)
  computed: {
    // Full document ID
    documentId() {
      return `${this.flowApiName}_v${this.version}`;
    },
    
    // Is deployable
    isDeployable() {
      return this.status === 'approved' && 
             this.review?.qualityChecks?.passesValidation === true;
    },
    
    // Has been deployed
    hasBeenDeployed() {
      return this.deployment?.deploymentStatus === 'deployed' &&
             this.deployment?.salesforceFlowId != null;
    },
    
    // Days since creation
    age() {
      return Math.floor((Date.now() - new Date(this.createdAt)) / (1000 * 60 * 60 * 24));
    }
  },

  // Methods for the collection
  methods: {
    // Create new version
    async createNewVersion(updates, userId) {
      const newVersion = {
        ...this,
        ...updates,
        version: this.version + 1,
        previousVersionId: this._id,
        isCurrentVersion: true,
        createdAt: new Date().toISOString(),
        createdBy: userId,
        status: 'draft',
        deployment: {},  // Reset deployment info
        review: {},  // Reset review info
        _id: undefined,  // Remove old ID
        _key: undefined,
        _rev: undefined
      };
      
      // Mark current version as not current
      await this.update({ isCurrentVersion: false });
      
      return newVersion;
    },
    
    // Get all versions
    async getAllVersions(collection) {
      return await collection.find({
        flowApiName: this.flowApiName
      }).sort({ version: -1 }).toArray();
    },
    
    // Rollback to this version
    async rollbackToThisVersion(userId) {
      // Create new version with content from this version
      const currentVersion = await collection.findOne({
        flowApiName: this.flowApiName,
        isCurrentVersion: true
      });
      
      return await currentVersion.createNewVersion({
        flowXml: this.flowXml,
        flowMetadata: this.flowMetadata,
        changeLog: [
          ...this.changeLog,
          {
            action: 'rolled_back',
            timestamp: new Date().toISOString(),
            userId,
            description: `Rolled back from v${currentVersion.version} to v${this.version}`
          }
        ]
      }, userId);
    }
  },

  // Aggregation pipelines
  aggregations: {
    // Get deployment statistics by org
    deploymentStats: [
      {
        $match: { isCurrentVersion: true }
      },
      {
        $group: {
          _id: '$deployment.deploymentStatus',
          count: { $sum: 1 }
        }
      }
    ],
    
    // Get flows pending review
    pendingReview: [
      {
        $match: {
          isCurrentVersion: true,
          status: 'review',
          'review.reviewStatus': 'pending'
        }
      },
      {
        $sort: { createdAt: -1 }
      }
    ],
    
    // Get recently deployed flows
    recentDeployments: [
      {
        $match: {
          'deployment.deployedAt': {
            $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)  // Last 7 days
          }
        }
      },
      {
        $sort: { 'deployment.deployedAt': -1 }
      },
      {
        $limit: 10
      }
    ]
  }
};

/**
 * Version History Collection Schema
 * Separate collection for tracking version relationships
 */
export const FlowVersionHistorySchema = {
  collection: {
    name: 'workflow_flow_versions',
    type: 'edge',  // Edge collection for version relationships
    indexes: [
      {
        type: 'persistent',
        fields: ['_from', '_to'],
        unique: true
      }
    ]
  },
  
  schema: {
    _from: 'string',  // Previous version document ID
    _to: 'string',    // Next version document ID
    versionedAt: 'datetime',
    versionedBy: 'string',
    changeType: {
      type: 'string',
      enum: ['minor', 'major', 'patch', 'rollback']
    },
    changeSummary: 'string'
  }
};

export default {
  WorkflowFlowSchema,
  FlowVersionHistorySchema
};