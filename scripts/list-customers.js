#!/usr/bin/env node
/**
 * CLI script to list and manage customers
 * Usage: 
 *   node scripts/list-customers.js                                     # List all customers
 *   node scripts/list-customers.js --customer-id="acme-corp"           # Get specific customer details
 *   node scripts/list-customers.js --include-orgs                      # Include org counts per customer
 *   node scripts/list-customers.js --json                              # JSON output
 *   node scripts/list-customers.js --tier="enterprise"                 # Filter by tier
 */

import { program } from 'commander';
import fetch from 'node-fetch';
import { config } from 'dotenv';

// Load environment variables
config();

const API_BASE = process.env.API_BASE || 'http://localhost:3001/api';

program
  .name('list-customers')
  .description('List and manage customers')
  .option('-c, --customer-id <customerId>', 'Specific Customer ID to retrieve')
  .option('--include-orgs', 'Include organization count per customer')
  .option('--tier <tier>', 'Filter by customer tier (basic, professional, enterprise)')
  .option('--api-base <url>', 'API base URL', API_BASE)
  .option('--token <token>', 'Admin authentication token (or use ADMIN_TOKEN env var)')
  .option('--json', 'Output as JSON')
  .parse();

const options = program.opts();

async function listCustomers() {
  try {
    // Get authentication token
    const token = options.token || process.env.ADMIN_TOKEN;
    if (!token) {
      console.error('❌ Authentication token required. Set ADMIN_TOKEN env var or use --token flag');
      process.exit(1);
    }

    let endpoint;
    let params = new URLSearchParams();

    // Determine endpoint based on options
    if (options.customerId) {
      endpoint = `/admin/customers/${options.customerId}`;
    } else {
      endpoint = '/admin/customers';
      if (options.includeOrgs) {
        params.append('includeOrgCount', 'true');
      }
      if (options.tier) {
        params.append('tier', options.tier);
      }
    }

    const queryString = params.toString();
    const url = `${options.apiBase}${endpoint}${queryString ? `?${queryString}` : ''}`;

    console.log(`🔍 ${options.customerId ? 'Retrieving customer' : 'Listing customers'}...`);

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

    // Handle single customer response
    if (options.customerId) {
      displayCustomerDetails(result.data);
      return;
    }

    // Handle customer list response
    const customers = Array.isArray(result.data) ? result.data : (result.data?.customers || []);
    
    if (customers.length === 0) {
      console.log('📋 No customers found.');
      return;
    }

    displayCustomerList(customers, options);

  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
}

function displayCustomerDetails(customer) {
  console.log('✅ Customer Details Retrieved');
  console.log('');
  console.log('📋 Basic Information:');
  console.log(`   Customer ID: ${customer.customerId}`);
  console.log(`   Name: ${customer.name}`);
  console.log(`   Tier: ${customer.tier}`);
  console.log(`   Status: ${customer.status || 'Active'}`);
  console.log(`   Created: ${customer.createdAt}`);
  console.log(`   Updated: ${customer.updatedAt}`);
  console.log('');

  // Organization summary
  if (customer.orgCount !== undefined) {
    console.log('🏢 Organization Summary:');
    console.log(`   Total Orgs: ${customer.orgCount}`);
    if (customer.orgBreakdown) {
      console.log(`   Production: ${customer.orgBreakdown.production || 0}`);
      console.log(`   Sandbox: ${customer.orgBreakdown.sandbox || 0}`);
      console.log(`   Developer: ${customer.orgBreakdown.developer || 0}`);
      console.log(`   Scratch: ${customer.orgBreakdown.scratch || 0}`);
    }
    console.log('');
  }

  // Users summary
  if (customer.userCount !== undefined) {
    console.log('👥 User Summary:');
    console.log(`   Total Users: ${customer.userCount}`);
    console.log(`   Active Users: ${customer.activeUserCount || 0}`);
    console.log('');
  }

  // Metadata
  if (customer.metadata && Object.keys(customer.metadata).length > 0) {
    console.log('📝 Metadata:');
    console.log(JSON.stringify(customer.metadata, null, 2));
    console.log('');
  }

  // Billing information (if available)
  if (customer.billing) {
    console.log('💳 Billing Information:');
    console.log(`   Plan: ${customer.billing.plan || 'N/A'}`);
    console.log(`   Status: ${customer.billing.status || 'N/A'}`);
    if (customer.billing.nextBillingDate) {
      console.log(`   Next Billing: ${customer.billing.nextBillingDate}`);
    }
  }
}

function displayCustomerList(customers, options) {
  console.log(`✅ Found ${customers.length} customer${customers.length === 1 ? '' : 's'}`);
  console.log('');

  // Display table
  displayCustomerTable(customers, options);

  // Summary statistics
  const stats = calculateStats(customers);
  console.log('📊 Summary:');
  console.log(`   Total Customers: ${stats.total}`);
  console.log(`   By Tier: Basic: ${stats.byTier.basic}, Professional: ${stats.byTier.professional}, Enterprise: ${stats.byTier.enterprise}`);
  
  if (options.includeOrgs) {
    console.log(`   Total Orgs: ${stats.totalOrgs}`);
    console.log(`   Avg Orgs per Customer: ${(stats.totalOrgs / stats.total).toFixed(1)}`);
  }
}

function displayCustomerTable(customers, options) {
  // Table headers
  const headers = ['Customer ID', 'Name', 'Tier', 'Status'];
  if (options.includeOrgs) {
    headers.push('Orgs', 'Users');
  }
  headers.push('Created');

  // Calculate column widths
  const colWidths = [
    Math.max(11, Math.max(...customers.map(c => (c.customerId || '').length))),
    Math.max(4, Math.max(...customers.map(c => (c.name || '').length))),
    Math.max(4, Math.max(...customers.map(c => (c.tier || '').length))),
    Math.max(6, Math.max(...customers.map(c => (c.status || 'Active').length)))
  ];

  if (options.includeOrgs) {
    colWidths.push(4, 5); // Orgs, Users columns
  }
  
  colWidths.push(10); // Created column

  // Print headers
  const headerRow = headers.map((h, i) => h.padEnd(colWidths[i])).join(' | ');
  console.log(headerRow);
  console.log('-'.repeat(headerRow.length));

  // Print customer rows
  customers.forEach(customer => {
    const row = [
      (customer.customerId || '').padEnd(colWidths[0]),
      (customer.name || '').substring(0, colWidths[1]).padEnd(colWidths[1]),
      (customer.tier || '').padEnd(colWidths[2]),
      (customer.status || 'Active').padEnd(colWidths[3])
    ];

    if (options.includeOrgs) {
      row.push(
        (customer.orgCount || '0').toString().padEnd(colWidths[4]),
        (customer.userCount || '0').toString().padEnd(colWidths[5])
      );
    }

    // Format created date
    const createdDate = customer.createdAt ? 
      new Date(customer.createdAt).toISOString().split('T')[0] : 'N/A';
    row.push(createdDate.padEnd(colWidths[colWidths.length - 1]));

    console.log(row.join(' | '));
  });
  console.log('');
}

function calculateStats(customers) {
  const stats = {
    total: customers.length,
    byTier: { basic: 0, professional: 0, enterprise: 0 },
    totalOrgs: 0,
    totalUsers: 0
  };

  customers.forEach(customer => {
    // Tier stats
    if (stats.byTier.hasOwnProperty(customer.tier)) {
      stats.byTier[customer.tier]++;
    }

    // Org and user counts
    if (customer.orgCount) {
      stats.totalOrgs += customer.orgCount;
    }
    if (customer.userCount) {
      stats.totalUsers += customer.userCount;
    }
  });

  return stats;
}

// Run the script
listCustomers();