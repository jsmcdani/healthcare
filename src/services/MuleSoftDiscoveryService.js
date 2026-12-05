// src/services/MuleSoftDiscoveryService.js
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import axios from 'axios';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export class MuleSoftDiscoveryService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('MuleSoftDiscoveryService');
    this.cache = orchestrator.cache;
    this.store = orchestrator.store;

    // MuleSoft API endpoints
    this.endpoints = {
      exchange: 'https://anypoint.mulesoft.com/exchange/api/v2',
      apiManager: 'https://anypoint.mulesoft.com/apimanager/api/v1',
      runtimeManager: 'https://anypoint.mulesoft.com/hybrid/api/v2',
      cloudhub: 'https://anypoint.mulesoft.com/cloudhub/api/v2',
      designCenter: 'https://anypoint.mulesoft.com/designcenter/api/v1',
      platform: 'https://anypoint.mulesoft.com/accounts/api'
    };

    // Cache configuration
    this.cacheTTL = {
      apis: 3600,        // 1 hour for API listings
      applications: 1800, // 30 minutes for app status
      flows: 3600,       // 1 hour for flow definitions
      assets: 7200       // 2 hours for Exchange assets
    };
  }

  async initialize() {
    this.logger.info('Initializing MuleSoft Discovery Service');

    // Load credentials from environment - REQUIRED for security
    this.credentials = {
      username: process.env.MULESOFT_USERNAME,
      password: process.env.MULESOFT_PASSWORD,
      clientId: process.env.MULESOFT_CLIENT_ID,
      clientSecret: process.env.MULESOFT_CLIENT_SECRET,
      orgId: process.env.MULESOFT_ORG_ID || 'default',
      envId: process.env.MULESOFT_ENV_ID || 'default'
    };

    // Validate required credentials
    const requiredCreds = ['username', 'password', 'clientId', 'clientSecret'];
    const missingCreds = requiredCreds.filter(cred => !this.credentials[cred]);

    if (missingCreds.length > 0) {
      throw new AppError(`Missing required MuleSoft credentials: ${missingCreds.join(', ')}`, 500);
    }
  }

  /**
   * Authenticate with MuleSoft Anypoint Platform
   */
  async authenticate() {
    const cacheKey = 'mulesoft:auth:token';

    // Check cache for existing token
    const cachedToken = await this.cache?.get(cacheKey);
    if (cachedToken) {
      return JSON.parse(cachedToken);
    }

    try {
      const response = await axios.post(`${this.endpoints.platform}/login`, {
        username: this.credentials.username,
        password: this.credentials.password
      });

      const authData = {
        token: response.data.access_token,
        orgId: response.data.organization?.id || this.credentials.orgId,
        envId: response.data.environment?.id || this.credentials.envId
      };

      // Cache for 55 minutes (tokens typically last 60 minutes)
      await this.cache?.set(cacheKey, JSON.stringify(authData), 3300);

      return authData;
    } catch (error) {
      this.logger.error('Authentication failed', error);
      throw new AppError('MuleSoft authentication failed', 401);
    }
  }

  /**
   * Discover all available APIs in the organization
   */
  async discoverAPIs(options = {}) {
    const cacheKey = `mulesoft:apis:${this.credentials.orgId}`;

    // Check cache
    const cached = await this.cache?.get(cacheKey);
    if (cached && !options.forceRefresh) {
      return JSON.parse(cached);
    }

    try {
      // Use Anypoint CLI for comprehensive discovery
      const { stdout } = await execAsync(
        `anypoint-cli api-mgr api list --username "${this.credentials.username}" --password "${this.credentials.password}"`
      );

      // Parse the tabular output (no JSON support for this command)
      const lines = stdout.trim().split('\n');
      if (lines.length <= 1) {
        // No APIs found, return empty array
        const emptyResult = [];

        // Cache empty results
        await this.cache?.set(cacheKey, JSON.stringify(emptyResult), this.cacheTTL.apis);

        return emptyResult;
      }

      // Skip header line and parse data
      const apis = [];
      for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line) {
          const parts = line.split('\t').map(p => p.trim());
          if (parts.length >= 6) {
            apis.push({
              assetId: parts[0] || '',
              instanceId: parts[1] || '',
              assetVersion: parts[2] || '',
              name: parts[3] || '',
              productVersion: parts[4] || '',
              instanceLabel: parts[5] || '',
              deprecated: (parts[6] || '').toLowerCase() === 'true',
              public: (parts[7] || '').toLowerCase() === 'true'
            });
          }
        }
      }

      // Add discovery timestamp to each API
      const enrichedAPIs = apis.map(api => ({
        ...api,
        discoveredAt: new Date().toISOString()
      }));

      // Cache results
      await this.cache?.set(cacheKey, JSON.stringify(enrichedAPIs), this.cacheTTL.apis);

      // Store in database for historical tracking
      if (this.store) {
        await this.store.saveOrgDocument(this.credentials.orgId, 'mulesoft_apis', {
          apis: enrichedAPIs,
          discoveredAt: new Date().toISOString(),
          count: enrichedAPIs.length
        });
      }

      return enrichedAPIs;
    } catch (error) {
      this.logger.error('API discovery failed', error);
      throw new AppError('Failed to discover MuleSoft APIs', 500);
    }
  }

  /**
   * Discover deployed applications and their flows
   */
  async discoverApplications(options = {}) {
    const cacheKey = `mulesoft:applications:${this.credentials.orgId}`;

    const cached = await this.cache?.get(cacheKey);
    if (cached && !options.forceRefresh) {
      return JSON.parse(cached);
    }

    try {
      // Discover runtime applications
      const { stdout: runtimeApps } = await execAsync(
        `anypoint-cli runtime-mgr application list --username "${this.credentials.username}" --password "${this.credentials.password}"`
      );

      // Parse runtime applications
      const runtimeAppsList = this.parseApplicationOutput(runtimeApps);

      // Note: CloudHub discovery requires different approach - skipping for now
      const applications = {
        runtime: runtimeAppsList,
        cloudhub: [], // Will implement later
        total: runtimeAppsList.length
      };

      applications.total = applications.runtime.length + applications.cloudhub.length;

      // Get flow details for each application
      for (const app of applications.runtime) {
        app.flows = await this.discoverApplicationFlows(app.name);
      }

      // Cache and store
      await this.cache?.set(cacheKey, JSON.stringify(applications), this.cacheTTL.applications);

      if (this.store) {
        await this.store.saveOrgDocument(this.credentials.orgId, 'mulesoft_applications', {
          ...applications,
          discoveredAt: new Date().toISOString()
        });
      }

      return applications;
    } catch (error) {
      this.logger.error('Application discovery failed', error);
      throw new AppError('Failed to discover MuleSoft applications', 500);
    }
  }

  /**
   * Parse application output from Anypoint CLI
   */
  parseApplicationOutput(output) {
    const lines = output.trim().split('\n');
    if (lines.length <= 1) {
      return []; // No applications found
    }

    const applications = [];
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line) {
        const parts = line.split('\t').map(p => p.trim());
        if (parts.length >= 5) {
          applications.push({
            name: parts[0],
            status: parts[1],
            target: parts[2],
            updated: parts[3],
            appId: parts[4]
          });
        }
      }
    }
    return applications;
  }

  /**
   * Parse Exchange asset output from Anypoint CLI
   */
  parseExchangeOutput(output) {
    const lines = output.trim().split('\n');
    if (lines.length <= 1) {
      return []; // No assets found
    }

    const assets = [];
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line && !line.startsWith('GroupID')) { // Skip potential double headers
        const parts = line.split('\t').map(p => p.trim());
        if (parts.length >= 5) {
          assets.push({
            groupId: parts[0],
            assetId: parts[1],
            version: parts[2],
            name: parts[3],
            type: parts[4],
            changed: parts[5]
          });
        }
      }
    }
    return assets;
  }

  /**
   * Discover flows within a specific application
   */
  async discoverApplicationFlows(appName) {
    try {
      const { stdout } = await execAsync(
        `anypoint-cli runtime-mgr application describe "${appName}" --username "${this.credentials.username}" --password "${this.credentials.password}" --output json`
      );

      const appDetails = JSON.parse(stdout);

      // Extract flow information from application metadata
      return {
        flows: appDetails.flows || [],
        schedulers: appDetails.schedulers || [],
        endpoints: appDetails.endpoints || [],
        status: appDetails.status
      };
    } catch (error) {
      this.logger.warn(`Could not get flows for application ${appName}`, error);
      return { flows: [], schedulers: [], endpoints: [] };
    }
  }

  /**
   * Discover Exchange assets (connectors, templates, APIs)
   */
  async discoverExchangeAssets(options = {}) {
    const cacheKey = `mulesoft:exchange:${options.type || 'all'}`;

    const cached = await this.cache?.get(cacheKey);
    if (cached && !options.forceRefresh) {
      return JSON.parse(cached);
    }

    try {
      const typeFilter = options.type ? `--type ${options.type}` : '';
      const { stdout } = await execAsync(
        `anypoint-cli exchange asset list ${typeFilter} --username "${this.credentials.username}" --password "${this.credentials.password}"`
      );

      const assets = this.parseExchangeOutput(stdout);

      // Categorize assets by type
      const categorizedAssets = {
        apis: assets.filter(a => a.type === 'rest-api' || a.type === 'soap-api'),
        connectors: assets.filter(a => a.type === 'extension' || a.type === 'connector'),
        templates: assets.filter(a => a.type === 'template'),
        examples: assets.filter(a => a.type === 'example'),
        total: assets.length,
        discoveredAt: new Date().toISOString()
      };

      await this.cache?.set(cacheKey, JSON.stringify(categorizedAssets), this.cacheTTL.assets);

      return categorizedAssets;
    } catch (error) {
      this.logger.error('Exchange discovery failed', error);
      throw new AppError('Failed to discover Exchange assets', 500);
    }
  }

  /**
   * Get detailed API specification (RAML/OAS) for a specific API
   */
  async getAPISpecification(apiId) {
    try {
      const { stdout } = await execAsync(
        `anypoint-cli api-mgr api describe "${apiId}" --username "${this.credentials.username}" --password "${this.credentials.password}" --output json`
      );

      const apiDetails = JSON.parse(stdout);

      // Download the actual specification if available
      if (apiDetails.assetId) {
        const spec = await this.downloadAssetSpecification(apiDetails.assetId, apiDetails.version);
        return {
          ...apiDetails,
          specification: spec,
          format: spec.includes('#%RAML') ? 'RAML' : 'OpenAPI'
        };
      }

      return apiDetails;
    } catch (error) {
      this.logger.error(`Failed to get API specification for ${apiId}`, error);
      throw new AppError('Failed to get API specification', 500);
    }
  }

  /**
   * Download asset specification from Exchange
   */
  async downloadAssetSpecification(assetId, version) {
    try {
      const { stdout } = await execAsync(
        `anypoint-cli exchange asset download "${assetId}" "${version}" --username "${this.credentials.username}" --password "${this.credentials.password}"`
      );

      return stdout;
    } catch (error) {
      this.logger.warn(`Could not download specification for ${assetId}`, error);
      return null;
    }
  }

  /**
   * Discover DataGraph unified schemas
   */
  async discoverDataGraphSchemas() {
    const auth = await this.authenticate();

    try {
      const response = await axios.get(
        `https://anypoint.mulesoft.com/datagraph/api/v1/organizations/${auth.orgId}/schemas`,
        {
          headers: {
            'Authorization': `Bearer ${auth.token}`
          }
        }
      );

      return response.data;
    } catch (error) {
      this.logger.warn('DataGraph discovery not available', error);
      return { schemas: [], available: false };
    }
  }

  /**
   * Generate integration recommendations based on discovered assets
   */
  async generateIntegrationRecommendations(salesforceObjects) {
    const discoveries = await Promise.all([
      this.discoverAPIs(),
      this.discoverApplications(),
      this.discoverExchangeAssets()
    ]);

    const [apis, applications, assets] = discoveries;

    const recommendations = {
      existingIntegrations: [],
      availableConnectors: [],
      suggestedPatterns: [],
      reuseOpportunities: []
    };

    // Find existing Salesforce integrations
    for (const api of apis) {
      if (api.name?.toLowerCase().includes('salesforce') ||
          api.description?.toLowerCase().includes('salesforce')) {
        recommendations.existingIntegrations.push({
          type: 'API',
          name: api.name,
          id: api.instanceId,
          url: api.endpoint
        });
      }
    }

    // Find Salesforce connectors
    const sfConnectors = assets.connectors.filter(c =>
      c.name?.toLowerCase().includes('salesforce') ||
      c.AssetID?.includes('salesforce')
    );
    recommendations.availableConnectors = sfConnectors;

    // Analyze patterns from existing flows
    for (const app of applications.runtime) {
      if (app.flows?.length > 0) {
        for (const flow of app.flows) {
          if (salesforceObjects.some(obj =>
            flow.name?.includes(obj) ||
            flow.description?.includes(obj))) {
            recommendations.reuseOpportunities.push({
              application: app.name,
              flow: flow.name,
              relevantTo: salesforceObjects.filter(obj =>
                flow.name?.includes(obj) || flow.description?.includes(obj))
            });
          }
        }
      }
    }

    // Suggest patterns based on what's available
    if (sfConnectors.length > 0) {
      recommendations.suggestedPatterns.push({
        pattern: 'System API',
        description: 'Use existing Salesforce connector for direct object access',
        connectors: sfConnectors.map(c => c.name)
      });
    }

    if (recommendations.existingIntegrations.length > 0) {
      recommendations.suggestedPatterns.push({
        pattern: 'Process API',
        description: 'Build on top of existing System APIs',
        apis: recommendations.existingIntegrations.map(i => i.name)
      });
    }

    return recommendations;
  }

  /**
   * Comprehensive discovery of entire MuleSoft landscape
   */
  async discoverAll(options = {}) {
    this.logger.info('Starting comprehensive MuleSoft discovery');

    const startTime = Date.now();
    const results = {};

    try {
      // Run discoveries in parallel where possible
      const [apis, applications, exchangeAssets] = await Promise.all([
        this.discoverAPIs(options).catch(e => {
          this.logger.warn('API discovery failed', e);
          return { error: e.message, apis: [] };
        }),
        this.discoverApplications(options).catch(e => {
          this.logger.warn('Application discovery failed', e);
          return { error: e.message, applications: [] };
        }),
        this.discoverExchangeAssets(options).catch(e => {
          this.logger.warn('Exchange discovery failed', e);
          return { error: e.message, assets: [] };
        })
      ]);

      results.apis = apis;
      results.applications = applications;
      results.exchange = exchangeAssets;
      results.dataGraph = await this.discoverDataGraphSchemas().catch(e => ({ error: e.message }));

      // Generate summary
      results.summary = {
        totalAPIs: apis.length || 0,
        totalApplications: applications.total || 0,
        totalAssets: exchangeAssets.total || 0,
        discoveryTime: Date.now() - startTime,
        discoveredAt: new Date().toISOString()
      };

      // Store complete discovery results
      if (this.store) {
        await this.store.saveOrgDocument(this.credentials.orgId, 'mulesoft_discovery_complete', results);
      }

      this.logger.info('MuleSoft discovery completed', results.summary);

      return results;
    } catch (error) {
      this.logger.error('Comprehensive discovery failed', error);
      throw new AppError('Failed to complete MuleSoft discovery', 500);
    }
  }
}

export default MuleSoftDiscoveryService;