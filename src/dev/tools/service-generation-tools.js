/**
 * Service Generation Tools for Claude Service Builder Agent
 *
 * Tools for scaffolding new services with full integration
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const execAsync = promisify(exec);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const serviceGenerationTools = [
  {
    name: 'generate_service',
    description: 'Generate a new service with complete scaffolding including service file, orchestrator integration, API routes, and tests. Creates everything needed for a working service.',
    input_schema: {
      type: 'object',
      properties: {
        serviceName: {
          type: 'string',
          description: 'Service name in PascalCase (e.g., DataQualityAnalysis, UserManagement, SentimentAnalysis)'
        },
        serviceType: {
          type: 'string',
          enum: ['haven', 'business', 'integration', 'ai'],
          description: 'Service type: haven (zero-latency graph queries), business (standard logic), integration (external APIs), ai (LLM-powered)'
        },
        description: {
          type: 'string',
          description: 'Brief description of what this service does'
        },
        generateRoutes: {
          type: 'boolean',
          description: 'Whether to generate API routes for this service',
          default: true
        },
        routePrefix: {
          type: 'string',
          description: 'API route prefix (e.g., /api/data-quality). If not provided, auto-generated from service name.'
        }
      },
      required: ['serviceName', 'serviceType', 'description']
    },
    handler: async (orchestrator, input) => {
      const { serviceName, serviceType, description, generateRoutes = true, routePrefix } = input;

      try {
        // Validate service name
        if (!/^[A-Z][A-Za-z0-9]*$/.test(serviceName)) {
          throw new Error('Service name must be PascalCase (e.g., DataQualityAnalysis)');
        }

        // Check if service already exists
        const servicesDir = path.join(process.cwd(), 'src/services');
        const servicePath = path.join(servicesDir, `${serviceName}.js`);

        try {
          await fs.access(servicePath);
          return {
            success: false,
            error: `Service ${serviceName} already exists at ${servicePath}. Use a different name or delete the existing service first.`
          };
        } catch {
          // Service doesn't exist, continue
        }

        // Generate auto route prefix if not provided
        const autoRoutePrefix = routePrefix || `/api/${serviceName.replace(/([A-Z])/g, '-$1').toLowerCase().slice(1)}`;

        // Create service file using template
        const serviceCode = generateServiceTemplate(serviceName, serviceType, description);
        await fs.writeFile(servicePath, serviceCode, 'utf-8');

        // Create test file
        const testPath = path.join(process.cwd(), 'tests', `${serviceName}.test.js`);
        const testCode = generateTestTemplate(serviceName, serviceType);
        await fs.writeFile(testPath, testCode, 'utf-8');

        // Integrate into orchestrator
        await integrateIntoOrchestrator(serviceName, serviceType);

        // Generate API routes if requested
        let routesGenerated = false;
        if (generateRoutes) {
          await generateAPIRoutes(serviceName, autoRoutePrefix);
          routesGenerated = true;
        }

        return {
          success: true,
          serviceName,
          serviceType,
          description,
          files: {
            service: `src/services/${serviceName}.js`,
            test: `tests/${serviceName}.test.js`,
            routes: routesGenerated ? 'src/api/routes.js (updated)' : null,
            orchestrator: 'src/core/ServientOrchestrator.js (updated)'
          },
          nextSteps: [
            `Implement business logic in the process() method`,
            `Use 'implement_service_logic' tool for AI assistance`,
            `Run 'test_service' to validate`,
            `Restart platform: npm run dev`
          ],
          routePrefix: routesGenerated ? autoRoutePrefix : null
        };

      } catch (error) {
        throw new Error(`Failed to generate service: ${error.message}`);
      }
    }
  },

  {
    name: 'list_services',
    description: 'List all services in the Servient platform with their type, dependencies, and status. Can filter by service type.',
    input_schema: {
      type: 'object',
      properties: {
        serviceType: {
          type: 'string',
          enum: ['all', 'haven', 'business', 'integration', 'ai'],
          description: 'Filter by service type. Default: all',
          default: 'all'
        },
        includeStats: {
          type: 'boolean',
          description: 'Include runtime statistics from the platform',
          default: false
        }
      }
    },
    handler: async (orchestrator, input) => {
      const { serviceType = 'all', includeStats = false } = input;

      try {
        const servicesDir = path.join(process.cwd(), 'src/services');
        const files = await fs.readdir(servicesDir);
        const serviceFiles = files.filter(f => f.endsWith('.js') && f !== 'index.js');

        const services = [];

        for (const file of serviceFiles) {
          const servicePath = path.join(servicesDir, file);
          const content = await fs.readFile(servicePath, 'utf-8');

          // Extract class name
          const classMatch = content.match(/export class (\w+)/);
          const className = classMatch ? classMatch[1] : path.basename(file, '.js');

          // Determine service type
          let type = 'business';
          if (content.includes('metadataGraph') || content.includes('Haven Layer')) {
            type = 'haven';
          } else if (content.includes('llmService') || content.includes('LLM')) {
            type = 'ai';
          } else if (content.includes('external API') || content.includes('integration')) {
            type = 'integration';
          }

          // Extract dependencies
          const dependencies = [];
          if (content.includes('this.orchestrator.metadataGraph')) dependencies.push('metadataGraph');
          if (content.includes('this.orchestrator.cache')) dependencies.push('cache');
          if (content.includes('this.orchestrator.store')) dependencies.push('store');
          if (content.includes('this.orchestrator.llmService')) dependencies.push('llmService');
          if (content.includes('this.orchestrator.promptService')) dependencies.push('promptService');

          // Filter by type
          if (serviceType !== 'all' && type !== serviceType) {
            continue;
          }

          services.push({
            name: className,
            file,
            type,
            dependencies,
            size: (content.length / 1024).toFixed(1) + ' KB'
          });
        }

        // Sort by type, then name
        services.sort((a, b) => {
          if (a.type !== b.type) {
            const typeOrder = { haven: 0, ai: 1, business: 2, integration: 3 };
            return typeOrder[a.type] - typeOrder[b.type];
          }
          return a.name.localeCompare(b.name);
        });

        // Get stats if requested
        let stats = null;
        if (includeStats && orchestrator) {
          stats = {
            totalServices: services.length,
            byType: services.reduce((acc, s) => {
              acc[s.type] = (acc[s.type] || 0) + 1;
              return acc;
            }, {})
          };
        }

        return {
          success: true,
          services,
          filter: serviceType,
          stats
        };

      } catch (error) {
        throw new Error(`Failed to list services: ${error.message}`);
      }
    }
  },

  {
    name: 'get_service_info',
    description: 'Get detailed information about a specific service including its code, dependencies, and integration status.',
    input_schema: {
      type: 'object',
      properties: {
        serviceName: {
          type: 'string',
          description: 'Name of the service (e.g., DataQualityAnalysis)'
        }
      },
      required: ['serviceName']
    },
    handler: async (orchestrator, input) => {
      const { serviceName } = input;

      try {
        const servicePath = path.join(process.cwd(), 'src/services', `${serviceName}.js`);
        const content = await fs.readFile(servicePath, 'utf-8');

        // Extract info
        const classMatch = content.match(/export class (\w+)/);
        const className = classMatch ? classMatch[1] : serviceName;

        // Check orchestrator integration
        const orchestratorPath = path.join(process.cwd(), 'src/core/ServientOrchestrator.js');
        const orchestratorCode = await fs.readFile(orchestratorPath, 'utf-8');
        const propertyName = className.charAt(0).toLowerCase() + className.slice(1);

        const integration = {
          propertyDeclared: orchestratorCode.includes(`this.${propertyName}`),
          inServiceArray: orchestratorCode.includes(`'${propertyName}'`),
          hasInitCase: orchestratorCode.includes(`case '${propertyName}':`)
        };

        // Extract methods
        const methods = [];
        const methodRegex = /async (\w+)\([^)]*\)/g;
        let match;
        while ((match = methodRegex.exec(content)) !== null) {
          methods.push(match[1]);
        }

        return {
          success: true,
          service: {
            name: className,
            file: `src/services/${serviceName}.js`,
            size: (content.length / 1024).toFixed(1) + ' KB',
            methods,
            integration,
            codePreview: content.split('\n').slice(0, 30).join('\n') + '\n... (truncated)'
          }
        };

      } catch (error) {
        if (error.code === 'ENOENT') {
          return {
            success: false,
            error: `Service ${serviceName} not found. Use generate_service to create it.`
          };
        }
        throw new Error(`Failed to get service info: ${error.message}`);
      }
    }
  }
];

/**
 * Generate service template code
 */
function generateServiceTemplate(serviceName, serviceType, description) {
  const typeInfo = {
    haven: { deps: "['metadataGraph']", comment: 'Haven Layer service for zero-latency analytics' },
    ai: { deps: "['llmService', 'promptService']", comment: 'AI-powered service with LLM integration' },
    business: { deps: "['cache', 'store']", comment: 'Business service with caching' },
    integration: { deps: "['cache']", comment: 'External API integration service' }
  };

  const info = typeInfo[serviceType];

  return `/**
 * ${serviceName}
 *
 * ${description}
 *
 * Type: ${serviceType}
 * ${info.comment}
 */

import { Logger } from '../utils/Logger.js';

export class ${serviceName} {
  constructor(config = {}) {
    this.config = config;
    this.logger = new Logger('${serviceName}');
    this.orchestrator = null;
    this.initialized = false;
  }

  async initialize() {
    this.logger.info('Initializing ${serviceName}...');

    // Add initialization logic here

    this.initialized = true;
    this.logger.info('✅ ${serviceName} initialized');
  }

  /**
   * Main processing method
   *
   * @param {string} orgId - Organization ID
   * @param {Object} params - Processing parameters
   * @returns {Object} Processing results
   */
  async process(orgId, params = {}) {
    try {
      this.logger.debug('Processing ${serviceName}', { orgId, params });

      // TODO: Implement business logic here
      // Use implement_service_logic tool for AI assistance

      return {
        success: true,
        message: '${serviceName} processing complete',
        data: {}
      };

    } catch (error) {
      this.logger.error('${serviceName} processing failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Get service statistics
   */
  getStats() {
    return {
      serviceName: '${serviceName}',
      serviceType: '${serviceType}',
      initialized: this.initialized
    };
  }
}

export default ${serviceName};
`;
}

/**
 * Generate test template
 */
function generateTestTemplate(serviceName, serviceType) {
  return `/**
 * Tests for ${serviceName}
 */

import { ${serviceName} } from '../src/services/${serviceName}.js';

describe('${serviceName}', () => {
  let service;

  beforeEach(() => {
    service = new ${serviceName}();
  });

  test('should initialize successfully', async () => {
    await service.initialize();
    expect(service.initialized).toBe(true);
  });

  test('should process successfully', async () => {
    await service.initialize();
    const result = await service.process('test-org', {});
    expect(result.success).toBe(true);
  });

  test('should return stats', () => {
    const stats = service.getStats();
    expect(stats.serviceName).toBe('${serviceName}');
    expect(stats.serviceType).toBe('${serviceType}');
  });
});
`;
}

/**
 * Integrate service into orchestrator
 */
async function integrateIntoOrchestrator(serviceName, serviceType) {
  const orchestratorPath = path.join(process.cwd(), 'src/core/ServientOrchestrator.js');
  let content = await fs.readFile(orchestratorPath, 'utf-8');

  const propertyName = serviceName.charAt(0).toLowerCase() + serviceName.slice(1);

  // Add property declaration
  if (!content.includes(`this.${propertyName} = null`)) {
    const propertyInsert = `    this.${propertyName} = null; // ${serviceName}\n`;
    content = content.replace(
      /(this\.\w+ = null;.*\n)(\s*\/\/ Service initialization)/,
      `$1${propertyInsert}$2`
    );
  }

  // Add to appropriate service array
  const arrayName = serviceType === 'haven' ? 'havenLayerServices' :
                    serviceType === 'integration' ? 'lazyLoadServices' :
                    'initializationOrder';

  if (!content.includes(`'${propertyName}'`)) {
    const arrayPattern = new RegExp(`(this.${arrayName} = \\[[^\\]]*)(\\])`, 's');
    content = content.replace(arrayPattern, `$1, '${propertyName}'$2`);
  }

  // Add initialization case
  if (!content.includes(`case '${propertyName}':`)) {
    const initCase = `
      case '${propertyName}':
        const { ${serviceName} } = await import('../services/${serviceName}.js');
        this.${propertyName} = new ${serviceName}(this.config.${propertyName} || {});
        this.${propertyName}.orchestrator = this;
        await this.${propertyName}.initialize();
        this.logger.info('✅ ${serviceName} initialized');
        break;
`;
    content = content.replace(
      /(default:\s*throw new Error)/,
      `${initCase}\n      $1`
    );
  }

  await fs.writeFile(orchestratorPath, content, 'utf-8');
}

/**
 * Generate API routes
 */
async function generateAPIRoutes(serviceName, routePrefix) {
  const routesPath = path.join(process.cwd(), 'src/api/routes.js');
  let content = await fs.readFile(routesPath, 'utf-8');

  const propertyName = serviceName.charAt(0).toLowerCase() + serviceName.slice(1);

  const routeCode = `
// ${serviceName} routes
router.post('${routePrefix}/process', async (req, res) => {
  try {
    const { orgId, params } = req.body;
    const result = await req.app.locals.orchestrator.${propertyName}.process(orgId, params);
    res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.get('${routePrefix}/health', async (req, res) => {
  try {
    const stats = req.app.locals.orchestrator.${propertyName}.getStats();
    res.json({ success: true, stats });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});
`;

  // Add routes before the export
  content = content.replace(
    /(export default router;)/,
    `${routeCode}\n$1`
  );

  await fs.writeFile(routesPath, content, 'utf-8');
}
