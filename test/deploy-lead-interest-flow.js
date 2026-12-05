// test/deploy-lead-interest-flow.js - Deploy the corrected Lead Interest Flow
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import dotenv from 'dotenv';
import jsforce from 'jsforce';

// Setup paths
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load environment variables
dotenv.config({ path: path.join(__dirname, '..', '.env') });

import { Logger } from '../src/utils/logger.js';

const logger = new Logger('DeployLeadInterestFlow');

async function deployLeadInterestFlow() {
  logger.info('Starting Lead Interest Flow deployment with Decision elements');
  
  try {
    // Connect to Salesforce
    logger.info('Connecting to Salesforce...');
    const conn = new jsforce.Connection({
      loginUrl: process.env.SALESFORCE_LOGIN_URL || 'https://login.salesforce.com',
      version: '59.0'
    });
    
    const username = process.env.SALESFORCE_USERNAME;
    const password = process.env.SALESFORCE_PASSWORD + (process.env.SALESFORCE_SECURITY_TOKEN || '');
    
    await conn.login(username, password);
    logger.info(`Connected as ${username}`);
    
    // Read the corrected Flow XML
    const flowXMLPath = path.join(__dirname, 'lead-interest-flow.xml');
    const flowXML = fs.readFileSync(flowXMLPath, 'utf-8');
    logger.info('Corrected Lead Interest Flow XML loaded');
    
    // Generate unique flow name with timestamp
    const timestamp = new Date().toISOString().replace(/[:.]/g, '_').substring(0, 19);
    const flowName = `Lead_Interest_Flow_${timestamp}`;
    
    logger.info(`Creating Flow: ${flowName}`);
    
    // Create Flow metadata structure for deployment
    const flowMetadata = {
      fullName: flowName,
      label: 'Lead Interest Flow (Decision Based)',
      description: 'Workflow-to-Flow conversion with proper Decision element structure',
      processType: 'AutoLaunchedFlow',
      status: 'Draft', // Start as Draft, activate later
      apiVersion: 59.0,
      // The XML content will be parsed and converted to metadata structure
      // For now, let's use Tooling API with direct XML
    };
    
    // Deploy using Tooling API with raw XML
    logger.info('Deploying Flow via Tooling API...');
    
    try {
      // First, try creating the flow definition
      const result = await conn.tooling.sobject('Flow').create({
        Metadata: flowXML,
        FullName: flowName
      });
      
      if (result.success) {
        logger.info('✅ Flow created successfully!')
        logger.info(`Flow ID: ${result.id}`);
        
        // Query the created Flow
        await new Promise(resolve => setTimeout(resolve, 2000)); // Wait for indexing
        
        const flows = await conn.tooling.query(
          `SELECT Id, MasterLabel, ProcessType, Status, LastModifiedDate 
           FROM Flow 
           WHERE Id = '${result.id}'`
        );
        
        if (flows.records.length > 0) {
          const flow = flows.records[0];
          logger.info('\n📋 Created Flow Details:');
          logger.info(`  Name: ${flow.MasterLabel}`);
          logger.info(`  ID: ${flow.Id}`);
          logger.info(`  Type: ${flow.ProcessType}`);
          logger.info(`  Status: ${flow.Status}`);
          
          const flowUrl = `${conn.instanceUrl}/builder_platform_interaction/flowBuilder.app?flowId=${flow.Id}`;
          logger.info(`\n🔗 View in Flow Builder: ${flowUrl}`);
          
          logger.info('\n🎉 SUCCESS: Lead Interest Flow deployed with Decision elements!');
        }
        
      } else {
        logger.error('Flow creation failed:', result.errors);
      }
      
    } catch (error) {
      logger.error('Tooling API error:', error.message);
      
      // Try alternative approach with Metadata API
      logger.info('Trying alternative deployment approach...');
      
      try {
        const metadataResult = await conn.metadata.create('Flow', flowMetadata);
        
        if (metadataResult.success) {
          logger.info('✅ Flow created via Metadata API!');
          logger.info(`Flow Name: ${metadataResult.fullName}`);
        } else {
          logger.error('Metadata API also failed:', metadataResult.errors);
        }
      } catch (mdError) {
        logger.error('Metadata API error:', mdError.message);
      }
    }
    
  } catch (error) {
    logger.error('Deployment failed:', error);
    console.error(error.stack);
  }
}

// Run deployment
deployLeadInterestFlow().catch(error => {
  logger.error('Unhandled error:', error);
  process.exit(1);
});