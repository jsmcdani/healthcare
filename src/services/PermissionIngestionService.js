/**
 * PermissionIngestionService
 *
 * Comprehensive permission data ingestion into HAVEN Layer (ArangoDB graph)
 * Similar to MetadataIngestionService but for permission/security data
 *
 * Ingests:
 * - Users, Profiles, Permission Sets, Permission Set Groups
 * - Object Permissions, Field Permissions, User Permissions
 * - Permission Set Assignments, PSG Components
 * - Permission Set Licenses (for compliance)
 * - Setup Audit Trail (for security tracking)
 *
 * Creates separate permission graph in ArangoDB:
 * - Vertex collections: users, profiles, permission_sets, permission_set_groups
 * - Document collections: object_permissions, field_permissions, user_permissions
 * - Edge collections: user_has_profile, user_assigned_ps, user_assigned_psg,
 *                     psg_contains_ps, profile_grants_object, ps_grants_object
 *
 * Handles pagination automatically (queryMore) for large datasets
 * Can be scheduled to run regularly for drift detection
 */

import CapabilityGraphService from './CapabilityGraphService.js';

export default class PermissionIngestionService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.serviceName = 'PermissionIngestionService';
    this.logger = orchestrator.logger;
    this.db = null;
    this.redis = null;
    this.initialized = false;

    // Cache TTLs
    this.rawCacheTTL = 3600; // 1 hour for raw Salesforce data
    this.graphCacheTTL = 7200; // 2 hours for graph summary

    // Batch sizes for bulk operations
    this.BATCH_SIZE = 5000;
  }

  async initialize() {
    try {
      this.logger.info('Initializing PermissionIngestionService');

      if (!this.orchestrator.arango?.db && !this.orchestrator.batchDb) {
        throw new Error('ArangoDB not available');
      }

      if (!this.orchestrator.salesforceService) {
        this.logger.warn('SalesforceService not available during initialization - will be checked at runtime');
      }

      // Use batch pool for ingestion to avoid starving user-facing operations
      this.db = this.orchestrator.batchDb || this.orchestrator.arango.db;
      if (this.orchestrator.batchDb) {
        this.logger.info('Using batch connection pool for permission ingestion');
      }
      this.redis = this.orchestrator.redisClient;

      this.initialized = true;
      this.logger.info('✅ PermissionIngestionService initialized');

      return { success: true, service: this.serviceName };
    } catch (error) {
      this.logger.error('Failed to initialize PermissionIngestionService:', error);
      throw error;
    }
  }

  /**
   * Get collection names for an org
   */
  getCollectionNames(orgId) {
    return {
      // Vertex collections (graph nodes)
      users: `org_${orgId}_users`,
      profiles: `org_${orgId}_profiles`,
      permissionSets: `org_${orgId}_permission_sets`,
      permissionSetGroups: `org_${orgId}_permission_set_groups`,
      permissions: `org_${orgId}_permissions`, // NEW: Normalized permission nodes

      // Document collections (permission data)
      objectPermissions: `org_${orgId}_object_permissions`,
      fieldPermissions: `org_${orgId}_field_permissions`,
      userPermissions: `org_${orgId}_user_permissions`,
      setupAuditTrail: `org_${orgId}_setup_audit_trail`,

      // Edge collections (graph relationships)
      userHasProfile: `org_${orgId}_e_user_has_profile`,
      userAssignedPs: `org_${orgId}_e_user_assigned_ps`,
      userAssignedPsg: `org_${orgId}_e_user_assigned_psg`,
      psgContainsPs: `org_${orgId}_e_psg_contains_ps`,
      profileGrantsObject: `org_${orgId}_e_profile_grants_object`,
      psGrantsObject: `org_${orgId}_e_ps_grants_object`,
      profileGrantsField: `org_${orgId}_e_profile_grants_field`,
      psGrantsField: `org_${orgId}_e_ps_grants_field`,
      grants: `org_${orgId}_e_grants` // NEW: Profile/PermSet → Permission edges
    };
  }

  /**
   * Initialize all collections for an org
   */
  async initializeCollections(orgId) {
    this.logger.info('Initializing permission graph collections', { orgId });

    // Ensure db is set (prefer batch pool for ingestion)
    if (!this.db) {
      this.db = this.orchestrator.batchDb || this.orchestrator.arango?.db;
    }

    if (!this.db) {
      throw new Error('ArangoDB not available');
    }

    // Ensure redis is set
    if (!this.redis) {
      this.redis = this.orchestrator.redisClient;
    }

    const collections = this.getCollectionNames(orgId);

    // Create vertex collections
    const vertexCollections = [
      collections.users,
      collections.profiles,
      collections.permissionSets,
      collections.permissionSetGroups,
      collections.permissions // NEW: Normalized permission nodes
    ];

    for (const collectionName of vertexCollections) {
      const collection = this.db.collection(collectionName);
      const exists = await collection.exists();
      if (!exists) {
        await collection.create();
        this.logger.info(`✅ Created vertex collection: ${collectionName}`);
      }
    }

    // Create document collections
    const documentCollections = [
      collections.objectPermissions,
      collections.fieldPermissions,
      collections.userPermissions,
      collections.setupAuditTrail
    ];

    for (const collectionName of documentCollections) {
      const collection = this.db.collection(collectionName);
      const exists = await collection.exists();
      if (!exists) {
        await collection.create();
        this.logger.info(`✅ Created document collection: ${collectionName}`);
      }
    }

    // Create edge collections
    const edgeCollections = [
      collections.userHasProfile,
      collections.userAssignedPs,
      collections.userAssignedPsg,
      collections.psgContainsPs,
      collections.profileGrantsObject,
      collections.psGrantsObject,
      collections.profileGrantsField,
      collections.psGrantsField,
      collections.grants // NEW: Profile/PermSet → Permission edges
    ];

    this.logger.info(`🔧 Creating ${edgeCollections.length} edge collections...`);
    for (const collectionName of edgeCollections) {
      try {
        const collection = this.db.collection(collectionName);
        const exists = await collection.exists();
        if (!exists) {
          this.logger.info(`  Creating edge collection: ${collectionName}...`);
          await this.db.createEdgeCollection(collectionName);
          this.logger.info(`  ✅ Created edge collection: ${collectionName}`);
        } else {
          this.logger.info(`  ⏭️  Edge collection already exists: ${collectionName}`);
        }
      } catch (error) {
        this.logger.error(`  ❌ Failed to create edge collection ${collectionName}:`, error.message);
        throw error;
      }
    }

    // Create the named graph (CRITICAL for OUTBOUND/INBOUND traversals)
    const graphName = `org_${orgId}_permission_graph`;
    this.logger.info(`🕸️  Creating named graph: ${graphName}`);

    try {
      const graph = this.db.graph(graphName);
      const exists = await graph.exists();

      if (!exists) {
        const edgeDefinitions = [
          // User relationships
          {
            collection: collections.userHasProfile,
            from: [collections.users],
            to: [collections.profiles]
          },
          {
            collection: collections.userAssignedPs,
            from: [collections.users],
            to: [collections.permissionSets]
          },
          {
            collection: collections.userAssignedPsg,
            from: [collections.users],
            to: [collections.permissionSetGroups]
          },
          // PSG structure
          {
            collection: collections.psgContainsPs,
            from: [collections.permissionSetGroups],
            to: [collections.permissionSets]
          },
          // Permission grants (normalized)
          {
            collection: collections.grants,
            from: [collections.profiles, collections.permissionSets],
            to: [collections.permissions]
          },
          // Object permission grants (legacy)
          {
            collection: collections.profileGrantsObject,
            from: [collections.profiles],
            to: [collections.objectPermissions]
          },
          {
            collection: collections.psGrantsObject,
            from: [collections.permissionSets],
            to: [collections.objectPermissions]
          },
          // Field permission grants (legacy)
          {
            collection: collections.profileGrantsField,
            from: [collections.profiles],
            to: [collections.fieldPermissions]
          },
          {
            collection: collections.psGrantsField,
            from: [collections.permissionSets],
            to: [collections.fieldPermissions]
          }
        ];

        await graph.create(edgeDefinitions);
        this.logger.info(`  ✅ Created graph: ${graphName} with ${edgeDefinitions.length} edge definitions`);
      } else {
        this.logger.info(`  ⏭️  Graph already exists: ${graphName}`);
      }
    } catch (error) {
      this.logger.error(`  ❌ Failed to create graph:`, error.message);
      throw error;
    }

    this.logger.info('✅ All permission graph collections and graph initialized');
    return collections;
  }

  /**
   * Main ingestion method - orchestrates entire process
   */
  async ingestPermissions(orgId, options = {}) {
    this.logger.info('🔒 Starting permission ingestion', { orgId });

    try {
      const startTime = Date.now();
      const stats = {
        orgId,
        startTime: new Date().toISOString(),
        users: 0,
        profiles: 0,
        permissionSets: 0,
        permissionSetGroups: 0,
        objectPermissions: 0,
        fieldPermissions: 0,
        userPermissions: 0,
        normalizedObjectPerms: 0,
        normalizedFieldPerms: 0,
        profileGrantsEdges: 0,
        permSetGrantsEdges: 0,
        assignments: 0,
        edges: 0
      };

      // Initialize collections
      const collections = await this.initializeCollections(orgId);

      // Step 1: Ingest Users
      this.logger.info('📥 Step 1/8: Ingesting Users...');
      stats.users = await this.ingestUsers(orgId, collections, options);

      // Step 2: Ingest Profiles
      this.logger.info('📥 Step 2/8: Ingesting Profiles...');
      stats.profiles = await this.ingestProfiles(orgId, collections, options);

      // Step 3: Ingest Permission Sets
      this.logger.info('📥 Step 3/8: Ingesting Permission Sets...');
      stats.permissionSets = await this.ingestPermissionSets(orgId, collections, options);

      // Step 4: Ingest Permission Set Groups
      this.logger.info('📥 Step 4/8: Ingesting Permission Set Groups...');
      stats.permissionSetGroups = await this.ingestPermissionSetGroups(orgId, collections, options);

      // Step 5: Ingest Object Permissions (WITH PAGINATION)
      this.logger.info('📥 Step 5/8: Ingesting Object Permissions (paginated)...');
      stats.objectPermissions = await this.ingestObjectPermissions(orgId, collections, options);

      // Step 6: Ingest Field Permissions (WITH PAGINATION)
      this.logger.info('📥 Step 6/8: Ingesting Field Permissions (paginated)...');
      stats.fieldPermissions = await this.ingestFieldPermissions(orgId, collections, options);

      // Step 7: Ingest User/System Permissions
      this.logger.info('📥 Step 7/15: Ingesting User Permissions...');
      stats.userPermissions = await this.ingestUserPermissions(orgId, collections, options);

      // Step 8: Normalize ObjectPermissions into Permission nodes
      this.logger.info('📦 Step 8/15: Normalizing ObjectPermissions into Permission nodes...');
      stats.normalizedObjectPerms = await this.normalizeObjectPermissions(orgId, collections);

      // Step 9: Normalize FieldPermissions into Permission nodes
      this.logger.info('📦 Step 9/15: Normalizing FieldPermissions into Permission nodes...');
      stats.normalizedFieldPerms = await this.normalizeFieldPermissions(orgId, collections);

      // Step 10: Create GRANTS edges from Profiles to Permissions
      this.logger.info('🔗 Step 10/15: Creating GRANTS edges from Profiles to Permissions...');
      stats.profileGrantsEdges = await this.createProfileGrantsEdges(orgId, collections);

      // Step 11: Create GRANTS edges from PermissionSets to Permissions
      this.logger.info('🔗 Step 11/15: Creating GRANTS edges from PermissionSets to Permissions...');
      stats.permSetGrantsEdges = await this.createPermissionSetGrantsEdges(orgId, collections);

      // Step 12: Build Graph Edges
      this.logger.info('🔗 Step 12/15: Building permission graph edges...');
      stats.edges = await this.buildGraphEdges(orgId, collections, options);

      // Step 13: Build User Capability Graph (two-phase approach - 3-5 min)
      this.logger.info('📊 Step 13/15: Building user capability graph...');
      const capabilityGraphResult = await this.buildCapabilityGraph(orgId, collections, options);
      stats.userCapabilities = capabilityGraphResult.successCount || 0;
      stats.capabilityErrors = capabilityGraphResult.errorCount || 0;

      // Step 14: Run Phase 2 Analysis & Cache Context
      this.logger.info('📊 Step 14/15: Running Phase 2 security analysis...');
      const phase2Result = await this.runPhase2Analysis(orgId, collections, options);
      stats.phase2Findings = phase2Result.totalFindings || 0;
      stats.phase2Clusters = phase2Result.clusterCount || 0;

      // Step 15: Generate PS Brick/PSG Architecture (AI-driven)
      this.logger.info('🤖 Step 15/15: Generating PS Brick/PSG architecture with LLM...');
      const psArchitecture = await this.generatePSArchitecture(orgId, collections, options);
      stats.psBricks = psArchitecture.psBricks?.length || 0;
      stats.psgCompositions = psArchitecture.psgCompositions?.length || 0;

      // Calculate duration
      const duration = Date.now() - startTime;
      stats.endTime = new Date().toISOString();
      stats.durationMs = duration;

      // Cache summary in Redis
      await this.cacheSummary(orgId, stats);

      this.logger.info('✅ Permission ingestion completed', {
        orgId,
        duration: `${duration}ms`,
        users: stats.users,
        profiles: stats.profiles,
        permissionSets: stats.permissionSets,
        objectPermissions: stats.objectPermissions,
        fieldPermissions: stats.fieldPermissions
      });

      return stats;

    } catch (error) {
      this.logger.error('❌ Permission ingestion failed:', error);
      throw error;
    }
  }

  /**
   * Ingest all users
   */
  async ingestUsers(orgId, collections, options) {
    const cacheKey = `sf:users:${orgId}`;

    // Check cache first
    if (!options.skipCache && this.redis) {
      const cached = await this.redis.get(cacheKey);
      if (cached) {
        const users = JSON.parse(cached);
        await this.storeUsers(collections.users, users);
        return users.length;
      }
    }

    // Query Salesforce - ONLY ACTIVE USERS
    const query = `
      SELECT Id, Username, Name, Email, ProfileId, UserRoleId,
             IsActive, CreatedDate, LastModifiedDate, LastLoginDate,
             UserType, Profile.Name
      FROM User
      WHERE IsActive = true
    `;

    const users = await this.queryWithPagination(query, orgId);

    // Cache raw data
    if (this.redis) {
      await this.redis.setEx(cacheKey, this.rawCacheTTL, JSON.stringify(users));
    }

    // Store to ArangoDB
    await this.storeUsers(collections.users, users);

    return users.length;
  }

  async storeUsers(collectionName, users) {
    const collection = this.db.collection(collectionName);
    await collection.truncate();

    if (users.length > 0) {
      const documents = users.map(u => ({
        _key: u.Id,
        ...u
      }));

      // Batch insert
      for (let i = 0; i < documents.length; i += this.BATCH_SIZE) {
        const batch = documents.slice(i, i + this.BATCH_SIZE);
        await collection.saveAll(batch);
      }
    }
  }

  /**
   * Ingest all profiles (including custom settings and permissions)
   */
  async ingestProfiles(orgId, collections, options) {
    const cacheKey = `sf:profiles:${orgId}`;

    if (!options.skipCache && this.redis) {
      const cached = await this.redis.get(cacheKey);
      if (cached) {
        const profiles = JSON.parse(cached);
        await this.storeProfiles(collections.profiles, profiles);
        return profiles.length;
      }
    }

    // Query Profile with minimal universal system permission fields
    // Using only fields guaranteed to exist in all Salesforce editions
    const query = `
      SELECT Id, Name, Description, UserLicenseId, CreatedDate,
             LastModifiedDate, UserType, UserLicense.Name,
             PermissionsViewAllData,
             PermissionsModifyAllData,
             PermissionsManageUsers,
             PermissionsApiEnabled,
             PermissionsModifyMetadata,
             PermissionsCustomizeApplication,
             PermissionsViewSetup,
             PermissionsEditTask,
             PermissionsEditEvent,
             PermissionsRunReports,
             PermissionsExportReport
      FROM Profile
    `;

    const profiles = await this.queryWithPagination(query, orgId);

    if (this.redis) {
      await this.redis.setEx(cacheKey, this.rawCacheTTL, JSON.stringify(profiles));
    }

    await this.storeProfiles(collections.profiles, profiles);
    return profiles.length;
  }

  async storeProfiles(collectionName, profiles) {
    const collection = this.db.collection(collectionName);
    await collection.truncate();

    if (profiles.length > 0) {
      const documents = profiles.map(p => ({
        _key: p.Id,
        ...p
      }));

      for (let i = 0; i < documents.length; i += this.BATCH_SIZE) {
        const batch = documents.slice(i, i + this.BATCH_SIZE);
        await collection.saveAll(batch);
      }
    }
  }

  /**
   * Ingest all permission sets
   */
  async ingestPermissionSets(orgId, collections, options) {
    const cacheKey = `sf:permission_sets:${orgId}`;

    if (!options.skipCache && this.redis) {
      const cached = await this.redis.get(cacheKey);
      if (cached) {
        const ps = JSON.parse(cached);
        await this.storePermissionSets(collections.permissionSets, ps);
        return ps.length;
      }
    }

    // Query PermissionSet with minimal universal system permission fields
    // Using only fields guaranteed to exist in all Salesforce editions
    const query = `
      SELECT Id, Name, Label, Description, Type, IsCustom,
             IsOwnedByProfile, ProfileId, LicenseId, CreatedDate,
             LastModifiedDate, NamespacePrefix, Profile.Name,
             PermissionsViewAllData,
             PermissionsModifyAllData,
             PermissionsManageUsers,
             PermissionsApiEnabled,
             PermissionsModifyMetadata,
             PermissionsCustomizeApplication,
             PermissionsViewSetup,
             PermissionsEditTask,
             PermissionsEditEvent,
             PermissionsRunReports,
             PermissionsExportReport
      FROM PermissionSet
    `;

    const permissionSets = await this.queryWithPagination(query, orgId);

    if (this.redis) {
      await this.redis.setEx(cacheKey, this.rawCacheTTL, JSON.stringify(permissionSets));
    }

    await this.storePermissionSets(collections.permissionSets, permissionSets);
    return permissionSets.length;
  }

  async storePermissionSets(collectionName, permissionSets) {
    const collection = this.db.collection(collectionName);
    await collection.truncate();

    if (permissionSets.length > 0) {
      const documents = permissionSets.map(ps => ({
        _key: ps.Id,
        ...ps
      }));

      for (let i = 0; i < documents.length; i += this.BATCH_SIZE) {
        const batch = documents.slice(i, i + this.BATCH_SIZE);
        await collection.saveAll(batch);
      }
    }
  }

  /**
   * Ingest all permission set groups
   */
  async ingestPermissionSetGroups(orgId, collections, options) {
    const cacheKey = `sf:permission_set_groups:${orgId}`;

    if (!options.skipCache && this.redis) {
      const cached = await this.redis.get(cacheKey);
      if (cached) {
        const psg = JSON.parse(cached);
        await this.storePermissionSetGroups(collections.permissionSetGroups, psg);
        return psg.length;
      }
    }

    const query = `
      SELECT Id, DeveloperName, MasterLabel, Description, Status,
             CreatedDate, LastModifiedDate
      FROM PermissionSetGroup
    `;

    const groups = await this.queryWithPagination(query, orgId);

    if (this.redis) {
      await this.redis.setEx(cacheKey, this.rawCacheTTL, JSON.stringify(groups));
    }

    await this.storePermissionSetGroups(collections.permissionSetGroups, groups);
    return groups.length;
  }

  async storePermissionSetGroups(collectionName, groups) {
    const collection = this.db.collection(collectionName);
    await collection.truncate();

    if (groups.length > 0) {
      const documents = groups.map(g => ({
        _key: g.Id,
        ...g
      }));

      for (let i = 0; i < documents.length; i += this.BATCH_SIZE) {
        const batch = documents.slice(i, i + this.BATCH_SIZE);
        await collection.saveAll(batch);
      }
    }
  }

  /**
   * Ingest Object Permissions WITH AUTOMATIC PAGINATION
   * This handles large datasets properly
   */
  async ingestObjectPermissions(orgId, collections, options) {
    const cacheKey = `sf:object_permissions:${orgId}`;

    if (!options.skipCache && this.redis) {
      const cached = await this.redis.get(cacheKey);
      if (cached) {
        const perms = JSON.parse(cached);
        await this.storeObjectPermissions(collections.objectPermissions, perms);
        return perms.length;
      }
    }

    const query = `
      SELECT Id, ParentId, SobjectType,
             PermissionsCreate, PermissionsRead, PermissionsEdit, PermissionsDelete,
             PermissionsViewAllRecords, PermissionsModifyAllRecords
      FROM ObjectPermissions
    `;

    // Use queryWithPagination helper
    const allRecords = await this.queryWithPagination(query, orgId);

    // Filter out managed package objects (pattern: namespace__ObjectName)
    const filteredRecords = allRecords.filter(op => {
      const sobject = op.SobjectType || '';

      // Check if SobjectType has managed package prefix (e.g., sma__Object, copado__Object)
      const hasManagedPrefix = /^[a-zA-Z][a-zA-Z0-9_]*__/.test(sobject);

      return !hasManagedPrefix; // Keep only non-managed objects
    });

    this.logger.info(`   🔍 Filtered managed packages: ${allRecords.length} → ${filteredRecords.length} object permissions`);

    if (this.redis) {
      await this.redis.setEx(cacheKey, this.rawCacheTTL, JSON.stringify(filteredRecords));
    }

    await this.storeObjectPermissions(collections.objectPermissions, filteredRecords);
    return filteredRecords.length;
  }

  async storeObjectPermissions(collectionName, permissions) {
    const collection = this.db.collection(collectionName);
    await collection.truncate();

    if (permissions.length > 0) {
      const documents = permissions.map((p, idx) => ({
        _key: p.Id || `objperm_${idx}`,
        ...p
      }));

      for (let i = 0; i < documents.length; i += this.BATCH_SIZE) {
        const batch = documents.slice(i, i + this.BATCH_SIZE);
        await collection.saveAll(batch);
      }
    }
  }

  /**
   * Ingest Field Permissions WITH AUTOMATIC PAGINATION
   * This handles large datasets properly
   */
  async ingestFieldPermissions(orgId, collections, options) {
    const cacheKey = `sf:field_permissions:${orgId}`;

    if (!options.skipCache && this.redis) {
      const cached = await this.redis.get(cacheKey);
      if (cached) {
        const perms = JSON.parse(cached);
        await this.storeFieldPermissions(collections.fieldPermissions, perms);
        return perms.length;
      }
    }

    const query = `
      SELECT Id, ParentId, SobjectType, Field,
             PermissionsRead, PermissionsEdit
      FROM FieldPermissions
    `;

    // Use queryWithPagination helper
    const allRecords = await this.queryWithPagination(query, orgId);

    // Filter out managed package fields (pattern: namespace__FieldName)
    // Managed packages have format: prefix__ where prefix starts with letter
    const filteredRecords = allRecords.filter(fp => {
      const field = fp.Field || '';
      const sobject = fp.SobjectType || '';

      // Check if Field contains managed package prefix (e.g., sma__Field, copado__Field)
      // Pattern: starts with letter, followed by chars/underscores, then double underscore
      const hasManagedPrefix = /^[a-zA-Z][a-zA-Z0-9_]*__/.test(field) || /^[a-zA-Z][a-zA-Z0-9_]*__/.test(sobject);

      return !hasManagedPrefix; // Keep only non-managed fields
    });

    this.logger.info(`   🔍 Filtered managed packages: ${allRecords.length} → ${filteredRecords.length} field permissions`);

    if (this.redis) {
      await this.redis.setEx(cacheKey, this.rawCacheTTL, JSON.stringify(filteredRecords));
    }

    await this.storeFieldPermissions(collections.fieldPermissions, filteredRecords);
    return filteredRecords.length;
  }

  async storeFieldPermissions(collectionName, permissions) {
    const collection = this.db.collection(collectionName);
    await collection.truncate();

    if (permissions.length > 0) {
      const documents = permissions.map((p, idx) => ({
        _key: p.Id || `fieldperm_${idx}`,
        ...p
      }));

      for (let i = 0; i < documents.length; i += this.BATCH_SIZE) {
        const batch = documents.slice(i, i + this.BATCH_SIZE);
        await collection.saveAll(batch);
      }
    }
  }

  /**
   * Ingest User/System Permissions from Profiles and Permission Sets
   * These are system-level permissions like ModifyAllData, ViewAllData, etc.
   */
  async ingestUserPermissions(orgId, collections, options) {
    // TODO: Query UserPermissions object or extract from Profile/PS metadata
    // For now, return 0 - will implement when needed
    return 0;
  }

  /**
   * Helper: Query with automatic pagination
   * Uses SalesforceService query which handles queryMore automatically
   */
  async queryWithPagination(query, orgId) {
    if (!this.orchestrator.salesforceService) {
      throw new Error('SalesforceService not available - ensure it is initialized before calling permission ingestion methods');
    }
    const { connection } = await this.orchestrator.salesforceService.getIntegrationToken(orgId);
    const conn = connection;

    // First query
    let result = await conn.query(query);
    const allRecords = result.records || [];

    // Loop through pages if needed
    while (!result.done && result.nextRecordsUrl) {
      this.logger.info(`   📄 Fetching next page (${allRecords.length} so far)...`);
      result = await conn.queryMore(result.nextRecordsUrl);
      allRecords.push(...(result.records || []));
    }

    this.logger.info(`   ✅ Total fetched: ${allRecords.length} records`);
    return allRecords;
  }

  /**
   * Normalize ObjectPermissions into Permission nodes
   * Converts raw ObjectPermissions records into normalized Permission nodes
   * Format: { _key: "Account:Read", type: "Permission", category: "Object", object: "Account", access: "Read" }
   */
  async normalizeObjectPermissions(orgId, collections) {
    this.logger.info('📦 Normalizing ObjectPermissions into Permission nodes...');

    // Read ObjectPermissions from document collection
    const objPermCollection = this.db.collection(collections.objectPermissions);
    const objPerms = await objPermCollection.all();
    const allObjPerms = await objPerms.all();

    const permissionNodes = new Map(); // Use Map to deduplicate

    for (const objPerm of allObjPerms) {
      const sobjectType = objPerm.SobjectType;

      if (!sobjectType) continue;

      // Create Permission nodes for each access type
      const accessTypes = [];
      if (objPerm.PermissionsRead) accessTypes.push('Read');
      if (objPerm.PermissionsCreate) accessTypes.push('Create');
      if (objPerm.PermissionsEdit) accessTypes.push('Edit');
      if (objPerm.PermissionsDelete) accessTypes.push('Delete');
      if (objPerm.PermissionsViewAllRecords) accessTypes.push('ViewAll');
      if (objPerm.PermissionsModifyAllRecords) accessTypes.push('ModifyAll');

      for (const access of accessTypes) {
        const permKey = `${sobjectType}:${access}`;

        if (!permissionNodes.has(permKey)) {
          permissionNodes.set(permKey, {
            _key: permKey,
            type: 'Permission',
            category: 'Object',
            object: sobjectType,
            access: access
          });
        }
      }
    }

    // Store Permission nodes in vertex collection
    const permissionsCollection = this.db.collection(collections.permissions);
    const permNodes = Array.from(permissionNodes.values());

    if (permNodes.length > 0) {
      this.logger.info(`   💾 Storing ${permNodes.length} unique Object Permission nodes...`);

      for (let i = 0; i < permNodes.length; i += this.BATCH_SIZE) {
        const batch = permNodes.slice(i, i + this.BATCH_SIZE);
        await permissionsCollection.saveAll(batch, { overwriteMode: 'update' });
      }
    }

    this.logger.info(`   ✅ Normalized ${allObjPerms.length} ObjectPermissions into ${permNodes.length} Permission nodes`);
    return permNodes.length;
  }

  /**
   * Normalize FieldPermissions into Permission nodes
   * Converts raw FieldPermissions records into normalized Permission nodes
   * Format: { _key: "Account.Name:Edit", type: "Permission", category: "Field", object: "Account", field: "Name", access: "Edit" }
   */
  async normalizeFieldPermissions(orgId, collections) {
    this.logger.info('📦 Normalizing FieldPermissions into Permission nodes...');

    // Read FieldPermissions from document collection
    const fieldPermCollection = this.db.collection(collections.fieldPermissions);
    const fieldPerms = await fieldPermCollection.all();
    const allFieldPerms = await fieldPerms.all();

    const permissionNodes = new Map(); // Use Map to deduplicate

    for (const fieldPerm of allFieldPerms) {
      const field = fieldPerm.Field; // Format: "Account.Name"

      if (!field || !field.includes('.')) continue;

      const [object, fieldName] = field.split('.');

      // Create Permission nodes for each access type
      const accessTypes = [];
      if (fieldPerm.PermissionsRead) accessTypes.push('Read');
      if (fieldPerm.PermissionsEdit) accessTypes.push('Edit');

      for (const access of accessTypes) {
        const permKey = `${object}.${fieldName}:${access}`;

        if (!permissionNodes.has(permKey)) {
          permissionNodes.set(permKey, {
            _key: permKey,
            type: 'Permission',
            category: 'Field',
            object: object,
            field: fieldName,
            access: access
          });
        }
      }
    }

    // Store Permission nodes in vertex collection
    const permissionsCollection = this.db.collection(collections.permissions);
    const permNodes = Array.from(permissionNodes.values());

    if (permNodes.length > 0) {
      this.logger.info(`   💾 Storing ${permNodes.length} unique Field Permission nodes...`);

      for (let i = 0; i < permNodes.length; i += this.BATCH_SIZE) {
        const batch = permNodes.slice(i, i + this.BATCH_SIZE);
        await permissionsCollection.saveAll(batch, { overwriteMode: 'update' });
      }
    }

    this.logger.info(`   ✅ Normalized ${allFieldPerms.length} FieldPermissions into ${permNodes.length} Permission nodes`);
    return permNodes.length;
  }

  /**
   * Create GRANTS edges from Profiles to Permission nodes
   * Links Profile nodes to their granted Permission nodes
   */
  async createProfileGrantsEdges(orgId, collections) {
    this.logger.info('🔗 Creating GRANTS edges from Profiles to Permissions...');

    // Build lookup map: PermissionSet Id → { ProfileId, IsOwnedByProfile }
    const permSetCollection = this.db.collection(collections.permissionSets);
    const permSetCursor = await permSetCollection.all();
    const allPermSets = await permSetCursor.all();

    const permSetMap = new Map();
    for (const ps of allPermSets) {
      permSetMap.set(ps.Id, {
        profileId: ps.ProfileId,
        isOwnedByProfile: ps.IsOwnedByProfile
      });
    }

    // Read ObjectPermissions and FieldPermissions
    const objPermCollection = this.db.collection(collections.objectPermissions);
    const objPerms = await objPermCollection.all();
    const allObjPerms = await objPerms.all();

    const fieldPermCollection = this.db.collection(collections.fieldPermissions);
    const fieldPerms = await fieldPermCollection.all();
    const allFieldPerms = await fieldPerms.all();

    const grantsCollection = this.db.collection(collections.grants);
    const edges = [];

    // Create GRANTS edges for Object permissions FROM PROFILES
    for (const objPerm of allObjPerms) {
      const parentId = objPerm.ParentId; // PermissionSet ID
      const sobjectType = objPerm.SobjectType;

      if (!parentId || !sobjectType) continue;

      // Check if this PermissionSet represents a Profile
      const permSetInfo = permSetMap.get(parentId);
      if (!permSetInfo || !permSetInfo.isOwnedByProfile) continue;

      const accessTypes = [];
      if (objPerm.PermissionsRead) accessTypes.push('Read');
      if (objPerm.PermissionsCreate) accessTypes.push('Create');
      if (objPerm.PermissionsEdit) accessTypes.push('Edit');
      if (objPerm.PermissionsDelete) accessTypes.push('Delete');
      if (objPerm.PermissionsViewAllRecords) accessTypes.push('ViewAll');
      if (objPerm.PermissionsModifyAllRecords) accessTypes.push('ModifyAll');

      for (const access of accessTypes) {
        const permKey = `${sobjectType}:${access}`;

        // Create edge from PROFILE (not PermissionSet) to Permission
        edges.push({
          _from: `${collections.profiles}/${permSetInfo.profileId}`,
          _to: `${collections.permissions}/${permKey}`,
          type: 'GRANTS',
          category: 'Object',
          permissionType: access
        });
      }
    }

    // Create GRANTS edges for Field permissions FROM PROFILES
    for (const fieldPerm of allFieldPerms) {
      const parentId = fieldPerm.ParentId; // PermissionSet ID
      const field = fieldPerm.Field; // Format: "Account.Name"

      if (!parentId || !field || !field.includes('.')) continue;

      // Check if this PermissionSet represents a Profile
      const permSetInfo = permSetMap.get(parentId);
      if (!permSetInfo || !permSetInfo.isOwnedByProfile) continue;

      const [object, fieldName] = field.split('.');

      const accessTypes = [];
      if (fieldPerm.PermissionsRead) accessTypes.push('Read');
      if (fieldPerm.PermissionsEdit) accessTypes.push('Edit');

      for (const access of accessTypes) {
        const permKey = `${object}.${fieldName}:${access}`;

        // Create edge from PROFILE (not PermissionSet) to Permission
        edges.push({
          _from: `${collections.profiles}/${permSetInfo.profileId}`,
          _to: `${collections.permissions}/${permKey}`,
          type: 'GRANTS',
          category: 'Field',
          permissionType: access
        });
      }
    }

    // Store GRANTS edges
    if (edges.length > 0) {
      this.logger.info(`   💾 Storing ${edges.length} Profile → Permission GRANTS edges...`);

      for (let i = 0; i < edges.length; i += this.BATCH_SIZE) {
        const batch = edges.slice(i, i + this.BATCH_SIZE);
        await grantsCollection.saveAll(batch);
      }
    }

    this.logger.info(`   ✅ Created ${edges.length} Profile GRANTS edges`);
    return edges.length;
  }

  /**
   * Create GRANTS edges from Permission Sets to Permission nodes
   * Links PermissionSet nodes to their granted Permission nodes
   */
  async createPermissionSetGrantsEdges(orgId, collections) {
    this.logger.info('🔗 Creating GRANTS edges from Permission Sets to Permissions...');

    // Build lookup map: PermissionSet Id → { ProfileId, IsOwnedByProfile }
    const permSetCollection = this.db.collection(collections.permissionSets);
    const permSetCursor = await permSetCollection.all();
    const allPermSets = await permSetCursor.all();

    const permSetMap = new Map();
    for (const ps of allPermSets) {
      permSetMap.set(ps.Id, {
        profileId: ps.ProfileId,
        isOwnedByProfile: ps.IsOwnedByProfile
      });
    }

    // Read ObjectPermissions and FieldPermissions
    const objPermCollection = this.db.collection(collections.objectPermissions);
    const objPerms = await objPermCollection.all();
    const allObjPerms = await objPerms.all();

    const fieldPermCollection = this.db.collection(collections.fieldPermissions);
    const fieldPerms = await fieldPermCollection.all();
    const allFieldPerms = await fieldPerms.all();

    const grantsCollection = this.db.collection(collections.grants);
    const edges = [];

    // Create GRANTS edges for Object permissions FROM STANDALONE PERMISSIONSETS
    for (const objPerm of allObjPerms) {
      const parentId = objPerm.ParentId; // PermissionSet ID
      const sobjectType = objPerm.SobjectType;

      if (!parentId || !sobjectType) continue;

      // Check if this is a STANDALONE PermissionSet (NOT owned by a Profile)
      const permSetInfo = permSetMap.get(parentId);
      if (!permSetInfo || permSetInfo.isOwnedByProfile) continue;

      const accessTypes = [];
      if (objPerm.PermissionsRead) accessTypes.push('Read');
      if (objPerm.PermissionsCreate) accessTypes.push('Create');
      if (objPerm.PermissionsEdit) accessTypes.push('Edit');
      if (objPerm.PermissionsDelete) accessTypes.push('Delete');
      if (objPerm.PermissionsViewAllRecords) accessTypes.push('ViewAll');
      if (objPerm.PermissionsModifyAllRecords) accessTypes.push('ModifyAll');

      for (const access of accessTypes) {
        const permKey = `${sobjectType}:${access}`;

        edges.push({
          _from: `${collections.permissionSets}/${parentId}`,
          _to: `${collections.permissions}/${permKey}`,
          type: 'GRANTS',
          category: 'Object',
          permissionType: access
        });
      }
    }

    // Create GRANTS edges for Field permissions FROM STANDALONE PERMISSIONSETS
    for (const fieldPerm of allFieldPerms) {
      const parentId = fieldPerm.ParentId; // PermissionSet ID
      const field = fieldPerm.Field; // Format: "Account.Name"

      if (!parentId || !field || !field.includes('.')) continue;

      // Check if this is a STANDALONE PermissionSet (NOT owned by a Profile)
      const permSetInfo = permSetMap.get(parentId);
      if (!permSetInfo || permSetInfo.isOwnedByProfile) continue;

      const [object, fieldName] = field.split('.');

      const accessTypes = [];
      if (fieldPerm.PermissionsRead) accessTypes.push('Read');
      if (fieldPerm.PermissionsEdit) accessTypes.push('Edit');

      for (const access of accessTypes) {
        const permKey = `${object}.${fieldName}:${access}`;

        edges.push({
          _from: `${collections.permissionSets}/${parentId}`,
          _to: `${collections.permissions}/${permKey}`,
          type: 'GRANTS',
          category: 'Field',
          permissionType: access
        });
      }
    }

    // Store GRANTS edges
    if (edges.length > 0) {
      this.logger.info(`   💾 Storing ${edges.length} PermissionSet → Permission GRANTS edges...`);

      for (let i = 0; i < edges.length; i += this.BATCH_SIZE) {
        const batch = edges.slice(i, i + this.BATCH_SIZE);
        await grantsCollection.saveAll(batch);
      }
    }

    this.logger.info(`   ✅ Created ${edges.length} PermissionSet GRANTS edges`);
    return edges.length;
  }

  /**
   * Build all graph edges
   */
  async buildGraphEdges(orgId, collections, options) {
    this.logger.info(`🔗 Building graph edges for org: ${orgId}`);
    let totalEdges = 0;

    try {
      // Edge 1: User → Profile
      this.logger.info('  📍 Building User → Profile edges...');
      const userProfileCount = await this.buildUserProfileEdges(orgId, collections);
      totalEdges += userProfileCount;
      this.logger.info(`     ✅ Created ${userProfileCount} User → Profile edges`);

      // Edge 2: User → Permission Set (from assignments)
      this.logger.info('  📍 Building User → Permission Set edges...');
      const userPsCount = await this.buildUserPsEdges(orgId, collections);
      totalEdges += userPsCount;
      this.logger.info(`     ✅ Created ${userPsCount} User → PS edges`);

      // Edge 3: User → PSG (from assignments)
      this.logger.info('  📍 Building User → PSG edges...');
      const userPsgCount = await this.buildUserPsgEdges(orgId, collections);
      totalEdges += userPsgCount;
      this.logger.info(`     ✅ Created ${userPsgCount} User → PSG edges`);

      // Edge 4: PSG → PS (group components)
      this.logger.info('  📍 Building PSG → PS edges...');
      const psgPsCount = await this.buildPsgPsEdges(orgId, collections);
      totalEdges += psgPsCount;
      this.logger.info(`     ✅ Created ${psgPsCount} PSG → PS edges`);

    // Edge 5: Profile → sObject (from object permissions)
    // TODO: Temporarily disabled - needs proper sObject document references
    // totalEdges += await this.buildProfileObjectEdges(orgId, collections);

    // Edge 6: PS → sObject (from object permissions)
    // TODO: Temporarily disabled - needs proper sObject document references
    // totalEdges += await this.buildPsObjectEdges(orgId, collections);

    // Edge 7: Profile → Field (from field permissions)
    // TODO: Temporarily disabled - needs proper field document references
    // totalEdges += await this.buildProfileFieldEdges(orgId, collections);

    // Edge 8: PS → Field (from field permissions)
    // TODO: Temporarily disabled - needs proper field document references
    // totalEdges += await this.buildPsFieldEdges(orgId, collections);

      this.logger.info(`🎉 Total graph edges created: ${totalEdges}`);
      return totalEdges;
    } catch (error) {
      this.logger.error(`❌ Error building graph edges:`, error.message);
      this.logger.error(error.stack);
      throw error;
    }
  }

  async buildUserProfileEdges(orgId, collections) {
    try {
      this.logger.info(`       Building edges into: ${collections.userHasProfile}`);
      const query = `
        FOR user IN ${collections.users}
          FILTER user.ProfileId != null
          INSERT {
            _from: CONCAT('${collections.users}/', user._key),
            _to: CONCAT('${collections.profiles}/', user.ProfileId)
          } INTO ${collections.userHasProfile}
      `;

      const result = await this.db.query(query);
      const count = result.extra?.stats?.writesExecuted || 0;
      this.logger.info(`       Executed query, wrote ${count} edges`);
      return count;
    } catch (error) {
      this.logger.error(`       ❌ Error building User → Profile edges:`, error.message);
      throw error;
    }
  }

  async buildUserPsEdges(orgId, collections) {
    // Query assignments
    const assignQuery = `
      SELECT Id, AssigneeId, PermissionSetId
      FROM PermissionSetAssignment
      WHERE PermissionSetId != null
    `;

    const assignments = await this.queryWithPagination(assignQuery, orgId);

    // Insert edges (filter out any with null/undefined values)
    const edges = assignments
      .filter(a => a.AssigneeId && a.PermissionSetId)
      .map(a => ({
        _from: `${collections.users}/${a.AssigneeId}`,
        _to: `${collections.permissionSets}/${a.PermissionSetId}`
      }));

    if (edges.length > 0) {
      const edgeCollection = this.db.collection(collections.userAssignedPs);
      await edgeCollection.truncate();

      for (let i = 0; i < edges.length; i += this.BATCH_SIZE) {
        const batch = edges.slice(i, i + this.BATCH_SIZE);
        await edgeCollection.saveAll(batch);
      }
    }

    return edges.length;
  }

  async buildUserPsgEdges(orgId, collections) {
    // Query PSG assignments
    const assignQuery = `
      SELECT Id, AssigneeId, PermissionSetGroupId
      FROM PermissionSetAssignment
      WHERE PermissionSetGroupId != null
    `;

    const assignments = await this.queryWithPagination(assignQuery, orgId);

    const edges = assignments
      .filter(a => a.AssigneeId && a.PermissionSetGroupId)
      .map(a => ({
        _from: `${collections.users}/${a.AssigneeId}`,
        _to: `${collections.permissionSetGroups}/${a.PermissionSetGroupId}`
      }));

    if (edges.length > 0) {
      const edgeCollection = this.db.collection(collections.userAssignedPsg);
      await edgeCollection.truncate();

      for (let i = 0; i < edges.length; i += this.BATCH_SIZE) {
        const batch = edges.slice(i, i + this.BATCH_SIZE);
        await edgeCollection.saveAll(batch);
      }
    }

    return edges.length;
  }

  async buildPsgPsEdges(orgId, collections) {
    // Query PSG components
    const compQuery = `
      SELECT Id, PermissionSetGroupId, PermissionSetId
      FROM PermissionSetGroupComponent
    `;

    const components = await this.queryWithPagination(compQuery, orgId);

    const edges = components
      .filter(c => c.PermissionSetGroupId && c.PermissionSetId)
      .map(c => ({
        _from: `${collections.permissionSetGroups}/${c.PermissionSetGroupId}`,
        _to: `${collections.permissionSets}/${c.PermissionSetId}`
      }));

    if (edges.length > 0) {
      const edgeCollection = this.db.collection(collections.psgContainsPs);
      await edgeCollection.truncate();

      for (let i = 0; i < edges.length; i += this.BATCH_SIZE) {
        const batch = edges.slice(i, i + this.BATCH_SIZE);
        await edgeCollection.saveAll(batch);
      }
    }

    return edges.length;
  }

  async buildProfileObjectEdges(orgId, collections) {
    // Create edges from Profile → SObject based on object_permissions
    const query = `
      FOR perm IN ${collections.objectPermissions}
        FOR profile IN ${collections.profiles}
          FILTER perm.ParentId == profile._key
          INSERT {
            _from: profile._id,
            _to: perm.SobjectType,
            permissionId: perm._key,
            create: perm.PermissionsCreate,
            read: perm.PermissionsRead,
            edit: perm.PermissionsEdit,
            delete: perm.PermissionsDelete,
            viewAll: perm.PermissionsViewAllRecords,
            modifyAll: perm.PermissionsModifyAllRecords
          } INTO ${collections.profileGrantsObject}
    `;

    const result = await this.db.query(query);
    return result.extra?.stats?.writesExecuted || 0;
  }

  async buildPsObjectEdges(orgId, collections) {
    const query = `
      FOR perm IN ${collections.objectPermissions}
        FOR ps IN ${collections.permissionSets}
          FILTER perm.ParentId == ps._key
          INSERT {
            _from: ps._id,
            _to: perm.SobjectType,
            permissionId: perm._key,
            create: perm.PermissionsCreate,
            read: perm.PermissionsRead,
            edit: perm.PermissionsEdit,
            delete: perm.PermissionsDelete,
            viewAll: perm.PermissionsViewAllRecords,
            modifyAll: perm.PermissionsModifyAllRecords
          } INTO ${collections.psGrantsObject}
    `;

    const result = await this.db.query(query);
    return result.extra?.stats?.writesExecuted || 0;
  }

  async buildProfileFieldEdges(orgId, collections) {
    const query = `
      FOR perm IN ${collections.fieldPermissions}
        FOR profile IN ${collections.profiles}
          FILTER perm.ParentId == profile._key
          INSERT {
            _from: profile._id,
            _to: CONCAT(perm.SobjectType, '.', perm.Field),
            permissionId: perm._key,
            sobjectType: perm.SobjectType,
            field: perm.Field,
            read: perm.PermissionsRead,
            edit: perm.PermissionsEdit
          } INTO ${collections.profileGrantsField}
    `;

    const result = await this.db.query(query);
    return result.extra?.stats?.writesExecuted || 0;
  }

  async buildPsFieldEdges(orgId, collections) {
    const query = `
      FOR perm IN ${collections.fieldPermissions}
        FOR ps IN ${collections.permissionSets}
          FILTER perm.ParentId == ps._key
          INSERT {
            _from: ps._id,
            _to: CONCAT(perm.SobjectType, '.', perm.Field),
            permissionId: perm._key,
            sobjectType: perm.SobjectType,
            field: perm.Field,
            read: perm.PermissionsRead,
            edit: perm.PermissionsEdit
          } INTO ${collections.psGrantsField}
    `;

    const result = await this.db.query(query);
    return result.extra?.stats?.writesExecuted || 0;
  }

  /**
   * Build capability graph for all users
   * Normalizes permissions into capability keys and stores in org_{orgId}_user_capabilities
   * Uses batching to avoid memory overflow with large datasets
   */
  async buildCapabilityGraph(orgId, collections, options = {}) {
    this.logger.info('📊 Building capability graph for all users...');

    try {
      // Initialize CapabilityGraphService
      const context = {
        db: this.db,
        redis: this.redis,
        orgId: orgId
      };

      const capService = new CapabilityGraphService(context);
      await capService.initialize();

      // First, count total users
      const countQuery = `
        RETURN LENGTH(${collections.users})
      `;
      const countCursor = await this.db.query(countQuery);
      const countResult = await countCursor.all();
      const totalUsers = countResult[0] || 0;

      this.logger.info(`   Total users to process: ${totalUsers}`);

      // Process users in batches
      // Batch query fetches only user metadata (profile, permission sets)
      // Permissions are fetched individually per user to avoid ERR_STRING_TOO_LONG
      const BATCH_SIZE = 100;
      let successCount = 0;
      let errorCount = 0;

      for (let offset = 0; offset < totalUsers; offset += BATCH_SIZE) {
        this.logger.info(`   Processing batch: users ${offset + 1}-${Math.min(offset + BATCH_SIZE, totalUsers)} of ${totalUsers}`);

        // Query batch of users with their profiles and permission sets
        // NOTE: Do NOT fetch actual permissions here - CapabilityGraphService handles traversal
        const usersQuery = `
          FOR user IN ${collections.users}
            LIMIT ${offset}, ${BATCH_SIZE}

            LET profile = FIRST(
              FOR p IN ${collections.profiles}
                FILTER p.Id == user.ProfileId
                RETURN p
            )

            LET assignedPS = (
              FOR edge IN ${collections.userAssignedPs}
                FILTER edge._from == CONCAT('${collections.users}/', user._key)
                LET ps = DOCUMENT(edge._to)
                RETURN ps
            )

            RETURN {
              userId: user.Id,
              profile: profile,
              permissionSets: assignedPS
            }
        `;

        const cursor = await this.db.query(usersQuery);
        const users = await cursor.all();

        // Build capability graph for each user in this batch
        for (const userData of users) {
          try {
            // Fetch this user's permissions individually (prevents ERR_STRING_TOO_LONG)
            const permsQuery = `
              LET profile = ${userData.profile ? `DOCUMENT('${collections.profiles}/${userData.profile._key}')` : 'null'}

              LET profilePermissions = (
                profile != null ? (
                  FOR perm IN OUTBOUND profile ${collections.grants}
                    RETURN perm
                ) : []
              )

              LET permSetPermissions = (
                FOR ps IN ${JSON.stringify(userData.permissionSets || [])}
                  FOR perm IN OUTBOUND CONCAT('${collections.permissionSets}/', ps._key) ${collections.grants}
                    RETURN perm
              )

              RETURN {
                profilePermissions: profilePermissions,
                permSetPermissions: permSetPermissions
              }
            `;

            const permsCursor = await this.db.query(permsQuery);
            const permsResult = await permsCursor.all();
            const perms = permsResult[0] || { profilePermissions: [], permSetPermissions: [] };

            // DEBUG: Log what we're getting from the query (ALWAYS LOG FOR DEBUGGING)
            this.logger.info(`   🔍 DEBUG User ${userData.userId}:`);
            this.logger.info(`      - Profile: ${userData.profile ? 'YES' : 'NO'}`);
            this.logger.info(`      - profilePermissions from query: ${perms.profilePermissions?.length || 0}`);
            this.logger.info(`      - permSetPermissions from query: ${perms.permSetPermissions?.length || 0}`);
            this.logger.info(`      - PermissionSets: ${userData.permissionSets?.length || 0}`);

            // Merge user metadata with permissions
            const completeUserData = {
              ...userData,
              profilePermissions: perms.profilePermissions,
              permSetPermissions: perms.permSetPermissions
            };

            await capService.buildUserCapabilityGraph(userData.userId, completeUserData);
            successCount++;
          } catch (error) {
            this.logger.warn(`   Failed to build capability graph for user ${userData.userId}:`, error.message);
            errorCount++;
          }
        }

        this.logger.info(`   Batch complete. Progress: ${successCount + errorCount}/${totalUsers} users processed (${successCount} success, ${errorCount} errors)`);
      }

      this.logger.info(`✅ Capability graph build complete: ${successCount} success, ${errorCount} errors`);

      return {
        totalUsers: totalUsers,
        successCount,
        errorCount,
        collectionName: `org_${orgId}_user_capabilities`
      };

    } catch (error) {
      this.logger.error('❌ Capability graph build failed:', error);
      throw error;
    }
  }

  /**
   * Run Phase 2 Analysis: Security audit, Jaccard similarity, affinity analysis, clustering
   * Aggregates results and caches in Redis audit:{orgId}:context for AI consumption
   */
  async runPhase2Analysis(orgId, collections, options = {}) {
    this.logger.info('📊 Running Phase 2 analysis and caching context...');

    try {
      const securityAuditService = this.orchestrator.permissionSecurityAuditService;
      if (!securityAuditService) {
        this.logger.warn('PermissionSecurityAuditService not available, skipping Phase 2 analysis');
        return { totalFindings: 0, clusterCount: 0 };
      }

      // Run Phase 2 analyses (ONLY security audit - skip slow Jaccard/affinity)
      this.logger.info('   Running security audit (ONLY - Jaccard/affinity skipped)...');
      const securityAudit = await securityAuditService.runSecurityAudit(orgId);

      // SKIP: Jaccard similarity (causes ArangoDB OOM crashes at 1.2GB per batch)
      // this.logger.info('   Running Jaccard similarity analysis...');
      // const jaccardResult = await securityAuditService.analyzeJaccardSimilarity(orgId);
      const jaccardResult = { similarities: [] };

      // SKIP: Permission affinity (14+ minutes on 16,233 permissions)
      // this.logger.info('   Running permission affinity analysis...');
      // const affinityResult = await securityAuditService.analyzePermissionAffinity(orgId);
      const affinityResult = { affinityPairs: [] };

      // SKIP: Affinity groups (depends on affinity analysis)
      // this.logger.info('   Forming affinity groups...');
      // const affinityGroups = await securityAuditService.analyzeAffinityGroups(affinityResult);
      const affinityGroups = [];

      // SKIP: User clustering (depends on Jaccard)
      // this.logger.info('   Clustering users...');
      // const clusteringResult = await securityAuditService.analyzeUserClustering(orgId, jaccardResult);
      const clusteringResult = { clusters: [] };

      // Query profile and user counts from ArangoDB
      const statsQuery = `
        LET totalUsers = COUNT(FOR u IN ${collections.users} RETURN 1)
        LET activeUsers = COUNT(FOR u IN ${collections.users} FILTER u.IsActive == true RETURN 1)
        LET totalProfiles = COUNT(FOR p IN ${collections.profiles} RETURN 1)
        LET standardProfiles = COUNT(FOR p IN ${collections.profiles} FILTER p.isStandardProfile == true RETURN 1)
        LET customProfiles = COUNT(FOR p IN ${collections.profiles} FILTER p.isStandardProfile != true RETURN 1)
        LET totalPermSets = COUNT(FOR ps IN ${collections.permissionSets} RETURN 1)
        LET totalPSGs = COUNT(FOR psg IN ${collections.permissionSetGroups} RETURN 1)

        RETURN {
          totalUsers,
          activeUsers,
          totalProfiles,
          standardProfiles,
          customProfiles,
          totalPermSets,
          totalPSGs
        }
      `;

      const statsCursor = await this.db.query(statsQuery);
      const stats = (await statsCursor.all())[0] || {};

      // Aggregate Phase 2 context
      const context = {
        orgId,
        orgName: options.orgName || 'Unknown',
        analysisTimestamp: new Date().toISOString(),
        version: '1.0',

        summary: {
          totalUsers: stats.totalUsers || 0,
          activeUsers: stats.activeUsers || 0,
          totalProfiles: stats.totalProfiles || 0,
          standardProfiles: stats.standardProfiles || 0,
          customProfiles: stats.customProfiles || 0,
          totalPermSets: stats.totalPermSets || 0,
          totalPSGs: stats.totalPSGs || 0
        },

        securityFindings: this.aggregateSecurityFindings(securityAudit.findings || []),
        clusters: clusteringResult.clusters || [],
        affinityGroups: affinityGroups || [],

        // Jaccard and affinity metadata
        jaccardMetadata: {
          totalUsers: jaccardResult.totalUsers || 0,
          totalComparisons: jaccardResult.totalComparisons || 0,
          highSimilarityPairs: jaccardResult.highSimilarityPairs || 0,
          threshold: jaccardResult.threshold || 0.7
        },

        affinityMetadata: {
          totalPermissions: affinityResult.totalPermissions || 0,
          totalPairs: affinityResult.totalPairs || 0,
          strongAffinityPairs: affinityResult.strongAffinityPairs || 0,
          threshold: affinityResult.threshold || 0.7
        }
      };

      // Cache in Redis Layer 5 (24-hour TTL)
      const cacheKey = `audit:${orgId}:context`;
      await this.redis.setEx(cacheKey, 86400, JSON.stringify(context));

      this.logger.info(`✅ Phase 2 analysis complete and cached in Redis (${cacheKey})`);
      this.logger.info(`   Total findings: ${securityAudit.summary?.totalFindings || 0}`);
      this.logger.info(`   Total clusters: ${(clusteringResult.clusters || []).length}`);
      this.logger.info(`   Total affinity groups: ${(affinityGroups || []).length}`);

      return {
        totalFindings: securityAudit.summary?.totalFindings || 0,
        clusterCount: (clusteringResult.clusters || []).length,
        affinityGroupCount: (affinityGroups || []).length
      };

    } catch (error) {
      this.logger.error('❌ Phase 2 analysis failed:', error);
      throw error;
    }
  }

  /**
   * Aggregate security findings by severity
   */
  aggregateSecurityFindings(findings) {
    const grouped = {
      critical: [],
      high: [],
      medium: [],
      low: []
    };

    (findings || []).forEach(finding => {
      const severity = (finding.severity || 'low').toLowerCase();
      if (grouped[severity]) {
        grouped[severity].push({
          type: finding.findingType || finding.type || 'unknown',
          userCount: finding.affectedUsers?.length || 0,
          profileIds: finding.affectedProfiles || [],
          impact: finding.description || finding.impact || ''
        });
      }
    });

    return grouped;
  }

  /**
   * Generate PS Brick/PSG Architecture using LLM analysis of HAVEN cached data
   * This is Step 11 of ingestion - runs AFTER permission data is in graph
   */
  async generatePSArchitecture(orgId, collections, options = {}) {
    this.logger.info('🤖 Generating PS Architecture with LLM analysis');

    try {
      // Get PermissionRecommendationService
      const permissionRecommendationService = this.orchestrator.permissionRecommendationService;
      if (!permissionRecommendationService) {
        this.logger.warn('PermissionRecommendationService not available, skipping PS architecture generation');
        return { psBricks: [], psgCompositions: [], migrationPlans: [] };
      }

      // Generate PS Architecture using LLM (reads from HAVEN cache)
      const psArchitecture = await permissionRecommendationService.generateConsolidationRecommendations(orgId);

      // Cache PS Architecture in Redis Layer 1
      await this.cachePSArchitecture(orgId, psArchitecture);

      // Store PS Architecture in ArangoDB for graph analysis
      await this.storePSArchitectureInGraph(orgId, psArchitecture, collections);

      this.logger.info(`✅ Generated ${psArchitecture.psBricks?.length || 0} PS Bricks and ${psArchitecture.psgCompositions?.length || 0} PSGs`);

      return psArchitecture;

    } catch (error) {
      this.logger.error('Failed to generate PS Architecture:', error);
      // Don't fail ingestion if PS generation fails
      return { psBricks: [], psgCompositions: [], migrationPlans: [] };
    }
  }

  /**
   * Cache PS Architecture in HAVEN Layer (Redis - Layer 5)
   * HAVEN = Redis cache for pre-computed analytics
   * Graph DB = ArangoDB for relationship analysis
   */
  async cachePSArchitecture(orgId, psArchitecture) {
    try {
      if (!this.orchestrator.cache) {
        this.logger.warn('Redis cache not available, skipping PS Architecture caching');
        return;
      }

      const cacheKey = `ps_architecture:${orgId}`;
      const ttl = 86400; // 24 hours - PS Architecture is relatively stable

      await this.orchestrator.cache.set(cacheKey, JSON.stringify(psArchitecture), ttl);
      this.logger.info(`✅ Cached PS Architecture in HAVEN (Redis) for org ${orgId}`);

    } catch (error) {
      this.logger.error('Failed to cache PS Architecture in HAVEN:', error);
    }
  }

  /**
   * Store PS Architecture in ArangoDB for graph-based analysis
   */
  async storePSArchitectureInGraph(orgId, psArchitecture, collections) {
    // Store PS Bricks as documents
    if (psArchitecture.psBricks && psArchitecture.psBricks.length > 0) {
      const psBricksCollection = `org_${orgId}_ps_bricks`;

      // Create collection if doesn't exist
      const collectionExists = await this.db.collection(psBricksCollection).exists();
      if (!collectionExists) {
        await this.db.createCollection(psBricksCollection);
      }

      // Clear old bricks
      await this.db.query(`FOR doc IN ${psBricksCollection} REMOVE doc IN ${psBricksCollection}`);

      // Insert new bricks
      const collection = this.db.collection(psBricksCollection);
      await collection.saveAll(psArchitecture.psBricks);

      this.logger.debug(`Stored ${psArchitecture.psBricks.length} PS Bricks in ${psBricksCollection}`);
    }

    // Store PSG Compositions as documents
    if (psArchitecture.psgCompositions && psArchitecture.psgCompositions.length > 0) {
      const psgCollection = `org_${orgId}_psg_compositions`;

      // Create collection if doesn't exist
      const collectionExists = await this.db.collection(psgCollection).exists();
      if (!collectionExists) {
        await this.db.createCollection(psgCollection);
      }

      // Clear old PSGs
      await this.db.query(`FOR doc IN ${psgCollection} REMOVE doc IN ${psgCollection}`);

      // Insert new PSGs
      const collection = this.db.collection(psgCollection);
      await collection.saveAll(psArchitecture.psgCompositions);

      this.logger.debug(`Stored ${psArchitecture.psgCompositions.length} PSGs in ${psgCollection}`);
    }
  }

  /**
   * Cache summary in Redis for quick access
   */
  async cacheSummary(orgId, stats) {
    if (!this.redis) return;

    const cacheKey = `permission:ingestion:summary:${orgId}`;
    await this.redis.setEx(cacheKey, this.graphCacheTTL, JSON.stringify(stats));
  }

  async healthCheck() {
    return {
      service: this.serviceName,
      initialized: this.initialized,
      havenLayerAvailable: !!this.db,
      salesforceAvailable: !!this.orchestrator.salesforceService
    };
  }

  /**
   * Run scheduled ingestion for all orgs
   * Called by BackgroundServiceManager on a daily schedule
   */
  async runScheduledIngestion() {
    this.logger.info('🕐 Running scheduled permission ingestion');

    try {
      // Get all active orgs from org registry
      const orgRegistry = this.orchestrator.orgRegistry;
      if (!orgRegistry) {
        this.logger.warn('OrgRegistry not available, skipping scheduled ingestion');
        return;
      }

      const orgsData = await orgRegistry.getAllOrgs();
      const activeOrgs = orgsData?.inbound || [];

      if (!activeOrgs || activeOrgs.length === 0) {
        this.logger.info('No active organizations found for ingestion');
        return;
      }

      this.logger.info(`Running permission ingestion for ${activeOrgs.length} organizations`);

      // Run ingestion for each org (sequentially to avoid overloading APIs)
      const results = [];
      for (const org of activeOrgs) {
        try {
          // Check if Phase 2 cache already exists and is fresh
          const cacheKey = `audit:${org.orgId}:context`;
          const cached = await this.redis.get(cacheKey);
          const cacheTTL = await this.redis.ttl(cacheKey);

          if (cached && cacheTTL > 3600) {
            // Cache exists and has >1 hour remaining - skip ingestion
            this.logger.info(`Skipping org ${org.orgId} - cache fresh (TTL: ${cacheTTL}s)`);
            results.push({
              orgId: org.orgId,
              success: true,
              skipped: true,
              reason: 'Cache fresh'
            });
            continue;
          }

          this.logger.info(`Ingesting permissions for org: ${org.orgId} (${org.name})`);

          const result = await this.ingestPermissions(org.orgId, {
            fullRefresh: false, // Incremental by default
            scheduledRun: true
          });

          results.push({
            orgId: org.orgId,
            success: true,
            stats: result
          });

          this.logger.info(`✅ Completed ingestion for org: ${org.orgId}`);

        } catch (error) {
          this.logger.error(`Failed to ingest permissions for org ${org.orgId}:`, error);
          results.push({
            orgId: org.orgId,
            success: false,
            error: error.message
          });
        }
      }

      const successCount = results.filter(r => r.success).length;
      this.logger.info(`✅ Scheduled ingestion completed: ${successCount}/${activeOrgs.length} orgs successful`);

      return {
        success: true,
        totalOrgs: activeOrgs.length,
        successfulOrgs: successCount,
        results
      };

    } catch (error) {
      this.logger.error('Scheduled ingestion failed:', error);
      throw error;
    }
  }
}
