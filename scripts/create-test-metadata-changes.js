// Create test metadata changes for dashboard validation
import { Database } from 'arangojs';

const ARANGODB_URL = process.env.ARANGODB_URL || 'http://localhost:8529';
const ARANGODB_DB = process.env.ARANGODB_DB || 'servient';

async function getOrgId() {
  const argOrg = process.argv[2];
  if (argOrg) return argOrg;
  try {
    const response = await fetch('http://localhost:3001/api/org/context');
    const data = await response.json();
    if (data.success && data.data?.orgId) {
      return data.data.orgId;
    }
  } catch (error) {
    console.error('Failed to fetch org from registry:', error.message);
  }
  throw new Error('No org ID provided. Pass org ID as argument or configure an org in the registry.');
}

async function createTestChanges() {
  console.log('🧪 Creating test metadata changes...');

  const db = new Database({
    url: ARANGODB_URL,
    databaseName: ARANGODB_DB,
    auth: {
      username: 'root',
      password: process.env.ARANGODB_PASSWORD || ''
    }
  });

  const orgId = await getOrgId();
  console.log(`📋 Using org: ${orgId}`);
  const now = new Date();

  // Sample metadata changes
  const testChanges = [
    {
      orgId,
      changeType: 'Removed',
      metadataType: 'CustomField',
      objectName: 'Account.LegacyField__c',
      beforeHash: 'abc123',
      afterHash: null,
      fromSnapshot: new Date(now - 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      toSnapshot: now.toISOString().split('T')[0],
      detectedAt: now.toISOString(),
      riskScore: 9,
      riskLevel: 'critical',
      directImpacts: 5,
      transitiveImpacts: 12,
      totalImpacts: 17,
      affectedComponents: [
        { name: 'OpportunityPageLayout', type: 'PageLayout' },
        { name: 'Account_Validation_Rule_1', type: 'ValidationRule' },
        { name: 'AccountUpdateTrigger', type: 'ApexTrigger' },
        { name: 'AccountFormula__c', type: 'CustomField' },
        { name: 'Account_Flow_Update', type: 'Flow' }
      ]
    },
    {
      orgId,
      changeType: 'Modified',
      metadataType: 'ApexClass',
      objectName: 'AccountHelper',
      beforeHash: 'def456',
      afterHash: 'ghi789',
      fromSnapshot: new Date(now - 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      toSnapshot: now.toISOString().split('T')[0],
      detectedAt: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
      riskScore: 7,
      riskLevel: 'high',
      directImpacts: 3,
      transitiveImpacts: 8,
      totalImpacts: 11,
      affectedComponents: [
        { name: 'OpportunityTriggerHandler', type: 'ApexClass' },
        { name: 'AccountBatchJob', type: 'ApexClass' },
        { name: 'Account_Process_Builder', type: 'Flow' }
      ]
    },
    {
      orgId,
      changeType: 'Added',
      metadataType: 'Flow',
      objectName: 'Account_Auto_Update',
      beforeHash: null,
      afterHash: 'jkl012',
      fromSnapshot: new Date(now - 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      toSnapshot: now.toISOString().split('T')[0],
      detectedAt: new Date(now - 5 * 60 * 60 * 1000).toISOString(),
      riskScore: 3,
      riskLevel: 'low',
      directImpacts: 0,
      transitiveImpacts: 0,
      totalImpacts: 0,
      affectedComponents: []
    },
    {
      orgId,
      changeType: 'Modified',
      metadataType: 'ValidationRule',
      objectName: 'Contact.Email_Required',
      beforeHash: 'mno345',
      afterHash: 'pqr678',
      fromSnapshot: new Date(now - 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      toSnapshot: now.toISOString().split('T')[0],
      detectedAt: new Date(now - 8 * 60 * 60 * 1000).toISOString(),
      riskScore: 6,
      riskLevel: 'high',
      directImpacts: 2,
      transitiveImpacts: 5,
      totalImpacts: 7,
      affectedComponents: [
        { name: 'ContactPageLayout', type: 'PageLayout' },
        { name: 'Contact_Entry_Flow', type: 'Flow' }
      ]
    },
    {
      orgId,
      changeType: 'Removed',
      metadataType: 'ApexTrigger',
      objectName: 'OpportunityBeforeUpdate',
      beforeHash: 'stu901',
      afterHash: null,
      fromSnapshot: new Date(now - 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      toSnapshot: now.toISOString().split('T')[0],
      detectedAt: new Date(now - 12 * 60 * 60 * 1000).toISOString(),
      riskScore: 8,
      riskLevel: 'critical',
      directImpacts: 0,
      transitiveImpacts: 0,
      totalImpacts: 0,
      affectedComponents: []
    },
    {
      orgId,
      changeType: 'Modified',
      metadataType: 'CustomField',
      objectName: 'Opportunity.Probability',
      beforeHash: 'vwx234',
      afterHash: 'yza567',
      fromSnapshot: new Date(now - 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      toSnapshot: now.toISOString().split('T')[0],
      detectedAt: new Date(now - 16 * 60 * 60 * 1000).toISOString(),
      riskScore: 5,
      riskLevel: 'medium',
      directImpacts: 8,
      transitiveImpacts: 15,
      totalImpacts: 23,
      affectedComponents: [
        { name: 'OpportunityReportDashboard', type: 'Report' },
        { name: 'Opportunity_Forecast_Flow', type: 'Flow' },
        { name: 'OpportunityPageLayout_Sales', type: 'PageLayout' },
        { name: 'OpportunityPageLayout_Support', type: 'PageLayout' }
      ]
    },
    {
      orgId,
      changeType: 'Added',
      metadataType: 'WorkflowRule',
      objectName: 'Case.Escalation_Rule',
      beforeHash: null,
      afterHash: 'bcd890',
      fromSnapshot: new Date(now - 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      toSnapshot: now.toISOString().split('T')[0],
      detectedAt: new Date(now - 18 * 60 * 60 * 1000).toISOString(),
      riskScore: 4,
      riskLevel: 'medium',
      directImpacts: 1,
      transitiveImpacts: 2,
      totalImpacts: 3,
      affectedComponents: [
        { name: 'Case_Assignment_Flow', type: 'Flow' }
      ]
    }
  ];

  try {
    // Ensure collection exists
    const changeCollection = db.collection('MetadataChange');
    try {
      await changeCollection.get();
      console.log('✅ MetadataChange collection exists');
    } catch (error) {
      await db.createCollection('MetadataChange');
      console.log('✅ Created MetadataChange collection');
    }

    // Insert test changes
    const result = await changeCollection.saveAll(testChanges);
    console.log(`✅ Created ${result.length} test metadata changes`);

    // Print summary
    console.log('\n📊 Test Data Summary:');
    console.log(`   Total Changes: ${testChanges.length}`);
    console.log(`   Added: ${testChanges.filter(c => c.changeType === 'Added').length}`);
    console.log(`   Modified: ${testChanges.filter(c => c.changeType === 'Modified').length}`);
    console.log(`   Removed: ${testChanges.filter(c => c.changeType === 'Removed').length}`);
    console.log(`   Critical: ${testChanges.filter(c => c.riskLevel === 'critical').length}`);
    console.log(`   High: ${testChanges.filter(c => c.riskLevel === 'high').length}`);
    console.log(`   Medium: ${testChanges.filter(c => c.riskLevel === 'medium').length}`);
    console.log(`   Low: ${testChanges.filter(c => c.riskLevel === 'low').length}`);
    console.log('\n✅ Test changes created successfully!');
    console.log('🌐 View at: http://localhost:3001/change-impact.html');

  } catch (error) {
    console.error('❌ Error creating test changes:', error);
    process.exit(1);
  }
}

createTestChanges();
