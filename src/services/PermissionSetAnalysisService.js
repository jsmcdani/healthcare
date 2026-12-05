/**
 * PermissionSetAnalysisService
 *
 * Multi-phase permission analysis following TechnicalDebtAnalysisService pattern.
 * Each issue includes executionPlan with actions referencing PermissionExecutionService.
 *
 * Dependencies:
 * - PermissionDiscoveryService must run first (populates Haven Layer)
 * - PermissionNormalizationService must run before analysis (generates capabilities)
 */

import PermissionNormalizationService from './PermissionNormalizationService.js';

export default class PermissionSetAnalysisService {
    constructor() {
        this.orchestrator = null; // Will be set by orchestrator
        this.salesforceService = null; // Will be set via setSalesforceService
        this.initialized = false;

        // Risk Matrix configuration
        this.riskConfig = {
            weights: {
                'sys.toxicPerms': 10,
                'obj.overCrud': 9,
                'fls.excess': 8,
                'profile.drift': 8
            },
            toxicPerms: [
                'ModifyAllData', 'ViewAllData', 'ManageUsers', 'AuthorApex',
                'CustomizeApplication', 'ModifyMetadata', 'ManageProfilesPermissionsets'
            ],
            severityBands: { low: [0, 24], medium: [25, 49], high: [50, 74], critical: [75, 100] }
        };
    }

    setSalesforceService(salesforceService) {
        this.salesforceService = salesforceService;
    }

    /**
     * Main analysis entry point - follows TechnicalDebtAnalysisService pattern
     */
    async analyzePermissionConsolidation(orgId, options = {}) {
        console.log(`🔍 Starting permission analysis for org ${orgId}...`);

        // Setup context for this analysis
        const db = this.orchestrator.arango.db;
        const redis = this.orchestrator.redisClient;
        const context = { db, redis, orgId };

        // Store context for other methods to use
        this.db = db;
        this.redis = redis;
        this.orgId = orgId;

        const analysisCollection = `org_${orgId}_permission_analysis`;

        const analysisReport = {
            orgId: orgId,
            analyzedAt: new Date().toISOString(),
            overallScore: 0,
            overallRiskScore: 0,
            categories: {
                profileDrift: { score: 0, issues: [] },
                toxicPermissions: { score: 0, issues: [] }
            },
            summary: { totalIssues: 0, criticalIssues: 0, executionPlansReady: 0 },
            recommendations: []
        };

        // Check discovery data exists in Layer 5 (ArangoDB Haven Layer)
        const usersCollection = db.collection(`org_${orgId}_users`);
        const profilesCollection = db.collection(`org_${orgId}_profiles`);
        const usersExists = await usersCollection.exists();
        const profilesExists = await profilesCollection.exists();

        if (!usersExists || !profilesExists) {
            throw new Error('Permission data not found in ArangoDB. Run /api/permission-discovery/discover first');
        }

        console.log('✅ Found permission data in Layer 5 (ArangoDB Haven Layer)');

        // Ensure normalization has been run (generate capabilities if not already done)
        console.log('🔄 Checking normalization status...');
        const normalizationService = new PermissionNormalizationService(context);
        const capCollection = db.collection(`org_${orgId}_capabilities`);
        const capExists = await capCollection.exists();

        if (!capExists || options.forceNormalization) {
            console.log('   Running normalization...');
            await normalizationService.normalizePermissions();
        } else {
            console.log('   ✅ Normalization already completed');
        }

        // Phase 1: Profile Drift
        console.log('📊 Phase 1: Analyzing profile drift...');
        await this.analyzeProfileDrift(analysisReport, options);

        // Phase 2: Toxic Permissions
        console.log('📊 Phase 2: Identifying toxic permissions...');
        await this.analyzeToxicPermissions(analysisReport, options);

        this.calculateScores(analysisReport);
        await this.storeAnalysis(analysisReport, analysisCollection, db);

        console.log(`✅ Analysis complete: ${analysisReport.summary.totalIssues} issues found`);
        return analysisReport;
    }

    async analyzeProfileDrift(report, options) {
        const profileBaselines = await this.getProfileBaselines();
        console.log(`   Found ${profileBaselines.length} profiles to analyze`);

        const profilesWithDrift = profileBaselines.filter(b => (b.driftRate || 0) >= 0.1);
        console.log(`   ${profilesWithDrift.length} profiles have drift >= 10%`);

        for (const baseline of profileBaselines) {
            if ((baseline.driftRate || 0) >= 0.1) {
                report.categories.profileDrift.issues.push({
                    severity: baseline.driftRate > 0.3 ? 'high' : 'medium',
                    priority: 'high',
                    category: 'profile-drift',
                    component: baseline.profileName || baseline.profileId,
                    description: `${Math.round(baseline.driftRate * 100)}% capability drift`,
                    metrics: { profileId: baseline.profileId, driftRate: baseline.driftRate },
                    impact: 'Inconsistent access; security risk',
                    recommendation: 'Consolidate into Permission Set Groups',
                    executionPlan: {
                        type: 'drift-consolidation',
                        actions: [
                            { step: 1, action: 'createPermissionSet', function: 'PermissionExecutionService.createPermissionSet' },
                            { step: 2, action: 'createPermissionSetGroup', function: 'PermissionExecutionService.createPermissionSetGroup' },
                            { step: 3, action: 'bulkAssignPermissionSet', function: 'PermissionExecutionService.bulkAssignPermissionSet' }
                        ],
                        estimatedRiskReduction: Math.round(baseline.driftRate * this.riskConfig.weights['profile.drift'])
                    },
                    executionStatus: { status: 'ready', completedSteps: [], errors: [] }
                });
            }
        }
    }

    async analyzeToxicPermissions(report, options) {
        const userCaps = await this.getAllUserCapabilities();

        for (const userCap of userCaps) {
            const toxicPerms = (userCap.capabilities || []).filter(cap => {
                if (!cap.startsWith('sysperm:')) return false;
                const permName = cap.split(':')[1];
                return this.riskConfig.toxicPerms.includes(permName);
            });

            if (toxicPerms.length > 0) {
                report.categories.toxicPermissions.issues.push({
                    severity: 'critical',
                    priority: 'high',
                    category: 'toxic-permissions',
                    component: userCap.userName || userCap.userId,
                    description: `${toxicPerms.length} toxic system permissions`,
                    metrics: { userId: userCap.userId, toxicPermissions: toxicPerms },
                    impact: 'HIGH SECURITY RISK',
                    recommendation: 'Isolate in dedicated Permission Sets',
                    executionPlan: {
                        type: 'toxic-isolation',
                        actions: [
                            { step: 1, action: 'createPermissionSet', function: 'PermissionExecutionService.createPermissionSet' },
                            { step: 2, action: 'assignPermissionSetToUser', function: 'PermissionExecutionService.assignPermissionSetToUser' },
                            { step: 3, action: 'stripCapabilitiesFromProfile', function: 'PermissionExecutionService.stripCapabilitiesFromProfile' }
                        ],
                        estimatedRiskReduction: toxicPerms.length * 10
                    },
                    executionStatus: { status: 'ready', completedSteps: [], errors: [] }
                });
            }
        }
    }

    async getProfileBaselines() {
        try {
            // Calculate drift based on PS/PSG ADD-ONS, not total capabilities
            // Drift = variation in ADDITIONAL permissions beyond profile baseline
            const query = `
                FOR profile IN org_${this.orgId}_profiles
                    // Get profile container PS (baseline capabilities)
                    LET containerPS = FIRST(
                        FOR ps IN org_${this.orgId}_permission_sets
                            FILTER ps.ProfileId == profile.Id AND ps.IsOwnedByProfile == true
                            RETURN ps.Id
                    )

                    // Get baseline capabilities from profile container PS
                    LET baselineCapabilities = (
                        FOR cap IN org_${this.orgId}_capabilities
                            FILTER cap.parentId == containerPS
                            RETURN cap.capabilityKey
                    )
                    LET baselineCount = LENGTH(baselineCapabilities)

                    // Get users with this profile
                    LET profileUsers = (
                        FOR user IN org_${this.orgId}_users
                            FILTER user.ProfileId == profile.Id
                            RETURN user.Id
                    )

                    // For each user, calculate ADDITIONAL capabilities (beyond baseline)
                    LET userAddonCounts = (
                        FOR userId IN profileUsers
                            LET userEffectiveCaps = FIRST(
                                FOR uc IN org_${this.orgId}_user_capabilities
                                    FILTER uc.userId == userId
                                    RETURN uc
                            )
                            LET totalCaps = userEffectiveCaps.capabilityCount || 0
                            LET addonCaps = totalCaps - baselineCount
                            RETURN addonCaps
                    )

                    // Calculate drift based on variation in ADD-ON capabilities
                    LET avgAddons = AVERAGE(userAddonCounts)
                    LET addonVariance = VARIANCE(userAddonCounts)
                    LET driftRate = addonVariance > 0 && avgAddons > 0 ? (STDDEV(userAddonCounts) / (avgAddons + baselineCount)) : 0

                    FILTER LENGTH(profileUsers) > 0
                    RETURN {
                        profileId: profile.Id,
                        profileName: profile.Name,
                        userCount: LENGTH(profileUsers),
                        baselineCapabilities: baselineCount,
                        avgAddonCapabilities: avgAddons,
                        driftRate: driftRate
                    }
            `;

            const cursor = await this.db.query(query);
            return await cursor.all();
        } catch (error) {
            console.error('Error getting profile baselines:', error);
            return [];
        }
    }

    async getAllUserCapabilities() {
        try {
            const collection = this.db.collection(`org_${this.orgId}_user_capabilities`);
            const cursor = await collection.all();
            return await cursor.all();
        } catch (error) {
            console.error('Error getting user capabilities:', error);
            return [];
        }
    }

    calculateScores(report) {
        let total = 0, critical = 0, plansReady = 0;

        Object.values(report.categories).forEach(cat => {
            total += cat.issues.length;
            cat.issues.forEach(issue => {
                if (issue.severity === 'critical') critical++;
                if (issue.executionPlan) plansReady++;
            });
        });

        report.summary = { totalIssues: total, criticalIssues: critical, executionPlansReady: plansReady };
        report.overallScore = Math.round((critical / Math.max(1, total)) * 100);
    }

    async storeAnalysis(report, analysisCollection, db) {
        const collection = db.collection(analysisCollection);
        if (!await collection.exists()) {
            await db.createCollection(analysisCollection);
        }
        await collection.save({ _key: `analysis_${Date.now()}`, ...report });
    }
}
