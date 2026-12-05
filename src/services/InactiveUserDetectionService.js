/**
 * InactiveUserDetectionService
 *
 * Simple service to detect inactive users in Salesforce orgs.
 * Just queries SOQL for User.IsActive = false
 */

import { Logger } from '../utils/Logger.js';

export class InactiveUserDetectionService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('InactiveUserDetectionService');
  }

  async initialize() {
    this.logger.info('✅ InactiveUserDetectionService initialized');
  }

  /**
   * Query Salesforce for inactive users (simple SOQL)
   */
  async scanWorkflowsForInactiveUsers(orgId) {
    this.logger.info(`🔍 Checking for inactive users (orgId: ${orgId})...`);

    try {
      // Get Salesforce service
      const sfService = this.orchestrator.salesforceService;
      if (!sfService) {
        throw new Error('SalesforceService not available');
      }

      // Simple SOQL query for inactive users
      const query = 'SELECT Id, Name, Username, Email, IsActive FROM User WHERE IsActive = false';
      const salesforceContext = { orgId };
      const result = await sfService.query(query, salesforceContext);

      const inactiveUsers = result.records || [];
      this.logger.info(`✅ Found ${inactiveUsers.length} inactive user(s)`);

      // Build issues list for technical debt report
      const issues = inactiveUsers.map(user => ({
        component: user.Username,
        description: `User "${user.Name}" (${user.Username}) is inactive`,
        severity: 'high',
        priority: 'high',
        recommendation: 'Review and remove references to this inactive user in workflows, processes, and automations',
        userId: user.Id,
        userName: user.Name,
        userEmail: user.Email
      }));

      return {
        totalInactiveUsers: inactiveUsers.length,
        inactiveUsers: inactiveUsers.map(u => ({
          id: u.Id,
          name: u.Name,
          username: u.Username,
          email: u.Email
        })),
        issues
      };
    } catch (error) {
      this.logger.error('Failed to check inactive users:', error);
      throw error;
    }
  }
}
