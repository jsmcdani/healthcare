#!/usr/bin/env node
/**
 * Extract Workflow JSON from Cache via API
 * Uses the client app API to access cached workflow data for training and testing
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import axios from 'axios';
import dotenv from 'dotenv';

// Set up __dirname for ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config();

const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';

// Admin credentials
const ADMIN_CREDENTIALS = {
  username: 'admin@servient.com',
  password: 'admin123'
};

class WorkflowCacheExtractor {
  constructor() {
    this.authToken = null;
    this.extractedData = [];
    this.outputDir = path.join(__dirname, '..', 'extracted-workflow-data');
  }

  async initialize() {
    console.log('🚀 Initializing Workflow Cache Extractor...');

    // Create output directory
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
      console.log(`✅ Created output directory: ${this.outputDir}`);
    }

    // Authenticate
    await this.authenticate();
  }

  async authenticate() {
    console.log('🔐 Authenticating with admin credentials...');

    try {
      const response = await axios.post(`${API_BASE_URL}/api/auth/login`, ADMIN_CREDENTIALS);

      if (response.data.success && response.data.token) {
        this.authToken = response.data.token;
        console.log('✅ Authentication successful');
      } else {
        throw new Error('Authentication failed: No token received');
      }
    } catch (error) {
      console.error('❌ Authentication failed:', error.response?.data || error.message);
      throw error;
    }
  }

  async extractWorkflowCache() {
    console.log('📦 Extracting workflow cache data...');

    const headers = {
      'Authorization': `Bearer ${this.authToken}`,
      'Content-Type': 'application/json'
    };

    try {
      // Get cached workflow data
      console.log('   🔍 Fetching cached workflow data...');
      const cachedResponse = await axios.get(`${API_BASE_URL}/api/workflows/cached-data`, { headers });

      if (cachedResponse.data.success) {
        const workflowData = cachedResponse.data.data;
        console.log(`   ✅ Found cached workflow data`);
        console.log(`   📋 Total rules: ${workflowData.totalRules || 0}`);
        console.log(`   📋 Active rules: ${workflowData.activeRules || 0}`);
        console.log(`   📋 Objects: ${workflowData.objectsCount || 0}`);

        // Extract workflow rules
        if (workflowData.rules && Array.isArray(workflowData.rules)) {
          console.log(`   📋 Processing ${workflowData.rules.length} workflow rules...`);

          for (const rule of workflowData.rules) {
            this.extractedData.push({
              source: 'cached_workflow_data',
              workflowId: rule.id,
              name: rule.name,
              objectApiName: rule.objectApiName || rule.TableEnumOrId,
              active: rule.active,
              metadata: rule,
              extractedAt: new Date().toISOString()
            });
          }
        }

        // Extract summary data
        if (workflowData.summary) {
          this.extractedData.push({
            source: 'workflow_summary',
            summaryData: workflowData.summary,
            extractedAt: new Date().toISOString()
          });
        }
      } else {
        console.log('   ⚠️ No cached workflow data available');
        console.log('   💡 You may need to run workflow discovery first via the dashboard');
      }

      // Try to get individual workflow metadata if available
      console.log('   🔍 Checking for individual workflow metadata...');
      try {
        // Get the list of available workflows from discovery
        const discoveryResponse = await axios.get(`${API_BASE_URL}/api/workflows/discovery?objectType=Lead&maxResults=5`, { headers });

        if (discoveryResponse.data.success && discoveryResponse.data.workflows) {
          console.log(`   ✅ Found ${discoveryResponse.data.workflows.length} workflows from discovery`);

          for (const workflow of discoveryResponse.data.workflows) {
            this.extractedData.push({
              source: 'workflow_discovery',
              workflowId: workflow.id,
              name: workflow.name,
              objectApiName: workflow.objectApiName,
              active: workflow.active,
              metadata: workflow,
              extractedAt: new Date().toISOString()
            });
          }
        }
      } catch (error) {
        console.log('   ⚠️ Workflow discovery not available or no Salesforce connection');
      }

      console.log(`📊 Total extracted entries: ${this.extractedData.length}`);

    } catch (error) {
      console.error('❌ Cache extraction failed:', error.response?.data || error.message);
      throw error;
    }
  }

  async saveExtractedData() {
    console.log('💾 Saving extracted data...');

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

    // Save raw extracted data
    const rawDataFile = path.join(this.outputDir, `extracted-workflow-data-${timestamp}.json`);
    fs.writeFileSync(rawDataFile, JSON.stringify(this.extractedData, null, 2));
    console.log(`✅ Raw data saved: ${rawDataFile}`);

    // Organize by source type
    const organizedData = {
      discovery: this.extractedData.filter(item => item.source === 'discovery_cache'),
      metadata: this.extractedData.filter(item => item.source === 'metadata_cache'),
      analytics: this.extractedData.filter(item => item.source === 'analytics_cache')
    };

    // Save organized data
    const organizedFile = path.join(this.outputDir, `organized-workflow-data-${timestamp}.json`);
    fs.writeFileSync(organizedFile, JSON.stringify(organizedData, null, 2));
    console.log(`✅ Organized data saved: ${organizedFile}`);

    // Extract just the metadata for training (JSON only)
    const trainingData = [];

    // From discovery cache
    organizedData.discovery.forEach(item => {
      if (item.metadata) {
        trainingData.push({
          source: 'discovery',
          workflowId: item.workflowId,
          name: item.name,
          objectApiName: item.objectApiName,
          active: item.active,
          json: item.metadata
        });
      }
    });

    // From metadata cache (more detailed)
    organizedData.metadata.forEach(item => {
      if (item.metadata || item.fullMetadata) {
        trainingData.push({
          source: 'metadata',
          workflowId: item.workflowId,
          name: item.name,
          objectApiName: item.objectApiName,
          active: item.active,
          json: item.metadata,
          fullJson: item.fullMetadata
        });
      }
    });

    const trainingFile = path.join(this.outputDir, `workflow-training-data-${timestamp}.json`);
    fs.writeFileSync(trainingFile, JSON.stringify(trainingData, null, 2));
    console.log(`✅ Training data saved: ${trainingFile}`);

    // Create summary
    const summary = {
      extraction: {
        timestamp: new Date().toISOString(),
        totalEntries: this.extractedData.length,
        bySource: {
          discovery: organizedData.discovery.length,
          metadata: organizedData.metadata.length,
          analytics: organizedData.analytics.length
        }
      },
      training: {
        totalWorkflows: trainingData.length,
        activeWorkflows: trainingData.filter(w => w.active).length,
        objectTypes: [...new Set(trainingData.map(w => w.objectApiName))],
        files: {
          raw: rawDataFile,
          organized: organizedFile,
          training: trainingFile
        }
      }
    };

    const summaryFile = path.join(this.outputDir, `extraction-summary-${timestamp}.json`);
    fs.writeFileSync(summaryFile, JSON.stringify(summary, null, 2));
    console.log(`✅ Summary saved: ${summaryFile}`);

    return summary;
  }

  async run() {
    try {
      await this.initialize();
      await this.extractWorkflowCache();
      const summary = await this.saveExtractedData();

      console.log('');
      console.log('🎉 Workflow Cache Extraction Completed!');
      console.log('═'.repeat(50));
      console.log(`📊 Extracted ${summary.extraction.totalEntries} total entries`);
      console.log(`📋 Found ${summary.training.totalWorkflows} workflows for training`);
      console.log(`✅ Active workflows: ${summary.training.activeWorkflows}`);
      console.log(`📂 Object types: ${summary.training.objectTypes.join(', ')}`);
      console.log('');
      console.log('📁 Output files:');
      console.log(`   Raw data: ${path.basename(summary.training.files.raw)}`);
      console.log(`   Organized: ${path.basename(summary.training.files.organized)}`);
      console.log(`   Training: ${path.basename(summary.training.files.training)}`);
      console.log('');
      console.log(`📂 All files saved in: ${this.outputDir}`);

      return summary;

    } catch (error) {
      console.error('💥 Extraction failed:', error.message);
      process.exit(1);
    }
  }
}

// Run the extractor
const extractor = new WorkflowCacheExtractor();
extractor.run();