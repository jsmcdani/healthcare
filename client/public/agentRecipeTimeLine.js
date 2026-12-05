import { LightningElement, api, track } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { startWorkflow, continueWorkflow, executeUserChoice, completeWorkflow } from 'c/servientApiService';

export default class AgentRecipeTimeline extends LightningElement {
    @api context;
    
    @track timelineSteps = [];
    @track currentWorkflowId = null;
    @track currentSessionId = null;
    @track overallProgress = 0;
    @track currentStepNumber = 0;
    @track workflowTitle = '';
    @track workflowType = null;
    @track isWorkflowComplete = false;
    @track selectedService = null;
    @track availableServices = [];
    @track isProcessing = false;
    @track currentStepIndex = 1;

    connectedCallback() {
        console.log('🔌 Timeline: Connected');
        this.initializeServices();
    }

    initializeServices() {
        console.log('⚙️ Timeline: Initializing services');
        this.availableServices = [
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
        console.log('✅ Timeline: Services initialized:', this.availableServices.length);
    }

    handleServiceChange(event) {
        console.log('🔄 Timeline: Service changed to:', event.detail.value);
        this.selectedService = event.detail.value;
    }

    async handleStartAnalysis() {
        if (!this.selectedService || this.isProcessing) {
            console.log('🚫 Timeline: Cannot start - selectedService:', this.selectedService, 'isProcessing:', this.isProcessing);
            return;
        }

        console.log('🚀 Timeline: Starting analysis for', this.selectedService);
        this.isProcessing = true;
        
        try {
            this.currentSessionId = this.generateSessionId();
            const serviceInput = this.generateServiceInput(this.selectedService);
            const orgId = this.context?.orgId || 'ORG001';
            
            console.log('📞 Timeline: Calling startWorkflow with:', { orgId, service: this.selectedService, serviceInput });
            const workflowData = await startWorkflow(orgId, this.selectedService, serviceInput);
            console.log('✅ Timeline: Got workflow data:', workflowData);

            this.currentWorkflowId = workflowData.workflowId;
            this.workflowType = workflowData.workflowType;
            this.workflowTitle = this.getWorkflowDisplayName(workflowData.workflowType);
            this.currentStepIndex = workflowData.nextStepIndex;
            
            console.log('📤 Timeline: Processing first step');
            await this.processWorkflowStep(workflowData.currentResponse);
            
            console.log('➡️  Timeline: Starting continuation');
            await this.continueWorkflowExecution();

        } catch (error) {
            console.error('❌ Timeline: Start failed:', error);
            this.dispatchEvent(new ShowToastEvent({
                title: 'Start Failed',
                message: error.message,
                variant: 'error'
            }));
        } finally {
            console.log('🏁 Timeline: Start analysis finally block');
            this.isProcessing = false;
        }
    }

    async continueWorkflowExecution() {
        console.log('🔄 Timeline: Continue workflow, currentStepIndex:', this.currentStepIndex);
        
        try {
            let shouldContinue = true;
            
            while (shouldContinue && this.currentStepIndex < 10) {
                console.log('⏰ Timeline: Waiting 2 seconds for step', this.currentStepIndex);
                await this.delay(2000);
                
                console.log('📞 Timeline: Calling continueWorkflow for step', this.currentStepIndex);
                const nextStep = await continueWorkflow(
                    this.currentWorkflowId,
                    this.currentStepIndex
                );
                console.log('✅ Timeline: Got next step:', nextStep);

                await this.processWorkflowStep(nextStep.currentResponse);
                this.currentStepIndex = nextStep.nextStepIndex;

                if (nextStep.currentResponse.responseType === 'decision_required' || 
                    nextStep.isComplete) {
                    console.log('🛑 Timeline: Stopping - decision required or complete');
                    shouldContinue = false;
                }
            }
            console.log('🏆 Timeline: Workflow execution complete');
        } catch (error) {
            console.error('❌ Timeline: Continue workflow error:', error);
        }
    }

    async processWorkflowStep(jsonResponse) {
        console.log('📊 Timeline: Processing step:', jsonResponse.stepNumber, jsonResponse.responseType);
        
        this.updateTimelineStep(jsonResponse);
        
        console.log('📤 Timeline: Emitting workflowstep event to Agent');
        this.dispatchEvent(new CustomEvent('workflowstep', {
            detail: { 
                jsonResponse,
                sessionId: this.currentSessionId,
                workflowId: this.currentWorkflowId,
                workflowType: this.workflowType
            },
            bubbles: true,
            composed: true
        }));
    }

    @api
    async handleAgentDecision(decisionData) {
        if (!this.currentWorkflowId || this.isProcessing) {
            console.log('🚫 Timeline: Cannot handle agent decision - workflowId:', this.currentWorkflowId, 'isProcessing:', this.isProcessing);
            return;
        }

        console.log('🎯 Timeline: Received agent decision:', decisionData);
        this.isProcessing = true;

        try {
            console.log('📞 Timeline: Calling executeUserChoice');
            const executionResult = await executeUserChoice(
                this.currentWorkflowId,
                decisionData.choiceId,
                decisionData.customInput
            );
            console.log('✅ Timeline: Got execution result:', executionResult);

            await this.processWorkflowStep(executionResult.currentResponse);

            if (executionResult.currentResponse.agentDisplay.showProgress) {
                console.log('⏳ Timeline: Monitoring execution progress');
                await this.delay(3000);
                const completionResponse = await completeWorkflow(this.currentWorkflowId);
                console.log('✅ Timeline: Got completion response:', completionResponse);
                await this.processWorkflowStep(completionResponse);
            }

            if (executionResult.isComplete) {
                console.log('🎉 Timeline: Workflow completed');
                this.isWorkflowComplete = true;
                this.overallProgress = 100;
            }

        } catch (error) {
            console.error('❌ Timeline: Decision error:', error);
            this.dispatchEvent(new ShowToastEvent({
                title: 'Decision Error',
                message: error.message,
                variant: 'error'
            }));
        } finally {
            this.isProcessing = false;
        }
    }

    updateTimelineStep(jsonResponse) {
        console.log('📈 Timeline: Updating timeline step:', jsonResponse.stepNumber);
        
        const timelineData = jsonResponse.timelineDisplay;
        const stepNumber = jsonResponse.stepNumber;
        
        const existingIndex = this.timelineSteps.findIndex(step => step.stepNumber === stepNumber);
        
        const stepData = {
            id: `step_${stepNumber}_${this.currentWorkflowId}`,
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
            metrics: this.processMetrics(timelineData.metrics || [])
        };

        if (existingIndex >= 0) {
            console.log('🔄 Timeline: Updating existing step', stepNumber);
            this.timelineSteps[existingIndex] = stepData;
        } else {
            console.log('➕ Timeline: Adding new step', stepNumber);
            this.timelineSteps.push(stepData);
        }

        this.timelineSteps.sort((a, b) => a.stepNumber - b.stepNumber);
        this.timelineSteps = [...this.timelineSteps];
        
        this.updateProgress();
        this.checkCompletion(jsonResponse);
        
        console.log('📊 Timeline: Timeline updated - steps:', this.timelineSteps.length, 'progress:', this.overallProgress);
    }

    updateProgress() {
        if (this.timelineSteps.length === 0) {
            this.overallProgress = 0;
            this.currentStepNumber = 0;
            return;
        }

        let totalProgress = 0;
        this.timelineSteps.forEach(step => {
            if (step.isComplete) totalProgress += 100;
            else if (step.isInProgress) totalProgress += step.progress || 50;
            else if (step.isWaiting) totalProgress += step.progress || 0;
        });

        this.overallProgress = Math.round(totalProgress / this.timelineSteps.length);
        this.currentStepNumber = Math.max(...this.timelineSteps.map(s => s.stepNumber));
        
        console.log('📊 Timeline: Progress updated:', this.overallProgress, '%');
    }

    checkCompletion(jsonResponse) {
        if (jsonResponse.responseType === 'workflow_complete' || 
            jsonResponse.responseType === 'export_complete') {
            console.log('✅ Timeline: Workflow marked as complete');
            this.isWorkflowComplete = true;
            this.overallProgress = 100;
        }
    }

    processMetrics(metrics) {
        return metrics.map(metric => ({
            key: metric.key || Date.now(),
            label: metric.label,
            value: metric.value
        }));
    }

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

    handleViewSummary() {
        this.dispatchEvent(new ShowToastEvent({
            title: 'Workflow Summary',
            message: `${this.workflowTitle}: ${this.timelineSteps.filter(s => s.isComplete).length}/${this.timelineSteps.length} steps completed`,
            variant: this.isWorkflowComplete ? 'success' : 'info'
        }));
    }

    generateSessionId() {
        return 'SESSION_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }

    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    get hasActiveWorkflow() {
        return this.currentWorkflowId !== null;
    }

    get cannotStartAnalysis() {
        return !this.selectedService || this.isProcessing || this.hasActiveWorkflow;
    }
}