#!/usr/bin/env node
/**
 * CLI script to list and manage Salesforce orgs
 * Usage: 
 *   node scripts/list-orgs.js --customer="acme-corp"                    # List all orgs for customer
 *   node scripts/list-orgs.js --org-id="00D123"                        # Get specific org details
 *   node scripts/list-orgs.js --all                                    # List all orgs (admin only)
 *   node scripts/list-orgs.js --customer="acme-corp" --json            # JSON output
 *   node scripts/list-orgs.js --customer="acme-corp" --compliance      # Show compliance status
 */

import { program } from 'commander';
import fetch from 'node-fetch';
import { config } from 'dotenv';

// Load environment variables
config();

const API_BASE = process.env.API_BASE || 'http://localhost:3001/api';

program
  .name('list-orgs')
  .description('List and manage Salesforce orgs')
  .option('-c, --customer <customerId>', 'Customer ID to filter orgs')
  .option('-o, --org-id <orgId>', 'Specific Org ID to retrieve')
  .option('--all', 'List all orgs (requires admin privileges)')
  .option('--compliance', 'Show detailed compliance status')
  .option('--api-base <url>', 'API base URL', API_BASE)
  .option('--token <token>', 'Admin authentication token (or use ADMIN_TOKEN env var)')
  .option('--json', 'Output as JSON')
  .parse();

const options = program.opts();

async function listOrgs() {
  try {
    // Get authentication token
    const token = options.token || process.env.ADMIN_TOKEN;
    if (!token) {
      console.error('❌ Authentication token required. Set ADMIN_TOKEN env var or use --token flag');
      process.exit(1);
    }

    // Validate arguments
    if (!options.customer && !options.orgId && !options.all) {
      console.error('❌ Must specify --customer, --org-id, or --all');
      process.exit(1);
    }

    let endpoint;
    let params = new URLSearchParams();

    // Determine endpoint based on options
    if (options.orgId) {
      endpoint = `/admin/orgs/${options.orgId}`;
    } else {
      endpoint = '/admin/orgs';
      if (options.customer) {
        params.append('customerId', options.customer);
      }
      if (options.compliance) {
        params.append('includeCompliance', 'true');
      }
    }

    const queryString = params.toString();
    const url = `${options.apiBase}${endpoint}${queryString ? `?${queryString}` : ''}`;

    console.log(`🔍 ${options.orgId ? 'Retrieving org' : 'Listing orgs'}...`);

    // Make API request
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    const result = await response.json();

    if (!response.ok) {
      console.error('❌ API Error:', result.message || 'Unknown error');
      console.error('   Status:', response.status);
      if (result.error) {
        console.error('   Details:', result.error);
      }
      process.exit(1);
    }

    // Output results
    if (options.json) {
      console.log(JSON.stringify(result.data, null, 2));
      return;
    }

    // Handle single org response
    if (options.orgId) {
      displayOrgDetails(result.data);
      return;
    }

    // Handle org list response
    const orgs = Array.isArray(result.data) ? result.data : (result.data?.orgs || []);
    
    if (orgs.length === 0) {
      console.log('📋 No orgs found.');
      return;
    }

    displayOrgList(orgs, options);

  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
}

function displayOrgDetails(org) {
  console.log('✅ Org Details Retrieved');
  console.log('');
  console.log('📋 Basic Information:');
  console.log(`   Org ID: ${org.orgId}`);
  console.log(`   Customer: ${org.customerId}`);
  console.log(`   Name: ${org.name}`);
  console.log(`   Type: ${org.orgType}`);
  console.log(`   Connection: ${org.connectionType}`);
  console.log(`   Status: ${org.status || 'Active'}`);
  console.log(`   Created: ${org.createdAt}`);
  console.log(`   Updated: ${org.updatedAt}`);
  console.log('');

  // Connection details
  if (org.credentials) {
    console.log('🔐 Connection Details:');
    console.log(`   Username: ${org.credentials.username || 'N/A'}`);
    console.log(`   Login URL: ${org.credentials.loginUrl || 'N/A'}`);
    console.log(`   Has Security Token: ${org.credentials.securityToken ? '✅ Yes' : '❌ No'}`);
    console.log(`   Has Connected App: ${org.credentials.clientId ? '✅ Yes' : '❌ No'}`);
    console.log('');
  }

  // Compliance status
  if (org.compliance || org.validation) {
    const compliance = org.compliance || org.validation;
    console.log('⚖️ Compliance Status:');
    console.log(`   Legal Compliance: ${compliance.legalCompliance ? '✅ Compliant' : '❌ VIOLATION'}`);
    console.log(`   Type Matches Config: ${compliance.orgTypeMatches ? '✅ Yes' : '❌ No'}`);
    console.log(`   Last Validated: ${compliance.lastVerified || 'Never'}`);
    console.log(`   Needs Validation: ${org.needsValidation ? '⚠️ Yes' : '✅ No'}`);
    
    if (!compliance.legalCompliance) {
      console.log('');
      console.log('⚠️  LEGAL COMPLIANCE WARNING:');
      if (org.orgType === 'production' && org.connectionType !== 'R') {
        console.log('   Production orgs can only have read-only (R) access.');
        console.log('   Current configuration violates legal requirements.');
      }
    }
    console.log('');
  }

  // Metadata
  if (org.metadata && Object.keys(org.metadata).length > 0) {
    console.log('📝 Metadata:');
    console.log(JSON.stringify(org.metadata, null, 2));
  }
}

function displayOrgList(orgs, options) {
  console.log(`✅ Found ${orgs.length} org${orgs.length === 1 ? '' : 's'}`);
  console.log('');

  // Group by customer if showing all
  if (options.all) {
    const groupedOrgs = orgs.reduce((acc, org) => {
      if (!acc[org.customerId]) acc[org.customerId] = [];
      acc[org.customerId].push(org);
      return acc;
    }, {});

    Object.keys(groupedOrgs).forEach(customerId => {
      console.log(`🏢 Customer: ${customerId}`);
      displayOrgsTable(groupedOrgs[customerId], options);
      console.log('');
    });
  } else {
    displayOrgsTable(orgs, options);
  }

  // Summary statistics
  const stats = calculateStats(orgs);
  console.log('📊 Summary:');
  console.log(`   Total Orgs: ${stats.total}`);
  console.log(`   By Type: Production: ${stats.byType.production}, Sandbox: ${stats.byType.sandbox}, Developer: ${stats.byType.developer}, Scratch: ${stats.byType.scratch}`);
  console.log(`   By Connection: R: ${stats.byConnection.R}, W: ${stats.byConnection.W}, RW: ${stats.byConnection.RW}`);
  
  if (options.compliance) {
    console.log(`   Compliance: Compliant: ${stats.compliant}, Violations: ${stats.violations}, Needs Validation: ${stats.needsValidation}`);
  }
}

function displayOrgsTable(orgs, options) {
  // Table headers
  const headers = ['Org ID', 'Name', 'Type', 'Conn', 'Status'];
  if (options.compliance) {
    headers.push('Compliance', 'Validated');
  }

  // Calculate column widths
  const colWidths = [
    Math.max(6, Math.max(...orgs.map(o => (o.orgId || '').length))),
    Math.max(4, Math.max(...orgs.map(o => (o.name || '').length))),
    Math.max(4, Math.max(...orgs.map(o => (o.orgType || '').length))),
    4, // Connection type is always short
    Math.max(6, Math.max(...orgs.map(o => (o.status || 'Active').length)))
  ];

  if (options.compliance) {
    colWidths.push(10, 10); // Compliance columns
  }

  // Print headers
  const headerRow = headers.map((h, i) => h.padEnd(colWidths[i])).join(' | ');
  console.log(headerRow);
  console.log('-'.repeat(headerRow.length));

  // Print org rows
  orgs.forEach(org => {
    const row = [
      (org.orgId || '').padEnd(colWidths[0]),
      (org.name || '').substring(0, colWidths[1]).padEnd(colWidths[1]),
      (org.orgType || '').padEnd(colWidths[2]),
      (org.connectionType || '').padEnd(colWidths[3]),
      (org.status || 'Active').padEnd(colWidths[4])
    ];

    if (options.compliance) {
      const compliance = org.compliance || org.validation || {};
      row.push(
        (compliance.legalCompliance ? '✅ Yes' : '❌ No').padEnd(colWidths[5]),
        (compliance.lastVerified ? '✅ Yes' : '❌ No').padEnd(colWidths[6])
      );
    }

    console.log(row.join(' | '));
  });
}

function calculateStats(orgs) {
  const stats = {
    total: orgs.length,
    byType: { production: 0, sandbox: 0, developer: 0, scratch: 0 },
    byConnection: { R: 0, W: 0, RW: 0 },
    compliant: 0,
    violations: 0,
    needsValidation: 0
  };

  orgs.forEach(org => {
    // Type stats
    if (stats.byType.hasOwnProperty(org.orgType)) {
      stats.byType[org.orgType]++;
    }

    // Connection stats
    if (stats.byConnection.hasOwnProperty(org.connectionType)) {
      stats.byConnection[org.connectionType]++;
    }

    // Compliance stats
    const compliance = org.compliance || org.validation || {};
    if (compliance.legalCompliance === true) {
      stats.compliant++;
    } else if (compliance.legalCompliance === false) {
      stats.violations++;
    }

    if (org.needsValidation) {
      stats.needsValidation++;
    }
  });

  return stats;
}

// Run the script
listOrgs();