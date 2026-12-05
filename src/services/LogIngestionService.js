// src/services/LogIngestionService.js

import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class LogIngestionService {
  constructor(orchestrator, config = {}) {
    this.logger = new Logger('LogIngestionService');
    this.config = config;
    // ArangoDB client (ArangoJS)
    this.db = orchestrator.arango.db;
    // Salesforce connector service
    this.sfConnector = orchestrator.getService('SalesforceConnector');
  }

  /**
   * Begin a new ingestion session.
   * @param {object} ctx
   * @param {string} ctx.orgId
   * @param {string} ctx.userId
   * @param {string} [ctx.flowName]
   * @param {string} [ctx.triggerName]
   */
  async startSession(ctx) {
    const sessionRec = {
      orgId: ctx.orgId,
      userId: ctx.userId,
      flowName: ctx.flowName || null,
      triggerName: ctx.triggerName || null,
      initiatedAt: new Date().toISOString(),
      status: 'in-progress'
    };
    try {
      const meta = await this.db.collection('logSessions').save(sessionRec);
      return meta._key;
    } catch (err) {
      this.logger.error('startSession failed', err);
      throw new AppError('Could not start log ingestion session', 500, 'LOG_INGEST_START_ERR', err);
    }
  }

  /**
   * Fetch debug logs from Salesforce Tooling API for a given org/time window.
   * @param {string} orgId
   * @param {Date}   startTime
   * @param {Date}   endTime
   */
  async fetchLogs(orgId, startTime, endTime) {
    try {
      const conn = await this.sfConnector.getConnection(orgId);
      // Query ApexLog entries in the timeframe
      const soql = `
        SELECT Id, LogUserId, Operation, Status, StartTime, DurationMilliseconds, Location, LogLength
        FROM ApexLog
        WHERE StartTime >= ${startTime.toISOString()}
          AND StartTime <= ${endTime.toISOString()}
        ORDER BY StartTime DESC
      `;
      const result = await conn.tooling.query(soql);
      const logs = [];
      for (const rec of result.records) {
        // Retrieve full log body
        const bodyRec = await conn.tooling.sobject('ApexLog').retrieve(rec.Id);
        logs.push({
          ...rec,
          Body: bodyRec.Body,
          retrievalTime: new Date().toISOString()
        });
      }
      return logs;
    } catch (err) {
      this.logger.error('fetchLogs failed', err);
      throw new AppError('Failed to fetch logs from Salesforce', 500, 'LOG_FETCH_ERR', err);
    }
  }

  /**
   * Store fetched logs into ArangoDB under the session.
   * @param {string} sessionId
   * @param {Array<object>} logs
   */
  async storeLogs(sessionId, logs) {
    try {
      const col = this.db.collection('logs');
      let count = 0;
      for (const log of logs) {
        await col.save({
          sessionId,
          ...log
        });
        count++;
      }
      return count;
    } catch (err) {
      this.logger.error('storeLogs failed', err);
      throw new AppError('Could not store logs in DB', 500, 'LOG_STORE_ERR', err);
    }
  }

  /**
   * Full ingestion: session → fetch → store → finalize.
   * @param {object} ctx
   * @param {string} ctx.orgId
   * @param {string} ctx.userId
   * @param {Date}   [ctx.startTime]  default = now minus windowMinutes
   * @param {Date}   [ctx.endTime]    default = now
   */
  async ingestLogs(ctx) {
    const sessionId = await this.startSession(ctx);
    try {
      const now = new Date();
      const windowMs = (this.config.windowMinutes || 5) * 60 * 1000;
      const startTime = ctx.startTime || new Date(now - windowMs);
      const endTime = ctx.endTime   || now;

      const logs = await this.fetchLogs(ctx.orgId, startTime, endTime);
      const count = await this.storeLogs(sessionId, logs);

      // mark session completed
      await this.db.collection('logSessions').update(sessionId, {
        status: 'completed',
        completedAt: new Date().toISOString(),
        logCount: count
      });

      return { sessionId, logCount: count };
    } catch (err) {
      // mark session failed
      await this.db.collection('logSessions').update(sessionId, {
        status: 'failed',
        error: err.message
      });
      throw err;
    }
  }
}
