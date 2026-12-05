#!/usr/bin/env node
// scripts/generate-service.js
// Automated service generator - Creates service, integrates into orchestrator, and generates API routes

import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import readline from 'readline';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function question(query) {
  return new Promise(resolve => rl.question(query, resolve));
}

// Service type templates
const SERVICE_TYPES = {
  'haven': {
    name: 'Haven Layer Service',
    description: 'Zero-latency analytics service using pre-computed graph data',
    dependencies: ['metadataGraph'],
    havenLayer: true,
    lazyLoad: false
  },
  'business': {
    name: 'Business Service',
    description: 'Standard business logic service with caching',
    dependencies: ['cache', 'store'],
    havenLayer: false,
    lazyLoad: false
  },
  'integration': {
    name: 'Integration Service',
    description: 'External API integration service (lazy-loaded)',
    dependencies: ['cache'],
    havenLayer: false,
    lazyLoad: true
  },
  'ai': {
    name: 'AI Intelligence Service',
    description: 'AI-powered service with LLM integration',
    dependencies: ['llmService', 'promptService'],
    havenLayer: false,
    lazyLoad: false
  }
};

async function generateService() {
  console.log('🚀 Servient Service Generator\n');

  // Step 1: Collect service information
  const serviceName = await question('Service name (e.g., UserManagement): ');
  if (!serviceName) {
    console.error('❌ Service name is required');
    process.exit(1);
  }

  console.log('\nService types:');
  Object.entries(SERVICE_TYPES).forEach(([key, type]) => {
    console.log(`  ${key}: ${type.name} - ${type.description}`);
  });

  const serviceType = await question('\nService type (haven/business/integration/ai): ');
  if (!SERVICE_TYPES[serviceType]) {
    console.error('❌ Invalid service type');
    process.exit(1);
  }

  const description = await question('Service description: ');
  const generateRoutes = await question('Generate API routes? (y/n): ');
  const routePrefix = generateRoutes.toLowerCase() === 'y'
    ? await question('API route prefix (e.g., /api/users): ')
    : null;

  rl.close();

  const typeConfig = SERVICE_TYPES[serviceType];
  const className = `${serviceName}Service`;
  const fileName = `${className}.js`;
  const kebabName = serviceName.replace(/([A-Z])/g, '-$1').toLowerCase().substring(1);

  console.log(`\n📝 Generating ${className}...\n`);

  // Step 2: Generate service file
  const servicePath = path.join(__dirname, '../src/services', fileName);
  const serviceContent = generateServiceContent(className, serviceName, description, typeConfig);

  await fs.writeFile(servicePath, serviceContent, 'utf-8');
  console.log(`✅ Service created: ${servicePath}`);

  // Step 3: Integrate into ServientOrchestrator
  await integrateIntoOrchestrator(className, serviceName, typeConfig, kebabName);
  console.log('✅ Integrated into ServientOrchestrator');

  // Step 4: Generate API routes if requested
  if (routePrefix) {
    await generateApiRoutes(className, serviceName, routePrefix, kebabName);
    console.log('✅ API routes generated');
  }

  // Step 5: Update package.json
  await updatePackageJson(kebabName);
  console.log('✅ Package.json updated');

  // Step 6: Generate test file
  const testPath = await generateTestFile(className, serviceName, typeConfig);
  console.log(`✅ Test file created: ${testPath}`);

  console.log('\n🎉 Service generation complete!\n');
  console.log('Next steps:');
  console.log('  1. Review generated files');
  console.log('  2. Implement business logic in service methods');
  console.log('  3. Run: npm run integrate:services');
  console.log('  4. Test: npm run dev\n');
}

function generateServiceContent(className, serviceName, description, typeConfig) {
  const dependencyImports = typeConfig.dependencies.includes('metadataGraph')
    ? "// Uses this.orchestrator.metadataGraph for Haven Layer queries"
    : '';

  const constructorDeps = typeConfig.dependencies.map(dep => `    // ${dep} will be available via this.orchestrator.${dep}`).join('\n');

  return `// src/services/${className}.js - ${description}
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

${dependencyImports}

/**
 * ${className}
 *
 * ${description}
 *
 * ${typeConfig.havenLayer ? 'Pattern: Cache + Haven Enrichment (Haven Layer service)' : 'Pattern: Standard business service with caching'}
 */
export class ${className} {
  constructor(config = {}) {
    this.config = config;
    this.logger = new Logger('${className}');
    this.orchestrator = null; // Will be injected by orchestrator
    this.initialized = false;
  }

  async initialize() {
    this.logger.info('Initializing ${className}');

    if (!this.orchestrator) {
      throw new Error('Orchestrator not injected - cannot initialize ${className}');
    }

${constructorDeps}

    // TODO: Add initialization logic here

    this.initialized = true;
    return true;
  }

  /**
   * Main service method - implement your business logic here
   * @param {string} orgId - Organization ID
   * @param {object} params - Method parameters
   * @returns {object} Result
   */
  async process(orgId, params = {}) {
    this.logger.info(\`Processing request for org: \${orgId}\`);

    if (!this.initialized) {
      throw new AppError('Service not initialized', 503);
    }

    try {
      // TODO: Implement business logic
      ${typeConfig.havenLayer ? `
      // Haven Layer example - zero-latency graph query
      if (this.orchestrator?.metadataGraph) {
        const impactResult = await this.orchestrator.metadataGraph.getImpactAnalysis(
          orgId,
          params.componentKey,
          3
        );

        return {
          success: true,
          data: impactResult
        };
      }` : `
      // Standard business logic example
      const result = {
        processed: true,
        timestamp: new Date().toISOString()
      };

      return result;`}

    } catch (error) {
      this.logger.error('${className} processing failed:', {
        error: error.message,
        stack: error.stack
      });
      throw new AppError(\`${className} processing failed: \${error.message}\`, 500, { orgId });
    }
  }

  getStats() {
    return {
      serviceName: '${className}',
      initialized: this.initialized,
      type: '${typeConfig.name}'
    };
  }
}

export default ${className};
`;
}

async function integrateIntoOrchestrator(className, serviceName, typeConfig, kebabName) {
  const orchestratorPath = path.join(__dirname, '../src/core/ServientOrchestrator.js');
  let content = await fs.readFile(orchestratorPath, 'utf-8');

  const propertyName = serviceName.charAt(0).toLowerCase() + serviceName.slice(1) + 'Service';

  // Add property declaration (after recordOperationsService)
  if (!content.includes(`this.${propertyName} = null;`)) {
    content = content.replace(
      /(this\.recordOperationsService = null;)/,
      `$1\n    this.${propertyName} = null;`
    );
  }

  // Add to appropriate services array
  if (typeConfig.havenLayer) {
    // Add to havenLayerServices
    if (!content.includes(`'${propertyName}'`)) {
      content = content.replace(
        /('technicalDebtAnalysisService'\s*\/\/ [^\n]+)/,
        `$1,\n      '${propertyName}'                    // ${className}`
      );
    }
  } else if (typeConfig.lazyLoad) {
    // Add to lazyLoadServices
    if (!content.includes(`'${propertyName}'`)) {
      content = content.replace(
        /('muleSoftDiscoveryService'\s*\/\/ [^\n]+)/,
        `$1,\n      '${propertyName}'                   // ${className}`
      );
    }
  }

  // Add initialization case
  const initCase = `
      case '${propertyName}':
        const { ${className} } = await import('../services/${className}.js');
        this.${propertyName} = new ${className}(this.config.${kebabName} || {});
        this.${propertyName}.orchestrator = this;
        await this.${propertyName}.initialize();
        this.logger.info('✅ ${className} initialized');
        break;
`;

  if (!content.includes(`case '${propertyName}':`)) {
    // Add after technicalDebtAnalysisService case
    content = content.replace(
      /(case 'technicalDebtAnalysisService':[\s\S]*?break;)/,
      `$1\n${initCase}`
    );
  }

  await fs.writeFile(orchestratorPath, content, 'utf-8');
}

async function generateApiRoutes(className, serviceName, routePrefix, kebabName) {
  const propertyName = serviceName.charAt(0).toLowerCase() + serviceName.slice(1) + 'Service';

  // Strip /api prefix if present since routes.js is already mounted at /api
  const cleanPrefix = routePrefix.replace(/^\/api/, '');

  // Create separate routes file
  const routeFileName = `${kebabName}.js`;
  const routeFilePath = path.join(__dirname, '../src/api/routes', routeFileName);

  const routeFileContent = `// src/api/routes/${routeFileName} - ${className} Routes
import { Router } from 'express';
import { Logger } from '../../utils/logger.js';
import { ValidationError, AppError } from '../../utils/errors.js';
import { createEndpointRateLimit, orgPermissions, asyncHandler } from '../middleware/index.js';

export default function ${kebabName.replace(/-/g, '')}Routes(orchestrator, eventSystem) {
  const router = Router();
  const logger = new Logger('${className}Routes');

  // =============================================================================
  // ${className.toUpperCase()} ENDPOINTS
  // =============================================================================

  /**
   * POST ${cleanPrefix}/process
   * Main processing endpoint for ${className}
   */
  router.post('${cleanPrefix}/process',
    createEndpointRateLimit('${kebabName}_process', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { params = {} } = req.body;

      if (!orchestrator.${propertyName}) {
        throw new AppError('${className} not available', 503);
      }

      const result = await orchestrator.${propertyName}.process(req.orgId, params);

      res.json({
        success: true,
        data: result,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * GET ${cleanPrefix}/health
   * Check ${className} health and statistics
   */
  router.get('${cleanPrefix}/health',
    createEndpointRateLimit('${kebabName}_health', { max: 100, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const health = {
        available: !!orchestrator.${propertyName},
        stats: orchestrator.${propertyName}?.getStats() || null
      };

      res.json({
        success: true,
        data: health,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * GET ${cleanPrefix}/stats
   * Get ${className} statistics
   */
  router.get('${cleanPrefix}/stats',
    createEndpointRateLimit('${kebabName}_stats', { max: 100, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.${propertyName}) {
        throw new AppError('${className} not available', 503);
      }

      const stats = orchestrator.${propertyName}.getStats();

      res.json({
        success: true,
        data: stats,
        timestamp: new Date().toISOString()
      });
    })
  );

  return router;
}
`;

  await fs.writeFile(routeFilePath, routeFileContent, 'utf-8');

  // Add import and mount in routes.js
  const mainRoutesPath = path.join(__dirname, '../src/api/routes.js');
  let mainContent = await fs.readFile(mainRoutesPath, 'utf-8');

  const importName = `${kebabName.replace(/-/g, '')}Routes`;
  const importStatement = `import ${importName} from './routes/${routeFileName}';`;

  // Add import after other route imports
  if (!mainContent.includes(importStatement)) {
    mainContent = mainContent.replace(
      /(import technicalDebtRoutes from '\.\/routes\/technical-debt\.js';)/,
      `$1\nimport ${importName} from './routes/${routeFileName}';`
    );
  }

  // Add mount point before return statement
  const mountStatement = `  // Mount ${className} routes\n  router.use('/', ${importName}(orchestrator, eventSystem));\n`;

  if (!mainContent.includes(`${importName}(orchestrator`)) {
    mainContent = mainContent.replace(
      /( return router;\n})/,
      `${mountStatement}\n$1`
    );
  }

  await fs.writeFile(mainRoutesPath, mainContent, 'utf-8');
}

async function updatePackageJson(kebabName) {
  const packagePath = path.join(__dirname, '../package.json');
  const packageJson = JSON.parse(await fs.readFile(packagePath, 'utf-8'));

  // Add integration script if not exists
  if (!packageJson.scripts['integrate:services']) {
    packageJson.scripts['integrate:services'] = 'node scripts/integrate-technical-debt-service.js';
  }

  await fs.writeFile(packagePath, JSON.stringify(packageJson, null, 2), 'utf-8');
}

async function generateTestFile(className, serviceName, typeConfig) {
  const testPath = path.join(__dirname, `../tests/${className}.test.js`);

  const testContent = `// tests/${className}.test.js
import { ${className} } from '../src/services/${className}.js';

describe('${className}', () => {
  let service;
  let mockOrchestrator;

  beforeEach(() => {
    mockOrchestrator = {
      cache: {},
      store: {},
      ${typeConfig.havenLayer ? 'metadataGraph: {},' : ''}
      logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() }
    };

    service = new ${className}({});
    service.orchestrator = mockOrchestrator;
  });

  test('should initialize successfully', async () => {
    await service.initialize();
    expect(service.initialized).toBe(true);
  });

  test('should process request successfully', async () => {
    await service.initialize();
    const result = await service.process('test-org-id', {});
    expect(result).toBeDefined();
  });

  test('should return stats', () => {
    const stats = service.getStats();
    expect(stats.serviceName).toBe('${className}');
  });
});
`;

  await fs.writeFile(testPath, testContent, 'utf-8');
  return testPath;
}

// Run generator
generateService().catch(error => {
  console.error('❌ Service generation failed:', error);
  process.exit(1);
});
