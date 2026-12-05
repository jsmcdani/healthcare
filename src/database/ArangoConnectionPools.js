/**
 * ArangoConnectionPools - Dual connection pool manager for ArangoDB
 *
 * Separates user-facing operations from batch/ingestion operations
 * to prevent connection pool starvation during heavy ingestion.
 *
 * Pools:
 * - primary: User-facing ops (login, auth, queries) - low latency, limited connections
 * - batch: Ingestion/background jobs - can queue, higher throughput
 */
import { Database } from 'arangojs';
import { Logger } from '../utils/logger.js';

export class ArangoConnectionPools {
  constructor(config = {}) {
    this.logger = new Logger('ArangoConnectionPools');
    this.config = config;

    // Connection settings
    this.url = config.url || process.env.ARANGO_URL || 'http://localhost:8529';
    this.database = config.database || process.env.ARANGO_DATABASE || 'servient';
    this.auth = {
      username: config.username || process.env.ARANGO_USERNAME || 'root',
      password: config.password || process.env.ARANGO_PASSWORD
    };

    // Pool configurations
    this.primaryPoolConfig = {
      maxSockets: config.primaryMaxSockets || 10,  // Limited for fast response
      keepAlive: true,
      keepAliveMsecs: 30000,
      timeout: 30000  // 30s timeout for user queries
    };

    this.batchPoolConfig = {
      maxSockets: config.batchMaxSockets || 5,  // Fewer sockets, can queue
      keepAlive: true,
      keepAliveMsecs: 60000,
      timeout: 300000  // 5 min timeout for batch operations
    };

    this.primary = null;
    this.batch = null;
    this.initialized = false;
  }

  /**
   * Initialize both connection pools
   */
  async initialize() {
    if (this.initialized) return;

    this.logger.info('Initializing ArangoDB connection pools', {
      url: this.url,
      database: this.database,
      primaryMaxSockets: this.primaryPoolConfig.maxSockets,
      batchMaxSockets: this.batchPoolConfig.maxSockets
    });

    // Primary pool - for user-facing operations
    this.primary = new Database({
      url: this.url,
      databaseName: this.database,
      auth: this.auth,
      agentOptions: this.primaryPoolConfig,
      precaptureStackTraces: false  // Performance optimization
    });

    // Batch pool - for ingestion and background jobs
    this.batch = new Database({
      url: this.url,
      databaseName: this.database,
      auth: this.auth,
      agentOptions: this.batchPoolConfig,
      precaptureStackTraces: false
    });

    // Verify connections
    try {
      await this.primary.version();
      this.logger.info('Primary pool connected');
    } catch (error) {
      this.logger.error('Primary pool connection failed', { error: error.message });
      throw error;
    }

    try {
      await this.batch.version();
      this.logger.info('Batch pool connected');
    } catch (error) {
      this.logger.error('Batch pool connection failed', { error: error.message });
      throw error;
    }

    this.initialized = true;
    this.logger.info('ArangoDB connection pools initialized');
  }

  /**
   * Get primary pool (for user-facing operations)
   * Use for: login, auth, API queries, real-time lookups
   */
  getPrimary() {
    if (!this.initialized) {
      throw new Error('Connection pools not initialized. Call initialize() first.');
    }
    return this.primary;
  }

  /**
   * Get batch pool (for background/ingestion operations)
   * Use for: metadata ingestion, nightly jobs, bulk operations
   */
  getBatch() {
    if (!this.initialized) {
      throw new Error('Connection pools not initialized. Call initialize() first.');
    }
    return this.batch;
  }

  /**
   * Get the appropriate pool based on operation type
   * @param {string} operationType - 'primary' | 'batch' | 'user' | 'ingestion'
   */
  getPool(operationType = 'primary') {
    const batchTypes = ['batch', 'ingestion', 'background', 'bulk'];
    if (batchTypes.includes(operationType.toLowerCase())) {
      return this.getBatch();
    }
    return this.getPrimary();
  }

  /**
   * Get pool status for monitoring
   */
  getStatus() {
    return {
      initialized: this.initialized,
      pools: {
        primary: {
          configured: !!this.primary,
          maxSockets: this.primaryPoolConfig.maxSockets,
          timeout: this.primaryPoolConfig.timeout
        },
        batch: {
          configured: !!this.batch,
          maxSockets: this.batchPoolConfig.maxSockets,
          timeout: this.batchPoolConfig.timeout
        }
      }
    };
  }

  /**
   * Close all connections
   */
  async close() {
    this.logger.info('Closing ArangoDB connection pools');

    if (this.primary) {
      this.primary.close();
      this.primary = null;
    }

    if (this.batch) {
      this.batch.close();
      this.batch = null;
    }

    this.initialized = false;
  }
}

// Singleton instance for shared access
let poolsInstance = null;

export function getArangoPoolsInstance(config) {
  if (!poolsInstance) {
    poolsInstance = new ArangoConnectionPools(config);
  }
  return poolsInstance;
}

export default ArangoConnectionPools;
