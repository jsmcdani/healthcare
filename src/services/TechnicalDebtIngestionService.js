// src/services/TechnicalDebtIngestionService.js
/**
 * TechnicalDebtIngestionService
 *
 * Manages persistent storage of technical debt items in ArangoDB.
 * Provides CRUD operations, status tracking, and historical analysis.
 *
 * Collections:
 * - technical_debt_items: Individual debt items with metadata
 * - technical_debt_history: Historical snapshots for trend analysis
 * - technical_debt_remediation: Remediation tracking and progress
 */

import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class TechnicalDebtIngestionService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('TechnicalDebtIngestionService');
    this.db = null;
    this.collections = {};
    this.initialized = false;
  }

  async initialize() {
    this.logger.info('Initializing TechnicalDebtIngestionService...');

    if (!this.orchestrator.arango?.db && !this.orchestrator.batchDb) {
      throw new AppError('ArangoDB not available - cannot initialize TechnicalDebtIngestionService');
    }

    // Use batch pool for ingestion to avoid starving user-facing operations
    this.db = this.orchestrator.batchDb || this.orchestrator.arango.db;
    if (this.orchestrator.batchDb) {
      this.logger.info('Using batch connection pool for technical debt ingestion');
    }

    // Create collections
    await this.ensureCollections();

    this.initialized = true;
    this.logger.info('✅ TechnicalDebtIngestionService initialized');
  }

  /**
   * Ensure all required collections exist
   */
  async ensureCollections() {
    const collectionConfigs = [
      {
        name: 'technical_debt_items',
        type: 'document',
        indexes: [
          { type: 'persistent', fields: ['orgId'] },
          { type: 'persistent', fields: ['category'] },
          { type: 'persistent', fields: ['severity'] },
          { type: 'persistent', fields: ['status'] },
          { type: 'persistent', fields: ['componentId'] },
          { type: 'persistent', fields: ['createdAt'] }
        ]
      },
      {
        name: 'technical_debt_history',
        type: 'document',
        indexes: [
          { type: 'persistent', fields: ['orgId'] },
          { type: 'persistent', fields: ['snapshotDate'] },
          { type: 'persistent', fields: ['itemId'] }
        ]
      },
      {
        name: 'technical_debt_remediation',
        type: 'document',
        indexes: [
          { type: 'persistent', fields: ['orgId'] },
          { type: 'persistent', fields: ['itemId'] },
          { type: 'persistent', fields: ['status'] },
          { type: 'persistent', fields: ['assignedTo'] }
        ]
      }
    ];

    for (const config of collectionConfigs) {
      await this.ensureCollection(config);
    }
  }

  async ensureCollection({ name, type, indexes }) {
    try {
      const collection = this.db.collection(name);
      const exists = await collection.exists();

      if (!exists) {
        if (type === 'edge') {
          await this.db.createEdgeCollection(name);
        } else {
          await this.db.createCollection(name);
        }
        this.logger.info(`Created collection: ${name}`);
      }

      // Create indexes
      if (indexes) {
        for (const index of indexes) {
          try {
            await collection.ensureIndex(index);
          } catch (error) {
            if (!error.message.includes('duplicate')) {
              this.logger.warn(`Failed to create index on ${name}:`, error.message);
            }
          }
        }
      }

      this.collections[name] = collection;

    } catch (error) {
      this.logger.error(`Failed to ensure collection ${name}:`, error);
      throw error;
    }
  }

  /**
   * Store precomputed technical debt analysis (code quality format)
   * Called by nightly pipeline after TechnicalDebtAnalysisService runs
   */
  async storeAnalysisResults(orgId, analysisResults) {
    this._ensureInitialized();

    const timestamp = new Date().toISOString();

    // Clear old data for this org
    await this.db.query(`
      FOR item IN technical_debt_items
        FILTER item.orgId == @orgId
        REMOVE item IN technical_debt_items
    `, { orgId });

    this.logger.info(`Cleared old technical debt data for org ${orgId}`);

    // Store new analysis
    const items = [];
    const debtCategories = analysisResults.debtCategories || {};

    for (const [categoryKey, categoryData] of Object.entries(debtCategories)) {
      if (!categoryData.issues || categoryData.issues.length === 0) continue;

      for (const issue of categoryData.issues) {
        items.push({
          orgId,
          category: categoryKey,
          component: issue.component,
          componentType: issue.componentType,
          debtType: issue.debtType,
          severity: issue.severity,
          priority: issue.priority,
          description: issue.description,
          impact: issue.impact,
          recommendation: issue.recommendation,
          effort: issue.effort,
          value: issue.value,
          metrics: issue.metrics || {},
          status: 'open',
          createdAt: timestamp,
          updatedAt: timestamp,
          analyzedAt: analysisResults.analyzedAt
        });
      }
    }

    if (items.length > 0) {
      await this.collections.technical_debt_items.saveAll(items);
      this.logger.info(`✅ Stored ${items.length} technical debt items for org ${orgId}`);
    }

    // Create historical snapshot
    await this.collections.technical_debt_history.save({
      orgId,
      snapshotDate: timestamp,
      overallScore: analysisResults.overallScore || 0,
      totalItems: items.length,
      categorySummary: Object.entries(debtCategories).reduce((acc, [key, val]) => {
        acc[key] = {
          score: val.score || 0,
          count: val.issues?.length || 0
        };
        return acc;
      }, {})
    });

    return { stored: items.length };
  }

  /**
   * Ingest technical debt items from analysis results
   */
  async ingestDebtItems(orgId, analysisResults) {
    this._ensureInitialized();

    const items = [];
    const timestamp = new Date().toISOString();

    console.log('🔍 ingestDebtItems called with', {
      orgId,
      hasDebtCategories: !!analysisResults.debtCategories,
      categories: Object.keys(analysisResults.debtCategories || {})
    });

    // Process each category
    for (const [category, categoryData] of Object.entries(analysisResults.debtCategories || {})) {
      console.log(`  Category: ${category}, issues: ${categoryData.issues?.length || 0}`);
      if (!categoryData.issues || categoryData.issues.length === 0) continue;

      for (const item of categoryData.issues) {
        const debtItem = {
          orgId,
          category,
          component: item.component || item.componentName || item.name,
          componentType: item.componentType || item.type,
          debtType: item.debtType,
          severity: item.severity || 'medium',
          priority: item.priority || 'medium',
          description: item.description || '',
          impact: item.impact || '',
          recommendation: item.recommendation || '',
          effort: item.effort,
          value: item.value,
          metrics: item.metrics || {},
          // Inactive user specific fields
          userId: item.userId,
          userName: item.userName,
          userEmail: item.userEmail,
          status: 'open',
          createdAt: timestamp,
          updatedAt: timestamp,
          analyzedAt: analysisResults.analyzedAt
        };

        items.push(debtItem);
      }
    console.log(`✅ Built ${items.length} debt items for ingestion`);
    }

    if (items.length === 0) {
      this.logger.info(`No technical debt items to ingest for org ${orgId}`);
      return { ingested: 0, updated: 0 };
    }

    // Upsert items (update if exists, insert if new)
    let ingested = 0;
    let updated = 0;

    for (const item of items) {
      try {
        const existing = await this.findExistingItem(orgId, item.component, item.category);

        if (existing) {
          // Update existing item
          await this.collections.technical_debt_items.update(existing._key, {
            ...item,
            updatedAt: timestamp,
            _key: existing._key
          });
          updated++;
        } else {
          // Insert new item
          await this.collections.technical_debt_items.save(item);
          ingested++;
        }

      } catch (error) {
        this.logger.error(`Failed to ingest debt item:`, error);
      }
    }

    // Create historical snapshot
    await this.createHistoricalSnapshot(orgId, analysisResults);

    this.logger.info(`✅ Ingested ${ingested} new items, updated ${updated} existing items for org ${orgId}`);

    return { ingested, updated, total: items.length };
  }

  /**
   * Find existing debt item
   */
  async findExistingItem(orgId, component, category) {
    const query = `
      FOR item IN technical_debt_items
      FILTER item.orgId == @orgId
      FILTER item.component == @component
      FILTER item.category == @category
      LIMIT 1
      RETURN item
    `;

    const cursor = await this.db.query(query, { orgId, component, category });
    const results = await cursor.all();
    return results[0] || null;
  }

  /**
   * Create historical snapshot for trend analysis
   */
  async createHistoricalSnapshot(orgId, analysisResults) {
    const snapshot = {
      orgId,
      snapshotDate: new Date().toISOString(),
      overallScore: analysisResults.overallScore,
      totalItems: analysisResults.totalItems,
      categorySummary: {},
      metadata: {
        analysisVersion: analysisResults.version || '1.0',
        duration: analysisResults.duration
      }
    };

    // Summarize by category
    for (const [category, data] of Object.entries(analysisResults.debtCategories || {})) {
      snapshot.categorySummary[category] = {
        count: data.count || data.items?.length || 0,
        severity: data.severity,
        riskScore: data.riskScore
      };
    }

    await this.collections.technical_debt_history.save(snapshot);
    this.logger.debug(`Created historical snapshot for org ${orgId}`);
  }

  /**
   * Get cached technical debt summary (FAST - reads precomputed data)
   */
  async getCachedSummary(orgId) {
    this._ensureInitialized();

    // Get latest snapshot first - it has the scores
    const snapshotQuery = `
      FOR snapshot IN technical_debt_history
        FILTER snapshot.orgId == @orgId
        SORT snapshot.snapshotDate DESC
        LIMIT 1
        RETURN snapshot
    `;

    const snapshotCursor = await this.db.query(snapshotQuery, { orgId });
    const snapshots = await snapshotCursor.all();
    const latestSnapshot = snapshots[0];

    if (!latestSnapshot) {
      return null; // No cached data
    }

    // Get issues grouped by category
    const query = `
      FOR item IN technical_debt_items
        FILTER item.orgId == @orgId
        COLLECT category = item.category INTO items
        RETURN {
          category,
          issues: items[*].item
        }
    `;

    const cursor = await this.db.query(query, { orgId });
    const categoryData = await cursor.all();

    // Build response using scores from snapshot
    const debtCategories = {};
    const categorySummary = latestSnapshot.categorySummary || {};

    for (const cat of categoryData) {
      debtCategories[cat.category] = {
        score: categorySummary[cat.category]?.score || 0,
        issues: cat.issues
      };
    }

    // Add categories that have scores but no issues
    for (const [catKey, catData] of Object.entries(categorySummary)) {
      if (!debtCategories[catKey]) {
        debtCategories[catKey] = {
          score: catData.score || 0,
          issues: []
        };
      }
    }

    return {
      orgId,
      analyzedAt: latestSnapshot.snapshotDate || new Date().toISOString(),
      overallScore: latestSnapshot.overallScore || 0,
      debtCategories
    };
  }

  /**
   * Get all debt items for an organization
   */
  async getDebtItems(orgId, filters = {}) {
    this._ensureInitialized();

    const { category, severity, status, limit = 100, offset = 0 } = filters;

    const conditions = ['item.orgId == @orgId'];
    const bindVars = { orgId, limit, offset };

    if (category) {
      conditions.push('item.category == @category');
      bindVars.category = category;
    }

    if (severity) {
      conditions.push('item.severity == @severity');
      bindVars.severity = severity;
    }

    if (status) {
      conditions.push('item.status == @status');
      bindVars.status = status;
    }

    const query = `
      FOR item IN technical_debt_items
      FILTER ${conditions.join(' AND ')}
      SORT item.riskScore DESC, item.createdAt DESC
      LIMIT @offset, @limit
      RETURN item
    `;

    const cursor = await this.db.query(query, bindVars);
    return await cursor.all();
  }

  /**
   * Get debt item by ID
   */
  async getDebtItem(itemId) {
    this._ensureInitialized();

    try {
      return await this.collections.technical_debt_items.document(itemId);
    } catch (error) {
      if (error.isArangoError && error.errorNum === 1202) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Update debt item status
   */
  async updateDebtItemStatus(itemId, status, metadata = {}) {
    this._ensureInitialized();

    const updates = {
      status,
      updatedAt: new Date().toISOString(),
      ...metadata
    };

    await this.collections.technical_debt_items.update(itemId, updates);
    this.logger.info(`Updated debt item ${itemId} status to ${status}`);

    return await this.getDebtItem(itemId);
  }

  /**
   * Create remediation plan
   */
  async createRemediationPlan(itemId, plan) {
    this._ensureInitialized();

    const item = await this.getDebtItem(itemId);
    if (!item) {
      throw new AppError(`Technical debt item ${itemId} not found`, 404);
    }

    const remediation = {
      orgId: item.orgId,
      itemId: item._key,
      category: item.category,
      status: 'planned',
      priority: plan.priority || 'medium',
      assignedTo: plan.assignedTo,
      estimatedEffort: plan.estimatedEffort,
      targetDate: plan.targetDate,
      steps: plan.steps || [],
      notes: plan.notes || '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const result = await this.collections.technical_debt_remediation.save(remediation);
    this.logger.info(`Created remediation plan for item ${itemId}`);

    return { ...remediation, _key: result._key };
  }

  /**
   * Get historical trends
   */
  async getHistoricalTrends(orgId, options = {}) {
    this._ensureInitialized();

    const { days = 30, category } = options;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const query = `
      FOR snapshot IN technical_debt_history
      FILTER snapshot.orgId == @orgId
      FILTER snapshot.snapshotDate >= @startDate
      ${category ? 'FILTER snapshot.categorySummary[@category] != null' : ''}
      SORT snapshot.snapshotDate ASC
      RETURN snapshot
    `;

    const cursor = await this.db.query(query, {
      orgId,
      startDate: startDate.toISOString(),
      category
    });

    return await cursor.all();
  }

  /**
   * Get remediation status summary
   */
  async getRemediationSummary(orgId) {
    this._ensureInitialized();

    const query = `
      FOR remediation IN technical_debt_remediation
      FILTER remediation.orgId == @orgId
      COLLECT status = remediation.status WITH COUNT INTO count
      RETURN { status, count }
    `;

    const cursor = await this.db.query(query, { orgId });
    const results = await cursor.all();

    const summary = {
      total: 0,
      byStatus: {}
    };

    for (const { status, count } of results) {
      summary.byStatus[status] = count;
      summary.total += count;
    }

    return summary;
  }

  /**
   * Delete debt item
   */
  async deleteDebtItem(itemId) {
    this._ensureInitialized();

    await this.collections.technical_debt_items.remove(itemId);
    this.logger.info(`Deleted debt item ${itemId}`);
  }

  // Private helper methods

  _ensureInitialized() {
    if (!this.initialized) {
      throw new AppError('TechnicalDebtIngestionService not initialized');
    }
  }

  _generateTitle(category, item) {
    const templates = {
      circular: `Circular dependency in ${item.componentName}`,
      coupling: `High coupling detected: ${item.componentName}`,
      consolidation: `Consolidation opportunity: ${item.componentName}`,
      unused: `Unused component: ${item.componentName}`,
      formulas: `Complex formula chain: ${item.componentName}`
    };

    return templates[category] || `Technical debt in ${item.componentName}`;
  }
}

export default TechnicalDebtIngestionService;
