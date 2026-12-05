// Minimal demo server to show the AI interface with cache strategy timeline
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(express.json());
app.use(express.static('public'));

// Mock workflow orchestration routes for demo
app.post('/api/workflows/app/start', (req, res) => {
  console.log('🚀 Demo: Starting workflow for', req.body.serviceType);
  
  res.json({
    success: true,
    data: {
      workflowId: `DEMO_${Date.now()}`,
      sessionId: `SESSION_${Date.now()}`,
      workflowType: 'workflowDiscovery',
      totalSteps: 7,
      nextStepIndex: 2,
    currentResponse: {
      requestId: `REQ_${Date.now()}`,
      stepNumber: 1,
      responseType: 'initialization_complete',
      timestamp: new Date().toISOString(),
      agentDisplay: {
        messageType: 'progress',
        content: 'Analysis environment initialized. Beginning workflow rule discovery...',
        showProgress: true
      },
      timelineDisplay: {
        stepTitle: 'Initializing Analysis',
        description: 'Setting up analysis environment and connecting to Salesforce',
        businessContext: `Preparing ${req.body.serviceType} for your Salesforce org`,
        status: 'complete',
        progress: 100,
        metrics: [
          { key: 'services', label: 'Services Initialized', value: '3' },
          { key: 'connections', label: 'Active Connections', value: '1' }
        ],
        serviceCalls: [
          {
            service: 'ValidationService',
            method: 'validateRequest',
            cacheStrategy: 'redis-only',
            cacheLevel: 'global',
            businessMetadata: false,
            ttl: 300,
            cacheHit: false,
            executionTime: 15,
            timestamp: new Date().toISOString()
          }
        ]
      }
    }
    }
  });
});

app.post('/api/workflows/app/continue', (req, res) => {
  const stepNumber = req.body.stepNumber || 2;
  console.log('🔄 Demo: Continuing workflow step', stepNumber);
  
  // Mock different steps with different cache strategies
  const stepData = {
    2: {
      stepTitle: 'Discovering Workflows',
      description: 'Found 15 active workflow rules across 8 objects',
      businessContext: 'These workflow rules are candidates for modern Flow conversion',
      status: 'complete',
      progress: 100,
      metrics: [
        { key: 'workflows', label: 'Workflow Rules', value: '15' },
        { key: 'objects', label: 'Objects Affected', value: '8' }
      ],
      serviceCalls: [
        {
          service: 'WorkflowDiscoveryService',
          method: 'getSummary',
          cacheStrategy: 'local-first',
          cacheLevel: 'org-scoped',
          businessMetadata: true,
          ttl: 3600,
          cacheHit: false,
          executionTime: 245,
          timestamp: new Date().toISOString()
        },
        {
          service: 'ValidationService',
          method: 'validateWorkflowData',
          cacheStrategy: 'redis-only',
          cacheLevel: 'global',
          businessMetadata: false,
          ttl: 300,
          cacheHit: true,
          executionTime: 8,
          timestamp: new Date().toISOString()
        }
      ]
    },
    3: {
      stepTitle: 'Analyzing Complexity',
      description: 'Assessed workflow complexity: 8 simple, 5 moderate, 2 complex',
      businessContext: 'Complexity analysis guides conversion strategy and effort estimation',
      status: 'complete',
      progress: 100,
      metrics: [
        { key: 'simple', label: 'Simple (Before-save)', value: '8' },
        { key: 'moderate', label: 'Moderate (After-save)', value: '5' },
        { key: 'complex', label: 'Complex (Multi-flow)', value: '2' }
      ],
      serviceCalls: [
        {
          service: 'WorkflowDiscoveryService',
          method: 'discoverWorkflowRules',
          cacheStrategy: 'local-first',
          cacheLevel: 'org-scoped',
          businessMetadata: true,
          ttl: 3600,
          cacheHit: true,
          executionTime: 12,
          timestamp: new Date().toISOString()
        },
        {
          service: 'PromptService',
          method: 'generateComplexityAnalysis',
          cacheStrategy: 'redis-only',
          cacheLevel: 'global',
          businessMetadata: false,
          ttl: 300,
          cacheHit: false,
          executionTime: 125,
          timestamp: new Date().toISOString()
        }
      ]
    },
    4: {
      stepTitle: 'Awaiting Your Decision',
      description: 'Analysis complete! Ready to proceed with workflow rule transformation.',
      businessContext: 'I need your input on how to proceed with converting the discovered workflow rules',
      status: 'waiting_input',
      progress: 0,
      serviceCalls: [
        {
          service: 'PromptService',
          method: 'generateDecisionPrompt',
          cacheStrategy: 'redis-only',
          cacheLevel: 'global',
          businessMetadata: false,
          ttl: 300,
          cacheHit: true,
          executionTime: 25,
          timestamp: new Date().toISOString()
        }
      ]
    }
  };
  
  const currentStep = stepData[stepNumber] || stepData[2];
  
  res.json({
    success: true,
    data: {
      workflowId: req.body.workflowId,
      nextStepIndex: stepNumber + 1,
      isComplete: stepNumber >= 7,
    currentResponse: {
      requestId: `REQ_STEP_${stepNumber}_${Date.now()}`,
      stepNumber,
      responseType: stepNumber === 4 ? 'decision_required' : (stepNumber >= 7 ? 'workflow_complete' : 'analysis_progress'),
      timestamp: new Date().toISOString(),
      agentDisplay: {
        messageType: 'progress',
        content: currentStep.description,
        showProgress: stepNumber < 7
      },
      timelineDisplay: currentStep
    }
    }
  });
});

// Original dashboard API endpoints
app.get('/api/workflows/summary', (req, res) => {
  console.log('📊 Demo: Workflow summary requested');
  
  res.json({
    success: true,
    data: {
      totalRules: 15,
      activeRules: 12,
      inactiveRules: 3,
      objectBreakdown: {
        'Account': { total: 5, active: 4, inactive: 1 },
        'Contact': { total: 3, active: 3, inactive: 0 },
        'Opportunity': { total: 4, active: 3, inactive: 1 },
        'Case': { total: 2, active: 1, inactive: 1 },
        'Lead': { total: 1, active: 1, inactive: 0 }
      }
    }
  });
});

app.get('/api/workflows/object/:objectName', (req, res) => {
  const { objectName } = req.params;
  console.log('🔍 Demo: Object details requested for', objectName);
  
  const mockRules = {
    'Account': [
      { id: 'WR001', name: 'Account Validation', fullName: 'Account_Validation', objectApiName: 'Account', active: true, description: 'Validates account data on creation' },
      { id: 'WR002', name: 'Territory Assignment', fullName: 'Account_Territory_Assignment', objectApiName: 'Account', active: true },
      { id: 'WR003', name: 'Credit Check', fullName: 'Account_Credit_Check', objectApiName: 'Account', active: true },
      { id: 'WR004', name: 'Legacy Update', fullName: 'Account_Legacy_Update', objectApiName: 'Account', active: false }
    ],
    'Contact': [
      { id: 'WR005', name: 'Contact Sync', fullName: 'Contact_Sync_Rule', objectApiName: 'Contact', active: true },
      { id: 'WR006', name: 'Email Validation', fullName: 'Contact_Email_Validation', objectApiName: 'Contact', active: true }
    ],
    'Opportunity': [
      { id: 'WR007', name: 'Stage Progression', fullName: 'Opp_Stage_Progression', objectApiName: 'Opportunity', active: true },
      { id: 'WR008', name: 'Amount Validation', fullName: 'Opp_Amount_Validation', objectApiName: 'Opportunity', active: true },
      { id: 'WR009', name: 'Close Date Check', fullName: 'Opp_Close_Date_Check', objectApiName: 'Opportunity', active: false }
    ]
  };
  
  res.json({
    success: true,
    data: mockRules[objectName] || []
  });
});

app.post('/api/workflows/discover', (req, res) => {
  console.log('🔎 Demo: Full workflow discovery requested');
  
  const allRules = [
    { id: 'WR001', name: 'Account Validation', fullName: 'Account_Validation', objectApiName: 'Account', active: true },
    { id: 'WR002', name: 'Territory Assignment', fullName: 'Account_Territory_Assignment', objectApiName: 'Account', active: true },
    { id: 'WR003', name: 'Contact Sync', fullName: 'Contact_Sync_Rule', objectApiName: 'Contact', active: true },
    { id: 'WR004', name: 'Stage Progression', fullName: 'Opp_Stage_Progression', objectApiName: 'Opportunity', active: true },
    { id: 'WR005', name: 'Email Validation', fullName: 'Contact_Email_Validation', objectApiName: 'Contact', active: true }
  ];
  
  res.json({
    success: true,
    data: {
      rules: allRules,
      csv: {
        filename: 'workflow-discovery.csv',
        content: 'ID,Name,Object,Active\nWR001,Account Validation,Account,true\nWR002,Territory Assignment,Account,true'
      }
    }
  });
});

app.post('/api/label-mismatches/analyze', (req, res) => {
  console.log('🏷️ Demo: Label mismatch analysis requested');
  
  res.json({
    success: true,
    data: {
      summary: {
        totalObjectsAnalyzed: 8,
        totalMismatches: 12
      },
      mismatches: [
        {
          objectName: 'Account',
          fieldName: 'BillingAddress',
          actualLabel: 'Billing Address',
          actualApiName: 'BillingStreet',
          expectedApiName: 'BillingAddress',
          severity: 'medium'
        },
        {
          objectName: 'Contact', 
          fieldName: 'MailingAddress',
          actualLabel: 'Mailing Address',
          actualApiName: 'MailingStreet',
          expectedApiName: 'MailingAddress',
          severity: 'high'
        },
        {
          objectName: 'Account',
          fieldName: 'AccountNumber',
          actualLabel: 'Account Number',
          actualApiName: 'AccountNumber',
          expectedApiName: 'AcctNum',
          severity: 'low'
        }
      ]
    }
  });
});

// Decision endpoint
app.post('/api/workflows/app/decision', (req, res) => {
  const { choiceId } = req.body;
  console.log('🎯 Demo: Processing decision:', choiceId);
  
  // Mock decision processing response
  const decisionResponses = {
    'proceed_all': {
      content: "Perfect! I'll start transforming all 15 workflow rules. This will take approximately 2-3 weeks to complete all phases. I'll begin with the 8 simple rules that can be converted to Before-Save Flows.",
      nextAction: "Starting conversion process..."
    },
    'phase_approach': {
      content: "Great choice! Let's start with Phase 1 - converting the 8 simple workflow rules to Before-Save Flows. This should take 2-3 days and will give you immediate benefits.",
      nextAction: "Preparing Phase 1 conversion plan..."
    },
    'consolidate_first': {
      content: "Excellent strategy! Focusing on consolidation will reduce complexity. I'll start with the Account validation rules consolidation - combining 3 workflows into 1 efficient Before-Save Flow.",
      nextAction: "Analyzing consolidation opportunities..."
    },
    'custom_selection': {
      content: "I understand you want to choose specific rules. Let me present the detailed breakdown of all 15 workflow rules so you can make informed selections.",
      nextAction: "Preparing detailed rule analysis..."
    }
  };
  
  const response = decisionResponses[choiceId] || decisionResponses['proceed_all'];
  
  res.json({
    success: true,
    data: {
      workflowId: req.body.workflowId,
      nextStepIndex: 8,
      isComplete: false,
      currentResponse: {
        requestId: `REQ_DECISION_${Date.now()}`,
        stepNumber: 7,
        responseType: 'decision_response',
        timestamp: new Date().toISOString(),
        agentDisplay: {
          messageType: 'decision_response',
          content: response.content,
          showProgress: true
        },
        timelineDisplay: {
          stepTitle: 'Processing Your Decision',
          description: response.nextAction,
          businessContext: `Executing your choice: ${choiceId.replace('_', ' ')}`,
          status: 'in_progress',
          progress: 25,
          serviceCalls: [
            {
              service: 'WorkflowOrchestrationService',
              method: 'processDecision',
              cacheStrategy: 'redis-first',
              cacheLevel: 'session-scoped',
              businessMetadata: false,
              ttl: 1800,
              cacheHit: false,
              executionTime: 89,
              timestamp: new Date().toISOString()
            }
          ]
        }
      }
    }
  });
});

// Serve the AI interfaces
app.get('/ai-interface', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'ai-interface.html'));
});

app.get('/agent-conversation', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'agent-conversation.html'));
});

app.get('/workflow-dashboard.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'workflow-dashboard.html'));
});

app.get('/', (req, res) => {
  res.send(`
    <h1>🤖 Servient AI Interface Demo</h1>
    <p>Interactive Workflow Analysis with Cache Strategy Timeline</p>
    <div style="margin: 20px 0;">
      <h3>Available Interfaces:</h3>
      <div style="margin: 10px 0;">
        <a href="/agent-conversation" target="_blank" style="display: inline-block; padding: 12px 24px; background: #0d6efd; color: white; text-decoration: none; border-radius: 8px; margin-right: 10px;">
          🤖 Agent Conversation (New!)
        </a>
        <span>← Interactive Claude Code-like interface with timeline</span>
      </div>
      <div style="margin: 10px 0;">
        <a href="/workflow-dashboard.html" target="_blank" style="display: inline-block; padding: 12px 24px; background: #28a745; color: white; text-decoration: none; border-radius: 8px; margin-right: 10px;">
          📊 Workflow Dashboard
        </a>
        <span>← Working dashboard from yesterday</span>
      </div>
      <div style="margin: 10px 0;">
        <a href="/ai-interface" target="_blank" style="display: inline-block; padding: 12px 24px; background: #6c757d; color: white; text-decoration: none; border-radius: 8px; margin-right: 10px;">
          📊 Timeline Only
        </a>
        <span>← Timeline-focused interface</span>
      </div>
    </div>
    <div style="margin-top: 30px; padding: 15px; background: #f8f9fa; border-radius: 8px;">
      <h4>✨ Features:</h4>
      <ul>
        <li><strong>Interactive Conversational AI</strong> - Like Claude Code interface</li>
        <li><strong>Real-time Timeline</strong> - Shows workflow progress on left</li>
        <li><strong>Decision-Making</strong> - AI presents options and processes choices</li>
        <li><strong>Cache Strategy Visualization</strong> - See service calls and cache performance</li>
        <li><strong>Workflow Rule Analysis</strong> - Complete workflow transformation recommendations</li>
      </ul>
    </div>
  `);
});

app.listen(PORT, () => {
  console.log(`🚀 Demo server running at http://localhost:${PORT}`);
  console.log(`🤖 AI Interface: http://localhost:${PORT}/ai-interface`);
  console.log(`📊 Features: Cache Strategy Timeline, Workflow Analysis, Service Call Tracking`);
});