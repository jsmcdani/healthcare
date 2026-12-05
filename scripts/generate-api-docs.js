#!/usr/bin/env node
/**
 * Automated API Documentation Generator
 * Analyzes routes.js and generates comprehensive API documentation
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class ApiDocGenerator {
  constructor() {
    this.routesFile = path.join(__dirname, '..', 'src', 'api', 'routes.js');
    this.outputDir = path.join(__dirname, '..', 'docs', 'api');
    this.endpoints = [];
    this.categories = {};
  }

  async generate() {
    console.log('📚 Generating API documentation...');

    try {
      // Create docs directory
      if (!fs.existsSync(this.outputDir)) {
        fs.mkdirSync(this.outputDir, { recursive: true });
      }

      // Parse routes file
      await this.parseRoutes();

      // Generate documentation
      await this.generateMarkdown();
      await this.generateJsonSpec();
      await this.generatePostmanCollection();

      console.log(`✅ API documentation generated in ${this.outputDir}`);
      console.log(`📊 Found ${this.endpoints.length} endpoints across ${Object.keys(this.categories).length} categories`);

    } catch (error) {
      console.error('💥 Documentation generation failed:', error.message);
      throw error;
    }
  }

  async parseRoutes() {
    console.log('   🔍 Parsing routes file...');

    const content = fs.readFileSync(this.routesFile, 'utf8');
    const lines = content.split('\n');

    let currentCategory = 'General';
    let currentDescription = '';
    let currentEndpoint = null;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();

      // Detect category headers
      if (line.match(/^\/\/ ={10,}/)) {
        const nextLine = lines[i + 1]?.trim();
        if (nextLine && nextLine.startsWith('//')) {
          currentCategory = nextLine.replace(/^\/\/ /, '').replace(/ ROUTES?$/i, '');
        }
      }

      // Detect endpoint comments
      if (line.startsWith('/**') || line.startsWith('/*')) {
        currentDescription = this.extractDescription(lines, i);
      }

      // Detect route definitions
      const routeMatch = line.match(/router\.(get|post|put|delete|patch)\s*\(\s*['"`]([^'"`]+)['"`]/);
      if (routeMatch) {
        const method = routeMatch[1].toUpperCase();
        const path = routeMatch[2];

        // Extract middleware and handler info
        const middlewareInfo = this.extractMiddleware(lines, i);
        const rateLimitInfo = this.extractRateLimit(lines, i);

        currentEndpoint = {
          method,
          path,
          category: currentCategory,
          description: currentDescription || `${method} ${path}`,
          middleware: middlewareInfo,
          rateLimit: rateLimitInfo,
          parameters: this.extractParameters(path),
          examples: this.extractExamples(lines, i)
        };

        this.endpoints.push(currentEndpoint);

        // Group by category
        if (!this.categories[currentCategory]) {
          this.categories[currentCategory] = [];
        }
        this.categories[currentCategory].push(currentEndpoint);

        // Reset for next endpoint
        currentDescription = '';
      }
    }
  }

  extractDescription(lines, startIndex) {
    let description = '';
    let i = startIndex;

    while (i < lines.length) {
      const line = lines[i].trim();

      if (line.includes('*/')) {
        break;
      }

      if (line.startsWith('*') && !line.startsWith('/**')) {
        const text = line.replace(/^\*\s?/, '');
        if (text && !text.startsWith('@')) {
          description += text + ' ';
        }
      }

      i++;
    }

    return description.trim();
  }

  extractMiddleware(lines, routeIndex) {
    const middleware = [];
    let i = routeIndex;

    // Look for middleware in the route definition
    while (i < lines.length && !lines[i].includes('asyncHandler')) {
      const line = lines[i];

      if (line.includes('orgContext')) middleware.push('orgContext');
      if (line.includes('orgPermissions')) middleware.push('orgPermissions');
      if (line.includes('createEndpointRateLimit')) middleware.push('rateLimit');
      if (line.includes('validateInput')) middleware.push('validation');

      i++;
    }

    return middleware;
  }

  extractRateLimit(lines, routeIndex) {
    for (let i = routeIndex; i < Math.min(routeIndex + 5, lines.length); i++) {
      const rateLimitMatch = lines[i].match(/createEndpointRateLimit\s*\(\s*['"`]([^'"`]+)['"`]\s*,\s*\{\s*max:\s*(\d+)\s*,\s*windowMs:\s*(\d+)/);
      if (rateLimitMatch) {
        return {
          name: rateLimitMatch[1],
          maxRequests: parseInt(rateLimitMatch[2]),
          windowMs: parseInt(rateLimitMatch[3])
        };
      }
    }
    return null;
  }

  extractParameters(path) {
    const params = [];

    // Path parameters
    const pathParams = path.match(/:(\w+)/g);
    if (pathParams) {
      pathParams.forEach(param => {
        params.push({
          name: param.substring(1),
          type: 'path',
          required: true,
          description: `${param.substring(1)} identifier`
        });
      });
    }

    // Common query parameters based on path
    if (path.includes('/workflows/')) {
      params.push({ name: 'orgId', type: 'query', required: true, description: 'Organization ID' });
    }

    return params;
  }

  extractExamples(lines, routeIndex) {
    // Look for example calls in comments
    const examples = [];

    for (let i = Math.max(0, routeIndex - 10); i < Math.min(routeIndex + 10, lines.length); i++) {
      const line = lines[i];

      if (line.includes('curl') || line.includes('Example:')) {
        examples.push(line.trim().replace(/^\/\/ /, ''));
      }
    }

    return examples;
  }

  async generateMarkdown() {
    console.log('   📝 Generating Markdown documentation...');

    let markdown = `# Servient Platform API Documentation

Generated automatically from routes.js

**Total Endpoints:** ${this.endpoints.length}
**Categories:** ${Object.keys(this.categories).length}
**Generated:** ${new Date().toISOString()}

---

## Table of Contents

`;

    // Generate table of contents
    Object.keys(this.categories).sort().forEach(category => {
      markdown += `- [${category}](#${category.toLowerCase().replace(/\s+/g, '-')})\n`;
    });

    markdown += '\n---\n\n';

    // Generate documentation for each category
    Object.keys(this.categories).sort().forEach(category => {
      markdown += `## ${category}\n\n`;

      this.categories[category].forEach(endpoint => {
        markdown += `### ${endpoint.method} ${endpoint.path}\n\n`;
        markdown += `${endpoint.description}\n\n`;

        // Method and path
        markdown += `**Method:** \`${endpoint.method}\`  \n`;
        markdown += `**Path:** \`${endpoint.path}\`\n\n`;

        // Middleware
        if (endpoint.middleware.length > 0) {
          markdown += `**Middleware:** ${endpoint.middleware.join(', ')}\n\n`;
        }

        // Rate limiting
        if (endpoint.rateLimit) {
          markdown += `**Rate Limit:** ${endpoint.rateLimit.maxRequests} requests per ${endpoint.rateLimit.windowMs}ms\n\n`;
        }

        // Parameters
        if (endpoint.parameters.length > 0) {
          markdown += `**Parameters:**\n\n`;
          endpoint.parameters.forEach(param => {
            markdown += `- \`${param.name}\` (${param.type}) ${param.required ? '**required**' : 'optional'} - ${param.description}\n`;
          });
          markdown += '\n';
        }

        // Examples
        if (endpoint.examples.length > 0) {
          markdown += `**Examples:**\n\n`;
          endpoint.examples.forEach(example => {
            markdown += `\`\`\`bash\n${example}\n\`\`\`\n\n`;
          });
        }

        markdown += '---\n\n';
      });
    });

    // Write markdown file
    const markdownFile = path.join(this.outputDir, 'api-reference.md');
    fs.writeFileSync(markdownFile, markdown);
    console.log(`   ✅ Markdown documentation: ${markdownFile}`);
  }

  async generateJsonSpec() {
    console.log('   📋 Generating JSON API specification...');

    const spec = {
      openapi: '3.0.0',
      info: {
        title: 'Servient Platform API',
        version: '1.0.0',
        description: 'Universal Business Automation Platform API',
        contact: {
          name: 'Servient Platform',
          url: 'https://github.com/jsmcdani/Servient'
        }
      },
      servers: [
        {
          url: 'http://localhost:3001/api',
          description: 'Development server'
        }
      ],
      paths: {}
    };

    // Convert endpoints to OpenAPI format
    this.endpoints.forEach(endpoint => {
      const pathKey = endpoint.path.replace(/:(\w+)/g, '{$1}');

      if (!spec.paths[pathKey]) {
        spec.paths[pathKey] = {};
      }

      spec.paths[pathKey][endpoint.method.toLowerCase()] = {
        summary: endpoint.description,
        tags: [endpoint.category],
        parameters: endpoint.parameters.map(param => ({
          name: param.name,
          in: param.type === 'path' ? 'path' : 'query',
          required: param.required,
          description: param.description,
          schema: { type: 'string' }
        })),
        responses: {
          '200': {
            description: 'Success',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: { type: 'object' },
                    timestamp: { type: 'string' }
                  }
                }
              }
            }
          },
          '400': { description: 'Bad Request' },
          '401': { description: 'Unauthorized' },
          '500': { description: 'Internal Server Error' }
        }
      };
    });

    // Write OpenAPI spec
    const specFile = path.join(this.outputDir, 'openapi-spec.json');
    fs.writeFileSync(specFile, JSON.stringify(spec, null, 2));
    console.log(`   ✅ OpenAPI specification: ${specFile}`);
  }

  async generatePostmanCollection() {
    console.log('   📮 Generating Postman collection...');

    const collection = {
      info: {
        name: 'Servient Platform API',
        description: 'Complete API collection for Servient Platform',
        schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
      },
      variable: [
        {
          key: 'baseUrl',
          value: 'http://localhost:3001/api',
          type: 'string'
        },
        {
          key: 'authToken',
          value: 'your_jwt_token_here',
          type: 'string'
        }
      ],
      item: []
    };

    // Group endpoints by category
    Object.keys(this.categories).sort().forEach(category => {
      const categoryFolder = {
        name: category,
        item: []
      };

      this.categories[category].forEach(endpoint => {
        const request = {
          method: endpoint.method,
          header: [
            {
              key: 'Content-Type',
              value: 'application/json'
            },
            {
              key: 'Authorization',
              value: 'Bearer {{authToken}}'
            }
          ],
          url: {
            raw: `{{baseUrl}}${endpoint.path}`,
            host: ['{{baseUrl}}'],
            path: endpoint.path.split('/').filter(p => p)
          }
        };

        // Add query parameters
        const queryParams = endpoint.parameters.filter(p => p.type === 'query');
        if (queryParams.length > 0) {
          request.url.query = queryParams.map(param => ({
            key: param.name,
            value: param.required ? 'REQUIRED' : 'optional',
            description: param.description
          }));
        }

        categoryFolder.item.push({
          name: `${endpoint.method} ${endpoint.path}`,
          request,
          response: []
        });
      });

      collection.item.push(categoryFolder);
    });

    // Write Postman collection
    const postmanFile = path.join(this.outputDir, 'postman-collection.json');
    fs.writeFileSync(postmanFile, JSON.stringify(collection, null, 2));
    console.log(`   ✅ Postman collection: ${postmanFile}`);
  }
}

// CLI interface
if (process.argv[1] === __filename) {
  const generator = new ApiDocGenerator();
  generator.generate()
    .then(() => {
      console.log('🎉 API documentation generation completed!');
    })
    .catch(error => {
      console.error('💥 Documentation generation failed:', error.message);
      process.exit(1);
    });
}

export default ApiDocGenerator;