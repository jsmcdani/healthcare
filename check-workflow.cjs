const axios = require('axios');

(async () => {
  try {
    const response = await axios.post('http://localhost:3001/api/workflows/discover', {
      orgId: '00DU7000006cZZBMA2'
    });
    
    const rules = response.data.data.workflowRules;
    const wf = rules.find(w => w.id === '01Q60000000CFfSEAW');
    
    if (!wf) {
      console.log('Workflow not found');
      return;
    }
    
    console.log('Workflow:', wf.fullName);
    console.log('Has formula:', wf.formula ? 'YES' : 'NO');
    console.log('Has criteriaItems:', wf.criteriaItems ? 'YES' : 'NO');
    console.log('Formula length:', (wf.formula || '').length);
    console.log('CriteriaItems count:', (wf.criteriaItems || []).length);
    
    if (wf.formula) {
      console.log('\nFormula preview (first 500 chars):');
      console.log(wf.formula.substring(0, 500));
    }
  } catch (error) {
    console.error('Error:', error.message);
  }
})();
