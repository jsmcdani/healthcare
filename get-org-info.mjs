import jsforce from 'jsforce';
import crypto from 'crypto';

async function getOrgInfo() {
  const encryptedCreds = process.env.SALESFORCE_OAUTH_CREDENTIALS;
  const apiSecret = process.env.API_SECRET || 'your-secret-key';

  const decipher = crypto.createDecipheriv(
    'aes-256-cbc',
    Buffer.from(apiSecret.padEnd(32, '0').slice(0, 32)),
    Buffer.alloc(16, 0)
  );

  let decrypted = decipher.update(encryptedCreds, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  const creds = JSON.parse(decrypted);

  const conn = new jsforce.Connection({
    instanceUrl: creds.instanceUrl,
    accessToken: creds.accessToken
  });

  const orgInfo = await conn.query('SELECT Id, Name, OrganizationType, IsSandbox, InstanceName FROM Organization LIMIT 1');

  console.log('\n=== Salesforce Organization Info ===');
  console.log('Org ID:', orgInfo.records[0].Id);
  console.log('Org Name:', orgInfo.records[0].Name);
  console.log('Org Type:', orgInfo.records[0].OrganizationType);
  console.log('Is Sandbox:', orgInfo.records[0].IsSandbox);
  console.log('Instance:', orgInfo.records[0].InstanceName);
  console.log('\nFull:',  JSON.stringify(orgInfo.records[0], null, 2));
}

getOrgInfo().catch(console.error);
