const axios = require('axios');
const fs = require('fs');

async function debugAnalysis() {
  console.log('DEBUG: What is analysis actually returning?');
  console.log('='.repeat(50));

  try {
    const allWorkflows = JSON.parse(fs.readFileSync('all-lead-workflows.json', 'utf8'));
    const leadWorkflows = (allWorkflows.workflowData || allWorkflows.workflows || [])
      .filter(w => w.objectApiName === 'Lead')
      .slice(0, 5);

    console.log(`Testing with ${leadWorkflows.length} Lead workflows`);
    console.log('Sample workflow:', leadWorkflows[0].name);
    console.log('');

    const analysisResponse = await axios.post(
      'http://localhost:3001/api/mcp/request',
      {
        action: 'workflow_analysis_cross_object',
        orgId: '00DU7000006cZZBMA2',
        userId: 'admin',
        body: { workflows: leadWorkflows }
      },
      { headers: { 'Content-Type': 'application/json', 'x-org-id': '00DU7000006cZZBMA2' } }
    );

    console.log('Full response structure:');
    console.log('Success:', analysisResponse.data.success);
    console.log('Has data:', !!analysisResponse.data.data);
    console.log('Data keys:', analysisResponse.data.data ? Object.keys(analysisResponse.data.data) : 'no data');

    // Save the full response for inspection
    fs.writeFileSync('debug-analysis-full-response.json', JSON.stringify(analysisResponse.data, null, 2));
    console.log('');
    console.log('💾 Saved full response to debug-analysis-full-response.json');

    if (analysisResponse.data.data) {
      console.log('');
      console.log('DETAILED DATA INSPECTION:');
      const data = analysisResponse.data.data;

      Object.keys(data).forEach(key => {
        console.log(`  ${key}:`, typeof data[key], Array.isArray(data[key]) ? `(array of ${data[key].length})` : '');
        if (key === 'recommendations' && Array.isArray(data[key])) {
          console.log('    Recommendations array:', data[key]);
        }
      });
    }

  } catch (error) {
    console.error('❌ Error:', error.message);
    if (error.response) {
      console.error('Response:', JSON.stringify(error.response.data, null, 2));
    }
  }
}

debugAnalysis();