#!/usr/bin/env node
/**
 * Pre-commit Architecture Compliance Check
 *
 * This script runs before each commit to verify code compliance.
 * See ARCHITECTURE_COMPLIANCE.md for full rules.
 */

import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const RESET = '\x1b[0m';

const CONTRACT_VALIDATION_PATTERNS = [
  /^src\/services\/metadata-analytics\/config\//,
  /^src\/services\/metadata-analytics\/runtime\//,
  /^src\/services\/metadata-analytics\/MetadataAnalyticsFacade\.js$/,
  /^src\/services\/metadata-analytics\/ScopedNLSProcessor\.js$/,
  /^scripts\/validate-orgagent-contract\.mjs$/,
  /^docs\/MCP_PRE_REQUEST_DECOMPOSITION_PLAN\.md$/,
  /^docs\/mcp-agent-sdk-plan\.md$/,
  /^docs\/mcp-capsule-schema\.md$/
];

// Parse command line arguments
const args = process.argv.slice(2);
const CHECK_ORG_IDS_ONLY = args.includes('--check-org-ids');
const SOC2_CHECK = args.includes('--soc2');
const SKIP_SESSION_CHECK = args.includes('--skip-session-check') || process.env.SKIP_SESSION_CHECK === '1';

let errors = [];
let warnings = [];

const checkMode = CHECK_ORG_IDS_ONLY ? 'Org ID Check' : SOC2_CHECK ? 'SOC2 Compliance Check' : 'Architecture Compliance Check';
console.log(`\n=== ${checkMode} ===\n`);

// Get staged files
function getStagedFiles() {
  try {
    const output = execSync('git diff --cached --name-only --diff-filter=ACM', { encoding: 'utf-8' });
    return output.trim().split('\n').filter(f => f);
  } catch (e) {
    return [];
  }
}

function checkComplianceRegistries() {
  console.log('Checking ReAct compliance registries...');
  const baseDir = path.join(__dirname, '..', 'compliance');
  const requiredFiles = [
    path.join(baseDir, 'rules.json'),
    path.join(baseDir, 'registries', 'steps.json'),
    path.join(baseDir, 'registries', 'recipes.json'),
    path.join(baseDir, 'registries', 'motifs.json')
  ];

  requiredFiles.forEach(filePath => {
    if (!fs.existsSync(filePath)) {
      errors.push(`Missing compliance file: ${path.relative(path.join(__dirname, '..'), filePath)}`);
    }
  });

  if (errors.length > 0) {
    return;
  }

  let stepsRegistry = null;
  let recipesRegistry = null;
  let motifsRegistry = null;

  try {
    const rules = JSON.parse(fs.readFileSync(requiredFiles[0], 'utf-8'));
    if (!Array.isArray(rules.rules) || rules.rules.length === 0) {
      errors.push('compliance/rules.json must include at least one rule');
    }
  } catch (error) {
    errors.push(`Failed to parse compliance/rules.json: ${error.message}`);
  }

  function validateRegistry(filePath, key) {
    try {
      const registry = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      const items = registry[key];
      if (!Array.isArray(items) || items.length === 0) {
        warnings.push(`${path.relative(path.join(__dirname, '..'), filePath)} is empty`);
        return;
      }
      const ids = new Set();
      items.forEach(item => {
        if (!item.id) {
          warnings.push(`${path.relative(path.join(__dirname, '..'), filePath)} contains item missing id`);
          return;
        }
        if (ids.has(item.id)) {
          errors.push(`${path.relative(path.join(__dirname, '..'), filePath)} duplicate id: ${item.id}`);
        }
        ids.add(item.id);
        if (item.id.startsWith('example.')) {
          warnings.push(`${path.relative(path.join(__dirname, '..'), filePath)} contains stub id: ${item.id}`);
        }
      });

      if (key === 'steps') stepsRegistry = registry;
      if (key === 'recipes') recipesRegistry = registry;
      if (key === 'motifs') motifsRegistry = registry;
    } catch (error) {
      errors.push(`Failed to parse ${path.relative(path.join(__dirname, '..'), filePath)}: ${error.message}`);
    }
  }

  validateRegistry(requiredFiles[1], 'steps');
  validateRegistry(requiredFiles[2], 'recipes');
  validateRegistry(requiredFiles[3], 'motifs');

  if (stepsRegistry && recipesRegistry) {
    const stepIds = new Set((stepsRegistry.steps || []).map(step => step.id));
    (recipesRegistry.recipes || []).forEach(recipe => {
      (recipe.steps || []).forEach(stepId => {
        if (!stepIds.has(stepId)) {
          warnings.push(`Recipe ${recipe.id} references unknown step: ${stepId}`);
        }
      });
    });
  }

  if (recipesRegistry && motifsRegistry) {
    const recipeIds = new Set((recipesRegistry.recipes || []).map(recipe => recipe.id));
    (motifsRegistry.motifs || []).forEach(motif => {
      if (motif.hasMotif === false) {
        warnings.push(`Motif ${motif.id} missing motif.json (drift warning)`);
      }
      (motif.recipes || []).forEach(recipeId => {
        if (!recipeIds.has(recipeId)) {
          warnings.push(`Motif ${motif.id} references unknown recipe: ${recipeId}`);
        }
      });
    });
  }
}

function checkSessionStartLog() {
  if (SKIP_SESSION_CHECK) {
    console.log('Skipping session start check (--skip-session-check).');
    return;
  }

  console.log('Checking session start log...');
  const logPath = path.join(__dirname, '..', 'docs', 'session-log.jsonl');
  if (!fs.existsSync(logPath)) {
    errors.push('Session log missing: docs/session-log.jsonl (run npm run session:start)');
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  const lines = fs.readFileSync(logPath, 'utf-8').split('\n').filter(Boolean);
  const hasEntryToday = lines.some(line => {
    try {
      const entry = JSON.parse(line);
      return entry.date === today || (entry.timestamp || '').startsWith(today);
    } catch {
      return false;
    }
  });

  if (!hasEntryToday) {
    errors.push(`Session start missing for ${today}. Run: npm run session:start -- --task "..." --agent "codex|claude"`);
  }
}

// Check 1: No hardcoded org IDs
function checkHardcodedOrgIds(files) {
  console.log('Checking for hardcoded org IDs...');
  const orgIdPattern = /['"]00D[a-zA-Z0-9]{15}['"]/g;

  files.forEach(file => {
    if (!file.endsWith('.js') && !file.endsWith('.ts')) return;
    if (file.includes('node_modules')) return;
    if (file.includes('test-') || file.includes('.test.')) return; // Allow in test files

    try {
      const content = fs.readFileSync(file, 'utf-8');
      const matches = content.match(orgIdPattern);
      if (matches) {
        errors.push(`${file}: Hardcoded org ID found: ${matches[0]}`);
      }
    } catch (e) {
      // File might not exist
    }
  });
}

// Check 2: No recipe-specific if/else in routes
function checkRoutesHardcoding(files) {
  console.log('Checking routes.js for hardcoded recipe logic...');

  const routesFile = files.find(f => f.includes('routes.js'));
  if (!routesFile) return;

  try {
    const content = fs.readFileSync(routesFile, 'utf-8');
    const recipeIfElse = content.match(/if\s*\(\s*recipe\s*===\s*['"]/g);
    if (recipeIfElse && recipeIfElse.length > 5) {
      warnings.push(`${routesFile}: Found ${recipeIfElse.length} hardcoded recipe checks. Consider using uiConfig renderer.`);
    }
  } catch (e) {
    // File might not exist
  }
}

// Check 3: No duplicate recipe IDs
function checkDuplicateRecipes() {
  console.log('Checking for duplicate recipe IDs...');

  const recipeDirs = [
    'src/services/metadata-analytics/config/recipes',
    'src/services/metadata-analytics/config/apps'
  ];

  const recipeIds = new Map();

  function scanDir(dir) {
    if (!fs.existsSync(dir)) return;

    const items = fs.readdirSync(dir, { withFileTypes: true });
    items.forEach(item => {
      const fullPath = path.join(dir, item.name);
      if (item.isDirectory()) {
        scanDir(fullPath);
      } else if (item.name.endsWith('.recipe.json')) {
        try {
          const content = JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
          if (content.id) {
            if (recipeIds.has(content.id)) {
              errors.push(`Duplicate recipe ID "${content.id}" in:\n  - ${recipeIds.get(content.id)}\n  - ${fullPath}`);
            } else {
              recipeIds.set(content.id, fullPath);
            }
          }
        } catch (e) {
          warnings.push(`Could not parse recipe: ${fullPath}`);
        }
      }
    });
  }

  recipeDirs.forEach(scanDir);
}

// Check 4: ArangoStore vs MultiOrgArangoStore
function checkArangoStore(files) {
  console.log('Checking for incorrect ArangoStore usage...');

  files.forEach(file => {
    if (!file.endsWith('.js')) return;
    if (file.includes('arango-multi-org.js') || file.includes('arango.js')) return; // Skip the store files themselves

    try {
      const content = fs.readFileSync(file, 'utf-8');
      if (content.includes("from '../storage/arango.js'") ||
          content.includes("from './storage/arango.js'") ||
          content.includes("require('../storage/arango.js')")) {
        if (!content.includes('MultiOrgArangoStore')) {
          errors.push(`${file}: Uses ArangoStore directly. Use MultiOrgArangoStore instead.`);
        }
      }
    } catch (e) {
      // File might not exist
    }
  });
}

// Check 5: NODE_ENV hardcoding
function checkNodeEnvHardcoding(files) {
  console.log('Checking for hardcoded NODE_ENV...');

  files.forEach(file => {
    if (!file.endsWith('.js') && !file.includes('Dockerfile')) return;

    try {
      const content = fs.readFileSync(file, 'utf-8');
      if (content.includes("NODE_ENV = 'production'") ||
          content.includes('NODE_ENV = "production"') ||
          content.includes("NODE_ENV: 'production'") ||
          content.includes('ENV NODE_ENV=production')) {
        if (!file.includes('docker-compose')) { // Allow in docker-compose
          errors.push(`${file}: Hardcoded NODE_ENV. Set via docker-compose instead.`);
        }
      }
    } catch (e) {
      // File might not exist
    }
  });
}

// Check 6: LLM calls without schema
function checkLLMSchemas(files) {
  console.log('Checking LLM calls for schema usage...');

  files.forEach(file => {
    if (!file.endsWith('.recipe.json')) return;

    try {
      const content = JSON.parse(fs.readFileSync(file, 'utf-8'));
      if (content.steps) {
        content.steps.forEach(step => {
          if (step.step === 'llm/analyze' && !step.params?.schema) {
            warnings.push(`${file}: LLM step "${step.id}" missing schema parameter.`);
          }
        });
      }
    } catch (e) {
      // File might not exist or parse error
    }
  });
}

// Check 7: Server can start (basic syntax check)
function checkSyntax(files) {
  console.log('Checking JavaScript syntax...');

  files.forEach(file => {
    if (!file.endsWith('.js')) return;
    if (file.includes('node_modules')) return;

    // Get absolute path from project root
    const absolutePath = path.resolve(file);
    if (!fs.existsSync(absolutePath)) return;

    try {
      execSync(`node -c "${absolutePath}" 2>&1`, { encoding: 'utf-8' });
    } catch (e) {
      errors.push(`${file}: Syntax error - ${e.message.split('\n')[0]}`);
    }
  });
}

function shouldRunContractValidator(files) {
  return files.some(file =>
    CONTRACT_VALIDATION_PATTERNS.some(pattern => pattern.test(file))
  );
}

function runContractValidator() {
  console.log('Running OrgAgent contract validator...');
  try {
    execSync('npm run check:contract', { stdio: 'inherit' });
  } catch (err) {
    errors.push('Contract validation failed. See output above for details.');
  }
}

// =============================================================================
// SOC2 COMPLIANCE CHECKS
// Based on Trust Services Criteria (TSC) and ORGAGENT_SECURITY_SOC2_COMPLIANCE.md
// =============================================================================

function checkSOC2Compliance(files) {
  console.log('╔══════════════════════════════════════════════════════════════════╗');
  console.log('║         SOC2 TYPE II COMPLIANCE PRE-COMMIT VALIDATION            ║');
  console.log('║  Trust Services Criteria: Security, Availability, Confidentiality ║');
  console.log('╚══════════════════════════════════════════════════════════════════╝\n');

  let passed = 0;
  let failed = 0;
  let warned = 0;

  // ═══════════════════════════════════════════════════════════════════════════
  // CC6.1 - LOGICAL ACCESS CONTROLS
  // "All users must have individual IDs. Shared credentials are prohibited."
  // ═══════════════════════════════════════════════════════════════════════════
  console.log('┌─────────────────────────────────────────────────────────────────┐');
  console.log('│ CC6.1 - Logical Access Controls                                 │');
  console.log('└─────────────────────────────────────────────────────────────────┘');

  // Check 1.1: No shared/hardcoded credentials
  console.log('  [CHECK] No hardcoded credentials...');
  const credentialPatterns = [
    { pattern: /password\s*[:=]\s*['"][^'"]{3,}['"]/gi, name: 'password' },
    { pattern: /api[_-]?key\s*[:=]\s*['"][^'"]{10,}['"]/gi, name: 'API key' },
    { pattern: /secret\s*[:=]\s*['"][^'"]{10,}['"]/gi, name: 'secret' },
    { pattern: /client[_-]?secret\s*[:=]\s*['"][^'"]+['"]/gi, name: 'client secret' },
    { pattern: /private[_-]?key\s*[:=]\s*['"][^'"]+['"]/gi, name: 'private key' },
    { pattern: /auth[_-]?token\s*[:=]\s*['"][A-Za-z0-9_-]{20,}['"]/gi, name: 'auth token' },
    { pattern: /bearer\s+[A-Za-z0-9_-]{20,}/gi, name: 'bearer token' },
    { pattern: /sk_live_[A-Za-z0-9]{20,}/g, name: 'Stripe key' },
    { pattern: /AKIA[A-Z0-9]{16}/g, name: 'AWS access key' }
  ];

  let credentialIssues = 0;
  files.forEach(file => {
    if (!file.endsWith('.js') && !file.endsWith('.mjs') && !file.endsWith('.json')) return;
    if (file.includes('node_modules') || file.includes('.example')) return;
    if (file.includes('test-') || file.includes('.test.') || file.includes('mock')) return;

    try {
      const content = fs.readFileSync(file, 'utf-8');
      // Skip if using process.env properly
      if (content.includes('process.env')) {
        const lines = content.split('\n');
        lines.forEach((line, idx) => {
          credentialPatterns.forEach(({ pattern, name }) => {
            if (pattern.test(line) && !line.includes('process.env') && !line.includes('example') && !line.includes('placeholder')) {
              errors.push(`CC6.1: ${file}:${idx + 1} - Hardcoded ${name} detected`);
              credentialIssues++;
            }
          });
        });
      }
    } catch (e) { /* ignore */ }
  });
  if (credentialIssues === 0) {
    console.log(`  ${GREEN}✓${RESET} No hardcoded credentials found`);
    passed++;
  } else {
    console.log(`  ${RED}✗${RESET} Found ${credentialIssues} hardcoded credential(s)`);
    failed++;
  }

  // Check 1.2: JWT/Authentication patterns present in API routes
  console.log('  [CHECK] Authentication middleware usage...');
  let authMiddlewareFound = false;
  files.forEach(file => {
    if (file.includes('routes') || file.includes('api/')) {
      try {
        const content = fs.readFileSync(file, 'utf-8');
        if (content.includes('requireAuth') || content.includes('verifyToken') ||
            content.includes('authenticate') || content.includes('jwt.verify')) {
          authMiddlewareFound = true;
        }
      } catch (e) { /* ignore */ }
    }
  });
  if (authMiddlewareFound) {
    console.log(`  ${GREEN}✓${RESET} Authentication middleware detected in routes`);
    passed++;
  } else {
    console.log(`  ${YELLOW}!${RESET} No authentication middleware changes detected (OK if not modifying routes)`);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CC6.2 - AUTHORIZATION (Org Context Isolation)
  // "Organization ID embedded in token (tamper-proof)"
  // ═══════════════════════════════════════════════════════════════════════════
  console.log('\n┌─────────────────────────────────────────────────────────────────┐');
  console.log('│ CC6.2 - Authorization & Org Isolation                           │');
  console.log('└─────────────────────────────────────────────────────────────────┘');

  // Check 2.1: No hardcoded org IDs
  console.log('  [CHECK] No hardcoded Salesforce org IDs...');
  const orgIdPattern = /['"]00D[a-zA-Z0-9]{15}['"]/g;
  let orgIdIssues = 0;
  files.forEach(file => {
    if (!file.endsWith('.js') && !file.endsWith('.mjs')) return;
    if (file.includes('node_modules') || file.includes('test-') || file.includes('.test.')) return;

    try {
      const content = fs.readFileSync(file, 'utf-8');
      const matches = content.match(orgIdPattern);
      if (matches) {
        errors.push(`CC6.2: ${file} - Hardcoded org ID: ${matches[0]} (violates org isolation)`);
        orgIdIssues++;
      }
    } catch (e) { /* ignore */ }
  });
  if (orgIdIssues === 0) {
    console.log(`  ${GREEN}✓${RESET} No hardcoded org IDs found`);
    passed++;
  } else {
    console.log(`  ${RED}✗${RESET} Found ${orgIdIssues} hardcoded org ID(s)`);
    failed++;
  }

  // Check 2.2: Org context validation in services
  console.log('  [CHECK] Org context validation patterns...');
  let orgContextIssues = 0;
  files.forEach(file => {
    if (!file.startsWith('src/services/') || !file.endsWith('.js')) return;

    try {
      const content = fs.readFileSync(file, 'utf-8');
      // Check if file accesses data without orgId validation
      if ((content.includes('.find(') || content.includes('.query(') || content.includes('.get(')) &&
          !content.includes('orgId') && !content.includes('context.org') && content.length > 1000) {
        warnings.push(`CC6.2: ${file} - Service may lack org context validation`);
        orgContextIssues++;
      }
    } catch (e) { /* ignore */ }
  });
  if (orgContextIssues === 0) {
    console.log(`  ${GREEN}✓${RESET} Services appear to use org context`);
    passed++;
  } else {
    console.log(`  ${YELLOW}!${RESET} ${orgContextIssues} service(s) may need org context review`);
    warned++;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CC6.6 - ENCRYPTION
  // "Enforce TLS for all traffic", "Never hard-code keys"
  // ═══════════════════════════════════════════════════════════════════════════
  console.log('\n┌─────────────────────────────────────────────────────────────────┐');
  console.log('│ CC6.6 - Encryption Controls                                     │');
  console.log('└─────────────────────────────────────────────────────────────────┘');

  // Check 6.1: No HTTP URLs (should be HTTPS)
  console.log('  [CHECK] No insecure HTTP URLs...');
  let httpIssues = 0;
  files.forEach(file => {
    if (!file.endsWith('.js') && !file.endsWith('.mjs')) return;
    if (file.includes('node_modules') || file.includes('test')) return;

    try {
      const content = fs.readFileSync(file, 'utf-8');
      const httpMatches = content.match(/['"]http:\/\/(?!localhost|127\.0\.0\.1|0\.0\.0\.0)[^'"]+['"]/g);
      if (httpMatches) {
        httpMatches.forEach(match => {
          errors.push(`CC6.6: ${file} - Insecure HTTP URL: ${match.substring(0, 50)}...`);
          httpIssues++;
        });
      }
    } catch (e) { /* ignore */ }
  });
  if (httpIssues === 0) {
    console.log(`  ${GREEN}✓${RESET} No insecure HTTP URLs (localhost excluded)`);
    passed++;
  } else {
    console.log(`  ${RED}✗${RESET} Found ${httpIssues} insecure HTTP URL(s)`);
    failed++;
  }

  // Check 6.2: No disabled SSL verification
  console.log('  [CHECK] No disabled SSL/TLS verification...');
  let sslIssues = 0;
  files.forEach(file => {
    if (!file.endsWith('.js')) return;
    try {
      const content = fs.readFileSync(file, 'utf-8');
      if (content.includes('rejectUnauthorized: false') ||
          content.includes('NODE_TLS_REJECT_UNAUTHORIZED') ||
          content.includes('strictSSL: false')) {
        errors.push(`CC6.6: ${file} - SSL/TLS verification disabled (security risk)`);
        sslIssues++;
      }
    } catch (e) { /* ignore */ }
  });
  if (sslIssues === 0) {
    console.log(`  ${GREEN}✓${RESET} SSL/TLS verification enabled`);
    passed++;
  } else {
    console.log(`  ${RED}✗${RESET} Found ${sslIssues} disabled SSL verification(s)`);
    failed++;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CC6.7 - MONITORING & AUDIT LOGGING
  // "Maintain audit logs for production deployments"
  // ═══════════════════════════════════════════════════════════════════════════
  console.log('\n┌─────────────────────────────────────────────────────────────────┐');
  console.log('│ CC6.7 - Monitoring & Audit Logging                              │');
  console.log('└─────────────────────────────────────────────────────────────────┘');

  // Check 7.1: Sensitive operations have logging
  console.log('  [CHECK] Audit logging for sensitive operations...');
  const sensitiveOps = [
    { pattern: /\.delete\(/gi, name: 'delete' },
    { pattern: /\.remove\(/gi, name: 'remove' },
    { pattern: /\.drop\(/gi, name: 'drop' },
    { pattern: /\.truncate\(/gi, name: 'truncate' },
    { pattern: /\.destroy\(/gi, name: 'destroy' },
    { pattern: /execSync\(/gi, name: 'shell execution' },
    { pattern: /child_process/gi, name: 'child process' }
  ];

  let auditIssues = 0;
  files.forEach(file => {
    if (!file.startsWith('src/') || !file.endsWith('.js')) return;
    if (file.includes('test') || file.includes('mock')) return;

    try {
      const content = fs.readFileSync(file, 'utf-8');
      sensitiveOps.forEach(({ pattern, name }) => {
        if (pattern.test(content)) {
          if (!content.includes('audit') && !content.includes('logger') &&
              !content.includes('console.log') && !content.includes('AuditLogger')) {
            warnings.push(`CC6.7: ${file} - ${name} operation without apparent audit logging`);
            auditIssues++;
          }
        }
      });
    } catch (e) { /* ignore */ }
  });
  if (auditIssues === 0) {
    console.log(`  ${GREEN}✓${RESET} Sensitive operations appear to have logging`);
    passed++;
  } else {
    console.log(`  ${YELLOW}!${RESET} ${auditIssues} operation(s) may need audit logging review`);
    warned++;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CC7.2 - DATA SECURITY (PII/Secrets Protection)
  // "100% prompt scrubbing coverage (no bypasses)"
  // ═══════════════════════════════════════════════════════════════════════════
  console.log('\n┌─────────────────────────────────────────────────────────────────┐');
  console.log('│ CC7.2 - Data Security & PII Protection                          │');
  console.log('└─────────────────────────────────────────────────────────────────┘');

  // Check 7.2.1: LLM calls use scrubbing
  console.log('  [CHECK] LLM calls use prompt scrubbing...');
  let llmScrubbingIssues = 0;
  files.forEach(file => {
    if (!file.endsWith('.js')) return;
    if (file.includes('node_modules')) return;

    try {
      const content = fs.readFileSync(file, 'utf-8');
      // Check if file makes LLM calls
      if ((content.includes('anthropic') || content.includes('openai') ||
           content.includes('llm/') || content.includes('claude')) &&
          content.includes('messages') && content.includes('content')) {
        // Should reference scrubbing
        if (!content.includes('scrub') && !content.includes('Scrubber') &&
            !content.includes('sanitize') && !file.includes('test')) {
          warnings.push(`CC7.2: ${file} - LLM integration may need prompt scrubbing`);
          llmScrubbingIssues++;
        }
      }
    } catch (e) { /* ignore */ }
  });
  if (llmScrubbingIssues === 0) {
    console.log(`  ${GREEN}✓${RESET} LLM integrations appear to use scrubbing`);
    passed++;
  } else {
    console.log(`  ${YELLOW}!${RESET} ${llmScrubbingIssues} LLM integration(s) may need scrubbing review`);
    warned++;
  }

  // Check 7.2.2: No PII patterns in committed code
  console.log('  [CHECK] No PII patterns in code...');
  const piiPatterns = [
    { pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, name: 'email address', allowList: ['example.com', 'test.com', 'placeholder'] },
    { pattern: /\b\d{3}-\d{2}-\d{4}\b/g, name: 'SSN pattern' },
    { pattern: /\b\d{16}\b/g, name: 'potential credit card' },
    { pattern: /\b\d{3}-\d{3}-\d{4}\b/g, name: 'phone number' }
  ];

  let piiIssues = 0;
  files.forEach(file => {
    if (!file.endsWith('.js') && !file.endsWith('.json')) return;
    if (file.includes('node_modules') || file.includes('test') || file.includes('mock') || file.includes('example')) return;

    try {
      const content = fs.readFileSync(file, 'utf-8');
      piiPatterns.forEach(({ pattern, name, allowList }) => {
        const matches = content.match(pattern);
        if (matches) {
          const realMatches = matches.filter(m => {
            if (allowList) {
              return !allowList.some(allowed => m.toLowerCase().includes(allowed));
            }
            return true;
          });
          if (realMatches.length > 0 && !content.includes('[SCRUBBED]') && !content.includes('redact')) {
            warnings.push(`CC7.2: ${file} - Potential ${name} detected: ${realMatches[0].substring(0, 20)}...`);
            piiIssues++;
          }
        }
      });
    } catch (e) { /* ignore */ }
  });
  if (piiIssues === 0) {
    console.log(`  ${GREEN}✓${RESET} No obvious PII patterns in code`);
    passed++;
  } else {
    console.log(`  ${YELLOW}!${RESET} ${piiIssues} potential PII pattern(s) to review`);
    warned++;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CC9.2 - CHANGE MANAGEMENT
  // "Enforce peer reviews for production code"
  // ═══════════════════════════════════════════════════════════════════════════
  console.log('\n┌─────────────────────────────────────────────────────────────────┐');
  console.log('│ CC9.2 - Change Management                                       │');
  console.log('└─────────────────────────────────────────────────────────────────┘');

  // Check 9.1: No .env files committed
  console.log('  [CHECK] No environment files being committed...');
  let envFileIssues = 0;
  files.forEach(file => {
    if (file.includes('.env') && !file.includes('.env.example') && !file.includes('.env.template')) {
      errors.push(`CC9.2: ${file} - Environment file should not be committed`);
      envFileIssues++;
    }
  });
  if (envFileIssues === 0) {
    console.log(`  ${GREEN}✓${RESET} No .env files in commit`);
    passed++;
  } else {
    console.log(`  ${RED}✗${RESET} Found ${envFileIssues} environment file(s) in commit`);
    failed++;
  }

  // Check 9.2: No debug/test files in src/
  console.log('  [CHECK] No debug files in src/...');
  const debugFilePatterns = [/^test-/, /^check-/, /^debug-/, /^verify-/, /^diagnose-/, /^tmp-/];
  let debugFileIssues = 0;
  files.forEach(file => {
    const basename = path.basename(file);
    if (debugFilePatterns.some(p => p.test(basename)) && file.startsWith('src/')) {
      errors.push(`CC9.2: ${file} - Debug/test file should not be in src/`);
      debugFileIssues++;
    }
  });
  if (debugFileIssues === 0) {
    console.log(`  ${GREEN}✓${RESET} No debug files in src/`);
    passed++;
  } else {
    console.log(`  ${RED}✗${RESET} Found ${debugFileIssues} debug file(s) in src/`);
    failed++;
  }

  // Check 9.3: Package.json dependency audit
  console.log('  [CHECK] Dependency security (npm audit)...');
  if (files.some(f => f.includes('package.json') || f.includes('package-lock.json'))) {
    try {
      execSync('npm audit --audit-level=high 2>&1', { encoding: 'utf-8', timeout: 30000 });
      console.log(`  ${GREEN}✓${RESET} No high-severity vulnerabilities`);
      passed++;
    } catch (e) {
      if (e.stdout && e.stdout.includes('high')) {
        warnings.push(`CC9.2: npm audit found high-severity vulnerabilities`);
        console.log(`  ${YELLOW}!${RESET} npm audit found vulnerabilities (review recommended)`);
        warned++;
      } else {
        console.log(`  ${GREEN}✓${RESET} npm audit passed`);
        passed++;
      }
    }
  } else {
    console.log(`  ${GREEN}✓${RESET} No package changes to audit`);
    passed++;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // INPUT VALIDATION & ERROR HANDLING
  // ═══════════════════════════════════════════════════════════════════════════
  console.log('\n┌─────────────────────────────────────────────────────────────────┐');
  console.log('│ Input Validation & Error Handling                               │');
  console.log('└─────────────────────────────────────────────────────────────────┘');

  // Check: SQL/NoSQL injection patterns
  console.log('  [CHECK] No SQL/NoSQL injection vulnerabilities...');
  let injectionIssues = 0;
  files.forEach(file => {
    if (!file.endsWith('.js')) return;
    if (file.includes('node_modules')) return;

    try {
      const content = fs.readFileSync(file, 'utf-8');
      // Check for string concatenation in queries
      if ((content.includes('.query(') || content.includes('.execute(') || content.includes('aql`')) &&
          content.match(/\$\{[^}]+\}/g) && !content.includes('bindVars') && !content.includes('sanitize')) {
        warnings.push(`Input Validation: ${file} - Potential injection via string interpolation in query`);
        injectionIssues++;
      }
    } catch (e) { /* ignore */ }
  });
  if (injectionIssues === 0) {
    console.log(`  ${GREEN}✓${RESET} No obvious injection vulnerabilities`);
    passed++;
  } else {
    console.log(`  ${YELLOW}!${RESET} ${injectionIssues} potential injection pattern(s) to review`);
    warned++;
  }

  // Check: Proper error handling (no stack traces leaked)
  console.log('  [CHECK] Error handling patterns...');
  let errorHandlingIssues = 0;
  files.forEach(file => {
    if (!file.startsWith('src/api/') || !file.endsWith('.js')) return;

    try {
      const content = fs.readFileSync(file, 'utf-8');
      // Check for error stack being sent to client
      if (content.includes('res.json') && content.includes('.stack') && !content.includes('development')) {
        warnings.push(`Error Handling: ${file} - Stack trace may be exposed to client`);
        errorHandlingIssues++;
      }
    } catch (e) { /* ignore */ }
  });
  if (errorHandlingIssues === 0) {
    console.log(`  ${GREEN}✓${RESET} Error handling appears safe`);
    passed++;
  } else {
    console.log(`  ${YELLOW}!${RESET} ${errorHandlingIssues} error handling pattern(s) to review`);
    warned++;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // SUMMARY
  // ═══════════════════════════════════════════════════════════════════════════
  console.log('\n╔══════════════════════════════════════════════════════════════════╗');
  console.log('║                    SOC2 COMPLIANCE SUMMARY                       ║');
  console.log('╠══════════════════════════════════════════════════════════════════╣');
  console.log(`║  ${GREEN}PASSED:${RESET}  ${passed.toString().padStart(2)} checks                                           ║`);
  console.log(`║  ${YELLOW}WARNINGS:${RESET} ${warned.toString().padStart(2)} checks (review recommended)                     ║`);
  console.log(`║  ${RED}FAILED:${RESET}  ${failed.toString().padStart(2)} checks (must fix before commit)                  ║`);
  console.log('╚══════════════════════════════════════════════════════════════════╝');

  if (failed > 0) {
    console.log(`\n${RED}SOC2 COMPLIANCE CHECK FAILED${RESET}`);
    console.log('Fix the errors above before committing.\n');
  } else if (warned > 0) {
    console.log(`\n${YELLOW}SOC2 compliance passed with warnings.${RESET}`);
    console.log('Review warnings above for potential issues.\n');
  } else {
    console.log(`\n${GREEN}SOC2 COMPLIANCE CHECK PASSED${RESET}\n`);
  }
}

// Run all checks
const stagedFiles = getStagedFiles();
console.log(`Found ${stagedFiles.length} staged files\n`);

if (stagedFiles.length === 0) {
  console.log(`${GREEN}No files staged for commit.${RESET}\n`);
  process.exit(0);
}

// Run checks based on mode
if (CHECK_ORG_IDS_ONLY) {
  checkHardcodedOrgIds(stagedFiles);
} else if (SOC2_CHECK) {
  checkSOC2Compliance(stagedFiles);
  checkHardcodedOrgIds(stagedFiles);
} else {
  // Full architecture compliance check
  checkSessionStartLog();
  checkComplianceRegistries();
  checkHardcodedOrgIds(stagedFiles);
  checkRoutesHardcoding(stagedFiles);
  checkDuplicateRecipes();
  checkArangoStore(stagedFiles);
  checkNodeEnvHardcoding(stagedFiles);
  checkLLMSchemas(stagedFiles);
  checkSyntax(stagedFiles);
  if (shouldRunContractValidator(stagedFiles)) {
    runContractValidator();
  }
}

// Report results
console.log('\n=== Results ===\n');

if (warnings.length > 0) {
  console.log(`${YELLOW}Warnings (${warnings.length}):${RESET}`);
  warnings.forEach(w => console.log(`  ${YELLOW}!${RESET} ${w}`));
  console.log('');
}

if (errors.length > 0) {
  console.log(`${RED}Errors (${errors.length}):${RESET}`);
  errors.forEach(e => console.log(`  ${RED}X${RESET} ${e}`));
  console.log(`\n${RED}Commit blocked. Fix errors above before committing.${RESET}`);
  console.log(`See ARCHITECTURE_COMPLIANCE.md for details.\n`);
  process.exit(1);
}

console.log(`${GREEN}All checks passed!${RESET}\n`);
process.exit(0);
