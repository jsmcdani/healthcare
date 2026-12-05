/**
 * Audit Logger
 *
 * Logs all administrative operations to ArangoDB with 90-day TTL.
 * Critical operations also logged to file for compliance.
 */

import fs from 'fs/promises';
import path from 'path';

export class AuditLogger {
  constructor(arangoClient, logger) {
    this.db = arangoClient;
    this.logger = logger;
    this.collection = null;
    this.auditDir = path.join(process.cwd(), 'logs', 'audit');
  }

  async initialize() {
    this.collection = this.db.collection('admin_audit_log');

    // Verify collection exists
    const exists = await this.collection.exists();
    if (!exists) {
      throw new Error('admin_audit_log collection not found. Run schema initialization.');
    }

    // Ensure audit directory exists
    try {
      await fs.mkdir(this.auditDir, { recursive: true });
    } catch (error) {
      this.logger.warn('Failed to create audit directory:', error.message);
    }

    this.logger.info('✅ AuditLogger initialized');
  }

  /**
   * Log administrative operation
   */
  async log({
    action,
    actor,
    actorType = 'user',
    resource = null,
    resourceType = null,
    operation = 'execute',
    changes = null,
    status = 'success',
    metadata = {}
  }) {
    try {
      const entry = {
        timestamp: new Date().toISOString(),
        action,
        actor,
        actorType, // 'user', 'claude-agent', 'system'
        resource,
        resourceType, // 'feature-flag', 'service-config', 'prompt-template', etc.
        operation, // 'create', 'update', 'delete', 'execute', 'query'
        changes,
        status, // 'success', 'error', 'pending', 'approved', 'rejected'
        metadata
      };

      // Save to ArangoDB
      const result = await this.collection.save(entry);

      // Log critical operations to file for compliance
      if (this.isCriticalOperation(action, operation)) {
        await this.logToFile(entry);
      }

      this.logger.debug('Audit entry logged', {
        id: result._key,
        action,
        actor
      });

      return result;

    } catch (error) {
      this.logger.error('Failed to log audit entry:', error);
      // Don't throw - audit logging should never break operations
      return null;
    }
  }

  /**
   * Determine if operation is critical (requires file backup)
   */
  isCriticalOperation(action, operation) {
    const criticalActions = [
      'enable_feature_global',
      'disable_feature_global',
      'delete_service_config',
      'update_llm_config',
      'approve_destructive_operation',
      'reject_destructive_operation'
    ];

    const criticalOperations = ['delete', 'approve', 'reject'];

    return criticalActions.includes(action) || criticalOperations.includes(operation);
  }

  /**
   * Write critical operations to file
   */
  async logToFile(entry) {
    try {
      const date = new Date().toISOString().split('T')[0];
      const filename = `audit_${date}.jsonl`;
      const filepath = path.join(this.auditDir, filename);

      const line = JSON.stringify(entry) + '\n';
      await fs.appendFile(filepath, line, 'utf8');

    } catch (error) {
      this.logger.warn('Failed to write audit to file:', error.message);
    }
  }

  /**
   * Query audit log
   */
  async query({
    actor = null,
    action = null,
    resourceType = null,
    status = null,
    startDate = null,
    endDate = null,
    limit = 100,
    offset = 0
  }) {
    try {
      const filters = [];
      const bindVars = { limit, offset };

      if (actor) {
        filters.push('entry.actor == @actor');
        bindVars.actor = actor;
      }

      if (action) {
        filters.push('entry.action == @action');
        bindVars.action = action;
      }

      if (resourceType) {
        filters.push('entry.resourceType == @resourceType');
        bindVars.resourceType = resourceType;
      }

      if (status) {
        filters.push('entry.status == @status');
        bindVars.status = status;
      }

      if (startDate) {
        filters.push('entry.timestamp >= @startDate');
        bindVars.startDate = startDate;
      }

      if (endDate) {
        filters.push('entry.timestamp <= @endDate');
        bindVars.endDate = endDate;
      }

      const filterClause = filters.length > 0 ? `FILTER ${filters.join(' AND ')}` : '';

      const query = `
        FOR entry IN admin_audit_log
          ${filterClause}
          SORT entry.timestamp DESC
          LIMIT @offset, @limit
          RETURN entry
      `;

      const cursor = await this.db.query(query, bindVars);
      const entries = await cursor.all();

      return {
        entries,
        count: entries.length,
        limit,
        offset
      };

    } catch (error) {
      this.logger.error('Failed to query audit log:', error);
      throw error;
    }
  }

  /**
   * Get audit summary for actor
   */
  async getSummary(actor, days = 7) {
    try {
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const query = `
        FOR entry IN admin_audit_log
          FILTER entry.actor == @actor
          FILTER entry.timestamp >= @startDate
          COLLECT action = entry.action, status = entry.status WITH COUNT INTO count
          RETURN { action, status, count }
      `;

      const cursor = await this.db.query(query, {
        actor,
        startDate: startDate.toISOString()
      });

      const summary = await cursor.all();

      // Calculate totals
      const totals = {
        total: 0,
        success: 0,
        error: 0,
        pending: 0
      };

      summary.forEach(s => {
        totals.total += s.count;
        if (s.status === 'success') totals.success += s.count;
        if (s.status === 'error') totals.error += s.count;
        if (s.status === 'pending') totals.pending += s.count;
      });

      return {
        actor,
        days,
        summary,
        totals
      };

    } catch (error) {
      this.logger.error('Failed to get audit summary:', error);
      throw error;
    }
  }

  /**
   * Get recent activity (last N entries)
   */
  async getRecentActivity(limit = 50) {
    try {
      const query = `
        FOR entry IN admin_audit_log
          SORT entry.timestamp DESC
          LIMIT @limit
          RETURN entry
      `;

      const cursor = await this.db.query(query, { limit });
      const entries = await cursor.all();

      return entries;

    } catch (error) {
      this.logger.error('Failed to get recent activity:', error);
      throw error;
    }
  }

  /**
   * Delete old audit entries (manual cleanup beyond TTL)
   */
  async cleanup(daysToKeep = 90) {
    try {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - daysToKeep);

      const query = `
        FOR entry IN admin_audit_log
          FILTER entry.timestamp < @cutoffDate
          REMOVE entry IN admin_audit_log
          RETURN OLD
      `;

      const cursor = await this.db.query(query, {
        cutoffDate: cutoffDate.toISOString()
      });

      const deleted = await cursor.all();

      this.logger.info(`Cleaned up ${deleted.length} audit entries older than ${daysToKeep} days`);

      return {
        deleted: deleted.length,
        cutoffDate: cutoffDate.toISOString()
      };

    } catch (error) {
      this.logger.error('Failed to cleanup audit log:', error);
      throw error;
    }
  }

  /**
   * Export audit log to JSON file
   */
  async export({ startDate, endDate, outputPath = null }) {
    try {
      const entries = await this.query({
        startDate,
        endDate,
        limit: 100000 // Large limit for export
      });

      const filename = outputPath || path.join(
        this.auditDir,
        `audit_export_${Date.now()}.json`
      );

      await fs.writeFile(
        filename,
        JSON.stringify(entries.entries, null, 2),
        'utf8'
      );

      this.logger.info(`Exported ${entries.count} audit entries to ${filename}`);

      return {
        filename,
        count: entries.count
      };

    } catch (error) {
      this.logger.error('Failed to export audit log:', error);
      throw error;
    }
  }
}

export default AuditLogger;
