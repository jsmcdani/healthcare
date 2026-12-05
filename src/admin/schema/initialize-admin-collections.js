/**
 * Initialize Admin Agent Collections in ArangoDB
 *
 * Collections:
 * - admin_prompts: Versioned prompt templates
 * - admin_feature_flags: Feature flag configurations
 * - admin_audit_log: Operation audit trail
 * - admin_service_configs: Service configuration history
 * - admin_approval_requests: Approval workflow tracking
 */

export async function initializeAdminCollections(db, logger) {
  logger.info('Initializing Admin Agent collections...');

  const collections = [
    {
      name: 'admin_prompts',
      type: 'document',
      indexes: [
        { type: 'persistent', fields: ['serviceName'] },
        { type: 'persistent', fields: ['taskName'] },
        { type: 'persistent', fields: ['serviceName', 'taskName', 'version'] },
        { type: 'persistent', fields: ['status'] }
      ]
    },
    {
      name: 'admin_feature_flags',
      type: 'document',
      indexes: [
        { type: 'persistent', fields: ['featureName'], unique: true },
        { type: 'persistent', fields: ['globalEnabled'] },
        { type: 'persistent', fields: ['enabledOrgs[*]'] }
      ]
    },
    {
      name: 'admin_audit_log',
      type: 'document',
      indexes: [
        { type: 'persistent', fields: ['timestamp'] },
        { type: 'persistent', fields: ['action'] },
        { type: 'persistent', fields: ['actor'] },
        { type: 'persistent', fields: ['resourceType'] },
        { type: 'ttl', fields: ['timestamp'], expireAfter: 7776000 } // 90 days TTL
      ]
    },
    {
      name: 'admin_service_configs',
      type: 'document',
      indexes: [
        { type: 'persistent', fields: ['serviceName'], unique: false },
        { type: 'persistent', fields: ['serviceName', 'version'] },
        { type: 'persistent', fields: ['appliedAt'] }
      ]
    },
    {
      name: 'admin_approval_requests',
      type: 'document',
      indexes: [
        { type: 'persistent', fields: ['status'] },
        { type: 'persistent', fields: ['requestedBy'] },
        { type: 'persistent', fields: ['requestedAt'] },
        { type: 'persistent', fields: ['approvers[*]'] }
      ]
    }
  ];

  for (const collectionDef of collections) {
    try {
      const collection = db.collection(collectionDef.name);
      const exists = await collection.exists();

      if (!exists) {
        await collection.create({ type: collectionDef.type === 'edge' ? 3 : 2 });
        logger.info(`✅ Created collection: ${collectionDef.name}`);
      } else {
        logger.info(`✓ Collection exists: ${collectionDef.name}`);
      }

      // Create indexes
      for (const index of collectionDef.indexes) {
        try {
          await collection.ensureIndex(index);
          logger.debug(`✓ Index created on ${collectionDef.name}: ${index.fields.join(', ')}`);
        } catch (indexError) {
          logger.warn(`Index creation warning for ${collectionDef.name}:`, indexError.message);
        }
      }

    } catch (error) {
      logger.error(`Failed to initialize collection ${collectionDef.name}:`, error);
      throw error;
    }
  }

  // Seed default feature flags
  await seedDefaultFeatureFlags(db, logger);

  logger.info('✅ Admin Agent collections initialized successfully');

  return {
    success: true,
    collections: collections.map(c => c.name)
  };
}

/**
 * Seed default feature flags from config
 */
async function seedDefaultFeatureFlags(db, logger) {
  const defaultFlags = [
    {
      _key: 'workflow_coalescing_enabled',
      featureName: 'workflow_coalescing_enabled',
      description: 'Enable AI-powered workflow coalescing analysis',
      globalEnabled: false,
      rolloutPercentage: 0,
      enabledOrgs: [],
      disabledOrgs: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      updatedBy: 'system',
      metadata: {
        rolloutStrategy: 'percentage',
        dependencies: ['workflow_discovery'],
        category: 'ai-features'
      }
    },
    {
      _key: 'technical_debt_analysis_enabled',
      featureName: 'technical_debt_analysis_enabled',
      description: 'Enable technical debt analysis features',
      globalEnabled: true,
      rolloutPercentage: 100,
      enabledOrgs: [],
      disabledOrgs: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      updatedBy: 'system',
      metadata: {
        rolloutStrategy: 'all',
        dependencies: ['haven_layer'],
        category: 'analysis'
      }
    },
    {
      _key: 'batch_workflow_conversion_enabled',
      featureName: 'batch_workflow_conversion_enabled',
      description: 'Enable batch workflow-to-flow conversion',
      globalEnabled: true,
      rolloutPercentage: 100,
      enabledOrgs: [],
      disabledOrgs: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      updatedBy: 'system',
      metadata: {
        rolloutStrategy: 'all',
        dependencies: ['workflow_transformation'],
        category: 'core-features'
      }
    }
  ];

  const flagsCollection = db.collection('admin_feature_flags');

  for (const flag of defaultFlags) {
    try {
      const exists = await flagsCollection.documentExists(flag._key);
      if (!exists) {
        await flagsCollection.save(flag);
        logger.info(`✓ Seeded feature flag: ${flag.featureName}`);
      }
    } catch (error) {
      logger.debug(`Feature flag ${flag.featureName} already exists or error:`, error.message);
    }
  }
}

export default initializeAdminCollections;
