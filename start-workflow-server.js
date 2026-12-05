import config from './config/index.js';
import logger from './src/utils/logger.js';
import { ServientApp } from './src/index.js';

async function startWorkflowServer() {
    try {
        logger.info('Starting Servient with WorkflowDiscoveryService focus...');
        
        // Create app with minimal services to avoid MetadataIngestionService issues
        const app = new ServientApp();
        
        // Override service initialization to skip problematic services
        const originalInitialize = app.orchestrator.initialize.bind(app.orchestrator);
        app.orchestrator.initialize = async function() {
            // Initialize core services only
            logger.info('Initializing core services for workflow discovery...');
            
            // Initialize event system
            if (this.eventSystem) {
                await this.eventSystem.initialize();
            }
            
            // Initialize storage
            if (this.storage) {
                await this.storage.initialize();
            }
            
            // Initialize ValidationService
            if (this.services.validation) {
                await this.services.validation.initialize();
                logger.info('ValidationService initialized');
            }
            
            // Initialize PromptService
            if (this.services.prompt) {
                await this.services.prompt.initialize();
                logger.info('PromptService initialized');
            }
            
            // Initialize SalesforceService
            if (this.services.salesforce) {
                await this.services.salesforce.initialize();
                logger.info('SalesforceService initialized');
            }
            
            // Initialize WorkflowDiscoveryService
            if (this.services.workflowDiscovery) {
                await this.services.workflowDiscovery.initialize();
                logger.info('WorkflowDiscoveryService initialized');
            }
            
            // Skip MetadataIngestionService for now
            logger.info('Skipping MetadataIngestionService to avoid initialization issues');
            
            // Set initialized flag
            this.initialized = true;
            logger.info('Core services initialized successfully');
        };
        
        await app.initialize();
        
        const server = app.listen();
        logger.info(`🚀 Workflow-focused server running on http://localhost:${config.port}`);
        logger.info(`📊 Dashboard: http://localhost:${config.port}/workflow-dashboard.html`);
        
        // Keep alive
        process.on('SIGTERM', () => {
            logger.info('Received SIGTERM, shutting down...');
            server.close(() => process.exit(0));
        });
        
        process.on('SIGINT', () => {
            logger.info('Received SIGINT, shutting down...');
            server.close(() => process.exit(0)); 
        });
        
    } catch (error) {
        logger.error('Failed to start workflow server:', error);
        process.exit(1);
    }
}

startWorkflowServer();