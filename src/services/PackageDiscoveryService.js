/**
 * Package Discovery Service
 *
 * Discovers and ingests installed package metadata from Salesforce
 * Stores in SEPARATE collections to avoid polluting main metadata graph
 *
 * Collections created:
 * - installed_packages: Package metadata (namespace, version, publisher)
 * - package_fields: Fields from managed packages
 * - package_objects: Objects from managed packages
 *
 * This data is kept separate from main metadata_fields/metadata_objects
 */

import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class PackageDiscoveryService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.db = orchestrator.db;
    this.cache = orchestrator.cache;
    this.logger = new Logger('PackageDiscovery');
  }

  /**
   * Initialize service - create package collections
   */
  async initialize() {
    try {
      await this.ensureCollections();
      this.logger.info('Package Discovery Service initialized');
      return true;
    } catch (error) {
      this.logger.error('Failed to initialize Package Discovery Service:', error);
      return false;
    }
  }

  /**
   * Ensure package-specific collections exist (separate from main graph)
   */
  async ensureCollections() {
    const collections = [
      {
        name: 'installed_packages',
        type: 'document',
        indexes: [
          { type: 'persistent', fields: ['orgId'] },
          { type: 'persistent', fields: ['namespace'] },
          { type: 'persistent', fields: ['orgId', 'namespace'], unique: true }
        ]
      },
      {
        name: 'package_fields',
        type: 'document',
        indexes: [
          { type: 'persistent', fields: ['orgId'] },
          { type: 'persistent', fields: ['namespace'] },
          { type: 'persistent', fields: ['orgId', 'qualifiedApiName'], unique: true }
        ]
      },
      {
        name: 'package_objects',
        type: 'document',
        indexes: [
          { type: 'persistent', fields: ['orgId'] },
          { type: 'persistent', fields: ['namespace'] },
          { type: 'persistent', fields: ['orgId', 'qualifiedApiName'], unique: true }
        ]
      },
      {
        name: 'package_field_references',
        type: 'edge',
        indexes: [
          { type: 'persistent', fields: ['orgId'] },
          { type: 'persistent', fields: ['_from'] },
          { type: 'persistent', fields: ['_to'] }
        ]
      },
      {
        name: 'package_dependencies',
        type: 'edge',
        indexes: [
          { type: 'persistent', fields: ['orgId'] },
          { type: 'persistent', fields: ['_from'] },
          { type: 'persistent', fields: ['_to'] }
        ]
      }
    ];

    for (const col of collections) {
      try {
        const collection = this.db.collection(col.name);
        await collection.get();
        this.logger.debug(`Collection ${col.name} exists`);
      } catch (error) {
        if (error.code === 404 || error.errorNum === 1203) {
          // Create collection (edge or document)
          if (col.type === 'edge') {
            await this.db.createEdgeCollection(col.name);
          } else {
            await this.db.createCollection(col.name);
          }
          this.logger.info(`Created ${col.type} collection: ${col.name}`);

          // Create indexes
          const collection = this.db.collection(col.name);
          for (const index of col.indexes) {
            await collection.ensureIndex(index);
          }
          this.logger.info(`Created indexes for ${col.name}`);
        } else {
          throw error;
        }
      }
    }
  }

  /**
   * Discover and ingest all installed packages for an org
   */
  async discoverInstalledPackages(orgId) {
    try {
      this.logger.info(`Discovering installed packages for org ${orgId}`);

      // Get Salesforce connection from multiOrgService
      const multiOrgService = this.orchestrator.salesforceService?.multiOrgService;

      if (!multiOrgService) {
        throw new AppError(`MultiOrgSalesforceService not available`, 503);
      }

      const conn = await multiOrgService.getConnection(orgId);

      if (!conn) {
        throw new AppError(`No Salesforce connection available for org ${orgId}`, 404);
      }

      // Query InstalledSubscriberPackage (managed packages) - MUST use Tooling API
      const packagesQuery = `
        SELECT Id, SubscriberPackageId, SubscriberPackage.NamespacePrefix,
               SubscriberPackage.Name, SubscriberPackageVersion.Id,
               SubscriberPackageVersion.Name, SubscriberPackageVersion.MajorVersion,
               SubscriberPackageVersion.MinorVersion, SubscriberPackageVersion.PatchVersion,
               SubscriberPackageVersion.BuildNumber
        FROM InstalledSubscriberPackage
      `;

      this.logger.debug('Querying InstalledSubscriberPackage via Tooling API...');
      const packagesResult = await conn.tooling.query(packagesQuery);

      this.logger.info(`Found ${packagesResult.totalSize} installed packages`);

      const packages = [];
      for (const record of packagesResult.records) {
        const namespace = record.SubscriberPackage?.NamespacePrefix;

        if (!namespace) {
          continue; // Skip packages without namespace
        }

        const packageMetadata = {
          orgId,
          namespace,
          packageId: record.SubscriberPackageId,
          packageName: record.SubscriberPackage?.Name,
          versionId: record.SubscriberPackageVersion?.Id,
          versionName: record.SubscriberPackageVersion?.Name,
          version: {
            major: record.SubscriberPackageVersion?.MajorVersion,
            minor: record.SubscriberPackageVersion?.MinorVersion,
            patch: record.SubscriberPackageVersion?.PatchVersion,
            build: record.SubscriberPackageVersion?.BuildNumber
          },
          versionString: `${record.SubscriberPackageVersion?.MajorVersion}.${record.SubscriberPackageVersion?.MinorVersion}.${record.SubscriberPackageVersion?.PatchVersion}`,

          // CRITICAL: Package type and visibility metadata for impact analysis
          packageType: 'Managed',  // InstalledSubscriberPackage = managed packages only
          codeVisibility: 'Hidden',  // Managed packages have hidden/protected code
          releaseState: record.SubscriberPackageVersion?.ReleaseState || 'Released',  // Beta or Released
          isProtected: true,  // Cannot see internal package code

          discoveredAt: new Date().toISOString()
        };

        packages.push(packageMetadata);

        // Store in database
        await this.storePackageMetadata(packageMetadata);
      }

      // Now discover package fields and objects
      for (const pkg of packages) {
        await this.discoverPackageFields(orgId, pkg.namespace, conn);
        await this.discoverPackageObjects(orgId, pkg.namespace, conn);
      }

      // Build package field reference edges (separate graph)
      this.logger.info('Building package field reference edges...');
      for (const pkg of packages) {
        await this.buildPackageFieldReferences(orgId, pkg.namespace);
      }

      // Cache the result with distinct key
      const cacheKey = `packages:installed:${orgId}`;
      await this.cache.setJSON(cacheKey, packages, 3600);

      // Also cache individual package summaries for fast lookup
      for (const pkg of packages) {
        const pkgCacheKey = `packages:pkg:${orgId}:${pkg.namespace}`;
        await this.cache.setJSON(pkgCacheKey, pkg, 3600);
      }

      this.logger.info(`Package discovery complete: ${packages.length} packages, cached with prefix 'packages:'`);

      return {
        success: true,
        packagesFound: packages.length,
        packages: packages
      };

    } catch (error) {
      this.logger.error('Package discovery failed:', error);
      throw error;
    }
  }

  /**
   * Store package metadata in database
   */
  async storePackageMetadata(packageMetadata) {
    try {
      const collection = this.db.collection('installed_packages');

      // Upsert based on orgId + namespace
      await this.db.query(`
        UPSERT { orgId: @orgId, namespace: @namespace }
        INSERT @package
        UPDATE @package
        IN installed_packages
      `, {
        orgId: packageMetadata.orgId,
        namespace: packageMetadata.namespace,
        package: packageMetadata
      });

      this.logger.debug(`Stored package: ${packageMetadata.namespace}`);
    } catch (error) {
      this.logger.error(`Failed to store package ${packageMetadata.namespace}:`, error);
      throw error;
    }
  }

  /**
   * Discover fields from a managed package
   */
  async discoverPackageFields(orgId, namespace, conn) {
    try {
      this.logger.debug(`Discovering fields for package ${namespace}...`);

      // First, get all objects from this package
      const objectsQuery = `
        SELECT QualifiedApiName, Label, DurableId
        FROM EntityDefinition
        WHERE NamespacePrefix = '${namespace}'
      `;

      const objectsResult = await conn.tooling.query(objectsQuery);
      this.logger.info(`Found ${objectsResult.totalSize} objects for package ${namespace}`);

      const fields = [];

      // For each object, query its fields
      // FieldDefinition requires EntityDefinitionId filter
      for (const objectRecord of objectsResult.records) {
        const entityDefId = objectRecord.DurableId;

        const fieldsQuery = `
          SELECT QualifiedApiName, EntityDefinitionId, DataType, Label, DurableId
          FROM FieldDefinition
          WHERE EntityDefinitionId = '${entityDefId}'
          AND NamespacePrefix = '${namespace}'
        `;

        const fieldsResult = await conn.tooling.query(fieldsQuery);

        for (const fieldRecord of fieldsResult.records) {
          const fieldMetadata = {
            orgId,
            namespace,
            qualifiedApiName: fieldRecord.QualifiedApiName,
            objectName: objectRecord.QualifiedApiName,
            fieldName: this.extractFieldName(fieldRecord.QualifiedApiName),
            dataType: fieldRecord.DataType,
            label: fieldRecord.Label,
            durableId: fieldRecord.DurableId,
            discoveredAt: new Date().toISOString()
          };

          fields.push(fieldMetadata);

          // Store in database
          await this.storePackageField(fieldMetadata);
        }
      }

      this.logger.info(`Discovered ${fields.length} total fields across ${objectsResult.totalSize} objects for package ${namespace}`);

      // Cache package fields for fast lookup
      const fieldsCacheKey = `packages:fields:${orgId}:${namespace}`;
      await this.cache.setJSON(fieldsCacheKey, fields, 3600);

      return fields;

    } catch (error) {
      this.logger.error(`Failed to discover fields for package ${namespace}:`, error);
      throw error;
    }
  }

  /**
   * Store package field in database
   */
  async storePackageField(fieldMetadata) {
    try {
      await this.db.query(`
        UPSERT { orgId: @orgId, qualifiedApiName: @qualifiedApiName }
        INSERT @field
        UPDATE @field
        IN package_fields
      `, {
        orgId: fieldMetadata.orgId,
        qualifiedApiName: fieldMetadata.qualifiedApiName,
        field: fieldMetadata
      });

      this.logger.debug(`Stored package field: ${fieldMetadata.qualifiedApiName}`);
    } catch (error) {
      this.logger.error(`Failed to store package field ${fieldMetadata.qualifiedApiName}:`, error);
      throw error;
    }
  }

  /**
   * Discover objects from a managed package
   */
  async discoverPackageObjects(orgId, namespace, conn) {
    try {
      this.logger.debug(`Discovering objects for package ${namespace}...`);

      // Query all custom objects with this namespace prefix - MUST use Tooling API
      const objectsQuery = `
        SELECT QualifiedApiName, Label, PluralLabel, IsCustomizable,
               IsCustomSetting, IsDeprecatedAndHidden, KeyPrefix
        FROM EntityDefinition
        WHERE QualifiedApiName LIKE '${namespace}__%'
        AND IsCustomizable = true
      `;

      const objectsResult = await conn.tooling.query(objectsQuery);

      this.logger.info(`Found ${objectsResult.totalSize} objects for package ${namespace}`);

      const objects = [];
      for (const record of objectsResult.records) {
        const objectMetadata = {
          orgId,
          namespace,
          qualifiedApiName: record.QualifiedApiName,
          label: record.Label,
          pluralLabel: record.PluralLabel,
          isCustomSetting: record.IsCustomSetting,
          isDeprecated: record.IsDeprecatedAndHidden,
          keyPrefix: record.KeyPrefix,
          discoveredAt: new Date().toISOString()
        };

        objects.push(objectMetadata);

        // Store in database
        await this.storePackageObject(objectMetadata);
      }

      // Cache package objects for fast lookup
      const objectsCacheKey = `packages:objects:${orgId}:${namespace}`;
      await this.cache.setJSON(objectsCacheKey, objects, 3600);

      return objects;

    } catch (error) {
      this.logger.error(`Failed to discover objects for package ${namespace}:`, error);
      throw error;
    }
  }

  /**
   * Store package object in database
   */
  async storePackageObject(objectMetadata) {
    try {
      await this.db.query(`
        UPSERT { orgId: @orgId, qualifiedApiName: @qualifiedApiName }
        INSERT @object
        UPDATE @object
        IN package_objects
      `, {
        orgId: objectMetadata.orgId,
        qualifiedApiName: objectMetadata.qualifiedApiName,
        object: objectMetadata
      });

      this.logger.debug(`Stored package object: ${objectMetadata.qualifiedApiName}`);
    } catch (error) {
      this.logger.error(`Failed to store package object ${objectMetadata.qualifiedApiName}:`, error);
      throw error;
    }
  }

  /**
   * Get all installed packages for an org
   */
  async getInstalledPackages(orgId) {
    try {
      const query = `
        FOR pkg IN installed_packages
          FILTER pkg.orgId == @orgId
          SORT pkg.namespace ASC
          RETURN pkg
      `;

      const cursor = await this.db.query(query, { orgId });
      const packages = await cursor.all();

      return {
        success: true,
        orgId,
        count: packages.length,
        packages
      };
    } catch (error) {
      this.logger.error('Failed to get installed packages:', error);
      throw error;
    }
  }

  /**
   * Get all fields for a specific package
   */
  async getPackageFields(orgId, namespace) {
    try {
      const query = `
        FOR field IN package_fields
          FILTER field.orgId == @orgId
          FILTER field.namespace == @namespace
          SORT field.qualifiedApiName ASC
          RETURN field
      `;

      const cursor = await this.db.query(query, { orgId, namespace });
      const fields = await cursor.all();

      return {
        success: true,
        orgId,
        namespace,
        count: fields.length,
        fields
      };
    } catch (error) {
      this.logger.error(`Failed to get package fields for ${namespace}:`, error);
      throw error;
    }
  }

  /**
   * Get all objects for a specific package
   */
  async getPackageObjects(orgId, namespace) {
    try {
      const query = `
        FOR obj IN package_objects
          FILTER obj.orgId == @orgId
          FILTER obj.namespace == @namespace
          SORT obj.qualifiedApiName ASC
          RETURN obj
      `;

      const cursor = await this.db.query(query, { orgId, namespace });
      const objects = await cursor.all();

      return {
        success: true,
        orgId,
        namespace,
        count: objects.length,
        objects
      };
    } catch (error) {
      this.logger.error(`Failed to get package objects for ${namespace}:`, error);
      throw error;
    }
  }

  /**
   * Check if a field belongs to a managed package
   */
  async isPackageField(orgId, fieldName) {
    try {
      const query = `
        FOR field IN package_fields
          FILTER field.orgId == @orgId
          FILTER field.qualifiedApiName == @fieldName
          LIMIT 1
          RETURN field
      `;

      const cursor = await this.db.query(query, { orgId, fieldName });
      const field = await cursor.next();

      return {
        isPackageField: !!field,
        namespace: field?.namespace || null,
        packageInfo: field || null
      };
    } catch (error) {
      this.logger.error('Failed to check if field is package field:', error);
      return {
        isPackageField: false,
        namespace: null,
        packageInfo: null
      };
    }
  }

  /**
   * Get package summary statistics for an org
   */
  async getPackageSummary(orgId) {
    try {
      const query = `
        LET packages = (
          FOR pkg IN installed_packages
            FILTER pkg.orgId == @orgId
            RETURN pkg
        )

        LET fields = (
          FOR field IN package_fields
            FILTER field.orgId == @orgId
            RETURN field
        )

        LET objects = (
          FOR obj IN package_objects
            FILTER obj.orgId == @orgId
            RETURN obj
        )

        LET fieldsByPackage = (
          FOR field IN fields
            COLLECT namespace = field.namespace WITH COUNT INTO count
            RETURN { namespace, fieldCount: count }
        )

        LET objectsByPackage = (
          FOR obj IN objects
            COLLECT namespace = obj.namespace WITH COUNT INTO count
            RETURN { namespace, objectCount: count }
        )

        RETURN {
          totalPackages: LENGTH(packages),
          totalPackageFields: LENGTH(fields),
          totalPackageObjects: LENGTH(objects),
          fieldsByPackage: fieldsByPackage,
          objectsByPackage: objectsByPackage,
          packages: packages
        }
      `;

      const cursor = await this.db.query(query, { orgId });
      const summary = await cursor.next();

      return {
        success: true,
        orgId,
        summary
      };
    } catch (error) {
      this.logger.error('Failed to get package summary:', error);
      throw error;
    }
  }

  /**
   * Helper: Extract field name from qualified API name
   * Example: ALN__CustomField__c -> CustomField
   */
  extractFieldName(qualifiedApiName) {
    const parts = qualifiedApiName.split('__');
    if (parts.length === 3) {
      // Managed package field: Namespace__FieldName__c
      return parts[1];
    } else if (parts.length === 2) {
      // Standard custom field: FieldName__c
      return parts[0];
    }
    return qualifiedApiName;
  }

  /**
   * Build package field reference edges
   * Creates edges in separate package graph showing where package fields are used
   */
  async buildPackageFieldReferences(orgId, namespace) {
    try {
      this.logger.debug(`Building field reference edges for package ${namespace}...`);

      // Get all package fields for this namespace
      const query = `
        FOR field IN package_fields
          FILTER field.orgId == @orgId
          FILTER field.namespace == @namespace
          RETURN field
      `;

      const cursor = await this.db.query(query, { orgId, namespace });
      const packageFields = await cursor.all();

      this.logger.info(`Found ${packageFields.length} package fields to analyze for references`);

      let edgesCreated = 0;

      // For each package field, find where it's used in custom metadata
      for (const field of packageFields) {
        const fieldName = field.qualifiedApiName;

        // Search in Apex classes
        const apexRefs = await this.findApexReferences(orgId, fieldName);
        for (const apexRef of apexRefs) {
          await this.createPackageFieldEdge(field, apexRef, 'USES_IN_APEX');
          edgesCreated++;
        }

        // Search in Flows
        const flowRefs = await this.findFlowReferences(orgId, fieldName);
        for (const flowRef of flowRefs) {
          await this.createPackageFieldEdge(field, flowRef, 'USES_IN_FLOW');
          edgesCreated++;
        }

        // Search in Validation Rules
        const vrRefs = await this.findValidationRuleReferences(orgId, fieldName);
        for (const vrRef of vrRefs) {
          await this.createPackageFieldEdge(field, vrRef, 'USES_IN_VALIDATION');
          edgesCreated++;
        }

        // Search in Workflows
        const wfRefs = await this.findWorkflowReferences(orgId, fieldName);
        for (const wfRef of wfRefs) {
          await this.createPackageFieldEdge(field, wfRef, 'USES_IN_WORKFLOW');
          edgesCreated++;
        }
      }

      this.logger.info(`Created ${edgesCreated} package field reference edges for namespace ${namespace}`);

      return { edgesCreated, fieldsAnalyzed: packageFields.length };

    } catch (error) {
      this.logger.error(`Failed to build package field references for ${namespace}:`, error);
      throw error;
    }
  }

  /**
   * Find Apex classes that reference a package field
   */
  async findApexReferences(orgId, fieldName) {
    try {
      const query = `
        FOR apex IN metadata_apex
          FILTER apex.orgId == @orgId
          FILTER apex.body != null
          FILTER CONTAINS(apex.body, @fieldName)
          RETURN apex
      `;

      const cursor = await this.db.query(query, { orgId, fieldName });
      return await cursor.all();
    } catch (error) {
      this.logger.warn(`Error finding Apex references for ${fieldName}:`, error);
      return [];
    }
  }

  /**
   * Find Flows that reference a package field
   */
  async findFlowReferences(orgId, fieldName) {
    try {
      const query = `
        FOR flow IN metadata_flows
          FILTER flow.orgId == @orgId
          FILTER flow.definition != null
          FILTER CONTAINS(TO_STRING(flow.definition), @fieldName)
          RETURN flow
      `;

      const cursor = await this.db.query(query, { orgId, fieldName });
      return await cursor.all();
    } catch (error) {
      this.logger.warn(`Error finding Flow references for ${fieldName}:`, error);
      return [];
    }
  }

  /**
   * Find Validation Rules that reference a package field
   */
  async findValidationRuleReferences(orgId, fieldName) {
    try {
      const query = `
        FOR vr IN metadata_validation_rules
          FILTER vr.orgId == @orgId
          FILTER vr.errorConditionFormula != null
          FILTER CONTAINS(vr.errorConditionFormula, @fieldName)
          RETURN vr
      `;

      const cursor = await this.db.query(query, { orgId, fieldName });
      return await cursor.all();
    } catch (error) {
      this.logger.warn(`Error finding Validation Rule references for ${fieldName}:`, error);
      return [];
    }
  }

  /**
   * Find Workflows that reference a package field
   */
  async findWorkflowReferences(orgId, fieldName) {
    try {
      const query = `
        FOR wf IN metadata_workflows
          FILTER wf.orgId == @orgId
          FILTER wf.fullName != null
          FILTER CONTAINS(TO_STRING(wf), @fieldName)
          RETURN wf
      `;

      const cursor = await this.db.query(query, { orgId, fieldName });
      return await cursor.all();
    } catch (error) {
      this.logger.warn(`Error finding Workflow references for ${fieldName}:`, error);
      return [];
    }
  }

  /**
   * Create a package field reference edge
   */
  async createPackageFieldEdge(packageField, customMetadata, edgeType) {
    try {
      const edge = {
        _from: `package_fields/${packageField._key}`,
        _to: `${customMetadata._id}`,
        orgId: packageField.orgId,
        namespace: packageField.namespace,
        fieldName: packageField.qualifiedApiName,
        referenceType: edgeType,
        createdAt: new Date().toISOString()
      };

      await this.db.query(`
        INSERT @edge INTO package_field_references
      `, { edge });

    } catch (error) {
      // Ignore duplicate edge errors
      if (error.errorNum !== 1210) {
        this.logger.warn(`Failed to create edge from ${packageField.qualifiedApiName}:`, error.message);
      }
    }
  }

  /**
   * Delete all package data for an org (useful for refresh)
   */
  async clearPackageData(orgId) {
    try {
      this.logger.info(`Clearing package data for org ${orgId}`);

      // Delete from all package collections (documents and edges)
      const collections = ['installed_packages', 'package_fields', 'package_objects', 'package_field_references', 'package_dependencies'];

      for (const collectionName of collections) {
        const result = await this.db.query(`
          FOR doc IN ${collectionName}
            FILTER doc.orgId == @orgId
            REMOVE doc IN ${collectionName}
            RETURN OLD
        `, { orgId });

        const deleted = await result.all();
        this.logger.info(`Deleted ${deleted.length} records from ${collectionName}`);
      }

      // Clear cache
      const cacheKey = `packages:installed:${orgId}`;
      await this.cache.del(cacheKey);

      return {
        success: true,
        message: `Cleared all package data for org ${orgId}`
      };
    } catch (error) {
      this.logger.error('Failed to clear package data:', error);
      throw error;
    }
  }
}
