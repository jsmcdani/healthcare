#!/usr/bin/env node
/**
 * Extract Workflow Data Directly from Salesforce and Store in Collections
 * Bypasses the broken cache system and gets data directly
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import axios from 'axios';
import { Database } from 'arangojs';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';

const DB_CONFIG = {
  url: process.env.ARANGODB_URL || 'http://localhost:8529',
  username: process.env.ARANGODB_USERNAME || 'root',
  password: process.env.ARANGODB_PASSWORD || 'servient123',
  database: process.env.ARANGODB_DATABASE || 'servient'
};

const ADMIN_CREDENTIALS = {
  username: 'admin@servient.com',
  password: 'admin123'
};

async function getOrgIdFromRegistry() {
  try {
    const response = await fetch(`${API_BASE_URL}/api/org/context`);
    const data = await response.json();
    if (data.success && data.data?.orgId) return data.data.orgId;
  } catch (e) { /* ignore */ }
  return null;
}

class WorkflowDirectExtractor {
  constructor() {
    this.authToken = null;
    this.orgId = null; // Loaded in initialize
    this.extractedData = [];
    this.outputDir = path.join(__dirname, '..', 'extracted-workflow-data');
    this.db = null;
  }

  async initialize() {
    console.log('🚀 Initializing Workflow Direct Extractor...');

    // Load org from registry
    this.orgId = process.argv[2] || await getOrgIdFromRegistry();
    if (!this.orgId) {
      throw new Error('No org ID provided. Pass org ID as argument or configure an org in the registry.');
    }
    console.log(`📋 Using org: ${this.orgId}`);

    // Create output directory
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }

    // Connect to ArangoDB
    this.db = new Database({
      url: DB_CONFIG.url,
      databaseName: DB_CONFIG.database
    });
    await this.db.useBasicAuth(DB_CONFIG.username, DB_CONFIG.password);

    // Authenticate with API
    await this.authenticate();

    // Create collections for workflow data
    await this.createCollections();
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

  async createCollections() {
    console.log('📦 Creating workflow data collections...');

    const collections = [
      'workflow_training_data',      // Raw workflow JSON for training
      'workflow_metadata_cache',     // Individual workflow metadata
      'workflow_summary_data',       // Aggregated workflow summaries
      'workflow_conversion_history'  // AI assistant conversion attempts
    ];

    for (const collectionName of collections) {
      try {
        await this.db.collection(collectionName).create();
        console.log(`   ✅ Created: ${collectionName}`);
      } catch (error) {
        if (error.message.includes('duplicate')) {
          console.log(`   📋 Exists: ${collectionName}`);
        } else {
          throw error;
        }
      }
    }
  }

  async extractWorkflowDataDirect() {
    console.log('📊 Extracting workflow data directly from Salesforce...');

    const headers = {
      'Authorization': `Bearer ${this.authToken}`,
      'Content-Type': 'application/json'
    };

    try {
      // Use the fast workflow endpoint that works
      console.log('   🔍 Fetching workflow rules via fast endpoint...');
      const response = await axios.get(`${API_BASE_URL}/api/workflows/fast?orgId=${this.orgId}`, { headers });

      if (response.data.success) {
        const workflowData = response.data.data;
        console.log(`   ✅ Found ${workflowData.totalRules || 0} total workflow rules`);
        console.log(`   📋 Active rules: ${workflowData.activeRules || 0}`);
        console.log(`   📋 Objects: ${workflowData.objectsCount || 0}`);

        if (workflowData.rules && Array.isArray(workflowData.rules)) {
          console.log(`   📋 Processing ${workflowData.rules.length} workflow rules for storage...`);

          for (const rule of workflowData.rules) {
            // Store in training data collection
            const trainingRecord = {
              _key: `rule_${rule.id}`,
              workflowId: rule.id,
              name: rule.name,
              objectApiName: rule.objectApiName || rule.TableEnumOrId,
              active: rule.active,
              source: 'direct_extraction',
              metadata: rule,
              extractedAt: new Date().toISOString()
            };

            this.extractedData.push(trainingRecord);
          }

          // Store summary data
          const summaryRecord = {
            _key: `summary_${Date.now()}`,
            orgId: this.orgId,
            totalRules: workflowData.totalRules,
            activeRules: workflowData.activeRules,
            inactiveRules: workflowData.totalRules - workflowData.activeRules,
            objectsCount: workflowData.objectsCount,
            byObject: workflowData.byObject || {},
            extractedAt: new Date().toISOString(),
            source: 'direct_extraction'
          };

          this.extractedData.push(summaryRecord);
        }
      } else {
        console.log('   ⚠️ No workflow data returned from API');
      }

      console.log(`📊 Total extracted entries: ${this.extractedData.length}`);

    } catch (error) {
      console.error('❌ Direct extraction failed:', error.response?.data || error.message);
      throw error;
    }
  }

  async persistToCollections() {
    console.log('💾 Persisting workflow data to ArangoDB collections...');

    const trainingData = this.extractedData.filter(item => item.workflowId);
    const summaryData = this.extractedData.filter(item => item.orgId);

    // Store training data
    if (trainingData.length > 0) {
      console.log(`   📋 Storing ${trainingData.length} workflow rules in training collection...`);
      const trainingCollection = this.db.collection('workflow_training_data');

      for (const record of trainingData) {
        try {
          await trainingCollection.save(record);
        } catch (error) {
          if (error.message.includes('unique constraint')) {
            // Update existing record
            await trainingCollection.update(record._key, record);
          } else {
            throw error;
          }
        }
      }
      console.log('   ✅ Training data stored');
    }

    // Store summary data
    if (summaryData.length > 0) {
      console.log(`   📊 Storing ${summaryData.length} summary records...`);
      const summaryCollection = this.db.collection('workflow_summary_data');

      for (const record of summaryData) {
        try {
          await summaryCollection.save(record);
        } catch (error) {
          if (error.message.includes('unique constraint')) {
            await summaryCollection.update(record._key, record);
          } else {
            throw error;
          }
        }
      }
      console.log('   ✅ Summary data stored');
    }
  }

  async saveExtractedFiles() {
    console.log('📁 Saving extracted data to files...');

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

    // Organize by type
    const organizedData = {
      training: this.extractedData.filter(item => item.workflowId),
      summary: this.extractedData.filter(item => item.orgId)
    };

    // Save organized data
    const organizedFile = path.join(this.outputDir, `direct-workflow-data-${timestamp}.json`);
    fs.writeFileSync(organizedFile, JSON.stringify(organizedData, null, 2));
    console.log(`✅ Organized data saved: ${organizedFile}`);

    // Extract just the JSON metadata for training
    const trainingData = organizedData.training.map(item => ({
      workflowId: item.workflowId,
      name: item.name,
      objectApiName: item.objectApiName,
      active: item.active,
      json: item.metadata
    }));

    const trainingFile = path.join(this.outputDir, `training-data-${timestamp}.json`);
    fs.writeFileSync(trainingFile, JSON.stringify(trainingData, null, 2));
    console.log(`✅ Training data saved: ${trainingFile}`);

    // Create summary
    const summary = {
      extraction: {
        timestamp: new Date().toISOString(),
        method: 'direct_api_extraction',
        totalEntries: this.extractedData.length
      },
      training: {
        totalWorkflows: trainingData.length,
        activeWorkflows: trainingData.filter(w => w.active).length,
        objectTypes: [...new Set(trainingData.map(w => w.objectApiName))],
        files: {
          organized: organizedFile,
          training: trainingFile
        }
      },
      collections: {
        workflow_training_data: trainingData.length,
        workflow_summary_data: organizedData.summary.length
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
      await this.extractWorkflowDataDirect();
      await this.persistToCollections();
      const summary = await this.saveExtractedFiles();

      console.log('');
      console.log('🎉 Workflow Direct Extraction Completed!');
      console.log('═'.repeat(50));
      console.log(`📊 Extracted ${summary.extraction.totalEntries} total entries`);
      console.log(`📋 Found ${summary.training.totalWorkflows} workflows for training`);
      console.log(`✅ Active workflows: ${summary.training.activeWorkflows}`);
      console.log(`📂 Object types: ${summary.training.objectTypes.join(', ')}`);
      console.log('');
      console.log('📦 Stored in ArangoDB collections:');
      console.log(`   workflow_training_data: ${summary.collections.workflow_training_data} records`);
      console.log(`   workflow_summary_data: ${summary.collections.workflow_summary_data} records`);
      console.log('');
      console.log(`📂 Files saved in: ${this.outputDir}`);

      return summary;

    } catch (error) {
      console.error('💥 Direct extraction failed:', error.message);
      process.exit(1);
    }
  }
}

// Run the extractor
const extractor = new WorkflowDirectExtractor();
extractor.run();