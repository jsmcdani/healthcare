// Test Cases for Interactive Workflow App
// These test the complete flow: AI Interface → API Routes → WorkflowOrchestrationService → WorkflowDiscoveryService

const TEST_CASES = {
  // Test Case 1: Basic Workflow Discovery Flow
  basicWorkflowDiscovery: {
    name: "Basic Workflow Discovery",
    description: "Test complete workflow discovery flow from start to finish",
    steps: [
      {
        step: 1,
        action: "Start workflow",
        endpoint: "/api/workflows/app/start",
        payload: {
          serviceType: "WorkflowDiscoveryService",
          userInput: "I want to analyze my workflow rules for Flow conversion",
          options: {
            interactive: true,
            userId: "test-user-001",
            promptType: "interactive"
          }
        },
        expectedResponse: {
          success: true,
          data: {
            workflowId: "WF_WorkflowDiscoveryService_*",
            workflowType: "workflowDiscovery",
            currentResponse: {
              responseType: "workflow_start",
              agentDisplay: {
                messageType: "progress",
                content: "Starting WorkflowDiscovery analysis...",
                showProgress: true
              },
              timelineDisplay: {
                stepTitle: "Initializing Discovery",
                status: "in_progress",
                progress: "number"
              }
            }
          }
        }
      },
      {
        step: 2,
        action: "Continue to discovery phase",
        endpoint: "/api/workflows/app/continue",
        payload: {
          workflowId: "from_step_1",
          stepIndex: 2,
          userDecision: null
        },
        expectedResponse: {
          success: true,
          data: {
            currentResponse: {
              responseType: "analysis_progress",
              timelineDisplay: {
                stepTitle: "Discovering Workflows",
                status: "complete",
                progress: 100,
                metrics: [
                  { key: "workflows", label: "Workflow Rules", value: "number" }
                ]
              },
              discoveryData: {
                totalActiveWorkflows: "number",
                affectedObjects: "array"
              }
            }
          }
        }
      },
      {
        step: 3,
        action: "Continue to analysis phase",
        endpoint: "/api/workflows/app/continue",
        payload: {
          workflowId: "from_step_1",
          stepIndex: 3,
          userDecision: null
        },
        expectedResponse: {
          success: true,
          data: {
            currentResponse: {
              responseType: "analysis_complete",
              agentDisplay: {
                messageType: "analysis_complete",
                content: "Analysis complete! Found X workflow rules...",
                hasResults: true,
                results: {
                  totalWorkflows: "number",
                  totalActions: "number",
                  conversionCandidates: "number"
                }
              },
              workflowData: {
                workflows: "array_of_workflow_objects"
              }
            }
          }
        }
      },
      {
        step: 4,
        action: "Present decision options",
        endpoint: "/api/workflows/app/continue",
        payload: {
          workflowId: "from_step_1",
          stepIndex: 4,
          userDecision: null
        },
        expectedResponse: {
          success: true,
          data: {
            currentResponse: {
              responseType: "decision_required",
              agentDisplay: {
                messageType: "decision_required",
                content: "Analysis complete! Choose how you'd like to proceed:",
                decisionPrompt: "What would you like to do next?",
                options: [
                  {
                    id: "create_conversion_plan",
                    label: "1. Create Conversion Plan",
                    description: "Analyze which workflows can be consolidated into Flows"
                  },
                  {
                    id: "review_details",
                    label: "2. Review Details",
                    description: "Review individual workflow rules in detail"
                  },
                  {
                    id: "export_results",
                    label: "3. Export Results",
                    description: "Generate detailed report for download"
                  }
                ],
                allowCustomInput: true
              }
            }
          }
        }
      }
    ]
  },

  // Test Case 2: User Decision Processing
  userDecisionFlow: {
    name: "User Decision Processing",
    description: "Test user choice and custom input handling",
    prerequisite: "Complete basicWorkflowDiscovery to step 4",
    steps: [
      {
        step: 1,
        action: "User selects option 1",
        endpoint: "/api/workflows/app/decision",
        payload: {
          workflowId: "from_basic_workflow",
          choiceId: "create_conversion_plan",
          customInput: null
        },
        expectedResponse: {
          success: true,
          data: {
            currentResponse: {
              responseType: "choice_execution",
              agentDisplay: {
                messageType: "processing",
                content: "Executing choice: create_conversion_plan",
                showProgress: true
              },
              timelineDisplay: {
                stepTitle: "Executing Choice",
                status: "in_progress"
              }
            }
          }
        }
      },
      {
        step: 2,
        action: "User provides custom input",
        endpoint: "/api/workflows/app/decision",
        payload: {
          workflowId: "from_basic_workflow",
          choiceId: null,
          customInput: "Focus on Account and Opportunity workflows only"
        },
        expectedResponse: {
          success: true,
          data: {
            currentResponse: {
              responseType: "custom_execution",
              agentDisplay: {
                messageType: "processing",
                content: "Processing your custom request: \"Focus on Account and Opportunity workflows only\"",
                showProgress: true
              }
            }
          }
        }
      }
    ]
  },

  // Test Case 3: Conversion Plan Generation
  conversionPlanFlow: {
    name: "Conversion Plan Generation",
    description: "Test the workflow-to-Flow conversion planning functionality",
    prerequisite: "User has selected create_conversion_plan option",
    expectedPromptUsage: [
      "workflow-conversion/batch-conversion-strategy",
      "workflow-conversion/analyze-workflow-rule"
    ],
    steps: [
      {
        step: 1,
        action: "Generate conversion plan",
        endpoint: "/api/workflows/app/continue",
        payload: {
          workflowId: "from_decision_flow",
          stepIndex: 5,
          userDecision: "create_conversion_plan"
        },
        expectedResponse: {
          success: true,
          data: {
            currentResponse: {
              responseType: "plan_generated",
              agentDisplay: {
                messageType: "plan_complete",
                content: "Conversion plan generated! Found X consolidation opportunities...",
                hasPlan: true,
                planSummary: {
                  totalWorkflows: "number",
                  recommendedFlows: "number",
                  migrationBatches: "number",
                  estimatedEffort: "string"
                }
              },
              conversionPlan: {
                consolidationOpportunities: "array",
                migrationBatches: "array",
                dependencies: "array",
                timeline: "object",
                recommendations: "array"
              }
            }
          }
        }
      },
      {
        step: 2,
        action: "Present plan for approval",
        endpoint: "/api/workflows/app/continue",
        payload: {
          workflowId: "from_decision_flow",
          stepIndex: 6,
          userDecision: null
        },
        expectedResponse: {
          success: true,
          data: {
            currentResponse: {
              responseType: "plan_approval",
              agentDisplay: {
                messageType: "plan_review",
                content: "Review the conversion plan and approve to proceed:",
                planDetails: "formatted_plan_display",
                options: [
                  {
                    id: "approve_plan",
                    label: "Approve Plan",
                    description: "Proceed with this conversion strategy"
                  },
                  {
                    id: "modify_plan",
                    label: "Request Modifications",
                    description: "Suggest changes to the plan"
                  },
                  {
                    id: "export_plan",
                    label: "Export Plan",
                    description: "Download plan for offline review"
                  }
                ]
              }
            }
          }
        }
      }
    ]
  },

  // Test Case 4: Error Handling
  errorHandling: {
    name: "Error Handling",
    description: "Test error scenarios and recovery",
    steps: [
      {
        step: 1,
        action: "Invalid service type",
        endpoint: "/api/workflows/app/start",
        payload: {
          serviceType: "InvalidService",
          userInput: "test",
          options: {}
        },
        expectedResponse: {
          success: false,
          error: "Unknown service type or service not available"
        }
      },
      {
        step: 2,
        action: "Invalid workflow ID",
        endpoint: "/api/workflows/app/continue",
        payload: {
          workflowId: "invalid-workflow-id",
          stepIndex: 2,
          userDecision: null
        },
        expectedResponse: {
          success: false,
          error: "Workflow invalid-workflow-id not found or expired"
        }
      },
      {
        step: 3,
        action: "Missing required parameters",
        endpoint: "/api/workflows/app/start",
        payload: {
          userInput: "test"
          // Missing serviceType
        },
        expectedResponse: {
          success: false,
          error: "serviceType is required"
        }
      }
    ]
  },

  // Test Case 5: Workflow Status and Management
  workflowManagement: {
    name: "Workflow Status and Management",
    description: "Test workflow status checking and cancellation",
    steps: [
      {
        step: 1,
        action: "Check workflow status",
        endpoint: "/api/workflows/app/status/{workflowId}",
        method: "GET",
        expectedResponse: {
          success: true,
          data: {
            workflowId: "string",
            status: "active|completed|cancelled",
            currentStep: "number",
            totalSteps: "number",
            progress: "number",
            serviceType: "WorkflowDiscoveryService",
            workflowType: "workflowDiscovery"
          }
        }
      },
      {
        step: 2,
        action: "Cancel workflow",
        endpoint: "/api/workflows/app/{workflowId}",
        method: "DELETE",
        payload: {
          reason: "User cancelled workflow"
        },
        expectedResponse: {
          success: true,
          data: {
            workflowId: "string",
            status: "cancelled",
            reason: "User cancelled workflow"
          }
        }
      },
      {
        step: 3,
        action: "Get user's active workflows",
        endpoint: "/api/workflows/app/active",
        method: "GET",
        expectedResponse: {
          success: true,
          data: {
            activeWorkflows: "array",
            count: "number"
          }
        }
      }
    ]
  }
};

// Test Runner Configuration
const TEST_CONFIG = {
  baseUrl: "http://localhost:3001",
  headers: {
    "Content-Type": "application/json"
  },
  timeout: 30000,
  retries: 3
};

// Expected Prompt Usage Map
const PROMPT_REQUIREMENTS = {
  "WorkflowDiscoveryService": {
    start: "workflow-discovery/initialization",
    discovery: "workflow-discovery/analysis", 
    planning: "workflow-conversion/batch-conversion-strategy",
    decision: "workflow-discovery/decision-options",
    complete: "workflow-discovery/completion"
  }
};

module.exports = {
  TEST_CASES,
  TEST_CONFIG,
  PROMPT_REQUIREMENTS
};