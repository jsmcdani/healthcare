#!/usr/bin/env node
/**
 * Cache Warm-Up Script
 * ====================
 * Populates all 4 Redis cache layers for staging/production deployment.
 *
 * Usage:
 *   node scripts/warm-cache.js [orgId]
 *
 * Example:
 *   node scripts/warm-cache.js <your-org-id>
 *
 * Cache Layers:
 *   L0: API Response Cache - Raw API responses with TTL
 *   L1: Business Service Cache - Denormalized for UI access
 *   L2: Context/Profile Cache - User/Profile/Org metadata
 *   L3: Metadata Graph Service - Analysis-first architecture
 */

const BASE_URL = process.env.BASE_URL || 'http://localhost:3001';

async function getDefaultOrgId() {
  try {
    const response = await fetch(`${BASE_URL}/api/org/context`);
    const data = await response.json();
    if (data.success && data.data?.orgId) {
      return data.data.orgId;
    }
  } catch (error) {
    console.error('Failed to fetch org from registry:', error.message);
  }
  return null;
}

class CacheWarmer {
  constructor(orgId) {
    this.orgId = orgId;
    this.token = null;
    this.stats = {
      l0: { success: 0, failed: 0 },
      l1: { success: 0, failed: 0 },
      l2: { success: 0, failed: 0 },
      l3: { success: 0, failed: 0 },
      total: { success: 0, failed: 0 }
    };
  }

  async login() {
    console.log('\n🔐 Authenticating...');
    try {
      const response = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'admin@servient.com',
          password: 'admin123'
        })
      });

      if (!response.ok) {
        // Dev mode - auth might be disabled
        console.log('   Auth disabled or failed, proceeding without token');
        return true;
      }

      const data = await response.json();
      this.token = data.token;
      console.log('   ✅ Authenticated successfully');
      return true;
    } catch (error) {
      console.log('   ⚠️  Auth service unavailable, proceeding without token');
      return true;
    }
  }

  async fetch(url, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...options.headers
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    try {
      const response = await fetch(url, {
        ...options,
        headers
      });
      return response;
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }

  async warmEndpoint(layer, name, url, options = {}) {
    process.stdout.write(`   ${name}... `);
    try {
      const response = await this.fetch(url, options);
      if (response.ok) {
        const data = await response.json().catch(() => ({}));
        const count = data.count || data.total || data.length ||
                      (data.result?.length) || (data.flows?.length) ||
                      (Array.isArray(data) ? data.length : 1);
        console.log(`✅ (${count} items)`);
        this.stats[layer].success++;
        this.stats.total.success++;
        return true;
      } else {
        console.log(`❌ (${response.status || response.error})`);
        this.stats[layer].failed++;
        this.stats.total.failed++;
        return false;
      }
    } catch (error) {
      console.log(`❌ (${error.message})`);
      this.stats[layer].failed++;
      this.stats.total.failed++;
      return false;
    }
  }

  async warmL0_APIResponseCache() {
    console.log('\n📦 Layer 0: API Response Cache');

    // Workflow discovery - POST with JSON body
    await this.warmEndpoint('l0', 'Workflow Discovery',
      `${BASE_URL}/api/workflows/discover`,
      { method: 'POST', body: JSON.stringify({ orgId: this.orgId }) }
    );

    // Metadata objects - GET with query param
    await this.warmEndpoint('l0', 'Objects Discovery',
      `${BASE_URL}/api/metadata/${this.orgId}/objects`
    );

    // Flows list - GET
    await this.warmEndpoint('l0', 'Flows List',
      `${BASE_URL}/api/flows?orgId=${this.orgId}`
    );

    // Metadata summary - GET
    await this.warmEndpoint('l0', 'Metadata Summary',
      `${BASE_URL}/api/metadata/summary?orgId=${this.orgId}`
    );

    // Metadata health - GET
    await this.warmEndpoint('l0', 'Metadata Health',
      `${BASE_URL}/api/metadata/health?orgId=${this.orgId}`
    );
  }

  async warmL1_BusinessServiceCache() {
    console.log('\n🏢 Layer 1: Business Service Cache (Analytics Recipes)');

    // Flow summary recipe - POST /api/analytics/recipe/:recipeId
    await this.warmEndpoint('l1', 'Flow Summary',
      `${BASE_URL}/api/analytics/recipe/flow-summary`,
      { method: 'POST', body: JSON.stringify({ orgId: this.orgId }) }
    );

    // Debt summary recipe
    await this.warmEndpoint('l1', 'Technical Debt Summary',
      `${BASE_URL}/api/analytics/recipe/debt-summary`,
      { method: 'POST', body: JSON.stringify({ orgId: this.orgId }) }
    );

    // High coupling recipe
    await this.warmEndpoint('l1', 'High Coupling Analysis',
      `${BASE_URL}/api/analytics/recipe/high-coupling`,
      { method: 'POST', body: JSON.stringify({ orgId: this.orgId, threshold: 5 }) }
    );

    // Inactive users recipe
    await this.warmEndpoint('l1', 'Inactive Users',
      `${BASE_URL}/api/analytics/recipe/inactive-users`,
      { method: 'POST', body: JSON.stringify({ orgId: this.orgId }) }
    );

    // Security audit recipe
    await this.warmEndpoint('l1', 'Security Audit',
      `${BASE_URL}/api/analytics/recipe/security-audit`,
      { method: 'POST', body: JSON.stringify({ orgId: this.orgId }) }
    );

    // Quick wins recipe
    await this.warmEndpoint('l1', 'Quick Wins',
      `${BASE_URL}/api/analytics/recipe/quick-wins`,
      { method: 'POST', body: JSON.stringify({ orgId: this.orgId }) }
    );
  }

  async warmL2_ContextProfileCache() {
    console.log('\n👤 Layer 2: Context/Profile Cache');

    // Org context
    await this.warmEndpoint('l2', 'Org Context',
      `${BASE_URL}/api/org/context?orgId=${this.orgId}`
    );

    // Admin orgs (platform-level)
    await this.warmEndpoint('l2', 'Admin Orgs',
      `${BASE_URL}/api/admin/orgs`
    );

    // Org stats
    await this.warmEndpoint('l2', 'Org Stats',
      `${BASE_URL}/api/org/stats?orgId=${this.orgId}`
    );

    // System health
    await this.warmEndpoint('l2', 'System Health',
      `${BASE_URL}/api/system/health`
    );

    // System services
    await this.warmEndpoint('l2', 'System Services',
      `${BASE_URL}/api/system/services`
    );
  }

  async warmL3_FlowOptimizerCache() {
    console.log('\n🔗 Layer 3: Flow Optimizer Cache (via recipes)');

    // Flow optimizer uses analytics/recipe endpoints
    await this.warmEndpoint('l3', 'Flow by Object',
      `${BASE_URL}/api/analytics/recipe/flow-by-object`,
      { method: 'POST', body: JSON.stringify({ orgId: this.orgId }) }
    );

    // Coalesce opportunities
    await this.warmEndpoint('l3', 'Coalesce Opportunities',
      `${BASE_URL}/api/analytics/recipe/flow-coalesce`,
      { method: 'POST', body: JSON.stringify({ orgId: this.orgId }) }
    );

    // Trigger order for common objects
    const objects = ['Lead', 'Account', 'Opportunity'];
    for (const obj of objects) {
      await this.warmEndpoint('l3', `Trigger Order: ${obj}`,
        `${BASE_URL}/api/analytics/recipe/flow-trigger-order`,
        { method: 'POST', body: JSON.stringify({ orgId: this.orgId, objectName: obj }) }
      );
    }

    // Dependency map
    await this.warmEndpoint('l3', 'Dependency Map',
      `${BASE_URL}/api/analytics/recipe/flow-dependency-map`,
      { method: 'POST', body: JSON.stringify({ orgId: this.orgId, objectName: 'Lead' }) }
    );
  }

  async warmAnalyticsDashboard() {
    console.log('\n📊 Analytics Dashboard Cache');

    // Main analytics dashboard
    await this.warmEndpoint('l1', 'Analytics Dashboard',
      `${BASE_URL}/api/analytics/dashboard?orgId=${this.orgId}`
    );

    // Workflows summary
    await this.warmEndpoint('l1', 'Workflows Summary',
      `${BASE_URL}/api/workflows/summary?orgId=${this.orgId}`
    );

    // Services available
    await this.warmEndpoint('l1', 'Services Available',
      `${BASE_URL}/api/services/available`
    );
  }

  async warmAIAssistantCache() {
    console.log('\n🤖 AI Assistant Cache');

    // AI capabilities
    await this.warmEndpoint('l1', 'AI Capabilities',
      `${BASE_URL}/api/analytics/capabilities`
    );

    // Available intents
    await this.warmEndpoint('l1', 'Available Intents',
      `${BASE_URL}/api/analytics/intents`
    );

    // Available recipes
    await this.warmEndpoint('l1', 'Available Recipes',
      `${BASE_URL}/api/analytics/recipes`
    );

    // Test common AI queries
    const queries = [
      'show me all flows',
      'what is my technical debt',
      'show inactive users'
    ];

    for (const query of queries) {
      await this.warmEndpoint('l1', `AI Query: "${query.substring(0, 20)}..."`,
        `${BASE_URL}/api/ai/app/query`,
        { method: 'POST', body: JSON.stringify({ orgId: this.orgId, query }) }
      );
    }
  }

  printSummary() {
    console.log('\n' + '='.repeat(50));
    console.log('📊 CACHE WARM-UP SUMMARY');
    console.log('='.repeat(50));
    console.log(`   Org ID: ${this.orgId}`);
    console.log('');
    console.log('   Layer   | Success | Failed');
    console.log('   --------|---------|-------');
    console.log(`   L0 API  |    ${String(this.stats.l0.success).padStart(3)}  |   ${String(this.stats.l0.failed).padStart(3)}`);
    console.log(`   L1 Biz  |    ${String(this.stats.l1.success).padStart(3)}  |   ${String(this.stats.l1.failed).padStart(3)}`);
    console.log(`   L2 Ctx  |    ${String(this.stats.l2.success).padStart(3)}  |   ${String(this.stats.l2.failed).padStart(3)}`);
    console.log(`   L3 Flow |    ${String(this.stats.l3.success).padStart(3)}  |   ${String(this.stats.l3.failed).padStart(3)}`);
    console.log('   --------|---------|-------');
    console.log(`   TOTAL   |    ${String(this.stats.total.success).padStart(3)}  |   ${String(this.stats.total.failed).padStart(3)}`);
    console.log('');

    const total = this.stats.total.success + this.stats.total.failed;
    const successRate = total > 0 ? ((this.stats.total.success / total) * 100).toFixed(1) : 0;
    console.log(`   Success Rate: ${successRate}%`);
    console.log('='.repeat(50));
  }

  async run() {
    console.log('='.repeat(50));
    console.log('🔥 SERVIENT CACHE WARM-UP');
    console.log('='.repeat(50));
    console.log(`   Target: ${BASE_URL}`);
    console.log(`   Org ID: ${this.orgId}`);

    await this.login();

    // Warm all layers
    await this.warmL0_APIResponseCache();
    await this.warmL1_BusinessServiceCache();
    await this.warmL2_ContextProfileCache();
    await this.warmL3_FlowOptimizerCache();
    await this.warmAnalyticsDashboard();
    await this.warmAIAssistantCache();

    this.printSummary();

    // Return exit code based on success
    return this.stats.total.failed === 0 ? 0 : 1;
  }
}

// Main execution
async function main() {
  const orgId = process.argv[2] || await getDefaultOrgId();
  if (!orgId) {
    console.error('❌ No org ID provided and none found in registry.');
    console.error('   Usage: node scripts/warm-cache.js <orgId>');
    process.exit(1);
  }
  const warmer = new CacheWarmer(orgId);
  return warmer.run();
}

main().then(exitCode => {
  if (exitCode === 0) {
    console.log('\n✅ Cache warm-up complete! Ready for export.');
  } else {
    console.log('\n⚠️  Some endpoints failed. Cache partially warmed.');
  }
  console.log('\nNext steps for Redis export:');
  console.log('  1. docker exec redis redis-cli -a servient123 BGSAVE');
  console.log('  2. docker cp redis:/data/dump.rdb data-export/redis-dump.rdb');
  console.log('  3. git add data-export/redis-dump.rdb && git commit -m "Update Redis cache export"');
  process.exit(exitCode);
}).catch(error => {
  console.error('\n❌ Cache warm-up failed:', error.message);
  process.exit(1);
});
