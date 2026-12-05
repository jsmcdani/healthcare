/**
 * Base class for all Business Services
 * Each service implements this interface to work with AI Assistant
 */
class BusinessService {
    constructor(orgId) {
        this.orgId = orgId;
        this.cache = new Map();
        this.state = {
            initialized: false,
            loading: false,
            error: null
        };
    }

    /**
     * Service metadata
     */
    get metadata() {
        return {
            id: 'base-service',
            name: 'Base Service',
            description: 'Base service class',
            icon: 'bi-gear',
            category: 'general'
        };
    }

    /**
     * Initialize the service - load initial data
     * @returns {Promise<void>}
     */
    async initialize() {
        this.state.loading = true;
        try {
            await this.loadData();
            this.state.initialized = true;
        } catch (error) {
            this.state.error = error.message;
            throw error;
        } finally {
            this.state.loading = false;
        }
    }

    /**
     * Load service-specific data
     * Override in subclasses
     */
    async loadData() {
        // Override in subclass
    }

    /**
     * Render the service UI into a container
     * @param {HTMLElement} container - DOM element to render into
     */
    render(container) {
        container.innerHTML = `
            <div class="text-center py-5">
                <p class="text-muted">Service UI not implemented</p>
            </div>
        `;
    }

    /**
     * Clean up when service is deactivated
     */
    cleanup() {
        // Override if needed
    }

    /**
     * Get current context data for AI Assistant
     * @returns {Object} - Service context data
     */
    getContext() {
        return {
            orgId: this.orgId,
            state: this.state
        };
    }

    /**
     * Get available tools/actions for AI Assistant
     * @returns {Array<{name: string, description: string, fn: Function}>}
     */
    getTools() {
        return [];
    }

    /**
     * Get current service state for AI decision making
     * @returns {Object}
     */
    getState() {
        return {
            ...this.state,
            serviceName: this.metadata.name,
            hasData: this.cache.size > 0
        };
    }

    /**
     * Get AI capabilities - combines context, tools, and state
     * This is the main interface for AI Assistant
     * @returns {Object}
     */
    getCapabilities() {
        return {
            service: this.metadata,
            context: this.getContext(),
            tools: this.getTools(),
            state: this.getState()
        };
    }

    /**
     * Handle tool execution from AI Assistant
     * @param {string} toolName - Name of tool to execute
     * @param {Object} params - Parameters for the tool
     * @returns {Promise<any>}
     */
    async executeTool(toolName, params) {
        const tool = this.getTools().find(t => t.name === toolName);
        if (!tool) {
            throw new Error(`Tool ${toolName} not found in service ${this.metadata.name}`);
        }
        return await tool.fn(params);
    }

    /**
     * Get cache data by key
     * @param {string} key
     * @returns {any}
     */
    getCacheData(key) {
        return this.cache.get(key);
    }

    /**
     * Set cache data
     * @param {string} key
     * @param {any} value
     */
    setCacheData(key, value) {
        this.cache.set(key, value);
    }

    /**
     * Emit event to notify listeners
     * @param {string} eventName
     * @param {any} data
     */
    emit(eventName, data) {
        const event = new CustomEvent(`service:${eventName}`, {
            detail: { service: this.metadata.id, data }
        });
        document.dispatchEvent(event);
    }
}

// Export for use in other modules
window.BusinessService = BusinessService;
