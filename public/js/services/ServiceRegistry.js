/**
 * Central registry for all Business Services
 * Manages service lifecycle and provides service discovery
 */
class ServiceRegistry {
    constructor() {
        this.services = new Map();
        this.activeService = null;
        this.activeServiceInstance = null;
    }

    /**
     * Register a service class
     * @param {string} id - Unique service identifier
     * @param {Class} ServiceClass - Service class (extends BusinessService)
     */
    register(id, ServiceClass) {
        if (this.services.has(id)) {
            console.warn(`Service ${id} is already registered. Overwriting.`);
        }
        this.services.set(id, ServiceClass);
        console.log(`✓ Registered service: ${id}`);
    }

    /**
     * Get list of all registered services
     * @returns {Array<{id: string, metadata: Object}>}
     */
    getAll() {
        const services = [];
        for (const [id, ServiceClass] of this.services) {
            // Create temporary instance to get metadata
            const tempInstance = new ServiceClass('temp');
            services.push({
                id,
                metadata: tempInstance.metadata
            });
        }
        return services;
    }

    /**
     * Get services by category
     * @param {string} category
     * @returns {Array<{id: string, metadata: Object}>}
     */
    getByCategory(category) {
        return this.getAll().filter(s => s.metadata.category === category);
    }

    /**
     * Create a service instance
     * @param {string} id - Service ID
     * @param {string} orgId - Organization ID
     * @returns {BusinessService}
     */
    createInstance(id, orgId) {
        const ServiceClass = this.services.get(id);
        if (!ServiceClass) {
            throw new Error(`Service ${id} not found in registry`);
        }
        return new ServiceClass(orgId);
    }

    /**
     * Activate a service (deactivates current if any)
     * @param {string} id - Service ID
     * @param {string} orgId - Organization ID
     * @returns {Promise<BusinessService>}
     */
    async activate(id, orgId) {
        // Cleanup current service if any
        if (this.activeServiceInstance) {
            this.activeServiceInstance.cleanup();
            this.activeServiceInstance = null;
        }

        // Create and initialize new service
        const service = this.createInstance(id, orgId);
        await service.initialize();

        this.activeService = id;
        this.activeServiceInstance = service;

        // Emit activation event
        document.dispatchEvent(new CustomEvent('service:activated', {
            detail: { serviceId: id, service }
        }));

        console.log(`✓ Activated service: ${id}`);
        return service;
    }

    /**
     * Get currently active service instance
     * @returns {BusinessService|null}
     */
    getActive() {
        return this.activeServiceInstance;
    }

    /**
     * Get currently active service ID
     * @returns {string|null}
     */
    getActiveId() {
        return this.activeService;
    }

    /**
     * Check if a service is registered
     * @param {string} id
     * @returns {boolean}
     */
    has(id) {
        return this.services.has(id);
    }

    /**
     * Get service metadata without creating instance
     * @param {string} id
     * @returns {Object|null}
     */
    getMetadata(id) {
        const ServiceClass = this.services.get(id);
        if (!ServiceClass) return null;

        const tempInstance = new ServiceClass('temp');
        return tempInstance.metadata;
    }
}

// Create global registry instance
window.serviceRegistry = new ServiceRegistry();

// Export
window.ServiceRegistry = ServiceRegistry;
