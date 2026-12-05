/**
 * Admin Graph Utilities API
 *
 * Provides administrative operations for permission graph maintenance:
 * - Clear/rebuild GRANTS edges
 * - Rebuild capability graphs
 * - Graph health checks
 * - Collection statistics
 */

import { Router } from 'express';
import jwt from 'jsonwebtoken';

export default function adminGraphRoutes(orchestrator) {
  const router = Router();

// Admin authentication middleware
const requireAdminAuth = (req, res, next) => {
  const adminToken = req.headers['x-admin-token'];
  const jwtToken = req.headers.authorization?.replace('Bearer ', '');

  // Check for admin token (for automated tools)
  if (adminToken === process.env.ADMIN_API_TOKEN) {
    req.isAdmin = true;
    return next();
  }

  // Check JWT for admin role
  if (jwtToken) {
    try {
      const decoded = jwt.verify(jwtToken, process.env.JWT_SECRET || 'servient_jwt_secret_dev_12345_change_in_production');
      if (decoded.role === 'admin' || decoded.role === 'platform_admin') {
        req.isAdmin = true;
        req.adminUser = decoded;
        return next();
      }
    } catch (error) {
      // Invalid JWT
    }
  }

  return res.status(401).json({
    success: false,
    error: 'Admin authentication required'
  });
};

// Apply admin auth to all routes
router.use(requireAdminAuth);

/**
 * GET /admin/graph/:orgId/stats
 * Get permission graph statistics
 */
router.get('/:orgId/stats', async (req, res) => {
  try {
    const { orgId } = req.params;
    const db = orchestrator.arango.db;

    const collections = {
      permissions: `org_${orgId}_permissions`,
      grants: `org_${orgId}_e_grants`,
      profiles: `org_${orgId}_profiles`,
      permissionSets: `org_${orgId}_permission_sets`,
      userCapabilities: `org_${orgId}_user_capabilities`
    };

    // Count all collections
    const stats = {};
    for (const [key, collName] of Object.entries(collections)) {
      try {
        const query = `RETURN LENGTH(${collName})`;
        const cursor = await db.query(query);
        stats[key] = (await cursor.all())[0] || 0;
      } catch (error) {
        stats[key] = 0;
      }
    }

    // Count GRANTS by source type
    const grantsQuery = `
      LET profileGrants = (
        FOR edge IN ${collections.grants}
          FILTER STARTS_WITH(edge._from, '${collections.profiles}/')
          RETURN 1
      )
      LET psGrants = (
        FOR edge IN ${collections.grants}
          FILTER STARTS_WITH(edge._from, '${collections.permissionSets}/')
          RETURN 1
      )
      RETURN {
        fromProfiles: LENGTH(profileGrants),
        fromPermissionSets: LENGTH(psGrants)
      }
    `;
    const grantsCursor = await db.query(grantsQuery);
    const grantsBreakdown = (await grantsCursor.all())[0];

    // Check for zero-capability users
    const zeroCapQuery = `
      FOR cap IN ${collections.userCapabilities}
        FILTER cap.capabilityCount == 0
        RETURN 1
    `;
    const zeroCapCursor = await db.query(zeroCapQuery);
    const zeroCapCount = (await zeroCapCursor.all()).length;

    res.json({
      success: true,
      orgId: orgId,
      stats: stats,
      grantsBreakdown: grantsBreakdown,
      issues: {
        usersWithZeroCapabilities: zeroCapCount
      }
    });

  } catch (error) {
    console.error('❌ Failed to get graph stats:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * DELETE /admin/graph/:orgId/grants
 * Clear all GRANTS edges
 */
router.delete('/:orgId/grants', async (req, res) => {
  try {
    const { orgId } = req.params;
    const db = orchestrator.arango.db;

    const grantsCollection = `org_${orgId}_e_grants`;

    console.log(`🗑️  Clearing GRANTS edges for org ${orgId}...`);

    const query = `
      FOR edge IN ${grantsCollection}
        REMOVE edge IN ${grantsCollection}
    `;

    await db.query(query);

    // Verify
    const countQuery = `RETURN LENGTH(${grantsCollection})`;
    const cursor = await db.query(countQuery);
    const remainingCount = (await cursor.all())[0];

    res.json({
      success: true,
      message: `Cleared GRANTS edges for org ${orgId}`,
      remainingEdges: remainingCount
    });

  } catch (error) {
    console.error('❌ Failed to clear GRANTS edges:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /admin/graph/:orgId/grants/rebuild
 * Rebuild GRANTS edges (Profile and PermissionSet)
 */
router.post('/:orgId/grants/rebuild', async (req, res) => {
  try {
    const { orgId } = req.params;
    const { clearFirst = true } = req.body;

    if (!orchestrator.permissionIngestionService) {
      return res.status(503).json({
        success: false,
        error: 'PermissionIngestionService not available'
      });
    }

    console.log(`🔄 Rebuilding GRANTS edges for org ${orgId}...`);

    const collections = {
      permissions: `org_${orgId}_permissions`,
      grants: `org_${orgId}_e_grants`,
      profiles: `org_${orgId}_profiles`,
      permissionSets: `org_${orgId}_permission_sets`,
      objectPermissions: `org_${orgId}_object_permissions`,
      fieldPermissions: `org_${orgId}_field_permissions`
    };

    // Clear existing edges if requested
    if (clearFirst) {
      const db = orchestrator.arango.db;
      await db.query(`
        FOR edge IN ${collections.grants}
          REMOVE edge IN ${collections.grants}
      `);
      console.log('   ✅ Cleared existing GRANTS edges');
    }

    // Rebuild Profile GRANTS
    const profileGrantsCount = await orchestrator.permissionIngestionService
      .createProfileGrantsEdges(orgId, collections);

    console.log(`   ✅ Profile GRANTS: ${profileGrantsCount} edges`);

    // Rebuild PermissionSet GRANTS
    const psGrantsCount = await orchestrator.permissionIngestionService
      .createPermissionSetGrantsEdges(orgId, collections);

    console.log(`   ✅ PermissionSet GRANTS: ${psGrantsCount} edges`);

    res.json({
      success: true,
      message: `Rebuilt GRANTS edges for org ${orgId}`,
      profileGrants: profileGrantsCount,
      permissionSetGrants: psGrantsCount,
      totalGrants: profileGrantsCount + psGrantsCount
    });

  } catch (error) {
    console.error('❌ Failed to rebuild GRANTS edges:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * DELETE /admin/graph/:orgId/capabilities
 * Clear user capability graphs
 */
router.delete('/:orgId/capabilities', async (req, res) => {
  try {
    const { orgId } = req.params;
    const db = orchestrator.arango.db;

    const capCollection = `org_${orgId}_user_capabilities`;

    console.log(`🗑️  Clearing user capabilities for org ${orgId}...`);

    const query = `
      FOR doc IN ${capCollection}
        REMOVE doc IN ${capCollection}
    `;

    await db.query(query);

    res.json({
      success: true,
      message: `Cleared user capabilities for org ${orgId}`
    });

  } catch (error) {
    console.error('❌ Failed to clear capabilities:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /admin/graph/:orgId/capabilities/rebuild
 * Rebuild user capability graphs
 */
router.post('/:orgId/capabilities/rebuild', async (req, res) => {
  try {
    const { orgId } = req.params;
    const { clearFirst = true } = req.body;

    if (!orchestrator.permissionIngestionService) {
      return res.status(503).json({
        success: false,
        error: 'PermissionIngestionService not available'
      });
    }

    console.log(`🔄 Rebuilding capability graphs for org ${orgId}...`);

    const collections = {
      users: `org_${orgId}_users`,
      profiles: `org_${orgId}_profiles`,
      permissionSets: `org_${orgId}_permission_sets`,
      permissions: `org_${orgId}_permissions`,
      grants: `org_${orgId}_e_grants`,
      userAssignedPs: `org_${orgId}_e_user_assigned_ps`,
      userCapabilities: `org_${orgId}_user_capabilities`
    };

    // Clear existing capabilities if requested
    if (clearFirst) {
      const db = orchestrator.arango.db;
      await db.query(`
        FOR doc IN ${collections.userCapabilities}
          REMOVE doc IN ${collections.userCapabilities}
      `);
      console.log('   ✅ Cleared existing capabilities');
    }

    // Rebuild capability graphs
    const result = await orchestrator.permissionIngestionService
      .buildCapabilityGraph(orgId, collections);

    console.log(`   ✅ Built capability graphs: ${result.successCount} users`);

    res.json({
      success: true,
      message: `Rebuilt capability graphs for org ${orgId}`,
      totalUsers: result.totalUsers,
      successCount: result.successCount,
      errorCount: result.errorCount
    });

  } catch (error) {
    console.error('❌ Failed to rebuild capability graphs:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /admin/graph/:orgId/rebuild-all
 * Full rebuild: Clear and recreate GRANTS + capabilities
 */
router.post('/:orgId/rebuild-all', async (req, res) => {
  try {
    const { orgId } = req.params;

    if (!orchestrator.permissionIngestionService) {
      return res.status(503).json({
        success: false,
        error: 'PermissionIngestionService not available'
      });
    }

    console.log(`🔄 Full graph rebuild for org ${orgId}...`);

    const collections = {
      users: `org_${orgId}_users`,
      profiles: `org_${orgId}_profiles`,
      permissionSets: `org_${orgId}_permission_sets`,
      permissions: `org_${orgId}_permissions`,
      grants: `org_${orgId}_e_grants`,
      objectPermissions: `org_${orgId}_object_permissions`,
      fieldPermissions: `org_${orgId}_field_permissions`,
      userAssignedPs: `org_${orgId}_e_user_assigned_ps`,
      userCapabilities: `org_${orgId}_user_capabilities`
    };

    const db = orchestrator.arango.db;

    // Step 1: Clear GRANTS edges
    console.log('📊 Step 1: Clearing GRANTS edges...');
    await db.query(`
      FOR edge IN ${collections.grants}
        REMOVE edge IN ${collections.grants}
    `);

    // Step 2: Rebuild Profile GRANTS
    console.log('📊 Step 2: Creating Profile GRANTS edges...');
    const profileGrantsCount = await orchestrator.permissionIngestionService
      .createProfileGrantsEdges(orgId, collections);
    console.log(`   ✅ ${profileGrantsCount} Profile GRANTS edges`);

    // Step 3: Rebuild PermissionSet GRANTS
    console.log('📊 Step 3: Creating PermissionSet GRANTS edges...');
    const psGrantsCount = await orchestrator.permissionIngestionService
      .createPermissionSetGrantsEdges(orgId, collections);
    console.log(`   ✅ ${psGrantsCount} PermissionSet GRANTS edges`);

    // Step 4: Clear capabilities
    console.log('📊 Step 4: Clearing user capabilities...');
    await db.query(`
      FOR doc IN ${collections.userCapabilities}
        REMOVE doc IN ${collections.userCapabilities}
    `);

    // Step 5: Build capability graphs
    console.log('📊 Step 5: Building capability graphs...');
    const capResult = await orchestrator.permissionIngestionService
      .buildCapabilityGraph(orgId, collections);
    console.log(`   ✅ ${capResult.successCount}/${capResult.totalUsers} users processed`);

    res.json({
      success: true,
      message: `Full graph rebuild completed for org ${orgId}`,
      grants: {
        profile: profileGrantsCount,
        permissionSet: psGrantsCount,
        total: profileGrantsCount + psGrantsCount
      },
      capabilities: {
        totalUsers: capResult.totalUsers,
        successCount: capResult.successCount,
        errorCount: capResult.errorCount
      }
    });

  } catch (error) {
    console.error('❌ Full rebuild failed:', error);
    res.status(500).json({
      success: false,
      error: error.message,
      stack: error.stack
    });
  }
});

  return router;
}
