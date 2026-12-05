// minimal-server.js - Let's get the basics working first
import express from 'express';
import config from './src/utils/config.js';
import { Logger } from './src/utils/logger.js';

const logger = new Logger('MinimalServer');
const app = express();

// Basic middleware
app.use(express.json());

// Simple health endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    config: {
      port: config.port,
      environment: config.environment
    }
  });
});

// Basic API endpoint
app.get('/api/status', (req, res) => {
  res.json({
    success: true,
    message: 'Servient Platform API is running',
    timestamp: new Date().toISOString()
  });
});

const port = config.port || 3001;

app.listen(port, () => {
  logger.info(`🚀 Minimal Servient running on port ${port}`);
  logger.info(`🔗 Health: http://localhost:${port}/health`);
  logger.info(`🔗 API: http://localhost:${port}/api/status`);
  console.log(`Server running at http://localhost:${port}`);
});
