// scaffold-servient.js
const fs = require('fs');
const path = require('path');

const PROJECT_NAME = 'servient';
const PROJECT_STRUCTURE = {
  'src': {
    'api': {
      'routes.js': '',
      'websocket-server.js': '',      // NEW FILE ONLY
      'event-system.js': '',          // NEW FILE ONLY
      'middleware': {
        'auth.js': '',
        'error-handler.js': '',
        'org-context.js': '',
        'rate-limit.js': '',
        'request-logger.js': ''
      }
    },
    'mcp': {
      'orchestrator.js': '',
      'orchestrator-cached.js': '',   // NEW FILE ONLY
      'orchestrator-pooled.js': '',
      'connection-pool.js': '',
      'server.js': '',
      'tools': {                      // NEW DIRECTORY
        'salesforce-tools.js': '',    // NEW FILE ONLY
        'analytics-tools.js': '',     // NEW FILE ONLY
        'base-tool.js': ''            // NEW FILE ONLY
      }
    },
    'cache': {
      'redis.js': '',
      'user-cache.js': '',
      'org-cache.js': '',
      'cache-manager.js': ''
    },
    'storage': {
      'arango.js': '',
      'arango-multi-org.js': ''
    },
    'salesforce': {
      'connector.js': '',
      'api-limit-manager.js': ''      // NEW FILE ONLY
    },
    'utils': {
      'logger.js': '',
      'config.js': '',
      'errors.js': ''
    },
    'monitoring': {
      'health-check.js': ''
    },
    'index.js': ''
  },
  'config': {
    'index.js': '',
    'development.js': '',             // NEW FILE ONLY
    'production.js': ''               // NEW FILE ONLY
  },
  'client': {
    'public': {
      'index.html': '',
      'app.js': '',
      'style.css': '',
      'dashboard.html': '',           // NEW FILE ONLY
      'dashboard.js': '',             // NEW FILE ONLY
      'charts.js': ''                 // NEW FILE ONLY
    }
  },
  'test': {
    'test-client.js': '',
    'websocket-test.js': '',          // NEW FILE ONLY
    'integration-test.js': ''         // NEW FILE ONLY
  },
  'docs': {                           // NEW DIRECTORY
    'api.md': '',                     // NEW FILE ONLY
    'websocket-api.md': '',           // NEW FILE ONLY
    'deployment.md': '',              // NEW FILE ONLY
    'architecture.md': ''             // NEW FILE ONLY
  },
  '.env.example': '',
  '.gitignore': '',
  'package.json': '',
  'docker-compose.yml': '',
  'Dockerfile': '',                   // NEW FILE ONLY
  'README.md': ''
};

function createDirectoryStructure(basePath, structure) {
  Object.entries(structure).forEach(([name, content]) => {
    const fullPath = path.join(basePath, name);
    
    if (typeof content === 'object') {
      // It's a directory
      if (!fs.existsSync(fullPath)) {
        fs.mkdirSync(fullPath, { recursive: true });
        console.log(`📁 Created directory: ${fullPath}`);
      }
      createDirectoryStructure(fullPath, content);
    } else {
      // It's a file - ONLY CREATE IF IT DOESN'T EXIST
      if (!fs.existsSync(fullPath)) {
        fs.writeFileSync(fullPath, content);
        console.log(`📄 Created NEW file: ${fullPath}`);
      } else {
        console.log(`⚠️  SKIPPED existing file: ${fullPath}`);
      }
    }
  });
}

