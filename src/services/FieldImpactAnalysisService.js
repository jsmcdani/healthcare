/**
 * Field Impact Analysis Service
 *
 * Provides rich impact analysis for Salesforce fields including:
 * - Internal impact (references from Apex, Flows, etc.)
 * - Package context (managed package dependencies)
 * - Change history
 *
 * ZERO DATABASE POLLUTION: Only queries existing collections
 * Results cached in Redis (1 hour TTL)
 */

import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class FieldImpactAnalysisService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.db = orchestrator.db;
    this.cache = orchestrator.cache;
    this.logger = new Logger('FieldImpactAnalysis');
  }

  /**
   * Initialize service
   */
  async initialize() {
    this.logger.info('Field Impact Analysis Service initialized');
    return true;
  }

  /**
   * GET /api/impact/field/:fullName
   *
   * Computes impact report from existing graph data
   * Caches in Redis (no ArangoDB pollution)
   */
  async analyzeFieldImpact(orgId, fullName, options = {}) {
    const cacheKey = `impact:field:${orgId}:${fullName}`;

    // Check cache first (1 hour TTL)
    if (!options.forceRefresh) {
      try {
        const cached = await this.cache.get(cacheKey);
        if (cached) {
          const report = JSON.parse(cached);
          this.logger.debug(`Field impact loaded from cache: ${fullName}`);
          return { ...report, _cached: true };
        }
      } catch (error) {
        this.logger.warn('Cache read failed, computing fresh:', error.message);
      }
    }

    // Compute from existing graph (zero pollution)
    const report = await this.computeFieldImpact(orgId, fullName);

    // Cache result (Redis only - no DB writes)
    try {
      await this.cache.setJSON(cacheKey, report, 3600);
      this.logger.debug(`Field impact cached: ${fullName}`);
    } catch (error) {
      this.logger.warn('Cache write failed:', error.message);
    }

    return report;
  }

  /**
   * Compute impact by querying existing collections
   * NO new collections created
   */
  async computeFieldImpact(orgId, fullName) {
    const [objectName, fieldName] = fullName.split('.');

    if (!objectName || !fieldName) {
      throw new AppError(`Invalid field name format. Expected: Object.Field, got: ${fullName}`, 400);
    }

    // Query 1: Get field metadata (existing collection)
    const field = await this.getFieldMetadata(orgId, fullName);

    if (!field) {
      throw new AppError(`Field ${fullName} not found in org ${orgId}`, 404);
    }

    // Query 2: Internal impact (existing edges)
    const internalImpact = await this.analyzeInternalImpact(orgId, field);

    // Query 3: Package context (computed from metadata)
    const packageContext = await this.analyzePackageContext(orgId, field);

    // Query 4: Change history (existing MetadataChange collection)
    const changeHistory = await this.getChangeHistory(orgId, fullName);

    // Query 5: Risk assessment
    const riskAssessment = this.calculateRiskAssessment(internalImpact, packageContext, changeHistory);

    // Build JSON contract
    return {
      kind: "FieldImpactReport",
      version: "1.0.0",

      subject: {
        type: "Field",
        fullName: field.qualifiedApiName,
        objectName: field.parentObject,
        fieldName: field.name,
        dataType: field.type,
        managed: this.isManagedPackageField(field),
        namespace: this.extractNamespace(field),
        custom: field.custom || false,
        formula: field.calculatedFormula || null
      },

      context: {
        org: {
          orgId: orgId,
          label: await this.getOrgLabel(orgId),
          environment: field.environment || 'Production'
        },
        scanId: `scan-${new Date().toISOString()}`,
        generatedAt: new Date().toISOString()
      },

      analysis: {
        internalImpact,
        packageContext,
        changeHistory,
        riskAssessment
      },

      // Extension point for future agents
      extensions: {},

      // Metadata
      _computed: true,
      _cached: false
    };
  }

  /**
   * Get field metadata from existing metadata_fields collection
   */
  async getFieldMetadata(orgId, fullName) {
    try {
      const query = `
        FOR f IN metadata_fields
          FILTER f.orgId == @orgId
          FILTER f.qualifiedApiName == @fullName
          LIMIT 1
          RETURN f
      `;

      const cursor = await this.db.query(query, { orgId, fullName });
      return await cursor.next();
    } catch (error) {
      this.logger.error('Failed to get field metadata:', error);
      throw error;
    }
  }

  /**
   * Internal impact - uses EXISTING field_references edges and metadata collections
   */
  async analyzeInternalImpact(orgId, field) {
    try {
      const fieldName = field.name;
      const fullName = field.qualifiedApiName;

      // Query for references across different metadata types
      const query = `
        LET fieldKey = FIRST(
          FOR f IN metadata_fields
            FILTER f.orgId == @orgId
            AND f.qualifiedApiName == @fullName
            RETURN f._id
        )

        // Count inbound references from field_references edges
        LET edgeRefs = (
          FOR v, e IN 1..1 INBOUND fieldKey field_references
            RETURN {
              type: SPLIT(v._id, '/')[0],
              name: v.name || v.fullName || v._key
            }
        )

        // Find Apex classes that reference this field
        LET apexClasses = (
          FOR apex IN metadata_apex
            FILTER apex.orgId == @orgId
            FILTER apex.body != null
            FILTER CONTAINS(apex.body, @fieldName) OR CONTAINS(apex.body, @fullName)
            RETURN {
              name: apex.name,
              type: 'ApexClass',
              references: 1
            }
        )

        // Find Flows that reference this field
        LET flows = (
          FOR flow IN metadata_flows
            FILTER flow.orgId == @orgId
            FILTER flow.definition != null
            FILTER CONTAINS(TO_STRING(flow.definition), @fieldName) OR CONTAINS(TO_STRING(flow.definition), @fullName)
            RETURN {
              name: flow.fullName,
              type: 'Flow',
              references: 1
            }
        )

        // Find Validation Rules that reference this field
        LET validationRules = (
          FOR vr IN metadata_validation_rules
            FILTER vr.orgId == @orgId
            FILTER vr.errorConditionFormula != null
            FILTER CONTAINS(vr.errorConditionFormula, @fieldName) OR CONTAINS(vr.errorConditionFormula, @fullName)
            RETURN {
              name: vr.fullName,
              type: 'ValidationRule',
              references: 1
            }
        )

        // Find Workflow Rules that reference this field
        LET workflowRules = (
          FOR wf IN metadata_workflows
            FILTER wf.orgId == @orgId
            FILTER wf.fullName != null
            FILTER CONTAINS(TO_STRING(wf), @fieldName) OR CONTAINS(TO_STRING(wf), @fullName)
            RETURN {
              name: wf.fullName,
              type: 'WorkflowRule',
              references: 1
            }
        )

        LET allRefs = APPEND(apexClasses, flows, validationRules, workflowRules)
        LET totalRefs = LENGTH(allRefs)

        RETURN {
          status: totalRefs == 0 ? 'INTERNALLY_UNUSED' : 'USED',
          riskLevel: totalRefs == 0 ? 'LOW' : (totalRefs > 10 ? 'HIGH' : 'MEDIUM'),
          references: {
            apexClasses: apexClasses,
            apexTriggers: [],
            flows: flows,
            validationRules: validationRules,
            workflowRules: workflowRules,
            layouts: [],
            reports: []
          },
          summary: {
            apexClasses: LENGTH(apexClasses),
            flows: LENGTH(flows),
            validationRules: LENGTH(validationRules),
            workflowRules: LENGTH(workflowRules),
            total: totalRefs
          }
        }
      `;

      const cursor = await this.db.query(query, {
        orgId,
        fullName: field.qualifiedApiName,
        fieldName: field.name
      });

      const result = await cursor.next();
      return result || {
        status: 'UNKNOWN',
        riskLevel: 'LOW',
        references: {},
        summary: { total: 0 }
      };
    } catch (error) {
      this.logger.error('Failed to analyze internal impact:', error);
      return {
        status: 'ERROR',
        riskLevel: 'UNKNOWN',
        references: {},
        summary: { total: 0 },
        error: error.message
      };
    }
  }

  /**
   * Package context - queries SEPARATE package graph
   */
  async analyzePackageContext(orgId, field) {
    try {
      const qualifiedName = field.qualifiedApiName;

      // Detect managed package fields: ALN__Field__c pattern
      const isManagedPackage = this.isManagedPackageField(field);

      if (!isManagedPackage) {
        return {
          hasPackageDependencies: false,
          packages: [],
          packageRiskLevel: 'NONE'
        };
      }

      // Extract namespace from pattern
      const namespace = this.extractNamespace(field);

      if (!namespace) {
        return {
          hasPackageDependencies: false,
          packages: [],
          packageRiskLevel: 'NONE'
        };
      }

      // Query SEPARATE package graph (package_fields collection)
      const query = `
        FOR f IN package_fields
          FILTER f.orgId == @orgId
          FILTER f.namespace == @namespace
          COLLECT
            pkg = f.namespace,
            obj = f.objectName
          WITH COUNT INTO fieldCount
          RETURN {
            namespace: pkg,
            objectName: obj,
            fieldCount: fieldCount,
            touchesObject: obj == @objectName
          }
      `;

      const cursor = await this.db.query(query, {
        orgId,
        namespace,
        objectName: field.parentObject
      });

      const packageFields = await cursor.all();

      // Aggregate by namespace
      const packageMap = new Map();
      for (const pf of packageFields) {
        if (!packageMap.has(pf.namespace)) {
          packageMap.set(pf.namespace, {
            namespace: pf.namespace,
            fieldCount: 0,
            objectsAffected: 0,
            touchesObject: false
          });
        }
        const pkg = packageMap.get(pf.namespace);
        pkg.fieldCount += pf.fieldCount;
        pkg.objectsAffected += 1;
        if (pf.objectName === field.parentObject) {
          pkg.touchesObject = true;
        }
      }

      const packages = Array.from(packageMap.values());

      // Query package field reference edges to show custom code usage
      const usageQuery = `
        FOR field IN package_fields
          FILTER field.orgId == @orgId
          FILTER field.qualifiedApiName == @fullName

          // Find outbound edges showing where this package field is used
          FOR v, e IN 1..1 OUTBOUND field package_field_references
            COLLECT referenceType = e.referenceType
            AGGREGATE count = COUNT(1)
            RETURN {
              type: referenceType,
              count: count
            }
      `;

      const usageCursor = await this.db.query(usageQuery, {
        orgId,
        fullName: qualifiedName
      });

      const customCodeUsage = await usageCursor.all();

      // Get package metadata to check if code is hidden
      const packageInfoQuery = `
        FOR pkg IN installed_packages
          FILTER pkg.orgId == @orgId
          FILTER pkg.namespace == @namespace
          LIMIT 1
          RETURN pkg
      `;

      const pkgCursor = await this.db.query(packageInfoQuery, { orgId, namespace });
      const packageInfo = await pkgCursor.next();

      // Build warning message for hidden packages
      let warning = null;
      if (packageInfo?.codeVisibility === 'Hidden') {
        const usageCount = customCodeUsage.reduce((sum, u) => sum + u.count, 0);
        warning = `⚠️ HIDDEN MANAGED PACKAGE: This field is from a managed package with PROTECTED CODE. ` +
                  `We can see ${usageCount} reference(s) in YOUR custom code, but we CANNOT see what's ` +
                  `happening INSIDE the package. Internal package dependencies are UNKNOWN. ` +
                  `Contact package vendor (${packageInfo.packageName}) before making any changes.`;
      }

      return {
        hasPackageDependencies: packages.length > 0,
        packages: packages,
        packageRiskLevel: this.calculatePackageRisk(packages),
        customCodeUsage: customCodeUsage,  // Shows where package field is used in custom code
        packageInfo: packageInfo,  // Full package metadata including visibility
        warning: warning  // Critical warning for hidden packages
      };
    } catch (error) {
      this.logger.error('Failed to analyze package context:', error);
      return {
        hasPackageDependencies: false,
        packages: [],
        packageRiskLevel: 'UNKNOWN',
        error: error.message
      };
    }
  }

  /**
   * Get change history from existing MetadataChange collection
   */
  async getChangeHistory(orgId, fullName) {
    try {
      const query = `
        FOR change IN MetadataChange
          FILTER change.orgId == @orgId
          FILTER change.metadataType == 'CustomField'
          FILTER change.objectName == @fullName
          SORT change.detectedAt DESC
          LIMIT 10
          RETURN {
            changeType: change.changeType,
            detectedAt: change.detectedAt,
            riskScore: change.riskScore,
            riskLevel: change.riskLevel,
            fromSnapshot: change.fromSnapshot,
            toSnapshot: change.toSnapshot
          }
      `;

      const cursor = await this.db.query(query, { orgId, fullName });
      const changes = await cursor.all();

      return {
        hasHistory: changes.length > 0,
        recentChanges: changes,
        totalChanges: changes.length,
        lastChange: changes[0] || null
      };
    } catch (error) {
      this.logger.error('Failed to get change history:', error);
      return {
        hasHistory: false,
        recentChanges: [],
        totalChanges: 0,
        lastChange: null,
        error: error.message
      };
    }
  }

  /**
   * Calculate overall risk assessment
   */
  calculateRiskAssessment(internalImpact, packageContext, changeHistory) {
    let riskScore = 0;
    const factors = [];

    // Internal usage risk
    if (internalImpact.status === 'INTERNALLY_UNUSED') {
      riskScore += 1;
      factors.push('Field appears unused internally');
    } else if (internalImpact.summary.total > 10) {
      riskScore += 5;
      factors.push(`High internal usage (${internalImpact.summary.total} references)`);
    } else if (internalImpact.summary.total > 0) {
      riskScore += 3;
      factors.push(`Moderate internal usage (${internalImpact.summary.total} references)`);
    }

    // Package risk
    if (packageContext.hasPackageDependencies) {
      if (packageContext.packageRiskLevel === 'HIGH') {
        riskScore += 7;
        factors.push('High managed package dependency risk');
      } else if (packageContext.packageRiskLevel === 'MEDIUM') {
        riskScore += 4;
        factors.push('Medium managed package dependency risk');
      } else {
        riskScore += 2;
        factors.push('Low managed package dependency risk');
      }
    }

    // Change history risk
    if (changeHistory.hasHistory) {
      const recentChanges = changeHistory.recentChanges.filter(c => {
        const changeDate = new Date(c.detectedAt);
        const daysSince = (Date.now() - changeDate.getTime()) / (1000 * 60 * 60 * 24);
        return daysSince <= 30;
      });

      if (recentChanges.length > 0) {
        riskScore += 2;
        factors.push(`${recentChanges.length} changes in last 30 days`);
      }
    }

    // Determine overall risk level
    let overallRisk = 'LOW';
    if (riskScore >= 10) {
      overallRisk = 'CRITICAL';
    } else if (riskScore >= 7) {
      overallRisk = 'HIGH';
    } else if (riskScore >= 4) {
      overallRisk = 'MEDIUM';
    }

    return {
      overallRisk,
      riskScore,
      factors,
      recommendation: this.getRecommendation(overallRisk, internalImpact, packageContext)
    };
  }

  /**
   * Get recommendation based on risk assessment
   */
  getRecommendation(riskLevel, internalImpact, packageContext) {
    if (packageContext.hasPackageDependencies) {
      return 'CAUTION: This is a managed package field. Removing it may break package functionality. Contact package vendor before making changes.';
    }

    if (internalImpact.status === 'INTERNALLY_UNUSED' && riskLevel === 'LOW') {
      return 'SAFE TO REMOVE: Field appears unused and has low risk. Consider deprecating and removing to reduce technical debt.';
    }

    if (internalImpact.summary.total > 10) {
      return 'HIGH IMPACT: Field is heavily used. Any changes will require extensive testing and impact analysis.';
    }

    if (internalImpact.summary.total > 0) {
      return 'MODERATE IMPACT: Field is used in some components. Review references before making changes.';
    }

    return 'Review field usage carefully before making any changes.';
  }

  /**
   * Helper: Get org label from database
   */
  async getOrgLabel(orgId) {
    try {
      const query = `
        FOR org IN organizations
          FILTER org.orgId == @orgId
          LIMIT 1
          RETURN org.name || org.orgId
      `;

      const cursor = await this.db.query(query, { orgId });
      const label = await cursor.next();
      return label || orgId;
    } catch (error) {
      return orgId;
    }
  }

  /**
   * Helper: Detect managed package field
   * Pattern: Namespace__FieldName__c
   */
  isManagedPackageField(field) {
    const name = field.qualifiedApiName;
    // Match pattern: ALN__Field__c (namespace prefix with double underscore)
    return /^[A-Za-z0-9]+__[A-Za-z0-9_]+__c$/.test(name);
  }

  /**
   * Helper: Extract namespace from managed field
   */
  extractNamespace(field) {
    if (!this.isManagedPackageField(field)) return null;
    return field.qualifiedApiName.split('__')[0];
  }

  /**
   * Helper: Calculate package risk level
   */
  calculatePackageRisk(packages) {
    if (packages.length === 0) return 'NONE';

    const totalFields = packages.reduce((sum, p) => sum + p.fieldCount, 0);

    if (totalFields > 50) return 'HIGH';
    if (totalFields > 20) return 'MEDIUM';
    return 'LOW';
  }

  /**
   * Bulk analyze multiple fields
   */
  async analyzeMultipleFields(orgId, fullNames, options = {}) {
    const results = [];

    for (const fullName of fullNames) {
      try {
        const report = await this.analyzeFieldImpact(orgId, fullName, options);
        results.push(report);
      } catch (error) {
        this.logger.error(`Failed to analyze field ${fullName}:`, error);
        results.push({
          kind: 'FieldImpactReport',
          version: '1.0.0',
          subject: { fullName },
          error: error.message
        });
      }
    }

    return results;
  }

  /**
   * Get summary statistics for dashboard
   */
  async getSummaryStats(orgId) {
    try {
      const query = `
        LET allFields = (
          FOR f IN metadata_fields
            FILTER f.orgId == @orgId
            FILTER f.custom == true
            RETURN f
        )

        LET managedFields = (
          FOR f IN allFields
            // Check namespacePrefix field for managed package detection
            FILTER f.namespacePrefix != null AND f.namespacePrefix != ''
            RETURN f
        )

        RETURN {
          totalCustomFields: LENGTH(allFields),
          managedPackageFields: LENGTH(managedFields),
          customFields: LENGTH(allFields) - LENGTH(managedFields)
        }
      `;

      const cursor = await this.db.query(query, { orgId });
      return await cursor.next();
    } catch (error) {
      this.logger.error('Failed to get summary stats:', error);
      return {
        totalCustomFields: 0,
        managedPackageFields: 0,
        customFields: 0,
        error: error.message
      };
    }
  }

  // =============================================================================
  // PRECOMPUTE-AWARE METHODS (Fast queries using precomputed data)
  // =============================================================================

  /**
   * Fast risk assessment using precomputed inboundRefCount
   * Returns quick risk level without full impact analysis
   */
  async getFieldRiskFast(orgId, qualifiedApiName) {
    try {
      const query = `
        FOR f IN metadata_fields
          FILTER f.orgId == @orgId
          FILTER f.qualifiedApiName == @qualifiedApiName
          LIMIT 1
          RETURN {
            qualifiedApiName: f.qualifiedApiName,
            inboundRefCount: f.inboundRefCount,
            hasPrecomputed: f.inboundRefCount != null,
            lastUpdated: f.inboundRefUpdatedAt,
            riskLevel: f.inboundRefCount == null ? 'UNKNOWN' :
                       f.inboundRefCount == 0 ? 'LOW' :
                       f.inboundRefCount <= 5 ? 'MEDIUM' : 'HIGH'
          }
      `;

      const cursor = await this.db.query(query, { orgId, qualifiedApiName });
      const result = await cursor.next();

      if (!result) {
        return { qualifiedApiName, riskLevel: 'UNKNOWN', hasPrecomputed: false };
      }

      return result;
    } catch (error) {
      this.logger.error('Failed to get fast field risk:', error);
      return { qualifiedApiName, riskLevel: 'ERROR', error: error.message };
    }
  }

  /**
   * Bulk fast risk assessment for multiple fields
   */
  async getFieldRiskBulkFast(orgId, qualifiedApiNames) {
    try {
      const query = `
        FOR name IN @names
          LET f = FIRST(
            FOR field IN metadata_fields
              FILTER field.orgId == @orgId
              FILTER field.qualifiedApiName == name
              RETURN field
          )
          RETURN {
            qualifiedApiName: name,
            inboundRefCount: f.inboundRefCount,
            hasPrecomputed: f.inboundRefCount != null,
            riskLevel: f == null ? 'NOT_FOUND' :
                       f.inboundRefCount == null ? 'UNKNOWN' :
                       f.inboundRefCount == 0 ? 'LOW' :
                       f.inboundRefCount <= 5 ? 'MEDIUM' : 'HIGH'
          }
      `;

      const cursor = await this.db.query(query, { orgId, names: qualifiedApiNames });
      return await cursor.all();
    } catch (error) {
      this.logger.error('Failed to get bulk fast field risk:', error);
      return qualifiedApiNames.map(name => ({
        qualifiedApiName: name,
        riskLevel: 'ERROR',
        error: error.message
      }));
    }
  }

  /**
   * Get fields sorted by reference count (most used first)
   */
  async getFieldsByUsage(orgId, options = {}) {
    const { limit = 100, order = 'DESC', minRefs = 0 } = options;

    try {
      const query = `
        FOR f IN metadata_fields
          FILTER f.orgId == @orgId
          FILTER f.inboundRefCount != null
          FILTER f.inboundRefCount >= @minRefs
          SORT f.inboundRefCount ${order === 'ASC' ? 'ASC' : 'DESC'}
          LIMIT @limit
          RETURN {
            qualifiedApiName: f.qualifiedApiName,
            parentObject: f.parentObject,
            inboundRefCount: f.inboundRefCount,
            custom: f.custom,
            lastUpdated: f.inboundRefUpdatedAt
          }
      `;

      const cursor = await this.db.query(query, { orgId, limit, minRefs });
      return await cursor.all();
    } catch (error) {
      this.logger.error('Failed to get fields by usage:', error);
      return [];
    }
  }
}
