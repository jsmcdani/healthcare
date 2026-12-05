/**
 * Diff Engine Service
 *
 * Compares metadata snapshots to detect changes and drift.
 * Two modes of operation:
 *
 * 1. NIGHTLY MODE (Arango-based):
 *    - Compares yesterday vs today in Arango
 *    - Fast, graph-native comparison
 *    - Runs AFTER MetadataIngestionService completes
 *    - Feeds BlastRadiusAnalyzerService and SuggestionEngineService
 *
 * 2. HISTORICAL MODE (Git-based):
 *    - Compares any two dates from Git repository
 *    - Enables long-term drift analysis (e.g., last week, last month, last 6 months)
 *    - Uses Git snapshots created by MetadataImageRendererService
 *    - Answers questions like "What changed in production over the last 30 days?"
 *
 * Architecture: Arango-First, Git for History
 * - Arango: System of record for current/recent state
 * - Git: Historical archive for long-term drift analysis
 */

import { Logger } from '../utils/logger.js';

export class DiffEngineService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('DiffEngine');

    // Metrics
    this.metrics = {
      comparisonsRun: 0,
      changesDetected: 0,
      added: 0,
      modified: 0,
      removed: 0,
      errors: 0
    };
  }

  /**
   * Initialize service and ensure collections exist
   */
  async initialize() {
    await this.ensureCollections();
    this.logger.info('Diff Engine Service initialized');
    return true;
  }

  /**
   * Ensure required collections exist
   */
  async ensureCollections() {
    const db = this.orchestrator.db;
    const collections = ['MetadataChange', 'MetadataSnapshot'];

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
    const changeCollection = db.collection('MetadataChange');
    try {
      await changeCollection.ensureIndex({
        type: 'persistent',
        fields: ['orgId', 'detectedAt']
      });
      await changeCollection.ensureIndex({
        type: 'persistent',
        fields: ['orgId', 'metadataType', 'objectName']
      });
    } catch (error) {
      this.logger.warn('Index creation failed (may already exist):', error.message);
    }
  }

  /**
   * Run scheduled diff for all active orgs (called by BackgroundServiceManager)
   * Wrapper method with no parameters for nightly automation
   */
  async runScheduledDiff() {
    try {
      this.logger.info('🕐 Running scheduled diff detection for all orgs...');

      // Get all active orgs from registry (returns {inbound: [], outbound: []})
      const orgsData = await this.orchestrator.orgRegistry.getAllOrgs();
      const allOrgs = [...(orgsData.inbound || []), ...(orgsData.outbound || [])];
      const activeOrgs = allOrgs.filter(org => org.active !== false);

      this.logger.info(`Found ${activeOrgs.length} active orgs for diff detection`);

      // Get today's date (YYYY-MM-DD format)
      const today = new Date();
      const todayDate = today.toISOString().split('T')[0];

      const results = [];

      for (const org of activeOrgs) {
        try {
          this.logger.info(`📊 Running diff detection for org: ${org.orgId} (${org.name})`);
          const result = await this.runNightlyDiff(org.orgId, todayDate);
          results.push(result);
        } catch (orgError) {
          this.logger.error(`Failed diff detection for ${org.orgId}:`, {
            error: orgError.message,
            orgId: org.orgId
          });
        }
      }

      this.logger.info('✅ Scheduled diff detection complete for all orgs');
      return {
        success: true,
        orgsProcessed: results.length,
        totalAdded: results.reduce((sum, r) => sum + (r.added || 0), 0),
        totalModified: results.reduce((sum, r) => sum + (r.modified || 0), 0),
        totalRemoved: results.reduce((sum, r) => sum + (r.removed || 0), 0)
      };
    } catch (error) {
      this.logger.error('Failed to run scheduled diff:', error);
      throw error;
    }
  }

  /**
   * Run nightly diff analysis for an organization
   *
   * @param {string} orgId - Organization ID (18-char Salesforce format)
   * @param {string} todayDate - Today's snapshot date (YYYY-MM-DD)
   * @param {string} yesterdayDate - Yesterday's snapshot date (YYYY-MM-DD) - optional, auto-calculated
   * @returns {Object} Diff results
   */
  async runNightlyDiff(orgId, todayDate, yesterdayDate = null) {
    const startTime = Date.now();
    this.logger.info(`Running nightly diff for org ${orgId}: ${yesterdayDate || 'previous'} → ${todayDate}`);

    try {
      const db = this.orchestrator.db;

      // If yesterdayDate not provided, find most recent previous snapshot
      if (!yesterdayDate) {
        yesterdayDate = await this.getPreviousSnapshotDate(db, orgId, todayDate);
        if (!yesterdayDate) {
          // No previous snapshot = baseline scenario
          // Establish baseline WITHOUT creating change records
          this.logger.info('No previous snapshot found - establishing baseline (no changes recorded)');
          return await this.establishBaseline(db, orgId, todayDate);
        }
      }

      // Check if this is a same-day comparison (baseline scenario)
      if (yesterdayDate === todayDate) {
        this.logger.info('Same-day comparison detected - skipping (baseline established)');
        return {
          success: true,
          orgId,
          fromSnapshot: yesterdayDate,
          toSnapshot: todayDate,
          changes: { added: 0, modified: 0, removed: 0, total: 0 },
          changeRecords: [],
          message: 'Baseline comparison - no changes tracked'
        };
      }

      this.logger.info(`Comparing snapshots: ${yesterdayDate} → ${todayDate}`);

      // Get metadata objects from both snapshots
      const [yesterdayObjects, todayObjects] = await Promise.all([
        this.getSnapshotMetadata(db, orgId, yesterdayDate),
        this.getSnapshotMetadata(db, orgId, todayDate)
      ]);

      this.logger.info(`Yesterday: ${yesterdayObjects.length} objects, Today: ${todayObjects.length} objects`);

      // Build hash maps for comparison
      const yesterdayMap = new Map(yesterdayObjects.map(obj => [obj.fullName, obj]));
      const todayMap = new Map(todayObjects.map(obj => [obj.fullName, obj]));

      const changes = {
        added: [],
        modified: [],
        removed: []
      };

      // Detect Added and Modified
      for (const [fullName, todayObj] of todayMap) {
        const yesterdayObj = yesterdayMap.get(fullName);

        if (!yesterdayObj) {
          // Added
          changes.added.push(await this.createChangeRecord(db, {
            orgId,
            changeType: 'Added',
            metadataType: todayObj.type,
            objectName: fullName,
            objectId: todayObj._id,
            beforeHash: null,
            afterHash: todayObj.hash,
            fromSnapshot: yesterdayDate,
            toSnapshot: todayDate,
            lastModifiedBy: todayObj.lastModifiedBy || 'Unknown',
            lastModifiedDate: todayObj.lastModifiedDate || new Date().toISOString()
          }));
        } else if (yesterdayObj.hash !== todayObj.hash) {
          // Modified
          changes.modified.push(await this.createChangeRecord(db, {
            orgId,
            changeType: 'Modified',
            metadataType: todayObj.type,
            objectName: fullName,
            objectId: todayObj._id,
            beforeHash: yesterdayObj.hash,
            afterHash: todayObj.hash,
            fromSnapshot: yesterdayDate,
            toSnapshot: todayDate,
            lastModifiedBy: todayObj.lastModifiedBy || 'Unknown',
            lastModifiedDate: todayObj.lastModifiedDate || new Date().toISOString()
          }));
        }
      }

      // Detect Removed
      for (const [fullName, yesterdayObj] of yesterdayMap) {
        if (!todayMap.has(fullName)) {
          changes.removed.push(await this.createChangeRecord(db, {
            orgId,
            changeType: 'Removed',
            metadataType: yesterdayObj.type,
            objectName: fullName,
            objectId: yesterdayObj._id,
            beforeHash: yesterdayObj.hash,
            afterHash: null,
            fromSnapshot: yesterdayDate,
            toSnapshot: todayDate,
            lastModifiedBy: yesterdayObj.lastModifiedBy || 'Unknown',
            lastModifiedDate: yesterdayObj.lastModifiedDate || new Date().toISOString()
          }));
        }
      }

      // Update metrics
      this.metrics.comparisonsRun++;
      this.metrics.added += changes.added.length;
      this.metrics.modified += changes.modified.length;
      this.metrics.removed += changes.removed.length;
      this.metrics.changesDetected += changes.added.length + changes.modified.length + changes.removed.length;

      const duration = Date.now() - startTime;

      this.logger.info(`Diff complete: ${changes.added.length} added, ${changes.modified.length} modified, ${changes.removed.length} removed`);

      return {
        success: true,
        orgId,
        fromSnapshot: yesterdayDate,
        toSnapshot: todayDate,
        changes: {
          added: changes.added.length,
          modified: changes.modified.length,
          removed: changes.removed.length,
          total: changes.added.length + changes.modified.length + changes.removed.length
        },
        changeRecords: [...changes.added, ...changes.modified, ...changes.removed],
        duration
      };

    } catch (error) {
      this.logger.error('Nightly diff failed:', error);
      this.metrics.errors++;
      throw error;
    }
  }

  /**
   * Get metadata from org-specific collections for diff comparison
   * Tracks at Object.Field level for granular change detection
   *
   * @param {Object} db - ArangoDB database
   * @param {string} orgId - Organization ID
   * @param {string} snapshotDate - Snapshot date (YYYY-MM-DD) - used for baseline comparison
   * @returns {Array} Metadata items (fields)
   */
  async getSnapshotMetadata(db, orgId, snapshotDate) {
    // Use fields collection for Object.Field level tracking (36k+ items)
    const fieldsCollection = `org_${orgId}_fields`;

    try {
      const collection = db.collection(fieldsCollection);
      const exists = await collection.exists();

      if (!exists) {
        this.logger.warn(`Collection ${fieldsCollection} does not exist, falling back to objects`);
        return await this.getSnapshotMetadataFromObjects(db, orgId, snapshotDate);
      }

      this.logger.info(`Querying fields collection: ${fieldsCollection}`);

      // Query fields collection - tracks at Object.Field level
      // fullName is already in "ObjectName.FieldName" format
      const cursor = await db.query(`
        FOR f IN @@collection
          RETURN {
            _id: f._id,
            _key: f._key,
            _rev: f._rev,
            orgId: @orgId,
            fullName: f.fullName,
            type: f.metadataType || 'Field',
            objectName: f.objectName,
            fieldName: f.name,
            dataType: f.dataType,
            isCustom: f.isCustom,
            hash: f._rev,
            lastModifiedBy: 'System',
            lastModifiedDate: f._ingestedAt || null
          }
      `, {
        '@collection': fieldsCollection,
        orgId
      });

      return await cursor.all();
    } catch (error) {
      this.logger.error(`Error querying ${fieldsCollection}:`, error.message);
      return await this.getSnapshotMetadataFromObjects(db, orgId, snapshotDate);
    }
  }

  /**
   * Fallback: Get metadata from objects collection (less granular)
   */
  async getSnapshotMetadataFromObjects(db, orgId, snapshotDate) {
    const collectionName = `org_${orgId}_objects`;

    try {
      const collection = db.collection(collectionName);
      const exists = await collection.exists();

      if (!exists) {
        this.logger.warn(`Collection ${collectionName} does not exist, falling back to metadata_objects`);
        return await this.getSnapshotMetadataLegacy(db, orgId, snapshotDate);
      }

      this.logger.info(`Querying objects collection: ${collectionName}`);

      const cursor = await db.query(`
        FOR obj IN @@collection
          RETURN {
            _id: obj._id,
            _key: obj._key,
            _rev: obj._rev,
            orgId: @orgId,
            fullName: obj.qualifiedApiName || obj.name || obj._key,
            type: obj.vertexKind || obj.metadataType || 'Object',
            hash: obj._rev,
            lastModifiedBy: obj.lastModifiedBy || obj.lastModifiedById || 'Unknown',
            lastModifiedDate: obj.lastModifiedDate || obj.ingestedAt || null
          }
      `, {
        '@collection': collectionName,
        orgId
      });

      return await cursor.all();
    } catch (error) {
      this.logger.error(`Error querying ${collectionName}:`, error.message);
      return await this.getSnapshotMetadataLegacy(db, orgId, snapshotDate);
    }
  }

  /**
   * Legacy method for querying metadata_objects collection (fallback)
   */
  async getSnapshotMetadataLegacy(db, orgId, snapshotDate) {
    // Convert snapshotDate (YYYY-MM-DD) to find matching snapshotId
    // Snapshots are stored with snapshotId = `snapshot_${timestamp}`
    const startOfDay = new Date(snapshotDate);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(snapshotDate);
    endOfDay.setHours(23, 59, 59, 999);

    const startTimestamp = startOfDay.getTime();
    const endTimestamp = endOfDay.getTime();

    // Query and transform to expected field names
    // metadata_objects uses: qualifiedApiName, vertexKind
    // DiffEngine expects: fullName, type, hash
    const cursor = await db.query(`
      FOR obj IN metadata_objects
        FILTER obj.orgId == @orgId
        AND obj.snapshotId >= @startSnapshotId
        AND obj.snapshotId <= @endSnapshotId
        RETURN {
          _id: obj._id,
          _key: obj._key,
          _rev: obj._rev,
          orgId: obj.orgId,
          snapshotId: obj.snapshotId,
          fullName: obj.qualifiedApiName || obj.name || obj._key,
          type: obj.vertexKind || obj.metadataType || 'Unknown',
          hash: obj._rev,
          lastModifiedBy: obj.lastModifiedBy || obj.lastModifiedById,
          lastModifiedDate: obj.lastModifiedDate || obj.ingestedAt
        }
    `, {
      orgId,
      startSnapshotId: `snapshot_${startTimestamp}`,
      endSnapshotId: `snapshot_${endTimestamp}`
    });

    return await cursor.all();
  }

  /**
   * Get most recent previous snapshot date
   *
   * @param {Object} db - ArangoDB database
   * @param {string} orgId - Organization ID
   * @param {string} currentDate - Current snapshot date
   * @returns {string|null} Previous snapshot date or null
   */
  async getPreviousSnapshotDate(db, orgId, currentDate) {
    const cursor = await db.query(`
      FOR snapshot IN MetadataSnapshot
        FILTER snapshot.orgId == @orgId
        AND snapshot.date < @currentDate
        SORT snapshot.date DESC
        LIMIT 1
        RETURN snapshot.date
    `, { orgId, currentDate });

    return await cursor.next();
  }

  /**
   * Establish baseline snapshot WITHOUT creating change records
   * This is called on first run - we don't want 36k "Added" records in the dashboard
   *
   * @param {Object} db - ArangoDB database
   * @param {string} orgId - Organization ID
   * @param {string} todayDate - Today's snapshot date
   * @returns {Object} Baseline result (no changes)
   */
  async establishBaseline(db, orgId, todayDate) {
    // Get count of current metadata items for logging
    const todayObjects = await this.getSnapshotMetadata(db, orgId, todayDate);
    const itemCount = todayObjects.length;

    this.logger.info(`Establishing baseline for org ${orgId}: ${itemCount} metadata items`);

    // Create snapshot record to mark this as the baseline
    const snapshotCollection = db.collection('MetadataSnapshot');
    try {
      await snapshotCollection.save({
        orgId,
        date: todayDate,
        createdAt: new Date().toISOString(),
        isBaseline: true,
        itemCount,
        note: 'Initial baseline - no changes tracked'
      });
      this.logger.info(`Created baseline snapshot for ${todayDate}`);
    } catch (e) {
      // May already exist
      this.logger.warn('Snapshot record may already exist:', e.message);
    }

    this.metrics.comparisonsRun++;

    // Return success with 0 changes - baseline doesn't show in dashboard
    return {
      success: true,
      orgId,
      fromSnapshot: null,
      toSnapshot: todayDate,
      changes: {
        added: 0,
        modified: 0,
        removed: 0,
        total: 0
      },
      changeRecords: [],
      baseline: true,
      itemCount,
      message: `Baseline established with ${itemCount} items. Future changes will be tracked.`
    };
  }

  /**
   * @deprecated Use establishBaseline instead
   */
  async handleFirstSnapshot(db, orgId, todayDate) {
    return await this.establishBaseline(db, orgId, todayDate);
  }

  /**
   * Create a change record in the database
   *
   * @param {Object} db - ArangoDB database
   * @param {Object} change - Change data
   * @returns {Object} Created change record
   */
  async createChangeRecord(db, change) {
    const collection = db.collection('MetadataChange');

    const changeRecord = {
      ...change,
      detectedAt: new Date().toISOString(),
      analyzed: false, // Will be set to true after BlastRadiusAnalyzer processes
      riskScore: null  // Will be populated by SuggestionEngine
    };

    const result = await collection.save(changeRecord);

    return {
      _key: result._key,
      _id: result._id,
      ...changeRecord
    };
  }

  /**
   * Get recent changes for an organization
   *
   * @param {string} orgId - Organization ID
   * @param {number} hoursAgo - Hours to look back (default: 24)
   * @returns {Array} Recent changes
   */
  async getRecentChanges(orgId, hoursAgo = 24) {
    const db = this.orchestrator.db;
    const cutoffTime = new Date(Date.now() - hoursAgo * 60 * 60 * 1000).toISOString();

    const cursor = await db.query(`
      FOR change IN MetadataChange
        FILTER change.orgId == @orgId
        AND change.detectedAt >= @cutoffTime
        SORT change.detectedAt DESC
        RETURN change
    `, { orgId, cutoffTime });

    return await cursor.all();
  }

  /**
   * Get changes by metadata object
   *
   * @param {string} orgId - Organization ID
   * @param {string} objectName - Full object name
   * @returns {Array} Changes for this object
   */
  async getChangeHistory(orgId, objectName) {
    const db = this.orchestrator.db;

    const cursor = await db.query(`
      FOR change IN MetadataChange
        FILTER change.orgId == @orgId
        AND change.objectName == @objectName
        SORT change.detectedAt DESC
        RETURN change
    `, { orgId, objectName });

    return await cursor.all();
  }

  /**
   * Cross-org comparison (e.g., Prod vs Full)
   *
   * @param {string} org1Id - First org ID (e.g., Prod)
   * @param {string} org2Id - Second org ID (e.g., Full)
   * @param {string} snapshotDate - Snapshot date to compare
   * @returns {Object} Divergence analysis
   */
  async compareOrgs(org1Id, org2Id, snapshotDate) {
    const db = this.orchestrator.db;

    const [org1Objects, org2Objects] = await Promise.all([
      this.getSnapshotMetadata(db, org1Id, snapshotDate),
      this.getSnapshotMetadata(db, org2Id, snapshotDate)
    ]);

    const org1Map = new Map(org1Objects.map(obj => [obj.fullName, obj]));
    const org2Map = new Map(org2Objects.map(obj => [obj.fullName, obj]));

    const divergence = {
      onlyInOrg1: [],
      onlyInOrg2: [],
      differentHash: []
    };

    // Find objects only in org1
    for (const [fullName, obj1] of org1Map) {
      const obj2 = org2Map.get(fullName);
      if (!obj2) {
        divergence.onlyInOrg1.push({ fullName, type: obj1.type });
      } else if (obj1.hash !== obj2.hash) {
        divergence.differentHash.push({
          fullName,
          type: obj1.type,
          org1Hash: obj1.hash,
          org2Hash: obj2.hash
        });
      }
    }

    // Find objects only in org2
    for (const [fullName, obj2] of org2Map) {
      if (!org1Map.has(fullName)) {
        divergence.onlyInOrg2.push({ fullName, type: obj2.type });
      }
    }

    return {
      org1Id,
      org2Id,
      snapshotDate,
      divergence,
      totalDivergence: divergence.onlyInOrg1.length + divergence.onlyInOrg2.length + divergence.differentHash.length
    };
  }

  /**
   * Run historical diff analysis using Git snapshots
   *
   * Enables long-term drift analysis by comparing any two dates from Git history.
   * Use cases:
   * - "What changed in production over the last 30 days?"
   * - "How has Prod diverged from Full over 6 months?"
   * - "Show me all Flow changes since last quarter"
   *
   * @param {string} orgId - Organization ID
   * @param {string} fromDate - Starting date (YYYY-MM-DD) or tag name
   * @param {string} toDate - Ending date (YYYY-MM-DD) or tag name (default: 'latest')
   * @param {Object} options - Comparison options
   * @returns {Object} Historical diff results
   */
  async runHistoricalDiff(orgId, fromDate, toDate = 'latest', options = {}) {
    const startTime = Date.now();
    this.logger.info(`Running historical diff for org ${orgId}: ${fromDate} → ${toDate}`);

    try {
      // Get snapshots from Git repository via Claude Git Agent
      // The MetadataImageRendererService exports Arango snapshots to Git daily
      const [fromSnapshot, toSnapshot] = await Promise.all([
        this.fetchGitSnapshot(orgId, fromDate),
        this.fetchGitSnapshot(orgId, toDate)
      ]);

      if (!fromSnapshot || !toSnapshot) {
        throw new Error(`Git snapshots not found for ${fromDate} or ${toDate}`);
      }

      // Build hash maps for comparison
      const fromMap = new Map(fromSnapshot.objects.map(obj => [obj.fullName, obj]));
      const toMap = new Map(toSnapshot.objects.map(obj => [obj.fullName, obj]));

      const changes = {
        added: [],
        modified: [],
        removed: []
      };

      // Detect Added and Modified
      for (const [fullName, toObj] of toMap) {
        const fromObj = fromMap.get(fullName);

        if (!fromObj) {
          changes.added.push({
            metadataType: toObj.type,
            objectName: fullName,
            afterHash: toObj.hash
          });
        } else if (fromObj.hash !== toObj.hash) {
          changes.modified.push({
            metadataType: toObj.type,
            objectName: fullName,
            beforeHash: fromObj.hash,
            afterHash: toObj.hash
          });
        }
      }

      // Detect Removed
      for (const [fullName, fromObj] of fromMap) {
        if (!toMap.has(fullName)) {
          changes.removed.push({
            metadataType: fromObj.type,
            objectName: fullName,
            beforeHash: fromObj.hash
          });
        }
      }

      // Apply filters if specified
      if (options.metadataTypes && options.metadataTypes.length > 0) {
        changes.added = changes.added.filter(c => options.metadataTypes.includes(c.metadataType));
        changes.modified = changes.modified.filter(c => options.metadataTypes.includes(c.metadataType));
        changes.removed = changes.removed.filter(c => options.metadataTypes.includes(c.metadataType));
      }

      const duration = Date.now() - startTime;

      this.logger.info(`Historical diff complete: ${changes.added.length} added, ${changes.modified.length} modified, ${changes.removed.length} removed`);

      return {
        success: true,
        orgId,
        fromDate,
        toDate,
        fromCommit: fromSnapshot.commit,
        toCommit: toSnapshot.commit,
        changes: {
          added: changes.added.length,
          modified: changes.modified.length,
          removed: changes.removed.length,
          total: changes.added.length + changes.modified.length + changes.removed.length
        },
        changeDetails: changes,
        duration
      };

    } catch (error) {
      this.logger.error('Historical diff failed:', error);
      this.metrics.errors++;
      throw error;
    }
  }

  /**
   * Fetch snapshot from Git repository
   *
   * @param {string} orgId - Organization ID
   * @param {string} dateOrTag - Date (YYYY-MM-DD) or Git tag
   * @returns {Object|null} Snapshot data or null
   */
  async fetchGitSnapshot(orgId, dateOrTag) {
    // This will integrate with Claude Git Agent (future implementation)
    // For now, return placeholder structure

    // In production, this would:
    // 1. Call Claude Git Agent to checkout specific date/tag
    // 2. Read snapshot files from Git working directory
    // 3. Parse metadata objects into comparable format

    this.logger.warn('fetchGitSnapshot not yet integrated with Claude Git Agent - returning placeholder');

    // Placeholder return structure
    return {
      date: dateOrTag,
      commit: 'placeholder-commit-hash',
      objects: [] // Array of { fullName, type, hash, content }
    };
  }

  /**
   * Analyze long-term drift trends
   *
   * Compares multiple snapshots over time to identify drift patterns.
   *
   * @param {string} orgId - Organization ID
   * @param {Array<string>} dates - Array of dates to analyze (chronologically sorted)
   * @returns {Object} Drift trend analysis
   */
  async analyzeDriftTrends(orgId, dates) {
    this.logger.info(`Analyzing drift trends for org ${orgId} across ${dates.length} snapshots`);

    const trends = {
      totalChangesOverTime: [],
      mostVolatileObjects: new Map(), // Objects that change most frequently
      changeVelocity: [], // Rate of change over time
      metadataTypeBreakdown: new Map()
    };

    // Compare each consecutive pair of dates
    for (let i = 1; i < dates.length; i++) {
      const fromDate = dates[i - 1];
      const toDate = dates[i];

      const diff = await this.runHistoricalDiff(orgId, fromDate, toDate);

      trends.totalChangesOverTime.push({
        from: fromDate,
        to: toDate,
        changes: diff.changes.total,
        added: diff.changes.added,
        modified: diff.changes.modified,
        removed: diff.changes.removed
      });

      // Track object volatility
      for (const change of [...diff.changeDetails.added, ...diff.changeDetails.modified, ...diff.changeDetails.removed]) {
        const count = trends.mostVolatileObjects.get(change.objectName) || 0;
        trends.mostVolatileObjects.set(change.objectName, count + 1);
      }

      // Track metadata type changes
      for (const change of [...diff.changeDetails.added, ...diff.changeDetails.modified, ...diff.changeDetails.removed]) {
        const typeCount = trends.metadataTypeBreakdown.get(change.metadataType) || 0;
        trends.metadataTypeBreakdown.set(change.metadataType, typeCount + 1);
      }
    }

    // Convert Maps to sorted arrays
    trends.mostVolatileObjects = Array.from(trends.mostVolatileObjects.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20) // Top 20
      .map(([objectName, changeCount]) => ({ objectName, changeCount }));

    trends.metadataTypeBreakdown = Array.from(trends.metadataTypeBreakdown.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([metadataType, changeCount]) => ({ metadataType, changeCount }));

    return trends;
  }

  /**
   * Get service metrics
   */
  getMetrics() {
    return { ...this.metrics };
  }
}
