/**
 * Permission Recommendation Service
 *
 * AI-powered Profile Consolidation Engine that:
 * 1. Analyzes user membership per profile (identifies outliers with few users)
 * 2. Clusters users by capability similarity (within/across profiles)
 * 3. Recommends profile consolidation strategies
 * 4. Generates PS brick and PSG composition recommendations
 * 5. Creates migration plans with risk assessment
 */

import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs/promises';
import { cachedLLMCall } from '../utils/cachedLLM.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class PermissionRecommendationService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.serviceName = 'PermissionRecommendationService';
    this.logger = orchestrator.logger;
    this.db = orchestrator.arango?.db;
    this.redis = orchestrator.redisClient;
    this.initialized = false;

    // Configuration
    this.config = {
      modelProvider: 'ANTHROPIC',
      temperature: 0.3,
      maxTokens: 8000,
      outlierThreshold: 5, // Profiles with < 5 users are outliers
      jaccardThreshold: 0.85, // Similarity threshold for clustering
      driftThreshold: 0.15, // 15% drift rate = high drift
      toxicPerms: [
        'ModifyAllData', 'ViewAllData', 'ManageUsers', 'AuthorApex',
        'CustomizeApplication', 'ModifyMetadata', 'ManageProfilesPermissionsets'
      ]
    };
  }

  async initialize() {
    try {
      this.logger.info('Initializing PermissionRecommendationService');

      if (!this.orchestrator.llmService) {
        throw new Error('LLM service not available');
      }

      if (!this.db) {
        throw new Error('ArangoDB not available');
      }

      // Load prompt templates
      await this.loadPromptTemplates();

      this.initialized = true;
      this.logger.info('PermissionRecommendationService initialized successfully');

      return { success: true, service: this.serviceName };
    } catch (error) {
      this.logger.error('Failed to initialize PermissionRecommendationService:', error);
      throw error;
    }
  }

  async loadPromptTemplates() {
    try {
      // Use promptService which handles caching and template loading
      if (!this.orchestrator.promptService) {
        this.logger.warn('PromptService not available, using default prompts');
        this.prompts = this.getDefaultPrompts();
        return;
      }

      // PromptService will cache these templates
      this.prompts = this.getDefaultPrompts(); // Defaults used, tasks loaded via promptService when needed

      this.logger.info('Loaded AI prompt templates (using PromptService caching)');
    } catch (error) {
      this.logger.warn('Failed to load prompt templates, using defaults:', error.message);
      this.prompts = this.getDefaultPrompts();
    }
  }

  getDefaultPrompts() {
    return {
      systemPrompt: `You are an expert Salesforce Security Architect specializing in permission consolidation.
Your goal is to analyze profiles and recommend how to consolidate them into fewer profiles using Permission Sets (PS) and Permission Set Groups (PSG).
Always output valid JSON following the schema provided.`,
      planningPrompt: `Analyze profile baselines, detect drift, identify redundant capabilities, and recommend consolidation strategies.`,
      executionPrompt: `Generate PS bricks, PSG compositions, and migration plans for profile consolidation.`
    };
  }

  /**
   * Main entry point: Generate complete profile consolidation recommendations
   */
  async generateConsolidationRecommendations(orgId, options = {}) {
    this.logger.info('Generating profile consolidation recommendations', { orgId });

    try {
      // Step 1: Get profile membership analysis (user counts, outliers)
      const profileMembership = await this.analyzeProfileMembership(orgId);

      // Step 2: Get profile baselines and drift
      const profileBaselines = await this.getProfileBaselines(orgId);

      // Step 3: Get user capability sets for clustering
      const userCapabilities = await this.getUserCapabilitySets(orgId);

      // Step 4: Cluster users within profiles
      const profileClusters = await this.clusterUsersWithinProfiles(
        orgId,
        profileMembership,
        userCapabilities
      );

      // Step 5: Find cross-profile consolidation opportunities
      const crossProfileClusters = await this.findCrossProfileClusters(
        profileMembership,
        userCapabilities
      );

      // Step 6: Generate PS brick recommendations
      const psBricks = await this.generatePSBricks(profileClusters, crossProfileClusters);

      // Step 7: Generate PSG compositions
      const psgCompositions = await this.generatePSGCompositions(psBricks, profileClusters);

      // Step 8: Generate migration plans
      const migrationPlans = await this.generateMigrationPlans(
        orgId,
        profileMembership,
        psBricks,
        psgCompositions
      );

      // Step 9: Use AI to enhance recommendations
      const aiEnhanced = await this.enhanceWithAI(orgId, {
        profileMembership,
        profileBaselines,
        profileClusters,
        crossProfileClusters,
        psBricks,
        psgCompositions,
        migrationPlans
      });

      // Step 10: Compile final recommendations
      const recommendations = {
        orgId,
        analyzedAt: new Date().toISOString(),
        summary: {
          totalProfiles: profileMembership.length,
          outlierProfiles: profileMembership.filter(p => p.isOutlier).length,
          totalUsers: profileMembership.reduce((sum, p) => sum + p.userCount, 0),
          highDriftProfiles: profileBaselines.filter(p => p.driftRate > this.config.driftThreshold).length,
          consolidationOpportunities: crossProfileClusters.length,
          recommendedPSBricks: psBricks.length,
          recommendedPSGs: psgCompositions.length
        },
        profileMembership,
        profileBaselines,
        outlierProfiles: this.identifyOutlierProfiles(profileMembership, profileBaselines),
        consolidationRecommendations: this.buildConsolidationRecommendations(
          profileMembership,
          crossProfileClusters,
          psgCompositions
        ),
        psBricks,
        psgCompositions,
        migrationPlans,
        aiInsights: aiEnhanced
      };

      // Cache results
      await this.cacheRecommendations(orgId, recommendations);

      this.logger.info('Profile consolidation recommendations generated', {
        outlierProfiles: recommendations.summary.outlierProfiles,
        consolidationOpportunities: recommendations.summary.consolidationOpportunities
      });

      return recommendations;

    } catch (error) {
      this.logger.error('Failed to generate consolidation recommendations:', error);
      throw error;
    }
  }

  /**
   * Analyze user membership counts per profile
   */
  async analyzeProfileMembership(orgId) {
    this.logger.debug('Analyzing profile membership');

    const query = `
      FOR profile IN org_${orgId}_profiles
        LET users = (
          FOR user IN org_${orgId}_users
            FILTER user.ProfileId == profile.Id
            RETURN user.Id
        )

        LET userCount = LENGTH(users)

        // Get profile container PS
        LET containerPS = FIRST(
          FOR ps IN org_${orgId}_permission_sets
            FILTER ps.ProfileId == profile.Id AND ps.IsOwnedByProfile == true
            RETURN ps
        )

        // Get baseline capabilities
        LET baselineCapabilities = (
          FOR cap IN org_${orgId}_capabilities
            FILTER cap.parentId == containerPS.Id
            RETURN cap.capabilityKey
        )

        // Determine if standard profile (cannot be modified)
        LET isStandard = (
          profile.Name IN [
            'System Administrator', 'Standard User', 'Read Only',
            'Marketing User', 'Contract Manager', 'Solution Manager',
            'Standard Platform User', 'Minimum Access - Salesforce'
          ]
        )

        RETURN {
          profileId: profile.Id,
          profileName: profile.Name,
          isStandard: isStandard,
          userCount: userCount,
          users: users,
          baselineCapabilityCount: LENGTH(baselineCapabilities),
          baselineCapabilities: baselineCapabilities,
          isOutlier: userCount < ${this.config.outlierThreshold} AND !isStandard
        }
    `;

    const cursor = await this.db.query(query);
    const results = await cursor.all();

    return results.sort((a, b) => a.userCount - b.userCount); // Sort by user count ascending
  }

  /**
   * Get profile baselines with drift rates
   */
  async getProfileBaselines(orgId) {
    this.logger.debug('Getting profile baselines');

    const query = `
      FOR profile IN org_${orgId}_profiles
        // Get profile container PS (baseline capabilities)
        LET containerPS = FIRST(
          FOR ps IN org_${orgId}_permission_sets
            FILTER ps.ProfileId == profile.Id AND ps.IsOwnedByProfile == true
            RETURN ps.Id
        )

        // Get baseline capabilities from profile container PS
        LET baselineCapabilities = (
          FOR cap IN org_${orgId}_capabilities
            FILTER cap.parentId == containerPS
            RETURN cap.capabilityKey
        )
        LET baselineCount = LENGTH(baselineCapabilities)

        // Get users with this profile
        LET profileUsers = (
          FOR user IN org_${orgId}_users
            FILTER user.ProfileId == profile.Id
            RETURN user.Id
        )

        // For each user, calculate ADDITIONAL capabilities (beyond baseline)
        LET userAddonCounts = (
          FOR userId IN profileUsers
            LET userEffectiveCaps = FIRST(
              FOR uc IN org_${orgId}_user_capabilities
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

        // Identify toxic permissions in baseline
        LET toxicPerms = (
          FOR cap IN baselineCapabilities
            FILTER CONTAINS(cap, 'sysperm:ModifyAllData') OR
                   CONTAINS(cap, 'sysperm:ViewAllData') OR
                   CONTAINS(cap, 'sysperm:ManageUsers') OR
                   CONTAINS(cap, 'sysperm:AuthorApex') OR
                   CONTAINS(cap, 'sysperm:CustomizeApplication')
            RETURN cap
        )

        FILTER LENGTH(profileUsers) > 0
        RETURN {
          profileId: profile.Id,
          profileName: profile.Name,
          userCount: LENGTH(profileUsers),
          baselineCapabilities: baselineCount,
          avgAddonCapabilities: avgAddons,
          driftRate: driftRate,
          hasToxicPerms: LENGTH(toxicPerms) > 0,
          toxicPerms: toxicPerms
        }
    `;

    const cursor = await this.db.query(query);
    return await cursor.all();
  }

  /**
   * Get user capability sets for clustering
   */
  async getUserCapabilitySets(orgId) {
    this.logger.debug('Getting user capability sets');

    const query = `
      FOR user IN org_${orgId}_users
        LET effectiveCaps = FIRST(
          FOR uc IN org_${orgId}_user_capabilities
            FILTER uc.userId == user.Id
            RETURN uc
        )

        RETURN {
          userId: user.Id,
          userName: user.Name,
          profileId: user.ProfileId,
          capabilities: effectiveCaps.capabilities || [],
          capabilityCount: effectiveCaps.capabilityCount || 0
        }
    `;

    const cursor = await this.db.query(query);
    const results = await cursor.all();

    // Convert to Map for quick lookup
    const userCapMap = new Map();
    results.forEach(user => {
      userCapMap.set(user.userId, new Set(user.capabilities));
    });

    return { users: results, capabilityMap: userCapMap };
  }

  /**
   * Calculate Jaccard similarity between two capability sets
   */
  jaccardSimilarity(setA, setB) {
    if (setA.size === 0 && setB.size === 0) return 1.0;
    if (setA.size === 0 || setB.size === 0) return 0.0;

    const intersection = new Set([...setA].filter(x => setB.has(x)));
    const union = new Set([...setA, ...setB]);

    return intersection.size / union.size;
  }

  /**
   * Cluster users within each profile by capability similarity
   */
  async clusterUsersWithinProfiles(orgId, profileMembership, userCapabilities) {
    this.logger.debug('Clustering users within profiles');

    const clusters = [];

    for (const profile of profileMembership) {
      if (profile.userCount === 0) continue;

      const profileUsers = profile.users;
      const unassigned = new Set(profileUsers);
      const profileClusters = [];

      while (unassigned.size > 0) {
        const seedId = [...unassigned][0];
        unassigned.delete(seedId);

        const seedCaps = userCapabilities.capabilityMap.get(seedId);
        if (!seedCaps) continue;

        const cluster = {
          users: [seedId],
          capabilities: seedCaps,
          profileId: profile.profileId,
          profileName: profile.profileName
        };

        // Find similar users
        const toRemove = [];
        for (const userId of unassigned) {
          const userCaps = userCapabilities.capabilityMap.get(userId);
          if (!userCaps) continue;

          const similarity = this.jaccardSimilarity(seedCaps, userCaps);
          if (similarity >= this.config.jaccardThreshold) {
            cluster.users.push(userId);
            toRemove.push(userId);
          }
        }

        toRemove.forEach(id => unassigned.delete(id));
        profileClusters.push(cluster);
      }

      clusters.push({
        profileId: profile.profileId,
        profileName: profile.profileName,
        clusters: profileClusters,
        clusterCount: profileClusters.length
      });
    }

    return clusters;
  }

  /**
   * Find cross-profile clusters (users with similar capabilities across different profiles)
   */
  async findCrossProfileClusters(profileMembership, userCapabilities) {
    this.logger.debug('Finding cross-profile consolidation opportunities');

    const allUsers = userCapabilities.users;
    const crossProfileClusters = [];

    // Group users by similar capability sets across profiles
    const processed = new Set();

    for (const user of allUsers) {
      if (processed.has(user.userId)) continue;

      const userCaps = userCapabilities.capabilityMap.get(user.userId);
      if (!userCaps) continue;

      const cluster = {
        users: [{ userId: user.userId, profileId: user.profileId, profileName: await this.getProfileName(user.profileId, profileMembership) }],
        capabilityCount: userCaps.size,
        profilesSpanned: new Set([user.profileId])
      };

      // Find similar users from OTHER profiles
      for (const otherUser of allUsers) {
        if (processed.has(otherUser.userId) || otherUser.userId === user.userId) continue;
        if (otherUser.profileId === user.profileId) continue; // Skip same profile

        const otherCaps = userCapabilities.capabilityMap.get(otherUser.userId);
        if (!otherCaps) continue;

        const similarity = this.jaccardSimilarity(userCaps, otherCaps);
        if (similarity >= this.config.jaccardThreshold) {
          cluster.users.push({
            userId: otherUser.userId,
            profileId: otherUser.profileId,
            profileName: await this.getProfileName(otherUser.profileId, profileMembership)
          });
          cluster.profilesSpanned.add(otherUser.profileId);
          processed.add(otherUser.userId);
        }
      }

      processed.add(user.userId);

      // Only include if spans multiple profiles (consolidation opportunity)
      if (cluster.profilesSpanned.size > 1) {
        crossProfileClusters.push({
          ...cluster,
          profilesSpanned: Array.from(cluster.profilesSpanned),
          userCount: cluster.users.length,
          consolidationPotential: 'high' // These users could share a PSG
        });
      }
    }

    return crossProfileClusters.sort((a, b) => b.userCount - a.userCount);
  }

  getProfileName(profileId, profileMembership) {
    const profile = profileMembership.find(p => p.profileId === profileId);
    return profile?.profileName || 'Unknown';
  }

  /**
   * Generate PS brick recommendations using 3-tier architecture
   *
   * Tier 1 (Base): System permissions ALL users need - 1 shared brick
   * Tier 2 (Read): UI/Tab/Object READ permissions by functional area - 2-3 shared bricks
   * Tier 3 (Persona): Role-specific CRUD permissions - 1 brick per profile
   */
  async generatePSBricks(profileClusters, crossProfileClusters) {
    this.logger.debug('Generating 3-tier PS brick recommendations');

    const bricks = [];

    // ============================================================
    // TIER 1: Base Permissions (1 shared brick for ALL users)
    // ============================================================
    const basePerms = this.extractBasePermissions(profileClusters);
    bricks.push({
      id: 'PS-Brick-Tier1-Base',
      tier: 'Base',
      name: 'PS-Base-Essential',
      label: 'Base - Essential System Permissions',
      description: 'Core system permissions required by all users (RunFlow, API, Lightning)',
      domain: 'SystemPerms',
      capabilities: basePerms,
      capabilityCount: basePerms.length,
      applicableProfiles: 'ALL', // All profiles use this brick
      applicableUsers: 'ALL',
      userCount: this.getTotalUserCount(profileClusters),
      source: 'tier1-base',
      reusable: true,
      sharingScope: 'organization-wide'
    });

    // ============================================================
    // TIER 2: Read Permissions by Functional Area (2-3 shared bricks)
    // ============================================================
    const functionalAreas = this.groupProfilesByFunctionalArea(profileClusters);

    for (const [areaName, profiles] of Object.entries(functionalAreas)) {
      const readPerms = this.extractReadPermissions(profiles);

      bricks.push({
        id: `PS-Brick-Tier2-${areaName}`,
        tier: 'Read',
        name: `PS-Read-${areaName}`,
        label: `Read Access - ${areaName}`,
        description: `Read-only access to ${areaName} objects, tabs, and apps`,
        domain: 'Read',
        functionalArea: areaName,
        capabilities: readPerms,
        capabilityCount: readPerms.length,
        applicableProfiles: profiles.map(p => p.profileId),
        applicableUsers: this.getUsersFromProfiles(profiles),
        userCount: this.getUserCountFromProfiles(profiles),
        source: 'tier2-read',
        reusable: true,
        sharingScope: 'functional-area'
      });
    }

    // ============================================================
    // TIER 3: Persona-Specific CRUD Permissions (1 brick per profile)
    // ============================================================
    for (const profileCluster of profileClusters) {
      // Skip if no users or standard profile with < 10 users (consolidate instead)
      if (profileCluster.clusterCount === 0 ||
          (profileCluster.clusters[0]?.users?.length || 0) < 2) {
        continue;
      }

      const personaPerms = this.extractPersonaPermissions(profileCluster);

      bricks.push({
        id: `PS-Brick-Tier3-${profileCluster.profileName.replace(/\s+/g, '')}`,
        tier: 'Persona',
        name: `PS-Persona-${profileCluster.profileName.replace(/\s+/g, '')}`,
        label: `Persona - ${profileCluster.profileName}`,
        description: `Role-specific CRUD permissions for ${profileCluster.profileName} users`,
        domain: 'PersonaCRUD',
        profileId: profileCluster.profileId,
        profileName: profileCluster.profileName,
        capabilities: personaPerms,
        capabilityCount: personaPerms.length,
        applicableProfiles: [profileCluster.profileId],
        applicableUsers: this.getUsersFromProfileCluster(profileCluster),
        userCount: this.getUserCountFromProfileCluster(profileCluster),
        source: 'tier3-persona',
        reusable: false, // Persona-specific
        sharingScope: 'profile-specific'
      });
    }

    this.logger.info(`Generated ${bricks.length} PS bricks (1 Base + ${functionalAreas.size || Object.keys(functionalAreas).length} Read + ${bricks.filter(b => b.tier === 'Persona').length} Persona)`);

    return bricks;
  }

  /**
   * Extract base system permissions common to ALL users
   */
  extractBasePermissions(profileClusters) {
    const basePermSet = new Set([
      'sysperm:RunFlow',
      'sysperm:UseWebLink',
      'sysperm:ApiEnabled',
      'app:LightningExperienceUser',
      'app:LightningConsoleAllowedForUser',
      'sysperm:ViewHelpLink',
      'sysperm:AllowViewKnowledge',
      'sysperm:EnableNotifications'
    ]);

    // Find permissions present in 80%+ of all profiles (universal permissions)
    const allCapabilities = new Map(); // capabilityKey -> count of profiles

    for (const profileCluster of profileClusters) {
      for (const cluster of profileCluster.clusters) {
        if (cluster.capabilities) {
          for (const cap of cluster.capabilities) {
            // Only consider system permissions and app access
            if (cap.startsWith('sysperm:') || cap.startsWith('app:')) {
              allCapabilities.set(cap, (allCapabilities.get(cap) || 0) + 1);
            }
          }
        }
      }
    }

    const totalProfiles = profileClusters.length;
    const universalThreshold = totalProfiles * 0.8;

    allCapabilities.forEach((count, cap) => {
      if (count >= universalThreshold) {
        basePermSet.add(cap);
      }
    });

    return Array.from(basePermSet);
  }

  /**
   * Group profiles by functional area (Sales, Operations, Support, etc.)
   */
  groupProfilesByFunctionalArea(profileClusters) {
    const areas = {
      Sales: [],
      Operations: [],
      Support: []
    };

    for (const profileCluster of profileClusters) {
      const profileName = profileCluster.profileName.toLowerCase();

      if (profileName.includes('sales') || profileName.includes('account') || profileName.includes('revenue')) {
        areas.Sales.push(profileCluster);
      } else if (profileName.includes('operations') || profileName.includes('ops') || profileName.includes('fulfillment')) {
        areas.Operations.push(profileCluster);
      } else if (profileName.includes('support') || profileName.includes('service') || profileName.includes('customer')) {
        areas.Support.push(profileCluster);
      } else {
        // Default to Operations for unmapped profiles
        areas.Operations.push(profileCluster);
      }
    }

    // Remove empty areas
    Object.keys(areas).forEach(key => {
      if (areas[key].length === 0) delete areas[key];
    });

    return areas;
  }

  /**
   * Extract READ-ONLY permissions for a functional area
   */
  extractReadPermissions(profiles) {
    // Determine functional area from profile names
    const profileNames = profiles.map(p => p.profileName.toLowerCase()).join(' ');

    // Return READ permissions based on functional area (Salesforce best practice)
    if (/sales|client|rep|opportunity/i.test(profileNames)) {
      // Sales functional area
      return [
        'obj:Account:read',
        'obj:Contact:read',
        'obj:Opportunity:read',
        'obj:Lead:read',
        'obj:Quote:read',
        'obj:Contract:read',
        'tab:Sales',
        'tab:Opportunities',
        'tab:Accounts',
        'app:Sales'
      ];
    } else if (/operations|csc|service|support/i.test(profileNames)) {
      // Operations/Service functional area
      return [
        'obj:Account:read',
        'obj:Contact:read',
        'obj:Case:read',
        'obj:Order:read',
        'obj:Asset:read',
        'tab:Service',
        'tab:Cases',
        'app:ServiceConsole'
      ];
    } else if (/admin|management/i.test(profileNames)) {
      // Admin/Management functional area
      return [
        'obj:User:read',
        'obj:Profile:read',
        'obj:PermissionSet:read',
        'obj:Report:read',
        'obj:Dashboard:read',
        'tab:Setup',
        'app:AppLauncher'
      ];
    }

    // Default read permissions
    return [
      'obj:Account:read',
      'obj:Contact:read',
      'tab:Home',
      'app:Standard'
    ];
  }

  /**
   * Extract CRUD permissions specific to a persona/role
   */
  extractPersonaPermissions(profileCluster) {
    const personaPerms = new Set();

    for (const cluster of profileCluster.clusters) {
      if (cluster.capabilities) {
        for (const cap of cluster.capabilities) {
          // Include CREATE, EDIT, DELETE permissions + FLS EDIT
          if ((cap.startsWith('obj:') && (cap.includes(':create') || cap.includes(':edit') || cap.includes(':delete'))) ||
              (cap.startsWith('fls:') && cap.includes(':edit')) ||
              cap.startsWith('apex:')) {
            personaPerms.add(cap);
          }
        }
      }
    }

    return Array.from(personaPerms);
  }

  getTotalUserCount(profileClusters) {
    return profileClusters.reduce((sum, pc) => {
      return sum + pc.clusters.reduce((clusterSum, cluster) => clusterSum + cluster.users.length, 0);
    }, 0);
  }

  getUsersFromProfiles(profiles) {
    const users = [];
    profiles.forEach(pc => {
      pc.clusters.forEach(cluster => {
        users.push(...cluster.users);
      });
    });
    return users;
  }

  getUserCountFromProfiles(profiles) {
    return profiles.reduce((sum, pc) => {
      return sum + pc.clusters.reduce((clusterSum, cluster) => clusterSum + cluster.users.length, 0);
    }, 0);
  }

  getUsersFromProfileCluster(profileCluster) {
    const users = [];
    profileCluster.clusters.forEach(cluster => {
      users.push(...cluster.users);
    });
    return users;
  }

  getUserCountFromProfileCluster(profileCluster) {
    return profileCluster.clusters.reduce((sum, cluster) => sum + cluster.users.length, 0);
  }

  /**
   * Group capabilities by domain (Object CRUD, FLS, Apex, System, etc.)
   */
  groupCapabilitiesByDomain(capabilities) {
    const domains = {
      ObjectCRUD: [],
      FieldSecurity: [],
      SystemPerms: [],
      ApexAccess: [],
      TabAccess: [],
      AppAccess: []
    };

    capabilities.forEach(cap => {
      if (cap.startsWith('obj:')) {
        domains.ObjectCRUD.push(cap);
      } else if (cap.startsWith('fls:')) {
        domains.FieldSecurity.push(cap);
      } else if (cap.startsWith('sysperm:')) {
        domains.SystemPerms.push(cap);
      } else if (cap.startsWith('apex:')) {
        domains.ApexAccess.push(cap);
      } else if (cap.startsWith('tab:')) {
        domains.TabAccess.push(cap);
      } else if (cap.startsWith('app:')) {
        domains.AppAccess.push(cap);
      }
    });

    // Remove empty domains
    Object.keys(domains).forEach(key => {
      if (domains[key].length === 0) delete domains[key];
    });

    return domains;
  }

  getSampleCapabilities(users) {
    // For now, return empty array - would need to query actual caps
    return [];
  }

  /**
   * Generate PSG compositions that STACK 3+ bricks (Base + Read + Persona)
   *
   * Each PSG must contain:
   * - 1 Base brick (Tier 1)
   * - 1 Read brick (Tier 2) matching functional area
   * - 1 Persona brick (Tier 3) for role-specific CRUD
   * = Minimum 3 components per PSG
   */
  async generatePSGCompositions(psBricks, profileClusters) {
    this.logger.debug('Generating 3-tier PSG compositions');

    const psgs = [];

    // Get brick references by tier
    const baseBrick = psBricks.find(b => b.tier === 'Base');
    const readBricks = psBricks.filter(b => b.tier === 'Read');
    const personaBricks = psBricks.filter(b => b.tier === 'Persona');

    if (!baseBrick) {
      this.logger.warn('No base brick found - cannot generate PSGs');
      return [];
    }

    // Create one PSG per profile that stacks the 3 tiers
    for (const profileCluster of profileClusters) {
      // Skip profiles with no users
      if (profileCluster.clusterCount === 0 ||
          (profileCluster.clusters[0]?.users?.length || 0) < 2) {
        continue;
      }

      // Find the persona brick for this profile
      const personaBrick = personaBricks.find(b => b.profileId === profileCluster.profileId);
      if (!personaBrick) {
        this.logger.debug(`No persona brick for ${profileCluster.profileName}, skipping PSG`);
        continue;
      }

      // Determine functional area for this profile
      const functionalArea = this.determineProfileFunctionalArea(profileCluster.profileName);
      const readBrick = readBricks.find(b => b.functionalArea === functionalArea);

      if (!readBrick) {
        this.logger.warn(`No read brick for functional area ${functionalArea}, using first available`);
      }

      // Stack the 3 tiers: Base + Read + Persona
      const components = [
        baseBrick,
        readBrick || readBricks[0], // Fallback to first read brick if no match
        personaBrick
      ].filter(Boolean); // Remove any undefined bricks

      if (components.length < 3) {
        this.logger.warn(`Cannot create PSG for ${profileCluster.profileName} - insufficient bricks (${components.length}/3)`);
        continue;
      }

      const psgName = `PSG-${profileCluster.profileName.replace(/\s+/g, '')}`;

      psgs.push({
        id: psgName,
        name: psgName,
        label: `PSG for ${profileCluster.profileName}`,
        description: `Replaces "${profileCluster.profileName}" profile with ${components.length} modular Permission Sets (Base + Read + Persona)`,
        profileId: profileCluster.profileId,
        profileName: profileCluster.profileName,
        functionalArea: functionalArea,
        components: components.map(b => b.id),
        componentDetails: components.map(b => ({
          id: b.id,
          name: b.name,
          tier: b.tier,
          label: b.label,
          capabilityCount: b.capabilityCount,
          sharingScope: b.sharingScope
        })),
        tierBreakdown: {
          base: baseBrick.name,
          read: readBrick?.name || readBricks[0]?.name,
          persona: personaBrick.name
        },
        applicableUsers: this.getUsersFromProfileCluster(profileCluster),
        userCount: this.getUserCountFromProfileCluster(profileCluster),
        totalCapabilities: components.reduce((sum, b) => sum + b.capabilityCount, 0),
        replacesProfile: true,
        migrationStrategy: this.generatePSGMigrationStrategy(profileCluster, components)
      });
    }

    this.logger.info(`Generated ${psgs.length} PSGs (each with 3+ stacked bricks)`);

    return psgs.sort((a, b) => b.userCount - a.userCount); // Sort by user count descending
  }

  /**
   * Determine functional area from profile name
   */
  determineProfileFunctionalArea(profileName) {
    const name = profileName.toLowerCase();

    if (name.includes('sales') || name.includes('account') || name.includes('revenue')) {
      return 'Sales';
    } else if (name.includes('support') || name.includes('service') || name.includes('customer')) {
      return 'Support';
    } else if (name.includes('operations') || name.includes('ops') || name.includes('fulfillment')) {
      return 'Operations';
    }

    // Default to Operations for unmapped profiles
    return 'Operations';
  }

  /**
   * Generate migration strategy for PSG
   */
  generatePSGMigrationStrategy(profileCluster, components) {
    return {
      phase1: {
        title: 'Create Permission Sets',
        description: `Create ${components.length} Permission Sets from the 3-tier brick design`,
        bricks: components.map(c => c.name)
      },
      phase2: {
        title: 'Create Permission Set Group',
        description: `Create PSG-${profileCluster.profileName.replace(/\s+/g, '')} and add ${components.length} Permission Sets`,
        psgName: `PSG-${profileCluster.profileName.replace(/\s+/g, '')}`
      },
      phase3: {
        title: 'Assign Users to PSG',
        description: `Assign ${this.getUserCountFromProfileCluster(profileCluster)} users to the new PSG`,
        userCount: this.getUserCountFromProfileCluster(profileCluster)
      },
      phase4: {
        title: 'Migrate to Standard Profile',
        description: `Change user profiles from "${profileCluster.profileName}" to "Standard User"`,
        sourceProfile: profileCluster.profileName,
        targetProfile: 'Standard User'
      },
      phase5: {
        title: 'Deactivate Custom Profile',
        description: `Archive or delete "${profileCluster.profileName}" profile after validation`,
        profileToRemove: profileCluster.profileName
      }
    };
  }

  /**
   * Generate migration plans
   */
  async generateMigrationPlans(orgId, profileMembership, psBricks, psgCompositions) {
    this.logger.debug('Generating migration plans');

    const plans = [];

    // For each outlier profile, recommend consolidation
    const outliers = profileMembership.filter(p => p.isOutlier);

    for (const outlier of outliers) {
      // Find PSG that could replace this profile
      const applicablePSG = psgCompositions.find(psg =>
        psg.applicableUsers.some(userId => outlier.users.includes(userId))
      );

      if (applicablePSG) {
        plans.push({
          profileId: outlier.profileId,
          profileName: outlier.profileName,
          userCount: outlier.userCount,
          action: 'CONSOLIDATE',
          recommendation: `Consolidate "${outlier.profileName}" profile (${outlier.userCount} users) into PSG "${applicablePSG.name}"`,
          steps: [
            {
              step: 1,
              action: 'Create Permission Sets',
              description: `Create ${applicablePSG.components.length} Permission Sets as defined in PS bricks`,
              details: applicablePSG.componentDetails.map(b => b.name)
            },
            {
              step: 2,
              action: 'Create Permission Set Group',
              description: `Create PSG "${applicablePSG.name}" with ${applicablePSG.components.length} components`
            },
            {
              step: 3,
              action: 'Assign Users to PSG',
              description: `Assign ${outlier.userCount} users to PSG "${applicablePSG.name}"`
            },
            {
              step: 4,
              action: 'Migrate Users to Standard Profile',
              description: `Move users from "${outlier.profileName}" to "Standard User" profile`
            },
            {
              step: 5,
              action: 'Remove Custom Profile',
              description: `Delete "${outlier.profileName}" profile after validation`
            }
          ],
          estimatedRiskReduction: 40,
          effort: 'medium',
          psgId: applicablePSG.id
        });
      }
    }

    return plans;
  }

  /**
   * Identify outlier profiles with recommendations
   */
  identifyOutlierProfiles(profileMembership, profileBaselines) {
    const outliers = profileMembership
      .filter(p => p.isOutlier)
      .map(profile => {
        const baseline = profileBaselines.find(b => b.profileId === profile.profileId);

        return {
          profileId: profile.profileId,
          profileName: profile.profileName,
          userCount: profile.userCount,
          driftRate: baseline?.driftRate || 0,
          hasToxicPerms: baseline?.hasToxicPerms || false,
          recommendation: this.getOutlierRecommendation(profile, baseline),
          priority: profile.userCount <= 2 ? 'high' : 'medium'
        };
      });

    return outliers.sort((a, b) => a.userCount - b.userCount);
  }

  getOutlierRecommendation(profile, baseline) {
    if (profile.userCount === 0) {
      return `Delete unused profile "${profile.profileName}"`;
    } else if (profile.userCount <= 2) {
      return `Consolidate ${profile.userCount} user${profile.userCount > 1 ? 's' : ''} from "${profile.profileName}" into a PSG and migrate to Standard User profile`;
    } else {
      return `Consider consolidating "${profile.profileName}" (${profile.userCount} users) into PSG-based architecture`;
    }
  }

  /**
   * Build consolidation recommendations from cross-profile clusters
   */
  buildConsolidationRecommendations(profileMembership, crossProfileClusters, psgCompositions) {
    const recommendations = [];

    for (const cluster of crossProfileClusters) {
      const profileNames = cluster.profilesSpanned.map(id =>
        this.getProfileName(id, profileMembership)
      );

      recommendations.push({
        id: `CONSOL-${recommendations.length + 1}`,
        type: 'cross-profile-consolidation',
        description: `${cluster.userCount} users across ${cluster.profilesSpanned.length} profiles have similar access patterns`,
        profilesAffected: cluster.profilesSpanned,
        profileNames,
        userCount: cluster.userCount,
        recommendation: `Create a shared PSG for these ${cluster.userCount} users instead of maintaining separate profile-based access`,
        benefits: [
          `Reduce complexity by consolidating ${cluster.profilesSpanned.length} profiles into 1 PSG`,
          `Easier to maintain and audit access for this cohort`,
          `Consistent access patterns across organizational boundaries`
        ],
        priority: cluster.userCount > 10 ? 'high' : 'medium'
      });
    }

    return recommendations.sort((a, b) => b.userCount - a.userCount);
  }

  /**
   * Enhance recommendations with AI analysis
   */
  async enhanceWithAI(orgId, analysisData) {
    this.logger.debug('Enhancing recommendations with AI');

    try {
      const context = {
        profileCount: analysisData.profileMembership.length,
        outlierCount: analysisData.profileMembership.filter(p => p.isOutlier).length,
        highDriftCount: analysisData.profileBaselines.filter(p => p.driftRate > this.config.driftThreshold).length,
        consolidationOpportunities: analysisData.crossProfileClusters.length,
        psBrickCount: analysisData.psBricks.length
      };

      const userPrompt = `Analyze this Salesforce permission consolidation opportunity:

${JSON.stringify(context, null, 2)}

Provide strategic insights on:
1. Priority order for consolidation
2. Risks and mitigation strategies
3. Business impact assessment
4. Recommended phasing approach

Respond with valid JSON following this schema:
{
  "priorityOrder": ["profile1", "profile2"],
  "risks": [{"risk": "...", "mitigation": "..."}],
  "businessImpact": "...",
  "phasingRecommendation": "..."
}`;

      // Use cachedLLMCall with recipe-scoped caching for permission recommendations
      const cache = this.orchestrator?.cache || this.redis;
      const llmResult = await cachedLLMCall(
        this.orchestrator,
        cache,
        orgId,
        this.prompts.systemPrompt,
        userPrompt,
        {
          temperature: this.config.temperature,
          maxTokens: this.config.maxTokens,
          cachePrefix: 'permission-recommendation:enhance',  // Recipe-scoped cache
          cacheTTL: 1800  // 30 min cache for recommendations
        }
      );

      if (llmResult) {
        return this.parseAIResponse(typeof llmResult === 'string' ? llmResult : JSON.stringify(llmResult));
      }

      return { note: 'AI enhancement not available' };
    } catch (error) {
      this.logger.warn('AI enhancement failed, continuing without it:', error.message);
      return { note: 'AI enhancement failed' };
    }
  }

  parseAIResponse(response) {
    try {
      const jsonMatch = response.match(/```json\n([\s\S]*?)\n```/);
      if (jsonMatch) {
        return JSON.parse(jsonMatch[1]);
      }
      return JSON.parse(response);
    } catch (error) {
      return { note: 'Could not parse AI response' };
    }
  }

  /**
   * Cache recommendations in Redis
   */
  async cacheRecommendations(orgId, recommendations) {
    const key = `org:${orgId}:permission-recommendations`;
    await this.redis.setEx(key, 3600, JSON.stringify(recommendations)); // 1 hour TTL
    this.logger.debug('Cached consolidation recommendations');
  }

  /**
   * Get cached recommendations
   */
  async getCachedRecommendations(orgId) {
    const key = `org:${orgId}:permission-recommendations`;
    const cached = await this.redis.get(key);
    return cached ? JSON.parse(cached) : null;
  }
}

export default PermissionRecommendationService;
