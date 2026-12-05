#!/usr/bin/env node
/**
 * Quick test for /patient command
 */

const API_BASE = 'http://localhost:4001';

async function test() {
  console.log('Testing /patient P001 at', API_BASE);

  try {
    const response = await fetch(`${API_BASE}/api/healthcare/chat`, {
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

    const result = await response.json();

    if (result.success) {
      console.log('\n SUCCESS!');
      console.log('Type:', result.type);
      console.log('Has output:', !!result.output);
      if (result.reasoning) {
        console.log('Intent:', result.reasoning.intent);
        console.log('Mode:', result.reasoning.mode);
      }
    } else {
      console.log('\n FAILED:', result.error || result.summary);
    }

    console.log('\nFull response:', JSON.stringify(result, null, 2).substring(0, 1000));

  } catch (error) {
    console.error('Request failed:', error.message);
  }
}

test();
