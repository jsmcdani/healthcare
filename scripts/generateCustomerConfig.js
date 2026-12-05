// scripts/generateCustomerConfig.js
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

const {
  SALESFORCE_LOGIN_URL,
  SALESFORCE_USERNAME,
  SALESFORCE_PASSWORD,
  SALESFORCE_CLIENT_ID,
  SALESFORCE_CLIENT_SECRET,
  SALESFORCE_ORG_ID
} = process.env;

if (!SALESFORCE_ORG_ID) {
  console.error('⚠️  ERROR: Please add SALESFORCE_ORG_ID to your .env');
  process.exit(1);
}

const config = {
  // Use a meaningful key per customer; here “defaultCustomer” for single-tenant
  defaultCustomer: {
    clientId: SALESFORCE_CLIENT_ID,
    clientSecret: SALESFORCE_CLIENT_SECRET,
    loginUrl: SALESFORCE_LOGIN_URL,
    apiVersion: '59.0',
    
    // Fallback username/password if JWT Bearer isn’t set up yet
    username: SALESFORCE_USERNAME,
    password: SALESFORCE_PASSWORD,

    // List all orgs for this customer
    orgs: [
      {
        orgId: SALESFORCE_ORG_ID,
        instanceUrl: SALESFORCE_LOGIN_URL
      }
    ]
  }
};

// Ensure the config directory exists
const outDir = path.resolve('config');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir);

const outPath = path.join(outDir, 'customers.json');
fs.writeFileSync(outPath, JSON.stringify(config, null, 2));

console.log(`✅  Generated ${outPath}`);
