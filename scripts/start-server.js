// scripts/start-server.js
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import fs from 'fs';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, '..');

// Load environment variables from .env file
dotenv.config({ path: join(rootDir, '.env') });

console.log('🚀 Starting Servient Platform Server...');
console.log(`   HEALTHCARE_MODE = "${process.env.HEALTHCARE_MODE}"`);

// Check if required environment variables are set
// Healthcare mode still needs ArangoDB for registries
const healthcareMode = process.env.HEALTHCARE_MODE === 'true';
const requiredEnvVars = ['ANTHROPIC_API_KEY', 'ARANGO_URL', 'REDIS_URL', 'JWT_SECRET'];

const missingVars = requiredEnvVars.filter(varName => !process.env[varName]);
if (missingVars.length > 0) {
 console.error('❌ Missing required environment variables:');
 missingVars.forEach(varName => console.error(`   - ${varName}`));
 process.exit(1);
}

// Check if database is accessible
async function checkDependencies() {
 console.log('🔍 Checking dependencies...');

 const healthcareMode = process.env.HEALTHCARE_MODE === 'true';

 if (healthcareMode) {
   console.log('🏥 HEALTHCARE MODE - Using ArangoDB + Cosmos Gremlin');

   try {
     // Healthcare mode needs both ArangoDB (for registries) and Cosmos Gremlin (for graph)
     const { ArangoDBOptimizer } = await import('../src/utils/ArangoDBOptimizer.js');
     const { RedisOptimizer } = await import('../src/utils/RedisOptimizer.js');
     const configModule = await import('../config/index.js');
     const config = configModule.default;

     console.log('  🔍 Config check:');
     console.log('    - ArangoDB URL:', config.arango.url);
     console.log('    - Cosmos Gremlin:', process.env.COSMOS_GREMLIN_ENDPOINT || 'ws://localhost:8901/gremlin');
     console.log('    - Redis URL:', config.redis.url);

     const arangoDB = new ArangoDBOptimizer(config.arango);
     const redis = new RedisOptimizer(config.redis);

     // Test ArangoDB connection
     await arangoDB.getStats();
     console.log('  ✅ ArangoDB connection successful');

     // Test Redis connection
     await redis.getStats();
     console.log('  ✅ Redis connection successful');

     // Cosmos connection will be tested by orchestrator at startup
     console.log('  ⏳ Cosmos Gremlin will be tested at startup');

     return true;
   } catch (error) {
     console.error('❌ Dependency check failed:', error.message);
     return false;
   }
 }

 try {
   // Full mode - check ArangoDB and Redis
   const { ArangoDBOptimizer } = await import('../src/utils/ArangoDBOptimizer.js');
   const { RedisOptimizer } = await import('../src/utils/RedisOptimizer.js');
   const configModule = await import('../config/index.js');
   const config = configModule.default;

   console.log('  🔍 Config check:');
   console.log('    - ArangoDB URL:', config.arango.url);
   console.log('    - Redis URL:', config.redis.url);
   console.log('    - Redis host:', config.redis.host);
   console.log('    - Redis port:', config.redis.port);

   const arangoDB = new ArangoDBOptimizer(config.arango);
   const redis = new RedisOptimizer(config.redis);

   // Test ArangoDB connection
   await arangoDB.getStats();
   console.log('  ✅ ArangoDB connection successful');

   // Test Redis connection
   await redis.getStats();
   console.log('  ✅ Redis connection successful');

   return true;
 } catch (error) {
   console.error('❌ Dependency check failed:', error.message);
   console.error('Full error:', error);
   return false;
 }
}

async function startServer() {
 // Skip dependency check in containers since container-init.js already verified everything
 if (process.env.CONTAINER_INIT === 'true') {
   console.log('🐳 Container environment detected - skipping dependency check');
   console.log('   (Dependencies already verified by container initialization)');
 } else {
   const dependenciesOk = await checkDependencies();
   if (!dependenciesOk) {
     console.log('💡 Run "npm run setup" to initialize the database');
     process.exit(1);
   }
 }
 
 console.log('🎯 Starting production server...');
 
 const serverProcess = spawn('node', ['src/index.js'], {
   cwd: rootDir,
   stdio: 'inherit',
   env: {
     ...process.env
     // NODE_ENV comes from environment, not hardcoded
   }
 });
 
 serverProcess.on('error', (error) => {
   console.error('❌ Failed to start server:', error);
   process.exit(1);
 });
 
 serverProcess.on('exit', (code) => {
   console.log(`Server exited with code ${code}`);
   process.exit(code);
 });
 
 // Graceful shutdown
 process.on('SIGINT', () => {
   console.log('\n🛑 Shutting down server...');
   serverProcess.kill('SIGINT');
 });
 
 process.on('SIGTERM', () => {
   console.log('\n🛑 Shutting down server...');
   serverProcess.kill('SIGTERM');
 });
}

startServer();