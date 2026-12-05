/**
 * PermissionNormalizationService
 *
 * Transforms raw Salesforce permission data into normalized capability model.
 * This is a batch service that runs AFTER PermissionDiscoveryService.
 *
 * Responsibilities:
 * 1. Generate atomic capability records from object/field/system permissions
 * 2. Create ps_grants_capability edges (Permission Set → Capability)
 * 3. Materialize user_effective_capability (aggregated view)
 *
 * Capability Key Format:
 * - Object: obj:{SObjectType}:CRUD:{C,R,U,D} or obj:{SObjectType}:ALL:{VA,MA}
 * - Field: fls:{SObjectType}.{Field}:{R,E}
 * - System: sys:{PermissionName}:true
 *
 * Called by: PermissionSetAnalysisService (on-demand or scheduled)
 */

export default class PermissionNormalizationService {
    constructor(context) {
        this.db = context.db;
        this.redis = context.redis;
        this.orgId = context.orgId;

        // Collection name templates
        this.documentCollections = {
            users: `org_${this.orgId}_users`,
            profiles: `org_${this.orgId}_profiles`,
            permissionSets: `org_${this.orgId}_permission_sets`,
            permissionSetGroups: `org_${this.orgId}_permission_set_groups`,
            objectPermissions: `org_${this.orgId}_object_permissions`,
            fieldPermissions: `org_${this.orgId}_field_permissions`,
            capabilities: `org_${this.orgId}_capabilities`,
            userEffectiveCapabilities: `org_${this.orgId}_user_capabilities`
        };

        this.edgeCollections = {
            grantsCapability: `org_${this.orgId}_e_grants_capability`,
            hasProfile: `org_${this.orgId}_e_has_profile`,
            profileContainer: `org_${this.orgId}_e_profile_container`,
            assignedPs: `org_${this.orgId}_e_assigned_ps`,
            assignedPsg: `org_${this.orgId}_e_assigned_psg`,
            groupIncludes: `org_${this.orgId}_e_group_includes`
        };
    }

    /**
     * Main entry point: Normalize all permissions into capabilities
     */
    async normalizePermissions() {
        console.log(`🔄 Starting permission normalization for org ${this.orgId}...`);
        const startTime = Date.now();

        try {
            // Step 1: Initialize collections for capabilities
            await this.initializeCapabilityCollections();

            // Step 2: Generate capability records from object permissions
            console.log('📊 Generating object capabilities...');
            const objectCapabilities = await this.generateObjectCapabilities();
            console.log(`   ✅ Generated ${objectCapabilities.length} object capabilities`);

            // Step 3: Generate capability records from field permissions
            console.log('📊 Generating field capabilities...');
            const fieldCapabilities = await this.generateFieldCapabilities();
            console.log(`   ✅ Generated ${fieldCapabilities.length} field capabilities`);

            // Step 4: Generate system permission capabilities
            console.log('📊 Generating system capabilities...');
            const systemCapabilities = await this.generateSystemCapabilities();
            console.log(`   ✅ Generated ${systemCapabilities.length} system capabilities`);

            // Step 5: Store all capabilities
            const allCapabilities = [...objectCapabilities, ...fieldCapabilities, ...systemCapabilities];
            await this.storeCapabilities(allCapabilities);

            // Step 6: Build PS → Capability edges
            console.log('🔗 Building permission set grants capability edges...');
            await this.buildGrantsCapabilityEdges(allCapabilities);
            console.log('   ✅ Built grants_capability edges');

            // Step 7: Materialize user effective capabilities
            console.log('💾 Materializing user effective capabilities...');
            await this.materializeUserEffectiveCapabilities();
            console.log('   ✅ Materialized user capabilities');

            const duration = Date.now() - startTime;
            console.log(`✅ Permission normalization completed in ${duration}ms`);

            return {
                orgId: this.orgId,
                normalizedAt: new Date().toISOString(),
                duration,
                counts: {
                    objectCapabilities: objectCapabilities.length,
                    fieldCapabilities: fieldCapabilities.length,
                    systemCapabilities: systemCapabilities.length,
                    totalCapabilities: allCapabilities.length
                }
            };

        } catch (error) {
            console.error('❌ Permission normalization failed:', error);
            throw error;
        }
    }

    /**
     * Initialize capability collections
     */
    async initializeCapabilityCollections() {
        const capCollection = this.db.collection(this.documentCollections.capabilities);
        if (!await capCollection.exists()) {
            await capCollection.create();
            console.log(`✅ Created collection: ${this.documentCollections.capabilities}`);
        }

        const userCapCollection = this.db.collection(this.documentCollections.userEffectiveCapabilities);
        if (!await userCapCollection.exists()) {
            await userCapCollection.create();
            console.log(`✅ Created collection: ${this.documentCollections.userEffectiveCapabilities}`);
        }

        const grantsEdgeCollection = this.db.collection(this.edgeCollections.grantsCapability);
        if (!await grantsEdgeCollection.exists()) {
            await this.db.createEdgeCollection(this.edgeCollections.grantsCapability);
            console.log(`✅ Created edge collection: ${this.edgeCollections.grantsCapability}`);
        }
    }

    /**
     * Generate object-level capabilities from ObjectPermissions
     */
    async generateObjectCapabilities() {
        const objPermsCollection = this.db.collection(this.documentCollections.objectPermissions);
        const cursor = await objPermsCollection.all();
        const objectPermissions = await cursor.all();

        const capabilities = [];
        const capabilityMap = new Map(); // Deduplicate by capability key

        for (const op of objectPermissions) {
            const sobjectType = op.SobjectType;

            // CRUD permissions
            const crudOps = [];
            if (op.PermissionsCreate) crudOps.push('C');
            if (op.PermissionsRead) crudOps.push('R');
            if (op.PermissionsEdit) crudOps.push('U');
            if (op.PermissionsDelete) crudOps.push('D');

            if (crudOps.length > 0) {
                const capKey = `obj:${sobjectType}:CRUD:{${crudOps.join(',')}}`;
                if (!capabilityMap.has(capKey)) {
                    capabilityMap.set(capKey, {
                        _key: capKey.replace(/[^a-zA-Z0-9_]/g, '_'),
                        capabilityKey: capKey,
                        type: 'object',
                        sobjectType,
                        permissions: crudOps,
                        parentId: op.ParentId
                    });
                }
            }

            // ALL permissions (View All, Modify All)
            const allOps = [];
            if (op.PermissionsViewAllRecords) allOps.push('VA');
            if (op.PermissionsModifyAllRecords) allOps.push('MA');

            if (allOps.length > 0) {
                const capKey = `obj:${sobjectType}:ALL:{${allOps.join(',')}}`;
                if (!capabilityMap.has(capKey)) {
                    capabilityMap.set(capKey, {
                        _key: capKey.replace(/[^a-zA-Z0-9_]/g, '_'),
                        capabilityKey: capKey,
                        type: 'object',
                        sobjectType,
                        permissions: allOps,
                        parentId: op.ParentId
                    });
                }
            }
        }

        return Array.from(capabilityMap.values());
    }

    /**
     * Generate field-level capabilities from FieldPermissions
     */
    async generateFieldCapabilities() {
        const fieldPermsCollection = this.db.collection(this.documentCollections.fieldPermissions);
        const cursor = await fieldPermsCollection.all();
        const fieldPermissions = await cursor.all();

        const capabilities = [];
        const capabilityMap = new Map();

        for (const fp of fieldPermissions) {
            const sobjectType = fp.SobjectType;
            const field = fp.Field;

            const flsOps = [];
            if (fp.PermissionsRead) flsOps.push('R');
            if (fp.PermissionsEdit) flsOps.push('E');

            if (flsOps.length > 0) {
                const capKey = `fls:${sobjectType}.${field}:{${flsOps.join(',')}}`;
                if (!capabilityMap.has(capKey)) {
                    capabilityMap.set(capKey, {
                        _key: capKey.replace(/[^a-zA-Z0-9_]/g, '_'),
                        capabilityKey: capKey,
                        type: 'field',
                        sobjectType,
                        field,
                        permissions: flsOps,
                        parentId: fp.ParentId
                    });
                }
            }
        }

        return Array.from(capabilityMap.values());
    }

    /**
     * Generate system permission capabilities
     *
     * Note: System permissions are stored on PermissionSet records, not in a separate table.
     * We need to query PermissionSet metadata to get these.
     */
    async generateSystemCapabilities() {
        // TODO: Query PermissionSet metadata for system permissions
        // For now, return empty array - will implement when we have metadata access
        // Example capabilities: sys:ModifyAllData:true, sys:ViewAllData:true, etc.

        // This would require querying the PermissionSet Metadata API or using
        // the Tooling API to fetch system permission fields

        return [];
    }

    /**
     * Store capabilities to ArangoDB
     */
    async storeCapabilities(capabilities) {
        const capCollection = this.db.collection(this.documentCollections.capabilities);
        await capCollection.truncate(); // Clear existing

        if (capabilities.length > 0) {
            await capCollection.saveAll(capabilities);
            console.log(`   ✅ Stored ${capabilities.length} capabilities`);
        }
    }

    /**
     * Build PS → Capability edges
     */
    async buildGrantsCapabilityEdges(capabilities) {
        const grantsCollection = this.db.collection(this.edgeCollections.grantsCapability);
        await grantsCollection.truncate();

        const edges = [];

        for (const cap of capabilities) {
            // Create edge from parent (PS or Profile) to capability
            if (cap.parentId) {
                edges.push({
                    _from: `${this.documentCollections.permissionSets}/${cap.parentId}`,
                    _to: `${this.documentCollections.capabilities}/${cap._key}`
                });
            }
        }

        if (edges.length > 0) {
            await grantsCollection.saveAll(edges);
            console.log(`   ✅ Created ${edges.length} grants edges`);
        }
    }

    /**
     * Materialize user effective capabilities
     *
     * This traverses the graph for each user and aggregates all capabilities:
     * - From profile → container_ps → grants
     * - From user → assigned_ps → grants
     * - From user → assigned_psg → included_ps → grants
     */
    async materializeUserEffectiveCapabilities() {
        const usersCollection = this.db.collection(this.documentCollections.users);
        const usersCursor = await usersCollection.all();
        const users = await usersCursor.all();

        const userCapCollection = this.db.collection(this.documentCollections.userEffectiveCapabilities);
        await userCapCollection.truncate();

        const userCapabilities = [];

        for (const user of users) {
            // Query for effective capabilities using graph traversal
            const query = `
                LET profileCaps = (
                    FOR v, e, p IN 1..3 OUTBOUND @userId
                        ${this.edgeCollections.hasProfile},
                        ${this.edgeCollections.profileContainer},
                        ${this.edgeCollections.grantsCapability}
                        FILTER IS_SAME_COLLECTION('${this.documentCollections.capabilities}', v)
                        RETURN DISTINCT v
                )

                LET psCaps = (
                    FOR v, e, p IN 1..2 OUTBOUND @userId
                        ${this.edgeCollections.assignedPs},
                        ${this.edgeCollections.grantsCapability}
                        FILTER IS_SAME_COLLECTION('${this.documentCollections.capabilities}', v)
                        RETURN DISTINCT v
                )

                LET psgCaps = (
                    FOR v, e, p IN 1..3 OUTBOUND @userId
                        ${this.edgeCollections.assignedPsg},
                        ${this.edgeCollections.groupIncludes},
                        ${this.edgeCollections.grantsCapability}
                        FILTER IS_SAME_COLLECTION('${this.documentCollections.capabilities}', v)
                        RETURN DISTINCT v
                )

                LET allCaps = UNION_DISTINCT(profileCaps, psCaps, psgCaps)

                RETURN {
                    userId: @userId,
                    capabilities: allCaps[*].capabilityKey,
                    capabilityCount: LENGTH(allCaps)
                }
            `;

            const cursor = await this.db.query(query, { userId: `${this.documentCollections.users}/${user._key}` });
            const result = await cursor.next();

            if (result && result.capabilities && result.capabilities.length > 0) {
                userCapabilities.push({
                    _key: user._key,
                    userId: user.Id,
                    userName: user.Name,
                    capabilities: result.capabilities,
                    capabilityCount: result.capabilityCount,
                    materializedAt: new Date().toISOString()
                });
            }
        }

        if (userCapabilities.length > 0) {
            await userCapCollection.saveAll(userCapabilities);
            console.log(`   ✅ Materialized capabilities for ${userCapabilities.length} users`);
        }
    }
}
