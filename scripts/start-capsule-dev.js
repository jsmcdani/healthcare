// scripts/start-capsule-dev.js
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, '..');

const DEFAULT_PORT = process.env.CAPSULE_DEV_PORT || '4100';
const DEFAULT_PREFIX = 'feature4100';

console.log('🚀 Starting dedicated capsule dev server...');

let serverProcess = null;

function buildEnv() {
  const env = {
    ...process.env,
    NODE_ENV: 'development',
    DEBUG: process.env.DEBUG || 'servient:*',
    CAPSULE_DEV_INSTANCE: 'true',
  };

  if (!env.ENABLE_PREREQUEST_DECOMPOSITION) {
    env.ENABLE_PREREQUEST_DECOMPOSITION = 'true';
  }

  if (!env.PORT) {
    env.PORT = DEFAULT_PORT;
  }

  if (!env.CAPSULE_CACHE_PREFIX) {
    env.CAPSULE_CACHE_PREFIX = `${DEFAULT_PREFIX}-${env.PORT}`;
  }

  if (!env.CAPSULE_INSTANCE_LABEL) {
    env.CAPSULE_INSTANCE_LABEL = `capsule-dev-${env.PORT}`;
  }

  if (!env.LLM_TIMEOUT) {
    env.LLM_TIMEOUT = '150000';
  }

  return env;
}

async function startCapsuleDevServer() {
  const env = buildEnv();

  console.log(
    `⚙️  Capsule dev instance booting on port ${env.PORT} with cache prefix ${env.CAPSULE_CACHE_PREFIX}`
  );

  serverProcess = spawn('node', ['--inspect', 'src/index.js'], {
    cwd: rootDir,
    stdio: 'inherit',
    env,
  });

  serverProcess.on('error', (error) => {
    console.error('❌ Failed to start capsule dev server:', error);
  });

  serverProcess.on('exit', (code) => {
    console.log(`🛑 Capsule dev server exited with code ${code}`);
  });
}

startCapsuleDevServer();

process.on('SIGINT', () => {
  console.log('\n🧹 Shutting down capsule dev server...');
  if (serverProcess) {
    serverProcess.kill('SIGINT');
  }
  process.exit(0);
});
