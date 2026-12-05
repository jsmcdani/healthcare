// scripts/start-dev.js
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, '..');

console.log('🚀 Starting Servient Platform Development Server...');

let serverProcess = null;

async function startDevServer() {
  console.log('🎯 Starting development server with existing codebase...');
  
  serverProcess = spawn('node', ['--inspect', 'src/index.js'], {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'development',
      DEBUG: 'servient:*'
    }
  });
  
  serverProcess.on('error', (error) => {
    console.error('❌ Failed to start dev server:', error);
  });
  
  serverProcess.on('exit', (code) => {
    console.log(`🔄 Server exited with code ${code}`);
  });
}

startDevServer();

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n🛑 Shutting down dev server...');
  if (serverProcess) {
    serverProcess.kill('SIGINT');
  }
  process.exit(0);
});
