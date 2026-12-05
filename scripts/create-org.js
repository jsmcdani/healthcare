// scripts/create-org.js
import { Database } from 'arangojs';
import { v4 as uuidv4 } from 'uuid';
import axios from 'axios';
import dotenv from 'dotenv';

dotenv.config();

const config = {
  arangodb: {
    url: process.env.ARANGODB_URL || 'http://localhost:8529',
    username: process.env.ARANGODB_USERNAME || 'root', 
    password: process.env.ARANGODB_PASSWORD || 'servient123',
    database: process.env.ARANGODB_DATABASE || 'servient'
  }
};

async function getSalesforceOrgId(instanceUrl, accessToken) {
  try {
    const response = await axios.get(`${instanceUrl}/services/data/v60.0/sobjects/Organization`, {
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    });
    
    console.log(`✅ Retrieved Salesforce Org ID: ${response.data.records[0].Id}`);
    return response.data.records[0].Id;
  } catch (error) {
    console.error('❌ Error fetching Salesforce Org ID:', error.response?.data || error.message);
    return null;
  }
}

async function createOrganization(orgName, adminEmail, salesforceOrgId = null, instanceUrl = null, accessToken = null) {
  if (!orgName || !adminEmail) {
    console.log('Usage: node scripts/create-org.js "Org Name" "admin@email.com" [salesforce-org-id] [instance-url] [access-token]');
    console.log('');
    console.log('Examples:');
    console.log('  node scripts/create-org.js "Test Company" "admin@test.com" "00DU7000006cZZB"');
    console.log('  node scripts/create-org.js "Test Company" "admin@test.com" "" "https://yourinstance.salesforce.com" "your-access-token"');
    process.exit(1);
  }
  
  console.log(`🏢 Creating organization: ${orgName}`);
  
  try {
    // If instanceUrl and accessToken provided, fetch Org ID dynamically
    if (instanceUrl && accessToken && !salesforceOrgId) {
      console.log('🔍 Fetching Salesforce Org ID dynamically...');
      salesforceOrgId = await getSalesforceOrgId(instanceUrl, accessToken);
      
      if (!salesforceOrgId) {
        console.log('⚠️ Could not retrieve Salesforce Org ID. Creating organization without SF integration.');
      }
    }
    
    const db = new Database({
      url: config.arangodb.url,
      databaseName: config.arangodb.database
    });
    
    await db.useBasicAuth(config.arangodb.username, config.arangodb.password);
    
    const orgId = `org_${uuidv4().replace(/-/g, '').substring(0, 12)}`;
    const userId = `user_${uuidv4().replace(/-/g, '').substring(0, 12)}`;
    
    // Create organization
    const org = {
      _key: orgId,
      orgId,
      name: orgName,
      type: 'customer',
      status: 'active',
      createdAt: new Date().toISOString(),
      salesforceOrgId,
      salesforceInstanceUrl: instanceUrl,
      settings: {
        features: [
          'ai-analysis', 
          'workflows', 
          'workflows:convert',
          'workflows:deploy', 
          'analytics', 
          'salesforce-integration',
          'metadata:admin',
          'org:admin',
          'org:read'
        ],
        limits: {
          maxUsers: 100,
          maxWorkflows: 50, 
          maxAPIRequests: 10000
        },
        salesforce: {
          enabled: Boolean(salesforceOrgId),
          orgId: salesforceOrgId,
          instanceUrl: instanceUrl
        }
      }
    };
    
    await db.collection('organizations').save(org);
    console.log(`✅ Created organization: ${orgId}`);
    
    // Create admin user
    const adminUser = {
      _key: userId,
      orgId,
      userId,
      email: adminEmail,
      role: 'org_admin',
      status: 'active',
      createdAt: new Date().toISOString(),
      permissions: ['all']
    };
    
    await db.collection('users').save(adminUser);
    console.log(`✅ Created admin user: ${userId}`);
    
    console.log('');
    console.log('📋 Organization Details:');
    console.log(`Organization ID: ${orgId}`);
    console.log(`Admin User ID: ${userId}`);
    console.log(`Admin Email: ${adminEmail}`);
    if (salesforceOrgId) {
      console.log(`Salesforce Org ID: ${salesforceOrgId}`);
    }
    if (instanceUrl) {
      console.log(`Salesforce Instance: ${instanceUrl}`);
    }
    console.log('');
    console.log('🔗 Test API with:');
    console.log(`curl -H "X-Org-Id: ${orgId}" http://localhost:3000/health`);
    console.log('');
    console.log('🌐 ArangoDB Web UI: http://localhost:8529');
    console.log('   Username: root, Password: servient123');
    
    return { orgId, userId, salesforceOrgId };
    
  } catch (error) {
    console.error('❌ Failed to create organization:', error.message);
    process.exit(1);
  }
}

// Get command line arguments
const [,, orgName, adminEmail, salesforceOrgId, instanceUrl, accessToken] = process.argv;
createOrganization(orgName, adminEmail, salesforceOrgId, instanceUrl, accessToken);
