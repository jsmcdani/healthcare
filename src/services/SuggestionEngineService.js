/**
 * Suggestion Engine Service
 *
 * Generates risk scores and actionable recommendations from metadata changes and blast radius analysis.
 * Runs nightly AFTER DiffEngine and BlastRadiusAnalyzer complete.
 *
 * Architecture: AI-Driven Recommendation Layer
 * - Combines change detection + blast radius + historical patterns
 * - Scores risk 0-10 based on impact and change type
 * - Generates actionable recommendations
 * - Stores suggestions in Suggestion collection
 * - Feeds GitHubImpactAgentService for natural language queries
 */

import { Logger } from '../utils/logger.js';

export class SuggestionEngineService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('SuggestionEngine');

    // Risk scoring weights
    this.weights = {
      directImpacts: 0.4,
      transitiveImpacts: 0.2,
      changeType: 0.2,
      metadataType: 0.1,
      frequency: 0.1
    };

    // Metrics
    this.metrics = {
      suggestionsGenerated: 0,
      highRiskSuggestions: 0,
      mediumRiskSuggestions: 0,
      lowRiskSuggestions: 0,
      errors: 0
    };
  }

  /**
   * Initialize service
   */
  async initialize() {
    await this.ensureCollections();
    this.logger.info('Suggestion Engine Service initialized');
    return true;
  }

  /**
   * Ensure required collections exist
   */
  async ensureCollections() {
    const db = this.orchestrator.db;
    const collections = ['Suggestion', 'MetadataChange'];

    for (const name of collections) {
      try {
        const collection = db.collection(name);
        await collection.get();
      } catch (error) {
        if (error.code === 404 || error.errorNum === 1203) {
          await db.createCollection(name);
          this.logger.info(`Created collection: ${name}`);
        }
      }
    }

    // Ensure indexes for efficient queries
    const suggestionCollection = db.collection('Suggestion');
    try {
      await suggestionCollection.ensureIndex({
        type: 'persistent',
        fields: ['orgId', 'generatedAt']
      });
      await suggestionCollection.ensureIndex({
        type: 'persistent',
        fields: ['orgId', 'riskScore']
      });
    } catch (error) {
      this.logger.warn('Index creation failed (may already exist):', error.message);
    }
  }

  /**
   * Run nightly suggestion generation
   *
   * Takes results from DiffEngine and BlastRadiusAnalyzer, generates recommendations.
   *
   * @param {string} orgId - Organization ID
   * @param {Array} changes - Changes from DiffEngine
   * @param {Array} blastRadiusResults - Blast radius results from BlastRadiusAnalyzer
   * @returns {Object} Suggestion generation results
   */
  async runNightlySuggestions(orgId, changes, blastRadiusResults) {
    const startTime = Date.now();
    this.logger.info(`Generating suggestions for ${changes.length} changes in org ${orgId}`);

    try {
      const db = this.orchestrator.db;
      const suggestions = [];

      // Process each change with its blast radius
      for (let i = 0; i < changes.length; i++) {
        const change = changes[i];
        const blastRadius = blastRadiusResults[i];

        if (!blastRadius || blastRadius.error) {
          this.logger.warn(`Skipping suggestion for ${change.objectName} - no blast radius data`);
          continue;
        }

        // Compute risk score
        const riskScore = this.computeRiskScore(change, blastRadius.blastRadius);

        // Generate recommendations
        const recommendations = this.generateRecommendations(change, blastRadius.blastRadius, riskScore);

        // Create suggestion record
        const suggestion = await this.createSuggestion(db, {
          orgId,
          changeId: change._key,
          metadataType: change.metadataType,
          objectName: change.objectName,
          changeType: change.changeType,
          riskScore,
          riskLevel: this.getRiskLevel(riskScore),
          blastRadius: {
            directImpacts: blastRadius.blastRadius.directImpacts,
            transitiveImpacts: blastRadius.blastRadius.transitiveImpacts,
            totalImpacts: blastRadius.blastRadius.totalImpacts
          },
          recommendations,
          lastModifiedBy: change.lastModifiedBy,
          lastModifiedDate: change.lastModifiedDate,
          snapshotDate: change.toSnapshot
        });

        suggestions.push(suggestion);

        // Update metrics
        this.metrics.suggestionsGenerated++;
        if (riskScore >= 7) this.metrics.highRiskSuggestions++;
        else if (riskScore >= 4) this.metrics.mediumRiskSuggestions++;
        else this.metrics.lowRiskSuggestions++;
      }

      // Update change records to mark as analyzed
      await this.markChangesAnalyzed(db, changes);

      const duration = Date.now() - startTime;

      this.logger.info(`Generated ${suggestions.length} suggestions (High: ${this.metrics.highRiskSuggestions}, Medium: ${this.metrics.mediumRiskSuggestions}, Low: ${this.metrics.lowRiskSuggestions})`);

      return {
        success: true,
        orgId,
        suggestionsGenerated: suggestions.length,
        breakdown: {
          high: suggestions.filter(s => s.riskLevel === 'high').length,
          medium: suggestions.filter(s => s.riskLevel === 'medium').length,
          low: suggestions.filter(s => s.riskLevel === 'low').length
        },
        suggestions,
        duration
      };

    } catch (error) {
      this.logger.error('Suggestion generation failed:', error);
      this.metrics.errors++;
      throw error;
    }
  }

  /**
   * Run scheduled suggestions for all active orgs (called by BackgroundServiceManager)
   * Wrapper method with no parameters for nightly automation
   */
  async runScheduledSuggestions() {
    try {
      this.logger.info('🕐 Running scheduled suggestion generation for all orgs...');

      // Get all active orgs from registry (returns {inbound: [], outbound: []})
      const orgsData = await this.orchestrator.orgRegistry.getAllOrgs();
      const allOrgs = [...(orgsData.inbound || []), ...(orgsData.outbound || [])];
      const activeOrgs = allOrgs.filter(org => org.active !== false);

      this.logger.info(`Found ${activeOrgs.length} active orgs for suggestion generation`);

      // Get today's date for filtering
      const today = new Date();
      const todayDate = today.toISOString().split('T')[0];
      const yesterday = new Date(today);
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayDate = yesterday.toISOString().split('T')[0];

      const results = [];

      for (const org of activeOrgs) {
        try {
          this.logger.info(`📊 Running suggestion generation for org: ${org.orgId} (${org.name})`);

          const db = this.orchestrator.db;

          // Get recent metadata changes
          const changesCursor = await db.query(`
            FOR change IN MetadataChange
              FILTER change.orgId == @orgId
              FILTER change.date >= @yesterdayDate AND change.date <= @todayDate
              FILTER change.analyzed != true
              RETURN change
          `, { orgId: org.orgId, yesterdayDate, todayDate });

          const changes = await changesCursor.all();

          if (changes.length === 0) {
            this.logger.info(`No unanalyzed changes found for ${org.orgId}, skipping suggestion generation`);
            continue;
          }

          this.logger.info(`Found ${changes.length} changes for ${org.orgId}, generating suggestions...`);

          // Get corresponding blast radius results from ImpactAnalysis
          const impactCursor = await db.query(`
            FOR impact IN ImpactAnalysis
              FILTER impact.orgId == @orgId
              FILTER impact.analysisType == 'blast_radius'
              FILTER impact.analyzedAt >= @yesterdayDate
              RETURN impact
          `, { orgId: org.orgId, yesterdayDate: yesterdayDate + 'T00:00:00.000Z' });

          const impactAnalyses = await impactCursor.all();

          // Match changes with their blast radius results
          const blastRadiusResults = changes.map(change => {
            const matchingImpact = impactAnalyses.find(
              impact => impact.objectName === change.objectName
            );

            if (matchingImpact) {
              return {
                change,
                blastRadius: matchingImpact.results
              };
            } else {
              // No blast radius found, use empty result
              return {
                change,
                blastRadius: {
                  success: true,
                  directImpacts: 0,
                  transitiveImpacts: 0,
                  totalImpacts: 0,
                  affectedComponents: []
                }
              };
            }
          });

          // Run suggestion generation
          const suggestionResult = await this.runNightlySuggestions(
            org.orgId,
            changes,
            blastRadiusResults
          );

          results.push({
            orgId: org.orgId,
            suggestionsGenerated: suggestionResult.suggestionsGenerated,
            breakdown: suggestionResult.breakdown
          });

        } catch (orgError) {
          this.logger.error(`Failed suggestion generation for ${org.orgId}:`, {
            error: orgError.message,
            orgId: org.orgId
          });
        }
      }

      this.logger.info('✅ Scheduled suggestion generation complete for all orgs');
      return {
        success: true,
        orgsProcessed: results.length,
        totalSuggestions: results.reduce((sum, r) => sum + (r.suggestionsGenerated || 0), 0),
        highRiskTotal: results.reduce((sum, r) => sum + (r.breakdown?.high || 0), 0),
        mediumRiskTotal: results.reduce((sum, r) => sum + (r.breakdown?.medium || 0), 0),
        lowRiskTotal: results.reduce((sum, r) => sum + (r.breakdown?.low || 0), 0)
      };
    } catch (error) {
      this.logger.error('Failed to run scheduled suggestions:', error);
      throw error;
    }
  }

  /**
   * Compute risk score for a change
   *
   * Score range: 0-10
   * - 0-3: Low risk
   * - 4-6: Medium risk
   * - 7-10: High risk
   *
   * @param {Object} change - Change record from DiffEngine
   * @param {Object} blastRadius - Blast radius analysis
   * @returns {number} Risk score (0-10)
   */
  computeRiskScore(change, blastRadius) {
    let score = 0;

    // Factor 1: Direct impacts (0-4 points)
    const directImpactScore = Math.min(blastRadius.directImpacts / 10, 1) * 4;
    score += directImpactScore * this.weights.directImpacts / this.weights.directImpacts;

    // Factor 2: Transitive impacts (0-2 points)
    const transitiveImpactScore = Math.min(blastRadius.transitiveImpacts / 20, 1) * 2;
    score += transitiveImpactScore * this.weights.transitiveImpacts / this.weights.transitiveImpacts;

    // Factor 3: Change type (0-2 points)
    let changeTypeScore = 0;
    switch (change.changeType) {
      case 'Removed':
        changeTypeScore = 2.0; // Highest risk
        break;
      case 'Modified':
        changeTypeScore = 1.5;
        break;
      case 'Added':
        changeTypeScore = 0.5; // Lowest risk
        break;
    }
    score += changeTypeScore * this.weights.changeType / this.weights.changeType;

    // Factor 4: Metadata type (0-1 point)
    let metadataTypeScore = 0;
    switch (change.metadataType) {
      case 'ApexClass':
      case 'ApexTrigger':
        metadataTypeScore = 1.0; // High risk
        break;
      case 'Flow':
      case 'ValidationRule':
        metadataTypeScore = 0.8;
        break;
      case 'CustomField':
        metadataTypeScore = 0.6;
        break;
      case 'Layout':
      case 'FlexiPage':
        metadataTypeScore = 0.3; // Lower risk
        break;
      default:
        metadataTypeScore = 0.5;
    }
    score += metadataTypeScore * this.weights.metadataType / this.weights.metadataType;

    // Factor 5: Change frequency (0-1 point)
    // If object changes frequently, it's higher risk
    const frequencyScore = 0.5; // TODO: Implement historical frequency analysis
    score += frequencyScore * this.weights.frequency / this.weights.frequency;

    // Normalize to 0-10 scale
    return Math.round(score * 10) / 10;
  }

  /**
   * Get risk level from score
   *
   * @param {number} score - Risk score (0-10)
   * @returns {string} Risk level: 'high', 'medium', 'low'
   */
  getRiskLevel(score) {
    if (score >= 7) return 'high';
    if (score >= 4) return 'medium';
    return 'low';
  }

  /**
   * Generate actionable recommendations
   *
   * @param {Object} change - Change record
   * @param {Object} blastRadius - Blast radius analysis
   * @param {number} riskScore - Computed risk score
   * @returns {Array} Recommendations
   */
  generateRecommendations(change, blastRadius, riskScore) {
    const recommendations = [];

    // Recommendation 1: Review impacted components
    if (blastRadius.directImpacts > 0) {
      recommendations.push({
        priority: riskScore >= 7 ? 'high' : 'medium',
        category: 'review',
        action: `Review ${blastRadius.directImpacts} directly impacted component${blastRadius.directImpacts > 1 ? 's' : ''}`,
        details: blastRadius.affectedComponents
          .filter(c => c.depth === 1 && c.direction === 'inbound')
          .slice(0, 5)
          .map(c => `${c.type}: ${c.name}`)
          .join(', '),
        reasoning: `This ${change.metadataType} change affects ${blastRadius.directImpacts} component(s) that directly depend on it.`
      });
    }

    // Recommendation 2: Test critical paths
    if (riskScore >= 7) {
      recommendations.push({
        priority: 'high',
        category: 'testing',
        action: 'Execute comprehensive regression testing',
        details: 'Focus on critical paths involving Apex triggers and Flows',
        reasoning: `High risk score (${riskScore}/10) due to ${change.changeType} of ${change.metadataType} with significant blast radius.`
      });
    }

    // Recommendation 3: Deployment strategy
    if (change.changeType === 'Removed' && blastRadius.directImpacts > 0) {
      recommendations.push({
        priority: 'high',
        category: 'deployment',
        action: 'Deploy in off-peak hours with rollback plan',
        details: `Removing ${change.objectName} will break ${blastRadius.directImpacts} dependent component(s)`,
        reasoning: 'Removal changes with dependencies require careful deployment planning to avoid production outages.'
      });
    } else if (riskScore >= 7) {
      recommendations.push({
        priority: 'high',
        category: 'deployment',
        action: 'Deploy to sandbox first, validate thoroughly',
        details: 'Use blue-green deployment or canary release strategy',
        reasoning: `High impact change affecting ${blastRadius.totalImpacts} total component(s).`
      });
    } else if (riskScore >= 4) {
      recommendations.push({
        priority: 'medium',
        category: 'deployment',
        action: 'Deploy during maintenance window',
        details: 'Monitor closely for 24 hours post-deployment',
        reasoning: `Medium risk change with ${blastRadius.totalImpacts} impacted component(s).`
      });
    }

    // Recommendation 4: Documentation
    if (blastRadius.totalImpacts > 10) {
      recommendations.push({
        priority: 'medium',
        category: 'documentation',
        action: 'Document change and impact in release notes',
        details: `Wide-reaching change affects ${blastRadius.totalImpacts} components`,
        reasoning: 'Large blast radius changes require thorough documentation for future reference.'
      });
    }

    // Recommendation 5: Cross-org sync (if applicable)
    if (change.changeType === 'Modified' || change.changeType === 'Added') {
      recommendations.push({
        priority: 'low',
        category: 'sync',
        action: 'Consider syncing to other environments',
        details: `Replicate ${change.objectName} changes to UAT/Dev orgs`,
        reasoning: 'Maintain environment parity to prevent drift and deployment issues.'
      });
    }

    return recommendations;
  }

  /**
   * Create suggestion record in database
   *
   * @param {Object} db - ArangoDB database
   * @param {Object} suggestion - Suggestion data
   * @returns {Object} Created suggestion
   */
  async createSuggestion(db, suggestion) {
    const collection = db.collection('Suggestion');

    const suggestionRecord = {
      ...suggestion,
      generatedAt: new Date().toISOString(),
      status: 'pending', // pending, acknowledged, resolved
      acknowledged: false,
      acknowledgedBy: null,
      acknowledgedAt: null
    };

    const result = await collection.save(suggestionRecord);

    return {
      _key: result._key,
      _id: result._id,
      ...suggestionRecord
    };
  }

  /**
   * Mark changes as analyzed
   *
   * @param {Object} db - ArangoDB database
   * @param {Array} changes - Change records
   */
  async markChangesAnalyzed(db, changes) {
    const collection = db.collection('MetadataChange');

    for (const change of changes) {
      try {
        await collection.update(change._key, {
          analyzed: true,
          analyzedAt: new Date().toISOString()
        });
      } catch (error) {
        this.logger.warn(`Failed to mark change ${change._key} as analyzed:`, error.message);
      }
    }
  }

  /**
   * Get suggestions for an organization
   *
   * @param {string} orgId - Organization ID
   * @param {Object} filters - Filter options
   * @returns {Array} Suggestions
   */
  async getSuggestions(orgId, filters = {}) {
    const db = this.orchestrator.db;

    let query = `
      FOR suggestion IN Suggestion
        FILTER suggestion.orgId == @orgId
    `;
    const bindVars = { orgId };

    // Apply filters
    if (filters.riskLevel) {
      query += ' AND suggestion.riskLevel == @riskLevel';
      bindVars.riskLevel = filters.riskLevel;
    }

    if (filters.metadataType) {
      query += ' AND suggestion.metadataType == @metadataType';
      bindVars.metadataType = filters.metadataType;
    }

    if (filters.status) {
      query += ' AND suggestion.status == @status';
      bindVars.status = filters.status;
    }

    if (filters.hoursAgo) {
      const cutoffTime = new Date(Date.now() - filters.hoursAgo * 60 * 60 * 1000).toISOString();
      query += ' AND suggestion.generatedAt >= @cutoffTime';
      bindVars.cutoffTime = cutoffTime;
    }

    query += ' SORT suggestion.riskScore DESC, suggestion.generatedAt DESC';

    if (filters.limit) {
      query += ` LIMIT ${parseInt(filters.limit)}`;
    }

    query += ' RETURN suggestion';

    const cursor = await db.query(query, bindVars);
    return await cursor.all();
  }

  /**
   * Acknowledge a suggestion
   *
   * @param {string} suggestionId - Suggestion _key
   * @param {string} userId - User acknowledging the suggestion
   * @returns {Object} Updated suggestion
   */
  async acknowledgeSuggestion(suggestionId, userId) {
    const db = this.orchestrator.db;
    const collection = db.collection('Suggestion');

    const updated = await collection.update(suggestionId, {
      acknowledged: true,
      acknowledgedBy: userId,
      acknowledgedAt: new Date().toISOString(),
      status: 'acknowledged'
    }, { returnNew: true });

    return updated.new;
  }

  /**
   * Resolve a suggestion
   *
   * @param {string} suggestionId - Suggestion _key
   * @param {string} userId - User resolving the suggestion
   * @param {string} resolution - Resolution notes
   * @returns {Object} Updated suggestion
   */
  async resolveSuggestion(suggestionId, userId, resolution) {
    const db = this.orchestrator.db;
    const collection = db.collection('Suggestion');

    const updated = await collection.update(suggestionId, {
      status: 'resolved',
      resolvedBy: userId,
      resolvedAt: new Date().toISOString(),
      resolution
    }, { returnNew: true });

    return updated.new;
  }

  /**
   * Get suggestion summary statistics
   *
   * @param {string} orgId - Organization ID
   * @param {number} daysBack - Days to look back (default: 7)
   * @returns {Object} Summary statistics
   */
  async getSuggestionSummary(orgId, daysBack = 7) {
    const db = this.orchestrator.db;
    const cutoffDate = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000).toISOString();

    const cursor = await db.query(`
      FOR suggestion IN Suggestion
        FILTER suggestion.orgId == @orgId
        AND suggestion.generatedAt >= @cutoffDate
        COLLECT
          riskLevel = suggestion.riskLevel,
          status = suggestion.status
        WITH COUNT INTO count
        RETURN { riskLevel, status, count }
    `, { orgId, cutoffDate });

    const breakdown = await cursor.all();

    return {
      orgId,
      daysBack,
      breakdown,
      totalSuggestions: breakdown.reduce((sum, b) => sum + b.count, 0)
    };
  }

  /**
   * Get service metrics
   */
  getMetrics() {
    return { ...this.metrics };
  }
}
