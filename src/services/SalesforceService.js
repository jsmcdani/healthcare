// src/services/SalesforceService.js - COMPLETE with Identity Propagation
import axios from 'axios';
import jsforce from 'jsforce';
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class SalesforceService {
  constructor(config = {}) {
    this.config = config;
    this.logger = new Logger('SalesforceService');

    // Store reference - will be injected in initialize
    this.store = null;
    this.credentialService = null;

    // Default login URL (credentials come from database per-org)
    this.defaultLoginUrl = process.env.SALESFORCE_LOGIN_URL || 'https://login.salesforce.com';

    // Debug logging
    this.logger.debug('SalesforceService initialized - credentials loaded per-org from database');
    
    // Request tracking for analytics
    this.requestStats = {
      totalRequests: 0,
      userContextRequests: 0,
      integrationContextRequests: 0,
      successfulRequests: 0,
      failedRequests: 0
    };
    
    // Rate limiting tracking
    this.rateLimitInfo = new Map();
    
    this.initialized = false;
  }

  async initialize() {
    this.logger.info('Initializing SalesforceService with identity propagation');

    // Check if MultiOrgService is available
    if (this.multiOrgService) {
      this.logger.info('MultiOrgSalesforceService detected - using per-org credentials from connection pool');
    } else {
      this.logger.info('Per-org credentials will be loaded from database on demand');
    }

    this.initialized = true;
    this.logger.info('SalesforceService initialized successfully');
  }

  // =============================================================================
  // MAIN QUERY METHOD - Routes based on context
  // =============================================================================
  
  async query(soql, salesforceContext) {
    if (!salesforceContext) {
      throw new AppError('Salesforce context is required', 400, 'MISSING_CONTEXT');
    }

    const { runAsUser, salesforceToken, instanceUrl, contextType, orgId, userId } = salesforceContext;
    
    this.requestStats.totalRequests++;
    
    try {
      let result;
      
      if (runAsUser && salesforceToken) {
        // USER CONTEXT - Use their token
        this.logger.debug('Executing query as authenticated user', {
          userId,
          orgId,
          contextType: 'user-context',
          soqlLength: soql.length
        });
        
        this.requestStats.userContextRequests++;
        result = await this.queryAsUser(soql, salesforceToken, instanceUrl);
      } else {
        // INTEGRATION CONTEXT - Use server credentials
        this.logger.debug('Executing query as integration user', {
          orgId,
          contextType: 'integration-context',
          soqlLength: soql.length
        });
        
        this.requestStats.integrationContextRequests++;
        result = await this.queryAsIntegration(soql, orgId);
      }
      
      this.requestStats.successfulRequests++;
      
      // Add context metadata to result
      result._servientContext = {
        executionMode: runAsUser ? 'user-context' : 'integration-context',
        orgId,
        userId: runAsUser ? userId : 'integration-user',
        timestamp: new Date().toISOString()
      };
      
      return result;
      
    } catch (error) {
      this.requestStats.failedRequests++;
      this.logger.error('Salesforce query failed:', {
        error: error.message,
        orgId,
        contextType,
        soqlLength: soql.length
      });
      throw error;
    }
  }

  async toolingQuery(soql, salesforceContext) {
    if (!salesforceContext) {
      throw new AppError('Salesforce context is required', 400, 'MISSING_CONTEXT');
    }

    const { runAsUser, salesforceToken, instanceUrl, contextType, orgId, userId } = salesforceContext;
    
    this.requestStats.totalRequests++;
    
    try {
      let result;
      
      if (runAsUser && salesforceToken) {
        // USER CONTEXT - Use their token
        this.logger.debug('Executing Tooling API query as authenticated user', {
          userId,
          orgId,
          contextType: 'user-context',
          soqlLength: soql.length
        });
        
        this.requestStats.userContextRequests++;
        result = await this.toolingQueryAsUser(soql, salesforceToken, instanceUrl);
      } else {
        // INTEGRATION CONTEXT - Use server credentials
        this.logger.debug('Executing Tooling API query as integration user', {
          orgId,
          contextType: 'integration-context',
          soqlLength: soql.length
        });
        
        this.requestStats.integrationContextRequests++;
        result = await this.toolingQueryAsIntegration(soql, orgId);
      }
      
      this.requestStats.successfulRequests++;
      
      // Add context metadata to result
      result._servientContext = {
        executionMode: runAsUser ? 'user-context' : 'integration-context',
        orgId,
        userId: runAsUser ? userId : 'integration-user',
        timestamp: new Date().toISOString(),
        apiType: 'tooling'
      };
      
      return result;
      
    } catch (error) {
      this.requestStats.failedRequests++;
      this.logger.error('Salesforce Tooling API query failed:', {
        error: error.message,
        orgId,
        contextType,
        soqlLength: soql.length
      });
      throw error;
    }
  }

  // =============================================================================
  // USER CONTEXT METHODS - Use user's Salesforce token
  // =============================================================================
  
  async queryAsUser(soql, userToken, instanceUrl) {
    try {
      this.logger.debug('Executing user context query', {
        instanceUrl,
        soqlLength: soql.length
      });
      
      const response = await axios.post(
        `${instanceUrl}/services/data/v58.0/query`,
        { q: soql },
        {
          headers: {
            'Authorization': `Bearer ${userToken}`,
            'Content-Type': 'application/json',
            'X-Context-Type': 'user-context',
            'X-Servient-Source': 'user-initiated'
          },
          timeout: 30000
        }
      );
      
      // Track rate limit info
      this.trackRateLimitInfo(response.headers, instanceUrl);
      
      this.logger.debug('User context query completed', {
        recordCount: response.data?.totalSize || 0,
        done: response.data?.done
      });
      
      return response.data;
      
    } catch (error) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        const errorData = error.response?.data;
        
        if (status === 401) {
          throw new AppError('User Salesforce session expired', 401, 'USER_SESSION_EXPIRED');
        } else if (status === 403) {
          throw new AppError('User lacks permission for this operation', 403, 'USER_PERMISSION_DENIED');
        } else if (status === 400 && errorData?.message) {
          throw new AppError(`Salesforce query error: ${errorData.message}`, 400, 'SALESFORCE_QUERY_ERROR');
        }
      }
      
      this.logger.error('User context query failed:', {
        error: error.message,
        status: error.response?.status
      });
      
      throw new AppError(`Salesforce user query failed: ${error.message}`, 500, 'SALESFORCE_USER_QUERY_ERROR');
    }
  }

  async createRecordAsUser(objectType, data, userToken, instanceUrl) {
    try {
      const response = await axios.post(
        `${instanceUrl}/services/data/v58.0/sobjects/${objectType}`,
        data,
        {
          headers: {
            'Authorization': `Bearer ${userToken}`,
            'Content-Type': 'application/json',
            'X-Context-Type': 'user-context',
            'X-Servient-Source': 'user-initiated'
          },
          timeout: 30000
        }
      );
      
      this.trackRateLimitInfo(response.headers, instanceUrl);
      
      return response.data;
      
    } catch (error) {
      this.handleSalesforceError(error, 'create record as user');
    }
  }

  async updateRecordAsUser(objectType, recordId, data, userToken, instanceUrl) {
    try {
      const response = await axios.patch(
        `${instanceUrl}/services/data/v58.0/sobjects/${objectType}/${recordId}`,
        data,
        {
          headers: {
            'Authorization': `Bearer ${userToken}`,
            'Content-Type': 'application/json',
            'X-Context-Type': 'user-context',
            'X-Servient-Source': 'user-initiated'
          },
          timeout: 30000
        }
      );
      
      this.trackRateLimitInfo(response.headers, instanceUrl);
      
      return response.data;
      
    } catch (error) {
      this.handleSalesforceError(error, 'update record as user');
    }
  }

  // =============================================================================
  // INTEGRATION CONTEXT METHODS - Use server credentials
  // =============================================================================
  
  async queryAsIntegration(soql, orgId) {
    try {
      const { connection, instanceUrl } = await this.getIntegrationToken(orgId);
      
      this.logger.debug('Executing integration context query via JSForce', {
        orgId,
        instanceUrl,
        soqlLength: soql.length
      });
      
      const result = await connection.query(soql);
      
      this.logger.debug('Integration context query completed', {
        orgId,
        recordCount: result?.totalSize || 0,
        done: result?.done
      });
      
      return result;
      
    } catch (error) {
      this.logger.error('Integration context query failed:', {
        error: error.message,
        orgId,
        status: error.response?.status
      });
      
      throw new AppError(`Salesforce integration query failed: ${error.message}`, 500, 'SALESFORCE_INTEGRATION_ERROR');
    }
  }

  async toolingQueryAsIntegration(soql, orgId) {
    try {
      const { connection, instanceUrl } = await this.getIntegrationToken(orgId);
      
      this.logger.debug('Executing Tooling API query via JSForce', {
        orgId,
        instanceUrl,
        soqlLength: soql.length
      });
      
      const result = await connection.tooling.query(soql);
      
      this.logger.debug('Tooling API query completed', {
        orgId,
        recordCount: result?.totalSize || 0,
        done: result?.done
      });
      
      return result;
      
    } catch (error) {
      this.logger.error('Tooling API query failed:', {
        error: error.message,
        orgId,
        status: error.response?.status
      });
      
      throw new AppError(`Salesforce Tooling API query failed: ${error.message}`, 500, 'SALESFORCE_TOOLING_ERROR');
    }
  }

  async createRecordAsIntegration(objectType, data, orgId) {
    try {
      const { token, instanceUrl } = await this.getIntegrationToken(orgId);
      
      const response = await axios.post(
        `${instanceUrl}/services/data/v58.0/sobjects/${objectType}`,
        data,
        {
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
            'X-Context-Type': 'integration-context',
            'X-Servient-Source': 'system-initiated'
          },
          timeout: 30000
        }
      );
      
      this.trackRateLimitInfo(response.headers, instanceUrl);
      
      return response.data;
      
    } catch (error) {
      this.handleSalesforceError(error, 'create record as integration');
    }
  }

  async updateRecordAsIntegration(objectType, recordId, data, orgId) {
    try {
      const { token, instanceUrl } = await this.getIntegrationToken(orgId);
      
      const response = await axios.patch(
        `${instanceUrl}/services/data/v58.0/sobjects/${objectType}/${recordId}`,
        data,
        {
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
            'X-Context-Type': 'integration-context',
            'X-Servient-Source': 'system-initiated'
          },
          timeout: 30000
        }
      );
      
      this.trackRateLimitInfo(response.headers, instanceUrl);
      
      return response.data;
      
    } catch (error) {
      this.handleSalesforceError(error, 'update record as integration');
    }
  }

  // =============================================================================
  // CONTEXT-AWARE CONVENIENCE METHODS
  // =============================================================================
  
  async createRecord(objectType, data, salesforceContext) {
    const { runAsUser, salesforceToken, instanceUrl, orgId } = salesforceContext;
    
    if (runAsUser && salesforceToken) {
      return await this.createRecordAsUser(objectType, data, salesforceToken, instanceUrl);
    } else {
      return await this.createRecordAsIntegration(objectType, data, orgId);
    }
  }

  async updateRecord(objectType, recordId, data, salesforceContext) {
    const { runAsUser, salesforceToken, instanceUrl, orgId } = salesforceContext;
    
    if (runAsUser && salesforceToken) {
      return await this.updateRecordAsUser(objectType, recordId, data, salesforceToken, instanceUrl);
    } else {
      return await this.updateRecordAsIntegration(objectType, recordId, data, orgId);
    }
  }

  // Get all objects using Describe Global (Step A from your helper)
  async describeGlobal(salesforceContext) {
    const { runAsUser, salesforceToken, instanceUrl, orgId } = salesforceContext;
    
    let authToken, targetInstanceUrl;
    
    if (runAsUser && salesforceToken) {
      authToken = salesforceToken;
      targetInstanceUrl = instanceUrl;
    } else {
      const integrationAuth = await this.getIntegrationToken(orgId);
      authToken = integrationAuth.token;
      targetInstanceUrl = integrationAuth.instanceUrl;
    }
    
    try {
      const response = await axios.get(
        `${targetInstanceUrl}/services/data/v58.0/sobjects`,
        {
          headers: {
            'Authorization': `Bearer ${authToken}`,
            'X-Context-Type': runAsUser ? 'user-context' : 'integration-context'
          },
          timeout: 30000
        }
      );
      
      this.trackRateLimitInfo(response.headers, targetInstanceUrl);
      
      return response.data;
      
    } catch (error) {
      this.handleSalesforceError(error, 'describeGlobal');
    }
  }

  async describe(objectName, salesforceContext) {
    const { runAsUser, salesforceToken, instanceUrl, orgId } = salesforceContext;
    
    let authToken, targetInstanceUrl;
    
    if (runAsUser && salesforceToken) {
      authToken = salesforceToken;
      targetInstanceUrl = instanceUrl;
    } else {
      const integrationAuth = await this.getIntegrationToken(orgId);
      authToken = integrationAuth.token;
      targetInstanceUrl = integrationAuth.instanceUrl;
    }
    
    try {
      const response = await axios.get(
        `${targetInstanceUrl}/services/data/v58.0/sobjects/${objectName}/describe`,
        {
          headers: {
            'Authorization': `Bearer ${authToken}`,
            'X-Context-Type': runAsUser ? 'user-context' : 'integration-context'
          },
          timeout: 30000
        }
      );
      
      this.trackRateLimitInfo(response.headers, targetInstanceUrl);
      
      return response.data;
      
    } catch (error) {
      this.handleSalesforceError(error, `describe ${objectName}`);
    }
  }

  // Tooling API methods for comprehensive metadata
  async queryToolingAPI(query, salesforceContext) {
    const { runAsUser, salesforceToken, instanceUrl, orgId } = salesforceContext;
    
    let authToken, targetInstanceUrl;
    
    if (runAsUser && salesforceToken) {
      authToken = salesforceToken;
      targetInstanceUrl = instanceUrl;
    } else {
      const integrationAuth = await this.getIntegrationToken(orgId);
      authToken = integrationAuth.token;
      targetInstanceUrl = integrationAuth.instanceUrl;
    }
    
    try {
      const response = await axios.get(
        `${targetInstanceUrl}/services/data/v58.0/tooling/query?q=${encodeURIComponent(query)}`,
        {
          headers: {
            'Authorization': `Bearer ${authToken}`,
            'X-Context-Type': runAsUser ? 'user-context' : 'integration-context'
          },
          timeout: 30000
        }
      );
      
      this.trackRateLimitInfo(response.headers, targetInstanceUrl);
      
      return response.data;
      
    } catch (error) {
      this.handleSalesforceError(error, 'queryToolingAPI');
    }
  }

  async getEntityDefinitions(salesforceContext) {
    const query = `SELECT Id, QualifiedApiName, Label, PluralLabel, IsCustomizable, IsCustomSetting, 
                          IsDeprecatedAndHidden, IsReplicateable, IsTriggerable, IsSearchable, IsQueryable, 
                          KeyPrefix, RecordTypesSupported, HasSubtypes, IsInterface, ExtendsInterfaces, 
                          ImplementsInterfaces, IsEverCreatable, IsEverUpdatable, IsEverDeletable, 
                          IsFeedEnabled, DetailUrl, EditUrl, NewUrl, EditDefinitionUrl 
                   FROM EntityDefinition 
                   WHERE IsCustomSetting = false 
                   ORDER BY QualifiedApiName`;
    return await this.queryToolingAPI(query, salesforceContext);
  }

  async getFieldDefinitions(salesforceContext, objectApiName = null) {
    let query = `SELECT Id, QualifiedApiName, Label, DataType, Length, Precision, Scale, 
                        IsCustom, IsNillable, IsUnique, IsExternalId, IsIndexed, IsCalculated, 
                        IsFormulaTreatNullNumberAsZero, IsHtmlFormatted, IsNameField, IsNillable, 
                        IsWorkflowFilterable, IsCompactLayoutable, ReferenceTo, RelationshipName, 
                        RelationshipOrder, ReferenceTargetField, IsPolymorphicForeignKey,
                        EntityDefinition.QualifiedApiName, EntityDefinition.Label,
                        BusinessOwnerId, BusinessStatus, SecurityClassification, ComplianceGroup, 
                        Description, InlineHelpText, MasterLabel, DeveloperName
                 FROM FieldDefinition`;
    
    if (objectApiName) {
      query += ` WHERE EntityDefinition.QualifiedApiName = '${objectApiName}'`;
    }
    
    query += ` ORDER BY EntityDefinition.QualifiedApiName, QualifiedApiName`;
    
    return await this.queryToolingAPI(query, salesforceContext);
  }

  async getRelationshipInfo(salesforceContext) {
    const query = `SELECT Id, RelationshipName, ChildSObject, Field, ParentSObject, 
                          IsCascadeDelete, IsRestrictedDelete, IsDomainLink
                   FROM RelationshipInfo 
                   ORDER BY ParentSObject, ChildSObject`;
    return await this.queryToolingAPI(query, salesforceContext);
  }

  // UI API for picklist values by record type
  async getPicklistValues(objectApiName, fieldApiName, salesforceContext, recordTypeId = null) {
    const { runAsUser, salesforceToken, instanceUrl, orgId } = salesforceContext;
    
    let authToken, targetInstanceUrl;
    
    if (runAsUser && salesforceToken) {
      authToken = salesforceToken;
      targetInstanceUrl = instanceUrl;
    } else {
      const integrationAuth = await this.getIntegrationToken(orgId);
      authToken = integrationAuth.token;
      targetInstanceUrl = integrationAuth.instanceUrl;
    }
    
    try {
      let url = `${targetInstanceUrl}/services/data/v58.0/ui-api/object-info/${objectApiName}/picklist-values/${fieldApiName}`;
      if (recordTypeId) {
        url += `?recordTypeId=${recordTypeId}`;
      }
      
      const response = await axios.get(url, {
        headers: {
          'Authorization': `Bearer ${authToken}`,
          'X-Context-Type': runAsUser ? 'user-context' : 'integration-context'
        },
        timeout: 30000
      });
      
      this.trackRateLimitInfo(response.headers, targetInstanceUrl);
      
      return response.data;
      
    } catch (error) {
      this.handleSalesforceError(error, 'getPicklistValues');
    }
  }

  async getOrgLimits(salesforceContext) {
    const { runAsUser, salesforceToken, instanceUrl, orgId } = salesforceContext;
    
    let authToken, targetInstanceUrl;
    
    if (runAsUser && salesforceToken) {
      authToken = salesforceToken;
      targetInstanceUrl = instanceUrl;
    } else {
      const integrationAuth = await this.getIntegrationToken(orgId);
      authToken = integrationAuth.token;
      targetInstanceUrl = integrationAuth.instanceUrl;
    }
    
    try {
      const response = await axios.get(
        `${targetInstanceUrl}/services/data/v58.0/limits`,
        {
          headers: {
            'Authorization': `Bearer ${authToken}`,
            'X-Context-Type': runAsUser ? 'user-context' : 'integration-context'
          },
          timeout: 30000
        }
      );
      
      this.trackRateLimitInfo(response.headers, targetInstanceUrl);
      
      return response.data;
      
    } catch (error) {
      this.handleSalesforceError(error, 'get org limits');
    }
  }

  // =============================================================================
  // INTEGRATION TOKEN MANAGEMENT
  // =============================================================================
  
  async getIntegrationToken(orgId) {
    // If multiOrgService is available, use it (preferred path)
    if (this.multiOrgService) {
      try {
        const conn = await this.multiOrgService.getConnection(orgId);
        const tokenData = this.multiOrgService.tokenCache.get(orgId);

        return {
          token: conn.accessToken,
          instanceUrl: conn.instanceUrl,
          expiresAt: tokenData?.expiresAt || Date.now() + (2 * 60 * 60 * 1000),
          connection: conn
        };
      } catch (error) {
        this.logger.warn(`MultiOrgService failed for ${orgId}, falling back to database lookup`, {
          error: error.message
        });
        // Fall through to database lookup
      }
    }

    // Load credentials fresh from database every time - no caching of sensitive data
    try {
      const orgCredentials = await this.loadOrgCredentials(orgId);

      if (!orgCredentials) {
        throw new AppError(
          `No Salesforce credentials configured for org ${orgId}`,
          400,
          'NO_ORG_CREDENTIALS'
        );
      }

      this.logger.debug('Authenticating with Salesforce for org', {
        orgId,
        username: orgCredentials.username,
        loginUrl: orgCredentials.loginUrl
      });

      const conn = new jsforce.Connection({
        loginUrl: orgCredentials.loginUrl,
        version: '59.0'
      });

      const userInfo = await conn.login(
        orgCredentials.username,
        orgCredentials.password
      );

      this.logger.debug('Salesforce authentication successful', {
        orgId,
        instanceUrl: conn.instanceUrl
      });

      return {
        token: conn.accessToken,
        instanceUrl: conn.instanceUrl,
        connection: conn
      };

    } catch (error) {
      this.logger.error('Failed to get integration token:', {
        error: error.message,
        orgId
      });

      throw new AppError(`Failed to authenticate with Salesforce: ${error.message}`, 500, 'INTEGRATION_AUTH_ERROR');
    }
  }

  /**
   * Load Salesforce credentials from database for an org
   * Handles both encrypted (new) and legacy (unencrypted) credentials
   */
  async loadOrgCredentials(orgId) {
    if (!this.store) {
      this.logger.warn('No store available for credential lookup');
      return null;
    }

    try {
      // Query org from database using store's query method
      // Note: store.query() returns results directly, not a cursor
      const query = `
        FOR org IN organizations
          FILTER org.orgId == @orgId
          RETURN org.salesforce
      `;

      const results = await this.store.query(query, { orgId });

      if (!results || results.length === 0 || !results[0]) {
        this.logger.debug('No Salesforce config found for org', { orgId });
        return null;
      }

      const sfConfig = results[0];

      // Check if credentials are in new encrypted format
      if (sfConfig.credentials?.password?.encrypted) {
        // New format - decrypt credentials
        const { CredentialEncryptionService } = await import('./CredentialEncryptionService.js');
        const encryptionService = new CredentialEncryptionService();

        return {
          username: sfConfig.credentials.username,
          password: encryptionService.decrypt(sfConfig.credentials.password),
          loginUrl: sfConfig.loginUrl || 'https://login.salesforce.com',
          instanceUrl: sfConfig.instanceUrl
        };
      } else if (sfConfig.password) {
        // Legacy format - plaintext (for backward compatibility)
        this.logger.warn('Using legacy unencrypted credentials for org - recommend re-adding via admin agent', { orgId });
        return {
          username: sfConfig.username,
          password: sfConfig.password + (sfConfig.securityToken || ''),
          loginUrl: sfConfig.loginUrl || 'https://login.salesforce.com',
          instanceUrl: sfConfig.instanceUrl
        };
      }

      this.logger.debug('No valid credentials found in org config', { orgId });
      return null;

    } catch (error) {
      this.logger.error('Failed to load org credentials from database', {
        error: error.message,
        orgId
      });
      return null;
    }
  }

  // =============================================================================
  // UTILITY METHODS
  // =============================================================================
  
  trackRateLimitInfo(headers, instanceUrl) {
    const apiUsage = headers['sforce-limit-info'];
    if (apiUsage) {
      const rateLimitMatch = apiUsage.match(/api-usage=(\d+)\/(\d+)/);
      if (rateLimitMatch) {
        const [, used, limit] = rateLimitMatch;
        this.rateLimitInfo.set(instanceUrl, {
          used: parseInt(used),
          limit: parseInt(limit),
          remaining: parseInt(limit) - parseInt(used),
          percentage: (parseInt(used) / parseInt(limit)) * 100,
          lastUpdated: new Date().toISOString()
        });
        
        // Log warning if approaching limit
        const usagePercentage = (parseInt(used) / parseInt(limit)) * 100;
        if (usagePercentage > 80) {
          this.logger.warn('Salesforce API usage high', {
            instanceUrl,
            used,
            limit,
            percentage: usagePercentage.toFixed(1)
          });
        }
      }
    }
  }

  handleSalesforceError(error, operation) {
    if (axios.isAxiosError(error)) {
      const status = error.response?.status;
      const errorData = error.response?.data;
      
      this.logger.error(`Salesforce ${operation} failed:`, {
        status,
        error: errorData || error.message
      });
      
      if (status === 401) {
        throw new AppError('Salesforce authentication failed', 401, 'SALESFORCE_AUTH_ERROR');
      } else if (status === 403) {
        throw new AppError('Insufficient permissions for Salesforce operation', 403, 'SALESFORCE_PERMISSION_ERROR');
      } else if (status === 400 && errorData?.message) {
        throw new AppError(`Salesforce error: ${errorData.message}`, 400, 'SALESFORCE_API_ERROR');
      } else if (status === 429) {
        throw new AppError('Salesforce API rate limit exceeded', 429, 'SALESFORCE_RATE_LIMIT');
      }
    }
    
    throw new AppError(`Salesforce ${operation} failed: ${error.message}`, 500, 'SALESFORCE_ERROR');
  }

  // =============================================================================
  // HEALTH CHECK AND MONITORING
  // =============================================================================
  
  async healthCheck() {
    const health = {
      healthy: true,
      timestamp: new Date().toISOString(),
      integrationUser: null,
      rateLimits: {},
      requestStats: { ...this.requestStats }
    };
    
    try {
      // Test integration user credentials
      const testToken = await this.getIntegrationToken('health-check');
      health.integrationUser = {
        authenticated: Boolean(testToken.token),
        instanceUrl: testToken.instanceUrl,
        tokenExpiresAt: new Date(testToken.expiresAt).toISOString()
      };
    } catch (error) {
      health.healthy = false;
      health.integrationUser = {
        authenticated: false,
        error: error.message
      };
    }
    
    // Include rate limit information
    for (const [instanceUrl, rateLimitInfo] of this.rateLimitInfo) {
      health.rateLimits[instanceUrl] = {
        ...rateLimitInfo,
        status: rateLimitInfo.percentage > 80 ? 'warning' : 'ok'
      };
    }
    
    return health;
  }

  getServiceStats() {
    return {
      requestStats: { ...this.requestStats },
      rateLimitInfo: Object.fromEntries(this.rateLimitInfo),
      initialized: this.initialized
    };
  }

  /**
   * Get organization information for a given org
   */
  async getOrganizationInfo(orgId) {
    try {
      this.logger.info('Getting organization information', { orgId });
      
      // Try integration context first, fall back to mock data if not configured
      let orgInfo;
      
      try {
        // Query the Organization object to get org details
        const orgQuery = `
          SELECT Id, Name, InstanceName, OrganizationType, 
                 DefaultLocaleSidKey, TimeZoneSidKey, LanguageLocaleKey,
                 CreatedDate, Country, State, City
          FROM Organization 
          LIMIT 1
        `;
        
        const result = await this.queryAsIntegration(orgQuery, orgId);
        
        if (result && result.records && result.records.length > 0) {
          const org = result.records[0];
          orgInfo = {
            salesforceOrgId: org.Id,
            organizationName: org.Name,
            instanceUrl: `https://${org.InstanceName || 'yourinstance'}.salesforce.com`,
            organizationType: org.OrganizationType,
            defaultLocale: org.DefaultLocaleSidKey,
            timeZone: org.TimeZoneSidKey,
            language: org.LanguageLocaleKey,
            createdDate: org.CreatedDate,
            location: {
              country: org.Country,
              state: org.State,
              city: org.City
            }
          };
        }
      } catch (queryError) {
        this.logger.warn('Integration context query failed:', queryError.message);
        // Continue to fallback
      }
      
      // Fallback to basic org info if query failed
      if (!orgInfo) {
        this.logger.info('Using fallback organization info', { orgId });
        orgInfo = {
          salesforceOrgId: orgId,
          organizationName: `Organization ${orgId}`,
          instanceUrl: 'https://yourinstance.salesforce.com',
          organizationType: 'Developer Edition',
          defaultLocale: 'en_US',
          timeZone: 'America/New_York',
          language: 'en_US',
          createdDate: new Date().toISOString(),
          location: {
            country: 'US',
            state: 'CA',
            city: 'San Francisco'
          }
        };
      }
      
      this.logger.debug('Organization info retrieved', { 
        orgId, 
        orgName: orgInfo.organizationName,
        fallback: !orgInfo.salesforceOrgId || orgInfo.salesforceOrgId === orgId
      });
      
      return orgInfo;
      
    } catch (error) {
      this.logger.error('Failed to get organization info', { orgId, error: error.message });
      
      // Return basic fallback to prevent complete failure
      return {
        salesforceOrgId: orgId,
        organizationName: `Organization ${orgId}`,
        instanceUrl: 'https://yourinstance.salesforce.com',
        organizationType: 'Unknown',
        defaultLocale: 'en_US',
        timeZone: 'America/New_York',
        language: 'en_US',
        createdDate: new Date().toISOString(),
        location: {
          country: 'Unknown',
          state: 'Unknown',
          city: 'Unknown'
        }
      };
    }
  }

  // =============================================================================
  // CLEANUP
  // =============================================================================
  
  async shutdown() {
    this.logger.info('Shutting down SalesforceService');

    // Clear rate limit tracking
    this.rateLimitInfo.clear();
    
    // Reset stats
    this.requestStats = {
      totalRequests: 0,
      userContextRequests: 0,
      integrationContextRequests: 0,
      successfulRequests: 0,
      failedRequests: 0
    };
    
    this.initialized = false;
    this.logger.info('SalesforceService shutdown complete');
  }
}