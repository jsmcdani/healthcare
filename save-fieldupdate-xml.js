import axios from 'axios';
import fs from 'fs';

const response = await axios.post('http://localhost:3001/api/workflows/convert-single', {
  orgId: '00DU7000006cZZBMA2',
  workflowRuleId: '01Q4X000000JuOvUAK'
}, { timeout: 120000 });

const flowXml = response.data.data.flowXml;
fs.writeFileSync('fieldupdate-flow.xml', flowXml);
console.log('Saved to fieldupdate-flow.xml');
console.log('\nXML:\n');
console.log(flowXml);
