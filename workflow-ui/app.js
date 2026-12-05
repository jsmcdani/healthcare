// workflow-ui/app.js - Lightweight Express frontend for Workflow-to-Flow conversion
import express from 'express';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import axios from 'axios';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = process.env.WORKFLOW_UI_PORT || 3002;
const SERVIENT_API_URL = process.env.SERVIENT_API_URL || 'http://localhost:3001';

// Middleware
app.use(express.json());
app.use(express.static(join(__dirname, 'public')));
app.set('view engine', 'ejs');
app.set('views', join(__dirname, 'views'));

// API client for Servient platform
const servientApi = axios.create({
  baseURL: `${SERVIENT_API_URL}/api`,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Routes

// Main dashboard page
app.get('/', (req, res) => {
  res.render('dashboard', {
    title: 'Workflow Discovery & Conversion',
    apiUrl: SERVIENT_API_URL
  });
});

// Workflow discovery page
app.get('/discover', (req, res) => {
  res.render('discover', {
    title: 'Discover Workflow Rules',
    apiUrl: SERVIENT_API_URL
  });
});

// Conversion progress page
app.get('/convert', (req, res) => {
  res.render('convert', {
    title: 'Convert to Flows',
    apiUrl: SERVIENT_API_URL
  });
});

// API Routes - Proxy to Servient platform

// Get workflow rules summary
app.get('/api/workflows/summary/:orgId', async (req, res) => {
  try {
    const { orgId } = req.params;
    
    const response = await servientApi.get('/workflows/summary', {
      headers: { 'X-Org-Id': orgId }
    });
    
    res.json(response.data);
  } catch (error) {
    console.error('Failed to get workflow summary:', error.message);
    res.status(error.response?.status || 500).json({
      success: false,
      error: error.message,
      details: error.response?.data
    });
  }
});

// Discover all workflow rules
app.post('/api/workflows/discover', async (req, res) => {
  try {
    const { orgId, options = {} } = req.body;
    
    if (!orgId) {
      return res.status(400).json({
        success: false,
        error: 'Missing required parameter: orgId'
      });
    }
    
    const response = await servientApi.post('/workflows/discover', {
      orgId,
      options
    }, {
      headers: { 'X-Org-Id': orgId }
    });
    
    res.json(response.data);
  } catch (error) {
    console.error('Failed to discover workflows:', error.message);
    res.status(error.response?.status || 500).json({
      success: false,
      error: error.message,
      details: error.response?.data
    });
  }
});

// Get workflow rules by object
app.get('/api/workflows/object/:orgId/:objectApiName', async (req, res) => {
  try {
    const { orgId, objectApiName } = req.params;
    
    const response = await servientApi.get(`/workflows/object/${objectApiName}`, {
      headers: { 'X-Org-Id': orgId }
    });
    
    res.json(response.data);
  } catch (error) {
    console.error('Failed to get workflow rules by object:', error.message);
    res.status(error.response?.status || 500).json({
      success: false,
      error: error.message,
      details: error.response?.data
    });
  }
});

// Convert workflow to Flow (LLM integration)
app.post('/api/workflows/convert-to-flow', async (req, res) => {
  try {
    const { orgId, workflowRuleId, options = {} } = req.body;
    
    if (!orgId || !workflowRuleId) {
      return res.status(400).json({
        success: false,
        error: 'Missing required parameters: orgId, workflowRuleId'
      });
    }
    
    // This will integrate with LLM service for Flow XML generation
    const response = await servientApi.post('/workflows/convert-to-flow', {
      orgId,
      workflowRuleId,
      options
    }, {
      headers: { 'X-Org-Id': orgId }
    });
    
    res.json(response.data);
  } catch (error) {
    console.error('Failed to convert workflow to flow:', error.message);
    res.status(error.response?.status || 500).json({
      success: false,
      error: error.message,
      details: error.response?.data
    });
  }
});

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    servientApiUrl: SERVIENT_API_URL
  });
});

// Error handling middleware
app.use((error, req, res, next) => {
  console.error('Unhandled error:', error);
  res.status(500).json({
    success: false,
    error: 'Internal server error',
    message: error.message
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).render('error', {
    title: 'Page Not Found',
    error: 'The requested page was not found.',
    code: 404
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Workflow Conversion UI running on http://localhost:${PORT}`);
  console.log(`🔗 Connected to Servient API at ${SERVIENT_API_URL}`);
});