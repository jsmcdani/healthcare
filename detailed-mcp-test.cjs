const axios = require('axios');
const fs = require('fs');

async function detailedTest() {
  console.log('DETAILED MCP HANDLERS TEST - REAL ANALYSIS');
  console.log('='.repeat(50));

  try {
    const allWorkflows = JSON.parse(fs.readFileSync('all-lead-workflows.json', 'utf8'));
    const leadWorkflows = (allWorkflows.workflowData || allWorkflows.workflows || [])
      .filter(w => w.objectApiName === 'Lead')
      .slice(0, 10); // Test with 10 workflows

    console.log(`Testing with ${leadWorkflows.length} Lead workflows`);
    console.log('');

    // Test workflow_analysis_cross_object
    console.log('📤 Calling workflow_analysis_cross_object through MCP...');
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

    console.log('📥 Analysis Success:', analysisResponse.data.success);

    if (analysisResponse.data.success && analysisResponse.data.data) {
      const data = analysisResponse.data.data;
      console.log('');
      console.log('📊 ANALYSIS RESULT:');
      console.log('  Has recommendations:', data.recommendations ? 'YES' : 'NO');

      if (data.recommendations) {
        console.log('  Number of recommendations:', data.recommendations.length);

        data.recommendations.forEach((rec, idx) => {
          console.log('');
          console.log(`  📋 Recommendation ${idx + 1}:`);
          console.log('    Target Flow:', rec.targetFlowName);
          console.log('    Flow Type:', rec.flowType);
          console.log('    Benefit:', rec.consolidationBenefit);
          if (rec.workflowsToCoalesce) {
            console.log('    Workflows to coalesce:', rec.workflowsToCoalesce.length);
            rec.workflowsToCoalesce.forEach(w => {
              console.log(`      - [${w.workflowId}] ${w.name}`);
            });
          }
        });

        // Save results
        fs.writeFileSync('lead-mcp-analysis-result.json', JSON.stringify(analysisResponse.data, null, 2));
        console.log('');
        console.log('💾 Saved analysis to lead-mcp-analysis-result.json');

        // Test coalescing with first recommendation
        if (data.recommendations.length > 0 && data.recommendations[0].workflowsToCoalesce) {
          const firstRec = data.recommendations[0];
          const workflowIds = firstRec.workflowsToCoalesce.map(w => w.workflowId);
          const workflowsToCoalesce = leadWorkflows.filter(w =>
            workflowIds.includes(w.Id || w.workflowId)
          );

          console.log('');
          console.log('🔧 Testing coalescing with first recommendation...');
          console.log(`   Target: ${firstRec.targetFlowName}`);
          console.log(`   Workflows: ${workflowsToCoalesce.length}`);

          const coalesceResponse = await axios.post(
            'http://localhost:3001/api/mcp/request',
            {
              action: 'workflow_coalesce',
              orgId: '00DU7000006cZZBMA2',
              userId: 'admin',
              body: {
                workflows: workflowsToCoalesce,
                targetFlowName: firstRec.targetFlowName,
                coalescingStrategy: firstRec.flowType || 'consolidation'
              }
            },
            { headers: { 'Content-Type': 'application/json', 'x-org-id': '00DU7000006cZZBMA2' } }
          );

          console.log('📥 Coalesce Success:', coalesceResponse.data.success);

          if (coalesceResponse.data.success && coalesceResponse.data.data) {
            const hasXml = coalesceResponse.data.data.xmlContent ? true : false;
            console.log('   Generated XML:', hasXml ? 'YES' : 'NO');

            if (hasXml) {
              fs.writeFileSync('lead-mcp-coalesced-flow.xml', coalesceResponse.data.data.xmlContent);
              console.log('💾 Saved XML to lead-mcp-coalesced-flow.xml');
            }

            // Save coalesce result
            fs.writeFileSync('lead-mcp-coalesce-result.json', JSON.stringify(coalesceResponse.data, null, 2));
            console.log('💾 Saved coalesce result to lead-mcp-coalesce-result.json');
          }
        }
      }
    } else {
      console.log('❌ Analysis failed or no data returned');
      if (analysisResponse.data.error) {
        console.log('Error:', analysisResponse.data.error);
      }
    }

    console.log('');
    console.log('✅ COMPLETE: Real MCP analysis and coalescing test finished');

  } catch (error) {
    console.error('❌ Error:', error.message);
    if (error.response) {
      console.error('Response:', JSON.stringify(error.response.data, null, 2));
    }
  }
}

detailedTest();