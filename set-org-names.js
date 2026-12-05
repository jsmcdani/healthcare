import 'dotenv/config';
import { ServientOrchestrator } from './src/core/ServientOrchestrator.js';

const orchestrator = new ServientOrchestrator();
await orchestrator.initialize();

const orgs = [
  { orgId: '00Dcf000002TDjzEAG', name: 'CSCSW Full Sandbox' },
  { orgId: '00D60000000Js55EAC', name: 'CSCSW Production' }
];

for (const org of orgs) {
  try {
    let orgInfo = await orchestrator.orgRegistry.getOrgInfo(org.orgId);
    if (!orgInfo) {
      await orchestrator.orgRegistry.registerInboundOrg(org.orgId, { name: org.name });
      console.log('Registered:', org.orgId, '->', org.name);
    } else {
      orgInfo.name = org.name;
      const orgType = await orchestrator.orgRegistry.getOrgType(org.orgId);
      const key = 'org_registry:' + orgType + ':' + org.orgId;
      await orchestrator.orgRegistry.redisClient.set(key, JSON.stringify(orgInfo));
      console.log('Updated:', org.orgId, '->', org.name);
    }
  } catch (err) {
    console.error('Error for', org.orgId, ':', err.message);
  }
}

process.exit(0);
