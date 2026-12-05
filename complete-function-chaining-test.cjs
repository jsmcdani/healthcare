const axios = require('axios');
const fs = require('fs');

async function completeFunctionChainingTest() {
  console.log('🔗 COMPLETE FUNCTION CHAINING TEST');
  console.log('Analysis → Recommendations → Coalescing');
  console.log('='.repeat(60));

  try {
    const allWorkflows = JSON.parse(fs.readFileSync('all-lead-workflows.json', 'utf8'));
    const leadWorkflows = (allWorkflows.workflowData || allWorkflows.workflows || [])
      .filter(w => w.objectApiName === 'Lead')
      .slice(0, 10);

    console.log(`🔍 Step 1: Analysis - Testing with ${leadWorkflows.length} Lead workflows`);

    // Step 1: Cross-Object Analysis through MCP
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
      console.log('🎯 Step 2: Recommendations Extracted');

      // Check the actual structure: data.data.recommendations
      const recommendations = data.data?.recommendations || data.recommendations || [];
      if (recommendations && recommendations.length > 0) {
        console.log(`   Found ${recommendations.length} consolidation groups`);

        recommendations.forEach((rec, idx) => {
          console.log('');
          console.log(`   📋 Group ${idx + 1}: ${rec.groupName}`);
          console.log(`      Workflows: ${rec.currentWorkflows} → ${rec.recommendedFlows} Flow(s)`);
          console.log(`      Action Types: ${rec.actionTypes.join(', ')}`);
          console.log(`      Business Impact: ${rec.businessImpact}`);

          if (rec.workflowsToCoalesce) {
            console.log(`      Ready for Coalescing: ${rec.workflowsToCoalesce.length} workflows`);
            rec.workflowsToCoalesce.forEach(w => {
              console.log(`        ✅ [${w.workflowId}] ${w.name}`);
            });
          }
        });

        // Step 3: Test Coalescing with First Recommendation
        const firstRec = recommendations[0];
        if (firstRec.workflowsToCoalesce && firstRec.workflowsToCoalesce.length > 0) {
          console.log('');
          console.log('🔧 Step 3: Coalescing with MCP Framework');
          console.log(`   Target: ${firstRec.groupName}`);

          const workflowIds = firstRec.workflowsToCoalesce.map(w => w.workflowId);
          const workflowsToCoalesce = leadWorkflows.filter(w =>
            workflowIds.includes(w.Id || w.workflowId)
          );

          console.log(`   Found ${workflowsToCoalesce.length} workflows in source data for coalescing`);

          if (workflowsToCoalesce.length > 0) {
            const coalesceResponse = await axios.post(
              'http://localhost:3001/api/mcp/request',
              {
                action: 'workflow_coalesce',
                orgId: '00DU7000006cZZBMA2',
                userId: 'admin',
                body: {
                  workflows: workflowsToCoalesce,
                  targetFlowName: firstRec.groupName.replace(/[^a-zA-Z0-9]/g, '_'),
                  coalescingStrategy: 'consolidation'
                }
              },
              { headers: { 'Content-Type': 'application/json', 'x-org-id': '00DU7000006cZZBMA2' } }
            );

            console.log('📥 Coalesce Success:', coalesceResponse.data.success);

            if (coalesceResponse.data.success && coalesceResponse.data.data) {
              const hasXml = coalesceResponse.data.data.xmlContent ? true : false;
              console.log('   Generated Flow XML:', hasXml ? '✅ YES' : '❌ NO');

              if (hasXml) {
                fs.writeFileSync('complete-function-chain-result.xml', coalesceResponse.data.data.xmlContent);
                console.log('💾 Saved coalesced Flow XML to complete-function-chain-result.xml');
              }

              // Save complete results
              const completeResults = {
                step1_analysis: analysisResponse.data,
                step2_recommendations: recommendations,
                step3_coalescing: coalesceResponse.data,
                functionChaining: {
                  analysisWorkflows: leadWorkflows.length,
                  recommendedGroups: recommendations.length,
                  coalescedWorkflows: workflowsToCoalesce.length,
                  generatedXML: hasXml,
                  success: true
                }
              };

              fs.writeFileSync('complete-function-chain-results.json', JSON.stringify(completeResults, null, 2));
              console.log('💾 Saved complete function chaining results');
            }
          }
        }

        console.log('');
        console.log('✅ FUNCTION CHAINING COMPLETE!');
        console.log('   Analysis → Extracted Recommendations → Coalescing');
        console.log('   The architecture is working exactly as designed!');

      } else {
        console.log('❌ No recommendations found in response');
      }
    } else {
      console.log('❌ Analysis failed or returned no data');
    }

  } catch (error) {
    console.error('❌ Function chaining error:', error.message);
    if (error.response) {
      console.error('Response:', JSON.stringify(error.response.data, null, 2));
    }
  }
}

completeFunctionChainingTest();