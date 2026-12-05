#!/usr/bin/env node

import { execSync } from 'child_process';
import { platform } from 'os';

console.log('🛑 Stopping Servient Platform servers...');

try {
  if (platform() === 'win32') {
    // Windows - find and kill node processes on ports 3001, 3002, 3003
    const ports = [3001, 3002, 3003];
    
    for (const port of ports) {
      try {
        const result = execSync(`netstat -ano | findstr :${port}`, { encoding: 'utf8' });
        if (result.trim()) {
          const lines = result.trim().split('\n');
          for (const line of lines) {
            const parts = line.trim().split(/\s+/);
            const pid = parts[parts.length - 1];
            if (pid && !isNaN(pid)) {
              console.log(`🔴 Stopping process on port ${port} (PID: ${pid})`);
              execSync(`taskkill //PID ${pid} //F`, { stdio: 'ignore' });
            }
          }
        }
      } catch (error) {
        // Port not in use, continue
      }
    }
    
    // Also kill any node processes with "servient" in the command line
    try {
      execSync('taskkill //F //IM node.exe //FI "WINDOWTITLE eq Servient*"', { stdio: 'ignore' });
    } catch (error) {
      // No matching processes
    }
    
  } else {
    // Unix/Linux/Mac
    const ports = [3001, 3002, 3003];
    
    for (const port of ports) {
      try {
        const pid = execSync(`lsof -ti:${port}`, { encoding: 'utf8' }).trim();
        if (pid) {
          console.log(`🔴 Stopping process on port ${port} (PID: ${pid})`);
          execSync(`kill -9 ${pid}`);
        }
      } catch (error) {
        // Port not in use, continue
      }
    }
  }
  
  console.log('✅ Server stopped successfully');
  
} catch (error) {
  console.error('❌ Error stopping server:', error.message);
  process.exit(1);
}