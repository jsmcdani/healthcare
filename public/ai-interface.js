// AI Interface JavaScript - Recreating LWC AgentRecipeTimeline behavior

class AIWorkflowManager {
    constructor() {
        // State management (mirrors LWC @track properties)
        this.state = {
            timelineSteps: [],
            currentWorkflowId: null,
            currentSessionId: null,
            overallProgress: 0,
            currentStepNumber: 0,
            workflowTitle: '',
            workflowType: null,
            isWorkflowComplete: false,
            selectedService: null,
            availableServices: [],
            isProcessing: false,
            currentStepIndex: 1
        };
        
        // DOM elements
        this.elements = {};
        
        this.initialize();
    }
    
    initialize() {
        console.log('🔌 AI Interface: Initializing');
        this.cacheElements();
        this.initializeServices();
        this.bindEvents();
        this.updateUI();
        console.log('✅ AI Interface: Initialized');
    }
    
    cacheElements() {
        this.elements = {
            serviceSelector: document.getElementById('serviceSelector'),
            startAnalysisBtn: document.getElementById('startAnalysisBtn'),
            viewSummaryBtn: document.getElementById('viewSummaryBtn'),
            timelineContainer: document.getElementById('timelineContainer'),
            noWorkflowState: document.getElementById('noWorkflowState'),
            workflowTitle: document.getElementById('workflowTitle'),
            progressBar: document.getElementById('progressBar'),
            progressText: document.getElementById('progressText'),
            timelineSteps: document.getElementById('timelineSteps')
        };
    }
    
    initializeServices() {
        console.log('⚙️ AI Interface: Initializing services');
        this.state.availableServices = [
            { 
                label: 'Label Inspector Service', 
                value: 'LabelInspectorService',
                status: 'active'
            },
            { 
                label: 'Metadata Inspection Service', 
                value: 'MetadataInspectionService',
                status: 'active'
            },
            { 
                label: 'Platform Cache Service', 
                value: 'PlatformCacheService',
                status: 'maintenance'
            },
            { 
                label: 'Business Intelligence Service', 
                value: 'BusinessIntelligenceService',
                status: 'active'
            },
            { 
                label: 'Workflow Orchestration Service', 
                value: 'WorkflowOrchestrationService',
                status: 'active'
            }
        ];
        console.log('✅ AI Interface: Services initialized:', this.state.availableServices.length);
    }
    
    bindEvents() {
        this.elements.serviceSelector.addEventListener('change', (e) => {
            this.handleServiceChange(e.target.value);
        });
        
        this.elements.startAnalysisBtn.addEventListener('click', () => {
            this.handleStartAnalysis();
        });
        
        this.elements.viewSummaryBtn.addEventListener('click', () => {
            this.handleViewSummary();
        });
    }
    
    handleServiceChange(value) {
        console.log('🔄 AI Interface: Service changed to:', value);
        this.state.selectedService = value;
        this.updateUI();
    }
    
    async handleStartAnalysis() {
        if (!this.state.selectedService || this.state.isProcessing) {
            console.log('🚫 AI Interface: Cannot start - selectedService:', this.state.selectedService, 'isProcessing:', this.state.isProcessing);
            return;
        }

        console.log('🚀 AI Interface: Starting analysis for', this.state.selectedService);
        this.state.isProcessing = true;
        this.updateUI();
        
        try {
            this.state.currentSessionId = this.generateSessionId();
            const serviceInput = this.generateServiceInput(this.state.selectedService);
            const orgId = 'ORG001'; // Default org for local testing
            
            console.log('📞 AI Interface: Starting workflow simulation');
            
            // Simulate the workflow start (replace with real API call)
            const workflowData = await this.simulateWorkflowStart(this.state.selectedService, serviceInput);
            
            this.state.currentWorkflowId = workflowData.workflowId;
            this.state.workflowType = workflowData.workflowType;
            this.state.workflowTitle = this.getWorkflowDisplayName(workflowData.workflowType);
            this.state.currentStepIndex = workflowData.nextStepIndex;
            
            this.updateUI();
            
            console.log('📤 AI Interface: Processing first step');
            await this.processWorkflowStep(workflowData.currentResponse);
            
            console.log('➡️ AI Interface: Starting continuation');
            await this.continueWorkflowExecution();

        } catch (error) {
            console.error('❌ AI Interface: Start failed:', error);
            this.showToast('Start Failed', error.message, 'danger');
        } finally {
            console.log('🏁 AI Interface: Start analysis finally block');
            this.state.isProcessing = false;
            this.updateUI();
        }
    }
    
    async continueWorkflowExecution() {
        console.log('🔄 AI Interface: Continue workflow, currentStepIndex:', this.state.currentStepIndex);
        
        try {
            let shouldContinue = true;
            
            while (shouldContinue && this.state.currentStepIndex < 5) { // Limit to 5 steps for demo
                console.log('⏰ AI Interface: Waiting 2 seconds for step', this.state.currentStepIndex);
                await this.delay(2000);
                
                console.log('📞 AI Interface: Simulating continue workflow for step', this.state.currentStepIndex);
                const nextStep = await this.simulateContinueWorkflow(this.state.currentStepIndex);
                
                await this.processWorkflowStep(nextStep.currentResponse);
                this.state.currentStepIndex = nextStep.nextStepIndex;

                if (nextStep.currentResponse.responseType === 'decision_required' || 
                    nextStep.isComplete) {
                    console.log('🛑 AI Interface: Stopping - decision required or complete');
                    shouldContinue = false;
                }
            }
            console.log('🏆 AI Interface: Workflow execution complete');
        } catch (error) {
            console.error('❌ AI Interface: Continue workflow error:', error);
        }
    }
    
    async processWorkflowStep(jsonResponse) {
        console.log('📊 AI Interface: Processing step:', jsonResponse.stepNumber, jsonResponse.responseType);
        
        this.updateTimelineStep(jsonResponse);
        
        // In a real implementation, this would emit events to other components
        console.log('📤 AI Interface: Step processed for sessionId:', this.state.currentSessionId);
    }
    
    updateTimelineStep(jsonResponse) {
        console.log('📈 AI Interface: Updating timeline step:', jsonResponse.stepNumber);
        
        const timelineData = jsonResponse.timelineDisplay;
        const stepNumber = jsonResponse.stepNumber;
        
        const existingIndex = this.state.timelineSteps.findIndex(step => step.stepNumber === stepNumber);
        
        const stepData = {
            id: `step_${stepNumber}_${this.state.currentWorkflowId}`,
            stepNumber,
            title: timelineData.stepTitle,
            description: timelineData.description || '',
            businessContext: timelineData.businessContext || '',
            status: timelineData.status,
            progress: timelineData.progress || 0,
            estimatedDuration: timelineData.estimatedDuration || null,
            timestamp: jsonResponse.timestamp || new Date().toISOString(),
            
            isComplete: timelineData.status === 'complete',
            isInProgress: timelineData.status === 'in_progress',
            isWaiting: timelineData.status === 'waiting_input' || timelineData.status === 'pending',
            isFailed: timelineData.status === 'failed' || timelineData.status === 'error',
            
            statusLabel: this.getStatusLabel(timelineData.status),
            statusVariant: this.getStatusVariant(timelineData.status),
            
            hasMetrics: timelineData.metrics && timelineData.metrics.length > 0,
            metrics: this.processMetrics(timelineData.metrics || []),
            
            hasServiceCalls: timelineData.serviceCalls && timelineData.serviceCalls.length > 0,
            serviceCalls: this.processServiceCalls(timelineData.serviceCalls || [])
        };

        if (existingIndex >= 0) {
            console.log('🔄 AI Interface: Updating existing step', stepNumber);
            this.state.timelineSteps[existingIndex] = stepData;
        } else {
            console.log('➕ AI Interface: Adding new step', stepNumber);
            this.state.timelineSteps.push(stepData);
        }

        this.state.timelineSteps.sort((a, b) => a.stepNumber - b.stepNumber);
        
        this.updateProgress();
        this.checkCompletion(jsonResponse);
        this.updateUI();
        
        console.log('📊 AI Interface: Timeline updated - steps:', this.state.timelineSteps.length, 'progress:', this.state.overallProgress);
    }
    
    updateProgress() {
        if (this.state.timelineSteps.length === 0) {
            this.state.overallProgress = 0;
            this.state.currentStepNumber = 0;
            return;
        }

        let totalProgress = 0;
        this.state.timelineSteps.forEach(step => {
            if (step.isComplete) totalProgress += 100;
            else if (step.isInProgress) totalProgress += step.progress || 50;
            else if (step.isWaiting) totalProgress += step.progress || 0;
        });

        this.state.overallProgress = Math.round(totalProgress / this.state.timelineSteps.length);
        this.state.currentStepNumber = Math.max(...this.state.timelineSteps.map(s => s.stepNumber));
        
        console.log('📊 AI Interface: Progress updated:', this.state.overallProgress, '%');
    }
    
    checkCompletion(jsonResponse) {
        if (jsonResponse.responseType === 'workflow_complete' || 
            jsonResponse.responseType === 'export_complete') {
            console.log('✅ AI Interface: Workflow marked as complete');
            this.state.isWorkflowComplete = true;
            this.state.overallProgress = 100;
        }
    }
    
    updateUI() {
        // Update service selector state
        this.elements.startAnalysisBtn.disabled = !this.state.selectedService || this.state.isProcessing || this.hasActiveWorkflow();
        this.elements.serviceSelector.disabled = this.state.isProcessing || this.hasActiveWorkflow();
        
        // Toggle processing state
        document.body.classList.toggle('processing', this.state.isProcessing);
        
        // Show/hide timeline vs no workflow state
        if (this.hasActiveWorkflow()) {
            this.elements.timelineContainer.classList.remove('d-none');
            this.elements.noWorkflowState.classList.add('d-none');
            
            // Update workflow title
            this.elements.workflowTitle.textContent = this.state.workflowTitle;
            
            // Update progress bar
            this.elements.progressBar.style.width = `${this.state.overallProgress}%`;
            this.elements.progressBar.setAttribute('aria-valuenow', this.state.overallProgress);
            this.elements.progressText.textContent = `Progress: ${this.state.overallProgress}% • Step ${this.state.currentStepNumber}`;
            
            // Show summary button if complete
            if (this.state.isWorkflowComplete) {
                this.elements.viewSummaryBtn.classList.remove('d-none');
            }
            
            // Render timeline steps
            this.renderTimelineSteps();
            
        } else {
            this.elements.timelineContainer.classList.add('d-none');
            this.elements.noWorkflowState.classList.remove('d-none');
        }
    }
    
    renderTimelineSteps() {
        const container = this.elements.timelineSteps;
        container.innerHTML = '';
        
        this.state.timelineSteps.forEach(step => {
            const stepElement = this.createTimelineStepElement(step);
            container.appendChild(stepElement);
        });
    }
    
    createTimelineStepElement(step) {
        const stepDiv = document.createElement('div');
        stepDiv.className = 'timeline-step';
        stepDiv.setAttribute('data-step-id', step.id);
        
        // Step indicator
        const indicatorDiv = document.createElement('div');
        indicatorDiv.className = 'step-indicator';
        
        const iconElement = document.createElement('i');
        iconElement.className = 'bi step-icon';
        
        if (step.isComplete) {
            iconElement.classList.add('bi-check-circle-fill', 'complete');
        } else if (step.isInProgress) {
            iconElement.classList.add('bi-arrow-clockwise', 'in-progress', 'spinning');
        } else if (step.isWaiting) {
            iconElement.classList.add('bi-clock', 'waiting');
        } else if (step.isFailed) {
            iconElement.classList.add('bi-x-circle-fill', 'failed');
        }
        
        indicatorDiv.appendChild(iconElement);
        
        // Step content
        const contentDiv = document.createElement('div');
        contentDiv.className = 'step-content';
        
        // Step header
        const headerDiv = document.createElement('div');
        headerDiv.className = 'step-header';
        
        const titleElement = document.createElement('h6');
        titleElement.className = 'step-title';
        titleElement.textContent = step.title;
        
        const badgeElement = document.createElement('span');
        badgeElement.className = `status-badge ${step.statusVariant}`;
        badgeElement.textContent = step.statusLabel;
        
        headerDiv.appendChild(titleElement);
        headerDiv.appendChild(badgeElement);
        
        contentDiv.appendChild(headerDiv);
        
        // Description
        if (step.description) {
            const descElement = document.createElement('p');
            descElement.className = 'step-description';
            descElement.textContent = step.description;
            contentDiv.appendChild(descElement);
        }
        
        // Business context
        if (step.businessContext) {
            const contextElement = document.createElement('div');
            contextElement.className = 'business-context';
            contextElement.innerHTML = `<strong>Business Context:</strong> ${step.businessContext}`;
            contentDiv.appendChild(contextElement);
        }
        
        // Estimated duration
        if (step.estimatedDuration) {
            const timingElement = document.createElement('div');
            timingElement.className = 'step-timing';
            timingElement.innerHTML = `<i class="bi bi-clock"></i> <span>Estimated: ${step.estimatedDuration}</span>`;
            contentDiv.appendChild(timingElement);
        }
        
        // Metrics
        if (step.hasMetrics) {
            const metricsElement = document.createElement('div');
            metricsElement.className = 'step-metrics';
            
            step.metrics.forEach(metric => {
                const metricItem = document.createElement('div');
                metricItem.className = 'metric-item';
                metricItem.innerHTML = `
                    <span class="metric-label">${metric.label}:</span>
                    <span class="metric-value">${metric.value}</span>
                `;
                metricsElement.appendChild(metricItem);
            });
            
            contentDiv.appendChild(metricsElement);
        }

        // Service Calls with Cache Strategy
        if (step.hasServiceCalls) {
            const serviceCallsElement = document.createElement('div');
            serviceCallsElement.className = 'step-service-calls';
            
            const headerElement = document.createElement('div');
            headerElement.className = 'service-calls-header';
            headerElement.innerHTML = `<i class="bi bi-layers"></i> <strong>Service Calls & Cache Strategy</strong>`;
            serviceCallsElement.appendChild(headerElement);
            
            step.serviceCalls.forEach(call => {
                const callItem = document.createElement('div');
                callItem.className = 'service-call-item';
                
                const strategyBadge = this.createCacheStrategyBadge(call.cacheStrategy);
                
                callItem.innerHTML = `
                    <div class="service-call-info">
                        <div class="service-name">${call.service}.${call.method}</div>
                        <div class="cache-details">
                            ${strategyBadge}
                            <span class="cache-meta">
                                ${call.cacheLevel} • TTL:${call.ttl}s • 
                                ${call.businessMetadata ? 'Business Metadata' : 'No Business Metadata'} • 
                                ${call.executionTime}ms
                            </span>
                        </div>
                    </div>
                `;
                serviceCallsElement.appendChild(callItem);
            });
            
            contentDiv.appendChild(serviceCallsElement);
        }
        
        stepDiv.appendChild(indicatorDiv);
        stepDiv.appendChild(contentDiv);
        
        return stepDiv;
    }
    
    // Utility methods (mirrors LWC methods)
    generateServiceInput(serviceValue) {
        const inputMap = {
            'LabelInspectorService': 'Analyze label mismatches for Account object',
            'MetadataInspectionService': 'Analyze metadata dependencies',
            'PlatformCacheService': 'Analyze platform cache usage',
            'BusinessIntelligenceService': 'Generate business intelligence report',
            'WorkflowOrchestrationService': 'Analyze workflow optimization opportunities'
        };
        return inputMap[serviceValue] || 'Analyze using selected service';
    }
    
    getStatusLabel(status) {
        const labels = {
            'complete': 'Complete',
            'in_progress': 'In Progress', 
            'waiting_input': 'Awaiting Input',
            'pending': 'Pending',
            'failed': 'Failed',
            'error': 'Error'
        };
        return labels[status] || 'Unknown';
    }
    
    getStatusVariant(status) {
        const variants = {
            'complete': 'success',
            'in_progress': 'warning',
            'waiting_input': 'inverse',
            'pending': 'inverse', 
            'failed': 'error',
            'error': 'error'
        };
        return variants[status] || 'inverse';
    }
    
    getWorkflowDisplayName(workflowType) {
        const names = {
            'labelAnalysis': 'Label Mismatch Analysis',
            'metadataInspection': 'Metadata Dependency Analysis',
            'workflowOptimization': 'Workflow Optimization'
        };
        return names[workflowType] || 'Analysis Workflow';
    }
    
    processMetrics(metrics) {
        return metrics.map(metric => ({
            key: metric.key || Date.now(),
            label: metric.label,
            value: metric.value
        }));
    }

    processServiceCalls(serviceCalls) {
        return serviceCalls.map(call => ({
            service: call.service,
            method: call.method,
            cacheStrategy: call.cacheStrategy,
            cacheLevel: call.cacheLevel,
            businessMetadata: call.businessMetadata,
            ttl: call.ttl,
            cacheHit: call.cacheHit,
            executionTime: call.executionTime,
            timestamp: call.timestamp
        }));
    }

    createCacheStrategyBadge(strategy) {
        const badgeSpan = document.createElement('span');
        badgeSpan.className = 'cache-strategy-badge';
        
        switch (strategy) {
            case 'local-first':
                badgeSpan.className += ' badge bg-success';
                badgeSpan.innerHTML = '<i class="bi bi-hdd-stack"></i> Local First';
                break;
            case 'redis-only':
                badgeSpan.className += ' badge bg-primary';
                badgeSpan.innerHTML = '<i class="bi bi-server"></i> Redis Only';
                break;
            case 'redis-first':
                badgeSpan.className += ' badge bg-info';
                badgeSpan.innerHTML = '<i class="bi bi-speedometer2"></i> Redis First';
                break;
            case 'direct':
                badgeSpan.className += ' badge bg-warning';
                badgeSpan.innerHTML = '<i class="bi bi-arrow-through-heart"></i> Direct';
                break;
            default:
                badgeSpan.className += ' badge bg-secondary';
                badgeSpan.innerHTML = '<i class="bi bi-question-circle"></i> Unknown';
        }
        
        return badgeSpan.outerHTML;
    }
    
    handleViewSummary() {
        const completedSteps = this.state.timelineSteps.filter(s => s.isComplete).length;
        const totalSteps = this.state.timelineSteps.length;
        const message = `${this.state.workflowTitle}: ${completedSteps}/${totalSteps} steps completed`;
        
        this.showToast('Workflow Summary', message, this.state.isWorkflowComplete ? 'success' : 'info');
    }
    
    generateSessionId() {
        return 'SESSION_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }
    
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
    
    hasActiveWorkflow() {
        return this.state.currentWorkflowId !== null;
    }
    
    showToast(title, message, variant = 'info') {
        // Simple toast implementation
        console.log(`${variant.toUpperCase()}: ${title} - ${message}`);
        alert(`${title}: ${message}`);
    }
    
    // Simulation methods (replace with real API calls)
    async simulateWorkflowStart(service, input) {
        // Call the real interactive workflow API
        const response = await fetch('/api/workflows/app/start', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                serviceType: service,
                userInput: input,
                options: {
                    interactive: true,
                    userId: 'ai-interface-user',
                    promptType: 'interactive'
                }
            })
        });

        if (!response.ok) {
            throw new Error(`API call failed: ${response.status} ${response.statusText}`);
        }

        const result = await response.json();
        
        if (!result.success) {
            throw new Error(result.error || 'Workflow start failed');
        }

        console.log('🌟 AI Interface: Real workflow started:', result);
        return result.data;
    }
    
    async simulateContinueWorkflow(stepIndex) {
        // Call the real continue workflow API
        const response = await fetch('/api/workflows/app/continue', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                workflowId: this.state.currentWorkflowId,
                stepIndex: stepIndex,
                userDecision: null
            })
        });

        if (!response.ok) {
            throw new Error(`Continue API call failed: ${response.status} ${response.statusText}`);
        }

        const result = await response.json();
        
        if (!result.success) {
            throw new Error(result.error || 'Workflow continue failed');
        }

        console.log('➡️ AI Interface: Real workflow continued:', result);
        return result.data;
    }
}

// Initialize the AI Workflow Manager when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    console.log('🚀 Initializing AI Workflow Manager');
    window.aiWorkflowManager = new AIWorkflowManager();
});