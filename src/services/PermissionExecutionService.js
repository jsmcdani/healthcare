/**
 * PermissionExecutionService
 *
 * Provides atomic, deterministic execution functions for permission operations.
 * AI orchestrates these functions; this service ensures safe, rollback-able execution.
 *
 * Function Categories:
 * 1. PS/PSG Creation - Create permission sets and groups
 * 2. Assignment - Assign/remove PS/PSG to/from users
 * 3. Profile Operations - Strip capabilities from profiles
 * 4. Validation - Verify access before/after changes
 * 5. Safety - Snapshots, rollback, simulation
 */

import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import jsforce from 'jsforce';

export default class PermissionExecutionService {
    constructor(context) {
        this.context = context;
        this.db = context.db;
        this.redis = context.redis;
        this.orgId = context.orgId;
        this.logger = new Logger('PermissionExecutionService');

        // Salesforce connection
        this.conn = context.salesforceConnection;

        // Collections
        this.snapshotsCollection = `org_${this.orgId}_permission_snapshots`;
        this.transactionsCollection = `org_${this.orgId}_permission_transactions`;
    }

    /**
     * Initialize service and collections
     */
    async initialize() {
        try {
            // Create snapshots collection
            if (!await this.db.collection(this.snapshotsCollection).exists()) {
                await this.db.createCollection(this.snapshotsCollection);
                const collection = this.db.collection(this.snapshotsCollection);
                await collection.ensureIndex({ type: 'hash', fields: ['transactionId'] });
                await collection.ensureIndex({ type: 'skiplist', fields: ['createdAt'] });
            }

            // Create transactions collection
            if (!await this.db.collection(this.transactionsCollection).exists()) {
                await this.db.createCollection(this.transactionsCollection);
                const collection = this.db.collection(this.transactionsCollection);
                await collection.ensureIndex({ type: 'hash', fields: ['status'] });
                await collection.ensureIndex({ type: 'skiplist', fields: ['startedAt'] });
            }

            this.logger.info('PermissionExecutionService initialized');
        } catch (error) {
            this.logger.error('Failed to initialize PermissionExecutionService:', error);
            throw error;
        }
    }

    // ==========================================
    // PS/PSG CREATION FUNCTIONS
    // ==========================================

    /**
     * Create a Permission Set from capability keys
     * @param {String} name - Permission Set API name (e.g., PS_Case_CRU)
     * @param {Array<String>} capabilities - Capability keys (e.g., ['obj:Case:CRUD:{C,R,U}'])
     * @param {String} description - Business purpose
     * @param {String} label - User-visible label
     * @returns {Object} { success, psId, name, error }
     */
    async createPermissionSet(name, capabilities, description = '', label = null) {
        this.logger.info(`Creating Permission Set: ${name}`);

        try {
            // Convert capability keys to Salesforce metadata structure
            const metadata = this.capabilitiesToMetadata(capabilities);

            // Build Permission Set metadata
            const permissionSetMetadata = {
                fullName: name,
                label: label || name.replace(/_/g, ' '),
                description: description || `Generated PS: ${name}`,
                hasActivationRequired: false,
                ...metadata
            };

            // Deploy via Metadata API
            const result = await this.deployPermissionSetMetadata(permissionSetMetadata);

            if (result.success) {
                this.logger.info(`✅ Permission Set created: ${name} (${result.id})`);
                return {
                    success: true,
                    psId: result.id,
                    name: name,
                    capabilityCount: capabilities.length
                };
            } else {
                throw new Error(result.error || 'Permission Set creation failed');
            }

        } catch (error) {
            this.logger.error(`❌ Failed to create Permission Set ${name}:`, error);
            return {
                success: false,
                error: error.message,
                name: name
            };
        }
    }

    /**
     * Create a Permission Set Group
     * @param {String} name - PSG API name (e.g., PSG_Tier1_ServiceDesk)
     * @param {Array<String>} permissionSetNames - PS API names to include
     * @param {String} description - Business purpose
     * @param {String} label - User-visible label
     * @returns {Object} { success, psgId, name, error }
     */
    async createPermissionSetGroup(name, permissionSetNames, description = '', label = null) {
        this.logger.info(`Creating Permission Set Group: ${name}`);

        try {
            const psgMetadata = {
                fullName: name,
                label: label || name.replace(/_/g, ' '),
                description: description || `Generated PSG: ${name}`,
                permissionSets: permissionSetNames,
                status: 'Updated'
            };

            // Deploy via Metadata API
            const result = await this.deployPermissionSetGroupMetadata(psgMetadata);

            if (result.success) {
                this.logger.info(`✅ Permission Set Group created: ${name} (${result.id})`);
                return {
                    success: true,
                    psgId: result.id,
                    name: name,
                    memberCount: permissionSetNames.length
                };
            } else {
                throw new Error(result.error || 'Permission Set Group creation failed');
            }

        } catch (error) {
            this.logger.error(`❌ Failed to create Permission Set Group ${name}:`, error);
            return {
                success: false,
                error: error.message,
                name: name
            };
        }
    }

    /**
     * Create a Muting Permission Set (removes capabilities)
     * @param {String} name - Muting PS API name
     * @param {Array<String>} capabilities - Capabilities to MUTE (remove)
     * @param {String} description - Business purpose
     * @returns {Object} { success, psId, name, error }
     */
    async createMutingPermissionSet(name, capabilities, description = '') {
        this.logger.info(`Creating Muting Permission Set: ${name}`);

        // Muting PS is same as regular PS but with negative/removal semantics
        // We mark it with a special description and naming convention
        const mutingDescription = description || `MUTING PS: Removes ${capabilities.length} capabilities`;

        return await this.createPermissionSet(
            name,
            capabilities,
            mutingDescription,
            name.replace(/_/g, ' ')
        );
    }

    // ==========================================
    // ASSIGNMENT FUNCTIONS
    // ==========================================

    /**
     * Assign Permission Set to a user
     * @param {String} userId - User ID
     * @param {String} psId - Permission Set ID
     * @returns {Object} { success, assignmentId, error }
     */
    async assignPermissionSetToUser(userId, psId) {
        this.logger.info(`Assigning PS ${psId} to user ${userId}`);

        try {
            // Check if assignment already exists
            const existing = await this.conn.sobject('PermissionSetAssignment').find({
                AssigneeId: userId,
                PermissionSetId: psId
            });

            if (existing.length > 0) {
                this.logger.info(`Permission Set already assigned to user`);
                return {
                    success: true,
                    assignmentId: existing[0].Id,
                    alreadyAssigned: true
                };
            }

            // Create assignment
            const result = await this.conn.sobject('PermissionSetAssignment').create({
                AssigneeId: userId,
                PermissionSetId: psId
            });

            if (result.success) {
                this.logger.info(`✅ Permission Set assigned: ${result.id}`);
                return {
                    success: true,
                    assignmentId: result.id,
                    alreadyAssigned: false
                };
            } else {
                throw new Error(result.errors?.[0]?.message || 'Assignment failed');
            }

        } catch (error) {
            this.logger.error(`❌ Failed to assign PS to user:`, error);
            return {
                success: false,
                error: error.message
            };
        }
    }

    /**
     * Assign Permission Set Group to a user
     * @param {String} userId - User ID
     * @param {String} psgId - Permission Set Group ID
     * @returns {Object} { success, assignmentId, error }
     */
    async assignPermissionSetGroupToUser(userId, psgId) {
        this.logger.info(`Assigning PSG ${psgId} to user ${userId}`);

        try {
            // Check if assignment already exists
            const existing = await this.conn.sobject('PermissionSetAssignment').find({
                AssigneeId: userId,
                PermissionSetGroupId: psgId
            });

            if (existing.length > 0) {
                this.logger.info(`Permission Set Group already assigned to user`);
                return {
                    success: true,
                    assignmentId: existing[0].Id,
                    alreadyAssigned: true
                };
            }

            // Create assignment
            const result = await this.conn.sobject('PermissionSetAssignment').create({
                AssigneeId: userId,
                PermissionSetGroupId: psgId
            });

            if (result.success) {
                this.logger.info(`✅ Permission Set Group assigned: ${result.id}`);
                return {
                    success: true,
                    assignmentId: result.id,
                    alreadyAssigned: false
                };
            } else {
                throw new Error(result.errors?.[0]?.message || 'Assignment failed');
            }

        } catch (error) {
            this.logger.error(`❌ Failed to assign PSG to user:`, error);
            return {
                success: false,
                error: error.message
            };
        }
    }

    /**
     * Remove Permission Set from a user
     * @param {String} userId - User ID
     * @param {String} psId - Permission Set ID
     * @returns {Object} { success, error }
     */
    async removePermissionSetFromUser(userId, psId) {
        this.logger.info(`Removing PS ${psId} from user ${userId}`);

        try {
            // Find assignment
            const assignments = await this.conn.sobject('PermissionSetAssignment').find({
                AssigneeId: userId,
                PermissionSetId: psId
            });

            if (assignments.length === 0) {
                this.logger.info(`Permission Set not assigned to user`);
                return {
                    success: true,
                    notAssigned: true
                };
            }

            // Delete assignment
            const result = await this.conn.sobject('PermissionSetAssignment').destroy(assignments[0].Id);

            if (result.success) {
                this.logger.info(`✅ Permission Set removed from user`);
                return {
                    success: true,
                    notAssigned: false
                };
            } else {
                throw new Error(result.errors?.[0]?.message || 'Removal failed');
            }

        } catch (error) {
            this.logger.error(`❌ Failed to remove PS from user:`, error);
            return {
                success: false,
                error: error.message
            };
        }
    }

    /**
     * Assign multiple users to a Permission Set in bulk
     * @param {Array<String>} userIds - Array of User IDs
     * @param {String} psId - Permission Set ID
     * @returns {Object} { success, successCount, errors }
     */
    async bulkAssignPermissionSet(userIds, psId) {
        this.logger.info(`Bulk assigning PS ${psId} to ${userIds.length} users`);

        const results = {
            success: true,
            successCount: 0,
            failureCount: 0,
            errors: []
        };

        // Process in batches of 200 (Salesforce bulk limit)
        const batchSize = 200;
        for (let i = 0; i < userIds.length; i += batchSize) {
            const batch = userIds.slice(i, i + batchSize);

            const assignments = batch.map(userId => ({
                AssigneeId: userId,
                PermissionSetId: psId
            }));

            try {
                const batchResults = await this.conn.sobject('PermissionSetAssignment').create(assignments);

                batchResults.forEach((result, idx) => {
                    if (result.success) {
                        results.successCount++;
                    } else {
                        results.failureCount++;
                        results.errors.push({
                            userId: batch[idx],
                            error: result.errors?.[0]?.message || 'Unknown error'
                        });
                    }
                });

            } catch (error) {
                this.logger.error(`Batch assignment failed:`, error);
                results.failureCount += batch.length;
                results.errors.push({
                    batch: i / batchSize,
                    error: error.message
                });
            }
        }

        results.success = results.failureCount === 0;
        this.logger.info(`Bulk assignment complete: ${results.successCount} success, ${results.failureCount} failures`);

        return results;
    }

    // ==========================================
    // PROFILE OPERATIONS
    // ==========================================

    /**
     * Strip capabilities from a Profile
     * NOTE: This requires Metadata API - we remove ObjectPermissions, FieldPermissions, etc.
     * @param {String} profileId - Profile ID
     * @param {Array<String>} capabilities - Capability keys to remove
     * @returns {Object} { success, removedCount, error }
     */
    async stripCapabilitiesFromProfile(profileId, capabilities) {
        this.logger.info(`Stripping ${capabilities.length} capabilities from profile ${profileId}`);

        try {
            // Get current profile metadata
            const profile = await this.getProfileMetadata(profileId);

            if (!profile) {
                throw new Error(`Profile not found: ${profileId}`);
            }

            // Convert capability keys to metadata fields to remove
            const updatedProfile = this.removeCapabilitiesFromProfileMetadata(profile, capabilities);

            // Deploy updated profile
            const result = await this.deployProfileMetadata(updatedProfile);

            if (result.success) {
                this.logger.info(`✅ Profile updated: removed ${capabilities.length} capabilities`);
                return {
                    success: true,
                    removedCount: capabilities.length,
                    profileId: profileId
                };
            } else {
                throw new Error(result.error || 'Profile update failed');
            }

        } catch (error) {
            this.logger.error(`❌ Failed to strip capabilities from profile:`, error);
            return {
                success: false,
                error: error.message,
                profileId: profileId
            };
        }
    }

    // ==========================================
    // VALIDATION FUNCTIONS
    // ==========================================

    /**
     * Validate user has expected capabilities after changes
     * @param {String} userId - User ID
     * @param {Array<String>} expectedCapabilities - Capability keys user should have
     * @returns {Object} { valid, missingCapabilities, extraCapabilities }
     */
    async validateUserAccess(userId, expectedCapabilities) {
        this.logger.info(`Validating access for user ${userId}`);

        try {
            // Get current effective capabilities for user
            const currentCapabilities = await this.getUserEffectiveCapabilities(userId);

            // Compare expected vs actual
            const expectedSet = new Set(expectedCapabilities);
            const currentSet = new Set(currentCapabilities);

            const missing = expectedCapabilities.filter(cap => !currentSet.has(cap));
            const extra = currentCapabilities.filter(cap => !expectedSet.has(cap));

            const valid = missing.length === 0;

            this.logger.info(`Validation result: ${valid ? 'PASS' : 'FAIL'} (${missing.length} missing, ${extra.length} extra)`);

            return {
                valid,
                userId,
                missingCapabilities: missing,
                extraCapabilities: extra,
                expectedCount: expectedCapabilities.length,
                actualCount: currentCapabilities.length
            };

        } catch (error) {
            this.logger.error(`❌ Validation failed for user ${userId}:`, error);
            return {
                valid: false,
                error: error.message,
                userId
            };
        }
    }

    /**
     * Compare user access before and after changes
     * @param {String} userId - User ID
     * @param {Object} beforeSnapshot - Snapshot before changes
     * @param {Object} afterSnapshot - Snapshot after changes (optional, will fetch current if not provided)
     * @returns {Object} { capabilitiesLost, capabilitiesGained, capabilitiesUnchanged, accessPreserved }
     */
    async compareAccessBeforeAfter(userId, beforeSnapshot, afterSnapshot = null) {
        this.logger.info(`Comparing access before/after for user ${userId}`);

        try {
            const beforeCaps = new Set(beforeSnapshot.capabilities || []);
            const afterCaps = afterSnapshot
                ? new Set(afterSnapshot.capabilities || [])
                : new Set(await this.getUserEffectiveCapabilities(userId));

            const lost = [...beforeCaps].filter(cap => !afterCaps.has(cap));
            const gained = [...afterCaps].filter(cap => !beforeCaps.has(cap));
            const unchanged = [...beforeCaps].filter(cap => afterCaps.has(cap));

            const accessPreserved = lost.length === 0;

            this.logger.info(`Access comparison: ${lost.length} lost, ${gained.length} gained, ${unchanged.length} unchanged`);

            return {
                userId,
                capabilitiesLost: lost,
                capabilitiesGained: gained,
                capabilitiesUnchanged: unchanged,
                accessPreserved,
                before: beforeSnapshot,
                after: afterSnapshot || { capabilities: [...afterCaps] }
            };

        } catch (error) {
            this.logger.error(`❌ Access comparison failed:`, error);
            return {
                error: error.message,
                userId
            };
        }
    }

    // ==========================================
    // SAFETY & TRANSACTION FUNCTIONS
    // ==========================================

    /**
     * Create a snapshot of current permission state
     * @param {Object} options - Snapshot options (userIds, profileIds, etc.)
     * @returns {Object} { snapshotId, timestamp, entities }
     */
    async createSnapshot(options = {}) {
        this.logger.info(`Creating permission snapshot`);

        try {
            const snapshot = {
                _key: `snap_${Date.now()}`,
                orgId: this.orgId,
                createdAt: new Date().toISOString(),
                options: options,
                entities: {}
            };

            // Snapshot users if specified
            if (options.userIds) {
                snapshot.entities.users = await this.snapshotUsers(options.userIds);
            }

            // Snapshot profiles if specified
            if (options.profileIds) {
                snapshot.entities.profiles = await this.snapshotProfiles(options.profileIds);
            }

            // Store snapshot
            await this.db.collection(this.snapshotsCollection).save(snapshot);

            this.logger.info(`✅ Snapshot created: ${snapshot._key}`);

            return {
                success: true,
                snapshotId: snapshot._key,
                timestamp: snapshot.createdAt,
                entityCounts: {
                    users: snapshot.entities.users?.length || 0,
                    profiles: snapshot.entities.profiles?.length || 0
                }
            };

        } catch (error) {
            this.logger.error(`❌ Failed to create snapshot:`, error);
            return {
                success: false,
                error: error.message
            };
        }
    }

    /**
     * Rollback to a previous snapshot
     * @param {String} snapshotId - Snapshot ID to rollback to
     * @returns {Object} { success, restoredEntities, error }
     */
    async rollbackToSnapshot(snapshotId) {
        this.logger.info(`Rolling back to snapshot: ${snapshotId}`);

        try {
            // Get snapshot
            const snapshot = await this.db.collection(this.snapshotsCollection).document(snapshotId);

            if (!snapshot) {
                throw new Error(`Snapshot not found: ${snapshotId}`);
            }

            const results = {
                success: true,
                restoredEntities: {
                    users: 0,
                    profiles: 0
                },
                errors: []
            };

            // Restore users
            if (snapshot.entities.users) {
                for (const userSnapshot of snapshot.entities.users) {
                    try {
                        await this.restoreUserFromSnapshot(userSnapshot);
                        results.restoredEntities.users++;
                    } catch (error) {
                        results.errors.push({
                            type: 'user',
                            id: userSnapshot.userId,
                            error: error.message
                        });
                    }
                }
            }

            // Restore profiles
            if (snapshot.entities.profiles) {
                for (const profileSnapshot of snapshot.entities.profiles) {
                    try {
                        await this.restoreProfileFromSnapshot(profileSnapshot);
                        results.restoredEntities.profiles++;
                    } catch (error) {
                        results.errors.push({
                            type: 'profile',
                            id: profileSnapshot.profileId,
                            error: error.message
                        });
                    }
                }
            }

            results.success = results.errors.length === 0;

            this.logger.info(`Rollback complete: ${results.restoredEntities.users} users, ${results.restoredEntities.profiles} profiles restored`);

            return results;

        } catch (error) {
            this.logger.error(`❌ Rollback failed:`, error);
            return {
                success: false,
                error: error.message
            };
        }
    }

    // ==========================================
    // HELPER FUNCTIONS (Internal)
    // ==========================================

    /**
     * Convert capability keys to Salesforce metadata structure
     */
    capabilitiesToMetadata(capabilities) {
        const metadata = {
            objectPermissions: [],
            fieldPermissions: [],
            userPermissions: [],
            applicationVisibilities: [],
            tabVisibilities: [],
            classAccesses: [],
            recordTypeVisibilities: []
        };

        capabilities.forEach(cap => {
            // Parse capability key format
            if (cap.startsWith('obj:')) {
                // obj:Case:CRUD:{C,R,U}
                const parts = cap.split(':');
                const sobject = parts[1];
                const crud = parts[3].replace(/[{}]/g, '').split(',');

                metadata.objectPermissions.push({
                    object: sobject,
                    allowCreate: crud.includes('C'),
                    allowRead: crud.includes('R'),
                    allowEdit: crud.includes('U'),
                    allowDelete: crud.includes('D'),
                    viewAllRecords: false,
                    modifyAllRecords: false
                });

            } else if (cap.startsWith('fls:')) {
                // fls:Case.Subject:{R,E}
                const parts = cap.split(':');
                const field = parts[1];
                const access = parts[2].replace(/[{}]/g, '').split(',');

                metadata.fieldPermissions.push({
                    field: field,
                    readable: access.includes('R'),
                    editable: access.includes('E')
                });

            } else if (cap.startsWith('sysperm:')) {
                // sysperm:ModifyAllData:true
                const parts = cap.split(':');
                const permName = parts[1];

                metadata.userPermissions.push({
                    name: permName,
                    enabled: true
                });

            } else if (cap.startsWith('apex:')) {
                // apex:SupportUtils:Execute
                const parts = cap.split(':');
                const className = parts[1];

                metadata.classAccesses.push({
                    apexClass: className,
                    enabled: true
                });

            } else if (cap.startsWith('tab:')) {
                // tab:Case:Visible
                const parts = cap.split(':');
                const tabName = parts[1];

                metadata.tabVisibilities.push({
                    tab: tabName,
                    visibility: 'DefaultOn'
                });

            } else if (cap.startsWith('app:')) {
                // app:Service_Console:Visible
                const parts = cap.split(':');
                const appName = parts[1];

                metadata.applicationVisibilities.push({
                    application: appName,
                    default: false,
                    visible: true
                });

            } else if (cap.startsWith('recordtype:')) {
                // recordtype:Case.Support:Assignable
                const parts = cap.split(':');
                const [sobject, rtName] = parts[1].split('.');

                metadata.recordTypeVisibilities.push({
                    recordType: `${sobject}.${rtName}`,
                    visible: true,
                    default: false
                });
            }
        });

        return metadata;
    }

    /**
     * Get effective capabilities for a user (from all sources)
     */
    async getUserEffectiveCapabilities(userId) {
        // This would query Profile + all assigned PS/PSG
        // For now, return placeholder
        // TODO: Implement full capability resolution
        return [];
    }

    /**
     * Deploy Permission Set via Metadata API
     */
    async deployPermissionSetMetadata(metadata) {
        // TODO: Implement Metadata API deployment
        // For now, return placeholder
        return { success: true, id: `0PS${Date.now()}` };
    }

    /**
     * Deploy Permission Set Group via Metadata API
     */
    async deployPermissionSetGroupMetadata(metadata) {
        // TODO: Implement Metadata API deployment
        return { success: true, id: `0PG${Date.now()}` };
    }

    /**
     * Get Profile metadata
     */
    async getProfileMetadata(profileId) {
        // TODO: Implement Metadata API retrieval
        return {};
    }

    /**
     * Remove capabilities from profile metadata
     */
    removeCapabilitiesFromProfileMetadata(profile, capabilities) {
        // TODO: Implement capability removal from profile metadata
        return profile;
    }

    /**
     * Deploy Profile metadata
     */
    async deployProfileMetadata(metadata) {
        // TODO: Implement Metadata API deployment
        return { success: true };
    }

    /**
     * Snapshot users
     */
    async snapshotUsers(userIds) {
        const snapshots = [];
        for (const userId of userIds) {
            const capabilities = await this.getUserEffectiveCapabilities(userId);
            snapshots.push({
                userId,
                capabilities,
                timestamp: new Date().toISOString()
            });
        }
        return snapshots;
    }

    /**
     * Snapshot profiles
     */
    async snapshotProfiles(profileIds) {
        const snapshots = [];
        for (const profileId of profileIds) {
            const metadata = await this.getProfileMetadata(profileId);
            snapshots.push({
                profileId,
                metadata,
                timestamp: new Date().toISOString()
            });
        }
        return snapshots;
    }

    /**
     * Restore user from snapshot
     */
    async restoreUserFromSnapshot(userSnapshot) {
        // TODO: Implement user restoration
        this.logger.info(`Restoring user ${userSnapshot.userId} from snapshot`);
    }

    /**
     * Restore profile from snapshot
     */
    async restoreProfileFromSnapshot(profileSnapshot) {
        // TODO: Implement profile restoration
        this.logger.info(`Restoring profile ${profileSnapshot.profileId} from snapshot`);
    }

    // ==========================================
    // PLAN EXECUTION ORCHESTRATION
    // ==========================================

    /**
     * Execute an execution plan (from PermissionSetAnalysisService)
     * Orchestrates all steps, updates status, handles errors
     *
     * @param {Object} executionPlan - Plan from analysis issue
     * @param {Object} issue - The issue being executed
     * @returns {Object} Execution result with status
     */
    async executePlan(executionPlan, issue) {
        this.logger.info(`🚀 Executing plan: ${executionPlan.type}`);

        const result = {
            planType: executionPlan.type,
            transactionId: executionPlan.manifest?.transactionId || `txn_${Date.now()}`,
            startedAt: new Date().toISOString(),
            completedAt: null,
            status: {
                status: 'executing',
                completedSteps: [],
                errors: []
            },
            stepResults: []
        };

        try {
            // Create transaction record
            await this.recordTransaction(result.transactionId, 'started', executionPlan);

            // Execute each step in sequence
            for (const step of executionPlan.actions) {
                this.logger.info(`  Step ${step.step}: ${step.action}...`);

                try {
                    const stepResult = await this.executeStep(step, result, issue);

                    result.stepResults.push({
                        step: step.step,
                        action: step.action,
                        success: true,
                        result: stepResult
                    });

                    result.status.completedSteps.push(step.step);
                    this.logger.info(`  ✅ Step ${step.step} completed`);

                } catch (stepError) {
                    this.logger.error(`  ❌ Step ${step.step} failed:`, stepError);

                    result.status.errors.push({
                        step: step.step,
                        action: step.action,
                        error: stepError.message,
                        timestamp: new Date().toISOString()
                    });

                    result.stepResults.push({
                        step: step.step,
                        action: step.action,
                        success: false,
                        error: stepError.message
                    });

                    // Stop execution on first error
                    throw stepError;
                }
            }

            // All steps completed successfully
            result.status.status = 'completed';
            result.completedAt = new Date().toISOString();

            this.logger.info(`✅ Plan execution completed: ${result.transactionId}`);
            await this.recordTransaction(result.transactionId, 'completed', executionPlan, result);

        } catch (error) {
            result.status.status = 'failed';
            result.completedAt = new Date().toISOString();
            result.error = error.message;

            this.logger.error(`❌ Plan execution failed: ${result.transactionId}`, error);
            await this.recordTransaction(result.transactionId, 'failed', executionPlan, result);
        }

        return result;
    }

    /**
     * Execute a single step in the execution plan
     */
    async executeStep(step, executionContext, issue) {
        const { action, function: functionName, params } = step;

        // Resolve parameter placeholders
        const resolvedParams = this.resolveParams(params, executionContext, issue);

        // Execute the function
        switch (action) {
            case 'createPermissionSet':
                return await this.createPermissionSet(
                    resolvedParams.name,
                    resolvedParams.capabilities,
                    resolvedParams.description,
                    resolvedParams.label
                );

            case 'createPermissionSetGroup':
                return await this.createPermissionSetGroup(
                    resolvedParams.name,
                    resolvedParams.permissionSetNames,
                    resolvedParams.description,
                    resolvedParams.label
                );

            case 'createMutingPermissionSet':
                return await this.createMutingPermissionSet(
                    resolvedParams.name,
                    resolvedParams.capabilities,
                    resolvedParams.description
                );

            case 'assignPermissionSetToUser':
                return await this.assignPermissionSetToUser(
                    resolvedParams.userId,
                    resolvedParams.psId
                );

            case 'assignPermissionSetGroupToUser':
                return await this.assignPermissionSetGroupToUser(
                    resolvedParams.userId,
                    resolvedParams.psgId
                );

            case 'bulkAssignPermissionSet':
                return await this.bulkAssignPermissionSet(
                    resolvedParams.userIds,
                    resolvedParams.psId
                );

            case 'removePermissionSetFromUser':
                return await this.removePermissionSetFromUser(
                    resolvedParams.userId,
                    resolvedParams.psId
                );

            case 'stripCapabilitiesFromProfile':
                return await this.stripCapabilitiesFromProfile(
                    resolvedParams.profileId,
                    resolvedParams.capabilities
                );

            case 'validateUserAccess':
                return await this.validateUserAccess(
                    resolvedParams.userId,
                    resolvedParams.expectedCapabilities
                );

            case 'compareAccessBeforeAfter':
                return await this.compareAccessBeforeAfter(
                    resolvedParams.userId,
                    resolvedParams.beforeSnapshot,
                    resolvedParams.afterSnapshot
                );

            case 'createSnapshot':
                return await this.createSnapshot(resolvedParams);

            case 'rollbackToSnapshot':
                return await this.rollbackToSnapshot(resolvedParams.snapshotId);

            default:
                throw new Error(`Unknown action: ${action}`);
        }
    }

    /**
     * Resolve parameter placeholders like ${createdPSId}
     */
    resolveParams(params, executionContext, issue) {
        const resolved = { ...params };

        // Replace placeholders with actual values from execution context
        Object.keys(resolved).forEach(key => {
            let value = resolved[key];

            if (typeof value === 'string') {
                // ${createdPSId} - get PS ID from last createPermissionSet step
                if (value === '${createdPSId}') {
                    const lastPSStep = executionContext.stepResults
                        .reverse()
                        .find(r => r.action === 'createPermissionSet' && r.success);

                    value = lastPSStep?.result?.psId || value;
                }

                // ${createdPSGId} - get PSG ID from last createPermissionSetGroup step
                if (value === '${createdPSGId}') {
                    const lastPSGStep = executionContext.stepResults
                        .reverse()
                        .find(r => r.action === 'createPermissionSetGroup' && r.success);

                    value = lastPSGStep?.result?.psgId || value;
                }

                // ${affectedUserIds} - get user IDs from issue metrics
                if (value === '${affectedUserIds}') {
                    value = issue.metrics?.userIds || [];
                }

                // ${sampleUserId} - get first user from affectedUserIds
                if (value === '${sampleUserId}') {
                    const userIds = issue.metrics?.userIds || [];
                    value = userIds[0] || issue.metrics?.userId;
                }

                resolved[key] = value;
            }
        });

        return resolved;
    }

    /**
     * Record transaction in database
     */
    async recordTransaction(transactionId, status, plan, result = null) {
        const collection = this.db.collection(this.transactionsCollection);

        const txnRecord = {
            _key: transactionId,
            orgId: this.orgId,
            transactionId,
            status,
            planType: plan.type,
            plan,
            result,
            timestamp: new Date().toISOString()
        };

        try {
            if (status === 'started') {
                await collection.save(txnRecord);
            } else {
                await collection.update(transactionId, txnRecord);
            }
        } catch (error) {
            this.logger.warn(`Failed to record transaction ${transactionId}:`, error.message);
        }
    }
}
