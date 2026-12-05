/**
 * Permission Security Audit Service
 *
 * Performs comprehensive security analysis using HAVEN LAYER permission graph.
 * Uses graph traversals for fast, accurate analysis of:
 * 1. Toxic system permissions (ModifyAllData, ViewAllData, etc.)
 * 2. Over-permissive object CRUD access
 * 3. Field-level security violations on PII
 * 4. Permission Set sprawl
 *
 * Recommendations align with Profile → PSG migration:
 * - Strip violations from profiles
 * - Create Permission Set Bricks
 * - Stack into Permission Set Groups
 */

import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs/promises';
import { cachedLLMCall } from '../utils/cachedLLM.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class PermissionSecurityAuditService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.serviceName = 'PermissionSecurityAuditService';
    this.logger = orchestrator.logger;
    this.db = null;
    this.redis = null;
    this.initialized = false;

    // AI configuration - no hardcoded permission criteria
    this.config = {
      modelProvider: 'ANTHROPIC',
      temperature: 0.2,
      maxTokens: 4000,

      // Known toxic system permissions (universally dangerous)
      toxicSystemPermissions: [
        'ModifyAllData', 'ViewAllData', 'ManageUsers', 'AuthorApex',
        'CustomizeApplication', 'ModifyMetadata', 'ManageProfilesPermissionsets',
        'ManageRoles', 'ManageSandboxes', 'ManageLoginAccessPolicies'
      ],

      // PII field patterns for field-level security analysis
      piiFieldPatterns: [
        'SSN', 'Social_Security', 'Tax_ID', 'EIN',
        'Credit_Card', 'Card_Number', 'CVV',
        'Bank_Account', 'Routing_Number',
        'Passport', 'Drivers_License',
        'Date_of_Birth', 'DOB', 'Birth_Date',
        'Salary', 'Compensation', 'Income',
        'Medical', 'Health', 'Diagnosis',
        'Password', 'Secret', 'Token', 'API_Key'
      ],

      // Sensitive objects that require careful access control
      sensitiveObjects: [
        'User', 'Profile', 'PermissionSet', 'PermissionSetAssignment',
        'PermissionSetGroup', 'UserRole', 'Group',
        'AuthSession', 'LoginHistory', 'SetupAuditTrail'
      ]
    };
  }

  async initialize() {
    try {
      this.logger.info('Initializing PermissionSecurityAuditService');

      if (!this.orchestrator.llmService) {
        throw new Error('LLM service not available');
      }

      if (!this.orchestrator.arango?.db) {
        throw new Error('ArangoDB (HAVEN LAYER) not available');
      }

      this.db = this.orchestrator.arango.db;
      this.redis = this.orchestrator.redisClient || this.orchestrator.cache;

      await this.loadPromptTemplate();

      this.initialized = true;
      this.logger.info('✅ PermissionSecurityAuditService initialized (HAVEN LAYER)');

      return { success: true, service: this.serviceName };
    } catch (error) {
      this.logger.error('Failed to initialize PermissionSecurityAuditService:', error);
      throw error;
    }
  }

  async loadPromptTemplate() {
    try {
      const promptPath = path.join(
        __dirname,
        '../prompts/service/PermissionSecurityAuditService/analyze-permission-issue.md'
      );

      this.promptTemplate = await fs.readFile(promptPath, 'utf-8');
      this.logger.info('Loaded prompt template for permission security analysis');
    } catch (error) {
      this.logger.error('Failed to load prompt template:', error);
      throw new Error('Could not load AI prompt template');
    }
  }

  /**
   * Analyze profile membership - statistical analysis of all profiles
   * Returns user counts, permission counts, profile types
   */
  async analyzeProfileMembership(orgId) {
    this.logger.info('📊 Analyzing profile membership across organization', { orgId });

    try {
      const query = `
        FOR profile IN org_${orgId}_profiles

          // Get all users with this profile
          LET profileUsers = (
            FOR user IN org_${orgId}_users
              FILTER user.ProfileId == profile.Id
              RETURN {
                userId: user.Id,
                userName: user.Name,
                email: user.Email,
                isActive: user.IsActive
              }
          )

          // Get object permissions for this profile
          LET objectPerms = (
            FOR perm IN org_${orgId}_object_permissions
              FILTER perm.ParentId == profile.Id
              RETURN perm
          )

          // Get field permissions for this profile
          LET fieldPerms = (
            FOR perm IN org_${orgId}_field_permissions
              FILTER perm.ParentId == profile.Id
              RETURN perm
          )

          // Get Permission Sets assigned to users with this profile
          LET assignedPSCount = LENGTH(UNIQUE(
            FOR user IN profileUsers
              FOR ps, edge IN 1..1 OUTBOUND user org_${orgId}_e_user_assigned_ps
                RETURN ps.Id
          ))

          // Determine if this is a Standard Salesforce profile
          LET isStandardProfile = (
            profile.Name IN [
              'System Administrator', 'Standard User', 'Standard Platform User',
              'Marketing User', 'Contract Manager', 'Solution Manager',
              'Read Only', 'Minimum Access - Salesforce', 'Chatter Free User',
              'Chatter Moderator User', 'Chatter External User', 'Force.com - Free User',
              'Force.com - App Subscription User', 'High Volume Customer Portal',
              'Authenticated Website', 'Partner User', 'Customer Portal Manager',
              'Customer Community User', 'Customer Community Plus User',
              'Partner Community User', 'Partner Community Login User',
              'Gold Partner User', 'Silver Partner User'
            ]
          )

          SORT LENGTH(profileUsers) DESC

          RETURN {
            profileId: profile.Id,
            profileName: profile.Name,
            description: profile.Description,
            isStandardProfile: isStandardProfile,
            userCount: LENGTH(profileUsers),
            activeUserCount: LENGTH(profileUsers[* FILTER CURRENT.isActive == true]),
            users: profileUsers,
            permissionCounts: {
              objectPermissions: LENGTH(objectPerms),
              fieldPermissions: LENGTH(fieldPerms),
              assignedPermissionSets: assignedPSCount
            },
            // Categorize for consolidation analysis
            consolidationCategory: (
              LENGTH(profileUsers) == 0 ? 'zero-users' :
              LENGTH(profileUsers) <= 2 ? 'low-users' :
              isStandardProfile ? 'standard-profile' :
              'active-profile'
            )
          }
      `;

      const cursor = await this.db.query(query);
      const profiles = await cursor.all();

      // Calculate summary statistics
      const summary = {
        totalProfiles: profiles.length,
        standardProfiles: profiles.filter(p => p.isStandardProfile).length,
        customProfiles: profiles.filter(p => !p.isStandardProfile).length,
        zeroUserProfiles: profiles.filter(p => p.userCount === 0).length,
        lowUserProfiles: profiles.filter(p => p.userCount > 0 && p.userCount <= 2).length,
        activeProfiles: profiles.filter(p => p.userCount > 2).length,
        totalUsers: profiles.reduce((sum, p) => sum + p.userCount, 0)
      };

      this.logger.info('✅ Profile membership analysis completed', {
        orgId,
        totalProfiles: summary.totalProfiles,
        zeroUsers: summary.zeroUserProfiles,
        lowUsers: summary.lowUserProfiles
      });

      return {
        orgId,
        analyzedAt: new Date().toISOString(),
        summary,
        profiles
      };

    } catch (error) {
      this.logger.error('❌ Profile membership analysis failed:', error);
      throw error;
    }
  }

  /**
   * Analyze profile consolidation opportunities
   * Identifies profiles to archive, merge, or migrate based on membership and best practices
   */
  async analyzeProfileConsolidation(orgId, membershipData) {
    this.logger.info('🔄 Analyzing profile consolidation opportunities', { orgId });

    try {
      const recommendations = [];

      // Get profile membership data if not provided
      const membership = membershipData || await this.analyzeProfileMembership(orgId);
      const profiles = membership.profiles;

      // 1. Identify zero-user profiles (candidates for archiving)
      const zeroUserProfiles = profiles.filter(p => p.userCount === 0);
      for (const profile of zeroUserProfiles) {
        recommendations.push({
          type: 'archive',
          priority: 'low',
          profileId: profile.profileId,
          profileName: profile.profileName,
          reason: 'No users assigned to this profile',
          action: 'Archive profile - no users assigned',
          details: {
            userCount: 0,
            objectPermissions: profile.permissionCounts.objectPermissions,
            fieldPermissions: profile.permissionCounts.fieldPermissions
          }
        });
      }

      // 2. Identify low-user profiles (1-2 users - candidates for merging)
      const lowUserProfiles = profiles.filter(p => p.userCount > 0 && p.userCount <= 2);
      for (const profile of lowUserProfiles) {
        // Find similar profiles with more users using Jaccard
        const similarProfiles = await this.findSimilarProfiles(orgId, profile, profiles.filter(p => p.userCount > 2));

        recommendations.push({
          type: 'merge',
          priority: 'medium',
          profileId: profile.profileId,
          profileName: profile.profileName,
          reason: `Only ${profile.userCount} user(s) - inefficient to maintain separate profile`,
          action: profile.userCount === 1
            ? `Reassign user to similar profile + create PS Brick for unique permissions`
            : `Reassign ${profile.userCount} users to similar profile + create PS Bricks for unique permissions`,
          details: {
            userCount: profile.userCount,
            users: profile.users,
            similarProfiles: similarProfiles.slice(0, 3),
            objectPermissions: profile.permissionCounts.objectPermissions,
            fieldPermissions: profile.permissionCounts.fieldPermissions
          }
        });
      }

      // 3. Identify standard Salesforce profiles (best practice: use custom profiles)
      const standardProfiles = profiles.filter(p => p.isStandardProfile && p.userCount > 0);
      for (const profile of standardProfiles) {
        const isMinimumAccess = profile.profileName === 'Minimum Access - Salesforce';

        recommendations.push({
          type: isMinimumAccess ? 'keep-standard' : 'clone-to-custom',
          priority: isMinimumAccess ? 'info' : 'high',
          profileId: profile.profileId,
          profileName: profile.profileName,
          reason: isMinimumAccess
            ? 'Minimum Access profile is the recommended baseline for PS-led security'
            : 'Standard profiles are managed by Salesforce and less configurable',
          action: isMinimumAccess
            ? 'KEEP - This is best practice baseline profile for PS-led architecture'
            : `Clone to custom profile → Migrate ${profile.userCount} users → Grant additional capabilities via PS Bricks`,
          details: {
            userCount: profile.userCount,
            isStandardProfile: true,
            recommendedApproach: isMinimumAccess
              ? 'Use as baseline + Permission Set Groups for all capabilities'
              : 'Create custom profile clone for better control and configurability'
          }
        });
      }

      // 4. Calculate Jaccard similarity matrix for all active profiles (affinity clustering)
      const activeProfiles = profiles.filter(p => p.userCount > 2 && !p.isStandardProfile);
      const similarityMatrix = await this.calculateProfileSimilarityMatrix(orgId, activeProfiles);

      // Find profiles with high similarity (≥70%) - consolidation candidates
      for (const pair of similarityMatrix.filter(s => s.jaccardScore >= 0.70)) {
        recommendations.push({
          type: 'affinity-consolidation',
          priority: 'medium',
          profileId: pair.profile1Id,
          profileName: pair.profile1Name,
          reason: `${Math.round(pair.jaccardScore * 100)}% permission overlap with "${pair.profile2Name}"`,
          action: `Consider consolidating into single profile + PS Bricks for differences`,
          details: {
            similarProfileId: pair.profile2Id,
            similarProfileName: pair.profile2Name,
            jaccardScore: pair.jaccardScore,
            profile1Users: pair.profile1UserCount,
            profile2Users: pair.profile2UserCount,
            totalUsersAffected: pair.profile1UserCount + pair.profile2UserCount
          }
        });
      }

      // Sort recommendations by priority
      const priorityOrder = { high: 0, medium: 1, low: 2, info: 3 };
      recommendations.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);

      const summary = {
        totalRecommendations: recommendations.length,
        archiveCandidates: recommendations.filter(r => r.type === 'archive').length,
        mergeCandidates: recommendations.filter(r => r.type === 'merge').length,
        cloneCandidates: recommendations.filter(r => r.type === 'clone-to-custom').length,
        affinityCandidates: recommendations.filter(r => r.type === 'affinity-consolidation').length,
        estimatedProfileReduction: zeroUserProfiles.length + lowUserProfiles.length + (similarityMatrix.filter(s => s.jaccardScore >= 0.70).length)
      };

      this.logger.info('✅ Profile consolidation analysis completed', {
        orgId,
        totalRecommendations: summary.totalRecommendations,
        estimatedReduction: summary.estimatedProfileReduction
      });

      return {
        orgId,
        analyzedAt: new Date().toISOString(),
        summary,
        recommendations
      };

    } catch (error) {
      this.logger.error('❌ Profile consolidation analysis failed:', error);
      throw error;
    }
  }

  /**
   * Find similar profiles based on permission overlap (Jaccard similarity)
   */
  async findSimilarProfiles(orgId, targetProfile, candidateProfiles) {
    try {
      const results = [];

      for (const candidate of candidateProfiles) {
        // Skip if same profile
        if (candidate.profileId === targetProfile.profileId) continue;

        // Calculate Jaccard similarity
        const similarity = await this.calculateProfileJaccard(orgId, targetProfile.profileId, candidate.profileId);

        results.push({
          profileId: candidate.profileId,
          profileName: candidate.profileName,
          userCount: candidate.userCount,
          jaccardScore: similarity
        });
      }

      // Sort by similarity descending
      results.sort((a, b) => b.jaccardScore - a.jaccardScore);

      return results;

    } catch (error) {
      this.logger.warn('Failed to find similar profiles:', error.message);
      return [];
    }
  }

  /**
   * Calculate Jaccard similarity between two profiles
   */
  async calculateProfileJaccard(orgId, profileId1, profileId2) {
    try {
      const query = `
        // Get all permissions for profile 1
        LET p1ObjPerms = (
          FOR perm IN org_${orgId}_object_permissions
            FILTER perm.ParentId == @profileId1
            RETURN CONCAT(perm.SobjectType, ':',
              perm.PermissionsCreate ? 'C' : '',
              perm.PermissionsRead ? 'R' : '',
              perm.PermissionsEdit ? 'E' : '',
              perm.PermissionsDelete ? 'D' : '',
              perm.permissionsViewAllRecords ? 'VA' : '',
              perm.permissionsModifyAllRecords ? 'MA' : ''
            )
        )

        LET p1FieldPerms = (
          FOR perm IN org_${orgId}_field_permissions
            FILTER perm.ParentId == @profileId1
            RETURN CONCAT(perm.SobjectType, '.', perm.Field, ':',
              perm.PermissionsRead ? 'R' : '',
              perm.PermissionsEdit ? 'E' : ''
            )
        )

        // Get all permissions for profile 2
        LET p2ObjPerms = (
          FOR perm IN org_${orgId}_object_permissions
            FILTER perm.ParentId == @profileId2
            RETURN CONCAT(perm.SobjectType, ':',
              perm.PermissionsCreate ? 'C' : '',
              perm.PermissionsRead ? 'R' : '',
              perm.PermissionsEdit ? 'E' : '',
              perm.PermissionsDelete ? 'D' : '',
              perm.permissionsViewAllRecords ? 'VA' : '',
              perm.permissionsModifyAllRecords ? 'MA' : ''
            )
        )

        LET p2FieldPerms = (
          FOR perm IN org_${orgId}_field_permissions
            FILTER perm.ParentId == @profileId2
            RETURN CONCAT(perm.SobjectType, '.', perm.Field, ':',
              perm.PermissionsRead ? 'R' : '',
              perm.PermissionsEdit ? 'E' : ''
            )
        )

        // Combine object + field permissions
        LET p1All = UNION(p1ObjPerms, p1FieldPerms)
        LET p2All = UNION(p2ObjPerms, p2FieldPerms)

        // Calculate Jaccard
        LET intersection = LENGTH(INTERSECTION(p1All, p2All))
        LET union = LENGTH(UNION(p1All, p2All))
        LET jaccard = union > 0 ? intersection / union : 0

        RETURN jaccard
      `;

      const cursor = await this.db.query(query, { profileId1, profileId2 });
      const results = await cursor.all();

      return results[0] || 0;

    } catch (error) {
      this.logger.warn('Failed to calculate Jaccard similarity:', error.message);
      return 0;
    }
  }

  /**
   * Calculate similarity matrix for all profiles (affinity clustering)
   */
  async calculateProfileSimilarityMatrix(orgId, profiles) {
    try {
      const matrix = [];

      // Compare each profile with every other profile
      for (let i = 0; i < profiles.length; i++) {
        for (let j = i + 1; j < profiles.length; j++) {
          const profile1 = profiles[i];
          const profile2 = profiles[j];

          const jaccard = await this.calculateProfileJaccard(orgId, profile1.profileId, profile2.profileId);

          matrix.push({
            profile1Id: profile1.profileId,
            profile1Name: profile1.profileName,
            profile1UserCount: profile1.userCount,
            profile2Id: profile2.profileId,
            profile2Name: profile2.profileName,
            profile2UserCount: profile2.userCount,
            jaccardScore: jaccard
          });
        }
      }

      // Sort by similarity descending
      matrix.sort((a, b) => b.jaccardScore - a.jaccardScore);

      return matrix;

    } catch (error) {
      this.logger.warn('Failed to calculate similarity matrix:', error.message);
      return [];
    }
  }

  /**
   * Analyze ALL permissions on ALL profiles (comprehensive least-privilege analysis)
   * No hardcoded filters - AI determines what's appropriate
   */
  async analyzeAllProfilePermissions(orgId) {
    this.logger.info('🔍 Analyzing ALL permissions on ALL profiles (holistic approach)');

    try {
      const profileAnalysis = [];

      // Query ALL profiles with ALL their permissions
      const query = `
        FOR profile IN org_${orgId}_profiles

          // Get all users with this profile
          LET profileUsers = (
            FOR user IN org_${orgId}_users
              FILTER user.ProfileId == profile.Id
              RETURN {
                userId: user.Id,
                userName: user.Name,
                email: user.Email
              }
          )

          // Skip profiles with no users (already handled in consolidation)
          FILTER LENGTH(profileUsers) > 0

          // Get Permission Sets assigned to users with this profile
          LET assignedPermissionSets = UNIQUE(
            FOR user IN profileUsers
              FOR ps, edge IN 1..1 OUTBOUND user org_${orgId}_e_user_assigned_ps
                RETURN ps.Id
          )

          // Find Profile-based PermissionSet (Profiles ARE PermissionSets with IsOwnedByProfile = true)
          LET profilePermissionSet = FIRST(
            FOR ps IN org_${orgId}_permission_sets
              FILTER ps.ProfileId == profile.Id AND ps.IsOwnedByProfile == true
              RETURN ps
          )

          // Get ALL object permissions for this profile via its PermissionSet
          LET profileObjectPerms = (
            FOR perm IN org_${orgId}_object_permissions
              FILTER perm.ParentId == profilePermissionSet.Id
              RETURN {
                sobjectType: perm.SobjectType,
                create: perm.PermissionsCreate,
                read: perm.PermissionsRead,
                edit: perm.PermissionsEdit,
                delete: perm.PermissionsDelete,
                viewAll: perm.PermissionsViewAllRecords,
                modifyAll: perm.PermissionsModifyAllRecords
              }
          )

          // Get ALL field permissions for this profile via its PermissionSet
          LET profileFieldPerms = (
            FOR perm IN org_${orgId}_field_permissions
              FILTER perm.ParentId == profilePermissionSet.Id
              RETURN {
                sobjectType: perm.SobjectType,
                field: perm.Field,
                read: perm.PermissionsRead,
                edit: perm.PermissionsEdit
              }
          )

          // Get ALL object permissions from assigned Permission Sets
          LET psObjectPerms = (
            FOR perm IN org_${orgId}_object_permissions
              FILTER perm.ParentId IN assignedPermissionSets
              RETURN {
                permissionSetId: perm.ParentId,
                sobjectType: perm.SobjectType,
                create: perm.PermissionsCreate,
                read: perm.PermissionsRead,
                edit: perm.PermissionsEdit,
                delete: perm.PermissionsDelete,
                viewAll: perm.permissionsViewAllRecords,
                modifyAll: perm.permissionsModifyAllRecords
              }
          )

          // Get ALL field permissions from assigned Permission Sets
          LET psFieldPerms = (
            FOR perm IN org_${orgId}_field_permissions
              FILTER perm.ParentId IN assignedPermissionSets
              RETURN {
                permissionSetId: perm.ParentId,
                sobjectType: perm.SobjectType,
                field: perm.Field,
                read: perm.PermissionsRead,
                edit: perm.PermissionsEdit
              }
          )

          // Count objects with elevated permissions
          LET elevatedObjectCount = LENGTH(
            FOR perm IN profileObjectPerms
              FILTER perm.viewAll == true OR perm.modifyAll == true
              RETURN 1
          )

          RETURN {
            profileId: profile.Id,
            profileName: profile.Name,
            description: profile.Description,
            isStandardProfile: profile.Name IN [
              'System Administrator', 'Standard User', 'Standard Platform User',
              'Marketing User', 'Contract Manager', 'Solution Manager',
              'Read Only', 'Minimum Access - Salesforce'
            ],
            userCount: LENGTH(profileUsers),
            users: profileUsers,
            permissionSummary: {
              totalObjectPerms: LENGTH(profileObjectPerms),
              totalFieldPerms: LENGTH(profileFieldPerms),
              elevatedObjectPerms: elevatedObjectCount,
              assignedPermissionSetCount: LENGTH(assignedPermissionSets)
            },
            // ALL permissions (no filtering)
            profileObjectPermissions: profileObjectPerms,
            profileFieldPermissions: profileFieldPerms,
            permissionSetObjectPermissions: psObjectPerms,
            permissionSetFieldPermissions: psFieldPerms,
            assignedPermissionSetIds: assignedPermissionSets
          }
      `;

      const cursor = await this.db.query(query);
      const profiles = await cursor.all();

      this.logger.info(`✅ Analyzed ${profiles.length} profiles with complete permission sets`);

      return {
        orgId,
        analyzedAt: new Date().toISOString(),
        profileCount: profiles.length,
        profiles
      };

    } catch (error) {
      this.logger.error('❌ Comprehensive permission analysis failed:', error);
      throw error;
    }
  }

  /**
   * Run comprehensive security audit using HAVEN LAYER graph
   * Detects REAL security anti-patterns (no placeholder findings)
   */
  async runSecurityAudit(orgId) {
    this.logger.info('🔒 Running PROFILE permission security audit', { orgId });

    try {
      const findings = [];

      // 1. Toxic system permissions (critical - universally dangerous)
      const toxicPerms = await this.analyzeToxicSystemPermissions(orgId);
      findings.push(...toxicPerms);
      this.logger.info(`Found ${toxicPerms.length} toxic permission violations`);

      // 2. Excessive custom profiles (anti-pattern: too many profiles)
      const excessiveProfiles = await this.analyzeExcessiveCustomProfiles(orgId);
      findings.push(...excessiveProfiles);
      this.logger.info(`Found ${excessiveProfiles.length} excessive profile anti-patterns`);

      // 3. Unused profiles with dangerous permissions
      const unusedProfiles = await this.analyzeUnusedProfilesWithDangerousPerms(orgId);
      findings.push(...unusedProfiles);
      this.logger.info(`Found ${unusedProfiles.length} unused profiles with dangerous permissions`);

      // 4. Profiles with metadata/configuration access (should be in PS)
      const metadataAccess = await this.analyzeProfilesWithMetadataAccess(orgId);
      findings.push(...metadataAccess);
      this.logger.info(`Found ${metadataAccess.length} profiles with metadata access`);

      // 5. System Administrator profile over-assignment
      const sysAdminOveruse = await this.analyzeSysAdminOverAssignment(orgId);
      findings.push(...sysAdminOveruse);
      this.logger.info(`Found ${sysAdminOveruse.length} sys admin over-assignment issues`);

      // 6. Over-permissive object access (ViewAll/ModifyAll on sensitive objects)
      const overPermissive = await this.analyzeOverPermissiveAccess(orgId);
      findings.push(...overPermissive);
      this.logger.info(`Found ${overPermissive.length} over-permissive access violations`);

      // 7. PII field exposure
      const piiExposure = await this.analyzeFieldLevelSecurity(orgId);
      findings.push(...piiExposure);
      this.logger.info(`Found ${piiExposure.length} PII field exposure violations`);

      // 8. Permission Set sprawl
      const psSprawl = await this.analyzePermissionSetSprawl(orgId);
      findings.push(...psSprawl);
      this.logger.info(`Found ${psSprawl.length} permission set sprawl issues`);

      const summary = {
        totalFindings: findings.length,
        toxicPermissionViolations: toxicPerms.length,
        excessiveProfileAntiPatterns: excessiveProfiles.length,
        unusedDangerousProfiles: unusedProfiles.length,
        metadataAccessViolations: metadataAccess.length,
        sysAdminOveruseFindings: sysAdminOveruse.length,
        overPermissiveAccessViolations: overPermissive.length,
        piiExposureViolations: piiExposure.length,
        permissionSetSprawlIssues: psSprawl.length
      };

      this.logger.info('✅ PROFILE security audit completed', { orgId, summary });

      return {
        orgId,
        auditedAt: new Date().toISOString(),
        summary,
        findings
      };

    } catch (error) {
      this.logger.error('❌ Security audit failed:', error);
      throw error;
    }
  }

  /**
   * Analyze toxic system permissions on PROFILES (not users, not drift)
   * Checks profiles collection for toxic permissions like ModifyAllData, ViewAllData
   */
  async analyzeToxicSystemPermissions(orgId) {
    const findings = [];

    // Query profiles directly for toxic permissions
    // Salesforce stores permissions as PermissionsModifyAllData, PermissionsViewAllData, etc.
    const query = `
      FOR profile IN org_${orgId}_profiles
        // Check profile for toxic system permissions (stored as Permissions + permName)
        LET toxicPerms = (
          FOR perm IN ${JSON.stringify(this.config.toxicSystemPermissions)}
            FILTER profile[CONCAT('Permissions', perm)] == true
            RETURN perm
        )

        FILTER LENGTH(toxicPerms) > 0

        // Count users with this profile
        LET userCount = LENGTH(
          FOR user IN org_${orgId}_users
            FILTER user.ProfileId == profile.Id
            RETURN 1
        )

        RETURN {
          profileId: profile.Id,
          profileName: profile.Name,
          toxicPermissions: toxicPerms,
          userCount: userCount
        }
    `;

    try {
      const cursor = await this.db.query(query);
      const results = await cursor.all();

      for (const result of results) {
        for (const perm of result.toxicPermissions) {
          findings.push({
            findingType: 'toxic-system-permission',
            severity: 'critical',
            profileId: result.profileId,
            profileName: result.profileName,
            component: result.profileName,
            category: 'toxic-permissions',
            description: `Profile has toxic permission: ${perm}`,
            details: {
              permission: perm,
              userCount: result.userCount
            },
            recommendation: `Strip ${perm} from profile → Create PS Brick "Elevated_${perm}" → Add to PSG for authorized admins only`
          });
        }
      }
    } catch (error) {
      this.logger.warn('Toxic permissions check skipped:', error.message);
    }

    return findings;
  }

  /**
   * Detect excessive custom profiles (anti-pattern: too many profiles)
   * Best practice: Use Standard User + PSGs, minimal custom profiles
   */
  async analyzeExcessiveCustomProfiles(orgId) {
    const findings = [];

    try {
      const query = `
        LET customProfiles = (
          FOR profile IN org_${orgId}_profiles
            FILTER profile.Name NOT IN [
              'System Administrator', 'Standard User', 'Standard Platform User',
              'Marketing User', 'Contract Manager', 'Solution Manager',
              'Read Only', 'Minimum Access - Salesforce', 'Chatter Free User',
              'Chatter Moderator User', 'Chatter External User', 'Force.com - Free User',
              'Force.com - App Subscription User', 'High Volume Customer Portal',
              'Authenticated Website', 'Partner User', 'Customer Portal Manager',
              'Customer Community User', 'Customer Community Plus User',
              'Partner Community User', 'Partner Community Login User',
              'Gold Partner User', 'Silver Partner User'
            ]
            RETURN 1
        )

        LET customProfileCount = LENGTH(customProfiles)

        RETURN {
          customProfileCount: customProfileCount
        }
      `;

      const cursor = await this.db.query(query);
      const results = await cursor.all();
      const customProfileCount = results[0]?.customProfileCount || 0;

      // Flag if more than 10 custom profiles (anti-pattern threshold)
      if (customProfileCount > 10) {
        findings.push({
          findingType: 'excessive-custom-profiles',
          severity: 'high',
          profileId: null,
          profileName: 'Organization-wide',
          component: 'Profile Architecture',
          category: 'security-anti-pattern',
          description: `Organization has ${customProfileCount} custom profiles (best practice: ≤10)`,
          details: {
            customProfileCount: customProfileCount,
            threshold: 10,
            excess: customProfileCount - 10
          },
          recommendation: `Consolidate ${customProfileCount - 10} custom profiles → Use "Standard User" + Permission Set Groups → Reduce profile sprawl`
        });
      }
    } catch (error) {
      this.logger.warn('Excessive profiles check skipped:', error.message);
    }

    return findings;
  }

  /**
   * Detect unused profiles with dangerous permissions
   * Security risk: Unused profiles with elevated permissions are attack vectors
   */
  async analyzeUnusedProfilesWithDangerousPerms(orgId) {
    const findings = [];

    try {
      const query = `
        FOR profile IN org_${orgId}_profiles
          // Count active users with this profile
          LET userCount = LENGTH(
            FOR user IN org_${orgId}_users
              FILTER user.ProfileId == profile.Id
              RETURN 1
          )

          // Only analyze profiles with 0-2 users
          FILTER userCount <= 2

          // Check for dangerous permissions
          LET toxicPerms = (
            FOR perm IN ${JSON.stringify(this.config.toxicSystemPermissions)}
              FILTER profile[CONCAT('Permissions', perm)] == true
              RETURN perm
          )

          // Get elevated object permissions (ViewAll/ModifyAll)
          LET elevatedObjectPerms = (
            FOR objPerm IN org_${orgId}_object_permissions
              FILTER objPerm.ParentId == profile.Id
              FILTER objPerm.permissionsViewAllRecords == true OR objPerm.permissionsModifyAllRecords == true
              RETURN objPerm.SobjectType
          )

          // Flag if has toxic perms OR elevated object access
          FILTER LENGTH(toxicPerms) > 0 OR LENGTH(elevatedObjectPerms) > 0

          RETURN {
            profileId: profile.Id,
            profileName: profile.Name,
            userCount: userCount,
            toxicPermissions: toxicPerms,
            elevatedObjects: elevatedObjectPerms
          }
      `;

      const cursor = await this.db.query(query);
      const results = await cursor.all();

      for (const result of results) {
        const dangerousPerms = [
          ...result.toxicPermissions,
          ...result.elevatedObjects.map(obj => `${obj} ViewAll/ModifyAll`)
        ];

        findings.push({
          findingType: 'unused-profile-dangerous-perms',
          severity: result.userCount === 0 ? 'high' : 'medium',
          profileId: result.profileId,
          profileName: result.profileName,
          component: result.profileName,
          category: 'security-anti-pattern',
          description: `Unused profile (${result.userCount} users) with dangerous permissions: ${dangerousPerms.slice(0, 3).join(', ')}${dangerousPerms.length > 3 ? '...' : ''}`,
          details: {
            userCount: result.userCount,
            toxicPermissions: result.toxicPermissions,
            elevatedObjects: result.elevatedObjects,
            totalDangerousPerms: dangerousPerms.length
          },
          recommendation: result.userCount === 0
            ? `Archive profile - no users assigned and has dangerous permissions`
            : `Review ${result.userCount} user(s) → Reassign to Standard User + PSG → Archive profile`
        });
      }
    } catch (error) {
      this.logger.warn('Unused profiles check skipped:', error.message);
    }

    return findings;
  }

  /**
   * Detect profiles with metadata/configuration access
   * Best practice: Metadata access should be in Permission Sets, not profiles
   */
  async analyzeProfilesWithMetadataAccess(orgId) {
    const findings = [];

    const metadataPermissions = [
      'CustomizeApplication',
      'ModifyMetadata',
      'ManageProfilesPermissionsets',
      'AuthorApex',
      'ViewSetup',
      'ManageRoles'
    ];

    try {
      const query = `
        FOR profile IN org_${orgId}_profiles
          // Skip System Administrator (expected to have metadata access)
          FILTER profile.Name != 'System Administrator'

          // Check for metadata permissions
          LET metadataPerms = (
            FOR perm IN ${JSON.stringify(metadataPermissions)}
              FILTER profile[CONCAT('Permissions', perm)] == true
              RETURN perm
          )

          FILTER LENGTH(metadataPerms) > 0

          // Count users with this profile
          LET userCount = LENGTH(
            FOR user IN org_${orgId}_users
              FILTER user.ProfileId == profile.Id
              RETURN 1
          )

          RETURN {
            profileId: profile.Id,
            profileName: profile.Name,
            userCount: userCount,
            metadataPermissions: metadataPerms
          }
      `;

      const cursor = await this.db.query(query);
      const results = await cursor.all();

      for (const result of results) {
        findings.push({
          findingType: 'profile-metadata-access',
          severity: 'high',
          profileId: result.profileId,
          profileName: result.profileName,
          component: result.profileName,
          category: 'security-anti-pattern',
          description: `Profile has metadata access: ${result.metadataPermissions.join(', ')} (should be in PS)`,
          details: {
            userCount: result.userCount,
            metadataPermissions: result.metadataPermissions
          },
          recommendation: `Strip metadata permissions from profile → Create PS Brick "Metadata_Admin" → Add to PSG for authorized admins only`
        });
      }
    } catch (error) {
      this.logger.warn('Metadata access check skipped:', error.message);
    }

    return findings;
  }

  /**
   * Detect System Administrator profile over-assignment
   * Security risk: Too many sys admins = too much blast radius
   */
  async analyzeSysAdminOverAssignment(orgId) {
    const findings = [];

    try {
      const query = `
        FOR profile IN org_${orgId}_profiles
          FILTER profile.Name == 'System Administrator'

          // Count active users with sys admin profile
          LET sysAdminUsers = (
            FOR user IN org_${orgId}_users
              FILTER user.ProfileId == profile.Id
              FILTER user.IsActive == true
              RETURN {
                userId: user.Id,
                userName: user.Name,
                email: user.Email
              }
          )

          LET userCount = LENGTH(sysAdminUsers)

          // Flag if more than 5 sys admins (best practice threshold)
          FILTER userCount > 5

          RETURN {
            profileId: profile.Id,
            profileName: profile.Name,
            userCount: userCount,
            users: sysAdminUsers
          }
      `;

      const cursor = await this.db.query(query);
      const results = await cursor.all();

      if (results.length > 0) {
        const result = results[0];
        findings.push({
          findingType: 'sys-admin-overuse',
          severity: result.userCount > 10 ? 'critical' : 'high',
          profileId: result.profileId,
          profileName: result.profileName,
          component: 'System Administrator Profile',
          category: 'security-anti-pattern',
          description: `${result.userCount} active System Administrators (best practice: ≤5)`,
          details: {
            userCount: result.userCount,
            threshold: 5,
            excess: result.userCount - 5,
            users: result.users
          },
          recommendation: `Audit ${result.userCount} sys admins → Downgrade ${result.userCount - 5} to Standard User + custom PSG with only needed permissions → Reduce blast radius`
        });
      }
    } catch (error) {
      this.logger.warn('Sys admin overuse check skipped:', error.message);
    }

    return findings;
  }

  /**
   * Analyze over-permissive object access - analyze PROFILE + ALL PERMISSION SETS for users
   */
  async analyzeOverPermissiveAccess(orgId) {
    const findings = [];

    this.logger.info('🔍 Analyzing object permissions for ALL profiles + their Permission Sets...');

    try {
      // For EACH profile, check:
      // 1. Profile's own object_permissions (ParentId = ProfileId)
      // 2. All Permission Sets assigned to users with that profile
      const query = `
        FOR profile IN org_${orgId}_profiles

          // Get all users with this profile
          LET profileUsers = (
            FOR user IN org_${orgId}_users
              FILTER user.ProfileId == profile.Id
              RETURN user
          )

          // Get all Permission Sets assigned to these users
          LET userPermissionSets = FLATTEN(
            FOR user IN profileUsers
              FOR ps, edge IN 1..1 OUTBOUND user org_${orgId}_e_user_assigned_ps
                RETURN ps.Id
          )

          // Combine Profile ID + all Permission Set IDs
          LET allParentIds = APPEND([profile.Id], userPermissionSets)

          // Find object permissions from Profile OR any of the Permission Sets
          LET violations = (
            FOR objPerm IN org_${orgId}_object_permissions
              FILTER objPerm.ParentId IN allParentIds
              FILTER objPerm.SobjectType IN ${JSON.stringify(this.config.sensitiveObjects)}
              FILTER objPerm.permissionsViewAllRecords == true OR objPerm.permissionsModifyAllRecords == true
              RETURN {
                sobjectType: objPerm.SobjectType,
                viewAll: objPerm.permissionsViewAllRecords,
                modifyAll: objPerm.permissionsModifyAllRecords,
                parentId: objPerm.ParentId,
                source: objPerm.ParentId == profile.Id ? 'Profile' : 'PermissionSet'
              }
          )

          FILTER LENGTH(violations) > 0

          RETURN {
            profileId: profile.Id,
            profileName: profile.Name,
            userCount: LENGTH(profileUsers),
            violations: violations
          }
      `;

      const cursor = await this.db.query(query);
      const results = await cursor.all();
      this.logger.info(`Found ${results.length} profiles with over-permissive access violations`);

      // Process each profile's violations
      for (const result of results) {
        // Group violations by object
        const violationsByObject = {};
        for (const v of result.violations) {
          if (!violationsByObject[v.sobjectType]) {
            violationsByObject[v.sobjectType] = {
              viewAll: false,
              modifyAll: false,
              sources: []
            };
          }
          if (v.viewAll) violationsByObject[v.sobjectType].viewAll = true;
          if (v.modifyAll) violationsByObject[v.sobjectType].modifyAll = true;
          violationsByObject[v.sobjectType].sources.push(v.source);
        }

        // Create findings for each object type
        for (const [sobjectType, data] of Object.entries(violationsByObject)) {
          const permissions = [];
          if (data.viewAll) permissions.push('ViewAllRecords');
          if (data.modifyAll) permissions.push('ModifyAllRecords');

          const sources = [...new Set(data.sources)].join(' + ');

          findings.push({
            findingType: 'over-permissive-object-access',
            severity: data.modifyAll ? 'critical' : 'high',
            profileId: result.profileId,
            profileName: result.profileName,
            component: `${result.profileName} - ${sobjectType}`,
            category: 'over-permissive-access',
            description: `${permissions.join(', ')} on ${sobjectType} (via ${sources})`,
            details: {
              sobjectType: sobjectType,
              permissions: permissions,
              sources: sources,
              userCount: result.userCount
            },
            recommendation: `Strip ${permissions.join(', ')} from ${sources} → Create PS Brick "${sobjectType}_Admin_Access" → Stack into PSG for authorized admins only`
          });
        }
      }
    } catch (error) {
      this.logger.warn('Over-permissive access check skipped:', error.message);
    }

    return findings;
  }

  /**
   * Analyze field-level security violations - analyze PROFILE + ALL PERMISSION SETS for PII
   */
  async analyzeFieldLevelSecurity(orgId) {
    const findings = [];

    const piiPattern = this.config.piiFieldPatterns.join('|');

    this.logger.info('🔍 Analyzing field permissions for ALL profiles + their Permission Sets...');

    const query = `
      FOR profile IN org_${orgId}_profiles

        // Get all users with this profile
        LET profileUsers = (
          FOR user IN org_${orgId}_users
            FILTER user.ProfileId == profile.Id
            RETURN user
        )

        // Get all Permission Sets assigned to these users
        LET userPermissionSets = FLATTEN(
          FOR user IN profileUsers
            FOR ps, edge IN 1..1 OUTBOUND user org_${orgId}_e_user_assigned_ps
              RETURN ps.Id
        )

        // Combine Profile ID + all Permission Set IDs
        LET allParentIds = APPEND([profile.Id], userPermissionSets)

        // Find PII field permissions from Profile OR any of the Permission Sets
        LET violations = (
          FOR fieldPerm IN org_${orgId}_field_permissions
            FILTER fieldPerm.ParentId IN allParentIds
            FILTER REGEX_TEST(fieldPerm.Field, "${piiPattern}", true)
            FILTER fieldPerm.PermissionsRead == true OR fieldPerm.PermissionsEdit == true
            RETURN {
              field: fieldPerm.Field,
              sobjectType: fieldPerm.SobjectType,
              canRead: fieldPerm.PermissionsRead,
              canEdit: fieldPerm.PermissionsEdit,
              parentId: fieldPerm.ParentId,
              source: fieldPerm.ParentId == profile.Id ? 'Profile' : 'PermissionSet'
            }
        )

        FILTER LENGTH(violations) > 0

        RETURN {
          profileId: profile.Id,
          profileName: profile.Name,
          userCount: LENGTH(profileUsers),
          violations: violations
        }
    `;

    try {
      const cursor = await this.db.query(query);
      const results = await cursor.all();
      this.logger.info(`Found ${results.length} profiles with PII field exposure violations`);

      // Process each profile's field violations
      for (const result of results) {
        // Group violations by field
        const violationsByField = {};
        for (const v of result.violations) {
          const fieldKey = `${v.sobjectType}.${v.field}`;
          if (!violationsByField[fieldKey]) {
            violationsByField[fieldKey] = {
              sobjectType: v.sobjectType,
              field: v.field,
              canRead: false,
              canEdit: false,
              sources: []
            };
          }
          if (v.canRead) violationsByField[fieldKey].canRead = true;
          if (v.canEdit) violationsByField[fieldKey].canEdit = true;
          violationsByField[fieldKey].sources.push(v.source);
        }

        // Create findings for each field
        for (const [fieldKey, data] of Object.entries(violationsByField)) {
          const access = [];
          if (data.canRead) access.push('Read');
          if (data.canEdit) access.push('Edit');

          const sources = [...new Set(data.sources)].join(' + ');

          findings.push({
            findingType: 'pii-field-exposure',
            severity: data.canEdit ? 'critical' : 'high',
            profileId: result.profileId,
            profileName: result.profileName,
            component: `${result.profileName} - ${data.sobjectType}.${data.field}`,
            category: 'field-level-security',
            description: `PII field ${access.join('/')} access: ${data.sobjectType}.${data.field} (via ${sources})`,
            details: {
              sobjectType: data.sobjectType,
              field: data.field,
              access: access,
              sources: sources,
              userCount: result.userCount
            },
            recommendation: `Strip FLS from ${sources} → Create PS Brick "${data.sobjectType}_PII_Access" → Add to PSG for authorized personnel (HR, Finance) only`
          });
        }
      }
    } catch (error) {
      this.logger.warn('Field-level security check skipped:', error.message);
    }

    return findings;
  }

  /**
   * Analyze permission set sprawl using graph edges
   */
  async analyzePermissionSetSprawl(orgId) {
    const findings = [];

    try {
      const query = `
        FOR user IN org_${orgId}_users
          // Count PS assignments via graph edges
          LET psCount = LENGTH(
            FOR ps, edge IN 1..1 OUTBOUND user
              org_${orgId}_e_user_assigned_ps
              FILTER IS_SAME_COLLECTION('org_${orgId}_permission_sets', ps)
              RETURN 1
          )

          FILTER psCount >= 5

          FOR profile IN org_${orgId}_profiles
            FILTER profile.Id == user.ProfileId

            RETURN {
              userId: user.Id,
              userName: user.Name,
              profileId: profile.Id,
              profileName: profile.Name,
              permissionSetCount: psCount
            }
      `;

      const cursor = await this.db.query(query);
      const results = await cursor.all();

      for (const result of results) {
        findings.push({
          findingType: 'permission-set-sprawl',
          severity: result.permissionSetCount >= 10 ? 'high' : 'medium',
          profileId: result.profileId,
          profileName: result.profileName,
          component: result.userName,
          category: 'permission-sprawl',
          description: `User has ${result.permissionSetCount} Permission Sets (complexity risk)`,
          details: {
            userId: result.userId,
            userName: result.userName,
            permissionSetCount: result.permissionSetCount
          },
          recommendation: `Consolidate ${result.permissionSetCount} PSs → Analyze capability overlap → Build 2-3 PS Bricks → Stack into single PSG`
        });
      }
    } catch (error) {
      this.logger.warn('Permission Set sprawl check skipped (edge collection missing):', error.message);
    }

    return findings;
  }

  /**
   * Enrich finding with ACTUAL permission data from database
   */
  async enrichFindingWithActualData(finding, orgId) {
    this.logger.info('📊 Enriching finding with actual permission data from database');

    try {
      const profileId = finding.profileId;

      // Get ALL actual object permissions for this profile
      const objPermQuery = `
        FOR perm IN org_${orgId}_object_permissions
          FILTER perm.ParentId == @profileId
          RETURN {
            sobjectType: perm.SobjectType,
            create: perm.PermissionsCreate,
            read: perm.PermissionsRead,
            edit: perm.PermissionsEdit,
            delete: perm.PermissionsDelete,
            viewAll: perm.permissionsViewAllRecords,
            modifyAll: perm.permissionsModifyAllRecords
          }
      `;
      const objCursor = await this.db.query(objPermQuery, { profileId });
      const objectPermissions = await objCursor.all();

      // Get ALL actual field permissions for this profile
      const fieldPermQuery = `
        FOR perm IN org_${orgId}_field_permissions
          FILTER perm.ParentId == @profileId
          RETURN {
            sobjectType: perm.SobjectType,
            field: perm.Field,
            read: perm.PermissionsRead,
            edit: perm.PermissionsEdit
          }
      `;
      const fieldCursor = await this.db.query(fieldPermQuery, { profileId });
      const fieldPermissions = await fieldCursor.all();

      // Get all users with this profile
      const usersQuery = `
        FOR user IN org_${orgId}_users
          FILTER user.ProfileId == @profileId
          RETURN {
            userId: user.Id,
            userName: user.Name,
            email: user.Email
          }
      `;
      const usersCursor = await this.db.query(usersQuery, { profileId });
      const users = await usersCursor.all();

      // Get all Permission Sets assigned to users with this profile
      let permissionSetIds = [];
      try {
        const psQuery = `
          FOR user IN org_${orgId}_users
            FILTER user.ProfileId == @profileId
            FOR ps, edge IN 1..1 OUTBOUND user org_${orgId}_e_user_assigned_ps
              RETURN DISTINCT ps.Id
        `;
        const psCursor = await this.db.query(psQuery, { profileId });
        permissionSetIds = await psCursor.all();
      } catch (error) {
        this.logger.warn('Skipping PS lookup (edge collection missing):', error.message);
      }

      // Get permissions from those Permission Sets
      let psObjectPermissions = [];
      let psFieldPermissions = [];

      if (permissionSetIds.length > 0) {
        const psObjQuery = `
          FOR perm IN org_${orgId}_object_permissions
            FILTER perm.ParentId IN @psIds
            RETURN {
              permissionSetId: perm.ParentId,
              sobjectType: perm.SobjectType,
              create: perm.PermissionsCreate,
              read: perm.PermissionsRead,
              edit: perm.PermissionsEdit,
              delete: perm.PermissionsDelete,
              viewAll: perm.permissionsViewAllRecords,
              modifyAll: perm.permissionsModifyAllRecords
            }
        `;
        const psObjCursor = await this.db.query(psObjQuery, { psIds: permissionSetIds });
        psObjectPermissions = await psObjCursor.all();

        const psFieldQuery = `
          FOR perm IN org_${orgId}_field_permissions
            FILTER perm.ParentId IN @psIds
            RETURN {
              permissionSetId: perm.ParentId,
              sobjectType: perm.SobjectType,
              field: perm.Field,
              read: perm.PermissionsRead,
              edit: perm.PermissionsEdit
            }
        `;
        const psFieldCursor = await this.db.query(psFieldQuery, { psIds: permissionSetIds });
        psFieldPermissions = await psFieldCursor.all();
      }

      // JACCARD LITE PRE-FILTERING: Get relevant Permission Sets only
      // Extract objects involved in violation
      const violationObjects = new Set();
      psObjectPermissions.forEach(p => violationObjects.add(p.sobjectType));
      psFieldPermissions.forEach(p => violationObjects.add(p.sobjectType));

      // Build filter for relevant objects
      const relevantObjects = Array.from(violationObjects);

      this.logger.info(`Pre-filtering PSs: Looking for PSs with permissions on: ${relevantObjects.join(', ')}`);

      // Get Permission Sets that grant permissions on SAME OBJECTS as violation
      const relevantPSQuery = `
        FOR ps IN org_${orgId}_permission_sets
          // Get object permissions for this PS
          LET objPerms = (
            FOR perm IN org_${orgId}_object_permissions
              FILTER perm.ParentId == ps.Id
              RETURN {
                sobjectType: perm.SobjectType,
                create: perm.PermissionsCreate,
                read: perm.PermissionsRead,
                edit: perm.PermissionsEdit,
                delete: perm.PermissionsDelete,
                viewAll: perm.permissionsViewAllRecords,
                modifyAll: perm.permissionsModifyAllRecords
              }
          )

          // Get field permissions for this PS
          LET fieldPerms = (
            FOR perm IN org_${orgId}_field_permissions
              FILTER perm.ParentId == ps.Id
              RETURN {
                sobjectType: perm.SobjectType,
                field: perm.Field,
                read: perm.PermissionsRead,
                edit: perm.PermissionsEdit
              }
          )

          // Calculate overlap: count objects in common
          LET psObjects = UNIQUE(APPEND(
            objPerms[* RETURN CURRENT.sobjectType],
            fieldPerms[* RETURN CURRENT.sobjectType]
          ))
          LET overlap = LENGTH(INTERSECTION(psObjects, @violationObjects))

          // Filter: Only include PSs with overlap OR already assigned to profile users
          LET isAssignedToProfile = ps.Id IN @assignedPSIds
          FILTER overlap > 0 OR isAssignedToProfile

          // Calculate simple Jaccard score (object-level only)
          LET union = LENGTH(UNION(psObjects, @violationObjects))
          LET jaccardLite = union > 0 ? overlap / union : 0

          SORT jaccardLite DESC, isAssignedToProfile DESC
          LIMIT 20

          RETURN {
            id: ps.Id,
            name: ps.Name,
            label: ps.Label,
            isOwnedByProfile: ps.IsOwnedByProfile,
            isAssignedToProfile: isAssignedToProfile,
            jaccardLite: jaccardLite,
            objectPermissions: objPerms,
            fieldPermissions: fieldPerms
          }
      `;
      const relevantPSCursor = await this.db.query(relevantPSQuery, {
        violationObjects: relevantObjects,
        assignedPSIds: permissionSetIds
      });
      const allPermissionSets = await relevantPSCursor.all();

      // Get ALL Permission Set Groups in org (for stacking analysis)
      const allPSGQuery = `
        FOR psg IN org_${orgId}_permission_set_groups
          RETURN {
            id: psg.Id,
            developerName: psg.DeveloperName,
            masterLabel: psg.MasterLabel,
            description: psg.Description,
            status: psg.Status
          }
      `;
      const allPSGCursor = await this.db.query(allPSGQuery);
      const allPermissionSetGroups = await allPSGCursor.all();

      this.logger.info(`Enrichment: ${objectPermissions.length} profile obj perms, ${fieldPermissions.length} profile field perms, ${psObjectPermissions.length} PS obj perms, ${psFieldPermissions.length} PS field perms, ${users.length} users`);
      this.logger.info(`Jaccard Lite pre-filtering: ${allPermissionSets.length} relevant PSs (from 331+ total), ${allPermissionSetGroups.length} PSGs in org`);

      return {
        ...finding,
        actualData: {
          users: users,
          profileObjectPermissions: objectPermissions,
          profileFieldPermissions: fieldPermissions,
          permissionSetObjectPermissions: psObjectPermissions,
          permissionSetFieldPermissions: psFieldPermissions,
          assignedPermissionSetIds: permissionSetIds,
          allPermissionSets: allPermissionSets,
          allPermissionSetGroups: allPermissionSetGroups
        }
      };

    } catch (error) {
      this.logger.error('Failed to enrich finding with actual data:', error);
      return finding; // Return original finding if enrichment fails
    }
  }

  /**
   * Generate AI-powered remediation aligned with Profile→PSG migration
   */
  async analyzeSecurityFinding(finding, context = {}) {
    this.logger.info('🤖 Generating AI remediation', {
      findingType: finding.findingType,
      component: finding.component
    });

    try {
      this.validateFinding(finding);

      // Enrich with actual database permissions
      const enrichedFinding = await this.enrichFindingWithActualData(finding, context.orgId);

      const userPrompt = this.buildUserPrompt(enrichedFinding);
      const orgId = context.orgId || 'system';

      // Use cached LLM call
      const llmResult = await cachedLLMCall(
        this.orchestrator,
        this.orchestrator.cache,
        orgId,
        this.promptTemplate,
        userPrompt,
        {
          temperature: this.config.temperature,
          maxTokens: this.config.maxTokens
        }
      );

      const recommendations = typeof llmResult === 'string'
        ? this.parseLLMResponse(llmResult)
        : llmResult;

      return {
        ...recommendations,
        finding: {
          component: enrichedFinding.component,
          findingType: enrichedFinding.findingType,
          severity: enrichedFinding.severity
        },
        actualPermissions: enrichedFinding.actualData || null,
        metadata: {
          analyzedAt: new Date().toISOString(),
          dataEnriched: !!enrichedFinding.actualData,
          cached: true
        }
      };

    } catch (error) {
      this.logger.error('Failed to analyze security finding:', error);
      throw error;
    }
  }

  validateFinding(finding) {
    if (!finding.component) throw new Error('Finding must have a component');
    if (!finding.findingType) throw new Error('Finding must have a findingType');
    if (!finding.severity) throw new Error('Finding must have a severity');
  }

  buildUserPrompt(finding) {
    // Extract pre-filtered Permission Sets with Jaccard scores
    const relevantPSs = finding.actualData?.allPermissionSets || [];
    const psgList = finding.actualData?.allPermissionSetGroups || [];

    // Build prominent summary of relevant PSs
    let psSummary = '';
    if (relevantPSs.length > 0) {
      psSummary = `
🎯 RELEVANT PERMISSION SETS (Pre-filtered by Jaccard Lite - ANALYZE THESE FIRST):

${relevantPSs.slice(0, 10).map((ps, idx) => `
${idx + 1}. PS: ${ps.id} "${ps.name || ps.label}"
   - Jaccard Lite: ${(ps.jaccardLite || 0).toFixed(2)} (object-level similarity)
   - Assigned to Profile: ${ps.isAssignedToProfile ? 'YES ✓' : 'NO'}
   - Object Perms: ${ps.objectPermissions?.length || 0}
   - Field Perms: ${ps.fieldPermissions?.length || 0}
   - ACTION: ${ps.jaccardLite >= 0.90 ? 'REUSE (≥90%)' : ps.jaccardLite >= 0.70 ? 'MODIFY (70-89%)' : ps.jaccardLite >= 0.40 ? 'EVALUATE (40-69%)' : 'Too different (<40%)'}
`).join('')}

${relevantPSs.length > 10 ? `... and ${relevantPSs.length - 10} more Permission Sets\n` : ''}
🚨 YOU MUST ANALYZE THESE PERMISSION SETS FOR REUSE/MODIFY BEFORE CREATING NEW ONES!
`;
    }

    // Build complete finding data with ACTUAL database permissions
    const findingData = {
      category: finding.category || finding.findingType,
      component: finding.component,
      severity: finding.severity,
      priority: 'high',
      description: finding.description || 'Security violation detected',
      metrics: {
        profileId: finding.profileId,
        profileName: finding.profileName,
        userCount: finding.details?.userCount,
        findingType: finding.findingType,
        ...finding.details
      },
      impact: `Security violation affecting ${finding.details?.userCount || 'multiple'} users`,
      recommendation: finding.recommendation || 'Strip from profile and create Permission Set architecture',

      // ACTUAL PERMISSION DATA FROM DATABASE
      actualPermissions: finding.actualData ? {
        users: finding.actualData.users || [],
        profileObjectPermissions: finding.actualData.profileObjectPermissions || [],
        profileFieldPermissions: finding.actualData.profileFieldPermissions || [],
        permissionSetObjectPermissions: finding.actualData.permissionSetObjectPermissions || [],
        permissionSetFieldPermissions: finding.actualData.permissionSetFieldPermissions || [],
        assignedPermissionSetIds: finding.actualData.assignedPermissionSetIds || [],
        allPermissionSets: finding.actualData.allPermissionSets || [],
        allPermissionSetGroups: finding.actualData.allPermissionSetGroups || []
      } : null
    };

    return `${psSummary}

ANALYZE THIS SECURITY FINDING AND PROVIDE HOLISTIC REMEDIATION:

${JSON.stringify(findingData, null, 2)}

INSTRUCTIONS:
- Analyze the actualPermissions data (profile object/field permissions + permission set permissions)
- Determine EXACTLY what needs to be removed from the profile
- Determine EXACTLY what needs to be removed from permission sets
- Design Permission Set Bricks based on capability groupings
- Design Permission Set Group stacking strategy
- Follow Salesforce best practices for least-privilege security
- Output MUST match the JSON contract in the system prompt`;
  }

  parseLLMResponse(responseText) {
    try {
      let cleaned = responseText.trim();

      if (cleaned.startsWith('```json')) {
        cleaned = cleaned.replace(/^```json\s*/, '').replace(/\s*```$/, '');
      } else if (cleaned.startsWith('```')) {
        cleaned = cleaned.replace(/^```\s*/, '').replace(/\s*```$/, '');
      }

      const parsed = JSON.parse(cleaned);

      if (!parsed.rootCause || !parsed.steps) {
        throw new Error('Response missing required fields');
      }

      return parsed;

    } catch (error) {
      this.logger.error('Failed to parse LLM response:', error);

      return {
        rootCause: 'Failed to parse AI recommendations',
        riskAssessment: {
          securityRisk: 'unknown',
          impactRadius: 0,
          estimatedEffort: '1-4 hours',
          changeRisk: 'unknown'
        },
        steps: [],
        quickWins: ['Review the finding manually'],
        longTermStrategy: 'Migrate to Permission Set Group architecture',
        preventionStrategy: 'Implement regular security audits with PS Brick model'
      };
    }
  }

  /**
   * Read PS Architecture from HAVEN Layer (Redis - Layer 5)
   * Pre-computed during PermissionIngestionService scheduled runs
   *
   * HAVEN = Redis cache for pre-computed analytics
   * Graph DB (ArangoDB) = Used for relationship analysis if needed
   */
  async readPSArchitectureFromHaven(orgId) {
    this.logger.info('📦 Reading PS Architecture from HAVEN (Redis)', { orgId });

    try {
      // Try Redis HAVEN cache first
      const cacheKey = `ps_architecture:${orgId}`;

      if (this.orchestrator.cache) {
        const cached = await this.orchestrator.cache.get(cacheKey);
        if (cached) {
          const psArchitecture = JSON.parse(cached);
          this.logger.info(`✅ Retrieved PS Architecture from HAVEN cache (${psArchitecture.psBricks?.length || 0} bricks, ${psArchitecture.psgCompositions?.length || 0} PSGs)`);
          return psArchitecture;
        }
      }

      // Fallback: Query from ArangoDB if not in Redis
      this.logger.info('Cache miss - reading from ArangoDB graph');

      if (!this.db) {
        this.logger.warn('Neither Redis nor ArangoDB available');
        return null;
      }

      const psBricksCollection = `org_${orgId}_ps_bricks`;
      const psBricksQuery = `FOR brick IN ${psBricksCollection} RETURN brick`;

      let psBricks = [];
      try {
        const psBricksCursor = await this.db.query(psBricksQuery);
        psBricks = await psBricksCursor.all();
      } catch (error) {
        this.logger.warn(`PS Bricks collection not found - run ingestion first`);
      }

      const psgCollection = `org_${orgId}_psg_compositions`;
      const psgQuery = `FOR psg IN ${psgCollection} RETURN psg`;

      let psgCompositions = [];
      try {
        const psgCursor = await this.db.query(psgQuery);
        psgCompositions = await psgCursor.all();
      } catch (error) {
        this.logger.warn(`PSG collection not found - run ingestion first`);
      }

      if (psBricks.length === 0 && psgCompositions.length === 0) {
        this.logger.info('No PS Architecture found - run ingestion to generate');
        return null;
      }

      const psArchitecture = {
        psBricks,
        psgCompositions,
        migrationPlans: [],
        summary: {
          totalBricks: psBricks.length,
          totalPSGs: psgCompositions.length,
          baseTier: psBricks.filter(b => b.tier === 'Base').length,
          readTier: psBricks.filter(b => b.tier === 'Read').length,
          personaTier: psBricks.filter(b => b.tier === 'Persona').length
        }
      };

      // Cache in Redis for next time
      if (this.orchestrator.cache) {
        await this.orchestrator.cache.set(cacheKey, JSON.stringify(psArchitecture), 86400);
      }

      this.logger.info(`✅ Retrieved ${psBricks.length} PS Bricks and ${psgCompositions.length} PSGs from ArangoDB`);
      return psArchitecture;

    } catch (error) {
      this.logger.error('Failed to read PS Architecture from HAVEN:', error);
      return null;
    }
  }

  /**
   * Calculate Jaccard similarity between two capability sets
   * |A ∩ B| / |A ∪ B|
   *
   * FIXED: Empty sets now return 0.0 (not 1.0)
   */
  jaccardSimilarity(setA, setB) {
    // Both empty = 0.0 (no meaningful similarity, not 1.0!)
    if (setA.size === 0 && setB.size === 0) return 0.0;
    if (setA.size === 0 || setB.size === 0) return 0.0;

    const intersection = new Set([...setA].filter(x => setB.has(x)));
    const union = new Set([...setA, ...setB]);

    return intersection.size / union.size;
  }

  /**
   * Phase 2A: Jaccard Similarity Analysis
   * Uses native ArangoDB JACCARD function for 10-100x faster performance
   * Threshold: 0.7+ similarity = high similarity edge
   */
  async analyzeJaccardSimilarity(orgId) {
    this.logger.info('🔍 Analyzing Jaccard similarity (user-to-user) using native ArangoDB...', { orgId });

    try {
      // Create edge collection FIRST (before any queries that might fail)
      const edgeCollection = `org_${orgId}_user_similarity_edges`;
      try {
        const collection = this.db.collection(edgeCollection);
        const exists = await collection.exists();
        if (!exists) {
          await this.db.createEdgeCollection(edgeCollection);
          this.logger.info(`   Created edge collection: ${edgeCollection}`);
        } else {
          // Clear existing edges from previous runs to prevent duplicates
          this.logger.info(`   Clearing existing similarity edges from previous runs...`);
          await collection.truncate();
        }
      } catch (error) {
        // Create edge collection if check failed
        await this.db.createEdgeCollection(edgeCollection);
        this.logger.info(`   Created edge collection: ${edgeCollection}`);
      }

      // Check user/capability counts first
      const statsQuery = `
        LET userCount = LENGTH(org_${orgId}_users)
        LET capCount = LENGTH(org_${orgId}_user_capabilities)
        LET totalPairs = userCount * (userCount - 1) / 2
        RETURN { userCount, capCount, totalPairs }
      `;
      const statsCursor = await this.db.query(statsQuery);
      const stats = await statsCursor.next();

      this.logger.info(`   Comparing ${stats.userCount} users (${stats.totalPairs.toLocaleString()} pairs)...`);

      const similarityThreshold = 0.7;
      const startTime = Date.now();

      // Get all user IDs for batching
      this.logger.info(`   Step 1: Loading user IDs for batching...`);
      const userIdsQuery = `FOR u IN org_${orgId}_users RETURN u.Id`;
      const userIdsCursor = await this.db.query(userIdsQuery);
      const userIds = await userIdsCursor.all();

      this.logger.info(`   Step 2: Processing ${userIds.length} users in batches (querying capabilities in AQL)...`);

      // Step 3: Process in batches to avoid overwhelming ArangoDB
      const batchSize = 50; // Compare 50 users at a time
      let totalInserted = 0;

      for (let i = 0; i < userIds.length; i += batchSize) {
        const batchUserIds = userIds.slice(i, Math.min(i + batchSize, userIds.length));

        // For each user in batch, compare against ALL remaining users (triangular)
        // Query capabilities directly from collection instead of passing as parameter (avoids string length limit)
        const batchQuery = `
          LET batchUsers = @batchUsers

          FOR userA IN org_${orgId}_users
            FILTER userA.Id IN batchUsers

            LET capsA = FIRST(
              FOR uc IN org_${orgId}_user_capabilities
                FILTER uc.userId == userA.Id
                RETURN uc.capabilities || []
            ) || []

            FOR userB IN org_${orgId}_users
              FILTER userA.Id < userB.Id  // Triangular comparison

              LET capsB = FIRST(
                FOR uc IN org_${orgId}_user_capabilities
                  FILTER uc.userId == userB.Id
                  RETURN uc.capabilities || []
              ) || []

              LET similarity = JACCARD(capsA, capsB)

              FILTER similarity >= ${similarityThreshold}

              INSERT {
                _from: CONCAT('org_${orgId}_users/', userA.Id),
                _to: CONCAT('org_${orgId}_users/', userB.Id),
                similarity: similarity,
                edgeType: 'SIMILAR_TO',
                createdAt: DATE_ISO8601(DATE_NOW())
              } INTO ${edgeCollection}
              OPTIONS { overwrite: true }

          RETURN 1
        `;

        const batchCursor = await this.db.query(batchQuery, {
          batchUsers: batchUserIds
        });

        const batchResults = await batchCursor.all();
        totalInserted += batchResults.length;

        const progress = ((i + batchSize) / userIds.length * 100).toFixed(1);
        const batchNum = Math.floor(i / batchSize) + 1;
        const totalBatches = Math.ceil(userIds.length / batchSize);
        this.logger.info(`   Batch ${batchNum}/${totalBatches} complete (${progress}%), ${totalInserted} pairs found so far`);
      }

      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

      this.logger.info(`   ✅ Native JACCARD completed in ${elapsed}s`);
      this.logger.info(`   Found ${totalInserted} high-similarity pairs (${similarityThreshold}+ threshold)`);

      return {
        totalUsers: stats.userCount,
        totalComparisons: stats.totalPairs,
        highSimilarityPairs: totalInserted,
        threshold: similarityThreshold,
        edgesStored: totalInserted,
        elapsedSeconds: parseFloat(elapsed)
      };

    } catch (error) {
      this.logger.error('Jaccard similarity analysis failed:', error);
      throw error;
    }
  }

  /**
   * Phase 2B: Permission Affinity Analysis
   * Calculates which permissions co-occur frequently across users
   * Stores COOCCURS_WITH edges between permission nodes
   */
  async analyzePermissionAffinity(orgId) {
    this.logger.info('🔍 Analyzing permission affinity (co-occurrence) using native ArangoDB...', { orgId });

    try {
      const affinityThreshold = 0.6;
      const startTime = Date.now();

      this.logger.info(`   Step 1: Building permission counts map...`);

      // Step 1: Get permission counts (how many users have each permission)
      const permCountQuery = `
        FOR user IN org_${orgId}_users
          LET caps = FIRST(
            FOR uc IN org_${orgId}_user_capabilities
              FILTER uc.userId == user.Id
              RETURN uc.capabilities || []
          ) || []
          FOR cap IN caps
            COLLECT permission = cap WITH COUNT INTO count
            RETURN { permission, count }
      `;

      const permCountCursor = await this.db.query(permCountQuery);
      const permCounts = await permCountCursor.all();

      // Build lookup map
      const permCountMap = new Map();
      permCounts.forEach(pc => permCountMap.set(pc.permission, pc.count));

      this.logger.info(`   Found ${permCountMap.size} unique permissions`);

      this.logger.info(`   Step 2: Calculating co-occurrence in batches...`);

      // Step 2: Calculate co-occurrences in batches (by user)
      const userIdsQuery = `FOR u IN org_${orgId}_users RETURN u.Id`;
      const userIdsCursor = await this.db.query(userIdsQuery);
      const userIds = await userIdsCursor.all();

      const batchSize = 100; // Process 100 users at a time
      const coOccMap = new Map(); // Track co-occurrence counts

      for (let i = 0; i < userIds.length; i += batchSize) {
        const batchUserIds = userIds.slice(i, Math.min(i + batchSize, userIds.length));

        // Get pairs for this batch of users (aggregated in AQL to reduce memory)
        const batchQuery = `
          LET batchUsers = @batchUsers

          FOR user IN org_${orgId}_users
            FILTER user.Id IN batchUsers

            LET caps = FIRST(
              FOR uc IN org_${orgId}_user_capabilities
                FILTER uc.userId == user.Id
                RETURN uc.capabilities || []
            ) || []

            // Generate all pairs for this user
            FOR i IN 0..LENGTH(caps)-2
              FOR j IN (i+1)..LENGTH(caps)-1
                LET permA = caps[i]
                LET permB = caps[j]
                LET pairKey = permA < permB ? CONCAT(permA, '|||', permB) : CONCAT(permB, '|||', permA)
                COLLECT pair = pairKey WITH COUNT INTO pairCount
                RETURN { pair, count: pairCount }
        `;

        const batchCursor = await this.db.query(batchQuery, { batchUsers: batchUserIds });
        const batchPairs = await batchCursor.all();

        // Accumulate counts in JavaScript
        batchPairs.forEach(({ pair, count }) => {
          coOccMap.set(pair, (coOccMap.get(pair) || 0) + count);
        });

        const progress = ((i + batchSize) / userIds.length * 100).toFixed(1);
        const batchNum = Math.floor(i / batchSize) + 1;
        const totalBatches = Math.ceil(userIds.length / batchSize);
        this.logger.info(`   Batch ${batchNum}/${totalBatches} complete (${progress}%), ${coOccMap.size} unique pairs found`);
      }

      this.logger.info(`   Step 3: Filtering high-affinity pairs (${affinityThreshold}+ threshold)...`);

      // Step 3: Calculate affinity and filter
      const edgesToCreate = [];

      for (const [pairKey, coCount] of coOccMap.entries()) {
        const [permA, permB] = pairKey.split('|||');
        const countA = permCountMap.get(permA) || 1;
        const countB = permCountMap.get(permB) || 1;
        const affinity = coCount / Math.min(countA, countB);

        if (affinity >= affinityThreshold) {
          edgesToCreate.push({
            permA,
            permB,
            coOccurrenceCount: coCount,
            affinity,
            edgeType: 'COOCCURS_WITH'
          });
        }
      }

      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

      this.logger.info(`   ✅ Affinity analysis completed in ${elapsed}s`);
      this.logger.info(`   Found ${edgesToCreate.length} high-affinity permission pairs`);

      return {
        totalPairs: edgesToCreate.length,
        highAffinityPairs: edgesToCreate.length,
        threshold: affinityThreshold,
        affinityEdges: edgesToCreate
      };

    } catch (error) {
      this.logger.error('Permission affinity analysis failed:', error);
      throw error;
    }
  }

  /**
   * Phase 2C: Affinity Groups
   * Groups permissions by co-occurrence to suggest PS Brick boundaries
   */
  async analyzeAffinityGroups(affinityAnalysis) {
    this.logger.info('🔍 Identifying affinity groups for PS Brick boundaries...');

    try {
      const { affinityEdges } = affinityAnalysis;

      // Build adjacency list from affinity edges
      const graph = new Map();
      for (const edge of affinityEdges) {
        if (!graph.has(edge.permA)) graph.set(edge.permA, []);
        if (!graph.has(edge.permB)) graph.set(edge.permB, []);

        graph.get(edge.permA).push({ perm: edge.permB, affinity: edge.affinity });
        graph.get(edge.permB).push({ perm: edge.permA, affinity: edge.affinity });
      }

      // Simple greedy clustering by affinity
      const visited = new Set();
      const affinityGroups = [];

      for (const [seedPerm, neighbors] of graph.entries()) {
        if (visited.has(seedPerm)) continue;

        // Start new cluster
        const cluster = new Set([seedPerm]);
        visited.add(seedPerm);

        // Add highly connected neighbors
        const queue = [...neighbors];
        while (queue.length > 0) {
          const { perm, affinity } = queue.shift();

          if (visited.has(perm)) continue;
          if (affinity >= 0.7) { // High affinity threshold
            cluster.add(perm);
            visited.add(perm);

            // Add this permission's neighbors to queue
            const permNeighbors = graph.get(perm) || [];
            queue.push(...permNeighbors.filter(n => !visited.has(n.perm)));
          }
        }

        if (cluster.size >= 3) { // Minimum 3 permissions for a brick
          affinityGroups.push({
            groupId: `ag${affinityGroups.length + 1}`,
            permissions: Array.from(cluster),
            permissionCount: cluster.size,
            suggestedBrickName: this.suggestBrickName(Array.from(cluster))
          });
        }
      }

      this.logger.info(`   ✅ Identified ${affinityGroups.length} affinity groups for PS Bricks`);

      return affinityGroups;

    } catch (error) {
      this.logger.error('Affinity group analysis failed:', error);
      throw error;
    }
  }

  /**
   * Suggest PS Brick name from permission list
   */
  suggestBrickName(permissions) {
    // Extract common patterns
    const objectPerms = permissions.filter(p => p.startsWith('obj:'));
    const sysPerms = permissions.filter(p => p.startsWith('sysperm:'));
    const flsPerms = permissions.filter(p => p.startsWith('fls:'));

    if (objectPerms.length > 0) {
      const objects = objectPerms.map(p => p.split(':')[1]);
      const uniqueObjects = [...new Set(objects)];

      if (uniqueObjects.length === 1) {
        return `PS_${uniqueObjects[0]}_Access`;
      } else if (uniqueObjects.length <= 3) {
        return `PS_${uniqueObjects.join('_')}_Access`;
      } else {
        return 'PS_Multi_Object_Access';
      }
    } else if (sysPerms.length > 0) {
      return 'PS_System_Permissions';
    } else if (flsPerms.length > 0) {
      return 'PS_Field_Security';
    }

    return 'PS_Mixed_Access';
  }

  /**
   * Phase 2D: User Clustering with Community Detection
   * Groups users into clusters based on Jaccard similarity edges
   * Stores IN_CLUSTER edges
   */
  async analyzeUserClustering(orgId, jaccardAnalysis) {
    this.logger.info('🔍 Performing user clustering (community detection)...', { orgId });

    try {
      // Query SIMILAR_TO edges from ArangoDB
      const edgeCollection = `org_${orgId}_user_similarity_edges`;

      //Check if Jaccard created any edges
      if (!jaccardAnalysis || jaccardAnalysis.edgesStored === 0) {
        this.logger.warn('No similarity edges were created - skipping clustering');
        return { clusters: [], totalClusters: 0, largestClusterSize: 0, avgClusterSize: 0 };
      }

      const query = `
        FOR edge IN ${edgeCollection}
          FILTER edge.similarity >= 0.7
          RETURN {
            userA: PARSE_IDENTIFIER(edge._from).key,
            userB: PARSE_IDENTIFIER(edge._to).key,
            similarity: edge.similarity
          }
      `;

      let edges = [];
      try {
        const cursor = await this.db.query(query);
        edges = await cursor.all();
      } catch (error) {
        // Collection doesn't exist or query failed
        this.logger.warn('Failed to query similarity edges - skipping clustering:', error.message);
        return { clusters: [], totalClusters: 0, largestClusterSize: 0, avgClusterSize: 0 };
      }

      // Build adjacency list
      const graph = new Map();
      edges.forEach(edge => {
        if (!graph.has(edge.userA)) graph.set(edge.userA, []);
        if (!graph.has(edge.userB)) graph.set(edge.userB, []);

        graph.get(edge.userA).push({ userId: edge.userB, similarity: edge.similarity });
        graph.get(edge.userB).push({ userId: edge.userA, similarity: edge.similarity });
      });

      // Simple greedy clustering
      const visited = new Set();
      const clusters = [];

      for (const [seedUserId, neighbors] of graph.entries()) {
        if (visited.has(seedUserId)) continue;

        const cluster = {
          clusterId: `c${clusters.length + 1}`,
          name: `User Cluster ${clusters.length + 1}`,
          users: [seedUserId],
          avgSimilarity: 0
        };

        visited.add(seedUserId);

        // BFS to find connected component
        const queue = [...neighbors];
        const similarities = [];

        while (queue.length > 0) {
          const { userId, similarity } = queue.shift();

          if (visited.has(userId)) continue;

          cluster.users.push(userId);
          visited.add(userId);
          similarities.push(similarity);

          const userNeighbors = graph.get(userId) || [];
          queue.push(...userNeighbors.filter(n => !visited.has(n.userId)));
        }

        cluster.userCount = cluster.users.length;
        cluster.avgSimilarity = similarities.length > 0
          ? similarities.reduce((sum, s) => sum + s, 0) / similarities.length
          : 1.0;

        if (cluster.userCount >= 3) { // Minimum 3 users per cluster
          clusters.push(cluster);
        }
      }

      this.logger.info(`   ✅ Identified ${clusters.length} user clusters`);

      return {
        totalClusters: clusters.length,
        clusters: clusters.map(c => ({
          clusterId: c.clusterId,
          name: c.name,
          userCount: c.userCount,
          avgSimilarity: c.avgSimilarity
        })),
        detailedClusters: clusters
      };

    } catch (error) {
      this.logger.error('User clustering analysis failed:', error);
      throw error;
    }
  }

  /**
   * Comprehensive Profile Security & Consolidation Analysis
   * Orchestrates ALL analyses into unified report
   */
  /**
   * Phase 2 + 3: Load precomputed analysis from cache, then call LLM for recommendations
   *
   * Flow:
   * 1. Load Phase 2 data from Redis audit:{orgId}:context (populated by ingestion)
   * 2. Call LLM with Phase 2 context to generate Phase 3 recommendations
   * 3. Return combined analysis + recommendations
   */
  async runComprehensiveAnalysis(orgId, options = {}) {
    this.logger.info('📊 Running comprehensive analysis (Phase 2 + 3)', { orgId });

    try {
      const startTime = Date.now();

      if (!this.redis) {
        throw new Error('Redis client not available');
      }

      // PHASE 2: Load precomputed analysis from Redis cache
      const contextKey = `audit:${orgId}:context`;
      const cached = await this.redis.get(contextKey);

      if (!cached) {
        this.logger.error(`❌ Cache MISS - Phase 2 analysis not found for org ${orgId}`);
        throw new Error('Phase 2 analysis not available. Run ingestion first to populate cache.');
      }

      const context = JSON.parse(cached);
      const cacheAge = Math.floor((Date.now() - new Date(context.analysisTimestamp).getTime()) / 1000);

      this.logger.info(`✅ Phase 2 cache HIT (age: ${cacheAge}s)`);

      // PHASE 3: Generate AI recommendations from Phase 2 context
      const planKey = `audit:${orgId}:plan`;
      let aiPlan = null;

      // Check if plan already cached (unless regenerate requested)
      if (!options.regenerate) {
        const cachedPlan = await this.redis.get(planKey);
        if (cachedPlan) {
          aiPlan = JSON.parse(cachedPlan);
          this.logger.info('✅ Phase 3 plan loaded from cache');
        }
      }

      // Generate fresh AI plan if not cached or regenerate requested
      if (!aiPlan) {
        this.logger.info('🤖 Calling LLM to generate Phase 3 recommendations...');

        const result = await this.orchestrator.processRequest({
          action: 'llm/invoke',
          orgId: orgId,
          userId: options.userId || 'system',
          body: {
            systemPrompt: this.buildPhase3SystemPrompt(),
            userPrompt: this.buildPhase3UserPrompt(context),
            temperature: 0.1,
            maxTokens: 16000
          }
        });

        if (!result.success) {
          throw new Error(`LLM invocation failed: ${result.error}`);
        }

        // Parse AI response (strip markdown and extra text if present)
        try {
          let responseText = result.result.response.trim();

          // Strip markdown code blocks if present
          responseText = responseText.replace(/^```json\s*/i, '').replace(/^```\s*/, '').replace(/\s*```$/,  '');

          // Try to extract JSON if there's extra text
          const jsonMatch = responseText.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            responseText = jsonMatch[0];
          }

          aiPlan = JSON.parse(responseText);

          // Cache the plan for 24 hours
          await this.redis.setEx(planKey, 86400, JSON.stringify(aiPlan));
          this.logger.info('✅ Phase 3 plan generated and cached');
        } catch (parseError) {
          this.logger.error('❌ Failed to parse LLM response as JSON:', parseError);
          this.logger.error('Raw response:', result.result?.response?.substring(0, 500));
          throw new Error('LLM did not return valid JSON');
        }
      }

      // Combine Phase 2 + Phase 3
      return {
        phase2: context,
        phase3: aiPlan,
        executionTimeMs: Date.now() - startTime,
        cacheAge
      };

    } catch (error) {
      this.logger.error('❌ Comprehensive analysis failed:', error);
      throw error;
    }
  }

  /**
   * Build Phase 3 system prompt for LLM
   */
  buildPhase3SystemPrompt() {
    return `You are a Salesforce security architect specializing in permission architecture transformation.

CRITICAL: You MUST respond with ONLY a valid JSON object. Do NOT include any explanatory text, markdown formatting, code blocks, or commentary before or after the JSON. Your entire response must be parseable JSON.

Your expertise includes:
- Identifying security violations and toxic permissions
- Designing Permission Set Brick architectures (atomic, composable permission sets)
- Creating Permission Set Group (PSG) stacking strategies
- Migrating from profile-based to PSG-based security models
- Salesforce best practices for least privilege access`;
  }

  /**
   * Build Phase 3 user prompt with Phase 2 context
   */
  buildPhase3UserPrompt(context) {
    return `ORGANIZATION CONTEXT:
- Organization: ${context.orgName || 'Unknown'}
- Total Users: ${context.summary?.totalUsers || 0} (${context.summary?.activeUsers || 0} active)
- Current Profiles: ${context.summary?.totalProfiles || 0} (${context.summary?.standardProfiles || 0} standard, ${context.summary?.customProfiles || 0} custom)
- Current Permission Sets: ${context.summary?.totalPermSets || 0}
- Current PSGs: ${context.summary?.totalPSGs || 0}

SECURITY FINDINGS:
${this.formatSecurityFindings(context.securityFindings)}

USER PATTERNS (from Jaccard similarity analysis):
${this.formatClusters(context.clusters)}

PERMISSION AFFINITY (natural groupings for PS Bricks):
${this.formatAffinityGroups(context.affinityGroups)}

BEST PRACTICES:
1. Minimize profile permissions - move to Permission Sets
2. Build atomic PS Bricks (5-15 permissions each, single purpose)
3. Stack PS Bricks into Permission Set Groups for roles
4. Eliminate toxic permissions (ViewAllData, ModifyAllData)
5. Remove standard profile usage
6. Use naming conventions: Brick format "Domain_Function", PSG format "Role_Level"

YOUR TASK:
Generate a comprehensive transformation plan to migrate this org from profile-based to PSG-based architecture.

CRITICAL INSTRUCTIONS:
- Respond with ONLY the JSON object below
- Do NOT include any text before or after the JSON
- Do NOT wrap the JSON in markdown code blocks or backticks
- Do NOT add explanations or commentary
- Your response must start with { and end with }

REQUIRED JSON SCHEMA:
{
  "executiveSummary": "3-5 sentence summary of findings and approach",

  "securityFindings": [
    {
      "finding": "Specific security issue",
      "severity": "CRITICAL|HIGH|MEDIUM|LOW",
      "affectedUsers": 23,
      "impact": "Business impact description",
      "remediation": "Specific steps to fix"
    }
  ],

  "recommendedBricks": [
    {
      "name": "Domain_Function",
      "purpose": "What this brick grants",
      "permissions": ["Account:Read", "Contact:Read"],
      "affectedUsers": 450,
      "reason": "Why this grouping (affinity score, cluster analysis)"
    }
  ],

  "recommendedPSGs": [
    {
      "name": "Role_Level",
      "description": "Who this PSG is for",
      "bricks": ["Brick1", "Brick2", "Brick3"],
      "replaces": ["Profile names to replace"],
      "affectedUsers": 450,
      "reasoning": "Why these bricks stack together"
    }
  ],

  "migrationPlan": {
    "totalDuration": "8-12 weeks",
    "phases": [
      {
        "phase": 1,
        "name": "Security Hardening",
        "duration": "1-2 weeks",
        "risk": "LOW|MEDIUM|HIGH",
        "steps": ["Specific action 1", "Specific action 2"],
        "validationCriteria": ["How to verify this phase succeeded"]
      }
    ]
  }
}`;
  }

  /**
   * Format security findings for LLM prompt
   */
  formatSecurityFindings(findings) {
    if (!findings) return 'No security findings available';

    const sections = [];

    if (findings.critical && findings.critical.length > 0) {
      sections.push(`Critical (${findings.critical.length}):`);
      findings.critical.forEach(f => {
        sections.push(`- ${f.type}: ${f.userCount} users - ${f.impact}`);
      });
    }

    if (findings.high && findings.high.length > 0) {
      sections.push(`\nHigh (${findings.high.length}):`);
      findings.high.forEach(f => {
        sections.push(`- ${f.type}: ${f.userCount} users`);
      });
    }

    return sections.join('\n');
  }

  /**
   * Format clusters for LLM prompt
   */
  formatClusters(clusters) {
    if (!clusters || clusters.length === 0) return 'No user clusters identified';

    return clusters.map(c => `
Cluster: ${c.name} (${c.userCount} users, avg similarity: ${c.avgSimilarity || 'N/A'})
Top Permissions: ${(c.topPermissions || []).map(p => `${p.perm} (${p.coverage})`).join(', ')}
`).join('\n');
  }

  /**
   * Format affinity groups for LLM prompt
   */
  formatAffinityGroups(groups) {
    if (!groups || groups.length === 0) return 'No affinity groups identified';

    return groups.map(ag => `
Suggested Brick: ${ag.suggestedBrickName}
Permissions: ${(ag.permissions || []).join(', ')}
Co-occurrence: ${ag.cooccurrence} | Users affected: ${ag.userCount}
`).join('\n');
  }

  async healthCheck() {
    return {
      service: this.serviceName,
      initialized: this.initialized,
      promptLoaded: !!this.promptTemplate,
      llmAvailable: !!this.orchestrator.llmService,
      havenLayerAvailable: !!this.db
    };
  }
}

export default PermissionSecurityAuditService;
