// src/mcp/tools/salesforce-tools.js
import { Logger } from '../../utils/logger.js';
import { SalesforceError } from '../../utils/errors.js';

export class SalesforceTools {
  constructor(server) {
    this.server = server;
    this.logger = new Logger('SalesforceTools');
    this.registerTools();
  }
  
  registerTools() {
    // Salesforce Query Tool
    this.server.registerTool({
      name: 'salesforce_query',
      description: 'Execute SOQL query against Salesforce org',
      inputSchema: {
        type: 'object',
        properties: {
          soql: { 
            type: 'string', 
            description: 'SOQL query string' 
          },
          useCache: { 
            type: 'boolean', 
            description: 'Whether to use cache',
            default: true 
          }
        },
        required: ['soql']
      },
      handler: async (params, context) => {
        const { soql, useCache = true } = params;
        const { orgId, sfConnector } = context;
        
        if (!sfConnector) {
          throw new SalesforceError('Salesforce connection not available');
        }
        
        try {
          const result = await sfConnector.query(soql, useCache);
          
          return {
            success: true,
            records: result.records,
            totalSize: result.totalSize,
            done: result.done,
            cached: useCache
          };
        } catch (error) {
          throw new SalesforceError(`Query failed: ${error.message}`);
        }
      }
    });
    
    // Get Salesforce Record Tool
    this.server.registerTool({
      name: 'salesforce_get_record',
      description: 'Retrieve a specific Salesforce record',
      inputSchema: {
        type: 'object',
        properties: {
          type: { 
            type: 'string', 
            description: 'Salesforce object type (e.g., Account, Contact)' 
          },
          id: { 
            type: 'string', 
            description: 'Salesforce record ID' 
          },
          fields: {
            type: 'array',
            items: { type: 'string' },
            description: 'Specific fields to retrieve'
          }
        },
        required: ['type', 'id']
      },
      handler: async (params, context) => {
        const { type, id, fields } = params;
        const { sfConnector } = context;
        
        if (!sfConnector) {
          throw new SalesforceError('Salesforce connection not available');
        }
        
        try {
          const record = await sfConnector.getRecord(type, id, fields);
          return { success: true, record };
        } catch (error) {
          throw new SalesforceError(`Get record failed: ${error.message}`);
        }
      }
    });
    
    // Create Salesforce Record Tool
    this.server.registerTool({
      name: 'salesforce_create_record',
      description: 'Create a new Salesforce record',
      inputSchema: {
        type: 'object',
        properties: {
          type: { 
            type: 'string', 
            description: 'Salesforce object type' 
          },
          data: { 
            type: 'object', 
            description: 'Record data' 
          }
        },
        required: ['type', 'data']
      },
      handler: async (params, context) => {
        const { type, data } = params;
        const { sfConnector } = context;
        
        if (!sfConnector) {
          throw new SalesforceError('Salesforce connection not available');
        }
        
        try {
          const result = await sfConnector.createRecord(type, data);
          return { 
            success: true, 
            id: result.id,
            created: true 
          };
        } catch (error) {
          throw new SalesforceError(`Create record failed: ${error.message}`);
        }
      }
    });
    
    // Describe Salesforce Object Tool
    this.server.registerTool({
      name: 'salesforce_describe',
      description: 'Get metadata for a Salesforce object',
      inputSchema: {
        type: 'object',
        properties: {
          type: { 
            type: 'string', 
            description: 'Salesforce object type to describe' 
          }
        },
        required: ['type']
      },
      handler: async (params, context) => {
        const { type } = params;
        const { sfConnector } = context;
        
        if (!sfConnector) {
          throw new SalesforceError('Salesforce connection not available');
        }
        
        try {
          const describe = await sfConnector.describe(type);
          return { 
            success: true, 
            metadata: {
              name: describe.name,
              label: describe.label,
              fields: describe.fields.map(f => ({
                name: f.name,
                label: f.label,
                type: f.type,
                required: !f.nillable,
                updateable: f.updateable
              }))
            }
          };
        } catch (error) {
          throw new SalesforceError(`Describe failed: ${error.message}`);
        }
      }
    });
    
    // Generate Apex Trigger Tool
    this.server.registerTool({
      name: 'generate_apex_trigger',
      description: 'Generate Salesforce Apex trigger code',
      inputSchema: {
        type: 'object',
        properties: {
          objectType: { 
            type: 'string', 
            description: 'Salesforce object type for the trigger' 
          },
          triggerType: { 
            type: 'string', 
            enum: ['before', 'after'],
            description: 'Trigger timing' 
          },
          events: {
            type: 'array',
            items: { 
              type: 'string',
              enum: ['insert', 'update', 'delete', 'undelete']
            },
            description: 'Trigger events'
          },
          requirements: { 
            type: 'string', 
            description: 'Business requirements for the trigger' 
          }
        },
        required: ['objectType', 'triggerType', 'events', 'requirements']
      },
      handler: async (params, context) => {
        const { objectType, triggerType, events, requirements } = params;
        const { sfConnector } = context;
        
        // Get object metadata for better code generation
        let objectMetadata = null;
        if (sfConnector) {
          try {
            objectMetadata = await sfConnector.describe(objectType);
          } catch (error) {
            this.logger.warn('Could not get object metadata:', error);
          }
        }
        
        // Generate trigger code (this would typically call an AI service)
        const triggerName = `${objectType}Trigger`;
        const handlerName = `${objectType}TriggerHandler`;
        
        const triggerCode = this.generateTriggerTemplate({
          objectType,
          triggerType,
          events,
          requirements,
          triggerName,
          handlerName,
          objectMetadata
        });
        
        const handlerCode = this.generateHandlerTemplate({
          objectType,
          triggerType,
          events,
          requirements,
          handlerName,
          objectMetadata
        });
        
        return {
          success: true,
          generated: {
            trigger: {
              name: triggerName,
              code: triggerCode
            },
            handler: {
              name: handlerName,
              code: handlerCode
            }
          },
          metadata: {
            objectType,
            triggerType,
            events,
            requirements
          }
        };
      }
    });
  }
  
  generateTriggerTemplate({ objectType, triggerType, events, triggerName, handlerName }) {
    const eventsStr = events.join(', ');
    
    return `trigger ${triggerName} on ${objectType} (${triggerType} ${eventsStr}) {
    // Generated trigger for ${objectType}
    // Events: ${eventsStr}
    
    ${handlerName}.handle();
}`;
  }
  
  generateHandlerTemplate({ objectType, triggerType, events, requirements, handlerName, objectMetadata }) {
    const fields = objectMetadata?.fields?.slice(0, 5).map(f => f.name).join(', ') || 'Id, Name';
    
    return `public class ${handlerName} {
    
    public static void handle() {
        if (Trigger.is${triggerType.charAt(0).toUpperCase() + triggerType.slice(1)}) {
            ${events.map(event => `
            if (Trigger.is${event.charAt(0).toUpperCase() + event.slice(1)}) {
                handle${event.charAt(0).toUpperCase() + event.slice(1)}();
            }`).join('')}
        }
    }
    
    ${events.map(event => `
    private static void handle${event.charAt(0).toUpperCase() + event.slice(1)}() {
        // Implementation for ${event} event
        // Business requirement: ${requirements}
        // Available fields: ${fields}
        
        for (${objectType} record : Trigger.new) {
            // Add your business logic here
        }
    }`).join('')}
}`;
  }
}