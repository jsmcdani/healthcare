// simple-server.js - Simple server to test SalesforceService authentication
import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import { SalesforceService } from './src/services/SalesforceService.js';
import config from './src/utils/config.js';

// Load environment variables
dotenv.config();

const app = express();
const port = 3001;

// Basic middleware
app.use(cors());
app.use(express.json());

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    config: {
      salesforceCredentials: {
        username: config.salesforce.username ? 'SET' : 'NOT SET',
        password: config.salesforce.password ? 'SET' : 'NOT SET',
        clientId: config.salesforce.clientId ? 'SET' : 'NOT SET',
        clientSecret: config.salesforce.clientSecret ? 'SET' : 'NOT SET'
      }
    }
  });
});

// Initialize SalesforceService
let salesforceService;

async function initializeSalesforce() {
  console.log('🔧 Initializing SalesforceService...');
  console.log('📋 Config check:');
  console.log('  - Login URL:', config.salesforce.loginUrl);
  console.log('  - Username:', config.salesforce.username ? 'SET' : 'NOT SET');
  console.log('  - Password:', config.salesforce.password ? 'SET' : 'NOT SET');
  console.log('  - Client ID:', config.salesforce.clientId ? 'SET' : 'NOT SET');
  console.log('  - Client Secret:', config.salesforce.clientSecret ? 'SET' : 'NOT SET');
  
  salesforceService = new SalesforceService(config.salesforce);
  await salesforceService.initialize();
  console.log('✅ SalesforceService initialized');
}

// Test endpoint for SalesforceService
app.get('/api/test/salesforce', async (req, res) => {
  try {
    if (!salesforceService) {
      return res.status(500).json({ error: 'SalesforceService not initialized' });
    }
    
    // Test with the working org ID
    const orgId = '00D5j00000A6eX6EAJ';
    const salesforceContext = { orgId };
    
    console.log(`🧪 Testing Salesforce authentication for org: ${orgId}`);
    
    // Test describe call
    const describeResult = await salesforceService.describe('Account', salesforceContext);
    
    res.json({
      success: true,
      message: 'SalesforceService authentication successful!',
      data: {
        objectName: describeResult.name,
        label: describeResult.label,
        fieldCount: describeResult.fields?.length || 0,
        recordTypeCount: describeResult.recordTypeInfos?.length || 0
      }
    });
    
  } catch (error) {
    console.error('❌ Salesforce test failed:', error);
    res.status(500).json({
      success: false,
      error: error.message,
      details: error.stack?.split('\n')[0]
    });
  }
});

// Start server
async function startServer() {
  try {
    console.log('🚀 Starting simple Servient test server...');
    
    // Initialize SalesforceService
    await initializeSalesforce();
    
    app.listen(port, () => {
      console.log(`
=========================================
🚀 Simple Servient Test Server
-----------------------------------------
🔌 Port:        ${port}
🌐 Health:      http://localhost:${port}/health
🧪 SF Test:     http://localhost:${port}/api/test/salesforce
⏱️  Started:     ${new Date().toISOString()}
=========================================
      `);
    });
    
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

startServer();