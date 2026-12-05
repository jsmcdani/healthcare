/**
 * Workflow → Flow Converter Service
 * Handles workflow discovery, analysis, coalescing, and transformation
 */
class WorkflowConverterService extends BusinessService {
    constructor(orgId) {
        super(orgId);
        this.workflows = null;
        this.filteredWorkflows = null;
        this.currentObject = null;
        this.coalescingRecommendations = null;
        this.selectedWorkflows = new Set();
    }

    get metadata() {
        return {
            id: 'workflow-converter',
            name: 'Workflow → Flow Converter',
            description: 'Convert Salesforce Workflow Rules to Flows with AI-powered coalescing',
            icon: 'bi-diagram-3',
            category: 'converters',
            version: '2.3.0'
        };
    }

    async loadData() {
        console.log('Loading workflow data...');

        try {
            const response = await Auth.authenticatedFetch('/api/workflows/discover', {
                method: 'POST',
                body: JSON.stringify({ orgId: this.orgId })
            });

            const result = await response.json();

            if (result.success && result.data) {
                this.workflows = result.data.rules || [];
                this.filteredWorkflows = this.workflows;

                this.setCacheData('workflows', this.workflows);
                this.setCacheData('stats', {
                    totalRules: this.workflows.length,
                    totalActions: this.countActions(this.workflows),
                    objects: this.getUniqueObjects(this.workflows)
                });

                console.log(`✓ Loaded ${this.workflows.length} workflows`);
            } else {
                throw new Error(result.message || 'Failed to load workflows');
            }
        } catch (error) {
            console.error('Failed to load workflow data:', error);
            throw error;
        }
    }

    render(container) {
        // For now, load the existing workflow dashboard in iframe
        // TODO: Extract components and render natively
        container.innerHTML = `
            <iframe
                src="/workflow-dashboard.html"
                style="width: 100%; height: 100%; border: none; display: block;"
                id="workflowDashboardFrame"
            ></iframe>
        `;

        // Listen for messages from iframe (for future native integration)
        window.addEventListener('message', (event) => {
            if (event.data.type === 'workflow-selected') {
                this.handleWorkflowSelection(event.data.workflowIds);
            } else if (event.data.type === 'object-filter') {
                this.handleObjectFilter(event.data.objectName);
            }
        });
    }

    cleanup() {
        // Remove iframe if it exists
        const iframe = document.getElementById('workflowDashboardFrame');
        if (iframe) {
            iframe.remove();
        }
    }

    // ========================================
    // Data Access Methods for AI
    // ========================================

    getContext() {
        const stats = this.getCacheData('stats') || {};

        return {
            orgId: this.orgId,
            totalWorkflows: this.workflows?.length || 0,
            filteredWorkflows: this.filteredWorkflows?.length || 0,
            currentObject: this.currentObject,
            totalActions: stats.totalActions || 0,
            objects: stats.objects || [],
            selectedCount: this.selectedWorkflows.size,
            hasCoalescingAnalysis: this.coalescingRecommendations !== null
        };
    }

    getTools() {
        return [
            {
                name: 'filterByObject',
                description: 'Filter workflows by Salesforce object',
                parameters: {
                    objectName: 'string'
                },
                fn: async (params) => {
                    return await this.filterByObject(params.objectName);
                }
            },
            {
                name: 'analyzeCoalescing',
                description: 'Analyze workflows for coalescing opportunities',
                parameters: {
                    objectName: 'string (optional)'
                },
                fn: async (params) => {
                    return await this.analyzeCoalescing(params.objectName);
                }
            },
            {
                name: 'getWorkflowDetails',
                description: 'Get detailed information about specific workflows',
                parameters: {
                    workflowIds: 'array of workflow IDs'
                },
                fn: async (params) => {
                    return this.getWorkflowDetails(params.workflowIds);
                }
            },
            {
                name: 'getObjectBreakdown',
                description: 'Get workflow statistics broken down by object',
                fn: async () => {
                    return this.getObjectBreakdown();
                }
            },
            {
                name: 'transformWorkflows',
                description: 'Transform selected workflows to Flows',
                parameters: {
                    workflowIds: 'array of workflow IDs',
                    coalescingGroupId: 'string (optional)'
                },
                fn: async (params) => {
                    return await this.transformWorkflows(params);
                }
            }
        ];
    }

    getState() {
        return {
            ...super.getState(),
            hasWorkflows: this.workflows !== null && this.workflows.length > 0,
            isFiltered: this.currentObject !== null,
            hasSelection: this.selectedWorkflows.size > 0,
            currentStep: this.determineCurrentStep(),
            availableActions: this.getAvailableActions()
        };
    }

    // ========================================
    // Tool Implementations
    // ========================================

    async filterByObject(objectName) {
        console.log(`Filtering workflows by object: ${objectName}`);

        this.currentObject = objectName;
        this.filteredWorkflows = this.workflows.filter(w =>
            w.objectApiName === objectName || w.TableEnumOrId === objectName
        );

        this.emit('filter-changed', {
            objectName,
            count: this.filteredWorkflows.length
        });

        return {
            success: true,
            objectName,
            workflowCount: this.filteredWorkflows.length,
            workflows: this.filteredWorkflows
        };
    }

    async analyzeCoalescing(objectName = null) {
        console.log(`Analyzing coalescing for: ${objectName || 'all workflows'}`);

        const workflowsToAnalyze = objectName
            ? this.workflows.filter(w => w.objectApiName === objectName)
            : this.filteredWorkflows || this.workflows;

        try {
            const response = await Auth.authenticatedFetch('/api/workflows/analyze-coalescing', {
                method: 'POST',
                body: JSON.stringify({
                    workflows: workflowsToAnalyze,
                    objectName: objectName || this.currentObject
                })
            });

            const result = await response.json();

            if (result.success) {
                this.coalescingRecommendations = result.data;
                this.setCacheData('coalescing', result.data);

                this.emit('coalescing-analyzed', result.data);

                return {
                    success: true,
                    recommendations: result.data
                };
            } else {
                throw new Error(result.message || 'Coalescing analysis failed');
            }
        } catch (error) {
            console.error('Coalescing analysis error:', error);
            return {
                success: false,
                error: error.message
            };
        }
    }

    getWorkflowDetails(workflowIds) {
        const details = workflowIds.map(id => {
            const workflow = this.workflows.find(w => w.id === id);
            return workflow || null;
        }).filter(w => w !== null);

        return {
            success: true,
            workflows: details
        };
    }

    getObjectBreakdown() {
        const breakdown = {};

        this.workflows.forEach(workflow => {
            const obj = workflow.objectApiName || workflow.TableEnumOrId;
            if (!breakdown[obj]) {
                breakdown[obj] = {
                    objectName: obj,
                    count: 0,
                    actions: 0
                };
            }
            breakdown[obj].count++;
            breakdown[obj].actions += this.countActionsForWorkflow(workflow);
        });

        const sorted = Object.values(breakdown).sort((a, b) => b.count - a.count);

        return {
            success: true,
            breakdown: sorted,
            totalObjects: sorted.length
        };
    }

    async transformWorkflows(params) {
        console.log('Transforming workflows:', params);

        // This would call the transformation API
        // For now, return placeholder
        return {
            success: true,
            message: 'Transformation initiated',
            workflowIds: params.workflowIds
        };
    }

    // ========================================
    // Helper Methods
    // ========================================

    handleWorkflowSelection(workflowIds) {
        this.selectedWorkflows = new Set(workflowIds);
        this.emit('selection-changed', { count: this.selectedWorkflows.size });
    }

    handleObjectFilter(objectName) {
        this.filterByObject(objectName);
    }

    countActions(workflows) {
        return workflows.reduce((total, w) => {
            return total + this.countActionsForWorkflow(w);
        }, 0);
    }

    countActionsForWorkflow(workflow) {
        const metadata = workflow.Metadata || workflow.metadata || {};
        const actions = metadata.actions || [];
        return actions.length;
    }

    getUniqueObjects(workflows) {
        const objects = new Set();
        workflows.forEach(w => {
            const obj = w.objectApiName || w.TableEnumOrId;
            if (obj) objects.add(obj);
        });
        return Array.from(objects).sort();
    }

    determineCurrentStep() {
        if (!this.workflows) return 'uninitialized';
        if (!this.currentObject && !this.filteredWorkflows) return 'data-loaded';
        if (this.coalescingRecommendations) return 'analyzed';
        if (this.selectedWorkflows.size > 0) return 'selected';
        return 'filtered';
    }

    getAvailableActions() {
        const actions = [];

        if (this.workflows) {
            actions.push('filter', 'analyze');
        }
        if (this.filteredWorkflows && this.filteredWorkflows.length > 0) {
            actions.push('coalesce');
        }
        if (this.selectedWorkflows.size > 0) {
            actions.push('transform');
        }

        return actions;
    }
}

// Register the service when this script loads
window.addEventListener('DOMContentLoaded', () => {
    if (window.serviceRegistry) {
        window.serviceRegistry.register('workflow-converter', WorkflowConverterService);
    }
});

// Export
window.WorkflowConverterService = WorkflowConverterService;
