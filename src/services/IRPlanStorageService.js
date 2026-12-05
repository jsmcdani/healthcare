/**
 * IR Plan Storage Service
 *
 * Handles storage and retrieval of Intermediate Representation plans
 * for workflow transformations in ArangoDB.
 */

import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import {
  IR_PLAN_COLLECTION,
  createIRPlanDocument,
  generateIRPlanKey,
  IR_PLAN_QUERIES
} from '../storage/schemas/ir-plan-schema.js';

export class IRPlanStorageService {
  constructor(arangoStore) {
    this.logger = new Logger('IRPlanStorageService');
    this.arango = arangoStore;
    this.collection = IR_PLAN_COLLECTION;
  }

  /**
   * Save IR Plan to database
   */
  async saveIRPlan(data) {
    this.logger.info('Saving IR Plan', {
      orgId: data.orgId,
      workflowRuleId: data.workflowRuleId,
      method: data.transformationMethod
    });

    try {
      const document = createIRPlanDocument(data);

      // Use multi-org save method
      const result = await this.arango.saveOrgDocument(
        data.orgId,
        this.collection,
        document
      );

      this.logger.info('IR Plan saved successfully', {
        key: result._key,
        orgId: data.orgId
      });

      return result;
    } catch (error) {
      this.logger.error('Failed to save IR Plan', {
        error: error.message,
        orgId: data.orgId,
        workflowRuleId: data.workflowRuleId
      });
      throw new AppError('Failed to save IR Plan', 500, 'IR_PLAN_SAVE_ERROR', { error: error.message });
    }
  }

  /**
   * Get IR Plan by workflow ID (most recent)
   */
  async getIRPlanByWorkflow(orgId, workflowRuleId) {
    this.logger.debug('Fetching IR Plan', { orgId, workflowRuleId });

    try {
      const query = IR_PLAN_QUERIES.getByWorkflow(orgId, workflowRuleId);
      const cursor = await this.arango.db.query(query, { orgId, workflowId: workflowRuleId });
      const results = await cursor.all();

      if (results.length === 0) {
        return null;
      }

      this.logger.debug('IR Plan found', {
        orgId,
        workflowRuleId,
        createdAt: results[0].createdAt
      });

      return results[0];
    } catch (error) {
      this.logger.error('Failed to fetch IR Plan', {
        error: error.message,
        orgId,
        workflowRuleId
      });
      throw new AppError('Failed to fetch IR Plan', 500, 'IR_PLAN_FETCH_ERROR', { error: error.message });
    }
  }

  /**
   * Get all IR Plans for an org
   */
  async getIRPlansByOrg(orgId, options = {}) {
    const { limit = 100, offset = 0 } = options;

    this.logger.debug('Fetching IR Plans for org', { orgId, limit, offset });

    try {
      const query = `
        ${IR_PLAN_QUERIES.getByOrg(orgId)}
        LIMIT @offset, @limit
        RETURN doc
      `;


      const cursor = await this.arango.db.query(query, { orgId, offset, limit });
      const results = await cursor.all();

      this.logger.debug('IR Plans fetched', {
        orgId,
        count: results.length
      });

      return results;
    } catch (error) {
      this.logger.error('Failed to fetch IR Plans for org', {
        error: error.message,
        stack: error.stack,
        errorDetails: JSON.stringify(error),
        orgId
      });
      throw new AppError('Failed to fetch IR Plans', 500, 'IR_PLAN_FETCH_ERROR', { error: error.message });
    }
  }

  /**
   * Get IR Plans by object type
   */
  async getIRPlansByObject(orgId, objectApiName) {
    this.logger.debug('Fetching IR Plans by object', { orgId, objectApiName });

    try {
      const query = IR_PLAN_QUERIES.getByObject(orgId, objectApiName);
      const cursor = await this.arango.db.query(query, { orgId, objectApiName });
      const results = await cursor.all();

      this.logger.debug('IR Plans fetched by object', {
        orgId,
        objectApiName,
        count: results.length
      });

      return results;
    } catch (error) {
      this.logger.error('Failed to fetch IR Plans by object', {
        error: error.message,
        orgId,
        objectApiName
      });
      throw new AppError('Failed to fetch IR Plans by object', 500, 'IR_PLAN_FETCH_ERROR', { error: error.message });
    }
  }

  /**
   * Get transformation statistics by method
   */
  async getTransformationStats(orgId) {
    this.logger.debug('Fetching transformation statistics', { orgId });

    try {
      const query = IR_PLAN_QUERIES.getMethodStats(orgId);
      const cursor = await this.arango.db.query(query, { orgId });
      const results = await cursor.all();

      this.logger.debug('Transformation stats fetched', {
        orgId,
        methods: results.length
      });

      return results;
    } catch (error) {
      this.logger.error('Failed to fetch transformation stats', {
        error: error.message,
        orgId
      });
      throw new AppError('Failed to fetch transformation stats', 500, 'IR_PLAN_STATS_ERROR', { error: error.message });
    }
  }

  /**
   * Get comparison data (workflows tested with both methods)
   */
  async getComparisonData(orgId) {
    this.logger.debug('Fetching comparison data', { orgId });

    try {
      const query = IR_PLAN_QUERIES.getComparisons(orgId);
      const cursor = await this.arango.db.query(query, { orgId });
      const results = await cursor.all();

      this.logger.debug('Comparison data fetched', {
        orgId,
        count: results.length
      });

      return results;
    } catch (error) {
      this.logger.error('Failed to fetch comparison data', {
        error: error.message,
        orgId
      });
      throw new AppError('Failed to fetch comparison data', 500, 'IR_PLAN_COMPARISON_ERROR', { error: error.message });
    }
  }

  /**
   * Update deployment status for an IR Plan
   */
  async updateDeploymentStatus(orgId, workflowRuleId, deploymentStatus) {
    this.logger.info('Updating deployment status', {
      orgId,
      workflowRuleId,
      successful: deploymentStatus.successful
    });

    try {
      // Get the most recent IR plan for this workflow
      const irPlan = await this.getIRPlanByWorkflow(orgId, workflowRuleId);

      if (!irPlan) {
        throw new AppError('IR Plan not found', 404, 'IR_PLAN_NOT_FOUND');
      }

      // Update deployment status
      const query = `
        UPDATE @key WITH {
          deploymentStatus: @deploymentStatus,
          updatedAt: @updatedAt
        } IN ${this.collection}
        RETURN NEW
      `;

      const cursor = await this.arango.db.query(query, {
        key: irPlan._key,
        deploymentStatus: {
          ...irPlan.deploymentStatus,
          ...deploymentStatus,
          attempted: true
        },
        updatedAt: new Date().toISOString()
      });

      const results = await cursor.all();

      this.logger.info('Deployment status updated', {
        orgId,
        workflowRuleId,
        key: irPlan._key
      });

      return results[0];
    } catch (error) {
      this.logger.error('Failed to update deployment status', {
        error: error.message,
        orgId,
        workflowRuleId
      });
      throw new AppError('Failed to update deployment status', 500, 'IR_PLAN_UPDATE_ERROR', { error: error.message });
    }
  }

  /**
   * Update testing status for an IR Plan
   */
  async updateTestingStatus(orgId, workflowRuleId, testingStatus) {
    this.logger.info('Updating testing status', {
      orgId,
      workflowRuleId,
      testsPassed: testingStatus.testsPassed
    });

    try {
      const irPlan = await this.getIRPlanByWorkflow(orgId, workflowRuleId);

      if (!irPlan) {
        throw new AppError('IR Plan not found', 404, 'IR_PLAN_NOT_FOUND');
      }

      const query = `
        UPDATE @key WITH {
          testingStatus: @testingStatus,
          updatedAt: @updatedAt
        } IN ${this.collection}
        RETURN NEW
      `;

      const cursor = await this.arango.db.query(query, {
        key: irPlan._key,
        testingStatus: {
          ...irPlan.testingStatus,
          ...testingStatus,
          tested: true
        },
        updatedAt: new Date().toISOString()
      });

      const results = await cursor.all();

      this.logger.info('Testing status updated', {
        orgId,
        workflowRuleId,
        key: irPlan._key
      });

      return results[0];
    } catch (error) {
      this.logger.error('Failed to update testing status', {
        error: error.message,
        orgId,
        workflowRuleId
      });
      throw new AppError('Failed to update testing status', 500, 'IR_PLAN_UPDATE_ERROR', { error: error.message });
    }
  }

  /**
   * Get failed deployments for analysis
   */
  async getFailedDeployments(orgId) {
    this.logger.debug('Fetching failed deployments', { orgId });

    try {
      const query = IR_PLAN_QUERIES.getFailedDeployments(orgId);
      const cursor = await this.arango.db.query(query, { orgId });
      const results = await cursor.all();

      this.logger.debug('Failed deployments fetched', {
        orgId,
        count: results.length
      });

      return results;
    } catch (error) {
      this.logger.error('Failed to fetch failed deployments', {
        error: error.message,
        orgId
      });
      throw new AppError('Failed to fetch failed deployments', 500, 'IR_PLAN_FETCH_ERROR', { error: error.message });
    }
  }

  /**
   * Get successful deployments
   */
  async getSuccessfulDeployments(orgId) {
    this.logger.debug('Fetching successful deployments', { orgId });

    try {
      const query = IR_PLAN_QUERIES.getSuccessfulDeployments(orgId);
      const cursor = await this.arango.db.query(query, { orgId });
      const results = await cursor.all();

      this.logger.debug('Successful deployments fetched', {
        orgId,
        count: results.length
      });

      return results;
    } catch (error) {
      this.logger.error('Failed to fetch successful deployments', {
        error: error.message,
        orgId
      });
      throw new AppError('Failed to fetch successful deployments', 500, 'IR_PLAN_FETCH_ERROR', { error: error.message });
    }
  }
}
