/**
 * ServiceRegistry → UniversalEntityRegistry Adapter
 *
 * Backward-compatible wrapper that uses UER for persistence while maintaining
 * in-memory performance characteristics. Zero breaking changes.
 */

import { EventEmitter } from 'events';
import { Logger } from '../utils/logger.js';
import { AppError, ValidationError } from '../utils/errors.js';
import crypto from 'crypto';

export class ServiceRegistryAdapter extends EventEmitter {
  constructor(entityRegistry, redisClient, config = {}) {
    super();

    this.entityRegistry = entityRegistry;
    this.redisClient = redisClient;
    this.logger = new Logger('ServiceRegistry');
    this.config = {
      heartbeatInterval: config.heartbeatInterval || 30000,
      heartbeatTimeout: config.heartbeatTimeout || 90000,
      cleanupInterval: config.cleanupInterval || 60000,
      maxInstances: config.maxInstances || 100,
      defaultWeight: config.defaultWeight || 1,
      ...config
    };

    // In-memory structures for performance
    this.services = new Map();
    this.instances = new Map();
    this.heartbeats = new Map();
    this.watchers = new Map();
    this.cleanupTimer = null;
    this.isInitialized = false;

    // Legacy compatibility properties
    this.cache = null;
    this.store = null;
    this.batchAnalytics = null;
  }

  async initialize(dependencies = {}) {
    // Support both new (direct) and legacy (via dependencies) initialization
    if (dependencies.cache) this.cache = dependencies.cache;
    if (dependencies.store) this.store = dependencies.store;
    if (dependencies.batchAnalytics) this.batchAnalytics = dependencies.batchAnalytics;

    if (!this.entityRegistry) {
      throw new AppError('UniversalEntityRegistry required', 500, 'MISSING_DEPENDENCY');
    }

    // Ensure UER is initialized
    if (!this.entityRegistry.initialized) {
      await this.entityRegistry.initialize();
    }

    await this.loadPersistedServices();
    this.startCleanupTimer();

    this.isInitialized = true;

    this.logger.info('ServiceRegistry initialized (UER-backed)', {
      heartbeatInterval: this.config.heartbeatInterval,
      heartbeatTimeout: this.config.heartbeatTimeout
    });
  }

  async loadPersistedServices() {
    try {
      // Load services from UER (query all services with infrastructure category)
      const allServices = await this.entityRegistry.find('service', { category: 'infrastructure' });

      // Filter to platform services
      const persistedServices = allServices.filter(s =>
        s.metadata && s.metadata.registryType === 'platform_service'
      );

      for (const service of persistedServices) {
        const serviceName = service.metadata.serviceName;
        this.services.set(serviceName, {
          serviceName,
          description: service.metadata.description || '',
          version: service.metadata.version || '1.0.0',
          protocol: service.metadata.protocol || 'internal',
          healthCheckPath: service.metadata.healthCheckPath || '/health',
          tags: service.metadata.tags || [],
          metadata: service.metadata || {},
          instances: new Map(),
          registeredAt: service.createdAt,
          lastUpdated: service.updatedAt
        });
      }

      // Load instances from UER
      const allInfraServices = await this.entityRegistry.find('service', { category: 'infrastructure' });

      // Filter to service instances
      const persistedInstances = allInfraServices.filter(s =>
        s.metadata &&
        s.metadata.registryType === 'service_instance' &&
        (s.status === 'healthy' || s.status === 'unhealthy' || s.status === 'active')
      );

      for (const instance of persistedInstances) {
        const instanceId = instance.metadata.instanceId;
        const serviceName = instance.metadata.serviceName;

        const instanceData = {
          instanceId,
          serviceName,
          host: instance.metadata.host || 'localhost',
          port: instance.metadata.port || null,
          endpoint: instance.metadata.endpoint || null,
          weight: instance.metadata.weight || this.config.defaultWeight,
          healthy: instance.status === 'healthy' || instance.status === 'active',
          status: instance.status,
          metadata: instance.metadata || {},
          tags: instance.metadata.tags || [],
          registeredAt: instance.createdAt,
          lastHeartbeat: instance.metadata.lastHeartbeat || instance.createdAt,
          heartbeatCount: instance.metadata.heartbeatCount || 0,
          type: instance.metadata.type || 'http',
          agent: instance.metadata.agent || null
        };

        this.instances.set(instanceId, instanceData);

        // Add to service instances map
        const service = this.services.get(serviceName);
        if (service) {
          service.instances.set(instanceId, instanceData);
        }

        // Initialize heartbeat tracking
        this.heartbeats.set(instanceId, {
          lastSeen: Date.now(),
          consecutiveFailures: 0,
          totalHeartbeats: instanceData.heartbeatCount
        });
      }

      this.logger.info('Loaded persisted services', {
        services: this.services.size,
        instances: this.instances.size
      });

    } catch (error) {
      this.logger.error('Failed to load persisted services:', error);
    }
  }

  async registerService(serviceName, serviceConfig = {}) {
    this.validateServiceName(serviceName);

    const service = {
      serviceName,
      description: serviceConfig.description || '',
      version: serviceConfig.version || '1.0.0',
      protocol: serviceConfig.protocol || 'internal',
      healthCheckPath: serviceConfig.healthCheckPath || '/health',
      tags: serviceConfig.tags || [],
      metadata: serviceConfig.metadata || {},
      instances: new Map(),
      registeredAt: new Date().toISOString(),
      lastUpdated: new Date().toISOString()
    };

    // Store in memory
    this.services.set(serviceName, service);

    // Persist to UER (upsert pattern)
    try {
      const serviceId = `service:platform:${serviceName}`;
      const existingService = await this.entityRegistry.get('service', serviceId);

      const serviceData = {
        name: serviceName,
        category: 'infrastructure',
        capabilities: [`platform:${serviceName}`],
        status: 'active',
        metadata: {
          registryType: 'platform_service',
          serviceName,
          description: service.description,
          version: service.version,
          protocol: service.protocol,
          healthCheckPath: service.healthCheckPath,
          tags: service.tags,
          ...service.metadata
        }
      };

      if (existingService) {
        // Update existing service
        await this.entityRegistry.update('service', serviceId, serviceData);
      } else {
        // Create new service
        await this.entityRegistry.create('service', {
          id: serviceId,
          ...serviceData
        });
      }
    } catch (error) {
      this.logger.error(`Failed to persist service ${serviceName}:`, error);
    }

    // Record event
    await this.recordServiceEvent('service_registered', serviceName, {
      version: service.version,
      protocol: service.protocol
    });

    this.logger.info(`Service registered: ${serviceName}`, {
      version: service.version,
      protocol: service.protocol
    });

    // Notify watchers
    this.notifyWatchers('service_registered', serviceName, service);

    return {
      serviceName,
      registered: true,
      registeredAt: service.registeredAt
    };
  }

  async registerInstance(serviceName, instanceConfig) {
    this.validateServiceName(serviceName);
    this.validateInstanceConfig(instanceConfig);

    // Ensure service exists
    if (!this.services.has(serviceName)) {
      await this.registerService(serviceName);
    }

    const instanceId = instanceConfig.instanceId || crypto.randomUUID();

    const instance = {
      instanceId,
      serviceName,
      host: instanceConfig.host || 'localhost',
      port: instanceConfig.port || null,
      endpoint: instanceConfig.endpoint || null,
      weight: instanceConfig.weight || this.config.defaultWeight,
      healthy: true,
      status: 'healthy',
      metadata: instanceConfig.metadata || {},
      tags: instanceConfig.tags || [],
      registeredAt: new Date().toISOString(),
      lastHeartbeat: new Date().toISOString(),
      heartbeatCount: 0,
      type: instanceConfig.type || 'http',
      agent: instanceConfig.agent || null
    };

    // Store in memory
    this.instances.set(instanceId, instance);

    // Add to service
    const service = this.services.get(serviceName);
    service.instances.set(instanceId, instance);
    service.lastUpdated = new Date().toISOString();

    // Persist to UER (upsert pattern)
    try {
      const instanceEntityId = `service:instance:${instanceId}`;
      const existingInstance = await this.entityRegistry.get('service', instanceEntityId);

      const instanceData = {
        name: `${serviceName} - ${instanceId.slice(0, 8)}`,
        category: 'infrastructure',
        capabilities: [`instance:${serviceName}`],
        status: 'healthy',
        metadata: {
          registryType: 'service_instance',
          instanceId,
          serviceName,
          description: `Instance of ${serviceName}`,
          host: instance.host,
          port: instance.port,
          endpoint: instance.endpoint,
          weight: instance.weight,
          type: instance.type,
          agent: instance.agent,
          tags: instance.tags,
          heartbeatCount: 0,
          lastHeartbeat: instance.lastHeartbeat,
          ...instance.metadata
        }
      };

      if (existingInstance) {
        // Update existing instance
        await this.entityRegistry.update('service', instanceEntityId, instanceData);
      } else {
        // Create new instance
        await this.entityRegistry.create('service', {
          id: instanceEntityId,
          ...instanceData
        });
      }
    } catch (error) {
      this.logger.error(`Failed to persist instance ${instanceId}:`, error);
    }

    // Initialize heartbeat tracking
    this.heartbeats.set(instanceId, {
      lastSeen: Date.now(),
      consecutiveFailures: 0,
      totalHeartbeats: 0
    });

    // Record event
    await this.recordServiceEvent('instance_registered', serviceName, {
      instanceId,
      host: instance.host,
      port: instance.port
    });

    this.logger.info(`Instance registered: ${instanceId}`, {
      serviceName,
      host: instance.host,
      port: instance.port,
      type: instance.type
    });

    // Notify watchers
    this.notifyWatchers('instance_registered', serviceName, instance);

    return {
      instanceId,
      serviceName,
      registered: true,
      registeredAt: instance.registeredAt
    };
  }

  async deregisterInstance(instanceId) {
    const instance = this.instances.get(instanceId);

    if (!instance) {
      throw new ValidationError(`Instance not found: ${instanceId}`);
    }

    const serviceName = instance.serviceName;

    // Remove from memory
    this.instances.delete(instanceId);
    this.heartbeats.delete(instanceId);

    // Remove from service
    const service = this.services.get(serviceName);
    if (service) {
      service.instances.delete(instanceId);
      service.lastUpdated = new Date().toISOString();
    }

    // Update UER
    try {
      await this.entityRegistry.update('service', `service:instance:${instanceId}`, {
        status: 'deregistered',
        metadata: {
          ...instance.metadata,
          deregisteredAt: new Date().toISOString()
        }
      });
    } catch (error) {
      this.logger.error(`Failed to update instance ${instanceId} in UER:`, error);
    }

    // Record event
    await this.recordServiceEvent('instance_deregistered', serviceName, {
      instanceId
    });

    this.logger.info(`Instance deregistered: ${instanceId}`, {
      serviceName
    });

    // Notify watchers
    this.notifyWatchers('instance_deregistered', serviceName, instance);

    return {
      instanceId,
      serviceName,
      deregistered: true,
      deregisteredAt: new Date().toISOString()
    };
  }

  async updateInstanceHealth(instanceId, healthy, metadata = {}) {
    const instance = this.instances.get(instanceId);

    if (!instance) {
      throw new ValidationError(`Instance not found: ${instanceId}`);
    }

    const previousHealth = instance.healthy;
    const newStatus = healthy ? 'healthy' : 'unhealthy';

    // Update instance
    instance.healthy = healthy;
    instance.status = newStatus;
    instance.lastHealthCheck = new Date().toISOString();
    instance.healthMetadata = metadata;

    // Update service
    const service = this.services.get(instance.serviceName);
    if (service) {
      service.lastUpdated = new Date().toISOString();
    }

    // Update UER
    try {
      await this.entityRegistry.update('service', `service:instance:${instanceId}`, {
        status: newStatus,
        metadata: {
          ...instance.metadata,
          lastHealthCheck: instance.lastHealthCheck,
          healthMetadata: metadata
        }
      });
    } catch (error) {
      this.logger.error(`Failed to update instance health in UER:`, error);
    }

    // Record event if health changed
    if (previousHealth !== healthy) {
      await this.recordServiceEvent('health_changed', instance.serviceName, {
        instanceId,
        previousHealth,
        newHealth: healthy,
        metadata
      });

      this.logger.info(`Instance health changed: ${instanceId}`, {
        serviceName: instance.serviceName,
        healthy,
        previousHealth
      });

      // Notify watchers
      this.notifyWatchers('instance_health_changed', instance.serviceName, {
        ...instance,
        previousHealth
      });
    }

    return {
      instanceId,
      healthy,
      status: newStatus,
      updatedAt: instance.lastHealthCheck
    };
  }

  async heartbeat(instanceId, metadata = {}) {
    const instance = this.instances.get(instanceId);

    if (!instance) {
      throw new ValidationError(`Instance not found: ${instanceId}`);
    }

    const now = Date.now();
    const heartbeatData = this.heartbeats.get(instanceId);

    if (heartbeatData) {
      heartbeatData.lastSeen = now;
      heartbeatData.consecutiveFailures = 0;
      heartbeatData.totalHeartbeats++;
    }

    // Update instance
    instance.lastHeartbeat = new Date(now).toISOString();
    instance.heartbeatCount++;
    instance.heartbeatMetadata = metadata;

    // Ensure instance is marked healthy if sending heartbeats
    if (!instance.healthy) {
      await this.updateInstanceHealth(instanceId, true, {
        reason: 'heartbeat_received',
        ...metadata
      });
    }

    // Update cache (Redis) for quick access
    if (this.redisClient) {
      try {
        await this.redisClient.setEx(
          `registry:heartbeat:${instanceId}`,
          this.config.heartbeatTimeout / 1000,
          JSON.stringify({
            timestamp: now,
            metadata
          })
        );
      } catch (error) {
        this.logger.warn('Failed to cache heartbeat in Redis:', error);
      }
    }

    return {
      instanceId,
      acknowledged: true,
      timestamp: instance.lastHeartbeat,
      nextHeartbeatDue: new Date(now + this.config.heartbeatInterval).toISOString()
    };
  }

  async getService(serviceName) {
    const service = this.services.get(serviceName);

    if (!service) {
      return null;
    }

    // Convert instances map to array
    const instances = Array.from(service.instances.values());

    return {
      ...service,
      instances,
      totalInstances: instances.length,
      healthyInstances: instances.filter(i => i.healthy).length
    };
  }

  async getInstances(serviceName) {
    const service = this.services.get(serviceName);

    if (!service) {
      return [];
    }

    return Array.from(service.instances.values());
  }

  async getHealthyInstances(serviceName) {
    const instances = await this.getInstances(serviceName);
    return instances.filter(instance => instance.healthy);
  }

  async getInstance(instanceId) {
    return this.instances.get(instanceId) || null;
  }

  async getAllServices() {
    const services = [];

    for (const [serviceName, service] of this.services) {
      const instances = Array.from(service.instances.values());

      services.push({
        ...service,
        instances,
        totalInstances: instances.length,
        healthyInstances: instances.filter(i => i.healthy).length
      });
    }

    return services;
  }

  async findServicesByTag(tag) {
    const services = [];

    for (const [serviceName, service] of this.services) {
      if (service.tags.includes(tag)) {
        services.push(await this.getService(serviceName));
      }
    }

    return services;
  }

  async findInstancesByTag(tag) {
    const instances = [];

    for (const [instanceId, instance] of this.instances) {
      if (instance.tags.includes(tag)) {
        instances.push(instance);
      }
    }

    return instances;
  }

  watch(serviceName, callback) {
    const watcherId = crypto.randomUUID();

    if (!this.watchers.has(serviceName)) {
      this.watchers.set(serviceName, new Map());
    }

    this.watchers.get(serviceName).set(watcherId, callback);

    this.logger.debug(`Watcher registered for service: ${serviceName}`, {
      watcherId
    });

    return {
      watcherId,
      unwatch: () => this.unwatch(serviceName, watcherId)
    };
  }

  unwatch(serviceName, watcherId) {
    const serviceWatchers = this.watchers.get(serviceName);

    if (serviceWatchers) {
      serviceWatchers.delete(watcherId);

      if (serviceWatchers.size === 0) {
        this.watchers.delete(serviceName);
      }
    }

    this.logger.debug(`Watcher removed for service: ${serviceName}`, {
      watcherId
    });
  }

  notifyWatchers(event, serviceName, data) {
    const serviceWatchers = this.watchers.get(serviceName);

    if (!serviceWatchers || serviceWatchers.size === 0) {
      return;
    }

    const notification = {
      event,
      serviceName,
      data,
      timestamp: new Date().toISOString()
    };

    for (const [watcherId, callback] of serviceWatchers) {
      try {
        callback(notification);
      } catch (error) {
        this.logger.error(`Watcher callback failed for ${serviceName}:`, error, {
          watcherId,
          event
        });
      }
    }
  }

  startCleanupTimer() {
    this.cleanupTimer = setInterval(() => {
      this.performCleanup();
    }, this.config.cleanupInterval);

    this.logger.info('Cleanup timer started', {
      interval: this.config.cleanupInterval
    });
  }

  async performCleanup() {
    try {
      await this.cleanupStaleInstances();
      await this.cleanupEmptyServices();

    } catch (error) {
      this.logger.error('Cleanup failed:', error);
    }
  }

  async cleanupStaleInstances() {
    const now = Date.now();
    const staleThreshold = now - this.config.heartbeatTimeout;
    const staleInstances = [];

    for (const [instanceId, heartbeat] of this.heartbeats) {
      if (heartbeat.lastSeen < staleThreshold) {
        staleInstances.push(instanceId);
      }
    }

    for (const instanceId of staleInstances) {
      const instance = this.instances.get(instanceId);

      if (instance && instance.healthy) {
        await this.updateInstanceHealth(instanceId, false, {
          reason: 'heartbeat_timeout',
          lastSeen: new Date(this.heartbeats.get(instanceId).lastSeen).toISOString()
        });

        this.logger.warn(`Instance marked unhealthy due to stale heartbeat: ${instanceId}`, {
          serviceName: instance.serviceName,
          lastSeen: new Date(this.heartbeats.get(instanceId).lastSeen).toISOString()
        });
      }
    }

    if (staleInstances.length > 0) {
      this.logger.info(`Cleaned up ${staleInstances.length} stale instances`);
    }
  }

  async cleanupEmptyServices() {
    const emptyServices = [];

    for (const [serviceName, service] of this.services) {
      if (service.instances.size === 0) {
        emptyServices.push(serviceName);
      }
    }

    // Don't automatically remove empty services - they might be temporarily empty
    // Just log for monitoring purposes
    if (emptyServices.length > 0) {
      this.logger.info(`Found ${emptyServices.length} empty services`, {
        services: emptyServices
      });
    }
  }

  async getRegistryStats() {
    const stats = {
      services: this.services.size,
      instances: this.instances.size,
      healthyInstances: 0,
      unhealthyInstances: 0,
      serviceBreakdown: {},
      heartbeatStats: {
        totalHeartbeats: 0,
        averageHeartbeats: 0
      },
      registryType: 'universal_entity_registry'
    };

    // Count healthy/unhealthy instances
    for (const instance of this.instances.values()) {
      if (instance.healthy) {
        stats.healthyInstances++;
      } else {
        stats.unhealthyInstances++;
      }

      // Service breakdown
      if (!stats.serviceBreakdown[instance.serviceName]) {
        stats.serviceBreakdown[instance.serviceName] = {
          total: 0,
          healthy: 0,
          unhealthy: 0
        };
      }

      stats.serviceBreakdown[instance.serviceName].total++;
      if (instance.healthy) {
        stats.serviceBreakdown[instance.serviceName].healthy++;
      } else {
        stats.serviceBreakdown[instance.serviceName].unhealthy++;
      }
    }

    // Heartbeat stats
    for (const heartbeat of this.heartbeats.values()) {
      stats.heartbeatStats.totalHeartbeats += heartbeat.totalHeartbeats;
    }

    if (this.heartbeats.size > 0) {
      stats.heartbeatStats.averageHeartbeats =
        stats.heartbeatStats.totalHeartbeats / this.heartbeats.size;
    }

    return stats;
  }

  async getServiceHealth() {
    const health = {};

    for (const [serviceName, service] of this.services) {
      const instances = Array.from(service.instances.values());
      const healthyInstances = instances.filter(i => i.healthy);

      health[serviceName] = {
        totalInstances: instances.length,
        healthyInstances: healthyInstances.length,
        unhealthyInstances: instances.length - healthyInstances.length,
        healthRatio: instances.length > 0 ? healthyInstances.length / instances.length : 0,
        status: this.calculateServiceStatus(instances),
        lastUpdated: service.lastUpdated
      };
    }

    return health;
  }

  calculateServiceStatus(instances) {
    if (instances.length === 0) {
      return 'no_instances';
    }

    const healthyCount = instances.filter(i => i.healthy).length;
    const healthRatio = healthyCount / instances.length;

    if (healthRatio === 1) {
      return 'healthy';
    } else if (healthRatio >= 0.5) {
      return 'degraded';
    } else if (healthRatio > 0) {
      return 'critical';
    } else {
      return 'unhealthy';
    }
  }

  async recordServiceEvent(eventType, serviceName, data = {}) {
    const event = {
      eventId: crypto.randomUUID(),
      eventType,
      serviceName,
      data,
      timestamp: new Date().toISOString()
    };

    // NOTE: UER doesn't support 'event' entity type yet, so we skip UER storage
    // Events are tracked in batchAnalytics instead

    // Record in analytics (legacy support)
    if (this.batchAnalytics) {
      try {
        this.batchAnalytics.recordEvent(
          'system',
          `service_registry.${eventType}`,
          data,
          { serviceName }
        );
      } catch (error) {
        this.logger.warn('Failed to record event in batch analytics:', error);
      }
    }
  }

  async getServiceEvents(serviceName, limit = 50) {
    // NOTE: Events are not stored in UER yet, they're tracked in batchAnalytics
    // For backward compatibility, return empty array
    // In a future enhancement, we could query batchAnalytics here
    return [];
  }

  // Validation methods

  validateServiceName(serviceName) {
    if (!serviceName || typeof serviceName !== 'string') {
      throw new ValidationError('Service name is required and must be a string');
    }

    if (serviceName.length > 100) {
      throw new ValidationError('Service name must be 100 characters or less');
    }

    if (!/^[a-zA-Z0-9_-]+$/.test(serviceName)) {
      throw new ValidationError('Service name can only contain letters, numbers, underscores, and hyphens');
    }
  }

  validateInstanceConfig(config) {
    if (!config || typeof config !== 'object') {
      throw new ValidationError('Instance config is required and must be an object');
    }

    if (config.host && typeof config.host !== 'string') {
      throw new ValidationError('Instance host must be a string');
    }

    if (config.port && (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535)) {
      throw new ValidationError('Instance port must be a valid port number (1-65535)');
    }

    if (config.weight && (!Number.isInteger(config.weight) || config.weight < 1)) {
      throw new ValidationError('Instance weight must be a positive integer');
    }
  }

  async shutdown() {
    this.logger.info('Shutting down ServiceRegistry');

    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
    }

    // Deregister all instances
    const instanceIds = Array.from(this.instances.keys());

    for (const instanceId of instanceIds) {
      try {
        await this.deregisterInstance(instanceId);
      } catch (error) {
        this.logger.warn(`Failed to deregister instance ${instanceId}:`, error);
      }
    }

    // Clear all data structures
    this.services.clear();
    this.instances.clear();
    this.heartbeats.clear();
    this.watchers.clear();

    this.isInitialized = false;

    this.logger.info('ServiceRegistry shutdown complete');
  }
}
