// database-test-server.js - Add database connections
import express from 'express';
import config from './src/utils/config.js';
import { Logger } from './src/utils/logger.js';

const logger = new Logger('DatabaseTestServer');
const app = express();

app.use(express.json());

// Test database connections
let arangoStatus = 'not tested';
let redisStatus = 'not tested';

// Test ArangoDB connection
async function testArangoDB() {
  try {
    logger.info('Testing ArangoDB connection...');
    const { MultiOrgArangoStore } = await import('./src/storage/arango-multi-org.js');
    const storage = new MultiOrgArangoStore(config.arango);
    await storage.initialize();
    arangoStatus = 'connected';
    logger.info('✅ ArangoDB connected successfully');
    return storage;
  } catch (error) {
    arangoStatus = `failed: ${error.message}`;
    logger.error('❌ ArangoDB connection failed:', error.message);
    return null;
  }
}

// Test Redis connection
async function testRedis() {
  try {
    logger.info('Testing Redis connection...');
    const { CacheManager } = await import('./src/cache/cache-manager.js');
    const cache = new CacheManager(config.redis);
    await cache.initialize();
    redisStatus = 'connected';
    logger.info('✅ Redis connected successfully');
    return cache;
  } catch (error) {
    redisStatus = `failed: ${error.message}`;
    logger.error('❌ Redis connection failed:', error.message);
    return null;
  }
}

// Enhanced health endpoint with database status
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    databases: {
      arangodb: arangoStatus,
      redis: redisStatus
    },
    config: {
      port: config.port,
      environment: config.environment
    }
  });
});

app.get('/api/status', (req, res) => {
  res.json({
    success: true,
    message: 'Database Test Server running',
    databases: {
      arangodb: arangoStatus,
      redis: redisStatus
    },
    timestamp: new Date().toISOString()
  });
});

const port = config.port || 3001;

async function start() {
  // Test databases first
  logger.info('🔍 Testing database connections...');
  
  const storage = await testArangoDB();
  const cache = await testRedis();
  
  // Start server regardless of database status (for debugging)
  app.listen(port, () => {
    logger.info(`🚀 Database Test Server running on port ${port}`);
    logger.info(`🔗 Health: http://localhost:${port}/health`);
    logger.info(`📊 ArangoDB: ${arangoStatus}`);
    logger.info(`⚡ Redis: ${redisStatus}`);
    console.log(`Server running at http://localhost:${port}`);
  });
}

start();
