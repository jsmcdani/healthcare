// test/deploy-complete-flow-simple.js - Deploy complete Flow using simpler approach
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

const logger = new Logger('DeployCompleteFlow');

// Parse XML to extract metadata
function parseFlowMetadata(xmlContent) {
  // Extract key metadata from XML
  const getXMLValue = (tag) => {
    const regex = new RegExp(`<${tag}>([^<]*)</${tag}>`);
    const match = xmlContent.match(regex);
    return match ? match[1] : null;
  };
  
  return {
    label: getXMLValue('label') || 'Account Auto Update Flow',
    description: getXMLValue('description') || 'Flow created from workflow rule',
    processType: getXMLValue('processType') || 'AutoLaunchedFlow',
    status: getXMLValue('status') || 'Draft',
    apiVersion: parseFloat(getXMLValue('apiVersion') || '59.0')
  };
}

async function deployCompleteFlow() {
  logger.info('Starting complete Flow deployment (simple approach)');
  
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
    
    // Read the complete Flow XML
    const flowXMLPath = path.join(__dirname, 'complete-flow.xml');
    const flowXML = fs.readFileSync(flowXMLPath, 'utf-8');
    logger.info('Complete Flow XML loaded');
    
    // Parse metadata from XML
    const metadata = parseFlowMetadata(flowXML);
    logger.info('Parsed metadata:', metadata);
    
    // Generate unique flow name with timestamp
    const timestamp = new Date().toISOString().replace(/[:.]/g, '_').substring(0, 19);
    const flowName = `Account_Auto_Update_Flow_${timestamp}`;
    
    logger.info(`Creating Flow: ${flowName}`);
    
    // Create simplified Flow metadata structure
    const flowMetadata = {
      fullName: flowName,
      label: metadata.label,
      description: metadata.description,
      processType: metadata.processType,
      status: metadata.status,
      apiVersion: metadata.apiVersion,
      
      // Add minimal required structure for a Record-Triggered Flow
      start: {
        locationX: 56,
        locationY: 0,
        object: 'Account',
        recordTriggerType: 'CreateAndUpdate',
        triggerType: 'RecordAfterSave',
        filterLogic: 'or',
        filters: [
          {
            field: 'Type',
            operator: 'IsChanged',
            value: { 
              booleanValue: true 
            }
          }
        ]
      },
      
      // Add a simple decision element
      decisions: [{
        name: 'Check_Account_Type',
        label: 'Check Account Type',
        locationX: 182,
        locationY: 335,
        defaultConnectorLabel: 'Default Outcome',
        rules: [{
          name: 'Is_Customer_Account',
          conditionLogic: 'and',
          conditions: [{
            leftValueReference: '$Record.Type',
            operator: 'EqualTo',
            rightValue: {
              stringValue: 'Customer'
            }
          }],
          label: 'Is Customer Account'
        }]
      }],
      
      // Add a simple record update
      recordUpdates: [{
        name: 'Update_Customer_Account',
        label: 'Update Customer Account',
        locationX: 50,
        locationY: 455,
        inputReference: '$Record',
        inputAssignments: [{
          field: 'Description',
          value: {
            stringValue: 'Updated by Flow'
          }
        }]
      }]
    };
    
    // Deploy using Metadata API
    logger.info('Deploying Flow via Metadata API...');
    
    try {
      const result = await conn.metadata.create('Flow', flowMetadata);
      
      if (result.success) {
        logger.info('✅ Flow created successfully!');
        logger.info(`Flow Name: ${result.fullName}`);
        
        // Query the created Flow
        await new Promise(resolve => setTimeout(resolve, 2000)); // Wait for indexing
        
        const flows = await conn.tooling.query(
          `SELECT Id, MasterLabel, ProcessType, Status, LastModifiedDate 
           FROM Flow 
           WHERE DeveloperName = '${flowName}' 
           OR MasterLabel = '${metadata.label}'
           ORDER BY LastModifiedDate DESC 
           LIMIT 1`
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
          
          // Try to activate the Flow
          logger.info('\nAttempting to activate the Flow...');
          try {
            const activateResult = await conn.metadata.update('Flow', {
              fullName: result.fullName,
              status: 'Active'
            });
            
            if (activateResult.success) {
              logger.info('✅ Flow activated successfully!');
            } else {
              logger.warn('Flow created but not activated:', activateResult.errors);
            }
          } catch (activateError) {
            logger.warn('Could not activate Flow:', activateError.message);
          }
        }
        
      } else {
        logger.error('Flow creation failed:', result.errors);
        
        // Try alternative approach with Tooling API
        logger.info('Trying Tooling API approach...');
        
        const toolingResult = await conn.tooling.sobject('Flow').create({
          Metadata: flowMetadata,
          FullName: flowName
        });
        
        if (toolingResult.success) {
          logger.info('✅ Flow created via Tooling API!');
          logger.info(`Flow ID: ${toolingResult.id}`);
        } else {
          logger.error('Tooling API also failed:', toolingResult.errors);
        }
      }
      
    } catch (error) {
      logger.error('Metadata API error:', error.message);
      
      // Log full error for debugging
      if (error.errorCode) {
        logger.error(`Error Code: ${error.errorCode}`);
      }
      if (error.fields) {
        logger.error(`Fields: ${error.fields}`);
      }
    }
    
  } catch (error) {
    logger.error('Deployment failed:', error);
    console.error(error.stack);
  }
}

// Run deployment
deployCompleteFlow().catch(error => {
  logger.error('Unhandled error:', error);
  process.exit(1);
});