/**
 * ConfidenceGovernanceService
 *
 * Manages the governance workflow for confidence model packs.
 * Implements DRAFT → PROPOSED → APPROVED → PUBLISHED lifecycle.
 */

import { Logger } from '../../../utils/logger.js';
import {
  ConfidenceModelPackEnvelopeSchema,
  createConfidencePackEnvelope
} from '../contracts/confidence_pack.v1.js';
import { ConfidenceGraphStore } from '../storage/ConfidenceGraphStore.js';
import { ConfidenceCache } from '../cache/ConfidenceCache.js';

export class ConfidenceGovernanceService {
  /**
   * @param {Object} options
   * @param {Object} options.graphStore - ConfidenceGraphStore instance
   * @param {Object} options.cache - ConfidenceCache instance
   * @param {Object} options.approvalService - Optional approval service for workflow
   * @param {Object} options.auditLogger - Optional audit logger
   */
  constructor(options = {}) {
    this.graphStore = options.graphStore;
    this.cache = options.cache;
    this.approvalService = options.approvalService;
    this.auditLogger = options.auditLogger;
    this.logger = new Logger('ConfidenceGovernanceService');
  }

  /**
   * Create a new confidence pack in DRAFT status
   */
  async createPack(options) {
    const {
      packId,
      packVersion,
      description,
      models,
      registryIndex,
      userId,
      sessionId
    } = options;

    // Create envelope
    const pack = createConfidencePackEnvelope({
      packId,
      packVersion,
      description,
      models,
      registryIndex,
      userId,
      sessionId,
      source: 'ConfidenceGovernanceService'
    });

    // Validate
    const validation = ConfidenceModelPackEnvelopeSchema.safeParse(pack);
    if (!validation.success) {
      throw new Error(`Invalid pack: ${validation.error.message}`);
    }

    // Store in graph
    if (this.graphStore) {
      await this.graphStore.storePack(pack);
    }

    // Cache with short TTL (DRAFT)
    if (this.cache) {
      await this.cache.cachePack('global', pack);
    }

    // Audit log
    await this.audit('create_pack', userId, {
      packId,
      packVersion,
      modelCount: models.length
    });

    this.logger.info(`Created pack ${packId}:${packVersion} in DRAFT status`);

    return pack;
  }

  /**
   * Propose a pack for approval
   * Transitions DRAFT → PROPOSED
   */
  async proposePack(packId, packVersion, requestedBy) {
    // Get pack
    const pack = await this.getPack(packId, packVersion);
    if (!pack) {
      throw new Error(`Pack not found: ${packId}:${packVersion}`);
    }

    // Validate current status
    if (pack.governance.status !== 'DRAFT') {
      throw new Error(`Cannot propose pack in ${pack.governance.status} status`);
    }

    // Validate pack content
    const validationResult = this.validatePackContent(pack);
    if (!validationResult.isValid) {
      throw new Error(`Pack validation failed: ${validationResult.errors.join(', ')}`);
    }

    // Update status
    pack.governance.status = 'PROPOSED';
    pack.auditTrace.validationResults = validationResult;

    // Update header timestamp
    pack.header.timestamp = new Date().toISOString();

    // Create approval request if service available
    let approvalId = null;
    if (this.approvalService) {
      const approval = await this.approvalService.createRequest({
        type: 'confidence_pack_approval',
        title: `Confidence Pack: ${packId} v${packVersion}`,
        description: pack.pack.description || 'Confidence model pack for review',
        requestedBy,
        data: {
          packId,
          packVersion,
          modelCount: pack.pack.models.length,
          models: pack.pack.models.map(m => ({
            modelId: m.modelId,
            name: m.name
          }))
        }
      });
      approvalId = approval.id;
    }

    // Store updated pack
    if (this.graphStore) {
      await this.graphStore.updatePack(pack);
    }

    // Update cache
    if (this.cache) {
      await this.cache.cachePack('global', pack);
    }

    // Audit log
    await this.audit('propose_pack', requestedBy, {
      packId,
      packVersion,
      approvalId
    });

    this.logger.info(`Proposed pack ${packId}:${packVersion} for approval`);

    return { pack, approvalId };
  }

  /**
   * Approve a proposed pack
   * Transitions PROPOSED → APPROVED
   */
  async approvePack(packId, packVersion, approvedBy, notes = null) {
    // Get pack
    const pack = await this.getPack(packId, packVersion);
    if (!pack) {
      throw new Error(`Pack not found: ${packId}:${packVersion}`);
    }

    // Validate current status
    if (pack.governance.status !== 'PROPOSED') {
      throw new Error(`Cannot approve pack in ${pack.governance.status} status`);
    }

    // Update governance
    pack.governance.status = 'APPROVED';
    pack.governance.approvedBy = approvedBy;
    pack.governance.approvedAt = new Date().toISOString();

    // Update header
    pack.header.timestamp = new Date().toISOString();

    // Add approval notes to audit trace
    if (notes) {
      pack.auditTrace.notes = (pack.auditTrace.notes || '') + `\n[APPROVED] ${notes}`;
    }

    // Store updated pack
    if (this.graphStore) {
      await this.graphStore.updatePack(pack);
    }

    // Update cache
    if (this.cache) {
      await this.cache.cachePack('global', pack);
    }

    // Audit log
    await this.audit('approve_pack', approvedBy, {
      packId,
      packVersion,
      notes
    });

    this.logger.info(`Approved pack ${packId}:${packVersion}`);

    return pack;
  }

  /**
   * Reject a proposed pack
   * Transitions PROPOSED → DRAFT (with rejection reason)
   */
  async rejectPack(packId, packVersion, rejectedBy, reason) {
    // Get pack
    const pack = await this.getPack(packId, packVersion);
    if (!pack) {
      throw new Error(`Pack not found: ${packId}:${packVersion}`);
    }

    // Validate current status
    if (pack.governance.status !== 'PROPOSED') {
      throw new Error(`Cannot reject pack in ${pack.governance.status} status`);
    }

    // Update governance
    pack.governance.status = 'DRAFT'; // Back to draft for revision
    pack.governance.rejectedBy = rejectedBy;
    pack.governance.rejectedAt = new Date().toISOString();
    pack.governance.rejectionReason = reason;

    // Update header
    pack.header.timestamp = new Date().toISOString();

    // Store updated pack
    if (this.graphStore) {
      await this.graphStore.updatePack(pack);
    }

    // Update cache
    if (this.cache) {
      await this.cache.cachePack('global', pack);
    }

    // Audit log
    await this.audit('reject_pack', rejectedBy, {
      packId,
      packVersion,
      reason
    });

    this.logger.info(`Rejected pack ${packId}:${packVersion}: ${reason}`);

    return pack;
  }

  /**
   * Publish an approved pack
   * Transitions APPROVED → PUBLISHED
   * Makes the pack active and stores models in graph
   */
  async publishPack(packId, packVersion, publishedBy = 'system') {
    // Get pack
    const pack = await this.getPack(packId, packVersion);
    if (!pack) {
      throw new Error(`Pack not found: ${packId}:${packVersion}`);
    }

    // Validate current status
    if (pack.governance.status !== 'APPROVED') {
      throw new Error('Pack must be APPROVED before publishing');
    }

    // Update status
    pack.governance.status = 'PUBLISHED';

    // Update header
    pack.header.timestamp = new Date().toISOString();

    // Store individual models in graph
    if (this.graphStore) {
      for (const model of pack.pack.models) {
        await this.graphStore.storeModelDefinition(model);
        // Deactivate old versions
        await this.graphStore.deactivateOldVersions(model.modelId, model.modelVersion);
      }

      // Store registry
      await this.graphStore.storeRegistryIndex(pack.pack.registryIndex);

      // Update pack
      await this.graphStore.updatePack(pack);
    }

    // Warm cache with published pack
    if (this.cache) {
      await this.cache.warmCache('global', pack);
    }

    // Audit log
    await this.audit('publish_pack', publishedBy, {
      packId,
      packVersion,
      modelCount: pack.pack.models.length
    });

    this.logger.info(`Published pack ${packId}:${packVersion}`);

    return pack;
  }

  /**
   * Get a pack by ID and version
   */
  async getPack(packId, packVersion) {
    // Try cache first
    if (this.cache) {
      const cached = await this.cache.getPack('global', packVersion);
      if (cached && cached.pack.packId === packId) {
        return cached;
      }
    }

    // Fall back to graph store
    if (this.graphStore) {
      return await this.graphStore.getPack(packId, packVersion);
    }

    return null;
  }

  /**
   * Get the currently active (published) pack
   */
  async getActivePack() {
    // Try cache first
    if (this.cache) {
      const cached = await this.cache.getActivePack('global');
      if (cached) return cached;
    }

    // Fall back to graph store
    if (this.graphStore) {
      const packs = await this.graphStore.listPacks({ status: 'PUBLISHED', limit: 1 });
      if (packs.length > 0) {
        return await this.graphStore.getPack(packs[0].packId, packs[0].packVersion);
      }
    }

    return null;
  }

  /**
   * List all packs with their governance status
   */
  async listPacks(options = {}) {
    if (this.graphStore) {
      return await this.graphStore.listPacks(options);
    }
    return [];
  }

  /**
   * Validate pack content before proposal
   */
  validatePackContent(pack) {
    const errors = [];
    const warnings = [];

    // Check models exist
    if (!pack.pack.models || pack.pack.models.length === 0) {
      errors.push('Pack must contain at least one model');
    }

    // Check registry
    if (!pack.pack.registryIndex) {
      errors.push('Pack must contain a registry index');
    } else {
      // Check that all mapped models exist in pack
      const modelIds = new Set(pack.pack.models.map(m => `${m.modelId}:${m.modelVersion}`));

      for (const mapping of pack.pack.registryIndex.mappings) {
        const key = `${mapping.modelId}:${mapping.modelVersion}`;
        if (!modelIds.has(key)) {
          errors.push(`Registry mapping references missing model: ${key}`);
        }
      }

      // Check default model exists
      const defaultKey = `${pack.pack.registryIndex.defaultModelId}:${pack.pack.registryIndex.defaultModelVersion}`;
      if (!modelIds.has(defaultKey)) {
        errors.push(`Default model not found in pack: ${defaultKey}`);
      }
    }

    // Validate each model
    for (const model of pack.pack.models) {
      // Check factors sum to ~1.0
      const weightSum = model.factors.reduce((sum, f) => sum + f.weight, 0);
      if (Math.abs(weightSum - 1.0) > 0.05) {
        warnings.push(`Model ${model.modelId}: factor weights sum to ${weightSum.toFixed(2)}, expected ~1.0`);
      }

      // Check thresholds are in order
      if (model.thresholds.high <= model.thresholds.moderate) {
        errors.push(`Model ${model.modelId}: high threshold must be > moderate`);
      }
      if (model.thresholds.moderate <= model.thresholds.low) {
        errors.push(`Model ${model.modelId}: moderate threshold must be > low`);
      }
      if (model.thresholds.low <= model.thresholds.uncertain) {
        errors.push(`Model ${model.modelId}: low threshold must be > uncertain`);
      }
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * Log audit event
   */
  async audit(action, actor, metadata) {
    if (this.auditLogger) {
      try {
        await this.auditLogger.log({
          action,
          actor,
          resourceType: 'ConfidencePack',
          resourceId: metadata.packId,
          category: 'CONFIDENCE_GOVERNANCE',
          metadata
        });
      } catch (error) {
        this.logger.error('Failed to write audit log', error);
      }
    }
  }

  /**
   * Get governance history for a pack
   */
  async getPackHistory(packId) {
    if (!this.auditLogger) {
      return [];
    }

    // Query audit log for this pack
    // Implementation depends on audit logger capabilities
    return [];
  }
}

export default ConfidenceGovernanceService;
