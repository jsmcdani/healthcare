#!/usr/bin/env node
/**
 * Targeted Email Alert Validation Test
 *
 * This script specifically tests the 9 email alert workflows that were previously
 * failing due to validation logic bug. We fixed the validation to check for both
 * <recordUpdates> AND <actionCalls> elements (email alerts create actionCalls).
 *
 * Purpose: Confirm the validation fix is working correctly for email alert workflows
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function getOrgIdFromRegistry() {
  try {
    const response = await fetch('http://localhost:3001/api/org/context');
    const data = await response.json();
    if (data.success && data.data?.orgId) return data.data.orgId;
  } catch (e) { /* ignore */ }
  return null;
}

// Email alert workflow IDs that were previously failing validation
const EMAIL_ALERT_WORKFLOW_IDS = [
    "01QU70000008YGTMA2", // Lead - Email alert workflows
    "01QU70000008YGUEA2",
    "01QU70000008YGVQA2",
    "01QU70000008YGWSA2",
    "01QU70000008YGXEA2",
    "01QU70000008YGYOA2",
    "01QU70000008YGZGA2",
    "01QU70000008YH0OA2",
    "01QU70000008YH1GA2"
];

async function runEmailAlertValidationTest() {
    console.log('🎯 TARGETED EMAIL ALERT VALIDATION TEST');
    console.log('=========================================');

    // Load org from registry
    const orgId = process.argv[2] || await getOrgIdFromRegistry();
    if (!orgId) {
        console.error('❌ No org ID found. Pass org ID as argument or configure an org in the registry.');
        process.exit(1);
    }
    console.log(`📋 Using org: ${orgId}`);
    console.log(`Testing ${EMAIL_ALERT_WORKFLOW_IDS.length} email alert workflows that were previously failing validation`);
    console.log('');

    try {
        // Load the workflow data
        const workflowDataPath = path.join(__dirname, '..', 'all-lead-workflows.json');
        if (!fs.existsSync(workflowDataPath)) {
            throw new Error(`Workflow data file not found: ${workflowDataPath}`);
        }

        const allWorkflows = JSON.parse(fs.readFileSync(workflowDataPath, 'utf8'));
        console.log(`📁 Loaded ${allWorkflows.length} total workflows`);

        // Filter to only email alert workflows
        const emailAlertWorkflows = allWorkflows.filter(workflow =>
            EMAIL_ALERT_WORKFLOW_IDS.includes(workflow.Id)
        );

        console.log(`🎯 Found ${emailAlertWorkflows.length} email alert workflows to test`);
        console.log('');

        if (emailAlertWorkflows.length === 0) {
            console.log('❌ No email alert workflows found in dataset');
            return;
        }

        // Test each email alert workflow
        let successCount = 0;
        let failureCount = 0;
        const results = [];

        for (let i = 0; i < emailAlertWorkflows.length; i++) {
            const workflow = emailAlertWorkflows[i];
            console.log(`[${i + 1}/${emailAlertWorkflows.length}] Testing: ${workflow.Name} (${workflow.Id})`);

            try {
                // Call the transformation API
                const response = await fetch('http://localhost:3001/api/workflows/transform-to-flow', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        orgId: orgId,
                        workflowData: workflow
                    })
                });

                if (!response.ok) {
                    throw new Error(`API error: ${response.status} ${response.statusText}`);
                }

                const result = await response.json();

                // Check if transformation was successful
                if (result.success && result.flowXml) {
                    console.log(`   ✅ SUCCESS - Generated valid Flow XML`);

                    // Verify the XML contains actionCalls (for email alerts)
                    if (result.flowXml.includes('<actionCalls>')) {
                        console.log(`   📧 CONFIRMED - Contains actionCalls for email alerts`);
                    } else if (result.flowXml.includes('<recordUpdates>')) {
                        console.log(`   📝 CONFIRMED - Contains recordUpdates for field updates`);
                    }

                    successCount++;
                    results.push({
                        workflowId: workflow.Id,
                        workflowName: workflow.Name,
                        status: 'SUCCESS',
                        hasActionCalls: result.flowXml.includes('<actionCalls>'),
                        hasRecordUpdates: result.flowXml.includes('<recordUpdates>')
                    });
                } else {
                    console.log(`   ❌ FAILURE - ${result.error || 'Unknown error'}`);
                    failureCount++;
                    results.push({
                        workflowId: workflow.Id,
                        workflowName: workflow.Name,
                        status: 'FAILURE',
                        error: result.error || 'Unknown error'
                    });
                }

            } catch (error) {
                console.log(`   ❌ ERROR - ${error.message}`);
                failureCount++;
                results.push({
                    workflowId: workflow.Id,
                    workflowName: workflow.Name,
                    status: 'ERROR',
                    error: error.message
                });
            }

            console.log('');
        }

        // Summary
        console.log('📊 EMAIL ALERT VALIDATION TEST RESULTS');
        console.log('======================================');
        console.log(`✅ Successful transformations: ${successCount}`);
        console.log(`❌ Failed transformations: ${failureCount}`);
        console.log(`📈 Success rate: ${((successCount / emailAlertWorkflows.length) * 100).toFixed(2)}%`);
        console.log('');

        // Detailed breakdown
        console.log('📋 DETAILED RESULTS:');
        console.log('-------------------');
        results.forEach(result => {
            console.log(`${result.status === 'SUCCESS' ? '✅' : '❌'} ${result.workflowName}`);
            console.log(`   ID: ${result.workflowId}`);
            if (result.status === 'SUCCESS') {
                console.log(`   Action Calls: ${result.hasActionCalls ? 'Yes' : 'No'}`);
                console.log(`   Record Updates: ${result.hasRecordUpdates ? 'Yes' : 'No'}`);
            } else {
                console.log(`   Error: ${result.error}`);
            }
            console.log('');
        });

        // Validation fix confirmation
        if (successCount === emailAlertWorkflows.length) {
            console.log('🎉 VALIDATION FIX CONFIRMED!');
            console.log('All email alert workflows now pass validation correctly.');
            console.log('The fix to check both <recordUpdates> AND <actionCalls> is working.');
        } else {
            console.log('⚠️  VALIDATION FIX NEEDS INVESTIGATION');
            console.log('Some email alert workflows are still failing.');
            console.log('Review the errors above to identify remaining issues.');
        }

        // Save results
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const resultsFile = path.join(__dirname, '..', 'test-results', `email-alert-validation-${timestamp}.json`);

        // Ensure test-results directory exists
        const resultsDir = path.dirname(resultsFile);
        if (!fs.existsSync(resultsDir)) {
            fs.mkdirSync(resultsDir, { recursive: true });
        }

        fs.writeFileSync(resultsFile, JSON.stringify({
            testType: 'email_alert_validation',
            timestamp: new Date().toISOString(),
            totalWorkflows: emailAlertWorkflows.length,
            successCount,
            failureCount,
            successRate: ((successCount / emailAlertWorkflows.length) * 100).toFixed(2),
            results
        }, null, 2));

        console.log(`💾 Results saved to: ${resultsFile}`);

    } catch (error) {
        console.error('❌ Test execution error:', error.message);
        process.exit(1);
    }
}

// Helper function to make HTTP requests
async function fetch(url, options = {}) {
    const https = await import('https');
    const http = await import('http');
    const urlParsed = new URL(url);

    return new Promise((resolve, reject) => {
        const client = urlParsed.protocol === 'https:' ? https.default : http.default;

        const requestOptions = {
            hostname: urlParsed.hostname,
            port: urlParsed.port,
            path: urlParsed.pathname + urlParsed.search,
            method: options.method || 'GET',
            headers: options.headers || {}
        };

        const req = client.request(requestOptions, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                resolve({
                    ok: res.statusCode >= 200 && res.statusCode < 300,
                    status: res.statusCode,
                    statusText: res.statusMessage,
                    json: async () => JSON.parse(data)
                });
            });
        });

        req.on('error', reject);

        if (options.body) {
            req.write(options.body);
        }

        req.end();
    });
}

// Run the test
if (import.meta.url === `file://${process.argv[1]}`) {
    runEmailAlertValidationTest().catch(console.error);
}

export { runEmailAlertValidationTest, EMAIL_ALERT_WORKFLOW_IDS };