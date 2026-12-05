// src/services/MultiOrgSalesforceService.js
// Enhanced SalesforceService that manages connections for multiple orgs per customer

import jsforce from 'jsforce';
import axios from 'axios';
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import CredentialEncryptionService from './CredentialEncryptionService.js';

export class MultiOrgSalesforceService {
  constructor(store) {
    this.store = store;
    this.logger = new Logger('MultiOrgSalesforceService');
    this.credentialService = new CredentialEncryptionService();

    // Connection pool - Map of orgId -> jsforce connection
    this.connectionPool = new Map();

    // Token cache - Map of orgId -> token data
    this.tokenCache = new Map();

    // Track connection health
    this.connectionHealth = new Map();

    this.initialized = false;
  }

  /**
   * Initialize service and create connection pool for all active orgs
   */
  async initialize() {
    try {
      this.logger.info('Initializing MultiOrgSalesforceService...');

      // Load all active organizations
      const activeOrgs = await this.loadActiveOrganizations();

      this.logger.info(`Found ${activeOrgs.length} active organizations`);

      // Initialize connection pool for each active org
      for (const org of activeOrgs) {
        try {
          await this.initializeOrgConnection(org);
        } catch (error) {
          this.logger.error(`Failed to initialize connection for org ${org.orgId}`, {
            error: error.message,
            stack: error.stack,
            response: error.response?.data
          });
          // Mark connection as unhealthy but continue with other orgs
          this.connectionHealth.set(org.orgId, {
            healthy: false,
            error: error.message,
            lastCheck: new Date().toISOString()
          });
        }
      }

      this.initialized = true;
      this.logger.info(`MultiOrgSalesforceService initialized with ${this.connectionPool.size} active connections`);

      // Start connection health monitoring
      this.startHealthMonitoring();

    } catch (error) {
      this.logger.error('Failed to initialize MultiOrgSalesforceService', {
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Load all active organizations from database
   */
  async loadActiveOrganizations() {
    try {
      // Get all organizations first, then filter for active Salesforce integrations
      const allOrgs = await this.store.find('organizations', {});

      const activeOrgs = allOrgs.filter(org => {
        return org.salesforce && org.salesforce.active === true && org.salesforce.credentials;
      });

      this.logger.info(`Found ${activeOrgs.length} organizations with active Salesforce integration out of ${allOrgs.length} total`);

      return activeOrgs;

    } catch (error) {
      this.logger.error('Failed to load active organizations', {
        error: error.message
      });
      return [];
    }
  }

  /**
   * Initialize connection for a specific org
   */
  async initializeOrgConnection(org) {
    const { orgId, salesforce } = org;

    this.logger.debug(`Initializing connection for org: ${orgId}`, {
      authType: salesforce.authType,
      instanceUrl: salesforce.instanceUrl
    });

    // Decrypt credentials
    const credentials = await this.credentialService.decryptOrgCredentials(
      salesforce.credentials
    );

    // Create connection based on auth type
    let conn;

    if (salesforce.authType === 'username_password') {
      conn = new jsforce.Connection({
        loginUrl: salesforce.instanceUrl || 'https://test.salesforce.com',
        version: '59.0'
      });

      this.logger.debug(`Attempting Salesforce login for org: ${orgId}`, {
        username: credentials.username,
        loginUrl: salesforce.instanceUrl || 'https://test.salesforce.com'
      });

      // Login with username/password (token already appended) with timeout
      const loginPromise = conn.login(credentials.username, credentials.password);
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Salesforce login timeout after 30 seconds')), 30000)
      );

      try {
        const userInfo = await Promise.race([loginPromise, timeoutPromise]);

        this.logger.info(`Connected to Salesforce for org: ${orgId}`, {
          username: credentials.username,
          instanceUrl: conn.instanceUrl,
          organizationId: userInfo.organizationId
        });
      } catch (error) {
        this.logger.error(`Salesforce login failed for org: ${orgId}`, {
          error: error.message,
          username: credentials.username,
          loginUrl: salesforce.instanceUrl || 'https://test.salesforce.com'
        });
        throw error;
      }

    } else if (salesforce.authType === 'oauth') {
      conn = new jsforce.Connection({
        oauth2: {
          clientId: credentials.clientId,
          clientSecret: credentials.clientSecret,
          redirectUri: credentials.redirectUri || `https://${org.subdomain}.agentservient.com/api/auth/callback`
        },
        instanceUrl: salesforce.instanceUrl,
        refreshToken: credentials.refreshToken,
        version: '59.0'
      });

      // Refresh the OAuth token
      await conn.oauth2.refreshToken(credentials.refreshToken);

      this.logger.info(`Connected to Salesforce via OAuth for org: ${orgId}`, {
        instanceUrl: conn.instanceUrl,
        clientId: credentials.clientId.substring(0, 10) + '...'
      });

    } else if (salesforce.authType === 'oauth_client_credentials') {
      // Use client credentials flow - make direct HTTP request to token endpoint
      const tokenUrl = `${salesforce.instanceUrl}/services/oauth2/token`;

      try {
        const params = new URLSearchParams();
        params.append('grant_type', 'client_credentials');
        params.append('client_id', credentials.clientId);
        params.append('client_secret', credentials.clientSecret);

        const tokenResponse = await axios.post(tokenUrl, params.toString(), {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
          }
        });

        conn = new jsforce.Connection({
          instanceUrl: salesforce.instanceUrl,
          accessToken: tokenResponse.data.access_token,
          version: '59.0'
        });

        this.logger.info(`Connected to Salesforce via Client Credentials for org: ${orgId}`, {
          instanceUrl: conn.instanceUrl,
          clientId: credentials.clientId.substring(0, 10) + '...'
        });
      } catch (error) {
        this.logger.error(`Client credentials auth failed for org: ${orgId}`, {
          error: error.message,
          response: error.response?.data
        });
        throw error;
      }

    } else {
      throw new Error(`Unsupported auth type: ${salesforce.authType}`);
    }

    // Store connection in pool
    this.connectionPool.set(orgId, conn);

    // Cache token information
    this.tokenCache.set(orgId, {
      token: conn.accessToken,
      instanceUrl: conn.instanceUrl,
      expiresAt: Date.now() + (2 * 60 * 60 * 1000), // 2 hours
      authType: salesforce.authType,
      obtainedAt: new Date().toISOString()
    });

    // Mark connection as healthy
    this.connectionHealth.set(orgId, {
      healthy: true,
      lastCheck: new Date().toISOString(),
      instanceUrl: conn.instanceUrl
    });

    // Set up connection event handlers
    this.setupConnectionHandlers(orgId, conn);

    return conn;
  }

  /**
   * Set up event handlers for connection
   */
  setupConnectionHandlers(orgId, conn) {
    // Handle token refresh for OAuth connections
    conn.on('refresh', (accessToken, res) => {
      this.logger.info(`Token refreshed for org: ${orgId}`);

      // Update token cache
      const tokenData = this.tokenCache.get(orgId);
      if (tokenData) {
        tokenData.token = accessToken;
        tokenData.expiresAt = Date.now() + (2 * 60 * 60 * 1000);
        tokenData.obtainedAt = new Date().toISOString();
      }
    });
  }

  /**
   * Get connection for specific org
   */
  async getConnection(orgId) {
    // Check if connection exists in pool
    if (!this.connectionPool.has(orgId)) {
      // Try to load and initialize org
      const orgs = await this.store.find('organizations', { orgId });
      const org = orgs.find(o => o.salesforce && o.salesforce.active === true);

      if (!org) {
        throw new AppError(`No active Salesforce configuration for org: ${orgId}`, 404, 'ORG_NOT_FOUND');
      }

      // Initialize connection
      await this.initializeOrgConnection(org);
    }

    const conn = this.connectionPool.get(orgId);

    // Check if token needs refresh
    const tokenData = this.tokenCache.get(orgId);
    if (tokenData && tokenData.expiresAt < Date.now() + (5 * 60 * 1000)) {
      // Token expires in less than 5 minutes, refresh it
      await this.refreshToken(orgId);
    }

    return conn;
  }

  /**
   * Refresh token for an org
   */
  async refreshToken(orgId) {
    const conn = this.connectionPool.get(orgId);
    if (!conn) {
      throw new Error(`No connection found for org: ${orgId}`);
    }

    try {
      this.logger.debug(`Refreshing token for org: ${orgId}`);

      const orgs = await this.store.find('organizations', { orgId });
      const org = orgs[0];
      const credentials = await this.credentialService.decryptOrgCredentials(
        org.salesforce.credentials
      );

      // Handle different auth types
      if (org.salesforce.authType === 'oauth_client_credentials') {
        // For client credentials, get a new token
        const tokenUrl = `${org.salesforce.instanceUrl}/services/oauth2/token`;
        const params = new URLSearchParams();
        params.append('grant_type', 'client_credentials');
        params.append('client_id', credentials.clientId);
        params.append('client_secret', credentials.clientSecret);

        const tokenResponse = await axios.post(tokenUrl, params.toString(), {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
          }
        });

        // Update connection with new access token
        conn.accessToken = tokenResponse.data.access_token;

      } else if (conn.oauth2) {
        // For OAuth with refresh token
        await conn.oauth2.refreshToken(credentials.refreshToken);
      } else {
        // For username/password, re-login
        await conn.login(credentials.username, credentials.password);
      }

      // Update token cache
      this.tokenCache.set(orgId, {
        token: conn.accessToken,
        instanceUrl: conn.instanceUrl,
        expiresAt: Date.now() + (2 * 60 * 60 * 1000),
        obtainedAt: new Date().toISOString()
      });

      this.logger.info(`Token refreshed successfully for org: ${orgId}`);

    } catch (error) {
      this.logger.error(`Failed to refresh token for org: ${orgId}`, {
        error: error.message
      });

      // Mark connection as unhealthy
      this.connectionHealth.set(orgId, {
        healthy: false,
        error: error.message,
        lastCheck: new Date().toISOString()
      });

      throw error;
    }
  }

  /**
   * Execute SOQL query for specific org
   */
  async query(soql, orgId) {
    try {
      const conn = await this.getConnection(orgId);

      this.logger.debug('Executing query', {
        orgId,
        soqlLength: soql.length
      });

      const result = await conn.query(soql);

      this.logger.debug('Query completed', {
        orgId,
        recordCount: result.totalSize,
        done: result.done
      });

      return result;

    } catch (error) {
      this.logger.error('Query failed', {
        orgId,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Execute Tooling API query for specific org
   */
  async toolingQuery(soql, orgId) {
    try {
      const conn = await this.getConnection(orgId);

      this.logger.debug('Executing Tooling API query', {
        orgId,
        soqlLength: soql.length
      });

      const result = await conn.tooling.query(soql);

      this.logger.debug('Tooling query completed', {
        orgId,
        recordCount: result.totalSize,
        done: result.done
      });

      return result;

    } catch (error) {
      this.logger.error('Tooling query failed', {
        orgId,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Add a new org to the connection pool
   */
  async addOrganization(orgId) {
    try {
      const orgs = await this.store.find('organizations', { orgId });
      const org = orgs.find(o => o.salesforce && o.salesforce.active === true);

      if (!org) {
        throw new Error(`Organization ${orgId} not found or not active`);
      }

      await this.initializeOrgConnection(org);

      this.logger.info(`Added organization ${orgId} to connection pool`);

    } catch (error) {
      this.logger.error(`Failed to add organization ${orgId}`, {
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Remove an org from the connection pool
   */
  async removeOrganization(orgId) {
    try {
      const conn = this.connectionPool.get(orgId);
      if (conn) {
        // Logout if possible
        try {
          await conn.logout();
        } catch (error) {
          this.logger.debug(`Logout failed for ${orgId}`, { error: error.message });
        }

        // Remove from pool and caches
        this.connectionPool.delete(orgId);
        this.tokenCache.delete(orgId);
        this.connectionHealth.delete(orgId);

        this.logger.info(`Removed organization ${orgId} from connection pool`);
      }
    } catch (error) {
      this.logger.error(`Failed to remove organization ${orgId}`, {
        error: error.message
      });
    }
  }

  /**
   * Start health monitoring for all connections
   */
  startHealthMonitoring() {
    // Check connection health every 5 minutes
    setInterval(async () => {
      for (const [orgId, conn] of this.connectionPool.entries()) {
        try {
          // Simple health check query
          await conn.query('SELECT Id FROM User LIMIT 1');

          this.connectionHealth.set(orgId, {
            healthy: true,
            lastCheck: new Date().toISOString()
          });

        } catch (error) {
          this.logger.warn(`Health check failed for org ${orgId}`, {
            error: error.message
          });

          this.connectionHealth.set(orgId, {
            healthy: false,
            error: error.message,
            lastCheck: new Date().toISOString()
          });

          // Try to refresh the connection
          try {
            await this.refreshToken(orgId);
          } catch (refreshError) {
            this.logger.error(`Failed to refresh unhealthy connection for ${orgId}`, {
              error: refreshError.message
            });
          }
        }
      }
    }, 5 * 60 * 1000); // 5 minutes
  }

  /**
   * Get health status of all connections
   */
  getConnectionHealth() {
    const health = {
      totalOrgs: this.connectionPool.size,
      healthy: 0,
      unhealthy: 0,
      connections: {}
    };

    for (const [orgId, status] of this.connectionHealth.entries()) {
      if (status.healthy) {
        health.healthy++;
      } else {
        health.unhealthy++;
      }
      health.connections[orgId] = status;
    }

    return health;
  }

  /**
   * Get connection statistics
   */
  getStats() {
    return {
      activeConnections: this.connectionPool.size,
      cachedTokens: this.tokenCache.size,
      health: this.getConnectionHealth()
    };
  }
}