// Agent Conversation Component - Interactive AI Interface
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
            availableServices: []
        };
        
        this.initialize();
    }

    initialize() {
        console.log('🤖 Agent Conversation: Initializing');
        
        // Bind event listeners + load services
        this.bindEventListeners();
        this.loadAvailableServices();
        
        console.log('✅ Agent Conversation: Initialized');
    }

    bindEventListeners() {
        // Service selection
        const serviceSelector = document.getElementById('serviceSelector');
        const startBtn = document.getElementById('startAnalysisBtn');
        
        serviceSelector?.addEventListener('change', (e) => {
            startBtn.disabled = !e.target.value;
        });
        
        startBtn?.addEventListener('click', () => {
            this.handleStartAnalysis();
        });
    }

    async loadAvailableServices() {
        try {
            const response = await fetch('/api/services/available');
            if (!response.ok) {
                throw new Error(`Service availability request failed (${response.status})`);
            }
            const payload = await response.json();
            this.state.availableServices = Array.isArray(payload?.services) ? payload.services : [];
            this.populateServiceSelector(this.state.availableServices);
        } catch (error) {
            console.error('Agent Conversation: Unable to load services', error);
            this.state.availableServices = [];
            this.populateServiceSelector([]);
        }
    }

    populateServiceSelector(services) {
        const serviceSelector = document.getElementById('serviceSelector');
        if (!serviceSelector) {
            return;
        }

        const previousValue = serviceSelector.value;
        serviceSelector.innerHTML = '<option value=\"\">Select a service</option>';

        services.forEach(service => {
            const option = document.createElement('option');
            option.value = service.id || service.serviceType || '';
            option.textContent = service.label || service.name || option.value;
            option.disabled = service.disabled === true;
            serviceSelector.appendChild(option);
        });

        if (previousValue && this.isServiceAvailable(previousValue)) {
            serviceSelector.value = previousValue;
        }
    }

    isServiceAvailable(serviceId) {
        return this.state.availableServices.some(service => {
            const key = service.id || service.serviceType;
            return key === serviceId && service.disabled !== true;
        });
    }

    async handleStartAnalysis() {
        const serviceType = document.getElementById('serviceSelector').value;
        if (!serviceType || this.state.isProcessing) return;
        if (!this.isServiceAvailable(serviceType)) {
            this.showError('Selected service is no longer available. Please choose another option.');
            return;
        }

        console.log('🚀 Agent Conversation: Starting analysis for', serviceType);
        
        this.showProcessing(true);
        this.hideServiceSelection();
        
        try {
            // Start workflow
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
        const orgId = 'ORG001';
        
        const response = await fetch('/api/workflows/app/start', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                serviceType,
                userInput: serviceInput,
                orgId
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
        
        let currentStep = nextStepIndex;
        let shouldContinue = true;
        
        while (shouldContinue && currentStep < 10) {
            await this.delay(2000); // Simulate processing time
            
            try {
                const nextStep = await this.continueWorkflow(currentStep);
                await this.processWorkflowStep(nextStep.currentResponse);
                
                currentStep = nextStep.nextStepIndex;
                
                // Stop if decision required, any conversational response with options, or workflow complete
                const conversationalTypes = ['decision_required', 'conversational_data', 'conversational_processing', 
                                            'conversational_analysis', 'conversational_decision', 
                                            'conversational_xml_generation', 'conversational_deployment'];
                if (conversationalTypes.includes(nextStep.currentResponse.responseType) || nextStep.isComplete) {
                    shouldContinue = false;
                }
                
            } catch (error) {
                console.error('❌ Agent Conversation: Continue error:', error);
                shouldContinue = false;
            }
        }
    }

    async continueWorkflow(stepNumber) {
        const response = await fetch('/api/workflows/app/continue', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                workflowId: this.state.currentWorkflowId,
                stepNumber: stepNumber
            })
        });
        
        const result = await response.json();
        if (!result.success) {
            throw new Error(result.error || 'Workflow continuation failed');
        }
        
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
                    <div class="choice-buttons" id="dynamic-choice-buttons-agent">
                        <!-- Dynamic buttons will be inserted here -->
                    </div>
                </div>
            </div>
        `;
        
        messageContainer.appendChild(decisionMessage);
        
        // Dynamically create buttons from JSON options
        this.createDynamicButtons(agentDisplay.options);
        
        this.scrollToBottom();
    }

    createDynamicButtons(options) {
        const buttonContainer = document.getElementById('dynamic-choice-buttons-agent');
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
        options.forEach((option, index) => {
            const button = document.createElement('button');
            button.className = index === 0 ? 'btn btn-primary me-2 mb-2' : 'btn btn-outline-primary me-2 mb-2';
            button.onclick = () => this.makeDecision(option.id);
            button.innerHTML = `<i class="bi bi-arrow-right"></i> ${option.title}`;
            buttonContainer.appendChild(button);
        });
    }

    async makeDecision(choiceId) {
        if (!this.state.pendingDecision) return;
        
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
        this.state.pendingDecision = null;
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

    scrollToBottom() {
        const container = document.querySelector('.conversation-container');
        container.scrollTop = container.scrollHeight;
    }

    generateServiceInput(serviceValue) {
        const inputMap = {
            'WorkflowOrchestrationService': 'Analyze workflow optimization opportunities',
            'LabelInspectorService': 'Analyze label mismatches for Account object',
            'MetadataInspectionService': 'Analyze metadata dependencies'
        };
        return inputMap[serviceValue] || 'Analyze using selected service';
    }

    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

// Initialize when page loads
let agentConversation;
document.addEventListener('DOMContentLoaded', () => {
    agentConversation = new AgentConversationManager();
});
