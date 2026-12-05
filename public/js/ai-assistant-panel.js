/**
 * AI Assistant Panel
 * Extracted from workflow-dashboard.html
 * Provides conversational AI interface for business services
 */

// Constants
const API_BASE = '/api';
// ORG_ID will be fetched dynamically - DO NOT hardcode

const DEFAULT_AI_SERVICES = [
    {
        id: 'WorkflowOrchestrationService',
        name: 'Workflow Rule Analysis',
        description: 'Analyze workflow rules using cached discovery results.',
        defaultPrompt: 'Analyze the active workflow rules for optimization opportunities.',
        status: 'ready'
    },
    {
        id: 'PermissionSecurityAuditService',
        name: 'Permissions Security Audit (Phase 1 - Detection)',
        description: 'Run comprehensive security audit detecting profile permission issues, toxic permissions, metadata access, over-assignment, etc.',
        defaultPrompt: 'Run permissions security audit and show me critical findings',
        status: 'ready',
        apiEndpoint: '/api/permission-analysis/security-audit',
        method: 'POST'
    },
    {
        id: 'PermissionAnalysisService',
        name: 'Permission Analysis (Phase 2 - HAVEN Cache)',
        description: 'Analyze Jaccard similarity (886 users, 34,351 pairs), permission affinity, user clusters from HAVEN graph cache.',
        defaultPrompt: 'Show me Phase 2 analysis: Jaccard similarity and user clusters',
        status: 'ready',
        apiEndpoint: '/api/permission-analysis/phase2-context',
        method: 'GET'
    },
    {
        id: 'AIRemediationService',
        name: 'AI Remediation (Phase 3)',
        description: 'Generate AI-powered remediation plans for security findings with step-by-step execution plans.',
        defaultPrompt: 'Generate AI remediation plan for the most critical finding',
        status: 'ready',
        apiEndpoint: '/api/permission-analysis/ai-recommendations',
        method: 'POST'
    },
    {
        id: 'ComprehensiveAnalysisService',
        name: 'Comprehensive Analysis (All 3 Phases)',
        description: 'Run complete permission analysis: Detection + Analysis + AI Remediation + Migration Roadmap',
        defaultPrompt: 'Run comprehensive permission security analysis',
        status: 'ready',
        apiEndpoint: '/api/permission-analysis/comprehensive',
        method: 'POST'
    },
    {
        id: 'LabelInspectorService',
        name: 'Label Inspector Service',
        description: 'Analyze label mismatches',
        defaultPrompt: 'Analyze label mismatches for Account object',
        status: 'ready'
    },
    {
        id: 'MetadataInspectionService',
        name: 'Metadata Inspection Service',
        description: 'Analyze metadata dependencies',
        defaultPrompt: 'Analyze metadata dependencies',
        status: 'ready'
    }
];

// Service metadata tracking
const aiServiceMetadata = new Map();

// Helper functions
function buildCacheKey(service, subKey) {
    return subKey ? `${service}:${subKey}` : service;
}

function isServiceAvailable(serviceId) {
    if (!serviceId) return false;
    const meta = aiServiceMetadata.get(serviceId);
    return meta ? meta.available === true : false;
}

// Workflow Cache Client
class WorkflowCacheClient {
    constructor() {
        this.cache = new Map();
    }

    set(key, value, meta = {}) {
        this.cache.set(key, {
            value,
            timestamp: Date.now(),
            meta
        });
        console.log(`📦 WorkflowCache: Set key="${key}"`, meta);
    }

    get(key) {
        const entry = this.cache.get(key);
        if (!entry) {
            return null;
        }
        return entry.value;
    }

    has(key) {
        return this.cache.has(key);
    }

    clear() {
        this.cache.clear();
    }
}

const workflowCache = new WorkflowCacheClient();

        class AgentConversationManager {
            constructor() {
                this.state = {
                    currentWorkflowId: null,
                    sessionId: null,
                    workflowType: null,
                    conversationHistory: [],
                    timelineSteps: [],
                    isProcessing: false,
                    pendingDecision: null,
                    orgId: null
                };
                
                this.initialize();
            }

            async initialize() {
                console.log('🤖 Agent Conversation: Initializing');
                
                // Fetch org context
                await this.fetchOrgContext();
                
                // Bind event listeners
                this.bindEventListeners();
                
                console.log('✅ Agent Conversation: Initialized');
            }

            async fetchOrgContext() {
                try {
                    // PRIORITY: URL param > sessionStorage > window global > API
                    const urlParams = new URLSearchParams(window.location.search);
                    const urlOrgId = urlParams.get('orgId');
                    const savedOrgId = sessionStorage.getItem('selectedOrgId');

                    if (urlOrgId) {
                        this.state.orgId = urlOrgId;
                        console.log('🏢 Agent Conversation: Using org from URL:', this.state.orgId);
                        return;
                    }

                    if (savedOrgId) {
                        this.state.orgId = savedOrgId;
                        console.log('🏢 Agent Conversation: Using org from sessionStorage:', this.state.orgId);
                        return;
                    }

                    if (window.REAL_ORG_ID) {
                        this.state.orgId = window.REAL_ORG_ID;
                        console.log('🏢 Agent Conversation: Using real org ID from main dashboard:', this.state.orgId);
                        return;
                    }

                    // Use org context endpoint as fallback
                    const orgResponse = await fetch('/api/org/context');
                    const orgResult = await orgResponse.json();
                    if (orgResult.success && orgResult.data.orgId) {
                        this.state.orgId = orgResult.data.orgId;
                        window.REAL_ORG_ID = orgResult.data.orgId;
                        console.log('🏢 Agent Conversation: Org context from API:', this.state.orgId);
                    }
                } catch (error) {
                    console.warn('⚠️ Agent Conversation: Failed to load org context');
                    this.state.orgId = window.REAL_ORG_ID || null;
                }
            }

            bindEventListeners() {
                // Service selection
                const serviceSelector = document.getElementById('serviceSelector');
                const startBtn = document.getElementById('startAnalysisBtn');
                
                serviceSelector?.addEventListener('change', (e) => {
                    const selectedService = e.target.value;
                    const available = isServiceAvailable(selectedService);
                    startBtn.disabled = !selectedService || !available;

                    if (!available && selectedService) {
                        startBtn.title = 'Cache warm-up in progress for selected service.';
                    } else {
                        startBtn.removeAttribute('title');
                    }
                });
                
                startBtn?.addEventListener('click', () => {
                    this.handleStartAnalysis();
                });
            }

            async handleStartAnalysis() {
                const serviceType = document.getElementById('serviceSelector').value;
                if (!serviceType || this.state.isProcessing) return;

                if (!isServiceAvailable(serviceType)) {
                    this.showError('Selected service is still warming. Please try again once the cache is ready.');
                    return;
                }

                console.log('🚀 Agent Conversation: Starting analysis for', serviceType);
                
                this.showProcessing(true);
                this.hideServiceSelection();
                
                try {
                    // Use original workflow for all services
                    const workflowData = await this.startWorkflow(serviceType);
                    
                    this.state.currentWorkflowId = workflowData.workflowId;
                    this.state.sessionId = workflowData.sessionId;
                    this.state.workflowType = workflowData.workflowType;
                    
                    // Process first step
                    await this.processWorkflowStep(workflowData.currentResponse);
                    
                    // Continue workflow execution
                    await this.continueWorkflowExecution(workflowData.nextStepIndex);
                    
                } catch (error) {
                    console.error('❌ Agent Conversation: Start failed:', error);
                    this.showError('Failed to start analysis: ' + error.message);
                } finally {
                    this.showProcessing(false);
                }
            }


            async startWorkflow(serviceType) {
                const serviceInput = this.generateServiceInput(serviceType);
                const orgId = this.state.orgId;
                
                if (!orgId) {
                    throw new Error('Organization context not loaded');
                }
                
                // Check for cached workflow data
                const options = {};
                const cachedData = workflowCache.get('main');
                if (cachedData) {
                    options.cachedWorkflowData = cachedData;
                    console.log('🚀 Using cached workflow data from shared cache');
                } else {
                    console.log('⚠️ No cached workflow data - AI will fetch fresh data');
                }
                
                const response = await fetch('/api/workflows/app/start', {
                    method: 'POST',
                    headers: { 
                        'Content-Type': 'application/json',
                        'X-Org-Id': orgId
                    },
                    body: JSON.stringify({
                        serviceType,
                        userInput: serviceInput,
                        orgId,
                        options
                    })
                });
                
                const result = await response.json();
                if (!result.success) {
                    throw new Error(result.error || 'Workflow start failed');
                }
                
                return result.data;
            }

            async continueWorkflowExecution(nextStepIndex) {
                console.log('🔄 Agent Conversation: Continue workflow from step', nextStepIndex);
                
                let currentStepIndex = nextStepIndex;
                let shouldContinue = true;
                
                while (shouldContinue && currentStepIndex < 10) {
                    await this.delay(200); // Much faster processing
                    
                    try {
                        const nextStep = await this.continueWorkflow(currentStepIndex);
                        await this.processWorkflowStep(nextStep.currentResponse);
                        
                        currentStepIndex = nextStep.nextStepIndex;
                        
                        // Stop if decision required, any conversational response with options, or workflow complete
                        const conversationalTypes = ['decision_required', 'conversational_data', 'conversational_processing', 
                                                    'conversational_analysis', 'conversational_decision', 
                                                    'conversational_xml_generation', 'conversational_deployment'];
                        
                        console.log(`🛑 STOP CHECK: responseType=${nextStep.currentResponse.responseType}, isComplete=${nextStep.isComplete}, shouldStop=${conversationalTypes.includes(nextStep.currentResponse.responseType) || nextStep.isComplete}`);
                        
                        if (conversationalTypes.includes(nextStep.currentResponse.responseType) || nextStep.isComplete) {
                            console.log('✋ STOPPING workflow execution for user interaction');
                            shouldContinue = false;
                        }
                        
                    } catch (error) {
                        console.error('❌ Agent Conversation: Continue error:', error);
                        shouldContinue = false;
                        
                        // Show error message to user
                        const messageContainer = this.getOrCreateMessageContainer();
                        const errorMessage = document.createElement('div');
                        errorMessage.className = 'agent-message error-message mb-3';
                        errorMessage.innerHTML = `
                            <div class="alert alert-warning">
                                <i class="bi bi-exclamation-triangle"></i> 
                                <strong>Workflow Error:</strong> ${error.message}
                                <br><small>The workflow encountered an issue at step ${currentStepIndex}. This might be a temporary issue with the server.</small>
                            </div>
                        `;
                        messageContainer.appendChild(errorMessage);
                        this.scrollToBottom();
                    }
                }
            }

            async continueWorkflow(stepIndex) {
                const orgId = this.state.orgId;
                
                console.log(`🔄 API CALL: /api/workflows/app/continue step ${stepIndex}`);
                
                const response = await fetch('/api/workflows/app/continue', {
                    method: 'POST',
                    headers: { 
                        'Content-Type': 'application/json',
                        'X-Org-Id': orgId
                    },
                    body: JSON.stringify({
                        workflowId: this.state.currentWorkflowId,
                        stepIndex: stepIndex,
                        orgId: orgId
                    })
                });
                
                const result = await response.json();
                if (!result.success) {
                    console.error(`❌ Server error for step ${stepIndex}:`, result.error, result);
                    throw new Error(result.error || 'Workflow continuation failed');
                }
                
                console.log(`📡 SERVER RESPONSE step ${stepIndex}:`, {
                    responseType: result.data.currentResponse.responseType,
                    stepNumber: result.data.currentResponse.stepNumber,
                    hasOptions: !!result.data.currentResponse.agentDisplay?.options,
                    optionsCount: result.data.currentResponse.agentDisplay?.options?.length || 0,
                    options: result.data.currentResponse.agentDisplay?.options,
                    nextStepIndex: result.data.nextStepIndex,
                    isComplete: result.data.isComplete
                });
                
                return result.data;
            }

            async processWorkflowStep(jsonResponse) {
                console.log('📊 Agent Conversation: Processing step:', jsonResponse.stepNumber, jsonResponse.responseType);
                
                // Update timeline
                this.updateTimeline(jsonResponse);
                
                // Handle different response types
                switch (jsonResponse.responseType) {
                    case 'decision_required':
                        this.showDecisionInterface(jsonResponse);
                        break;
                        
                    case 'conversational_data':
                    case 'conversational_processing':
                    case 'conversational_analysis':
                    case 'conversational_decision':
                    case 'conversational_xml_generation':
                    case 'conversational_deployment':
                        // Always show decision interface for conversational responses - they should have options
                        console.log('🔍 Conversational response options:', jsonResponse.agentDisplay?.options);
                        this.showDecisionInterface(jsonResponse);
                        break;
                        
                    case 'workflow_complete':
                        this.showCompletionMessage(jsonResponse);
                        break;
                        
                    case 'analysis_progress':
                    case 'initialization_complete':
                        this.showProgressMessage(jsonResponse);
                        break;
                        
                    default:
                        this.showGeneralMessage(jsonResponse);
                }
            }

            showDecisionInterface(jsonResponse) {
                console.log('🤔 Agent Conversation: Showing decision interface');
                
                const agentDisplay = jsonResponse.agentDisplay;
                this.state.pendingDecision = jsonResponse;
                console.log('✅ PENDING DECISION SET:', jsonResponse.responseType, jsonResponse.stepNumber);
                
                // Create conversational message with choices
                const messageContainer = this.getOrCreateMessageContainer();
                
                const decisionMessage = document.createElement('div');
                decisionMessage.className = 'agent-message decision-message mb-4';
                
                decisionMessage.innerHTML = `
                    <div class="message-header d-flex align-items-center mb-2">
                        <div class="avatar bg-success text-white rounded-circle me-2 d-flex align-items-center justify-content-center" style="width: 32px; height: 32px;">
                            <i class="bi bi-robot"></i>
                        </div>
                        <strong>AI Assistant</strong>
                        <small class="text-muted ms-2">${new Date().toLocaleTimeString()}</small>
                    </div>
                    
                    <div class="message-content">
                        <div class="alert alert-info">
                            <h5><i class="bi bi-lightbulb"></i> Analysis Complete!</h5>
                            <p class="mb-0">${agentDisplay.content}</p>
                        </div>
                        
                        <div class="decision-options mt-3">
                            <h6>What would you like to do next?</h6>
                            <div class="choice-buttons" id="dynamic-choice-buttons-${Date.now()}">
                                <!-- Dynamic buttons will be inserted here -->
                            </div>
                        </div>
                    </div>
                `;
                
                messageContainer.appendChild(decisionMessage);

                const decisionSchema = jsonResponse.decisionSchema;
                const messageContent = decisionMessage.querySelector('.message-content');
                const optionsSection = decisionMessage.querySelector('.decision-options');
                if (messageContent && optionsSection) {
                    const requirementsContainer = document.createElement('div');
                    requirementsContainer.className = 'cache-requirements mt-3';
                    messageContent.insertBefore(requirementsContainer, optionsSection);
                    this.renderDecisionRequirements(decisionSchema, requirementsContainer);
                }
                
                // Dynamically create buttons from JSON options
                const buttonContainer = decisionMessage.querySelector('.choice-buttons');
                this.createDynamicButtonsInContainer(buttonContainer, agentDisplay.options, decisionSchema);
                
                this.scrollToBottom();
            }

            createDynamicButtons(options) {
                const buttonContainer = document.getElementById('dynamic-choice-buttons');
                this.createDynamicButtonsInContainer(buttonContainer, options, this.state.pendingDecision?.decisionSchema);
            }

            createDynamicButtonsInContainer(buttonContainer, options, decisionSchema) {
                if (!buttonContainer) {
                    console.error('❌ Button container not found');
                    return;
                }
                
                console.log('🔧 Creating dynamic buttons with options:', options);
                
                // Clear existing buttons
                buttonContainer.innerHTML = '';
                
                if (!options || !Array.isArray(options) || options.length === 0) {
                    console.warn('⚠️ No options provided, creating default continue button');
                    const button = document.createElement('button');
                    button.className = 'btn btn-primary me-2 mb-2';
                    button.onclick = () => this.makeDecision('continue');
                    button.innerHTML = `<i class="bi bi-arrow-right"></i> Continue`;
                    buttonContainer.appendChild(button);
                    return;
                }

                // Create buttons from JSON options
                const schemaOptionMap = new Map();
                const cacheKeyMap = new Map();

                if (decisionSchema?.options) {
                    decisionSchema.options.forEach(opt => {
                        schemaOptionMap.set(opt.id, opt);
                    });
                }

                if (decisionSchema?.state?.cacheKeys) {
                    decisionSchema.state.cacheKeys.forEach(entry => {
                        cacheKeyMap.set(buildCacheKey(entry.service, entry.subKey), entry);
                    });
                }

                options.forEach((option, index) => {
                    const button = document.createElement('button');
                    const isDisabled = option.disabled === true;
                    button.className = isDisabled
                        ? 'btn btn-outline-secondary me-2 mb-2 disabled'
                        : index === 0
                            ? 'btn btn-primary me-2 mb-2'
                            : 'btn btn-outline-primary me-2 mb-2';
                    button.innerHTML = `<i class="bi bi-arrow-right"></i> ${option.title}`;
                    
                    if (isDisabled) {
                        button.disabled = true;
                        const schemaMeta = schemaOptionMap.get(option.id);
                        const missing = schemaMeta?.missingRequirements || [];
                        if (missing.length > 0) {
                            const friendly = missing.map(req => {
                                const entry = cacheKeyMap.get(req);
                                if (!entry) {
                                    return req;
                                }
                                const label = entry.subKey ? `${entry.service} • ${entry.subKey}` : entry.service;
                                return entry.required ? `${label} (required)` : `${label} (warming)`;
                            });
                            button.title = `Waiting on: ${friendly.join(', ')}`;
                        } else {
                            button.title = 'Waiting for prerequisite data to finish warming.';
                        }
                    } else {
                        button.onclick = () => {
                            console.log('🔘 BUTTON CLICKED:', option.id, option.title);
                            this.makeDecision(option.id);
                        };
                    }
                    buttonContainer.appendChild(button);
                    console.log('✅ Button created:', option.id, option.title);
                });
            }

            renderDecisionRequirements(decisionSchema, container) {
                if (!container) {
                    return;
                }

                if (!decisionSchema?.state?.cacheKeys?.length) {
                    container.classList.add('d-none');
                    container.innerHTML = '';
                    return;
                }

                container.classList.remove('d-none');
                container.innerHTML = '';

                const header = document.createElement('div');
                header.className = 'd-flex align-items-center mb-2';
                header.innerHTML = '<small class="text-muted"><i class="bi bi-hdd-network me-1"></i> Cache Requirements</small>';
                container.appendChild(header);

                const list = document.createElement('div');
                list.className = 'd-flex flex-column gap-2';
                container.appendChild(list);

                const availability = decisionSchema.state.cacheAvailability || {};

                decisionSchema.state.cacheKeys.forEach(entry => {
                    const key = buildCacheKey(entry.service, entry.subKey);
                    const available = availability[key] === true || entry.available === true;

                    const item = document.createElement('div');
                    item.className = 'd-flex align-items-center small';

                    const icon = document.createElement('i');
                    icon.className = available
                        ? 'bi bi-check-circle-fill text-success me-2'
                        : 'bi bi-hourglass-split text-warning me-2';
                    item.appendChild(icon);

                    const text = document.createElement('span');
                    const label = entry.subKey ? `${entry.service} • ${entry.subKey}` : entry.service;
                    const requirementTag = entry.required ? 'required' : 'optional';
                    const statusText = available ? 'ready' : 'warming';
                    text.textContent = `${label} — ${statusText} (${requirementTag})`;
                    if (entry.required && !available) {
                        text.classList.add('text-warning');
                    }
                    item.appendChild(text);

                    list.appendChild(item);
                });
            }

            async makeDecision(choiceId) {
                console.log('🔍 makeDecision called:', {
                    choiceId,
                    hasPendingDecision: !!this.state.pendingDecision,
                    pendingDecisionType: this.state.pendingDecision?.responseType,
                    workflowId: this.state.currentWorkflowId
                });
                
                if (!this.state.pendingDecision) {
                    console.error('❌ No pending decision - ignoring click');
                    return;
                }
                
                console.log('🎯 Agent Conversation: Making decision:', choiceId);
                
                // Show user choice
                this.showUserChoice(choiceId);
                
                // Send decision to backend
                try {
                    const decisionData = {
                        choiceId: choiceId,
                        customInput: null
                    };
                    
                    // Continue with the decision
                    await this.handleDecisionResponse(decisionData);
                    
                } catch (error) {
                    console.error('❌ Agent Conversation: Decision error:', error);
                    this.showError('Decision processing failed: ' + error.message);
                }
            }

            showUserChoice(choiceId) {
                // Get the title from the stored JSON options instead of hardcoded labels
                let choiceTitle = choiceId; // fallback to choiceId if not found
                if (this.state.pendingDecision && this.state.pendingDecision.agentDisplay && this.state.pendingDecision.agentDisplay.options) {
                    const option = this.state.pendingDecision.agentDisplay.options.find(opt => opt.id === choiceId);
                    if (option) {
                        choiceTitle = option.title;
                    }
                }
                
                const messageContainer = this.getOrCreateMessageContainer();
                
                const userMessage = document.createElement('div');
                userMessage.className = 'user-message mb-4';
                userMessage.innerHTML = `
                    <div class="message-header d-flex align-items-center justify-content-end mb-2">
                        <small class="text-muted me-2">${new Date().toLocaleTimeString()}</small>
                        <strong>You</strong>
                        <div class="avatar bg-primary text-white rounded-circle ms-2 d-flex align-items-center justify-content-center" style="width: 32px; height: 32px;">
                            <i class="bi bi-person"></i>
                        </div>
                    </div>
                    <div class="message-content text-end">
                        <span class="badge bg-primary">${choiceTitle}</span>
                    </div>
                `;
                
                messageContainer.appendChild(userMessage);
                this.scrollToBottom();
            }

            async handleDecisionResponse(decisionData) {
                this.showProcessing(true);
                
                // Clear pending decision BEFORE processing continues
                console.log('❌ PENDING DECISION CLEARED (before processing)');
                this.state.pendingDecision = null;
                
                // Call decision endpoint
                const response = await fetch('/api/workflows/app/decision', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        workflowId: this.state.currentWorkflowId,
                        ...decisionData
                    })
                });
                
                const result = await response.json();
                
                if (result.success) {
                    await this.processWorkflowStep(result.data.currentResponse);
                    
                    if (!result.data.isComplete) {
                        await this.continueWorkflowExecution(result.data.nextStepIndex);
                    }
                }
                
                this.showProcessing(false);
                // Don't clear pendingDecision here - it may have been set by the next step!
            }

            showProgressMessage(jsonResponse) {
                const messageContainer = this.getOrCreateMessageContainer();
                
                const progressMessage = document.createElement('div');
                progressMessage.className = 'agent-message progress-message mb-3';
                
                progressMessage.innerHTML = `
                    <div class="message-header d-flex align-items-center mb-2">
                        <div class="avatar bg-info text-white rounded-circle me-2 d-flex align-items-center justify-content-center" style="width: 32px; height: 32px;">
                            <i class="bi bi-gear-fill"></i>
                        </div>
                        <strong>AI Assistant</strong>
                        <small class="text-muted ms-2">${new Date().toLocaleTimeString()}</small>
                    </div>
                    
                    <div class="message-content">
                        <p class="mb-1">${jsonResponse.agentDisplay.content}</p>
                        ${jsonResponse.agentDisplay.showProgress ? '<div class="progress mt-2"><div class="progress-bar progress-bar-striped progress-bar-animated" style="width: 75%"></div></div>' : ''}
                    </div>
                `;
                
                messageContainer.appendChild(progressMessage);
                this.scrollToBottom();
            }

            showCompletionMessage(jsonResponse) {
                const messageContainer = this.getOrCreateMessageContainer();
                
                const completionMessage = document.createElement('div');
                completionMessage.className = 'agent-message completion-message mb-3';
                
                completionMessage.innerHTML = `
                    <div class="message-header d-flex align-items-center mb-2">
                        <div class="avatar bg-success text-white rounded-circle me-2 d-flex align-items-center justify-content-center" style="width: 32px; height: 32px;">
                            <i class="bi bi-check-circle-fill"></i>
                        </div>
                        <strong>AI Assistant</strong>
                        <small class="text-muted ms-2">${new Date().toLocaleTimeString()}</small>
                    </div>
                    
                    <div class="message-content">
                        <div class="alert alert-success">
                            <h5><i class="bi bi-trophy"></i> Analysis Complete!</h5>
                            <p class="mb-0">${jsonResponse.agentDisplay.content}</p>
                        </div>
                    </div>
                `;
                
                messageContainer.appendChild(completionMessage);
                this.scrollToBottom();
            }

            updateTimeline(jsonResponse) {
                // Update timeline on left side
                const timelineData = jsonResponse.timelineDisplay;
                if (!timelineData) return;
                
                this.state.timelineSteps.push({
                    stepNumber: jsonResponse.stepNumber,
                    title: timelineData.stepTitle,
                    status: timelineData.status,
                    description: timelineData.description,
                    serviceCalls: timelineData.serviceCalls || []
                });
                
                this.renderTimeline();
            }

            addTimelineStep(title, status = 'info', description = '') {
                const stepNumber = this.state.timelineSteps.length + 1;
                this.state.timelineSteps.push({
                    stepNumber,
                    title,
                    status,
                    description,
                    serviceCalls: []
                });
                this.renderTimeline();
            }

            renderTimeline() {
                const container = document.getElementById('timelineSteps');
                if (!container) return;
                
                container.innerHTML = '';
                
                this.state.timelineSteps.forEach(step => {
                    const stepElement = this.createTimelineStep(step);
                    container.appendChild(stepElement);
                });
            }

            createTimelineStep(step) {
                const stepDiv = document.createElement('div');
                stepDiv.className = 'timeline-step mb-3';
                
                const statusIcon = this.getStatusIcon(step.status);
                const statusClass = this.getStatusClass(step.status);
                
                stepDiv.innerHTML = `
                    <div class="d-flex">
                        <div class="step-indicator me-3">
                            <div class="rounded-circle bg-${statusClass} text-white d-flex align-items-center justify-content-center" style="width: 32px; height: 32px;">
                                <i class="bi ${statusIcon}"></i>
                            </div>
                        </div>
                        <div class="step-content">
                            <h6 class="mb-1">${step.title}</h6>
                            <p class="text-muted small mb-2">${step.description}</p>
                            ${step.serviceCalls?.length ? this.renderServiceCalls(step.serviceCalls) : ''}
                        </div>
                    </div>
                `;
                
                return stepDiv;
            }

            renderServiceCalls(serviceCalls) {
                return `
                    <div class="service-calls mt-2">
                        <small class="text-muted"><i class="bi bi-layers"></i> Service Calls:</small>
                        ${serviceCalls.map(call => `
                            <div class="service-call-item small">
                                <span class="badge bg-${this.getCacheStrategyColor(call.cacheStrategy)} me-1">${call.cacheStrategy}</span>
                                ${call.service}.${call.method} (${call.executionTime}ms)
                            </div>
                        `).join('')}
                    </div>
                `;
            }

            getCacheStrategyColor(strategy) {
                const colors = {
                    'local-first': 'success',
                    'redis-only': 'primary', 
                    'redis-first': 'info',
                    'direct': 'warning'
                };
                return colors[strategy] || 'secondary';
            }

            getStatusIcon(status) {
                const icons = {
                    'complete': 'bi-check-circle-fill',
                    'in_progress': 'bi-arrow-clockwise',
                    'waiting_input': 'bi-clock',
                    'pending': 'bi-clock'
                };
                return icons[status] || 'bi-circle';
            }

            getStatusClass(status) {
                const classes = {
                    'complete': 'success',
                    'in_progress': 'warning', 
                    'waiting_input': 'info',
                    'pending': 'secondary'
                };
                return classes[status] || 'secondary';
            }

            addConversationMessage(sender, content) {
                const messageContainer = this.getOrCreateMessageContainer();
                
                const message = document.createElement('div');
                message.className = sender === 'ai' ? 'agent-message mb-3' : 'user-message mb-3';
                
                if (sender === 'ai') {
                    message.innerHTML = `
                        <div class="message-header d-flex align-items-center mb-2">
                            <div class="avatar bg-success text-white rounded-circle me-2 d-flex align-items-center justify-content-center" style="width: 32px; height: 32px;">
                                <i class="bi bi-robot"></i>
                            </div>
                            <strong>AI Assistant</strong>
                            <small class="text-muted ms-2">${new Date().toLocaleTimeString()}</small>
                        </div>
                        <div class="message-content">
                            <div class="alert alert-success">
                                <pre style="white-space: pre-wrap; margin: 0; font-family: inherit;">${content}</pre>
                            </div>
                        </div>
                    `;
                } else {
                    message.innerHTML = `
                        <div class="message-header d-flex align-items-center justify-content-end mb-2">
                            <small class="text-muted me-2">${new Date().toLocaleTimeString()}</small>
                            <strong>You</strong>
                            <div class="avatar bg-primary text-white rounded-circle ms-2 d-flex align-items-center justify-content-center" style="width: 32px; height: 32px;">
                                <i class="bi bi-person"></i>
                            </div>
                        </div>
                        <div class="message-content text-end">
                            <span class="badge bg-primary">${content}</span>
                        </div>
                    `;
                }
                
                messageContainer.appendChild(message);
                this.scrollToBottom();
            }

            getOrCreateMessageContainer() {
                let container = document.getElementById('conversationMessages');
                if (container.classList.contains('d-none')) {
                    container.classList.remove('d-none');
                }
                return container;
            }

            showProcessing(show) {
                const processingEl = document.getElementById('processingState');
                if (show) {
                    processingEl.classList.remove('d-none');
                } else {
                    processingEl.classList.add('d-none');
                }
            }

            hideServiceSelection() {
                document.getElementById('serviceSelection').classList.add('d-none');
            }

            showError(message) {
                const messageContainer = this.getOrCreateMessageContainer();
                
                const errorMessage = document.createElement('div');
                errorMessage.className = 'alert alert-danger';
                errorMessage.innerHTML = `<i class="bi bi-exclamation-triangle"></i> ${message}`;
                
                messageContainer.appendChild(errorMessage);
            }

            showGeneralMessage(jsonResponse) {
                const messageContainer = this.getOrCreateMessageContainer();
                
                const generalMessage = document.createElement('div');
                generalMessage.className = 'agent-message mb-3';
                
                generalMessage.innerHTML = `
                    <div class="message-header d-flex align-items-center mb-2">
                        <div class="avatar bg-secondary text-white rounded-circle me-2 d-flex align-items-center justify-content-center" style="width: 32px; height: 32px;">
                            <i class="bi bi-chat-square-text"></i>
                        </div>
                        <strong>AI Assistant</strong>
                        <small class="text-muted ms-2">${new Date().toLocaleTimeString()}</small>
                    </div>
                    
                    <div class="message-content">
                        <p class="mb-0">${jsonResponse.agentDisplay?.content || 'Processing...'}</p>
                    </div>
                `;
                
                messageContainer.appendChild(generalMessage);
                this.scrollToBottom();
            }

            scrollToBottom() {
                const container = document.querySelector('.conversation-container');
                container.scrollTop = container.scrollHeight;
            }

            generateServiceInput(serviceValue) {
                const inputMap = {
                    'WorkflowOrchestrationService': `Analyze the ${window.cachedWorkflowData?.activeRules || 80} active workflow rules for optimization opportunities. Focus on the most complex rules with multiple actions.`,
                    'LabelInspectorService': 'Analyze label mismatches for Account object',
                    'MetadataInspectionService': 'Analyze metadata dependencies'
                };
                return inputMap[serviceValue] || 'Analyze using selected service';
            }

            delay(ms) {
                return new Promise(resolve => setTimeout(resolve, ms));
            }
        }

        // Agent conversation initialized in ai-assistant-init.js and available as window.agentConversation

        // Update cache status indicator in AI Assistant tab
