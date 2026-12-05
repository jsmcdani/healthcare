// test/deploy-complete-flow.js - Deploy complete Flow to Salesforce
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

async function deployCompleteFlow() {
  logger.info('Starting complete Flow deployment');
  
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
    logger.info(`Instance: ${conn.instanceUrl}`);
    
    // Read the complete Flow XML
    const flowXMLPath = path.join(__dirname, 'complete-flow.xml');
    const flowXML = fs.readFileSync(flowXMLPath, 'utf-8');
    logger.info('Complete Flow XML loaded');
    
    // Check for existing Flow with same name
    const flowName = 'Account_Auto_Update_Flow';
    logger.info(`Checking for existing Flow: ${flowName}`);
    
    const existingFlows = await conn.tooling.query(
      `SELECT Id, MasterLabel, Status FROM Flow WHERE MasterLabel = 'Account Auto Update Flow' AND Status != 'Obsolete'`
    );
    
    if (existingFlows.records.length > 0) {
      logger.warn(`Found existing Flow: ${existingFlows.records[0].Id}`);
      logger.info('Will attempt to create new version or update');
    }
    
    // Deploy using Metadata API
    logger.info('Deploying Flow using Metadata API...');
    
    // Create deploy package
    const zipStream = conn.metadata.stream.createDeployStream({
      apiVersion: '59.0'
    });
    
    // Add package.xml
    zipStream.addFile('package.xml', Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<Package xmlns="http://soap.sforce.com/2006/04/metadata">
    <types>
        <members>${flowName}</members>
        <name>Flow</name>
    </types>
    <version>59.0</version>
</Package>`));
    
    // Add Flow file
    zipStream.addFile(`flows/${flowName}.flow-meta.xml`, Buffer.from(flowXML));
    
    // Finalize the zip
    await zipStream.finalize();
    
    // Deploy
    logger.info('Starting deployment...');
    const deployResult = await conn.metadata.deploy(zipStream, {
      rollbackOnError: true,
      singlePackage: true
    }).complete();
    
    logger.info('Deployment result:', {
      id: deployResult.id,
      status: deployResult.status,
      done: deployResult.done,
      success: deployResult.success,
      numberComponentsDeployed: deployResult.numberComponentsDeployed,
      numberComponentsTotal: deployResult.numberComponentsTotal
    });
    
    if (deployResult.success) {
      logger.info('✅ Flow deployed successfully!');
      
      // Check deployment details
      if (deployResult.details) {
        if (deployResult.details.componentSuccesses) {
          const successes = Array.isArray(deployResult.details.componentSuccesses) 
            ? deployResult.details.componentSuccesses 
            : [deployResult.details.componentSuccesses];
            
          successes.forEach(component => {
            if (component.fullName && component.fullName !== 'package.xml') {
              logger.info(`Deployed: ${component.fullName} (${component.componentType})`);
              logger.info(`  Created: ${component.created}, Changed: ${component.changed}`);
            }
          });
        }
      }
      
      // Query the deployed Flow
      const deployedFlows = await conn.tooling.query(
        `SELECT Id, MasterLabel, ProcessType, Status, LastModifiedDate 
         FROM Flow 
         WHERE MasterLabel = 'Account Auto Update Flow' 
         ORDER BY LastModifiedDate DESC 
         LIMIT 1`
      );
      
      if (deployedFlows.records.length > 0) {
        const flow = deployedFlows.records[0];
        logger.info('\n📋 Deployed Flow Details:');
        logger.info(`  Name: ${flow.MasterLabel}`);
        logger.info(`  ID: ${flow.Id}`);
        logger.info(`  Type: ${flow.ProcessType}`);
        logger.info(`  Status: ${flow.Status}`);
        logger.info(`  Last Modified: ${flow.LastModifiedDate}`);
        
        // Provide link to view in Salesforce
        const flowUrl = `${conn.instanceUrl}/builder_platform_interaction/flowBuilder.app?flowId=${flow.Id}`;
        logger.info(`\n🔗 View in Flow Builder: ${flowUrl}`);
      }
      
    } else {
      logger.error('❌ Deployment failed');
      
      // Show deployment errors
      if (deployResult.details && deployResult.details.componentFailures) {
        const failures = Array.isArray(deployResult.details.componentFailures)
          ? deployResult.details.componentFailures
          : [deployResult.details.componentFailures];
          
        failures.forEach(failure => {
          if (failure.fullName) {
            logger.error(`Failed: ${failure.fullName}`);
            logger.error(`  Problem: ${failure.problem}`);
            logger.error(`  Type: ${failure.problemType}`);
          }
        });
      }
    }
    
  } catch (error) {
    logger.error('Deployment error:', error);
    console.error(error.stack);
  }
}

// Run deployment
deployCompleteFlow().catch(error => {
  logger.error('Unhandled error:', error);
  process.exit(1);
});