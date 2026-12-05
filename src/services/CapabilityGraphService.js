/**
 * CapabilityGraphService
 *
 * Normalizes all Salesforce permissions into atomic capability keys
 * Builds a capability graph for AI-driven permission analysis
 *
 * Capability Key Formats:
 * - obj:<SObject>:CRUD:{C,R,U,D}
 * - fls:<SObject>.<Field>:{R,E}
 * - sysperm:<PermName>:true
 * - apex:<ClassName>:Execute
 * - tab:<TabName>:Visible
 * - app:<AppName>:Visible
 * - recordtype:<SObject>.<RT>:Assignable
 */

export default class CapabilityGraphService {
    constructor(context) {
        this.context = context;
        this.db = context.db;
        this.redis = context.redis;
        this.orgId = context.orgId;

        // Collections
        this.capabilitiesCollection = `org_${this.orgId}_capabilities`;
        this.userCapabilitiesCollection = `org_${this.orgId}_user_capabilities`;
        this.profileBaselinesCollection = `org_${this.orgId}_profile_baselines`;
    }

    /**
     * Initialize collections if needed
     */
    async initialize() {
        try {
            // Create capabilities collection
            if (!await this.db.collection(this.capabilitiesCollection).exists()) {
                await this.db.createCollection(this.capabilitiesCollection);

                // Add indexes
                const collection = this.db.collection(this.capabilitiesCollection);
                await collection.ensureIndex({ type: 'hash', fields: ['capabilityKey'] });
                await collection.ensureIndex({ type: 'hash', fields: ['sourceType'] });
                await collection.ensureIndex({ type: 'hash', fields: ['sourceId'] });
            }

            // Create user capabilities collection
            if (!await this.db.collection(this.userCapabilitiesCollection).exists()) {
                await this.db.createCollection(this.userCapabilitiesCollection);

                const collection = this.db.collection(this.userCapabilitiesCollection);
                await collection.ensureIndex({ type: 'hash', fields: ['userId'] });
                await collection.ensureIndex({ type: 'hash', fields: ['profileId'] });
            }

            // Create profile baselines collection
            if (!await this.db.collection(this.profileBaselinesCollection).exists()) {
                await this.db.createCollection(this.profileBaselinesCollection);

                const collection = this.db.collection(this.profileBaselinesCollection);
                await collection.ensureIndex({ type: 'hash', fields: ['profileId'] });
            }

            console.log('✅ CapabilityGraphService: Collections initialized');
        } catch (error) {
            console.error('❌ CapabilityGraphService: Initialization failed:', error);
            throw error;
        }
    }

    /**
     * Normalize Object Permissions to capability keys
     * @param {Object} objectPerm - ObjectPermissions record
     * @returns {Array<String>} - Array of capability keys
     */
    normalizeObjectPermissions(objectPerm) {
        const capabilities = [];
        const sobject = objectPerm.SobjectType;

        const crud = [];
        if (objectPerm.PermissionsCreate) crud.push('C');
        if (objectPerm.PermissionsRead) crud.push('R');
        if (objectPerm.PermissionsEdit) crud.push('U');
        if (objectPerm.PermissionsDelete) crud.push('D');

        if (crud.length > 0) {
            capabilities.push(`obj:${sobject}:CRUD:{${crud.join(',')}}`);
        }

        // View All / Modify All
        if (objectPerm.PermissionsViewAllRecords) {
            capabilities.push(`obj:${sobject}:ViewAll:true`);
        }
        if (objectPerm.PermissionsModifyAllRecords) {
            capabilities.push(`obj:${sobject}:ModifyAll:true`);
        }

        return capabilities;
    }

    /**
     * Normalize Field Permissions to capability keys
     * @param {Object} fieldPerm - FieldPermissions record
     * @returns {Array<String>} - Array of capability keys
     */
    normalizeFieldPermissions(fieldPerm) {
        const capabilities = [];
        const field = fieldPerm.Field; // Format: SObject.Field

        const access = [];
        if (fieldPerm.PermissionsRead) access.push('R');
        if (fieldPerm.PermissionsEdit) access.push('E');

        if (access.length > 0) {
            capabilities.push(`fls:${field}:{${access.join(',')}}`);
        }

        return capabilities;
    }

    /**
     * Normalize System Permissions to capability keys
     * @param {Object} permSet - PermissionSet or Profile record
     * @returns {Array<String>} - Array of capability keys
     */
    normalizeSystemPermissions(permSet) {
        const capabilities = [];

        // List of all system permission fields
        const systemPermFields = [
            'PermissionsModifyAllData',
            'PermissionsViewAllData',
            'PermissionsManageUsers',
            'PermissionsAuthorApex',
            'PermissionsCustomizeApplication',
            'PermissionsModifyMetadata',
            'PermissionsManageProfilesPermissionsets',
            'PermissionsViewSetup',
            'PermissionsRunReports',
            'PermissionsManageDashboards',
            'PermissionsApiEnabled',
            'PermissionsViewHealthCheck',
            'PermissionsManageAuthProviders',
            'PermissionsManageLoginAccessPolicies',
            'PermissionsViewAllUsers',
            'PermissionsManageSharing',
            'PermissionsManageInternalUsers',
            'PermissionsManagePasswordPolicies',
            'PermissionsModifySecureAgents',
            'PermissionsTransferAnyEntity',
            'PermissionsNewReportBuilder',
            'PermissionsActivateContract',
            'PermissionsActivateOrder',
            'PermissionsImportLeads',
            'PermissionsManageLeads',
            'PermissionsTransferAnyLead',
            'PermissionsViewAllData',
            'PermissionsEditPublicDocuments',
            'PermissionsManageCallCenters',
            'PermissionsManageCases',
            'PermissionsEditCaseComments',
            'PermissionsTransferAnyCase',
            'PermissionsManageSolutions',
            'PermissionsScheduleReports',
            'PermissionsManageCategories',
            'PermissionsEditKnowledge',
            'PermissionsManageKnowledge',
            'PermissionsManageEmailClientConfig',
            'PermissionsEnableNotifications',
            'PermissionsManageDataIntegrations',
            'PermissionsDistributeFromPersWksp',
            'PermissionsSubmitMacrosAllowed',
            'PermissionsBulkMacrosAllowed',
            'PermissionsShareFilesWithNetworks'
        ];

        systemPermFields.forEach(field => {
            if (permSet[field] === true) {
                // Convert PermissionsModifyAllData → ModifyAllData
                const permName = field.replace('Permissions', '');
                capabilities.push(`sysperm:${permName}:true`);
            }
        });

        return capabilities;
    }

    /**
     * Normalize Apex Class Access to capability keys
     * @param {Object} apexAccess - SetupEntityAccess record for ApexClass
     * @returns {String} - Capability key
     */
    normalizeApexClassAccess(apexAccess) {
        const className = apexAccess.SetupEntityId; // ApexClass name
        return `apex:${className}:Execute`;
    }

    /**
     * Normalize Tab Visibility to capability keys
     * @param {Object} tabSetting - TabVisibility or similar
     * @returns {String} - Capability key
     */
    normalizeTabVisibility(tabSetting) {
        const tabName = tabSetting.Name || tabSetting.TabName;
        return `tab:${tabName}:Visible`;
    }

    /**
     * Normalize App Visibility to capability keys
     * @param {Object} appSetting - ApplicationVisibility
     * @returns {String} - Capability key
     */
    normalizeAppVisibility(appSetting) {
        const appName = appSetting.Application;
        return `app:${appName}:Visible`;
    }

    /**
     * Normalize Record Type Access to capability keys
     * @param {Object} rtAccess - RecordTypeVisibility
     * @returns {String} - Capability key
     */
    normalizeRecordTypeAccess(rtAccess) {
        const sobject = rtAccess.SobjectType;
        const rtName = rtAccess.RecordType?.Name || rtAccess.RecordTypeId;
        return `recordtype:${sobject}.${rtName}:Assignable`;
    }

    /**
     * Build capability graph for a single user
     * @param {String} userId - User ID
     * @param {Object} userData - User data including Profile, PermissionSets, etc.
     */
    async buildUserCapabilityGraph(userId, userData) {
        try {
            const capabilities = new Set();
            const sources = [];

            // From Profile - system permissions only
            if (userData.profile) {
                const sysPerms = this.normalizeSystemPermissions(userData.profile);
                sysPerms.forEach(cap => capabilities.add(cap));
                sources.push({
                    type: 'Profile',
                    id: userData.profile.Id,
                    name: userData.profile.Name
                });
            }

            // From Profile Permissions (normalized permission nodes from graph)
            if (userData.profilePermissions && Array.isArray(userData.profilePermissions)) {
                userData.profilePermissions.forEach(perm => {
                    // Permissions are already normalized in format: { category: "Object/Field", object: "X", field: "Y", access: "Read/Edit/..." }
                    if (perm.category === 'Object' && perm.object && perm.access) {
                        // Object permission: object:access (e.g., "Account:Read")
                        capabilities.add(`${perm.object}:${perm.access}`);
                    } else if (perm.category === 'Field' && perm.object && perm.field && perm.access) {
                        // Field permission: object.field:access (e.g., "Account.Name:Read")
                        capabilities.add(`${perm.object}.${perm.field}:${perm.access}`);
                    }
                });
            }

            // From Permission Sets - system permissions only
            if (userData.permissionSets && Array.isArray(userData.permissionSets)) {
                userData.permissionSets.forEach(ps => {
                    const sysPerms = this.normalizeSystemPermissions(ps);
                    sysPerms.forEach(cap => capabilities.add(cap));
                    sources.push({
                        type: 'PermissionSet',
                        id: ps.Id,
                        name: ps.Name
                    });
                });
            }

            // From Permission Set Permissions (normalized permission nodes from graph)
            if (userData.permSetPermissions && Array.isArray(userData.permSetPermissions)) {
                userData.permSetPermissions.forEach(perm => {
                    // Permissions are already normalized in format: { category: "Object/Field", object: "X", field: "Y", access: "Read/Edit/..." }
                    if (perm.category === 'Object' && perm.object && perm.access) {
                        // Object permission: object:access (e.g., "Account:Read")
                        capabilities.add(`${perm.object}:${perm.access}`);
                    } else if (perm.category === 'Field' && perm.object && perm.field && perm.access) {
                        // Field permission: object.field:access (e.g., "Account.Name:Read")
                        capabilities.add(`${perm.object}.${perm.field}:${perm.access}`);
                    }
                });
            }

            // Store in ArangoDB
            const userCapDoc = {
                _key: userId,
                userId: userId,
                profileId: userData.profile?.Id,
                capabilities: Array.from(capabilities),
                sources: sources,
                capabilityCount: capabilities.size,
                lastUpdated: new Date().toISOString()
            };

            await this.db.collection(this.userCapabilitiesCollection).save(userCapDoc, { overwrite: true });

            console.log(`✅ Built capability graph for user ${userId}: ${capabilities.size} capabilities`);
            return userCapDoc;

        } catch (error) {
            console.error(`❌ Failed to build capability graph for user ${userId}:`, error);
            throw error;
        }
    }

    /**
     * Extract all capabilities from a Profile
     */
    extractCapabilitiesFromProfile(profile) {
        const capabilities = new Set();

        // System Permissions
        const sysPerms = this.normalizeSystemPermissions(profile);
        sysPerms.forEach(cap => capabilities.add(cap));

        // Object Permissions (if included)
        if (profile.objectPermissions) {
            profile.objectPermissions.forEach(objPerm => {
                const objCaps = this.normalizeObjectPermissions(objPerm);
                objCaps.forEach(cap => capabilities.add(cap));
            });
        }

        // Field Permissions (if included)
        if (profile.fieldPermissions) {
            profile.fieldPermissions.forEach(fieldPerm => {
                const fieldCaps = this.normalizeFieldPermissions(fieldPerm);
                fieldCaps.forEach(cap => capabilities.add(cap));
            });
        }

        return Array.from(capabilities);
    }

    /**
     * Extract all capabilities from a Permission Set
     */
    extractCapabilitiesFromPermissionSet(permissionSet) {
        const capabilities = new Set();

        // System Permissions
        const sysPerms = this.normalizeSystemPermissions(permissionSet);
        sysPerms.forEach(cap => capabilities.add(cap));

        // Object Permissions (if included)
        if (permissionSet.objectPermissions) {
            permissionSet.objectPermissions.forEach(objPerm => {
                const objCaps = this.normalizeObjectPermissions(objPerm);
                objCaps.forEach(cap => capabilities.add(cap));
            });
        }

        // Field Permissions (if included)
        if (permissionSet.fieldPermissions) {
            permissionSet.fieldPermissions.forEach(fieldPerm => {
                const fieldCaps = this.normalizeFieldPermissions(fieldPerm);
                fieldCaps.forEach(cap => capabilities.add(cap));
            });
        }

        return Array.from(capabilities);
    }

    /**
     * Build profile baseline - analyze all users in a profile
     * @param {String} profileId - Profile ID
     */
    async buildProfileBaseline(profileId) {
        try {
            // Get all users with this profile
            const userCapsQuery = `
                FOR doc IN ${this.userCapabilitiesCollection}
                    FILTER doc.profileId == @profileId
                    RETURN doc
            `;

            const cursor = await this.db.query(userCapsQuery, { profileId });
            const userCapDocs = await cursor.all();

            if (userCapDocs.length === 0) {
                console.log(`⚠️ No users found for profile ${profileId}`);
                return null;
            }

            // Calculate baseline (common capabilities across all users)
            const capabilityFrequency = new Map();
            const totalUsers = userCapDocs.length;

            userCapDocs.forEach(userDoc => {
                userDoc.capabilities.forEach(cap => {
                    capabilityFrequency.set(cap, (capabilityFrequency.get(cap) || 0) + 1);
                });
            });

            // Baseline: capabilities present in all users (100% frequency)
            const baselineCaps = [];
            const driftCaps = [];

            capabilityFrequency.forEach((count, cap) => {
                const frequency = count / totalUsers;
                if (frequency === 1.0) {
                    baselineCaps.push(cap);
                } else {
                    driftCaps.push({ capability: cap, frequency, userCount: count });
                }
            });

            // Calculate drift rate
            const totalCapabilities = capabilityFrequency.size;
            const driftRate = driftCaps.length / totalCapabilities;

            const baselineDoc = {
                _key: profileId,
                profileId: profileId,
                userCount: totalUsers,
                baselineCapabilities: baselineCaps,
                baselineCapabilityCount: baselineCaps.length,
                driftCapabilities: driftCaps,
                driftRate: driftRate,
                totalCapabilities: totalCapabilities,
                lastUpdated: new Date().toISOString()
            };

            await this.db.collection(this.profileBaselinesCollection).save(baselineDoc, { overwrite: true });

            console.log(`✅ Built baseline for profile ${profileId}: ${baselineCaps.length} baseline caps, ${driftRate.toFixed(2)} drift rate`);
            return baselineDoc;

        } catch (error) {
            console.error(`❌ Failed to build baseline for profile ${profileId}:`, error);
            throw error;
        }
    }

    /**
     * Get capability graph for a user
     */
    async getUserCapabilities(userId) {
        try {
            const doc = await this.db.collection(this.userCapabilitiesCollection).document(userId);
            return doc;
        } catch (error) {
            if (error.errorNum === 1202) { // Document not found
                return null;
            }
            throw error;
        }
    }

    /**
     * Get profile baseline
     */
    async getProfileBaseline(profileId) {
        try {
            const doc = await this.db.collection(this.profileBaselinesCollection).document(profileId);
            return doc;
        } catch (error) {
            if (error.errorNum === 1202) { // Document not found
                return null;
            }
            throw error;
        }
    }

    /**
     * Find users with drift from profile baseline
     */
    async findUsersWithDrift(profileId, minDriftRate = 0.1) {
        try {
            const baseline = await this.getProfileBaseline(profileId);
            if (!baseline) {
                throw new Error(`Profile baseline not found: ${profileId}`);
            }

            const usersQuery = `
                FOR user IN ${this.userCapabilitiesCollection}
                    FILTER user.profileId == @profileId
                    LET extraCaps = (
                        FOR cap IN user.capabilities
                            FILTER cap NOT IN @baselineCaps
                            RETURN cap
                    )
                    LET missingCaps = (
                        FOR cap IN @baselineCaps
                            FILTER cap NOT IN user.capabilities
                            RETURN cap
                    )
                    LET driftCount = LENGTH(extraCaps) + LENGTH(missingCaps)
                    LET driftRate = driftCount / LENGTH(@baselineCaps)
                    FILTER driftRate >= @minDriftRate
                    RETURN {
                        userId: user.userId,
                        extraCapabilities: extraCaps,
                        missingCapabilities: missingCaps,
                        driftCount: driftCount,
                        driftRate: driftRate
                    }
            `;

            const cursor = await this.db.query(usersQuery, {
                profileId,
                baselineCaps: baseline.baselineCapabilities,
                minDriftRate
            });

            const driftUsers = await cursor.all();
            console.log(`✅ Found ${driftUsers.length} users with drift from profile ${profileId}`);
            return driftUsers;

        } catch (error) {
            console.error(`❌ Failed to find drift users for profile ${profileId}:`, error);
            throw error;
        }
    }
}
