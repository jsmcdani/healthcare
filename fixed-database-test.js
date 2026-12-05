// fixed-database-test.js - Fix Redis client creation
import express from 'express';
import config from './src/utils/config.js';
import { Logger } from './src/utils/logger.js';

const logger = new Logger('FixedDatabaseTestServer');
const app = express();

app.use(express.json());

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

// Test Redis connection with proper client creation
async function testRedis() {
  try {
    logger.info('Testing Redis connection...');
    
    // Import Redis and create client properly
    const { Redis } = await import('ioredis');
    const redisClient = new Redis(config.redis.url || 'redis://localhost:6379');
    
    // Test the connection
    const pong = await redisClient.ping();
    logger.info(`Redis ping response: ${pong}`);
    
    // Now create CacheManager with the working client
    const { CacheManager } = await import('./src/cache/cache-manager.js');
    const cache = new CacheManager(redisClient, config.redis);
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

// Health endpoint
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
    message: 'Fixed Database Test Server running',
    databases: {
      arangodb: arangoStatus,
      redis: redisStatus
    },
    timestamp: new Date().toISOString()
  });
});

const port = config.port || 3001;

async function start() {
  logger.info('🔍 Testing database connections with proper clients...');
  
  const storage = await testArangoDB();
  const cache = await testRedis();
  
  app.listen(port, () => {
    logger.info(`🚀 Fixed Database Test Server running on port ${port}`);
    logger.info(`🔗 Health: http://localhost:${port}/health`);
    logger.info(`📊 ArangoDB: ${arangoStatus}`);
    logger.info(`⚡ Redis: ${redisStatus}`);
    console.log(`Server running at http://localhost:${port}`);
  });
}

start();
