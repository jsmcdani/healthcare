#!/usr/bin/env node
/**
 * Service Architecture Map Generator
 * Creates visual diagrams and dependency maps of the Servient Platform
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class ArchitectureMapper {
  constructor() {
    this.servicesDir = path.join(__dirname, '..', 'src', 'services');
    this.orchestratorFile = path.join(__dirname, '..', 'src', 'core', 'ServientOrchestrator.js');
    this.routesFile = path.join(__dirname, '..', 'src', 'api', 'routes.js');
    this.outputDir = path.join(__dirname, '..', 'docs', 'architecture');

    this.services = new Map();
    this.dependencies = new Map();
    this.apiEndpoints = [];
    this.serviceCategories = {};
  }

  async generate() {
    console.log('🏗️ Generating architecture maps...');

    try {
      // Create output directory
      if (!fs.existsSync(this.outputDir)) {
        fs.mkdirSync(this.outputDir, { recursive: true });
      }

      // Analyze the architecture
      await this.discoverServices();
      await this.analyzeDependencies();
      await this.analyzeApiRoutes();
      await this.categorizeServices();

      // Generate visualizations
      await this.generateMermaidDiagram();
      await this.generateDependencyMatrix();
      await this.generateServiceInventory();
      await this.generateArchitectureOverview();

      console.log(`✅ Architecture maps generated in ${this.outputDir}`);
      console.log(`📊 Found ${this.services.size} services with ${this.apiEndpoints.length} API endpoints`);

    } catch (error) {
      console.error('💥 Architecture mapping failed:', error.message);
      throw error;
    }
  }

  async discoverServices() {
    console.log('   🔍 Discovering services...');

    const serviceFiles = fs.readdirSync(this.servicesDir)
      .filter(file => file.endsWith('.js') && !file.includes('.test.'));

    for (const file of serviceFiles) {
      const serviceName = path.basename(file, '.js');
      const filePath = path.join(this.servicesDir, file);
      const content = fs.readFileSync(filePath, 'utf8');

      // Extract service information
      const serviceInfo = {
        name: serviceName,
        file: file,
        path: filePath,
        exports: this.extractExports(content),
        methods: this.extractMethods(content),
        dependencies: this.extractServiceDependencies(content),
        description: this.extractDescription(content),
        category: this.inferCategory(serviceName, content)
      };

      this.services.set(serviceName, serviceInfo);
    }
  }

  extractExports(content) {
    const exports = [];

    // Class exports
    const classMatch = content.match(/export\s+(?:default\s+)?class\s+(\w+)/);
    if (classMatch) {
      exports.push({ type: 'class', name: classMatch[1] });
    }

    // Function exports
    const functionMatches = content.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g);
    for (const match of functionMatches) {
      exports.push({ type: 'function', name: match[1] });
    }

    return exports;
  }

  extractMethods(content) {
    const methods = [];

    // Class methods
    const methodMatches = content.matchAll(/(?:async\s+)?(\w+)\s*\([^)]*\)\s*\{/g);
    for (const match of methodMatches) {
      const methodName = match[1];
      // Skip constructor and common non-methods
      if (!['constructor', 'if', 'for', 'while', 'switch', 'catch'].includes(methodName)) {
        methods.push(methodName);
      }
    }

    return [...new Set(methods)]; // Remove duplicates
  }

  extractServiceDependencies(content) {
    const deps = [];

    // Direct service references
    const serviceRefs = content.matchAll(/this\.(\w+Service|\w+Agent|\w+Manager)/g);
    for (const match of serviceRefs) {
      deps.push(match[1]);
    }

    // Orchestrator service calls
    const orchestratorRefs = content.matchAll(/orchestrator\.(\w+)/g);
    for (const match of orchestratorRefs) {
      deps.push(match[1]);
    }

    return [...new Set(deps)];
  }

  extractDescription(content) {
    // Look for class-level comments
    const classCommentMatch = content.match(/\/\*\*\s*\n([^*].*?)\*\//s);
    if (classCommentMatch) {
      return classCommentMatch[1]
        .split('\n')
        .map(line => line.replace(/^\s*\*\s?/, ''))
        .join(' ')
        .trim()
        .substring(0, 200);
    }

    // Fallback to first comment
    const commentMatch = content.match(/\/\/ (.+)/);
    return commentMatch ? commentMatch[1] : 'No description available';
  }

  inferCategory(serviceName, content) {
    const name = serviceName.toLowerCase();
    const contentLower = content.toLowerCase();

    if (name.includes('workflow') || contentLower.includes('workflow')) return 'Workflow & Automation';
    if (name.includes('salesforce') || contentLower.includes('salesforce')) return 'Salesforce Integration';
    if (name.includes('metadata') || contentLower.includes('metadata')) return 'Metadata Management';
    if (name.includes('ai') || name.includes('llm') || contentLower.includes('openai')) return 'AI & Intelligence';
    if (name.includes('agent')) return 'AI Agents';
    if (name.includes('cache') || name.includes('redis')) return 'Caching & Performance';
    if (name.includes('session') || name.includes('auth')) return 'Authentication & Session';
    if (name.includes('validation') || name.includes('approval')) return 'Validation & Approval';
    if (name.includes('analytics') || name.includes('business')) return 'Business Intelligence';
    if (name.includes('github') || name.includes('deployment')) return 'DevOps & Deployment';

    return 'Core Platform';
  }

  async analyzeDependencies() {
    console.log('   🔗 Analyzing service dependencies...');

    // Read orchestrator for official dependencies
    if (fs.existsSync(this.orchestratorFile)) {
      const content = fs.readFileSync(this.orchestratorFile, 'utf8');

      // Extract service dependencies from orchestrator
      const depMatch = content.match(/serviceDependencies\s*=\s*\{([\s\S]*?)\}/);
      if (depMatch) {
        this.parseOrchestratorDependencies(depMatch[1]);
      }

      // Extract initialization order
      const initMatch = content.match(/initOrder\s*=\s*\[([\s\S]*?)\]/);
      if (initMatch) {
        this.parseInitializationOrder(initMatch[1]);
      }
    }
  }

  parseOrchestratorDependencies(depString) {
    const lines = depString.split('\n');

    for (const line of lines) {
      const match = line.match(/['"`](\w+)['"`]\s*:\s*\[(.*?)\]/);
      if (match) {
        const service = match[1];
        const deps = match[2]
          .split(',')
          .map(d => d.trim().replace(/['"`]/g, ''))
          .filter(d => d.length > 0);

        this.dependencies.set(service, deps);
      }
    }
  }

  parseInitializationOrder(orderString) {
    const services = orderString
      .split(',')
      .map(s => s.trim().replace(/['"`]/g, ''))
      .filter(s => s.length > 0);

    // Store initialization order
    this.initializationOrder = services;
  }

  async analyzeApiRoutes() {
    console.log('   🛣️ Analyzing API routes...');

    if (fs.existsSync(this.routesFile)) {
      const content = fs.readFileSync(this.routesFile, 'utf8');
      const lines = content.split('\n');

      let currentCategory = 'General';

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();

        // Detect category
        if (line.match(/^\/\/ ={10,}/)) {
          const nextLine = lines[i + 1]?.trim();
          if (nextLine && nextLine.startsWith('//')) {
            currentCategory = nextLine.replace(/^\/\/ /, '').replace(/ ROUTES?$/i, '');
          }
        }

        // Detect routes
        const routeMatch = line.match(/router\.(get|post|put|delete|patch)\s*\(\s*['"`]([^'"`]+)['"`]/);
        if (routeMatch) {
          this.apiEndpoints.push({
            method: routeMatch[1].toUpperCase(),
            path: routeMatch[2],
            category: currentCategory
          });
        }
      }
    }
  }

  async categorizeServices() {
    console.log('   📂 Categorizing services...');

    for (const [name, service] of this.services) {
      const category = service.category;

      if (!this.serviceCategories[category]) {
        this.serviceCategories[category] = [];
      }

      this.serviceCategories[category].push(service);
    }
  }

  async generateMermaidDiagram() {
    console.log('   🧩 Generating Mermaid dependency diagram...');

    let mermaid = `graph TD
    %% Servient Platform Service Architecture
    %% Generated ${new Date().toISOString()}

    %% Service Categories
`;

    // Add category subgraphs
    Object.entries(this.serviceCategories).forEach(([category, services]) => {
      const categoryId = category.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_]/g, '');

      mermaid += `    subgraph ${categoryId}["${category}"]\n`;

      services.forEach(service => {
        const serviceId = service.name.replace(/Service$/, '');
        mermaid += `        ${serviceId}[${service.name}]\n`;
      });

      mermaid += `    end\n\n`;
    });

    // Add dependencies
    mermaid += `    %% Dependencies\n`;

    for (const [service, deps] of this.dependencies) {
      const serviceId = service.replace(/Service$/, '');

      deps.forEach(dep => {
        const depId = dep.replace(/Service$/, '');
        mermaid += `    ${serviceId} --> ${depId}\n`;
      });
    }

    // Add styling
    mermaid += `
    %% Styling
    classDef coreService fill:#e1f5fe,stroke:#01579b,stroke-width:2px
    classDef aiService fill:#f3e5f5,stroke:#4a148c,stroke-width:2px
    classDef integrationService fill:#e8f5e8,stroke:#1b5e20,stroke-width:2px
    classDef dataService fill:#fff3e0,stroke:#e65100,stroke-width:2px
`;

    const mermaidFile = path.join(this.outputDir, 'service-architecture.mmd');
    fs.writeFileSync(mermaidFile, mermaid);
    console.log(`   ✅ Mermaid diagram: ${mermaidFile}`);
  }

  async generateDependencyMatrix() {
    console.log('   📊 Generating dependency matrix...');

    const serviceNames = Array.from(this.services.keys()).sort();

    let matrix = `# Service Dependency Matrix

| Service | ${serviceNames.join(' | ')} |
|---------|${serviceNames.map(() => '---').join('|')}|
`;

    serviceNames.forEach(service => {
      const deps = this.dependencies.get(service) || [];
      const row = serviceNames.map(target =>
        deps.includes(target) ? '✅' : ' '
      );

      matrix += `| ${service} | ${row.join(' | ')} |\n`;
    });

    matrix += `\n## Legend
- ✅ = Service depends on
- Empty = No dependency

**Total Services:** ${serviceNames.length}
**Total Dependencies:** ${Array.from(this.dependencies.values()).flat().length}
`;

    const matrixFile = path.join(this.outputDir, 'dependency-matrix.md');
    fs.writeFileSync(matrixFile, matrix);
    console.log(`   ✅ Dependency matrix: ${matrixFile}`);
  }

  async generateServiceInventory() {
    console.log('   📋 Generating service inventory...');

    let inventory = `# Service Inventory

**Total Services:** ${this.services.size}
**Categories:** ${Object.keys(this.serviceCategories).length}
**API Endpoints:** ${this.apiEndpoints.length}

---

`;

    // Service by category
    Object.entries(this.serviceCategories).forEach(([category, services]) => {
      inventory += `## ${category}\n\n`;

      services.forEach(service => {
        inventory += `### ${service.name}\n\n`;
        inventory += `**File:** \`${service.file}\`\n\n`;
        inventory += `**Description:** ${service.description}\n\n`;

        if (service.methods.length > 0) {
          inventory += `**Key Methods:** ${service.methods.slice(0, 10).join(', ')}\n\n`;
        }

        const deps = this.dependencies.get(service.name) || [];
        if (deps.length > 0) {
          inventory += `**Dependencies:** ${deps.join(', ')}\n\n`;
        }

        inventory += '---\n\n';
      });
    });

    // API endpoints summary
    inventory += `## API Endpoints by Category\n\n`;

    const endpointsByCategory = {};
    this.apiEndpoints.forEach(endpoint => {
      if (!endpointsByCategory[endpoint.category]) {
        endpointsByCategory[endpoint.category] = [];
      }
      endpointsByCategory[endpoint.category].push(endpoint);
    });

    Object.entries(endpointsByCategory).forEach(([category, endpoints]) => {
      inventory += `### ${category}\n\n`;
      endpoints.forEach(endpoint => {
        inventory += `- \`${endpoint.method} ${endpoint.path}\`\n`;
      });
      inventory += '\n';
    });

    const inventoryFile = path.join(this.outputDir, 'service-inventory.md');
    fs.writeFileSync(inventoryFile, inventory);
    console.log(`   ✅ Service inventory: ${inventoryFile}`);
  }

  async generateArchitectureOverview() {
    console.log('   🏛️ Generating architecture overview...');

    const overview = `# Servient Platform Architecture Overview

Generated: ${new Date().toISOString()}

## System Statistics

- **Services:** ${this.services.size}
- **Service Categories:** ${Object.keys(this.serviceCategories).length}
- **API Endpoints:** ${this.apiEndpoints.length}
- **Service Dependencies:** ${Array.from(this.dependencies.values()).flat().length}

## Architecture Principles

### Service-Oriented Architecture (SOA)
The Servient Platform follows a modular, service-oriented architecture with:

- **Central Orchestration** via ServientOrchestrator
- **Dependency Injection** for service management
- **Event-Driven Communication** between services
- **Universal Business Patterns** across all domains

### Service Categories

${Object.entries(this.serviceCategories).map(([category, services]) =>
  `- **${category}:** ${services.length} services`
).join('\n')}

## Service Initialization Order

${this.initializationOrder ?
  this.initializationOrder.map((service, index) =>
    `${index + 1}. ${service}`
  ).join('\n') :
  'Service initialization order not found in orchestrator'
}

## Key Architectural Patterns

### Universal Business Service Pattern
Every business integration follows the same pattern:
1. Bulk discovery methods with sophisticated caching
2. Individual item methods using same processing as bulk
3. MCP coordination through ServientOrchestrator
4. Prompt template systems for LLM operations
5. Business Service Registry caching for performance

### Multi-Org Data Partitioning
- Org-scoped collections in ArangoDB
- Real org IDs (18-char Salesforce format)
- Collection naming: \`org_{orgId}_{collectionType}\`

### Error Handling & Logging
- AppError for operational errors
- Structured logging with context
- Health monitoring for all services

## Files Generated

1. **service-architecture.mmd** - Mermaid dependency diagram
2. **dependency-matrix.md** - Service dependency matrix
3. **service-inventory.md** - Complete service catalog
4. **architecture-overview.md** - This overview document

## Next Steps

1. Review service dependencies for optimization opportunities
2. Consider splitting large services with many dependencies
3. Implement interface definitions for service contracts
4. Add performance monitoring for bottleneck identification
`;

    const overviewFile = path.join(this.outputDir, 'architecture-overview.md');
    fs.writeFileSync(overviewFile, overview);
    console.log(`   ✅ Architecture overview: ${overviewFile}`);
  }
}

// CLI interface
if (process.argv[1] === __filename) {
  const mapper = new ArchitectureMapper();
  mapper.generate()
    .then(() => {
      console.log('🎉 Architecture mapping completed!');
    })
    .catch(error => {
      console.error('💥 Architecture mapping failed:', error.message);
      process.exit(1);
    });
}

export default ArchitectureMapper;