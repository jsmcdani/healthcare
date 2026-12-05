#!/usr/bin/env node
// scripts/integrate-technical-debt-service.js
// Programmatically integrates TechnicalDebtAnalysisService into ServientOrchestrator

import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ORCHESTRATOR_PATH = path.join(__dirname, '../src/core/ServientOrchestrator.js');

async function integrateService() {
  console.log('🔧 Integrating TechnicalDebtAnalysisService into ServientOrchestrator...\n');

  // Read orchestrator file
  let content = await fs.readFile(ORCHESTRATOR_PATH, 'utf-8');
  const originalContent = content;
  let changesM = 0;

  // Change 1: Add property declaration
  console.log('Step 1: Adding property declaration...');
  const propertyPattern = /(this\.metadataGraph = null;)/;
  if (propertyPattern.test(content) && !content.includes('this.technicalDebtAnalysisService = null;')) {
    content = content.replace(
      propertyPattern,
      `$1\n    this.technicalDebtAnalysisService = null;`
    );
    changesM++;
    console.log('  ✅ Property added');
  } else if (content.includes('this.technicalDebtAnalysisService = null;')) {
    console.log('  ⏭️  Property already exists');
  } else {
    console.log('  ⚠️  Property pattern not found');
  }

  // Change 2: Add to havenLayerServices array
  console.log('\nStep 2: Adding to havenLayerServices array...');
  const havenLayerPattern = /this\.havenLayerServices = \[\s*'metadataGraph',\s*\/\/ Complete org structure graph - always queryable\s*'metadataIngestionService'\s*\/\/ Manages haven layer refresh\s*\];/;

  if (havenLayerPattern.test(content) && !content.includes("'technicalDebtAnalysisService'")) {
    content = content.replace(
      /('metadataIngestionService'\s*\/\/ Manages haven layer refresh)/,
      `$1,\n      'technicalDebtAnalysisService'      // Analyzes technical debt using Haven Layer`
    );
    changesM++;
    console.log('  ✅ Added to havenLayerServices array');
  } else if (content.includes("'technicalDebtAnalysisService'")) {
    console.log('  ⏭️  Service already in havenLayerServices array');
  } else {
    console.log('  ⚠️  havenLayerServices pattern not found');
  }

  // Change 3: Add initialization case
  console.log('\nStep 3: Adding initialization case...');
  const casePattern = /(case 'metadataGraph':\s+const { MetadataGraphService } = await import\('\.\.\/services\/MetadataGraphService\.js'\);\s+this\.metadataGraph = new MetadataGraphService\(this, this\.config\.metadataGraph\);\s+await this\.metadataGraph\.initialize\(\);\s+break;)/;

  if (casePattern.test(content) && !content.includes("case 'technicalDebtAnalysisService':")) {
    content = content.replace(
      casePattern,
      `$1\n\n      case 'technicalDebtAnalysisService':\n        const { TechnicalDebtAnalysisService } = await import('../services/TechnicalDebtAnalysisService.js');\n        this.technicalDebtAnalysisService = new TechnicalDebtAnalysisService(this.config.technicalDebt || {});\n        this.technicalDebtAnalysisService.orchestrator = this;\n        await this.technicalDebtAnalysisService.initialize();\n        this.logger.info('✅ TechnicalDebtAnalysisService initialized - Haven Layer technical debt analysis ready');\n        break;`
    );
    changesM++;
    console.log('  ✅ Initialization case added');
  } else if (content.includes("case 'technicalDebtAnalysisService':")) {
    console.log('  ⏭️  Initialization case already exists');
  } else {
    console.log('  ⚠️  Initialization pattern not found');
  }

  // Write back if changes were made
  if (changesM > 0) {
    console.log(`\n📝 Writing ${changesM} changes to ${ORCHESTRATOR_PATH}...`);
    await fs.writeFile(ORCHESTRATOR_PATH, content, 'utf-8');
    console.log('✅ Integration complete!');

    // Create backup of original
    const backupPath = `${ORCHESTRATOR_PATH}.backup-${Date.now()}`;
    await fs.writeFile(backupPath, originalContent, 'utf-8');
    console.log(`📦 Backup saved to: ${backupPath}`);
  } else {
    console.log('\n✨ No changes needed - service already integrated!');
  }

  console.log('\n🎉 TechnicalDebtAnalysisService integration successful!');
  console.log('\nNext steps:');
  console.log('  1. Restart the application: npm run dev');
  console.log('  2. Test the service: orchestrator.technicalDebtAnalysisService.analyzeOrganizationDebt(orgId)');
  console.log('  3. Add API endpoints: see TECHNICAL_DEBT_SERVICE_INTEGRATION.md');
}

// Run integration
integrateService().catch(error => {
  console.error('❌ Integration failed:', error);
  process.exit(1);
});
