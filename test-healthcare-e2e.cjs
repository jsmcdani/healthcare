#!/usr/bin/env node
/**
 * Test Healthcare E2E Implementation
 * Tests the healthcare recipes via the running server API
 *
 * USAGE: Start the server first, then run this test
 *   node src/server.js
 *   node test-healthcare-e2e.cjs
 */

const API_BASE = 'http://localhost:4001';

async function testHealthcareE2E() {
  console.log('\n=== Healthcare E2E Recipe Test ===\n');
  console.log('Testing via API at:', API_BASE);
  console.log();

  // Test 1: /patient command
  console.log('📋 Test 1: Patient Summary Recipe');
  console.log('   Query: /patient P001\n');

  try {
    const startTime = Date.now();

    const patientResponse = await fetch(`${API_BASE}/api/healthcare/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Org-Id': 'healthcare-demo'
      },
      body: JSON.stringify({
        query: '/patient P001',
        context: {}
      })
    });

    const duration = Date.now() - startTime;
    const result = await patientResponse.json();

    console.log(`   ✅ Response received in ${duration}ms\n`);

    if (result.success) {
      console.log('   📊 Patient Summary Results:');
      console.log(`      Type: ${result.type}`);
      console.log(`      Has Output: ${!!result.output}`);
      console.log(`      Has Reasoning: ${!!result.reasoning}`);
      console.log(`      Has Correctness: ${!!result.correctness}`);

      if (result.reasoning) {
        console.log(`      Intent: ${result.reasoning.intent}`);
        console.log(`      Mode: ${result.reasoning.mode}`);
        console.log(`      Steps: ${result.reasoning.steps?.length || 0}`);
      }

      if (result.correctness) {
        console.log(`      Correctness Status: ${result.correctness.overallStatus}`);
        console.log(`      Review Required: ${result.correctness.reviewRequired}`);
      }

      if (result.output?.patientId) {
        console.log(`      Patient ID: ${result.output.patientId}`);
      }

      console.log('\n   ✅ Patient Summary Test PASSED\n');
    } else {
      console.log('   ❌ Patient request failed:', result.error || result.summary);
    }

  } catch (error) {
    console.error('   ❌ Patient test failed:', error.message);
    console.log('   Make sure the server is running: node src/server.js\n');
  }

  // Test 2: /treatment command
  console.log('💊 Test 2: Treatment Recommendation Recipe');
  console.log('   Query: /treatment diabetes type 2\n');

  try {
    const startTime = Date.now();

    const treatmentResponse = await fetch(`${API_BASE}/api/healthcare/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Org-Id': 'healthcare-demo'
      },
      body: JSON.stringify({
        query: '/treatment diabetes type 2',
        context: {}
      })
    });

    const duration = Date.now() - startTime;
    const result = await treatmentResponse.json();

    console.log(`   ✅ Response received in ${duration}ms\n`);

    if (result.success) {
      console.log('   📊 Treatment Recommendation Results:');
      console.log(`      Type: ${result.type}`);
      console.log(`      Has Output: ${!!result.output}`);
      console.log(`      Has Reasoning: ${!!result.reasoning}`);
      console.log(`      Has Correctness: ${!!result.correctness}`);

      if (result.reasoning) {
        console.log(`      Intent: ${result.reasoning.intent}`);
        console.log(`      Mode: ${result.reasoning.mode}`);
        console.log(`      Steps: ${result.reasoning.steps?.length || 0}`);
      }

      if (result.correctness) {
        console.log(`      Correctness Status: ${result.correctness.overallStatus}`);
        console.log(`      Review Required: ${result.correctness.reviewRequired}`);
      }

      if (result.output?.condition) {
        console.log(`      Condition: ${result.output.condition}`);
        console.log(`      Risk Level: ${result.output.riskLevel || 'N/A'}`);
      }

      console.log('\n   ✅ Treatment Recommendation Test PASSED\n');
    } else {
      console.log('   ❌ Treatment request failed:', result.error || result.summary);
    }

  } catch (error) {
    console.error('   ❌ Treatment test failed:', error.message);
    console.log('   Make sure the server is running: node src/server.js\n');
  }

  // Test 3: /care-gaps command
  console.log('🔍 Test 3: Care Gap Analysis Recipe');
  console.log('   Query: /care-gaps P001\n');

  try {
    const startTime = Date.now();

    const careGapsResponse = await fetch(`${API_BASE}/api/healthcare/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Org-Id': 'healthcare-demo'
      },
      body: JSON.stringify({
        query: '/care-gaps P001',
        context: {}
      })
    });

    const duration = Date.now() - startTime;
    const result = await careGapsResponse.json();

    console.log(`   ✅ Response received in ${duration}ms\n`);

    if (result.success) {
      console.log('   📊 Care Gap Analysis Results:');
      console.log(`      Type: ${result.type}`);
      console.log(`      Has Output: ${!!result.output}`);

      if (result.output?.careGaps) {
        console.log(`      Care Gaps Found: ${result.output.careGaps.length}`);
      }

      console.log('\n   ✅ Care Gap Analysis Test PASSED\n');
    } else {
      console.log('   ❌ Care gaps request failed:', result.error || result.summary);
    }

  } catch (error) {
    console.error('   ❌ Care gaps test failed:', error.message);
  }

  console.log('=== Healthcare E2E Test Complete ===\n');
}

testHealthcareE2E();
