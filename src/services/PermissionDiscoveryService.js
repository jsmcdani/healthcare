/**
 * PermissionDiscoveryService
 *
 * Ingests all permission data from Salesforce into Haven Layer (ArangoDB).
 * This is the foundational service that must run BEFORE normalization and analysis.
 *
 * Pattern: Follows MetadataIngestionService approach
 * - Fetch all permission-related data from Salesforce
 * - Store to ArangoDB document collections (Layer 5 - Haven Layer)
 * - Build basic graph edges (user→profile, user→PS, PSG→PS)
 * - Generate lightweight summary
 * - Cache summary in Redis (Layer 1 - Business Service Cache)
 *
 * Cache Strategy:
 * - Layer 0 (Redis): Raw Salesforce API responses (sf:users:${orgId}, sf:profiles:${orgId})
 * - Layer 5 (ArangoDB): Document collections + Graph edges (Haven Layer)
 * - Layer 1 (Redis): Business Service summary (permission:discovery:${orgId})
 */

export default class PermissionDiscoveryService {
    constructor() {
        this.orchestrator = null; // Will be set by orchestrator
        this.salesforceService = null; // Will be set via setSalesforceService
        this.initialized = false;
        this.db = null;

        // Cache TTL
        this.rawCacheTTL = 3600; // 1 hour for raw data
        this.businessCacheTTL = 7200; // 2 hours for business service

        // Collection name templates (per-org)
        this.documentCollections = {
            users: (orgId) => `org_${orgId}_users`,
            profiles: (orgId) => `org_${orgId}_profiles`,
            permissionSets: (orgId) => `org_${orgId}_permission_sets`,
            permissionSetGroups: (orgId) => `org_${orgId}_permission_set_groups`,
            psgComponents: (orgId) => `org_${orgId}_psg_components`,
            psAssignments: (orgId) => `org_${orgId}_ps_assignments`,
            objectPermissions: (orgId) => `org_${orgId}_object_permissions`,
            fieldPermissions: (orgId) => `org_${orgId}_field_permissions`
        };

        // Edge collection name templates
        this.edgeCollections = {
            hasProfile: (orgId) => `org_${orgId}_e_has_profile`,
            profileContainer: (orgId) => `org_${orgId}_e_profile_container`,
            assignedPs: (orgId) => `org_${orgId}_e_assigned_ps`,
            assignedPsg: (orgId) => `org_${orgId}_e_assigned_psg`,
            groupIncludes: (orgId) => `org_${orgId}_e_group_includes`
        };
    }

    setSalesforceService(salesforceService) {
        this.salesforceService = salesforceService;
    }

    /**
     * Initialize collections for an org (called before first use)
     */
    async initializeCollections(orgId) {
        if (!this.db) {
            this.db = this.orchestrator.arango.db;
        }

        // Create document collections
        for (const [name, getCollectionName] of Object.entries(this.documentCollections)) {
            const collectionName = getCollectionName(orgId);
            const collection = this.db.collection(collectionName);
            const exists = await collection.exists();
            if (!exists) {
                await collection.create();
                console.log(`✅ Created collection: ${collectionName}`);
            }
        }

        // Create edge collections
        for (const [name, getCollectionName] of Object.entries(this.edgeCollections)) {
            const collectionName = getCollectionName(orgId);
            const collection = this.db.collection(collectionName);
            const exists = await collection.exists();
            if (!exists) {
                await this.db.createEdgeCollection(collectionName);
                console.log(`✅ Created edge collection: ${collectionName}`);
            }
        }

        return true;
    }

    /**
     * Store all fetched data to ArangoDB document collections (Layer 5)
     */
    async storeToHavenLayer(data) {
        const { users, profiles, permissionSets, permissionSetGroups, assignments, objectPermissions, fieldPermissions } = data;

        // Store users
        const usersCollection = this.db.collection(this.documentCollections.users(this.orgId));
        await usersCollection.truncate(); // Clear existing
        if (users.length > 0) {
            await usersCollection.saveAll(users.map(u => ({ _key: u.Id, ...u })));
        }

        // Store profiles
        const profilesCollection = this.db.collection(this.documentCollections.profiles(this.orgId));
        await profilesCollection.truncate();
        if (profiles.length > 0) {
            await profilesCollection.saveAll(profiles.map(p => ({ _key: p.Id, ...p })));
        }

        // Store permission sets
        const psCollection = this.db.collection(this.documentCollections.permissionSets(this.orgId));
        await psCollection.truncate();
        if (permissionSets.length > 0) {
            await psCollection.saveAll(permissionSets.map(ps => ({ _key: ps.Id, ...ps })));
        }

        // Store permission set groups
        const psgCollection = this.db.collection(this.documentCollections.permissionSetGroups(this.orgId));
        await psgCollection.truncate();
        if (permissionSetGroups.length > 0) {
            await psgCollection.saveAll(permissionSetGroups.map(psg => ({ _key: psg.Id, ...psg })));
        }

        // Store PSG components
        const psgComponentsCollection = this.db.collection(this.documentCollections.psgComponents(this.orgId));
        await psgComponentsCollection.truncate();
        const psgComponents = [];
        permissionSetGroups.forEach(psg => {
            if (psg.permissionSets && Array.isArray(psg.permissionSets)) {
                psg.permissionSets.forEach(ps => {
                    psgComponents.push({
                        _key: `${psg.Id}_${ps.id}`,
                        psgId: psg.Id,
                        psId: ps.id
                    });
                });
            }
        });
        if (psgComponents.length > 0) {
            await psgComponentsCollection.saveAll(psgComponents);
        }

        // Store assignments
        const assignmentsCollection = this.db.collection(this.documentCollections.psAssignments(this.orgId));
        await assignmentsCollection.truncate();
        if (assignments.length > 0) {
            await assignmentsCollection.saveAll(assignments.map(a => ({ _key: a.Id, ...a })));
        }

        // Store object permissions
        const objPermsCollection = this.db.collection(this.documentCollections.objectPermissions(this.orgId));
        await objPermsCollection.truncate();
        if (objectPermissions.length > 0) {
            await objPermsCollection.saveAll(objectPermissions.map(op => ({ _key: op.Id, ...op })));
        }

        // Store field permissions
        const fieldPermsCollection = this.db.collection(this.documentCollections.fieldPermissions(this.orgId));
        await fieldPermsCollection.truncate();
        if (fieldPermissions.length > 0) {
            await fieldPermsCollection.saveAll(fieldPermissions.map(fp => ({ _key: fp.Id, ...fp })));
        }
    }

    /**
     * Build basic graph edges from the stored documents
     */
    async buildBasicGraphEdges(data) {
        const { users, profiles, permissionSets, permissionSetGroups, assignments } = data;

        // Clear existing edges
        const hasProfileCollection = this.db.collection(this.edgeCollections.hasProfile(this.orgId));
        await hasProfileCollection.truncate();

        const profileContainerCollection = this.db.collection(this.edgeCollections.profileContainer(this.orgId));
        await profileContainerCollection.truncate();

        const assignedPsCollection = this.db.collection(this.edgeCollections.assignedPs(this.orgId));
        await assignedPsCollection.truncate();

        const assignedPsgCollection = this.db.collection(this.edgeCollections.assignedPsg(this.orgId));
        await assignedPsgCollection.truncate();

        const groupIncludesCollection = this.db.collection(this.edgeCollections.groupIncludes(this.orgId));
        await groupIncludesCollection.truncate();

        // Build user → profile edges
        const hasProfileEdges = users.map(u => ({
            _from: `${this.documentCollections.users(this.orgId)}/${u.Id}`,
            _to: `${this.documentCollections.profiles(this.orgId)}/${u.ProfileId}`
        }));
        if (hasProfileEdges.length > 0) {
            await hasProfileCollection.saveAll(hasProfileEdges);
        }

        // Build profile → container PS edges (profile-owned permission sets)
        const profilePSMap = {};
        permissionSets.forEach(ps => {
            if (ps.IsOwnedByProfile && ps.ProfileId) {
                profilePSMap[ps.ProfileId] = ps.Id;
            }
        });
        const profileContainerEdges = Object.entries(profilePSMap).map(([profileId, psId]) => ({
            _from: `${this.documentCollections.profiles(this.orgId)}/${profileId}`,
            _to: `${this.documentCollections.permissionSets(this.orgId)}/${psId}`
        }));
        if (profileContainerEdges.length > 0) {
            await profileContainerCollection.saveAll(profileContainerEdges);
        }

        // Build user → PS and user → PSG edges from assignments
        const psEdges = [];
        const psgEdges = [];
        assignments.forEach(a => {
            if (a.PermissionSetId) {
                // Check if it's a PS or PSG by looking at our data
                const isPS = permissionSets.some(ps => ps.Id === a.PermissionSetId);
                const isPSG = permissionSetGroups.some(psg => psg.Id === a.PermissionSetId);

                if (isPS) {
                    psEdges.push({
                        _from: `${this.documentCollections.users(this.orgId)}/${a.AssigneeId}`,
                        _to: `${this.documentCollections.permissionSets(this.orgId)}/${a.PermissionSetId}`,
                        assignmentId: a.Id
                    });
                } else if (isPSG) {
                    psgEdges.push({
                        _from: `${this.documentCollections.users(this.orgId)}/${a.AssigneeId}`,
                        _to: `${this.documentCollections.permissionSetGroups(this.orgId)}/${a.PermissionSetId}`,
                        assignmentId: a.Id
                    });
                }
            }
        });
        if (psEdges.length > 0) {
            await assignedPsCollection.saveAll(psEdges);
        }
        if (psgEdges.length > 0) {
            await assignedPsgCollection.saveAll(psgEdges);
        }

        // Build PSG → PS edges (group includes permission set)
        const groupIncludesEdges = [];
        permissionSetGroups.forEach(psg => {
            if (psg.permissionSets && Array.isArray(psg.permissionSets)) {
                psg.permissionSets.forEach(ps => {
                    groupIncludesEdges.push({
                        _from: `${this.documentCollections.permissionSetGroups(this.orgId)}/${psg.Id}`,
                        _to: `${this.documentCollections.permissionSets(this.orgId)}/${ps.id}`
                    });
                });
            }
        });
        if (groupIncludesEdges.length > 0) {
            await groupIncludesCollection.saveAll(groupIncludesEdges);
        }
    }

    /**
     * Generate lightweight summary for business service cache
     */
    generateSummary(data) {
        const { users, profiles, permissionSets, permissionSetGroups, assignments, objectPermissions, fieldPermissions, startTime } = data;

        // Profile breakdown
        const profileCounts = {};
        users.forEach(u => {
            profileCounts[u.ProfileId] = (profileCounts[u.ProfileId] || 0) + 1;
        });
        const profileMap = {};
        profiles.forEach(p => {
            profileMap[p.Id] = p;
        });
        const profileBreakdown = Object.entries(profileCounts).map(([profileId, count]) => ({
            profileId,
            profileName: profileMap[profileId]?.Name || 'Unknown',
            userCount: count
        })).sort((a, b) => b.userCount - a.userCount);

        // Permission set usage
        const psUsage = {};
        assignments.forEach(a => {
            psUsage[a.PermissionSetId] = (psUsage[a.PermissionSetId] || 0) + 1;
        });
        const psMap = {};
        permissionSets.forEach(ps => {
            psMap[ps.Id] = ps;
        });
        const permissionSetUsage = Object.entries(psUsage)
            .map(([psId, count]) => ({
                permissionSetId: psId,
                permissionSetName: psMap[psId]?.Name || psMap[psId]?.Label || 'Unknown',
                assignmentCount: count
            }))
            .sort((a, b) => b.assignmentCount - a.assignmentCount)
            .slice(0, 20);

        return {
            orgId: this.orgId,
            discoveredAt: new Date().toISOString(),
            duration: Date.now() - startTime,
            counts: {
                users: users.length,
                profiles: profiles.length,
                permissionSets: permissionSets.length,
                permissionSetGroups: permissionSetGroups.length,
                assignments: assignments.length,
                objectPermissions: objectPermissions.length,
                fieldPermissions: fieldPermissions.length
            },
            profileBreakdown,
            permissionSetUsage,
            topProfiles: profileBreakdown.slice(0, 10)
        };
    }

    /**
     * Main entry point: Discover all permissions for an org
     * @param {String} orgId - Organization ID
     * @param {Object} options - Discovery options
     * @returns {Object} - Discovery summary
     */
    async discoverAllPermissions(orgId, options = {}) {
        // Get context for this request
        this.db = this.orchestrator.arango.db;
        this.redis = this.orchestrator.redisClient;
        this.orgId = orgId;

        // Create context for this request
        const context = { db: this.db, redis: this.redis, orgId: this.orgId };

        // Cache keys
        this.rawUsersKey = `sf:users:${orgId}`;
        this.rawProfilesKey = `sf:profiles:${orgId}`;
        this.rawPermSetsKey = `sf:permissionsets:${orgId}`;
        this.rawPSGroupsKey = `sf:permissionsetgroups:${orgId}`;
        this.rawAssignmentsKey = `sf:permissionsetassignments:${orgId}`;
        this.rawObjectPermsKey = `sf:objectpermissions:${orgId}`;
        this.rawFieldPermsKey = `sf:fieldpermissions:${orgId}`;
        this.businessServiceKey = `permission:discovery:${orgId}`;

        try {
            console.log(`🔍 Starting permission discovery for org ${orgId}...`);
            const startTime = Date.now();

            // Check business service cache first
            if (!options.skipCache) {
                const cached = await this.getFromBusinessCache();
                if (cached) {
                    console.log(`✅ Using cached permission discovery (${Date.now() - startTime}ms)`);
                    return cached;
                }
            }

            // Initialize ArangoDB collections for this org
            await this.initializeCollections(orgId);

            // Step 1: Fetch all users
            console.log('📥 Fetching all users...');
            const users = await this.fetchAllUsers(options.skipCache);
            console.log(`   ✅ Fetched ${users.length} users`);

            // Step 2: Fetch all profiles with details
            console.log('📥 Fetching all profiles...');
            const profiles = await this.fetchAllProfiles(options.skipCache);
            console.log(`   ✅ Fetched ${profiles.length} profiles`);

            // Step 3: Fetch all permission sets
            console.log('📥 Fetching all permission sets...');
            const permissionSets = await this.fetchAllPermissionSets(options.skipCache);
            console.log(`   ✅ Fetched ${permissionSets.length} permission sets`);

            // Step 4: Fetch all permission set groups
            console.log('📥 Fetching all permission set groups...');
            const permissionSetGroups = await this.fetchAllPermissionSetGroups(options.skipCache);
            console.log(`   ✅ Fetched ${permissionSetGroups.length} permission set groups`);

            // Step 5: Fetch all assignments
            console.log('📥 Fetching all permission set assignments...');
            const assignments = await this.fetchAllAssignments(options.skipCache);
            console.log(`   ✅ Fetched ${assignments.length} assignments`);

            // Step 6: Fetch all object permissions
            console.log('📥 Fetching all object permissions...');
            const objectPermissions = await this.fetchAllObjectPermissions(options.skipCache);
            console.log(`   ✅ Fetched ${objectPermissions.length} object permissions`);

            // Step 7: Fetch all field permissions
            console.log('📥 Fetching all field permissions...');
            const fieldPermissions = await this.fetchAllFieldPermissions(options.skipCache);
            console.log(`   ✅ Fetched ${fieldPermissions.length} field permissions`);

            // Step 8: Store to Layer 5 (ArangoDB Haven Layer)
            console.log('💾 Storing to Haven Layer (ArangoDB)...');
            await this.storeToHavenLayer({
                users,
                profiles,
                permissionSets,
                permissionSetGroups,
                assignments,
                objectPermissions,
                fieldPermissions
            });
            console.log('   ✅ Stored to document collections');

            // Step 9: Build basic graph edges
            console.log('🔗 Building graph edges...');
            await this.buildBasicGraphEdges({
                users,
                profiles,
                permissionSets,
                permissionSetGroups,
                assignments
            });
            console.log('   ✅ Built graph edges');

            // Step 10: Generate lightweight summary for Layer 1 cache
            console.log('📊 Generating summary...');
            const summary = this.generateSummary({
                users,
                profiles,
                permissionSets,
                permissionSetGroups,
                assignments,
                objectPermissions,
                fieldPermissions,
                startTime
            });

            // Step 11: Cache the summary (business service cache)
            await this.cacheBusinessService(summary);

            console.log(`✅ Permission discovery completed in ${summary.duration}ms`);
            return summary;

        } catch (error) {
            console.error('❌ Permission discovery failed:', error);
            throw error;
        }
    }

    /**
     * Fetch all users from Salesforce
     */
    async fetchAllUsers(skipCache = false) {
        if (!skipCache) {
            const cached = await this.redis.get(this.rawUsersKey);
            if (cached) {
                return JSON.parse(cached);
            }
        }

        const query = `
            SELECT Id, Name, Email, Username, ProfileId, UserType, IsActive,
                   CreatedDate, LastLoginDate, LastModifiedDate
            FROM User
            WHERE IsActive = true
        `;

        const result = await this.salesforceService.query(query, { orgId: this.orgId });
        const users = result.records;

        // Cache raw data
        await this.redis.setEx(this.rawUsersKey, this.rawCacheTTL, JSON.stringify(users));

        return users;
    }

    /**
     * Fetch all profiles with basic info
     */
    async fetchAllProfiles(skipCache = false) {
        if (!skipCache) {
            const cached = await this.redis.get(this.rawProfilesKey);
            if (cached) {
                return JSON.parse(cached);
            }
        }

        // Query only basic Profile fields that exist in all orgs
        const query = `
            SELECT Id, Name, UserLicenseId, UserLicense.Name
            FROM Profile
        `;

        const result = await this.salesforceService.query(query, { orgId: this.orgId });
        const profiles = result.records;

        // Cache raw data
        await this.redis.setEx(this.rawProfilesKey, this.rawCacheTTL, JSON.stringify(profiles));

        return profiles;
    }

    /**
     * Fetch all permission sets with basic info
     */
    async fetchAllPermissionSets(skipCache = false) {
        if (!skipCache) {
            const cached = await this.redis.get(this.rawPermSetsKey);
            if (cached) {
                return JSON.parse(cached);
            }
        }

        // Query only basic PermissionSet fields that exist in all orgs
        const query = `
            SELECT Id, Name, Label, Description, IsOwnedByProfile, ProfileId
            FROM PermissionSet
            WHERE IsCustom = true OR IsOwnedByProfile = false
        `;

        const result = await this.salesforceService.query(query, { orgId: this.orgId });
        const permissionSets = result.records;

        // Cache raw data
        await this.redis.setEx(this.rawPermSetsKey, this.rawCacheTTL, JSON.stringify(permissionSets));

        return permissionSets;
    }

    /**
     * Fetch all permission set groups
     */
    async fetchAllPermissionSetGroups(skipCache = false) {
        if (!skipCache) {
            const cached = await this.redis.get(this.rawPSGroupsKey);
            if (cached) {
                return JSON.parse(cached);
            }
        }

        // Fetch PSGs
        const query = `
            SELECT Id, DeveloperName, MasterLabel, Description, Status
            FROM PermissionSetGroup
        `;

        const result = await this.salesforceService.query(query, { orgId: this.orgId });
        const groups = result.records;

        // For each PSG, fetch its constituent permission sets
        for (const group of groups) {
            const psQuery = `
                SELECT PermissionSetId, PermissionSet.Name, PermissionSet.Label
                FROM PermissionSetGroupComponent
                WHERE PermissionSetGroupId = '${group.Id}'
            `;
            const componentResult = await this.salesforceService.query(psQuery, { orgId: this.orgId });
            const components = componentResult.records;
            group.permissionSets = components.map(c => ({
                id: c.PermissionSetId,
                name: c.PermissionSet?.Name,
                label: c.PermissionSet?.Label
            }));
        }

        // Cache raw data
        await this.redis.setEx(this.rawPSGroupsKey, this.rawCacheTTL, JSON.stringify(groups));

        return groups;
    }

    /**
     * Fetch all permission set assignments
     */
    async fetchAllAssignments(skipCache = false) {
        if (!skipCache) {
            const cached = await this.redis.get(this.rawAssignmentsKey);
            if (cached) {
                return JSON.parse(cached);
            }
        }

        const query = `
            SELECT Id, AssigneeId, PermissionSetId, PermissionSetGroupId,
                   PermissionSet.Name, PermissionSet.Label,
                   PermissionSetGroup.DeveloperName
            FROM PermissionSetAssignment
        `;

        const result = await this.salesforceService.query(query, { orgId: this.orgId });
        const assignments = result.records;

        // Cache raw data
        await this.redis.setEx(this.rawAssignmentsKey, this.rawCacheTTL, JSON.stringify(assignments));

        return assignments;
    }

    /**
     * Fetch all object permissions (using queryMore to get ALL records)
     */
    async fetchAllObjectPermissions(skipCache = false) {
        if (!skipCache) {
            const cached = await this.redis.get(this.rawObjectPermsKey);
            if (cached) {
                return JSON.parse(cached);
            }
        }

        const query = `
            SELECT Id, ParentId, SobjectType,
                   PermissionsCreate, PermissionsRead, PermissionsEdit, PermissionsDelete,
                   PermissionsViewAllRecords, PermissionsModifyAllRecords
            FROM ObjectPermissions
        `;

        // Use queryMore to fetch ALL records (handles pagination)
        const allRecords = [];
        let result = await this.salesforceService.query(query, { orgId: this.orgId });
        allRecords.push(...result.records);

        console.log(`   First batch: ${result.records.length} records, done=${result.done}`);
        console.log(`   Result keys: ${Object.keys(result).join(', ')}`);

        // Keep fetching until done is true
        while (!result.done) {
            console.log(`   Fetching more... nextRecordsUrl=${result.nextRecordsUrl}`);
            result = await this.salesforceService.queryMore(result.nextRecordsUrl, { orgId: this.orgId });
            allRecords.push(...result.records);
            console.log(`   Got ${result.records.length} more records, total now: ${allRecords.length}`);
        }

        console.log(`   ✅ Fetched ${allRecords.length} object permissions (used queryMore)`);

        // Cache raw data
        await this.redis.setEx(this.rawObjectPermsKey, this.rawCacheTTL, JSON.stringify(allRecords));

        return allRecords;
    }

    /**
     * Fetch all field permissions (using queryMore to get ALL records)
     */
    async fetchAllFieldPermissions(skipCache = false) {
        if (!skipCache) {
            const cached = await this.redis.get(this.rawFieldPermsKey);
            if (cached) {
                return JSON.parse(cached);
            }
        }

        const query = `
            SELECT Id, ParentId, SobjectType, Field,
                   PermissionsRead, PermissionsEdit
            FROM FieldPermissions
        `;

        // Use queryMore to fetch ALL records (handles pagination)
        const allRecords = [];
        let result = await this.salesforceService.query(query, { orgId: this.orgId });
        allRecords.push(...result.records);

        // Keep fetching until done is true
        while (!result.done) {
            result = await this.salesforceService.queryMore(result.nextRecordsUrl, { orgId: this.orgId });
            allRecords.push(...result.records);
        }

        console.log(`   ✅ Fetched ${allRecords.length} field permissions (used queryMore)`);

        // Cache raw data
        await this.redis.setEx(this.rawFieldPermsKey, this.rawCacheTTL, JSON.stringify(allRecords));

        return allRecords;
    }

    /**
     * Cache business service summary
     */
    async cacheBusinessService(summary) {
        await this.redis.setEx(
            this.businessServiceKey,
            this.businessCacheTTL,
            JSON.stringify(summary)
        );
    }

    /**
     * Get from business service cache
     */
    async getFromBusinessCache() {
        const cached = await this.redis.get(this.businessServiceKey);
        if (cached) {
            return JSON.parse(cached);
        }
        return null;
    }

    /**
     * Invalidate all caches for this org
     */
    async invalidateCaches() {
        await this.redis.del(this.rawUsersKey);
        await this.redis.del(this.rawProfilesKey);
        await this.redis.del(this.rawPermSetsKey);
        await this.redis.del(this.rawPSGroupsKey);
        await this.redis.del(this.rawAssignmentsKey);
        await this.redis.del(this.rawObjectPermsKey);
        await this.redis.del(this.rawFieldPermsKey);
        await this.redis.del(this.businessServiceKey);
        console.log('✅ Permission discovery caches invalidated');
    }
}
