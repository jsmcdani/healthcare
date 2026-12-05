// test/deploy-valid-flow.js - Deploy a fully valid Flow that can be activated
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

const logger = new Logger('DeployValidFlow');

async function deployValidFlow() {
  logger.info('Starting valid Flow deployment');
  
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
    
    // Generate unique flow name
    const timestamp = new Date().toISOString().replace(/[:.]/g, '_').substring(11, 19);
    const flowName = `Test_Valid_Workflow_Flow_${timestamp}`;
    
    logger.info(`Creating Flow: ${flowName}`);
    
    // Create a simpler but VALID Flow structure
    // This mimics a typical workflow rule conversion
    const flowMetadata = {
      fullName: flowName,
      label: 'Valid Workflow Conversion Test',
      description: 'Test Flow that replicates workflow rule functionality',
      processType: 'AutoLaunchedFlow',
      status: 'Draft', // Start as Draft, we'll activate later
      apiVersion: 59.0,
      
      // Variables for the Flow
      variables: [{
        name: 'varRecordId',
        dataType: 'String',
        isCollection: false,
        isInput: true,
        isOutput: false
      }],
      
      // Start trigger configuration
      start: {
        locationX: 50,
        locationY: 0,
        connector: {
          targetReference: 'myDecision'
        },
        doesRequireRecordChangedToMeetCriteria: true,
        filterLogic: 'and',
        filters: [{
          field: 'Type',
          operator: 'EqualTo',
          value: {
            stringValue: 'Customer'
          }
        }],
        object: 'Account',
        recordTriggerType: 'CreateAndUpdate',
        triggerType: 'RecordAfterSave'
      },
      
      // Decision element (criteria)
      decisions: [{
        name: 'myDecision',
        label: 'Check Annual Revenue',
        locationX: 182,
        locationY: 311,
        defaultConnector: {
          targetReference: 'myRecordUpdate'
        },
        defaultConnectorLabel: 'High Value',
        rules: [{
          name: 'Low_Value',
          conditionLogic: 'and',
          conditions: [{
            leftValueReference: '$Record.AnnualRevenue',
            operator: 'LessThan',
            rightValue: {
              numberValue: 100000.0
            }
          }],
          label: 'Low Value Account'
        }]
      }],
      
      // Record Update (field update action)
      recordUpdates: [{
        name: 'myRecordUpdate',
        label: 'Update Account Rating',
        locationX: 182,
        locationY: 431,
        inputAssignments: [{
          field: 'Rating',
          value: {
            stringValue: 'Hot'
          }
        }],
        inputReference: '$Record'
      }]
    };
    
    // Deploy using Metadata API
    logger.info('Deploying Flow via Metadata API...');
    
    try {
      const result = await conn.metadata.create('Flow', flowMetadata);
      
      if (result.success) {
        logger.info('✅ Flow created successfully!');
        logger.info(`Flow Name: ${result.fullName}`);
        
        // Wait for indexing
        await new Promise(resolve => setTimeout(resolve, 3000));
        
        // Query the created Flow
        const flows = await conn.tooling.query(
          `SELECT Id, MasterLabel, ProcessType, Status, LastModifiedDate 
           FROM Flow 
           WHERE FullName = '${flowName}'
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
          
          // Try to retrieve the flow to check its validity
          logger.info('\nChecking Flow validity...');
          try {
            const flowDetails = await conn.metadata.read('Flow', result.fullName);
            logger.info('Flow structure retrieved successfully');
            
            // Check if we can activate it
            if (flow.Status === 'Draft' || flow.Status === 'InvalidDraft') {
              logger.info('\nAttempting to activate the Flow...');
              
              const activateResult = await conn.metadata.update('Flow', {
                fullName: result.fullName,
                status: 'Active'
              });
              
              if (activateResult.success) {
                logger.info('✅✅ Flow ACTIVATED successfully!');
                logger.info('The Flow is now LIVE and will process records!');
              } else {
                logger.warn('Could not activate Flow:', activateResult.errors);
                logger.info('Flow remains in Draft status - may need manual configuration');
              }
            }
          } catch (readError) {
            logger.warn('Could not read Flow details:', readError.message);
          }
        }
        
      } else {
        logger.error('Flow creation failed:', result.errors);
      }
      
    } catch (error) {
      logger.error('Deployment error:', error);
      
      if (error.errorCode) {
        logger.error(`Error Code: ${error.errorCode}`);
      }
      if (error.fields) {
        logger.error(`Problem Fields: ${error.fields}`);
      }
      if (error.message) {
        logger.error(`Details: ${error.message}`);
      }
    }
    
  } catch (error) {
    logger.error('Connection/Setup failed:', error);
    console.error(error.stack);
  }
}

// Run deployment
deployValidFlow().catch(error => {
  logger.error('Unhandled error:', error);
  process.exit(1);
});