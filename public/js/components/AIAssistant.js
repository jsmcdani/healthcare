/**
 * AI Assistant Component
 * Universal assistant that adapts to active business service
 */
class AIAssistant {
    constructor(container) {
        this.container = container;
        this.service = null;
        this.orgId = null;
        this.currentWorkflowId = null;
        this.sessionId = null;
        this.messages = [];
        this.pendingDecision = null;

        this.render();
    }

    /**
     * Set the active service for the AI Assistant
     * @param {BusinessService} service
     */
    async setService(service) {
        this.service = service;
        this.orgId = service.orgId;
        this.messages = [];
        this.currentWorkflowId = null;
        this.pendingDecision = null;

        console.log('AI Assistant activated for service:', service.metadata.name);

        // Show service-specific welcome message
        this.showWelcomeMessage();
    }

    render() {
        this.container.innerHTML = `
            <div class="ai-assistant-header">
                <i class="bi bi-robot me-2"></i> AI Assistant
            </div>
            <div class="ai-chat-container" id="aiChatMessages">
                <!-- Messages will be rendered here -->
            </div>
            <div class="ai-input-area">
                <div id="aiButtonsContainer" class="mb-2" style="display: none;">
                    <!-- Dynamic buttons for options -->
                </div>
                <div class="input-group">
                    <input type="text" class="form-control" placeholder="Ask me anything..." id="aiMessageInput" onkeypress="if(event.key==='Enter') window.aiAssistant.sendMessage()">
                    <button class="btn btn-primary" type="button" onclick="window.aiAssistant.sendMessage()">
                        <i class="bi bi-send"></i>
                    </button>
                </div>
            </div>
        `;
    }

    showWelcomeMessage() {
        const chatContainer = document.getElementById('aiChatMessages');
        chatContainer.innerHTML = '';

        if (!this.service) {
            this.addMessage('assistant', 'Please select a business service to get started.', 'system');
            return;
        }

        const capabilities = this.service.getCapabilities();
        const tools = capabilities.tools.map(t => t.name).join(', ');

        this.addMessage(
            'assistant',
            `Welcome to ${this.service.metadata.name}!<br><br>I'm here to help you with:<br>` +
            `• ${this.service.metadata.description}<br><br>` +
            `Available tools: ${tools || 'Loading...'}<br><br>` +
            `What would you like to do?`,
            'welcome'
        );

        // Show initial action buttons based on service state
        this.showInitialActions();
    }

    showInitialActions() {
        const state = this.service.getState();

        if (!state.hasData) {
            this.showOptions([
                { id: 'load_data', title: 'Load Data', description: 'Discover workflows from Salesforce' },
                { id: 'help', title: 'Help', description: 'Learn what this service can do' }
            ]);
        } else {
            this.showOptions([
                { id: 'start_analysis', title: 'Start Guided Analysis', description: 'Let AI guide you through workflow analysis' },
                { id: 'quick_query', title: 'Quick Query', description: 'Ask specific questions about your workflows' }
            ]);
        }
    }

    addMessage(sender, content, type = 'default') {
        const chatContainer = document.getElementById('aiChatMessages');

        const messageDiv = document.createElement('div');
        messageDiv.className = sender === 'user' ? 'user-message mb-3' : 'agent-message mb-3';

        const time = new Date().toLocaleTimeString();

        if (sender === 'user') {
            messageDiv.innerHTML = `
                <div class="d-flex justify-content-end mb-2">
                    <small class="text-muted me-2">${time}</small>
                    <strong>You</strong>
                </div>
                <div class="text-end">
                    <span class="badge bg-primary">${content}</span>
                </div>
            `;
        } else {
            messageDiv.innerHTML = `
                <div class="d-flex align-items-center mb-2">
                    <i class="bi bi-robot me-2"></i>
                    <strong>AI Assistant</strong>
                    <small class="text-muted ms-2">${time}</small>
                </div>
                <div class="message-content">
                    ${content}
                </div>
            `;
        }

        chatContainer.appendChild(messageDiv);
        chatContainer.scrollTop = chatContainer.scrollHeight;

        this.messages.push({ sender, content, type, timestamp: new Date() });
    }

    showOptions(options) {
        const buttonsContainer = document.getElementById('aiButtonsContainer');
        buttonsContainer.innerHTML = '';
        buttonsContainer.style.display = 'block';

        options.forEach((option, index) => {
            const button = document.createElement('button');
            button.className = index === 0 ? 'btn btn-primary btn-sm me-2 mb-2' : 'btn btn-outline-primary btn-sm me-2 mb-2';
            button.innerHTML = `<i class="bi bi-arrow-right me-1"></i> ${option.title}`;
            button.title = option.description || '';
            button.onclick = () => this.handleOptionClick(option.id);
            buttonsContainer.appendChild(button);
        });
    }

    hideOptions() {
        const buttonsContainer = document.getElementById('aiButtonsContainer');
        buttonsContainer.style.display = 'none';
    }

    async handleOptionClick(optionId) {
        this.hideOptions();
        this.addMessage('user', optionId.replace(/_/g, ' '), 'option');

        switch (optionId) {
            case 'load_data':
                await this.handleLoadData();
                break;
            case 'start_analysis':
                await this.startGuidedAnalysis();
                break;
            case 'quick_query':
                this.addMessage('assistant', 'Go ahead and ask me anything about your workflows!');
                break;
            case 'help':
                this.showHelp();
                break;
            default:
                // Handle as decision in workflow
                await this.makeDecision(optionId);
        }
    }

    async handleLoadData() {
        this.addMessage('assistant', 'Loading data from Salesforce...', 'loading');

        try {
            await this.service.loadData();
            const context = this.service.getContext();

            this.addMessage(
                'assistant',
                `✓ Successfully loaded ${context.totalWorkflows} workflows with ${context.totalActions} actions across ${context.objects.length} objects.<br><br>` +
                `What would you like to do next?`
            );

            this.showOptions([
                { id: 'start_analysis', title: 'Start Guided Analysis' },
                { id: 'filter_by_object', title: 'Filter by Object' },
                { id: 'analyze_coalescing', title: 'Analyze Coalescing Opportunities' }
            ]);
        } catch (error) {
            this.addMessage('assistant', `❌ Error loading data: ${error.message}`, 'error');
        }
    }

    async startGuidedAnalysis() {
        this.addMessage('assistant', 'Starting guided analysis workflow...', 'loading');

        try {
            const response = await Auth.authenticatedFetch('/api/workflows/app/start', {
                method: 'POST',
                body: JSON.stringify({
                    serviceType: 'WorkflowOrchestrationService',
                    userInput: 'Start workflow analysis',
                    orgId: this.orgId
                })
            });

            const result = await response.json();

            if (result.success) {
                this.currentWorkflowId = result.data.workflowId;
                this.sessionId = result.data.sessionId;
                await this.processWorkflowStep(result.data.currentResponse);
                await this.continueWorkflow(result.data.nextStepIndex);
            } else {
                throw new Error(result.error || 'Failed to start analysis');
            }
        } catch (error) {
            this.addMessage('assistant', `❌ Error: ${error.message}`, 'error');
        }
    }

    async processWorkflowStep(response) {
        if (response.agentDisplay) {
            this.addMessage('assistant', response.agentDisplay.content);

            if (response.agentDisplay.options) {
                this.showOptions(response.agentDisplay.options);
                this.pendingDecision = response;
            }
        }
    }

    async continueWorkflow(stepIndex) {
        try {
            const response = await Auth.authenticatedFetch('/api/workflows/app/continue', {
                method: 'POST',
                body: JSON.stringify({
                    workflowId: this.currentWorkflowId,
                    stepIndex: stepIndex,
                    orgId: this.orgId
                })
            });

            const result = await response.json();

            if (result.success) {
                await this.processWorkflowStep(result.data.currentResponse);

                if (result.data.nextStepIndex !== stepIndex && !result.data.isComplete) {
                    await this.continueWorkflow(result.data.nextStepIndex);
                }
            }
        } catch (error) {
            console.error('Continue workflow error:', error);
        }
    }

    async makeDecision(choiceId) {
        if (!this.pendingDecision) {
            console.warn('No pending decision');
            return;
        }

        this.pendingDecision = null;

        try {
            const response = await Auth.authenticatedFetch('/api/workflows/app/decision', {
                method: 'POST',
                body: JSON.stringify({
                    workflowId: this.currentWorkflowId,
                    choiceId: choiceId
                })
            });

            const result = await response.json();

            if (result.success) {
                await this.processWorkflowStep(result.data.currentResponse);

                if (!result.data.isComplete) {
                    await this.continueWorkflow(result.data.nextStepIndex);
                }
            }
        } catch (error) {
            this.addMessage('assistant', `❌ Error: ${error.message}`, 'error');
        }
    }

    async sendMessage() {
        const input = document.getElementById('aiMessageInput');
        const message = input.value.trim();

        if (!message) return;

        input.value = '';
        this.addMessage('user', message);

        // If in guided workflow, send as follow-up
        if (this.currentWorkflowId) {
            // Handle as workflow message
            this.addMessage('assistant', 'Processing your request...', 'loading');
        } else {
            // Handle as general query to service
            await this.handleServiceQuery(message);
        }
    }

    async handleServiceQuery(query) {
        this.addMessage('assistant', 'Let me check that for you...', 'loading');

        // For now, show available capabilities
        const capabilities = this.service.getCapabilities();
        const context = capabilities.context;

        this.addMessage(
            'assistant',
            `Current service context:<br>` +
            `• Total workflows: ${context.totalWorkflows}<br>` +
            `• Filtered workflows: ${context.filteredWorkflows}<br>` +
            `• Current object: ${context.currentObject || 'None'}<br><br>` +
            `Available tools: ${capabilities.tools.map(t => t.name).join(', ')}`
        );
    }

    showHelp() {
        const capabilities = this.service.getCapabilities();

        let helpText = `<strong>${this.service.metadata.name}</strong><br><br>`;
        helpText += `${this.service.metadata.description}<br><br>`;
        helpText += `<strong>Available Tools:</strong><br>`;

        capabilities.tools.forEach(tool => {
            helpText += `• <strong>${tool.name}</strong>: ${tool.description}<br>`;
        });

        this.addMessage('assistant', helpText, 'help');
    }
}

// Export
window.AIAssistant = AIAssistant;
