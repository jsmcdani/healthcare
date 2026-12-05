// src/salesforce/connector.js

import fs from 'fs';
import path from 'path';
import jsforce from 'jsforce';
import { Logger } from '../utils/logger.js';
import { SalesforceError, ServiceUnavailableError } from '../utils/errors.js';
import crypto from 'crypto';

// --- Load dynamic customer/org config (JSON for now, swap to DB later) ---
const CUSTOMERS_CONFIG_PATH = path.resolve('config/customers.json');
let customersConfig;
try {
  customersConfig = JSON.parse(fs.readFileSync(CUSTOMERS_CONFIG_PATH, 'utf8'));
} catch (err) {
  console.error(`Unable to load ${CUSTOMERS_CONFIG_PATH}`, err);
  throw err;
}

/**
 * Returns merged config for the given orgId by searching all customers.
 * Throws if no match found.
 */
function getConfigForOrg(orgId) {
  for (const [customerId, custCfg] of Object.entries(customersConfig)) {
    if (Array.isArray(custCfg.orgs)) {
      const match = custCfg.orgs.find(o => o.orgId === orgId);
      if (match) {
        return {
          customerId,
          ...custCfg,
          ...match
        };
      }
    }
  }
  throw new Error(`No customer configuration found for orgId=${orgId}`);
}

export class SalesforceConnector {
  /**
   * @param {string} orgId  
   * @param {object} configOverride  (cache, store, or explicit credentials)
   */
  constructor(orgId, configOverride = {}) {
    this.orgId = orgId;
    // Merge dynamic config for this org with any overrides
    const baseConfig = getConfigForOrg(orgId);
    this.config = { ...baseConfig, ...configOverride };

    this.logger = new Logger(`SF-${orgId}`);
    this.conn = null;
    this.sessionInfo = null;
    this.isAuthenticated = false;
    this.cache = this.config.cache;
    this.store = this.config.store;
    this.lastAuthTime = null;
    this.authPromise = null;
  }

  /**
   * Public authentication entrypoint. Pass { accessToken, instanceUrl, userId }
   * for user-context auth; otherwise uses integration-user JWT or fallback.
   */
  async authenticate(credentials = null) {
    if (this.authPromise) {
      return this.authPromise;
    }
    // Skip if authenticated <1h ago
    if (
      this.isAuthenticated &&
      this.lastAuthTime &&
      (Date.now() - this.lastAuthTime) < 3600_000
    ) {
      return;
    }
    this.authPromise = this._doAuthenticate(credentials);
    try {
      await this.authPromise;
    } finally {
      this.authPromise = null;
    }
  }

  async _doAuthenticate(credentials = null) {
    try {
      // --- 1) USER CONTEXT — explicit token + URL ---
      if (
        credentials &&
        credentials.accessToken &&
        credentials.instanceUrl
      ) {
        this.logger.info('Using provided user-token for authentication');
        this.conn = new jsforce.Connection({
          instanceUrl: credentials.instanceUrl,
          accessToken: credentials.accessToken,
          version: this.config.apiVersion || '59.0'
        });
        this.sessionInfo = {
          accessToken: credentials.accessToken,
          instanceUrl: credentials.instanceUrl,
          userId: credentials.userId || null,
          orgId: this.orgId,
          timestamp: new Date().toISOString()
        };
        this.isAuthenticated = true;
        this.lastAuthTime = Date.now();
        return;
      }

      // --- 2) INTEGRATION USER — JWT Bearer Flow ---
      const {
        clientId,
        integrationUser,
        jwtPrivateKey,
        loginUrl: cfgLoginUrl
      } = this.config;

      if (clientId && integrationUser && jwtPrivateKey) {
        this.logger.info('Authenticating via JWT Bearer as integration user', {
          user: integrationUser
        });
        this.conn = new jsforce.Connection({
          oauth2: {
            loginUrl: cfgLoginUrl || 'https://login.salesforce.com',
            clientId,
            privateKey: jwtPrivateKey.trim()
          },
          version: this.config.apiVersion || '59.0'
        });
        const userInfo = await this.conn.jwt.authorize(integrationUser);
        this.sessionInfo = {
          accessToken: this.conn.accessToken,
          instanceUrl: this.conn.instanceUrl,
          orgId: userInfo.organizationId,
          userId: userInfo.id,
          timestamp: new Date().toISOString()
        };
        if (this.cache) {
          await this.cache.setJSON(
            `org:${this.orgId}:sf:session`,
            this.sessionInfo,
            3600
          );
        }
        this.isAuthenticated = true;
        this.lastAuthTime = Date.now();
        return;
      }

      // --- 3) FALLBACK: Cached session or username/password ---
      if (!credentials && this.cache) {
        const cached = await this.cache.getJSON(`org:${this.orgId}:sf:session`);
        if (
          cached &&
          cached.accessToken &&
          cached.instanceUrl
        ) {
          this.logger.info('Reusing cached Salesforce session');
          this.conn = new jsforce.Connection({
            instanceUrl: cached.instanceUrl,
            accessToken: cached.accessToken,
            version: this.config.apiVersion || '59.0'
          });
          try {
            await this.conn.identity();
            this.sessionInfo = cached;
            this.isAuthenticated = true;
            this.lastAuthTime = Date.now();
            return;
          } catch {
            this.logger.info('Cached session invalid, will re-auth');
          }
        }
      }

      // Username/password fallback
      const creds = credentials || this.config;
      if (!creds.username || !creds.password) {
        throw new SalesforceError('Salesforce credentials not provided');
      }
      this.logger.info('Authenticating via username/password', {
        user: creds.username
      });
      this.conn = new jsforce.Connection({
        loginUrl: creds.loginUrl || cfgLoginUrl,
        version: this.config.apiVersion || '59.0'
      });
      const ui = await this.conn.login(creds.username, creds.password);
      this.sessionInfo = {
        accessToken: this.conn.accessToken,
        instanceUrl: this.conn.instanceUrl,
        orgId: ui.organizationId,
        userId: ui.id,
        timestamp: new Date().toISOString()
      };
      if (this.cache) {
        await this.cache.setJSON(
          `org:${this.orgId}:sf:session`,
          this.sessionInfo,
          3600
        );
      }
      this.isAuthenticated = true;
      this.lastAuthTime = Date.now();

    } catch (error) {
      this.logger.error('Salesforce authentication failed:', error);
      this.isAuthenticated = false;
      if (error.errorCode === 'INVALID_LOGIN') {
        throw new SalesforceError('Invalid Salesforce credentials', error);
      } else if (error.errorCode === 'ORG_LOCKED') {
        throw new SalesforceError('Salesforce org is locked', error);
      } else {
        throw new ServiceUnavailableError('Salesforce', error);
      }
    }
  }

  async ensureAuthenticated() {
    if (!this.isAuthenticated) {
      await this.authenticate();
    }
  }

  // --- Your existing methods (query, getRecord, createRecord, updateRecord,
  //     describe, invalidateCache, disconnect) remain unchanged below ---
  
  async query(soql, useCache = true) {
    await this.ensureAuthenticated();
    const queryHash = crypto
      .createHash('md5')
      .update(soql)
      .digest('hex')
      .substring(0, 16);
    const cacheKey = `org:${this.orgId}:sf:query:${queryHash}`;
    if (useCache && this.cache) {
      const cached = await this.cache.getJSON(cacheKey);
      if (cached) {
        this.logger.debug('Query cache hit', { queryHash });
        return cached;
      }
    }
    try {
      this.logger.info('Executing SOQL query', { soql: soql.substring(0, 100) });
      const result = await this.conn.query(soql);
      if (useCache && this.cache && result.records.length > 0) {
        await this.cache.setJSON(cacheKey, result, 300);
      }
      if (this.store) {
        this.store.save('salesforce_queries', {
          orgId: this.orgId,
          soql,
          recordCount: result.totalSize,
          cached: false,
          queryHash
        }).catch(err => {
          this.logger.error('Failed to log query:', err);
        });
      }
      return result;
    } catch (error) {
      this.logger.error('SOQL query failed:', error);
      throw new SalesforceError(`Query failed: ${error.message}`, error);
    }
  }

  async getRecord(type, id, fields = null) {
    await this.ensureAuthenticated();
    const cacheKey = `org:${this.orgId}:sf:record:${type}:${id}`;
    if (this.cache) {
      const cached = await this.cache.getJSON(cacheKey);
      if (cached) {
        this.logger.debug('Record cache hit', { type, id });
        return cached;
      }
    }
    try {
      const record = fields
        ? await this.conn.sobject(type).retrieve(id, fields)
        : await this.conn.sobject(type).retrieve(id);
      if (this.cache) {
        await this.cache.setJSON(cacheKey, record, 600);
      }
      return record;
    } catch (error) {
      if (error.errorCode === 'NOT_FOUND') {
        throw new SalesforceError(`${type} record not found: ${id}`, error);
      }
      throw new SalesforceError(`Failed to retrieve ${type} record`, error);
    }
  }

  async createRecord(type, data) {
    await this.ensureAuthenticated();
    try {
      this.logger.info(`Creating ${type} record`);
      const result = await this.conn.sobject(type).create(data);
      if (!result.success) {
        throw new SalesforceError(`Failed to create ${type} record`, result.errors);
      }
      await this.invalidateCache(type);
      return result;
    } catch (error) {
      this.logger.error(`Failed to create ${type} record:`, error);
      throw new SalesforceError(`Create failed: ${error.message}`, error);
    }
  }

  async updateRecord(type, id, data) {
    await this.ensureAuthenticated();
    try {
      this.logger.info(`Updating ${type} record: ${id}`);
      const result = await this.conn.sobject(type).update({ Id: id, ...data });
      if (!result.success) {
        throw new SalesforceError(`Failed to update ${type} record`, result.errors);
      }
      if (this.cache) {
        await this.cache.del(`org:${this.orgId}:sf:record:${type}:${id}`);
      }
      await this.invalidateCache(type);
      return result;
    } catch (error) {
      this.logger.error(`Failed to update ${type} record:`, error);
      throw new SalesforceError(`Update failed: ${error.message}`, error);
    }
  }

  async describe(type) {
    await this.ensureAuthenticated();
    const cacheKey = `org:${this.orgId}:sf:describe:${type}`;
    if (this.cache) {
      const cached = await this.cache.getJSON(cacheKey);
      if (cached) {
        this.logger.debug('Describe cache hit', { type });
        return cached;
      }
    }
    try {
      const describe = await this.conn.sobject(type).describe();
      if (this.cache) {
        await this.cache.setJSON(cacheKey, describe, 86400);
      }
      return describe;
    } catch (error) {
      this.logger.error(`Failed to describe ${type}:`, error);
      throw new SalesforceError(`Describe failed: ${error.message}`, error);
    }
  }

  async invalidateCache(objectType = null) {
    if (!this.cache) return;
    try {
      if (objectType) {
        const patterns = [
          `org:${this.orgId}:sf:query:*`,
          `org:${this.orgId}:sf:record:${objectType}:*`,
          `org:${this.orgId}:sf:describe:${objectType}`
        ];
        for (const pattern of patterns) {
          const keys = await this.cache.scan(pattern);
          if (keys.length) {
            await this.cache.client.del(...keys);
          }
        }
      } else {
        const keys = await this.cache.scan(`org:${this.orgId}:sf:*`);
        if (keys.length) {
          await this.cache.client.del(...keys);
        }
      }
      this.logger.info('Cache invalidated', { objectType });
    } catch (error) {
      this.logger.error('Failed to invalidate cache:', error);
    }
  }

  async disconnect() {
    if (this.conn) {
      try {
        await this.conn.logout();
        this.logger.info('Disconnected from Salesforce');
      } catch (error) {
        this.logger.error('Error during disconnect:', error);
      }
      this.conn = null;
      this.isAuthenticated = false;
      this.sessionInfo = null;
    }
  }
}
